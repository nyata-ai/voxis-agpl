package mai

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"sort"
	"sync"
	"time"

	"golang.org/x/time/rate"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// Piece limits. Microsoft caps one request at under 2 hours AND under 250 MB,
// but the real ceiling is lower: in the 2026-12-06 eval MAI-Transcribe-2.5
// answered HTTP 408 {"code":"Timeout"} after exactly 600 s on 68-, 97- and
// 99-minute requests (repeatably, both styles), while 88-minute and shorter
// files sometimes passed. The same files split into 45-minute pieces answered
// in 5-29 s each. 30-minute pieces keep a wide margin below that server-side
// 10-minute processing limit; a 30-minute 16 kHz mono 16-bit WAV is ~58 MB.
const (
	maxPieceSeconds = 30 * 60
	maxPieceBytes   = 250_000_000
	// maxPieces bounds the piece loop: 48 pieces is 24 hours of audio, far past
	// any real recording. A longer file fails permanently rather than running
	// for most of a day.
	maxPieces = 48
	// minTrailingPieceSeconds drops a sliver the segmenter can leave at the very
	// end; sending a few milliseconds of audio only invites EmptyAudioFile.
	minTrailingPieceSeconds = 0.1
)

// Timeouts and retries. One 30-minute piece normally answers in under 30 s;
// the service itself gives up with 408 at 600 s, so 11 minutes is the client
// ceiling per attempt. A retried 408 is the expensive case: unbounded, a
// 3-hour file (6 pieces) x 3 attempts x 11 minutes is 198 minutes of requests
// alone, past the transcribe worker's 2-hour River timeout, which would kill
// the job mid-request with no clear error.
//
// The budget per Transcribe call is therefore:
//
//	transcode        <= transcodeTimeout     30 min
//	all requests     <= defaultRequestBudget 70 min (attempts, waits, limiter)
//	total            <= 100 min
//
// which leaves 20 minutes of the 2-hour River timeout for decrypting and
// enhancing the audio before Transcribe and persisting the result after it.
// Exhausting the request budget is a retryable failure, not a quota answer.
const (
	defaultRequestTimeout = 11 * time.Minute
	transcodeTimeout      = 30 * time.Minute
	defaultRequestBudget  = 70 * time.Minute
	shortCallTimeout      = 30 * time.Second
	maxAttempts           = 3
	defaultBackoffBase    = 2 * time.Second
	// maxRetryWait caps a single wait. A Retry-After beyond it (the MAI-2.5
	// daily audio-hour quota answers 429 for hours) ends the attempts and lets
	// River reschedule the job instead of holding a worker slot asleep.
	maxRetryWait = 2 * time.Minute
	// maxQuotaBlock caps how long one long Retry-After keeps this process from
	// sending anything (see Client.quotaBlockedUntil). A genuine daily-quota
	// answer is under a day; the cap stops a malformed header from wedging the
	// provider until restart.
	maxQuotaBlock = 24 * time.Hour
)

// requestsPerSecond is the per-process client-side limit. The default resource
// quota is 600 requests/minute; each request carries up to 30 minutes of
// audio, so this only guards against a burst of tiny jobs.
const requestsPerSecond = 5

// WAVSplitter transcodes any input to 16-bit 16 kHz mono PCM WAV pieces of at
// most maxDurationSec each, in chronological order. ffmpeg.Stitcher (sandbox
// aware) implements it via port.AudioChunker; tests inject a fake.
type WAVSplitter interface {
	SplitByDurationWAV(ctx context.Context, inputPath, outputDir string, maxDurationSec int) ([]string, error)
}

// Client implements port.TranscriptionProvider and
// port.SyncTranscriptionProvider for MAI-Transcribe.
type Client struct {
	cfg            Config
	splitter       WAVSplitter
	httpClient     *http.Client
	spoolRoot      string
	spoolDir       string
	workRoot       string
	maxSpoolBytes  int64
	requestTimeout time.Duration
	requestBudget  time.Duration
	backoffBase    time.Duration
	limiter        *rate.Limiter
	logger         *slog.Logger

	// quotaBlockedUntil is set from the last long Retry-After. Until then
	// Transcribe answers with a *domain.RetryAfterError before transcoding or
	// sending anything: every request would hit the same quota, and a snoozed
	// job would otherwise re-transcode its whole file (and re-pay any pieces
	// before the refused one) on every wake-up.
	quotaMu           sync.Mutex
	quotaBlockedUntil time.Time
}

// Option configures a Client.
type Option func(*Client)

// WithHTTPClient sets a custom HTTP client (used by tests).
func WithHTTPClient(hc *http.Client) Option {
	return func(c *Client) { c.httpClient = hc }
}

// WithLogger sets a custom structured logger.
func WithLogger(l *slog.Logger) Option {
	return func(c *Client) { c.logger = l }
}

// withSpoolRoot overrides where the per-process spool dir and the transcode
// work dirs are created. Unexported: production always uses os.TempDir().
func withSpoolRoot(dir string) Option {
	return func(c *Client) {
		c.spoolRoot = dir
		c.workRoot = dir
	}
}

// withBackoffBase shortens retry waits so tests run fast.
func withBackoffBase(d time.Duration) Option {
	return func(c *Client) { c.backoffBase = d }
}

// withRequestTimeout shortens the per-attempt deadline in tests.
func withRequestTimeout(d time.Duration) Option {
	return func(c *Client) { c.requestTimeout = d }
}

// withRequestBudget shortens the overall request deadline in tests.
func withRequestBudget(d time.Duration) Option {
	return func(c *Client) { c.requestBudget = d }
}

// NewClient creates an MAI client. splitter is required: every request is a
// transcoded 16 kHz mono WAV piece. It mints this process's spool directory
// and sweeps the ones earlier processes left behind.
func NewClient(cfg Config, splitter WAVSplitter, opts ...Option) (*Client, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	if splitter == nil {
		return nil, fmt.Errorf("mai: a WAV transcoder is required: %w", domain.ErrInvalidInput)
	}
	c := &Client{
		cfg:      cfg,
		splitter: splitter,
		// No client-level Timeout: each call sets its own context deadline.
		httpClient:     &http.Client{},
		spoolRoot:      os.TempDir(),
		workRoot:       os.TempDir(),
		maxSpoolBytes:  maxSpoolBytes,
		requestTimeout: defaultRequestTimeout,
		requestBudget:  defaultRequestBudget,
		backoffBase:    defaultBackoffBase,
		limiter:        rate.NewLimiter(requestsPerSecond, requestsPerSecond),
		logger:         slog.Default(),
	}
	for _, opt := range opts {
		opt(c)
	}
	c.httpClient = withoutRedirects(c.httpClient)

	dir, err := os.MkdirTemp(c.spoolRoot, spoolDirPrefix)
	if err != nil {
		return nil, fmt.Errorf("mai: create spool dir: %w", err)
	}
	c.spoolDir = dir
	sweepStaleSpoolDirs(c.spoolRoot, c.spoolDir, staleSpoolDirMaxAge, c.logger)
	return c, nil
}

// withoutRedirects returns a copy of hc that never follows a redirect. Go
// copies custom headers such as Ocp-Apim-Subscription-Key onto the redirected
// request, so following one would hand the key to wherever Location points.
// The 3xx comes back as the response and classifyStatus refuses it. Copying
// keeps an injected client's transport without mutating the caller's value.
func withoutRedirects(hc *http.Client) *http.Client {
	clone := *hc
	clone.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &clone
}

// Upload stages the audio locally and returns an opaque token for Transcribe.
// Nothing leaves the process here. filename and contentType are unused: the
// audio is always re-encoded to WAV before it is sent.
func (c *Client) Upload(_ context.Context, src io.Reader, _, _ string) (string, error) {
	path, err := spoolFile(c.spoolDir, src, c.maxSpoolBytes, c.logger)
	if err != nil {
		return "", err
	}
	return spoolToken(path), nil
}

// errSynchronous is what the asynchronous half of the port answers.
var errSynchronous = fmt.Errorf("mai: MAI is synchronous; use Transcribe: %w", domain.ErrInternal)

// Submit is not supported: MAI answers synchronously through Transcribe.
func (c *Client) Submit(context.Context, port.TranscriptionRequest) (string, error) {
	return "", errSynchronous
}

// GetStatus is not supported: there is never a provider job to poll.
func (c *Client) GetStatus(context.Context, string) (*port.TranscriptionResult, error) {
	return nil, errSynchronous
}

// Delete is a no-op: fast transcription keeps no data after it responds.
func (c *Client) Delete(context.Context, string) error { return nil }

// ConfirmDeleted is trivially true for the same reason.
func (c *Client) ConfirmDeleted(context.Context, string) error { return nil }

// Transcribe transcodes the staged audio, sends it in pieces of at most 30
// minutes, and returns the stitched result. req.AudioURL must be the token
// Upload returned. The staged plaintext and every transcoded piece are removed
// on every exit path.
//
// Nothing is cached across calls: when a piece fails after earlier pieces
// succeeded, the retry transcodes and sends every piece again, so Microsoft
// bills those earlier pieces twice. The quota check below stops a snoozed job
// from repeating that on every wake-up while the quota is known to be spent.
func (c *Client) Transcribe(ctx context.Context, req port.TranscriptionRequest) (*port.TranscriptionResult, error) {
	path, err := parseSpoolToken(req.AudioURL, c.spoolDir)
	if err != nil {
		return nil, err
	}
	defer removeSpoolFile(path, c.logger)

	if wait := c.quotaWait(); wait > 0 {
		c.logger.Info("MAI quota still exhausted; not transcoding or sending",
			"reference", req.Reference, "retry_after_seconds", int(wait.Seconds()))
		return nil, &domain.RetryAfterError{RetryAfter: wait,
			Err: fmt.Errorf("mai: quota exhausted; waiting out the provider's Retry-After: %w", domain.ErrRateLimited)}
	}

	if req.ExpectedSpeakers > 0 {
		c.logger.Info("mai cannot constrain diarization to a declared speaker count; using provider defaults",
			"expected_speakers", req.ExpectedSpeakers, "reference", req.Reference)
	}

	workDir, err := os.MkdirTemp(c.workRoot, "voxis-transcribe-chunks-*")
	if err != nil {
		return nil, fmt.Errorf("mai: create transcode dir: %w", err)
	}
	defer func() {
		if rmErr := os.RemoveAll(workDir); rmErr != nil {
			c.logger.Warn("failed to remove MAI transcode dir", "error", rmErr)
		}
	}()

	pieces, err := c.transcode(ctx, path, workDir)
	// The plaintext is no longer needed once the pieces exist.
	removeSpoolFile(path, c.logger)
	if err != nil {
		return nil, err
	}

	results, err := c.sendWithinBudget(ctx, req, pieces)
	if err != nil {
		return nil, err
	}
	return stitchPieces(results, req.Languages)
}

// sendWithinBudget runs transcribePieces under the shared request budget (see
// defaultRequestBudget). Running out of budget is reported as a retryable
// domain.ErrInternal; the caller's own cancellation and quota answers pass
// through unchanged.
func (c *Client) sendWithinBudget(
	ctx context.Context, req port.TranscriptionRequest, pieces []transcodedPiece,
) ([]pieceResult, error) {
	bctx, cancel := context.WithTimeout(ctx, c.requestBudget)
	defer cancel()

	results, err := c.transcribePieces(bctx, req, pieces)
	if err == nil {
		return results, nil
	}
	var retryAfterErr *domain.RetryAfterError
	if errors.As(err, &retryAfterErr) || ctx.Err() != nil || bctx.Err() == nil {
		return nil, err
	}
	c.logger.Warn("MAI request budget exhausted", "reference", req.Reference,
		"budget_minutes", int(c.requestBudget.Minutes()), "pieces", len(pieces), "error", err)
	return nil, fmt.Errorf("mai: %d pieces did not finish within the %s request budget: %w",
		len(pieces), c.requestBudget, domain.ErrInternal)
}

// quotaWait returns how long the last long Retry-After still has to run, or a
// value <= 0 when nothing blocks.
func (c *Client) quotaWait() time.Duration {
	c.quotaMu.Lock()
	defer c.quotaMu.Unlock()
	return time.Until(c.quotaBlockedUntil)
}

// blockForQuota records a long Retry-After so later calls stop before doing
// any work (see quotaBlockedUntil). A shorter block never cuts a longer one
// already in force.
func (c *Client) blockForQuota(wait time.Duration) {
	until := time.Now().Add(min(wait, maxQuotaBlock))
	c.quotaMu.Lock()
	defer c.quotaMu.Unlock()
	if until.After(c.quotaBlockedUntil) {
		c.quotaBlockedUntil = until
	}
}

// transcodedPiece is one WAV piece on disk.
type transcodedPiece struct {
	path string
	info wavInfo
}

// transcode re-encodes the staged file into ≤30-minute 16 kHz mono WAV pieces
// and validates each one.
func (c *Client) transcode(ctx context.Context, srcPath, workDir string) ([]transcodedPiece, error) {
	tctx, cancel := context.WithTimeout(ctx, transcodeTimeout)
	defer cancel()

	paths, err := c.splitter.SplitByDurationWAV(tctx, srcPath, workDir, maxPieceSeconds)
	if err != nil {
		if ctx.Err() != nil {
			return nil, fmt.Errorf("mai: transcode: %w", ctx.Err())
		}
		// ffmpeg's stderr is logged for operators but kept out of the
		// returned error: on a final attempt that error is stored on the
		// transcription row a user reads.
		c.logger.Warn("MAI transcode failed", "error", err)
		return nil, fmt.Errorf("mai: transcode to 16 kHz mono WAV failed: %w", domain.ErrInternal)
	}
	if len(paths) == 0 {
		return nil, fmt.Errorf("mai: transcode produced no audio: %w", domain.ErrInternal)
	}
	if len(paths) > maxPieces {
		return nil, fmt.Errorf("mai: audio needs %d pieces of %d minutes; the limit is %d: %w",
			len(paths), maxPieceSeconds/60, maxPieces, domain.ErrInvalidInput)
	}
	sort.Strings(paths)

	pieces := make([]transcodedPiece, 0, len(paths))
	for i, p := range paths {
		info, infoErr := readWAVInfo(p)
		if infoErr != nil {
			return nil, infoErr
		}
		if info.SizeBytes >= maxPieceBytes {
			return nil, fmt.Errorf("mai: piece %d is %d bytes, over the request cap: %w",
				i, info.SizeBytes, domain.ErrInternal)
		}
		pieces = append(pieces, transcodedPiece{path: p, info: info})
	}
	return dropTrailingSliver(pieces), nil
}

// dropTrailingSliver removes a final piece too short to transcribe when there
// is more than one piece. Its duration is still under 0.1 s, so the timeline
// is unaffected.
func dropTrailingSliver(pieces []transcodedPiece) []transcodedPiece {
	last := len(pieces) - 1
	if last > 0 && pieces[last].info.DurationSeconds < minTrailingPieceSeconds {
		return pieces[:last]
	}
	return pieces
}

// transcribePieces sends the pieces in order and places each on the original
// timeline. If the provider rejects the phrase list, the piece is resent once
// without it and later pieces skip it — vocabulary is a bias, never required
// output, and the staged audio cannot be resubmitted after Transcribe returns.
//
// A failure on piece k discards pieces 1..k-1: their transcripts are not kept
// across a retry, so the retry re-sends (and Microsoft re-bills) them.
func (c *Client) transcribePieces(
	ctx context.Context, req port.TranscriptionRequest, pieces []transcodedPiece,
) ([]pieceResult, error) {
	withPhrases := len(req.Vocabulary) > 0
	results := make([]pieceResult, 0, len(pieces))
	offset := 0.0

	for i := range pieces {
		resp, err := c.transcribeWithPhraseFallback(ctx, req, pieces[i], &withPhrases)
		if err != nil {
			return nil, fmt.Errorf("piece %d of %d: %w", i+1, len(pieces), err)
		}
		c.logger.Info("MAI transcribed audio piece",
			"reference", req.Reference,
			"piece", i+1,
			"pieces", len(pieces),
			"piece_seconds", pieces[i].info.DurationSeconds,
			"piece_bytes", pieces[i].info.SizeBytes,
			"phrases", len(resp.Phrases))
		results = append(results, pieceResult{
			OffsetSeconds: offset,
			WAVSeconds:    pieces[i].info.DurationSeconds,
			Response:      resp,
		})
		offset += pieces[i].info.DurationSeconds
	}
	return results, nil
}

// transcribeWithPhraseFallback sends one piece and, when a request carrying a
// phrase list is rejected as invalid, resends it once without the list.
// *withPhrases is cleared so the remaining pieces do not repeat the rejection.
func (c *Client) transcribeWithPhraseFallback(
	ctx context.Context, req port.TranscriptionRequest, piece transcodedPiece, withPhrases *bool,
) (*transcribeResponse, error) {
	def, err := c.buildDefinition(req, *withPhrases)
	if err != nil {
		return nil, err
	}
	// A request carrying the phrase list is redacted: the provider's message
	// may echo vocabulary terms, which are customer data.
	resp, err := c.transcribePiece(ctx, piece.path, def, req.Reference, *withPhrases)
	if err == nil || !*withPhrases || !errors.Is(err, domain.ErrInvalidInput) {
		return resp, err
	}

	c.logger.Warn("mai rejected the request with a phrase list; retrying without it",
		"reference", req.Reference, "error", err)
	*withPhrases = false
	def, err = c.buildDefinition(req, false)
	if err != nil {
		return nil, err
	}
	return c.transcribePiece(ctx, piece.path, def, req.Reference, false)
}

// transcribePiece posts one piece with bounded retries on 429, 5xx and
// transport errors, honoring Retry-After up to maxRetryWait. A longer
// Retry-After ends the attempts with a *domain.RetryAfterError so the worker
// can schedule the retry for when the provider will accept it. redact keeps
// the provider's error message out of the returned error (codes only).
func (c *Client) transcribePiece(
	ctx context.Context, path string, definitionJSON []byte, reference string, redact bool,
) (*transcribeResponse, error) {
	var lastErr *callError
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		resp, callErr := c.postPiece(ctx, path, definitionJSON, redact)
		if callErr == nil {
			return resp, nil
		}
		lastErr = callErr
		if !callErr.retryable {
			break
		}

		// Checked before the final-attempt break: a daily-quota 429 on the
		// last attempt must still reach the worker as a scheduled retry, not
		// as a plain error that spends a River attempt.
		if callErr.retryAfter > maxRetryWait {
			c.logger.Warn("MAI asked to wait longer than the retry cap; leaving the retry to the job queue",
				"reference", reference, "status", callErr.status,
				"retry_after_seconds", int(callErr.retryAfter.Seconds()))
			c.blockForQuota(callErr.retryAfter)
			return nil, &domain.RetryAfterError{RetryAfter: callErr.retryAfter, Err: callErr.err}
		}
		if attempt == maxAttempts {
			break
		}

		wait := max(c.backoffBase<<(attempt-1), callErr.retryAfter)
		c.logger.Warn("MAI request failed; retrying",
			"reference", reference, "attempt", attempt, "status", callErr.status,
			"wait_ms", wait.Milliseconds(), "error", callErr.err)
		if err := sleepCtx(ctx, wait); err != nil {
			return nil, fmt.Errorf("mai: waiting to retry: %w", err)
		}
	}
	return nil, lastErr.err
}

// sleepCtx waits for d or until ctx is done.
func sleepCtx(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

// probeAPIVersion is the GA Speech REST version used by the startup probe. The
// listing call is a free management operation that every Speech resource
// serves; it transcribes nothing.
const probeAPIVersion = "2024-11-15"

// CheckAuth verifies the configured key against the configured endpoint with
// a free management call (one page of the resource's batch transcription
// list). It is a STARTUP probe, not part of the port.
//
// A rejected key returns domain.ErrUnauthorized; every other failure is
// returned as-is so the caller can treat it as inconclusive.
func (c *Client) CheckAuth(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, shortCallTimeout)
	defer cancel()

	url := c.cfg.Endpoint + "/speechtotext/transcriptions?api-version=" + probeAPIVersion
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return fmt.Errorf("mai: create probe request: %w", err)
	}
	req.Header.Set("Ocp-Apim-Subscription-Key", c.cfg.APIKey)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("mai: probe: %w", err)
	}
	defer closeBody(resp)

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return nil
	}
	return classifyStatus(resp.StatusCode, resp.Header, resp.Body, false).err
}

// Compile-time interface compliance checks.
var (
	_ port.TranscriptionProvider     = (*Client)(nil)
	_ port.SyncTranscriptionProvider = (*Client)(nil)
)
