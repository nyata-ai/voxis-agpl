package mai

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
)

func intPtr(v int) *int     { return &v }
func i64Ptr(v int64) *int64 { return &v }
func decodeUtterances(t *testing.T, raw []byte) []mappedUtterance {
	t.Helper()
	var out []mappedUtterance
	require.NoError(t, json.Unmarshal(raw, &out))
	return out
}

// Two pieces: times shift by the first piece's WAV duration, and the second
// piece's speakers are numbered after the first piece's (diarization is
// independent per piece, so its "speaker 0" is not the first piece's).
func TestStitchPieces_OffsetsTimesAndSpeakers(t *testing.T) {
	first := &transcribeResponse{
		DurationMilliseconds: i64Ptr(5400_000),
		Phrases: []responsePhrase{
			{OffsetMilliseconds: 1000, DurationMilliseconds: 500, Text: "Halo.", Locale: "id", Speaker: intPtr(1),
				Words: []responseWord{{Text: "Halo", OffsetMilliseconds: 1000, DurationMilliseconds: 500}}},
			{OffsetMilliseconds: 2000, DurationMilliseconds: 500, Text: "Ya.", Locale: "id", Speaker: intPtr(3),
				Words: []responseWord{{Text: "Ya", OffsetMilliseconds: 2000, DurationMilliseconds: 500}}},
		},
	}
	second := &transcribeResponse{
		DurationMilliseconds: i64Ptr(60_000),
		Phrases: []responsePhrase{
			{OffsetMilliseconds: 250, DurationMilliseconds: 750, Text: "Lanjut.", Locale: "id", Speaker: intPtr(0),
				Words: []responseWord{{Text: "Lanjut", OffsetMilliseconds: 250, DurationMilliseconds: 750}}},
			// No speaker: the piece's first index, not a new label. The 2 s gap
			// keeps it a turn of its own.
			{OffsetMilliseconds: 3000, DurationMilliseconds: 1000, Text: "Selesai.", Locale: "id",
				Words: []responseWord{{Text: "Selesai", OffsetMilliseconds: 3000, DurationMilliseconds: 1000}}},
		},
	}

	result, err := stitchPieces([]pieceResult{
		{OffsetSeconds: 0, WAVSeconds: 5400, Response: first},
		{OffsetSeconds: 5400, WAVSeconds: 60.5, Response: second},
	}, nil)
	require.NoError(t, err)

	utts := decodeUtterances(t, result.Utterances)
	require.Len(t, utts, 4)

	// Piece 1 labels {1,3} become dense 0,1.
	assert.Equal(t, 0, utts[0].Speaker)
	assert.Equal(t, 1, utts[1].Speaker)
	// Piece 2 starts after them.
	assert.Equal(t, 2, utts[2].Speaker)
	assert.Equal(t, 2, utts[3].Speaker)

	assert.InDelta(t, 5400.25, utts[2].Start, 1e-9)
	assert.InDelta(t, 5401.0, utts[2].End, 1e-9)
	assert.InDelta(t, 5400.25, utts[2].Words[0].Start, 1e-9)
	assert.InDelta(t, 1.0, utts[0].Start, 1e-9)

	assert.Equal(t, "done", result.Status)
	assert.Equal(t, "Halo. Ya. Lanjut. Selesai.", result.FullTranscript)
	assert.Equal(t, 3, result.SpeakerCount)
	assert.Equal(t, 4, result.WordCount)
	assert.Equal(t, []string{"id"}, result.Languages)
	// max(WAV, provider) per piece: 5400 + 60.5.
	assert.InDelta(t, 5460.5, result.AudioDuration, 1e-9)
}

// The utterance JSON is the Speechmatics shape exactly: no confidence key,
// per-word language.
func TestStitchPieces_UtteranceJSONShape(t *testing.T) {
	resp := &transcribeResponse{
		DurationMilliseconds: i64Ptr(2000),
		Phrases: []responsePhrase{{
			OffsetMilliseconds: 0, DurationMilliseconds: 1500, Text: "Good morning.", Locale: "en-US", Speaker: intPtr(0),
			Words: []responseWord{
				{Text: "Good", OffsetMilliseconds: 0, DurationMilliseconds: 500},
				{Text: "morning", OffsetMilliseconds: 500, DurationMilliseconds: 1000},
			},
		}},
	}
	result, err := stitchPieces([]pieceResult{{WAVSeconds: 2, Response: resp}}, nil)
	require.NoError(t, err)

	assert.JSONEq(t, `[{
		"speaker": 0, "start": 0, "end": 1.5, "text": "Good morning.", "language": "en",
		"words": [
			{"word": "Good", "start": 0, "end": 0.5, "language": "en"},
			{"word": "morning", "start": 0.5, "end": 1.5, "language": "en"}
		]
	}]`, string(result.Utterances))
}

// With diarization off nothing carries a speaker; every piece stays on 0
// instead of each piece inventing a new person.
func TestStitchPieces_NoDiarizationKeepsOneSpeaker(t *testing.T) {
	piece := func() *transcribeResponse {
		return &transcribeResponse{DurationMilliseconds: i64Ptr(1000), Phrases: []responsePhrase{
			{Text: "satu dua", Locale: "id"},
		}}
	}
	result, err := stitchPieces([]pieceResult{
		{WAVSeconds: 1, Response: piece()},
		{OffsetSeconds: 1, WAVSeconds: 1, Response: piece()},
	}, nil)
	require.NoError(t, err)
	assert.Equal(t, 1, result.SpeakerCount)
	assert.Equal(t, 4, result.WordCount) // text fallback: no word timings
}

// Silence is an honest empty transcript; a body with no transcript shape is
// refused so it can never complete a job as "empty".
func TestCheckResponseShape(t *testing.T) {
	require.NoError(t, checkResponseShape(&transcribeResponse{DurationMilliseconds: i64Ptr(8000)}))
	require.ErrorIs(t, checkResponseShape(&transcribeResponse{}), domain.ErrInternal)

	result, err := stitchPieces([]pieceResult{{WAVSeconds: 8, Response: &transcribeResponse{DurationMilliseconds: i64Ptr(8000)}}}, nil)
	require.NoError(t, err)
	assert.Equal(t, "done", result.Status)
	assert.Empty(t, result.FullTranscript)
	assert.Equal(t, 0, result.WordCount)
	assert.InDelta(t, 8.0, result.AudioDuration, 1e-9)
}

func TestNormalizeLocale(t *testing.T) {
	tests := []struct{ in, want string }{
		{"id", "id"}, {"en-US", "en"}, {"zh-CN", "zh"}, {"zh-Hant-TW", "zh"}, {"yue", "yue"},
		{"FIL", "fil"}, {"  ms\t", "ms"}, {"", ""}, {"x", ""}, {"1d", ""}, {"toolonglanguage", ""},
	}
	for _, tt := range tests {
		assert.Equal(t, tt.want, normalizeLocale(tt.in), "input %q", tt.in)
	}
}

// Provider timings are untrusted: negative values count as 0, nothing reaches
// past the piece's WAV duration plus the tolerance, and the billed duration is
// the WAV duration (floor) raised by the provider only within the tolerance.
func TestStitchPieces_ClampsUntrustedTimings(t *testing.T) {
	absurd := &transcribeResponse{
		DurationMilliseconds: i64Ptr(1_000_000_000_000),
		Phrases: []responsePhrase{
			{OffsetMilliseconds: -5000, DurationMilliseconds: -100, Text: "Awal.", Locale: "id", Speaker: intPtr(0),
				Words: []responseWord{{Text: "Awal", OffsetMilliseconds: -5000, DurationMilliseconds: -100}}},
			{OffsetMilliseconds: 9000, DurationMilliseconds: 1_000_000_000_000, Text: "Akhir.", Locale: "id", Speaker: intPtr(1),
				Words: []responseWord{{Text: "Akhir", OffsetMilliseconds: 1_000_000_000_000_000, DurationMilliseconds: 5}}},
		},
	}
	short := &transcribeResponse{DurationMilliseconds: i64Ptr(1000), Phrases: []responsePhrase{
		{OffsetMilliseconds: 500, DurationMilliseconds: 500, Text: "Lanjut.", Locale: "id"},
	}}

	result, err := stitchPieces([]pieceResult{
		{OffsetSeconds: 0, WAVSeconds: 10, Response: absurd},
		{OffsetSeconds: 10, WAVSeconds: 20, Response: short},
	}, nil)
	require.NoError(t, err)

	utts := decodeUtterances(t, result.Utterances)
	require.Len(t, utts, 3)
	assert.InDelta(t, 0.0, utts[0].Start, 1e-9)
	assert.InDelta(t, 0.0, utts[0].End, 1e-9)
	assert.InDelta(t, 0.0, utts[0].Words[0].Start, 1e-9)
	assert.InDelta(t, 9.0, utts[1].Start, 1e-9)
	assert.InDelta(t, 10+timingToleranceSeconds, utts[1].End, 1e-9)
	assert.InDelta(t, 10+timingToleranceSeconds, utts[1].Words[0].Start, 1e-9)
	assert.InDelta(t, 10+timingToleranceSeconds, utts[1].Words[0].End, 1e-9)
	assert.InDelta(t, 10.5, utts[2].Start, 1e-9)

	// Piece 1: the provider's absurd duration counts only to WAV + tolerance.
	// Piece 2: the provider's 1 s never undercuts the 20 s WAV.
	assert.InDelta(t, 10+timingToleranceSeconds+20, result.AudioDuration, 1e-9)
}
