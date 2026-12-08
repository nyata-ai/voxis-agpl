package mai

import (
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// phraseAt builds a phrase-utterance of n one-second words starting at start.
func phraseAt(speaker int, start float64, lang string, n int) mappedUtterance {
	words := make([]mappedWord, n)
	for i := range words {
		words[i] = mappedWord{Word: "w", Start: start + float64(i), End: start + float64(i) + 1, Language: lang}
	}
	return mappedUtterance{
		Speaker: speaker, Start: start, End: start + float64(n),
		Text: strings.TrimSpace(strings.Repeat("w ", n)), Language: lang, Words: words,
	}
}

func TestMergeTurns(t *testing.T) {
	tests := []struct {
		name      string
		phrases   []mappedUtterance
		wantTurns int
	}{
		{"same speaker, short gap merges", []mappedUtterance{phraseAt(0, 0, "id", 5), phraseAt(0, 6, "id", 5)}, 1},
		{"gap of exactly 1.5 s still merges", []mappedUtterance{phraseAt(0, 0, "id", 5), phraseAt(0, 6.5, "id", 5)}, 1},
		{"pause over 1.5 s breaks", []mappedUtterance{phraseAt(0, 0, "id", 5), phraseAt(0, 6.6, "id", 5)}, 2},
		{"speaker change breaks", []mappedUtterance{phraseAt(0, 0, "id", 5), phraseAt(1, 5, "id", 5)}, 2},
		{"word ceiling breaks", []mappedUtterance{phraseAt(0, 0, "id", 100), phraseAt(0, 100, "id", 21)}, 2},
		{"word ceiling is inclusive", []mappedUtterance{phraseAt(0, 0, "id", 100), phraseAt(0, 100, "id", 20)}, 1},
		{"one oversized phrase is kept whole", []mappedUtterance{phraseAt(0, 0, "id", 300)}, 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Len(t, mergeTurns(tt.phrases), tt.wantTurns)
		})
	}
}

func TestMergeTurns_TextTimesAndWords(t *testing.T) {
	a := phraseAt(0, 0, "id", 2)
	a.Text = "Selamat pagi."
	b := phraseAt(0, 2.5, "id", 1)
	b.Text = "Mulai."

	turns := mergeTurns([]mappedUtterance{a, b})
	require.Len(t, turns, 1)
	assert.Equal(t, "Selamat pagi. Mulai.", turns[0].Text)
	assert.InDelta(t, 0.0, turns[0].Start, 1e-9)
	assert.InDelta(t, 3.5, turns[0].End, 1e-9)
	assert.Len(t, turns[0].Words, 3)
}

// A merged turn takes the majority language of its words; a short English
// phrase inside it keeps its own word-level tags.
func TestMergeTurns_MajorityLanguageKeepsWordTags(t *testing.T) {
	turns := mergeTurns([]mappedUtterance{phraseAt(0, 0, "id", 10), phraseAt(0, 10, "en", 3), phraseAt(0, 13, "id", 4)})
	require.Len(t, turns, 1)
	assert.Equal(t, "id", turns[0].Language)
	assert.Equal(t, "en", turns[0].Words[10].Language)
	assert.Equal(t, []string{"en", "id"}, distinctLanguages(turns))
}

// Chinese phrases are joined without a space.
func TestMergeTurns_NoSpaceScripts(t *testing.T) {
	a := phraseAt(0, 0, "zh", 1)
	a.Text = "你好。"
	b := phraseAt(0, 1, "zh", 1)
	b.Text = "开始吧。"
	turns := mergeTurns([]mappedUtterance{a, b})
	require.Len(t, turns, 1)
	assert.Equal(t, "你好。开始吧。", turns[0].Text)
}

// textPhrase builds a phrase with no word timings, one second per phrase,
// the shape MAI returns when it sends phrases without words.
func textPhrase(start float64, lang, text string) mappedUtterance {
	return mappedUtterance{Speaker: 0, Start: start, End: start + 1, Text: text, Language: lang}
}

// textPhrases builds n back-to-back phrases with the same text.
func textPhrases(n int, lang, text string) []mappedUtterance {
	phrases := make([]mappedUtterance, n)
	for i := range phrases {
		phrases[i] = textPhrase(float64(i), lang, text)
	}
	return phrases
}

// Without word timings a no-space-script phrase counts as one word, so the
// rune cap is what keeps a turn bounded.
func TestMergeTurns_RuneCap(t *testing.T) {
	zh100 := strings.Repeat("好", 100)
	tests := []struct {
		name      string
		phrases   []mappedUtterance
		wantTurns int
	}{
		{"rune ceiling is inclusive", textPhrases(20, "zh", zh100), 1},
		{"rune ceiling breaks", textPhrases(21, "zh", zh100), 2},
		{"long run splits into capped turns", textPhrases(50, "zh", zh100), 3},
		{"one oversized phrase is kept whole", textPhrases(1, "zh", strings.Repeat("好", 3*maxTurnRunes)), 1},
		{"oversized phrase does not absorb the next", []mappedUtterance{
			textPhrase(0, "zh", strings.Repeat("好", maxTurnRunes+1)), textPhrase(1, "zh", "好"),
		}, 2},
		{"text-only word ceiling still applies", []mappedUtterance{
			textPhrase(0, "id", strings.TrimSpace(strings.Repeat("kata ", 100))),
			textPhrase(1, "id", strings.TrimSpace(strings.Repeat("kata ", 21))),
		}, 2},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Len(t, mergeTurns(tt.phrases), tt.wantTurns)
		})
	}
}

// A malformed response of many phrases without word timings yields turns that
// all stay within the rune cap and lose no text. Each 50-rune phrase counts as
// one word, so the word cap alone would allow 6,000-rune turns.
func TestMergeTurns_ManyPhrasesStayBounded(t *testing.T) {
	const n, phraseRunes = 1000, 50
	turns := mergeTurns(textPhrases(n, "zh", strings.Repeat("好", phraseRunes)))
	require.Len(t, turns, n*phraseRunes/maxTurnRunes)
	total := 0
	for i := range turns {
		runes := utf8.RuneCountInString(turns[i].Text)
		assert.LessOrEqual(t, runes, maxTurnRunes)
		total += runes
	}
	assert.Equal(t, n*phraseRunes, total)
}

// The stray-tag remap runs per phrase BEFORE merging, so a mis-tagged short
// Indonesian phrase folded into a turn leaves no Turkish word behind.
func TestStitchPieces_RemapsBeforeMerging(t *testing.T) {
	long := make([]responseWord, 60)
	for i := range long {
		long[i] = responseWord{Text: "kata", OffsetMilliseconds: int64(i) * 100, DurationMilliseconds: 100}
	}
	resp := &transcribeResponse{
		DurationMilliseconds: i64Ptr(10_000),
		Phrases: []responsePhrase{
			{OffsetMilliseconds: 0, DurationMilliseconds: 6000, Text: "kata ...", Locale: "id", Speaker: intPtr(0), Words: long},
			{OffsetMilliseconds: 6500, DurationMilliseconds: 500, Text: "Baik.", Locale: "tr", Speaker: intPtr(0),
				Words: []responseWord{{Text: "Baik", OffsetMilliseconds: 6500, DurationMilliseconds: 500}}},
		},
	}
	result, err := stitchPieces([]pieceResult{{WAVSeconds: 10, Response: resp}}, nil)
	require.NoError(t, err)

	utts := decodeUtterances(t, result.Utterances)
	require.Len(t, utts, 1)
	assert.Equal(t, "id", utts[0].Words[60].Language)
	assert.Equal(t, []string{"id"}, result.Languages)
}
