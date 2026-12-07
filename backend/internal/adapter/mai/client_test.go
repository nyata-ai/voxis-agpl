package mai

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/adapter/ffmpeg"
	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// readParts returns the multipart parts of r by form name. It runs inside
// http handlers, so it reports problems with t.Errorf, never require.
func readParts(t *testing.T, r *http.Request) map[string][]byte {
	t.Helper()
	parts := make(map[string][]byte, 2)
	_, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil {
		t.Errorf("parse multipart content type: %v", err)
		return parts
	}
	reader := multipart.NewReader(r.Body, params["boundary"])
	for i := 0; i < 10; i++ {
		part, partErr := reader.NextPart()
		if partErr != nil {
			break
		}
		data, readErr := io.ReadAll(part)
		if readErr != nil {
			t.Errorf("read part: %v", readErr)
		}
		parts[part.FormName()] = data
	}
	return parts
}

// spoolEntries lists the files left in the client's spool dir.
func spoolEntries(t *testing.T, c *Client) []os.DirEntry {
	t.Helper()
	entries, err := os.ReadDir(c.spoolDir)
	require.NoError(t, err)
	return entries
}

// End to end against a recorded-style (synthetic) response: two pieces, stray
// language tag remapped, speakers offset, staged plaintext and transcoded
// pieces removed afterwards.
func TestTranscribe_EndToEnd(t *testing.T) {
	fixtures := [][]byte{readFixture(t, "piece_code_switched.json"), readFixture(t, "piece_second.json")}
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		parts := readParts(t, r)
		assert.Contains(t, string(parts["definition"]), `"profanityFilterMode":"None"`)
		assert.Contains(t, string(parts["definition"]), `"phraseList":{"phrases":["anggaran"]}`)
		assert.True(t, bytes.HasPrefix(parts["audio"], []byte("RIFF")))
		_, _ = w.Write(fixtures[n-1]) //nolint:errcheck // test server
	}))
	defer srv.Close()

	splitter := &fakeSplitter{seconds: []float64{20, 6}}
	c := newTestClient(t, srv, splitter, testConfig())

	token, err := c.Upload(context.Background(), strings.NewReader("source audio bytes"), "meeting.m4a", "audio/mp4")
	require.NoError(t, err)
	require.Len(t, spoolEntries(t, c), 1)

	result, err := c.Transcribe(context.Background(), port.TranscriptionRequest{
		AudioURL:    token,
		Diarization: true,
		Vocabulary:  []port.VocabTerm{{Value: "anggaran"}},
		Reference:   "trans-1",
	})
	require.NoError(t, err)

	assert.Equal(t, int32(2), calls.Load())
	assert.Equal(t, maxPieceSeconds, splitter.maxSec)
	assert.True(t, splitter.inputSaw, "the transcoder must read the staged file")
	assert.Empty(t, spoolEntries(t, c), "staged plaintext must be removed")
	leftovers, err := filepath.Glob(filepath.Join(c.workRoot, "voxis-transcribe-chunks-*"))
	require.NoError(t, err)
	assert.Empty(t, leftovers, "transcoded pieces must be removed")

	utts := decodeUtterances(t, result.Utterances)
	// Piece 1 alternates speakers, so its four phrases stay four turns; piece
	// 2's two phrases (same speaker, 0.8 s apart) merge into one.
	require.Len(t, utts, 5)
	assert.Equal(t, []string{"id", "id", "en", "id", "id"}, languagesOf(utts), "the stray 'tr' tag is remapped")
	assert.Equal(t, []int{0, 1, 0, 1, 2}, []int{
		utts[0].Speaker, utts[1].Speaker, utts[2].Speaker, utts[3].Speaker, utts[4].Speaker,
	})
	assert.Equal(t, "Sudah jelas. Terima kasih semuanya.", utts[4].Text)
	assert.InDelta(t, 20.2, utts[4].Start, 1e-9, "piece 2 is offset by piece 1's WAV duration")
	assert.Equal(t, []string{"en", "id"}, result.Languages)
	assert.Equal(t, 3, result.SpeakerCount)
	assert.Equal(t, 54, result.WordCount)
	assert.InDelta(t, 26.0, result.AudioDuration, 1e-9)
	assert.True(t, strings.HasPrefix(result.FullTranscript, "Selamat pagi semuanya"))
}

// Every failure path removes the staged plaintext too.
func TestTranscribe_RemovesSpoolOnFailure(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer srv.Close()

	for name, splitter := range map[string]*fakeSplitter{
		"transcode fails": {err: errors.New("ffmpeg exploded")},
		"provider fails":  {seconds: []float64{1}},
	} {
		t.Run(name, func(t *testing.T) {
			c := newTestClient(t, srv, splitter, testConfig())
			token, err := c.Upload(context.Background(), strings.NewReader("x"), "a.mp3", "audio/mpeg")
			require.NoError(t, err)

			_, err = c.Transcribe(context.Background(), port.TranscriptionRequest{AudioURL: token})
			require.Error(t, err)
			assert.Empty(t, spoolEntries(t, c))
		})
	}
}

func TestTranscribe_ErrorClasses(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer srv.Close()
	ctx := context.Background()

	c := newTestClient(t, srv, &fakeSplitter{seconds: []float64{1}}, testConfig())
	token, err := c.Upload(ctx, strings.NewReader("x"), "", "")
	require.NoError(t, err)
	_, err = c.Transcribe(ctx, port.TranscriptionRequest{AudioURL: token})
	require.ErrorIs(t, err, domain.ErrUnauthorized)

	// A transcoder failure is not the user's fault: retryable, not permanent.
	c = newTestClient(t, srv, &fakeSplitter{err: errors.New("boom")}, testConfig())
	token, err = c.Upload(ctx, strings.NewReader("x"), "", "")
	require.NoError(t, err)
	_, err = c.Transcribe(ctx, port.TranscriptionRequest{AudioURL: token})
	require.ErrorIs(t, err, domain.ErrInternal)
	require.NotErrorIs(t, err, domain.ErrInvalidInput)

	// Too many pieces is permanent.
	c = newTestClient(t, srv, &fakeSplitter{seconds: make([]float64, maxPieces+1)}, testConfig())
	token, err = c.Upload(ctx, strings.NewReader("x"), "", "")
	require.NoError(t, err)
	_, err = c.Transcribe(ctx, port.TranscriptionRequest{AudioURL: token})
	require.ErrorIs(t, err, domain.ErrInvalidInput)
}

// After a long Retry-After the client stops before transcoding or sending: a
// snoozed job that wakes while the quota is still spent costs nothing, and the
// staged plaintext is still removed.
func TestTranscribe_QuotaBlockSkipsWorkUntilRetryAfter(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.Header().Set("Retry-After", "3600")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer srv.Close()
	splitter := &fakeSplitter{seconds: []float64{1}}
	c := newTestClient(t, srv, splitter, testConfig())

	transcribe := func() *domain.RetryAfterError {
		token, err := c.Upload(context.Background(), strings.NewReader("x"), "", "")
		require.NoError(t, err)
		_, err = c.Transcribe(context.Background(), port.TranscriptionRequest{AudioURL: token})
		var retryAfterErr *domain.RetryAfterError
		require.ErrorAs(t, err, &retryAfterErr)
		require.ErrorIs(t, err, domain.ErrRateLimited)
		assert.Empty(t, spoolEntries(t, c), "staged plaintext must be removed")
		return retryAfterErr
	}

	first := transcribe()
	assert.Equal(t, time.Hour, first.RetryAfter)
	require.Equal(t, int32(1), calls.Load())
	require.Equal(t, 1, splitter.calls)

	second := transcribe()
	assert.Equal(t, int32(1), calls.Load(), "nothing is sent while the quota is spent")
	assert.Equal(t, 1, splitter.calls, "nothing is transcoded either")
	assert.Greater(t, second.RetryAfter, 59*time.Minute)
	assert.LessOrEqual(t, second.RetryAfter, time.Hour, "the remaining wait, not a fresh hour")
}

// A Retry-After far past a day blocks for at most maxQuotaBlock.
func TestBlockForQuota_CapsAndNeverShortens(t *testing.T) {
	c := &Client{}
	c.blockForQuota(365 * 24 * time.Hour)
	assert.LessOrEqual(t, c.quotaWait(), maxQuotaBlock)
	assert.Greater(t, c.quotaWait(), maxQuotaBlock-time.Minute)

	c.blockForQuota(time.Minute)
	assert.Greater(t, c.quotaWait(), maxQuotaBlock-time.Minute, "a shorter block does not cut a longer one")
}

// All requests share one budget so transcode plus requests stay inside the
// worker's River timeout; running out is a retryable error, not a quota answer.
func TestTranscribe_RequestBudgetExhausted(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-time.After(time.Second):
		}
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{seconds: []float64{1, 1}}, testConfig(),
		withRequestBudget(200*time.Millisecond))

	token, err := c.Upload(context.Background(), strings.NewReader("x"), "", "")
	require.NoError(t, err)
	started := time.Now()
	_, err = c.Transcribe(context.Background(), port.TranscriptionRequest{AudioURL: token})

	require.ErrorIs(t, err, domain.ErrInternal)
	require.NotErrorIs(t, err, domain.ErrInvalidInput)
	var retryAfterErr *domain.RetryAfterError
	require.NotErrorAs(t, err, &retryAfterErr)
	assert.Contains(t, err.Error(), "request budget")
	assert.Less(t, time.Since(started), 900*time.Millisecond, "the budget, not the per-attempt timeout, ends the call")
	assert.Empty(t, spoolEntries(t, c))
}

// A token is attacker-shaped input: it must name a file in this client's spool.
func TestTranscribe_RejectsForeignToken(t *testing.T) {
	srv := httptest.NewTLSServer(http.NotFoundHandler())
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{seconds: []float64{1}}, testConfig())

	victim := filepath.Join(t.TempDir(), "audio-1.bin")
	require.NoError(t, os.WriteFile(victim, []byte("keep me"), 0o600))

	for _, token := range []string{"https://example.com/x", spoolTokenPrefix + victim, spoolTokenPrefix} {
		_, err := c.Transcribe(context.Background(), port.TranscriptionRequest{AudioURL: token})
		require.ErrorIs(t, err, domain.ErrInvalidInput)
	}
	_, err := os.Stat(victim)
	require.NoError(t, err, "a foreign path must never be deleted")
}

// A phrase list the provider rejects is dropped and the piece resent once;
// later pieces go without it.
func TestTranscribe_PhraseListFallback(t *testing.T) {
	var calls atomic.Int32
	var withList atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if strings.Contains(string(readParts(t, r)["definition"]), "phraseList") {
			withList.Add(1)
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, `{"error":{"code":"InvalidArgument","innerError":{"code":"InvalidParameterValue"}}}`) //nolint:errcheck // test server
			return
		}
		_, _ = io.WriteString(w, okBody) //nolint:errcheck // test server
	}))
	defer srv.Close()

	c := newTestClient(t, srv, &fakeSplitter{seconds: []float64{1, 1}}, testConfig())
	token, err := c.Upload(context.Background(), strings.NewReader("x"), "", "")
	require.NoError(t, err)

	_, err = c.Transcribe(context.Background(), port.TranscriptionRequest{
		AudioURL: token, Vocabulary: []port.VocabTerm{{Value: "akta"}},
	})
	require.NoError(t, err)
	assert.Equal(t, int32(3), calls.Load())
	assert.Equal(t, int32(1), withList.Load())
}

func TestAsyncHalfOfThePort(t *testing.T) {
	c := &Client{}
	_, err := c.Submit(context.Background(), port.TranscriptionRequest{})
	require.ErrorIs(t, err, domain.ErrInternal)
	_, err = c.GetStatus(context.Background(), "x")
	require.ErrorIs(t, err, domain.ErrInternal)
	require.NoError(t, c.Delete(context.Background(), "x"))
	require.NoError(t, c.ConfirmDeleted(context.Background(), "x"))
}

// With the real sandbox-aware ffmpeg adapter, whatever goes in, a 16 kHz mono
// 16-bit WAV goes out. Skipped where ffmpeg is not installed.
func TestTranscribe_RealFFmpegTranscode(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	source := filepath.Join(t.TempDir(), "in.mp3")
	//nolint:gosec // test binary path
	gen := exec.CommandContext(context.Background(), "ffmpeg", "-f", "lavfi",
		"-i", "sine=frequency=440:sample_rate=44100", "-ac", "2", "-t", "3", "-y", source)
	require.NoError(t, gen.Run())

	var sawAudio []byte
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sawAudio = readParts(t, r)["audio"]
		_, _ = io.WriteString(w, `{"durationMilliseconds":3000,"phrases":[]}`) //nolint:errcheck // test server
	}))
	defer srv.Close()
	c := newTestClient(t, srv, ffmpeg.New(discardLogger()), testConfig())

	f, err := os.Open(source) //nolint:gosec // test temp file
	require.NoError(t, err)
	defer f.Close() //nolint:errcheck // test
	token, err := c.Upload(context.Background(), f, "in.mp3", "audio/mpeg")
	require.NoError(t, err)

	result, err := c.Transcribe(context.Background(), port.TranscriptionRequest{AudioURL: token})
	require.NoError(t, err)

	n, err := parseWAV(bytes.NewReader(sawAudio), int64(len(sawAudio)))
	require.NoError(t, err, "the provider must receive 16 kHz mono 16-bit PCM")
	assert.InDelta(t, 3.0, float64(n)/32000, 0.1)
	assert.InDelta(t, 3.0, result.AudioDuration, 0.1)
}
