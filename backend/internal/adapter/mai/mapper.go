package mai

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// maxPhrasesPerPiece bounds the phrase loop for one response. Thirty minutes of
// dense speech is a few thousand phrases; this refuses a pathological body
// instead of walking it.
const maxPhrasesPerPiece = 200_000

// timingToleranceSeconds is how far past its piece's WAV duration a provider
// timestamp or duration may reach. The WAV duration is exact (it comes from
// the data chunk of a file we wrote); the provider's own timings are not ours
// to trust, and they feed both the timeline and the billed duration. Two
// seconds absorbs rounding and a word straddling the end of a piece; anything
// further out is clamped instead of billed.
const timingToleranceSeconds = 2.0

// maxWordsPerPhrase bounds the word loop inside one phrase for the same reason.
const maxWordsPerPhrase = 50_000

// transcribeResponse is the subset of the fast-transcription response we read.
// DurationMilliseconds is a pointer so a body with no transcript shape at all
// is distinguishable from an honest "no speech" answer.
type transcribeResponse struct {
	DurationMilliseconds *int64           `json:"durationMilliseconds"`
	Phrases              []responsePhrase `json:"phrases"`
}

type responsePhrase struct {
	OffsetMilliseconds   int64          `json:"offsetMilliseconds"`
	DurationMilliseconds int64          `json:"durationMilliseconds"`
	Text                 string         `json:"text"`
	Words                []responseWord `json:"words"`
	Locale               string         `json:"locale"`
	// Speaker is only present when diarization ran.
	Speaker *int `json:"speaker"`
}

type responseWord struct {
	Text                 string `json:"text"`
	OffsetMilliseconds   int64  `json:"offsetMilliseconds"`
	DurationMilliseconds int64  `json:"durationMilliseconds"`
}

// mappedUtterance / mappedWord are the exact JSON shape the Speechmatics mapper
// emits (adapter/speechmatics/mapper.go), so the reader, exports and summary
// prompts need no MAI-specific branch. Like Melia, no "confidence" key: MAI
// returns one per phrase, but the shape is kept identical rather than adding a
// field only one provider fills.
type mappedUtterance struct {
	Speaker  int          `json:"speaker"`
	Start    float64      `json:"start"`
	End      float64      `json:"end"`
	Text     string       `json:"text"`
	Language string       `json:"language,omitempty"`
	Words    []mappedWord `json:"words"`
}

type mappedWord struct {
	Word     string  `json:"word"`
	Start    float64 `json:"start"`
	End      float64 `json:"end"`
	Language string  `json:"language,omitempty"`
}

// pieceResult is one transcoded piece's response plus where it sits in the
// original audio.
type pieceResult struct {
	// OffsetSeconds is the piece's start in the original audio, from the WAV
	// durations of the pieces before it.
	OffsetSeconds float64
	// WAVSeconds is the piece's own duration from its WAV header.
	WAVSeconds float64
	Response   *transcribeResponse
}

// checkResponseShape refuses a 200 body that is not a transcript, and only
// that. An empty phrases list WITH a duration is the provider's honest answer
// for silence and must complete as an empty transcript.
func checkResponseShape(resp *transcribeResponse) error {
	if resp.DurationMilliseconds == nil && len(resp.Phrases) == 0 {
		return fmt.Errorf("mai: response carried neither a duration nor phrases; "+
			"refusing to complete it as an empty transcript: %w", domain.ErrInternal)
	}
	if len(resp.Phrases) > maxPhrasesPerPiece {
		return fmt.Errorf("mai: response has %d phrases, exceeding the %d cap: %w",
			len(resp.Phrases), maxPhrasesPerPiece, domain.ErrInternal)
	}
	for i := range resp.Phrases {
		if len(resp.Phrases[i].Words) > maxWordsPerPhrase {
			return fmt.Errorf("mai: phrase has %d words, exceeding the %d cap: %w",
				len(resp.Phrases[i].Words), maxWordsPerPhrase, domain.ErrInternal)
		}
	}
	return nil
}

// stitchPieces maps every piece's phrases to utterances on the original audio's
// timeline and builds the provider-neutral result.
//
// Speaker indices are offset per piece: diarization runs independently on each
// piece, so piece k's speakers are numbered after every index already used.
// Two labels for one person are visible and fixable by renaming; silently
// merging two different people is not.
//
// Phrases are relabelled for stray languages across the whole recording
// first, while each phrase still carries one tag, and only then merged into
// turns within each piece (never across a piece boundary, where the speaker
// numbering restarts).
func stitchPieces(pieces []pieceResult, requestedLanguages []string) (*port.TranscriptionResult, error) {
	phrases := make([]mappedUtterance, 0)
	pieceEnds := make([]int, 0, len(pieces))
	speakerBase := 0
	for i := range pieces {
		mapped, used := mapPiece(pieces[i], speakerBase)
		phrases = append(phrases, mapped...)
		pieceEnds = append(pieceEnds, len(phrases))
		speakerBase += used
	}

	remapStrayLanguages(phrases, requestedLanguages)

	utterances := make([]mappedUtterance, 0, len(phrases))
	start := 0
	for _, end := range pieceEnds {
		utterances = append(utterances, mergeTurns(phrases[start:end])...)
		start = end
	}

	utterancesJSON, err := json.Marshal(utterances)
	if err != nil {
		return nil, fmt.Errorf("mai: marshal utterances: %w", err)
	}
	speakerCount, wordCount := domain.CountSpeakersAndWords(utterancesJSON)

	return &port.TranscriptionResult{
		Status:         "done",
		FullTranscript: joinUtteranceText(utterances),
		Utterances:     utterancesJSON,
		Languages:      distinctLanguages(utterances),
		SpeakerCount:   speakerCount,
		WordCount:      wordCount,
		AudioDuration:  audioDuration(pieces, utterances),
	}, nil
}

// mapPiece converts one piece's phrases (one phrase = one utterance, merged
// into turns later) and returns them with how many speaker indices the piece
// consumed.
//
// The piece's own speaker labels are made dense (0..k-1 in ascending order)
// before speakerBase is added, so a 1-based or gappy numbering never leaves
// phantom speakers. A phrase without a speaker gets the piece's first index.
// With diarization off no phrase has a speaker, the piece consumes nothing, and
// every piece stays on speaker 0.
func mapPiece(piece pieceResult, speakerBase int) (utterances []mappedUtterance, speakersUsed int) {
	dense := denseSpeakerIndex(piece.Response.Phrases)
	out := make([]mappedUtterance, 0, len(piece.Response.Phrases))

	for i := range piece.Response.Phrases {
		phrase := &piece.Response.Phrases[i]
		text := strings.TrimSpace(phrase.Text)
		if text == "" && len(phrase.Words) == 0 {
			continue
		}
		speaker := speakerBase
		if phrase.Speaker != nil {
			speaker += dense[*phrase.Speaker]
		}
		start, end := clampSpan(piece, phrase.OffsetMilliseconds, phrase.DurationMilliseconds)
		u := mappedUtterance{
			Speaker:  speaker,
			Start:    start,
			End:      end,
			Text:     text,
			Language: normalizeLocale(phrase.Locale),
			Words:    make([]mappedWord, 0, len(phrase.Words)),
		}
		for j := range phrase.Words {
			word := &phrase.Words[j]
			wStart, wEnd := clampSpan(piece, word.OffsetMilliseconds, word.DurationMilliseconds)
			u.Words = append(u.Words, mappedWord{
				Word:     word.Text,
				Start:    wStart,
				End:      wEnd,
				Language: u.Language,
			})
		}
		out = append(out, u)
	}
	return out, len(dense)
}

// denseSpeakerIndex maps each distinct speaker label in phrases to 0..k-1 in
// ascending label order.
func denseSpeakerIndex(phrases []responsePhrase) map[int]int {
	seen := make(map[int]struct{}, 4)
	for i := range phrases {
		if phrases[i].Speaker != nil {
			seen[*phrases[i].Speaker] = struct{}{}
		}
	}
	labels := make([]int, 0, len(seen))
	for label := range seen {
		labels = append(labels, label)
	}
	sort.Ints(labels)
	index := make(map[int]int, len(labels))
	for i, label := range labels {
		index[label] = i
	}
	return index
}

func msToSeconds(ms int64) float64 { return float64(ms) / 1000 }

// clampSpan places a provider offset/duration pair on the original timeline,
// keeping it inside the piece: a negative offset or duration counts as 0, and
// neither start nor end may pass the piece's WAV duration plus
// timingToleranceSeconds.
func clampSpan(piece pieceResult, offsetMs, durationMs int64) (start, end float64) {
	limit := pieceTimingLimit(piece)
	startIn := min(max(msToSeconds(offsetMs), 0), limit)
	endIn := min(startIn+max(msToSeconds(durationMs), 0), limit)
	return piece.OffsetSeconds + startIn, piece.OffsetSeconds + endIn
}

// pieceTimingLimit is the furthest a provider timing may reach inside piece.
func pieceTimingLimit(piece pieceResult) float64 {
	return max(piece.WAVSeconds, 0) + timingToleranceSeconds
}

// normalizeLocale reduces a provider locale to a bare lowercase language code:
// "zh-CN" -> "zh", "en-US" -> "en", "yue" stays "yue". Anything that is not a
// short alphabetic code is dropped rather than shown to a user.
func normalizeLocale(raw string) string {
	code := strings.ToLower(strings.TrimSpace(raw))
	if i := strings.IndexAny(code, "-_"); i >= 0 {
		code = code[:i]
	}
	if len(code) < 2 || len(code) > 8 {
		return ""
	}
	for _, r := range code {
		if r < 'a' || r > 'z' {
			return ""
		}
	}
	return code
}

func joinUtteranceText(utterances []mappedUtterance) string {
	parts := make([]string, 0, len(utterances))
	for i := range utterances {
		if utterances[i].Text != "" {
			parts = append(parts, utterances[i].Text)
		}
	}
	return strings.Join(parts, " ")
}

// distinctLanguages returns every language observed at word level (or on a
// turn with no word timings), sorted. Word level matters once phrases are
// merged: a short English phrase inside an Indonesian turn is still English.
func distinctLanguages(utterances []mappedUtterance) []string {
	seen := make(map[string]struct{}, 4)
	for i := range utterances {
		if len(utterances[i].Words) == 0 && utterances[i].Language != "" {
			seen[utterances[i].Language] = struct{}{}
		}
		for j := range utterances[i].Words {
			if lang := utterances[i].Words[j].Language; lang != "" {
				seen[lang] = struct{}{}
			}
		}
	}
	if len(seen) == 0 {
		return nil
	}
	langs := make([]string, 0, len(seen))
	for lang := range seen {
		langs = append(langs, lang)
	}
	sort.Strings(langs)
	return langs
}

// audioDuration is the larger of the pieces' summed duration and the last
// utterance's end, and it is what the overage charge bills. Each piece counts
// its WAV duration, raised to what the provider measured only up to
// timingToleranceSeconds past it: the WAV is the floor so billing never
// under-counts the audio, and the cap keeps a provider value (untrusted input)
// from inflating the charge. Utterance ends are already clamped per piece.
func audioDuration(pieces []pieceResult, utterances []mappedUtterance) float64 {
	total := 0.0
	for i := range pieces {
		d := pieces[i].WAVSeconds
		if resp := pieces[i].Response; resp != nil && resp.DurationMilliseconds != nil {
			provider := min(msToSeconds(*resp.DurationMilliseconds), pieceTimingLimit(pieces[i]))
			d = max(d, provider)
		}
		total += d
	}
	for i := range utterances {
		if utterances[i].End > total {
			total = utterances[i].End
		}
	}
	return total
}
