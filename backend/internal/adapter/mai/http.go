package mai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// apiVersion is the Speech REST version that exposes enhancedMode (MAI).
const apiVersion = "2025-10-15"

// transcribePath is the fast-transcription operation.
const transcribePath = "/speechtotext/transcriptions:transcribe"

// Phrase-list caps per model (Microsoft docs, 2026-12-06): MAI-Transcribe-2
// takes at most 200 keywords, MAI-Transcribe-2.5 at most 10,000 words in total.
const (
	maxPhrasesMAI2   = 200
	maxPhraseWords25 = 10_000
)

// Response body caps. An error body is small. A 30-minute transcript with word
// timestamps is a few MB; 64 MB refuses a pathological body instead of
// buffering it.
const (
	maxErrorBodyBytes    = 16 << 10
	maxResponseBodyBytes = 64 << 20
)

// maxProviderMessageRunes bounds how much of the provider's error message is
// carried into an error. It ends up on the transcription row a user reads.
const maxProviderMessageRunes = 200

// definition is the "definition" multipart part. Field order is the JSON
// order; tests assert the exact shape.
//
// No "locales": MAI accepts a single locale only, and auto-detection is the
// only way it code-switches. profanityFilterMode is sent explicitly because the
// documented default is Masked, and legal users need the words as spoken.
type definition struct {
	EnhancedMode        enhancedMode `json:"enhancedMode"`
	Diarization         *toggle      `json:"diarization,omitempty"`
	ProfanityFilterMode string       `json:"profanityFilterMode"`
	PhraseList          *phraseList  `json:"phraseList,omitempty"`
}

type enhancedMode struct {
	Enabled      bool         `json:"enabled"`
	Model        string       `json:"model"`
	ModelOptions modelOptions `json:"modelOptions"`
}

type modelOptions struct {
	Timestamps      string `json:"timestamps"`
	TranscribeStyle string `json:"transcribeStyle"`
}

type toggle struct {
	Enabled bool `json:"enabled"`
}

type phraseList struct {
	Phrases []string `json:"phrases"`
}

// buildDefinition renders the definition JSON for req. withPhrases=false drops
// the phrase list (used when the provider rejected it).
func (c *Client) buildDefinition(req port.TranscriptionRequest, withPhrases bool) ([]byte, error) {
	def := definition{
		EnhancedMode: enhancedMode{
			Enabled: true,
			Model:   c.cfg.Model,
			ModelOptions: modelOptions{
				Timestamps:      "word",
				TranscribeStyle: c.cfg.TranscribeStyle,
			},
		},
		ProfanityFilterMode: "None",
	}
	if req.Diarization {
		def.Diarization = &toggle{Enabled: true}
	}
	if withPhrases {
		if phrases := capPhrases(req.Vocabulary, c.cfg.Model, c.logger, req.Reference); len(phrases) > 0 {
			def.PhraseList = &phraseList{Phrases: phrases}
		}
	}
	encoded, err := json.Marshal(def)
	if err != nil {
		return nil, fmt.Errorf("mai: marshal definition: %w", err)
	}
	return encoded, nil
}

// capPhrases turns vocabulary terms into a de-duplicated phrase list within the
// model's cap. Only counts are logged — the terms themselves are customer data.
func capPhrases(terms []port.VocabTerm, model string, logger *slog.Logger, reference string) []string {
	if len(terms) == 0 {
		return nil
	}
	phrases := make([]string, 0, len(terms))
	seen := make(map[string]struct{}, len(terms))
	words := 0
	dropped := 0
	for i := range terms {
		value := strings.TrimSpace(terms[i].Value)
		if value == "" {
			continue
		}
		if _, dup := seen[value]; dup {
			continue
		}
		n := len(strings.Fields(value))
		if (model == ModelMAI2 && len(phrases) >= maxPhrasesMAI2) ||
			(model == ModelMAI25 && words+n > maxPhraseWords25) {
			dropped++
			continue
		}
		seen[value] = struct{}{}
		phrases = append(phrases, value)
		words += n
	}
	if dropped > 0 && logger != nil {
		logger.Warn("mai phrase list exceeds the model cap; extra terms dropped",
			"model", model, "kept_terms", len(phrases), "dropped_terms", dropped, "reference", reference)
	}
	return phrases
}

// callError carries one HTTP attempt's outcome: the domain-classified error,
// whether another attempt may help, and the provider's Retry-After.
type callError struct {
	err        error
	retryable  bool
	retryAfter time.Duration
	status     int
}

func (e *callError) Error() string { return e.err.Error() }
func (e *callError) Unwrap() error { return e.err }

// postPiece sends one WAV piece and decodes the transcript. parent is the
// caller's context: when IT is done the attempt is not retryable, whereas this
// attempt's own timeout is.
func (c *Client) postPiece(
	parent context.Context, path string, definitionJSON []byte, redact bool,
) (*transcribeResponse, *callError) {
	ctx, cancel := context.WithTimeout(parent, c.requestTimeout)
	defer cancel()

	if err := c.limiter.Wait(ctx); err != nil {
		return nil, &callError{err: fmt.Errorf("mai: rate limiter: %w", err), retryable: parent.Err() == nil}
	}

	httpReq, closeAudio, err := c.newTranscribeRequest(ctx, path, definitionJSON)
	if err != nil {
		return nil, &callError{err: err}
	}
	defer closeAudio()

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return nil, &callError{err: fmt.Errorf("mai: transcribe request: %w", err), retryable: parent.Err() == nil}
	}
	defer closeBody(resp)

	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return nil, classifyStatus(resp.StatusCode, resp.Header, resp.Body, redact)
	}

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBodyBytes+1))
	if err != nil {
		return nil, &callError{err: fmt.Errorf("mai: read response: %w", err), retryable: parent.Err() == nil}
	}
	if int64(len(raw)) > maxResponseBodyBytes {
		return nil, &callError{err: fmt.Errorf("mai: response exceeds %d bytes: %w", maxResponseBodyBytes, domain.ErrInternal)}
	}
	var decoded transcribeResponse
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return nil, &callError{err: fmt.Errorf("mai: decode response: %w", domain.ErrInternal)}
	}
	if err := checkResponseShape(&decoded); err != nil {
		return nil, &callError{err: err}
	}
	return &decoded, nil
}

// newTranscribeRequest builds the multipart POST for one piece with an exact
// Content-Length: audio part first, then definition, streamed from disk.
// The returned func closes the audio file.
func (c *Client) newTranscribeRequest(
	ctx context.Context, path string, definitionJSON []byte,
) (*http.Request, func(), error) {
	f, err := os.Open(path) //nolint:gosec // transcoder output inside our own temp dir
	if err != nil {
		return nil, nil, fmt.Errorf("mai: open piece: %w", err)
	}
	closeAudio := func() { _ = f.Close() } //nolint:errcheck // read-only file
	stat, err := f.Stat()
	if err != nil {
		closeAudio()
		return nil, nil, fmt.Errorf("mai: stat piece: %w", err)
	}

	head, tail, contentType, err := multipartFraming(definitionJSON)
	if err != nil {
		closeAudio()
		return nil, nil, err
	}
	body := io.MultiReader(bytes.NewReader(head), f, bytes.NewReader(tail))
	url := c.cfg.Endpoint + transcribePath + "?api-version=" + apiVersion

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, url, body)
	if err != nil {
		closeAudio()
		return nil, nil, fmt.Errorf("mai: create request: %w", err)
	}
	httpReq.ContentLength = int64(len(head)) + stat.Size() + int64(len(tail))
	httpReq.Header.Set("Content-Type", contentType)
	httpReq.Header.Set("Accept", "application/json")
	httpReq.Header.Set("Ocp-Apim-Subscription-Key", c.cfg.APIKey)
	return httpReq, closeAudio, nil
}

// multipartFraming returns the bytes before and after the audio payload. The
// writer is driven exactly as if the audio were written between the two
// halves, so the framing is the standard library's, not hand-rolled.
func multipartFraming(definitionJSON []byte) (head, tail []byte, contentType string, err error) {
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)

	header := make(textproto.MIMEHeader, 2)
	header.Set("Content-Disposition", `form-data; name="audio"; filename="audio.wav"`)
	header.Set("Content-Type", "audio/wav")
	if _, err := writer.CreatePart(header); err != nil {
		return nil, nil, "", fmt.Errorf("mai: create audio part: %w", err)
	}
	head = append([]byte(nil), buf.Bytes()...)
	buf.Reset()

	if err := writer.WriteField("definition", string(definitionJSON)); err != nil {
		return nil, nil, "", fmt.Errorf("mai: write definition part: %w", err)
	}
	if err := writer.Close(); err != nil {
		return nil, nil, "", fmt.Errorf("mai: close multipart: %w", err)
	}
	return head, append([]byte(nil), buf.Bytes()...), writer.FormDataContentType(), nil
}

// providerError is the error body. Microsoft documents a nested "error"
// object; a top-level code/message is accepted too.
type providerError struct {
	Error   *providerErrorDetail `json:"error"`
	Code    string               `json:"code"`
	Message string               `json:"message"`
}

type providerErrorDetail struct {
	Code       string `json:"code"`
	Message    string `json:"message"`
	InnerError *struct {
		Code string `json:"code"`
	} `json:"innerError"`
}

// classifyStatus maps a non-2xx response to a callError. The worker treats
// ErrUnauthorized and ErrInvalidInput as permanent and everything else as a
// River retry, so the mapping below IS the retry policy.
//
// redact drops the provider's free-text message and keeps only its error code.
// It is set when the request carried a phrase list, because a rejection may
// quote the offending terms back, and this error ends up in logs and on the
// transcription row.
func classifyStatus(status int, header http.Header, body io.Reader, redact bool) *callError {
	raw, _ := io.ReadAll(io.LimitReader(body, maxErrorBodyBytes)) //nolint:errcheck // best-effort detail
	detail := describeProviderError(raw, redact)

	switch {
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		return &callError{status: status,
			err: fmt.Errorf("mai: unauthorized (HTTP %d%s): %w", status, detail, domain.ErrUnauthorized)}
	case status == http.StatusBadRequest || status == http.StatusRequestEntityTooLarge ||
		status == http.StatusUnsupportedMediaType || status == http.StatusUnprocessableEntity:
		return &callError{status: status,
			err: fmt.Errorf("mai: request rejected (HTTP %d%s): %w", status, detail, domain.ErrInvalidInput)}
	case status == http.StatusTooManyRequests:
		return &callError{status: status, retryable: true, retryAfter: retryAfter(header),
			err: fmt.Errorf("mai: rate limited (HTTP 429%s): %w", detail, domain.ErrRateLimited)}
	case status >= 500 || status == http.StatusRequestTimeout:
		return &callError{status: status, retryable: true, retryAfter: retryAfter(header),
			err: fmt.Errorf("mai: provider error (HTTP %d%s): %w", status, detail, domain.ErrInternal)}
	case status >= 300 && status <= 399:
		// The client never follows redirects (withoutRedirects), so the key is
		// not forwarded; an Azure Speech endpoint has no reason to send one, so
		// retrying in-process cannot help. Not retryable here; the message
		// points the operator at MAI_ENDPOINT.
		return &callError{status: status,
			err: fmt.Errorf("mai: endpoint answered with a redirect (HTTP %d); redirects are refused, "+
				"check MAI_ENDPOINT: %w", status, domain.ErrInternal)}
	default:
		return &callError{status: status,
			err: fmt.Errorf("mai: unexpected status (HTTP %d%s): %w", status, detail, domain.ErrInternal)}
	}
}

// describeProviderError renders the provider's codes and a bounded, sanitized
// message as ", Code/InnerCode: message", or "" when the body says nothing
// usable. Codes are restricted to identifier characters; the message has
// control characters removed and is truncated. codeOnly keeps just the most
// specific code (the inner one when present) and no message at all.
func describeProviderError(raw []byte, codeOnly bool) string {
	var body providerError
	if len(raw) == 0 || json.Unmarshal(raw, &body) != nil {
		return ""
	}
	code, inner, message := body.Code, "", body.Message
	if body.Error != nil {
		code, message = body.Error.Code, body.Error.Message
		if body.Error.InnerError != nil {
			inner = body.Error.InnerError.Code
		}
	}
	if codeOnly {
		if specific := sanitizeCode(inner); specific != "" {
			return ", " + specific
		}
		if outer := sanitizeCode(code); outer != "" {
			return ", " + outer
		}
		return ""
	}
	codes := sanitizeCode(code)
	if inner = sanitizeCode(inner); inner != "" {
		if codes != "" {
			codes += "/"
		}
		codes += inner
	}
	message = sanitizeMessage(message)
	switch {
	case codes != "" && message != "":
		return ", " + codes + ": " + message
	case codes != "":
		return ", " + codes
	case message != "":
		return ": " + message
	default:
		return ""
	}
}

const maxCodeLen = 64

func sanitizeCode(code string) string {
	code = strings.TrimSpace(code)
	if code == "" || len(code) > maxCodeLen {
		return ""
	}
	for _, r := range code {
		if !isCodeRune(r) {
			return ""
		}
	}
	return code
}

// isCodeRune reports whether r may appear in a provider error code.
func isCodeRune(r rune) bool {
	switch {
	case r == '_', r == '-', r == '.':
		return true
	case r >= '0' && r <= '9', r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z':
		return true
	default:
		return false
	}
}

func sanitizeMessage(message string) string {
	cleaned := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, message)
	cleaned = strings.Join(strings.Fields(cleaned), " ")
	runes := []rune(cleaned)
	if len(runes) > maxProviderMessageRunes {
		return string(runes[:maxProviderMessageRunes]) + "..."
	}
	return cleaned
}

// retryAfter reads Retry-After in either the seconds or the HTTP-date form,
// returning 0 when absent, malformed or in the past.
func retryAfter(header http.Header) time.Duration {
	raw := strings.TrimSpace(header.Get("Retry-After"))
	if raw == "" {
		return 0
	}
	if seconds, err := strconv.Atoi(raw); err == nil {
		if seconds < 0 {
			return 0
		}
		return time.Duration(seconds) * time.Second
	}
	when, err := http.ParseTime(raw)
	if err != nil {
		return 0
	}
	if d := time.Until(when); d > 0 {
		return d
	}
	return 0
}

// closeBody drains and closes a response body so the connection can be reused.
func closeBody(resp *http.Response) {
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, maxErrorBodyBytes)) //nolint:errcheck // best-effort drain
	_ = resp.Body.Close()                                                    //nolint:errcheck // best-effort close
}
