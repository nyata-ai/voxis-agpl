package worker

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/riverqueue/river"

	"github.com/voxis/backend/internal/port"
)

// FailStaleMAIJobArgs is the River job args for the periodic sweep that fails
// MAI transcriptions stranded in "submitted".
type FailStaleMAIJobArgs struct{}

// Kind returns the unique job kind identifier.
func (FailStaleMAIJobArgs) Kind() string { return "fail_stale_mai" }

// InsertOpts provides default insertion options. One attempt only: the job is
// re-scheduled every FailStaleMAIInterval anyway.
func (FailStaleMAIJobArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{
		Queue:       MaintenanceQueueName,
		MaxAttempts: 1,
	}
}

// FailStaleMAIInterval is how often the sweep runs. Rows only qualify after
// maiStaleSubmittedAfter, so a tighter interval would buy nothing.
const FailStaleMAIInterval = 30 * time.Minute

// maiStaleSubmittedAfter is how long an MAI row may sit in "submitted" before
// the sweep fails it. A row is stamped "submitted" only once the transcript is
// in hand; it stays there only if saving failed and no retry finished it.
//
// The threshold must exceed the longest time a transcribe job can still be
// alive after stamping, or the sweep would fail a row a retry is about to
// complete: the quota snooze window (maxMAISnoozeAge, 26 h, measured from job
// creation, which precedes the stamp) plus every attempt (MaxAttempts 3, each
// bounded by the 2 h job Timeout, plus River's rescue delay of up to an hour
// for an attempt whose process died). That is about 35 hours; 48 leaves wide
// slack.
const maiStaleSubmittedAfter = 48 * time.Hour

// failStaleMAITimeout bounds one sweep: at most 50 short row updates.
const failStaleMAITimeout = 5 * time.Minute

// staleMAIFailureMessage is stored on the row and shown to the user.
const staleMAIFailureMessage = "MAI-Transcribe did not finish this transcription; please transcribe again"

// transcriptionFailer marks a transcription failed through the service's
// failure path (terminal-state guards).
// *service.TranscriptionService implements it.
type transcriptionFailer interface {
	HandleFailure(ctx context.Context, transcriptionID, errMsg string) error
}

// FailStaleMAIWorker fails MAI transcriptions stranded in "submitted".
//
// Unlike Speechmatics there is no remote job for a poller to fetch:
// if the transcribe job that stamped the row dies for good (its last attempt
// was lost to a crash, so failIfLastAttempt never ran), nothing else would
// ever move the row, and it would also block a new transcription of the same
// media. Registered whatever the configured provider, so rows MAI stranded
// are still recovered after TRANSCRIPTION_PROVIDER moves away from mai.
type FailStaleMAIWorker struct {
	river.WorkerDefaults[FailStaleMAIJobArgs]
	repo   port.MAITranscriptionRepository
	failer transcriptionFailer
	logger *slog.Logger
}

// NewFailStaleMAIWorker creates the stale-MAI sweeper.
func NewFailStaleMAIWorker(
	repo port.MAITranscriptionRepository, failer transcriptionFailer, logger *slog.Logger,
) *FailStaleMAIWorker {
	if repo == nil || failer == nil {
		panic("worker: stale MAI sweeper requires a repository and a failure handler")
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &FailStaleMAIWorker{repo: repo, failer: failer, logger: logger}
}

// Timeout overrides River's default 60-second job timeout.
func (w *FailStaleMAIWorker) Timeout(*river.Job[FailStaleMAIJobArgs]) time.Duration {
	return failStaleMAITimeout
}

// Work fails one bounded batch (the query returns at most 50 rows); anything
// left is picked up by the next run. A row that fails to update is logged and
// skipped so one bad row cannot stall the rest.
func (w *FailStaleMAIWorker) Work(ctx context.Context, _ *river.Job[FailStaleMAIJobArgs]) error {
	stale, err := w.repo.ListStaleSubmittedMAI(ctx, time.Now().Add(-maiStaleSubmittedAfter))
	if err != nil {
		return fmt.Errorf("list stale MAI transcriptions: %w", err)
	}

	failed := 0
	for _, trans := range stale {
		if err := w.failer.HandleFailure(ctx, trans.ID, staleMAIFailureMessage); err != nil {
			w.logger.Error("failed to fail stale MAI transcription",
				"transcription_id", trans.ID, "error", err)
			continue
		}
		failed++
	}
	if failed > 0 {
		w.logger.Warn("failed MAI transcriptions stranded in submitted",
			"count", failed, "older_than_hours", int(maiStaleSubmittedAfter.Hours()))
	}
	return nil
}
