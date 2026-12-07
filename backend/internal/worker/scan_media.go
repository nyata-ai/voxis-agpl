package worker

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"

	"github.com/voxis/backend/internal/crypto"
	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// ScanMediaJobArgs holds the arguments for a malware scan job.
type ScanMediaJobArgs struct {
	MediaID string `json:"media_id"`
	OrgID   string `json:"org_id"`
}

// Kind returns the unique job kind identifier.
func (ScanMediaJobArgs) Kind() string { return "scan_media" }

// InsertOpts provides default insertion options for scan jobs.
func (ScanMediaJobArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{
		Queue:       "scanning",
		MaxAttempts: 10,
		UniqueOpts: river.UniqueOpts{
			ByArgs: true,
			ByState: []rivertype.JobState{
				rivertype.JobStatePending,
				rivertype.JobStateAvailable,
				rivertype.JobStateRunning,
				rivertype.JobStateScheduled,
			},
		},
	}
}

// ScanMediaWorker scans uploaded media files for malware using ClamAV.
type ScanMediaWorker struct {
	river.WorkerDefaults[ScanMediaJobArgs]
	mediaRepo port.MediaRepository
	storage   port.StorageClient
	envelope  *crypto.EnvelopeService
	scanner   port.MalwareScanner
	logger    *slog.Logger
}

// NewScanMediaWorker creates a new ScanMediaWorker with the given dependencies.
func NewScanMediaWorker(
	mediaRepo port.MediaRepository,
	storage port.StorageClient,
	envelope *crypto.EnvelopeService,
	scanner port.MalwareScanner,
	logger *slog.Logger,
) *ScanMediaWorker {
	if logger == nil {
		logger = slog.Default()
	}
	return &ScanMediaWorker{
		mediaRepo: mediaRepo,
		storage:   storage,
		envelope:  envelope,
		scanner:   scanner,
		logger:    logger,
	}
}

// scanTimeout is the maximum duration for a single scan operation.
const scanTimeout = 15 * time.Minute

// finalStatusWriteTimeout bounds the scan_error write after a final failed
// attempt. That write runs on a context detached from the job's, because a job
// that hit its River timeout has an already-canceled context.
const finalStatusWriteTimeout = 10 * time.Second

// StaleSignatureAge is the signature database age past which scans log an
// error. freshclam checks several times a day, so three days means updates
// have been failing for a while.
const StaleSignatureAge = 72 * time.Hour

// Timeout returns the maximum duration a scan job may run.
func (w *ScanMediaWorker) Timeout(*river.Job[ScanMediaJobArgs]) time.Duration {
	return scanTimeout + time.Minute // extra buffer for download/decrypt
}

// Work runs one scan attempt. Every failure except a permanent one (media
// gone, deleted or in another org; clamd stopping at a configured limit) is
// retried with the media still in scan_pending, so a passing clamd restart does not flash "failed security
// scan" at the user. When the final attempt fails too, the media moves to
// scan_error: it stays blocked, visibly, instead of waiting for a job that
// will never run again.
func (w *ScanMediaWorker) Work(ctx context.Context, job *river.Job[ScanMediaJobArgs]) error {
	logger := w.logger.With("media_id", job.Args.MediaID, "org_id", job.Args.OrgID)

	err := w.scanOnce(ctx, job.Args, logger)
	if err == nil || isJobCancel(err) {
		return err
	}
	// clamd stopped at a configured limit. The same bytes trip the same limit
	// on every attempt, so retrying would only hold a scanning worker (up to
	// MaxScanTime, 8 minutes) and make the user wait hours for the same answer.
	// MaxScanTime is the one limit load could in theory affect, but the 8-minute
	// cap is about 4.5x the slowest measured scan (753 MiB WebM, 104 s), so it
	// is final too.
	if errors.Is(err, port.ErrScanIncomplete) {
		w.markScanError(ctx, job.Args.MediaID, logger)
		return river.JobCancel(fmt.Errorf("scan incomplete, not retried: %w", err))
	}
	if job.MaxAttempts > 0 && job.Attempt >= job.MaxAttempts {
		w.markScanError(ctx, job.Args.MediaID, logger)
		return river.JobCancel(fmt.Errorf("scan failed on final attempt %d: %w", job.Attempt, err))
	}
	return err
}

// scanOnce executes the malware scan pipeline:
//  1. Load media from DB, validate org isolation, skip deleted/failed media
//  2. If no scanner configured, mark scan_skipped
//  3. Check scanner availability (retry if unavailable)
//  4. Download encrypted file, decrypt, and stream to scanner
//  5. Update scan status based on result
func (w *ScanMediaWorker) scanOnce(ctx context.Context, args ScanMediaJobArgs, logger *slog.Logger) error {
	media, err := w.loadScanTarget(ctx, args, logger)
	if err != nil {
		return err
	}

	if w.scanner == nil {
		if updateErr := w.mediaRepo.UpdateScanStatus(ctx, args.MediaID, domain.ScanStatusSkipped); updateErr != nil {
			return fmt.Errorf("set scan_skipped: %w", updateErr)
		}
		logger.Info("no scanner configured, marking scan_skipped")
		return nil
	}

	if !w.scanner.Available(ctx) {
		logger.Warn("scanner not available, will retry")
		return errors.New("scanner not available")
	}
	w.warnIfSignaturesStale(ctx, logger)

	result, err := w.decryptAndScan(ctx, args, media, logger)
	if err != nil {
		return err
	}
	return w.recordScanResult(ctx, args, media, result, logger)
}

// loadScanTarget loads the media row and enforces org isolation plus a
// scannable status. All failures are JobCancel except transient load errors.
func (w *ScanMediaWorker) loadScanTarget(ctx context.Context, args ScanMediaJobArgs, logger *slog.Logger) (*domain.Media, error) {
	media, err := w.mediaRepo.GetByID(ctx, args.MediaID)
	if err != nil {
		if isNotFound(err) {
			logger.Warn("media not found, canceling scan job")
			return nil, river.JobCancel(fmt.Errorf("media %s not found", args.MediaID))
		}
		return nil, fmt.Errorf("load media: %w", err)
	}

	// Validate org isolation.
	if media.OrganizationID != args.OrgID {
		logger.Error("org mismatch between job args and media",
			"expected_org", args.OrgID,
			"actual_org", media.OrganizationID,
		)
		return nil, river.JobCancel(fmt.Errorf("org mismatch for media %s", args.MediaID))
	}

	// Skip deleted/failed media — no point scanning.
	if media.Status == domain.MediaStatusDeleted || media.Status == domain.MediaStatusFailed {
		logger.Info("media is deleted/failed, skipping scan", "media_status", media.Status)
		return nil, river.JobCancel(fmt.Errorf("media %s is %s", args.MediaID, media.Status))
	}
	return media, nil
}

// markScanError moves the media to scan_error after the final attempt failed.
// If even this write fails, ExpireStaleScansWorker moves the row later.
func (w *ScanMediaWorker) markScanError(ctx context.Context, mediaID string, logger *slog.Logger) {
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), finalStatusWriteTimeout)
	defer cancel()
	if err := w.mediaRepo.UpdateScanStatus(writeCtx, mediaID, domain.ScanStatusError); err != nil {
		logger.Error("failed to set scan_error after final attempt", "error", err)
		return
	}
	logger.Error("malware scan failed on every attempt, media marked scan_error")
}

// warnIfSignaturesStale logs an error when clamd's signature database is older
// than StaleSignatureAge. The scan still runs: an old database is weaker, not
// useless, and blocking every upload on a freshclam outage would be worse.
func (w *ScanMediaWorker) warnIfSignaturesStale(ctx context.Context, logger *slog.Logger) {
	built, err := w.scanner.SignatureDate(ctx)
	if err != nil {
		logger.Warn("could not read malware signature date", "error", err)
		return
	}
	if age := time.Since(built); age > StaleSignatureAge {
		logger.Error("malware signatures are stale",
			"signature_date", built.Format(time.DateOnly), "age_hours", int(age.Hours()))
	}
}

// decryptAndScan downloads the encrypted object, decrypts it through an
// io.Pipe, and streams the plaintext to the scanner under scanTimeout.
func (w *ScanMediaWorker) decryptAndScan(
	ctx context.Context,
	args ScanMediaJobArgs,
	media *domain.Media,
	logger *slog.Logger,
) (*port.ScanResult, error) {
	encrypted, err := w.storage.Download(ctx, media.StorageKey)
	if err != nil {
		return nil, fmt.Errorf("download encrypted media: %w", err)
	}
	defer func() {
		if closeErr := encrypted.Close(); closeErr != nil {
			logger.Warn("close encrypted reader", "error", closeErr)
		}
	}()

	sealedMeta := &crypto.SealedMeta{
		EncryptionMeta: crypto.EncryptionMeta{
			Algorithm:     media.EncryptionAlgo,
			ChunkSize:     media.ChunkSize,
			ChunkCount:    media.ChunkCount,
			PlaintextSize: media.Size,
		},
		WrappedDEK:    media.WrappedDEK,
		WrappingNonce: media.WrappingNonce,
	}

	// Decrypt via io.Pipe and stream to scanner.
	pr, pw := io.Pipe()
	decryptErrCh := make(chan error, 1)
	go func() {
		dErr := w.envelope.OpenStream(ctx, args.OrgID, encrypted, pw, sealedMeta)
		if dErr != nil {
			_ = pw.CloseWithError(dErr) //nolint:errcheck // pipe close cannot fail
			decryptErrCh <- dErr
			return
		}
		_ = pw.Close() //nolint:errcheck // pipe close cannot fail
		decryptErrCh <- nil
	}()

	// Scan with timeout.
	scanCtx, scanCancel := context.WithTimeout(ctx, scanTimeout)
	defer scanCancel()

	result, scanErr := w.scanner.Scan(scanCtx, pr)
	_ = pr.Close() //nolint:errcheck // ensure goroutine completes
	decryptErr := <-decryptErrCh

	// A canceled job (shutdown via StopAndCancel, a remote cancel) surfaces
	// here as a decrypt or scan error, but it says nothing about the media.
	// Retry it like any other failure (Work still applies the final-attempt
	// rule).
	if ctxErr := ctx.Err(); ctxErr != nil {
		return nil, fmt.Errorf("scan interrupted: %w", ctxErr)
	}

	// Check the scanner first: when it fails mid-stream, closing the pipe makes
	// the decrypt goroutine fail with io.ErrClosedPipe. That is a symptom of
	// the scan failure, not a decryption problem.
	if scanErr != nil {
		logger.Error("scan failed, will retry", "error", scanErr)
		return nil, fmt.Errorf("scan media: %w", scanErr)
	}
	// Retried rather than canceled: a KEK provider or storage hiccup is
	// transient, and a truly corrupt object still ends in scan_error on the
	// final attempt. A verdict on a stream that did not decrypt in full is
	// never used.
	if decryptErr != nil {
		logger.Error("decryption failed during scan, will retry", "error", decryptErr)
		return nil, fmt.Errorf("decrypt media for scan: %w", decryptErr)
	}
	return result, nil
}

// recordScanResult persists the terminal scan outcome for the media row.
func (w *ScanMediaWorker) recordScanResult(
	ctx context.Context,
	args ScanMediaJobArgs,
	media *domain.Media,
	result *port.ScanResult,
	logger *slog.Logger,
) error {
	if result.Clean {
		if updateErr := w.mediaRepo.UpdateScanStatus(ctx, args.MediaID, domain.ScanStatusClean); updateErr != nil {
			return fmt.Errorf("update scan status to clean: %w", updateErr)
		}
		logger.Info("media scan clean")
		return nil
	}

	logger.Warn("media scan detected threat", "threat_name", result.ThreatName)
	// scan_status first: if the second write fails, the retry still finds a
	// ready row and rescans it. The other order would leave a failed row the
	// retry skips, stuck in scan_pending.
	if updateErr := w.mediaRepo.UpdateScanStatus(ctx, args.MediaID, domain.ScanStatusInfected); updateErr != nil {
		return fmt.Errorf("update scan status to infected: %w", updateErr)
	}
	// Mark media status as failed to prevent transcription. Update() maps to
	// UpdateMediaEncryption, which does NOT write scan_status.
	media.Status = domain.MediaStatusFailed
	media.ScanStatus = domain.ScanStatusInfected // keep the struct in step with the row
	if updateErr := w.mediaRepo.Update(ctx, media); updateErr != nil {
		return fmt.Errorf("update media status to failed after infection: %w", updateErr)
	}
	return nil
}

// isNotFound checks whether the error is a domain.ErrNotFound.
func isNotFound(err error) bool {
	return errors.Is(err, domain.ErrNotFound)
}

// isJobCancel reports whether err asks River to stop retrying.
func isJobCancel(err error) bool {
	var cancelErr *river.JobCancelError
	return errors.As(err, &cancelErr)
}
