package mai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

func definitionClient(model string) *Client {
	cfg := testConfig()
	cfg.Model = model
	return &Client{cfg: cfg, logger: discardLogger()}
}

// The definition is the whole provider contract, so its exact shape is pinned:
// profanity filter explicitly off, no locales, word timestamps, the configured
// model and style.
func TestBuildDefinition_ExactShape(t *testing.T) {
	c := definitionClient(ModelMAI25)

	got, err := c.buildDefinition(port.TranscriptionRequest{
		Diarization: true,
		Languages:   []string{"id", "en"}, // must NOT become "locales"
	}, true)
	require.NoError(t, err)

	assert.JSONEq(t, `{
		"enhancedMode": {
			"enabled": true,
			"model": "MAI-Transcribe-2.5",
			"modelOptions": {"timestamps": "word", "transcribeStyle": "clean"}
		},
		"diarization": {"enabled": true},
		"profanityFilterMode": "None"
	}`, string(got))
	assert.NotContains(t, string(got), "locales")
}

func TestBuildDefinition_NoDiarizationOmitsBlock(t *testing.T) {
	c := definitionClient(ModelMAI2)
	c.cfg.TranscribeStyle = StyleVerbatim

	got, err := c.buildDefinition(port.TranscriptionRequest{}, true)
	require.NoError(t, err)

	assert.JSONEq(t, `{
		"enhancedMode": {
			"enabled": true,
			"model": "MAI-Transcribe-2",
			"modelOptions": {"timestamps": "word", "transcribeStyle": "verbatim"}
		},
		"profanityFilterMode": "None"
	}`, string(got))
}

func decodePhrases(t *testing.T, def []byte) []string {
	t.Helper()
	var parsed struct {
		PhraseList *struct {
			Phrases []string `json:"phrases"`
		} `json:"phraseList"`
	}
	require.NoError(t, json.Unmarshal(def, &parsed))
	if parsed.PhraseList == nil {
		return nil
	}
	return parsed.PhraseList.Phrases
}

func vocab(values ...string) []port.VocabTerm {
	terms := make([]port.VocabTerm, 0, len(values))
	for _, v := range values {
		terms = append(terms, port.VocabTerm{Value: v, Pronunciations: []string{"ignored"}})
	}
	return terms
}

func TestBuildDefinition_PhraseListDedupesAndSkipsBlank(t *testing.T) {
	c := definitionClient(ModelMAI25)
	got, err := c.buildDefinition(port.TranscriptionRequest{
		Vocabulary: vocab("Mahkamah Agung", " ", "akta", "Mahkamah Agung"),
	}, true)
	require.NoError(t, err)
	assert.Equal(t, []string{"Mahkamah Agung", "akta"}, decodePhrases(t, got))

	without, err := c.buildDefinition(port.TranscriptionRequest{Vocabulary: vocab("akta")}, false)
	require.NoError(t, err)
	assert.Nil(t, decodePhrases(t, without))
}

func TestBuildDefinition_PhraseListCapPerModel(t *testing.T) {
	many := make([]string, 0, 300)
	for i := 0; i < 300; i++ {
		many = append(many, fmt.Sprintf("term%d", i))
	}

	mai2, err := definitionClient(ModelMAI2).buildDefinition(port.TranscriptionRequest{Vocabulary: vocab(many...)}, true)
	require.NoError(t, err)
	phrases := decodePhrases(t, mai2)
	require.Len(t, phrases, maxPhrasesMAI2)
	assert.Equal(t, "term0", phrases[0])
	assert.Equal(t, "term199", phrases[maxPhrasesMAI2-1])

	// MAI-2.5 counts words, not phrases: 2,500 four-word phrases is 10,000
	// words exactly, so the 2,501st is dropped.
	long := make([]string, 0, 2600)
	for i := 0; i < 2600; i++ {
		long = append(long, fmt.Sprintf("alpha beta gamma %d", i))
	}
	mai25, err := definitionClient(ModelMAI25).buildDefinition(port.TranscriptionRequest{Vocabulary: vocab(long...)}, true)
	require.NoError(t, err)
	assert.Len(t, decodePhrases(t, mai25), maxPhraseWords25/4)
}

func TestClassifyStatus(t *testing.T) {
	nested := `{"error":{"code":"InvalidRequest","message":"Audio is too long.","innerError":{"code":"AudioLengthLimitExceeded"}}}`
	tests := []struct {
		name      string
		status    int
		body      string
		wantErr   error
		retryable bool
		contains  string
	}{
		{"401", 401, `{"error":{"code":"Unauthorized"}}`, domain.ErrUnauthorized, false, "Unauthorized"},
		{"403", 403, "", domain.ErrUnauthorized, false, "HTTP 403"},
		{"400 nested", 400, nested, domain.ErrInvalidInput, false, "InvalidRequest/AudioLengthLimitExceeded: Audio is too long."},
		{"413", 413, "", domain.ErrInvalidInput, false, "HTTP 413"},
		{"415 top-level", 415, `{"code":"InvalidAudioFormat","message":"nope"}`, domain.ErrInvalidInput, false, "InvalidAudioFormat: nope"},
		{"422", 422, "not json", domain.ErrInvalidInput, false, "HTTP 422"},
		{"429", 429, `{"error":{"code":"TooManyRequests"}}`, domain.ErrRateLimited, true, "TooManyRequests"},
		{"500", 500, "", domain.ErrInternal, true, "HTTP 500"},
		{"503", 503, "", domain.ErrInternal, true, "HTTP 503"},
		{"408", 408, "", domain.ErrInternal, true, "HTTP 408"},
		{"404", 404, "", domain.ErrInternal, false, "HTTP 404"},
		{"307", 307, "", domain.ErrInternal, false, "redirects are refused"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ce := classifyStatus(tt.status, http.Header{}, strings.NewReader(tt.body), false)
			require.ErrorIs(t, ce.err, tt.wantErr)
			assert.Equal(t, tt.retryable, ce.retryable)
			assert.Contains(t, ce.err.Error(), tt.contains)
		})
	}
}

func TestDescribeProviderError_SanitizesAndBounds(t *testing.T) {
	hostile := `{"error":{"code":"Bad Code\n","message":"line1\nline2\u0000` + strings.Repeat("x", 500) + `"}}`
	got := describeProviderError([]byte(hostile), false)
	assert.NotContains(t, got, "\n")
	assert.NotContains(t, got, "Bad Code") // a code with spaces is dropped, not echoed
	assert.LessOrEqual(t, len([]rune(got)), maxProviderMessageRunes+10)
	assert.Empty(t, describeProviderError(nil, false))
}

func TestRetryAfter(t *testing.T) {
	assert.Equal(t, 7*time.Second, retryAfter(http.Header{"Retry-After": {"7"}}))
	assert.Zero(t, retryAfter(http.Header{"Retry-After": {"-3"}}))
	assert.Zero(t, retryAfter(http.Header{"Retry-After": {"soon"}}))
	assert.Zero(t, retryAfter(http.Header{}))
	future := time.Now().Add(90 * time.Second).UTC().Format(http.TimeFormat)
	assert.InDelta(t, 90, retryAfter(http.Header{"Retry-After": {future}}).Seconds(), 2)
}

// pieceFile writes a one-second WAV piece for transcribePiece tests.
func pieceFile(t *testing.T) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "chunk_0000.wav")
	require.NoError(t, writeWAVFile(p, 1))
	return p
}

const okBody = `{"durationMilliseconds":1000,"phrases":[]}`

func TestTranscribePiece_RetriesTransientThenSucceeds(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		switch calls.Add(1) {
		case 1:
			w.WriteHeader(http.StatusServiceUnavailable)
		case 2:
			w.Header().Set("Retry-After", "0")
			w.WriteHeader(http.StatusTooManyRequests)
		default:
			_, _ = io.WriteString(w, okBody) //nolint:errcheck // test server
		}
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	resp, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
	require.NoError(t, err)
	assert.NotNil(t, resp)
	assert.Equal(t, int32(3), calls.Load())
}

func TestTranscribePiece_GivesUpAfterMaxAttempts(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	_, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
	require.Error(t, err)
	require.ErrorIs(t, err, domain.ErrInternal)
	assert.Equal(t, int32(maxAttempts), calls.Load())
}

func TestTranscribePiece_PermanentErrorsAreNotRetried(t *testing.T) {
	for _, status := range []int{http.StatusBadRequest, http.StatusUnauthorized} {
		t.Run(fmt.Sprint(status), func(t *testing.T) {
			var calls atomic.Int32
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				calls.Add(1)
				w.WriteHeader(status)
			}))
			defer srv.Close()
			c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

			_, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
			require.Error(t, err)
			assert.Equal(t, int32(1), calls.Load())
		})
	}
}

// A Retry-After past the cap (the MAI-2.5 daily quota) ends the attempts at
// once: River reschedules the job rather than a worker sleeping for hours.
func TestTranscribePiece_LongRetryAfterStopsImmediately(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.Header().Set("Retry-After", "3600")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	_, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
	require.ErrorIs(t, err, domain.ErrRateLimited)
	assert.Equal(t, int32(1), calls.Load())

	// The wait travels with the error so the worker can schedule the retry.
	var retryAfterErr *domain.RetryAfterError
	require.ErrorAs(t, err, &retryAfterErr)
	assert.Equal(t, time.Hour, retryAfterErr.RetryAfter)
}

// The same holds when the long Retry-After arrives on the LAST attempt: it
// must still come back as a scheduled retry, not a plain rate-limit error.
func TestTranscribePiece_LongRetryAfterOnFinalAttempt(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if calls.Add(1) < maxAttempts {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Retry-After", "3600")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	_, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
	assert.Equal(t, int32(maxAttempts), calls.Load())
	var retryAfterErr *domain.RetryAfterError
	require.ErrorAs(t, err, &retryAfterErr)
	assert.Equal(t, time.Hour, retryAfterErr.RetryAfter)
	require.ErrorIs(t, err, domain.ErrRateLimited)
}

// A redirect is never followed: Go would copy the subscription-key header to
// the new location. The 3xx is a clear, non-retried error instead.
func TestTranscribePiece_RefusesRedirects(t *testing.T) {
	var calls, followed atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/elsewhere" {
			followed.Add(1)
			_, _ = io.WriteString(w, okBody) //nolint:errcheck // test server
			return
		}
		calls.Add(1)
		w.Header().Set("Location", "/elsewhere")
		w.WriteHeader(http.StatusTemporaryRedirect)
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	_, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
	require.ErrorIs(t, err, domain.ErrInternal)
	assert.Contains(t, err.Error(), "HTTP 307")
	assert.Equal(t, int32(1), calls.Load(), "a redirect is not retried")

	require.ErrorIs(t, c.CheckAuth(context.Background()), domain.ErrInternal, "the probe refuses redirects too")
	assert.Zero(t, followed.Load(), "the key must never reach the redirect target")
}

// A rejected request that carried the phrase list keeps only the provider's
// error code: the message may quote the customer's vocabulary back.
func TestTranscribePiece_RedactsMessageWhenPhraseListSent(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"error":{"code":"InvalidArgument","message":"Phrase 'Kasus Rahasia' is invalid",`+ //nolint:errcheck // test server
			`"innerError":{"code":"InvalidParameterValue"}}}`)
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	_, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", true)
	require.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.Contains(t, err.Error(), "InvalidParameterValue")
	assert.NotContains(t, err.Error(), "Kasus Rahasia")
	assert.NotContains(t, err.Error(), "Phrase")

	_, err = c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "Kasus Rahasia", "without a phrase list the message is kept")
}

func TestTranscribePiece_CanceledContextIsNotRetried(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := c.transcribePiece(ctx, pieceFile(t), []byte(`{}`), "ref", false)
	require.Error(t, err)
	assert.LessOrEqual(t, calls.Load(), int32(1))
}

// The request on the wire: endpoint path + api-version, key header, exact
// Content-Length, and two parts — the WAV audio and the definition JSON.
func TestTranscribePiece_RequestShape(t *testing.T) {
	audio := wavBytes(1, 16000, 1, 16)
	var sawAudio []byte
	var sawDefinition string
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, http.MethodPost, r.Method)
		assert.Equal(t, transcribePath, r.URL.Path)
		assert.Equal(t, apiVersion, r.URL.Query().Get("api-version"))
		assert.Equal(t, "test-key-not-real", r.Header.Get("Ocp-Apim-Subscription-Key"))
		assert.Positive(t, r.ContentLength)

		mediaType, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		assert.NoError(t, err)
		assert.Equal(t, "multipart/form-data", mediaType)
		reader := multipart.NewReader(r.Body, params["boundary"])
		for {
			part, partErr := reader.NextPart()
			if partErr != nil {
				break
			}
			data, _ := io.ReadAll(part) //nolint:errcheck // test server
			switch part.FormName() {
			case "audio":
				assert.Equal(t, "audio.wav", part.FileName())
				assert.Equal(t, "audio/wav", part.Header.Get("Content-Type"))
				sawAudio = data
			case "definition":
				sawDefinition = string(data)
			}
		}
		_, _ = io.WriteString(w, okBody) //nolint:errcheck // test server
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	path := filepath.Join(t.TempDir(), "chunk_0000.wav")
	require.NoError(t, writeWAVFile(path, 1))
	_, err := c.transcribePiece(context.Background(), path, []byte(`{"k":"v"}`), "ref", false)
	require.NoError(t, err)

	assert.True(t, bytes.Equal(audio, sawAudio), "audio part must be the piece bytes verbatim")
	assert.JSONEq(t, `{"k":"v"}`, sawDefinition)
}

func TestTranscribePiece_RejectsNonTranscriptBody(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{}`) //nolint:errcheck // test server
	}))
	defer srv.Close()
	c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

	_, err := c.transcribePiece(context.Background(), pieceFile(t), []byte(`{}`), "ref", false)
	require.ErrorIs(t, err, domain.ErrInternal)
}

func TestCheckAuth(t *testing.T) {
	tests := []struct {
		status  int
		wantErr error
	}{
		{http.StatusOK, nil},
		{http.StatusUnauthorized, domain.ErrUnauthorized},
		{http.StatusInternalServerError, domain.ErrInternal},
	}
	for _, tt := range tests {
		t.Run(fmt.Sprint(tt.status), func(t *testing.T) {
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				assert.Equal(t, http.MethodGet, r.Method)
				assert.Equal(t, "/speechtotext/transcriptions", r.URL.Path)
				assert.Equal(t, "test-key-not-real", r.Header.Get("Ocp-Apim-Subscription-Key"))
				w.WriteHeader(tt.status)
			}))
			defer srv.Close()
			c := newTestClient(t, srv, &fakeSplitter{}, testConfig())

			err := c.CheckAuth(context.Background())
			if tt.wantErr == nil {
				require.NoError(t, err)
				return
			}
			require.ErrorIs(t, err, tt.wantErr)
		})
	}
}
