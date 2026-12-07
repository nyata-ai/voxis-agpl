package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// fakeResultProcessor completes the row in the shared fake repository, or
// fails with err.
type fakeResultProcessor struct {
	repo  *ossRetryTranscriptionRepository
	err   error
	calls int
}

func (p *fakeResultProcessor) ProcessResult(ctx context.Context, id string, result *port.TranscriptionResult) error {
	p.calls++
	if p.err != nil {
		return p.err
	}
	row, err := p.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	row.SetCompleted(result.SpeakerCount, result.WordCount, result.AudioDuration)
	return p.repo.Update(ctx, row)
}

func maiTestJob(trans *domain.Transcription, createdAt time.Time) *river.Job[TranscribeJobArgs] {
	return &river.Job[TranscribeJobArgs]{
		Args:   TranscribeJobArgs{TranscriptionID: trans.ID, MediaID: trans.MediaID, OrgID: trans.OrganizationID},
		JobRow: &rivertype.JobRow{Attempt: 1, MaxAttempts: 3, CreatedAt: createdAt},
	}
}

func TestIsResumableMAISubmission(t *testing.T) {
	cases := []struct {
		status, provider string
		want             bool
	}{
		{domain.TranscriptionStatusSubmitted, domain.TranscriptionProviderMAI, true},
		{domain.TranscriptionStatusSubmitted, domain.TranscriptionProviderSpeechmatics, false},
		{domain.TranscriptionStatusPending, domain.TranscriptionProviderMAI, false},
		{domain.TranscriptionStatusCompleted, domain.TranscriptionProviderMAI, false},
	}
	for _, tc := range cases {
		trans := &domain.Transcription{Status: tc.status, Provider: tc.provider}
		assert.Equal(t, tc.want, isResumableMAISubmission(trans), "%s/%s", tc.status, tc.provider)
	}
}

func TestNewTranscribeWorkerDefaultsToSpeechmatics(t *testing.T) {
	w := NewTranscribeWorker(TranscribeWorkerConfig{})
	assert.Equal(t, domain.TranscriptionProviderSpeechmatics, w.providerName)
	assert.False(t, w.usesMAI())
	assert.Equal(t, "Speechmatics", w.providerDisplayName())
}

// MAI splits audio inside its adapter, so the worker never chunks for it.
func TestMAIJobsAreNeverChunkedByTheWorker(t *testing.T) {
	long := &domain.Media{Duration: float64(speechmaticsChunkSeconds + 60), Size: speechmaticsMaxSingleJobBytes + 1}
	speechmatics := NewTranscribeWorker(TranscribeWorkerConfig{})
	mai := NewTranscribeWorker(TranscribeWorkerConfig{ProviderName: domain.TranscriptionProviderMAI})

	assert.True(t, speechmatics.needsChunking(long))
	assert.False(t, mai.needsChunking(long))
	assert.Equal(t, "MAI-Transcribe", mai.providerDisplayName())
}

// A row MAI left "submitted" must not be handed to Speechmatics after
// TRANSCRIPTION_PROVIDER changed: it is failed with a clear message instead.
func TestRefuseMixedOwnershipFailsMAIRowOnSpeechmatics(t *testing.T) {
	repo, trans := ossRetryTestTranscription(t)
	trans.SetSubmittedMAI()
	require.NoError(t, repo.Update(context.Background(), trans))
	w := NewTranscribeWorker(TranscribeWorkerConfig{TransRepo: repo})

	err := w.refuseMixedOwnership(context.Background(), trans, slog.Default())

	var cancelErr *river.JobCancelError
	require.ErrorAs(t, err, &cancelErr)
	updated, getErr := repo.GetByID(context.Background(), trans.ID)
	require.NoError(t, getErr)
	assert.Equal(t, domain.TranscriptionStatusFailed, updated.Status)
	assert.Contains(t, updated.ErrorMessage, "provider setting changed")
}

func TestRefuseMixedOwnershipLetsMAIResumeItsOwnRow(t *testing.T) {
	repo, trans := ossRetryTestTranscription(t)
	trans.SetSubmittedMAI()
	w := NewTranscribeWorker(TranscribeWorkerConfig{TransRepo: repo, ProviderName: domain.TranscriptionProviderMAI})

	assert.NoError(t, w.refuseMixedOwnership(context.Background(), trans, slog.Default()))
}

func TestMAIQuotaSnoozesUntilTheJobIsADayOld(t *testing.T) {
	repo, trans := ossRetryTestTranscription(t)
	w := NewTranscribeWorker(TranscribeWorkerConfig{TransRepo: repo, ProviderName: domain.TranscriptionProviderMAI})
	quota := &domain.RetryAfterError{RetryAfter: 6 * time.Hour}

	err := w.snoozeOrGiveUp(context.Background(), maiTestJob(trans, time.Now()), trans, quota, slog.Default())
	var snoozeErr *river.JobSnoozeError
	require.ErrorAs(t, err, &snoozeErr)
	assert.Equal(t, maxMAISnooze, snoozeErr.Duration, "each snooze is capped")

	err = w.snoozeOrGiveUp(context.Background(), maiTestJob(trans, time.Now().Add(-maxMAISnoozeAge)), trans, quota, slog.Default())
	var cancelErr *river.JobCancelError
	require.ErrorAs(t, err, &cancelErr)
	updated, getErr := repo.GetByID(context.Background(), trans.ID)
	require.NoError(t, getErr)
	assert.Equal(t, domain.TranscriptionStatusFailed, updated.Status)
}

func TestCompleteMAIStampsAndCompletesTheRow(t *testing.T) {
	repo, trans := ossRetryTestTranscription(t)
	maiRepo := newFakeMAIRepo()
	maiRepo.rows[trans.ID] = trans
	processor := &fakeResultProcessor{repo: repo}
	w := NewTranscribeWorker(TranscribeWorkerConfig{
		TransRepo: repo, ProviderName: domain.TranscriptionProviderMAI, MAIRepo: maiRepo, ResultProcessor: processor,
	})

	require.NoError(t, w.completeMAI(context.Background(), trans,
		&port.TranscriptionResult{Status: "done", WordCount: 3, SpeakerCount: 1}))

	assert.Equal(t, []string{trans.ID}, maiRepo.stamped)
	assert.Equal(t, 1, processor.calls)
	updated, err := repo.GetByID(context.Background(), trans.ID)
	require.NoError(t, err)
	assert.Equal(t, domain.TranscriptionStatusCompleted, updated.Status)
}

// A failure reported after the row was already completed (a lost commit
// acknowledgement) must not trigger a second paid transcription.
func TestSettleMAIFailureTrustsACompletedRow(t *testing.T) {
	repo, trans := ossRetryTestTranscription(t)
	w := NewTranscribeWorker(TranscribeWorkerConfig{TransRepo: repo, ProviderName: domain.TranscriptionProviderMAI})
	completeErr := errors.New("connection reset after commit")

	require.ErrorIs(t, w.settleMAIFailure(context.Background(), trans.ID, completeErr, slog.Default()), completeErr,
		"a row that is not completed retries")

	trans.SetCompleted(1, 3, 1.5)
	require.NoError(t, repo.Update(context.Background(), trans))
	assert.NoError(t, w.settleMAIFailure(context.Background(), trans.ID, completeErr, slog.Default()))
}

// A canceled job context is not the provider's verdict on the audio: the
// error stays retryable and the row is left alone.
func TestMAITranscribeErrorOnCanceledContextRetries(t *testing.T) {
	repo, trans := ossRetryTestTranscription(t)
	w := NewTranscribeWorker(TranscribeWorkerConfig{TransRepo: repo, ProviderName: domain.TranscriptionProviderMAI})
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	err := w.handleMAITranscribeError(ctx, maiTestJob(trans, time.Now()), trans,
		fmt.Errorf("mai: request: %w", domain.ErrUnauthorized), slog.Default())

	var cancelErr *river.JobCancelError
	require.NotErrorAs(t, err, &cancelErr)
	require.ErrorIs(t, err, context.Canceled)
	updated, getErr := repo.GetByID(context.Background(), trans.ID)
	require.NoError(t, getErr)
	assert.Equal(t, domain.TranscriptionStatusPending, updated.Status)
}
