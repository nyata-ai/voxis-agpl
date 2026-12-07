package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/riverqueue/river"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// TranscriptionResultProcessor completes a transcription from a final provider
// result: it encrypts the content and marks the row completed.
// *service.TranscriptionService implements it; the worker depends on this
// narrow interface so tests can wire the real service or a fake.
type TranscriptionResultProcessor interface {
	ProcessResult(ctx context.Context, transcriptionID string, result *port.TranscriptionResult) error
}

// maiPersistTimeout bounds stamping and completing a row once an MAI result is
// in hand. That step runs on a context detached from the job's: the
// transcript has already been produced, and a job timeout or shutdown landing
// in the last second must not throw it away and force a second paid
// transcription.
const maiPersistTimeout = 2 * time.Minute

// usesMAI reports whether this worker's provider is MAI-Transcribe. The
// synchronous path below is keyed on the provider NAME, not on the provider
// implementing port.SyncTranscriptionProvider: everything it writes (the
// provider='mai' stamp, the resumable-row rule) is MAI's, so another
// synchronous provider would need its own path rather than silently borrowing
// this one.
func (w *TranscribeWorker) usesMAI() bool {
	return w.providerName == domain.TranscriptionProviderMAI
}

// submitMAI runs a job on MAI-Transcribe, which answers synchronously: decrypt
// and stage the audio exactly as the asynchronous path does, transcribe in
// this job, then stamp the row and complete it.
//
// The row stays "pending" until the result is in hand, so a failed or
// interrupted transcription is a clean re-run on the next River attempt. A
// failure AFTER the stamp leaves it "submitted" with provider 'mai' and no
// remote job; loadAndValidate lets exactly that row through so the retry can
// finish it (see isResumableMAISubmission), and FailStaleMAIWorker fails it if
// no retry ever does.
func (w *TranscribeWorker) submitMAI(
	ctx context.Context,
	job *river.Job[TranscribeJobArgs],
	trans *domain.Transcription,
	media *domain.Media,
	logger *slog.Logger,
) error {
	provider, ok := w.provider.(port.SyncTranscriptionProvider)
	if !ok || w.maiRepo == nil || w.resultProcessor == nil {
		// Startup wiring checks this; reaching it means the worker was built
		// with MAI's name but without what an MAI job needs.
		w.failTranscription(ctx, trans, "MAI-Transcribe is not configured correctly", logger)
		return river.JobCancel(fmt.Errorf("provider bound as %s cannot transcribe synchronously", w.providerName))
	}

	token, err := w.decryptAndUpload(ctx, job.Args, trans, media, logger)
	if err != nil {
		return err
	}

	req := BuildTranscriptionRequest(token, trans, trans.Diarization, "", "", w.customVocabulary, w.logger)
	req.Reference = trans.ID
	started := time.Now()
	result, err := provider.Transcribe(ctx, req)
	if err != nil {
		return w.handleMAITranscribeError(ctx, job, trans, err, logger)
	}
	if result == nil || result.Status != "done" {
		return fmt.Errorf("%s returned no final result", w.providerName) // transient — retry
	}

	persistCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), maiPersistTimeout)
	defer cancel()
	if err := w.completeMAI(persistCtx, trans, result); err != nil {
		return w.settleMAIFailure(persistCtx, trans.ID, err, logger)
	}
	logger.Info("transcription completed synchronously",
		"elapsed_ms", time.Since(started).Milliseconds(),
		"duration_seconds", result.AudioDuration,
		"word_count", result.WordCount,
		"speaker_count", result.SpeakerCount)
	return nil
}

// handleMAITranscribeError turns a Transcribe failure into River's decision:
// retry, snooze on a provider quota, or a permanent JobCancel.
func (w *TranscribeWorker) handleMAITranscribeError(
	ctx context.Context,
	job *river.Job[TranscribeJobArgs],
	trans *domain.Transcription,
	err error,
	logger *slog.Logger,
) error {
	// A canceled job context (shutdown via StopAndCancel, the River timeout, a
	// remote cancel) is not the provider's verdict on this audio, whatever
	// error the aborted request surfaced as. Retry: on a non-final attempt the
	// row stays pending, on the final one failIfLastAttempt fails it.
	if ctxErr := ctx.Err(); ctxErr != nil {
		logger.Warn("transcription interrupted by job cancellation", "error", err)
		return fmt.Errorf("%s transcription interrupted: %w", w.providerName, ctxErr)
	}
	var retryAfterErr *domain.RetryAfterError
	if errors.As(err, &retryAfterErr) {
		return w.snoozeOrGiveUp(ctx, job, trans, retryAfterErr, logger)
	}
	return w.classifySubmitFailure(ctx, trans, err, logger)
}

// completeMAI stamps provider ownership (and the preprocessor that ran) and
// then completes the row from the result.
func (w *TranscribeWorker) completeMAI(
	ctx context.Context, trans *domain.Transcription, result *port.TranscriptionResult,
) error {
	trans.SetSubmittedMAI()
	if err := w.maiRepo.MarkSubmittedToMAI(ctx, trans.ID, trans.PreprocessorUsed); err != nil {
		return fmt.Errorf("stamp %s submission: %w", w.providerName, err)
	}
	if err := w.resultProcessor.ProcessResult(ctx, trans.ID, result); err != nil {
		return fmt.Errorf("complete %s transcription: %w", w.providerName, err)
	}
	return nil
}

// settleMAIFailure re-reads the row after completeMAI failed. A failure can
// come after ProcessResult already persisted the completion (a lost commit
// acknowledgement); the job then succeeds instead of transcribing the audio a
// second time. Otherwise the error is returned and the retry resumes the
// stamped row.
func (w *TranscribeWorker) settleMAIFailure(
	ctx context.Context, transcriptionID string, completeErr error, logger *slog.Logger,
) error {
	persisted, readErr := w.transRepo.GetByID(ctx, transcriptionID)
	if readErr == nil && persisted.Status == domain.TranscriptionStatusCompleted {
		logger.Warn("completing the transcription reported an error, but the row is completed",
			"error", completeErr)
		return nil
	}
	return completeErr // transient — the retry resumes the stamped row
}

// Bounds on waiting out a provider quota (MAI-Transcribe-2.5: 100 audio hours
// per day per resource, answered with a 429 and a Retry-After of up to a day).
//
// A River JobSnooze does not use up an attempt, so snoozes alone could repeat
// forever. The bound is the job's age: once the job is older than
// maxMAISnoozeAge, the next quota refusal fails the row instead of snoozing
// again. 26 hours covers one full daily reset plus slack. Each snooze is also
// capped at maxMAISnooze so a recovered quota is picked up within the hour
// rather than at the end of a long Retry-After.
const (
	maxMAISnooze    = time.Hour
	maxMAISnoozeAge = 26 * time.Hour
)

// snoozeOrGiveUp turns a provider's long Retry-After into a River snooze. The
// row keeps its status: "pending" on a first run, "submitted" on a resumed
// one (see isResumableMAISubmission).
func (w *TranscribeWorker) snoozeOrGiveUp(
	ctx context.Context,
	job *river.Job[TranscribeJobArgs],
	trans *domain.Transcription,
	retryAfterErr *domain.RetryAfterError,
	logger *slog.Logger,
) error {
	// A zero CreatedAt only occurs on hand-built jobs; treat it as fresh.
	if !job.CreatedAt.IsZero() && time.Since(job.CreatedAt) >= maxMAISnoozeAge {
		logger.Error("provider still rate limited after the snooze window; failing",
			"job_age_hours", int(time.Since(job.CreatedAt).Hours()))
		w.failTranscription(ctx, trans,
			w.providerDisplayName()+" quota exhausted; still rate limited after waiting a day", logger)
		return river.JobCancel(fmt.Errorf("%s rate limited past the snooze window: %w", w.providerName, retryAfterErr))
	}
	wait := min(retryAfterErr.RetryAfter, maxMAISnooze)
	logger.Warn("provider asked to retry later; snoozing the job",
		"retry_after_seconds", int(retryAfterErr.RetryAfter.Seconds()),
		"snooze_seconds", int(wait.Seconds()))
	return river.JobSnooze(wait)
}

// refuseMixedOwnership fails a resumable MAI row (see isResumableMAISubmission)
// when this worker submits to another provider: TRANSCRIPTION_PROVIDER was
// changed between attempts. Submitting the row to Speechmatics would leave it
// stamped 'mai' while Speechmatics owns its job, so it is failed with a clear
// message instead; the user can start the transcription again.
func (w *TranscribeWorker) refuseMixedOwnership(
	ctx context.Context, trans *domain.Transcription, logger *slog.Logger,
) error {
	if !isResumableMAISubmission(trans) || w.usesMAI() {
		return nil
	}
	logger.Error("MAI-owned row bound to a different provider after a configuration change")
	w.failTranscription(ctx, trans,
		"transcription was started on MAI-Transcribe but the provider setting changed; please transcribe again", logger)
	return river.JobCancel(fmt.Errorf("transcription %s is owned by mai but bound to %s", trans.ID, w.providerName))
}

// isResumableMAISubmission reports whether a non-pending row may still be run
// by the transcribe job: an MAI row left "submitted" because the step after
// the stamp failed. Nothing else will ever complete such a row (there is no
// provider job for a poller to fetch), so the only way forward is to re-run.
func isResumableMAISubmission(trans *domain.Transcription) bool {
	return trans.Status == domain.TranscriptionStatusSubmitted &&
		trans.Provider == domain.TranscriptionProviderMAI
}
