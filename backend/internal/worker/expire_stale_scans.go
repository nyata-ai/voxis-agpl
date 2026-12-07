package worker

import (
	"context"
	"log/slog"
	"time"

	"github.com/riverqueue/river"

	"github.com/voxis/backend/internal/port"
)

// ExpireStaleScansJobArgs is the River job args for the periodic sweep that
// ends scans which will never finish.
type ExpireStaleScansJobArgs struct{}

// Kind returns the unique job kind identifier.
func (ExpireStaleScansJobArgs) Kind() string { return "expire_stale_scans" }

// InsertOpts provides default insertion options. One attempt only: the sweep
// runs every ExpireStaleScansInterval, so a retry adds nothing a fresh run
// would not do.
func (ExpireStaleScansJobArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{
		Queue:       MaintenanceQueueName,
		MaxAttempts: 1,
	}
}

// ExpireStaleScansInterval is how often the sweep runs.
const ExpireStaleScansInterval = time.Hour

// staleScanAge is how long media may sit in scan_pending before the sweep
// gives up on it. A scan job's full retry schedule (10 attempts with River's
// backoff, each up to 16 minutes) ends within about 7 hours, so after 24 hours
// no job is coming back for the row.
const staleScanAge = 24 * time.Hour

// expireStaleScansBatch is the number of rows one run may move.
const expireStaleScansBatch = 500

// ExpireStaleScansWorker moves media stuck in scan_pending to scan_error. A
// row gets stuck when its scan job is lost: the process died during the final
// attempt, or the final scan_error write itself failed. The media then stays
// blocked, as it should, but visibly failed instead of "being scanned" forever,
// and any transcription waiting on it is released to fail cleanly.
type ExpireStaleScansWorker struct {
	river.WorkerDefaults[ExpireStaleScansJobArgs]
	mediaRepo port.MediaRepository
	logger    *slog.Logger
	now       func() time.Time
}

// NewExpireStaleScansWorker creates the stale-scan sweeper.
func NewExpireStaleScansWorker(mediaRepo port.MediaRepository, logger *slog.Logger) *ExpireStaleScansWorker {
	if mediaRepo == nil {
		panic("worker: stale-scan sweeper requires a media repository")
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &ExpireStaleScansWorker{mediaRepo: mediaRepo, logger: logger, now: time.Now}
}

// Work moves one batch of stale rows. An error is logged and swallowed: the
// next scheduled run retries, and failing the job would only add noise.
func (w *ExpireStaleScansWorker) Work(ctx context.Context, _ *river.Job[ExpireStaleScansJobArgs]) error {
	ids, err := w.mediaRepo.ExpireStalePendingScans(ctx, w.now().Add(-staleScanAge), expireStaleScansBatch)
	if err != nil {
		w.logger.Error("stale scan sweep failed", "error", err)
		return nil
	}
	if len(ids) > 0 {
		// Error level on purpose: each of these is a scan that never finished,
		// which only happens when something else went wrong first.
		w.logger.Error("media stuck in scan_pending moved to scan_error", "count", len(ids), "media_ids", ids)
	}
	return nil
}
