package worker

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
)

// fakeMAIRepo is an in-memory port.MAITranscriptionRepository whose stale
// query mirrors ListStaleSubmittedMAI: MAI-owned, submitted, older than the
// cutoff, oldest first, at most 50 rows.
type fakeMAIRepo struct {
	rows    map[string]*domain.Transcription
	stamped []string
}

func newFakeMAIRepo() *fakeMAIRepo {
	return &fakeMAIRepo{rows: make(map[string]*domain.Transcription)}
}

func (r *fakeMAIRepo) MarkSubmittedToMAI(_ context.Context, id, preprocessorUsed string) error {
	row, ok := r.rows[id]
	if !ok {
		return domain.ErrNotFound
	}
	if row.Status != domain.TranscriptionStatusPending && !isResumableMAISubmission(row) {
		return domain.ErrNotFound
	}
	row.SetSubmittedMAI()
	if preprocessorUsed != "" {
		row.PreprocessorUsed = preprocessorUsed
	}
	r.stamped = append(r.stamped, id)
	return nil
}

func (r *fakeMAIRepo) ListStaleSubmittedMAI(_ context.Context, olderThan time.Time) ([]*domain.Transcription, error) {
	var out []*domain.Transcription
	for _, row := range r.rows {
		if isResumableMAISubmission(row) && row.UpdatedAt.Before(olderThan) {
			out = append(out, row.Clone())
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.Before(out[j].UpdatedAt) })
	if len(out) > 50 {
		out = out[:50]
	}
	return out, nil
}

func makeFailStaleMAIJob() *river.Job[FailStaleMAIJobArgs] {
	return &river.Job[FailStaleMAIJobArgs]{JobRow: &rivertype.JobRow{}, Args: FailStaleMAIJobArgs{}}
}

// seedAgedTranscription creates a row, applies mutate, and backdates it.
func seedAgedTranscription(
	t *testing.T, repo *fakeMAIRepo, age time.Duration, mutate func(*domain.Transcription),
) *domain.Transcription {
	t.Helper()
	trans, err := domain.NewTranscription("org-stale-mai", "media-1", []string{"auto"}, true, false)
	require.NoError(t, err)
	trans.ID = fmt.Sprintf("stale-mai-%d", len(repo.rows)+1)
	mutate(trans)
	trans.UpdatedAt = time.Now().Add(-age)
	repo.rows[trans.ID] = trans
	return trans
}

// recordingFailer fails selected ids and records every call.
type recordingFailer struct {
	failFor map[string]bool
	calls   []string
}

func (f *recordingFailer) HandleFailure(_ context.Context, id, _ string) error {
	f.calls = append(f.calls, id)
	if f.failFor[id] {
		return errors.New("database unavailable")
	}
	return nil
}

func TestFailStaleMAIJobArgs_InsertOpts(t *testing.T) {
	opts := FailStaleMAIJobArgs{}.InsertOpts()
	assert.Equal(t, MaintenanceQueueName, opts.Queue)
	assert.Equal(t, 1, opts.MaxAttempts)
	assert.Equal(t, "fail_stale_mai", FailStaleMAIJobArgs{}.Kind())
}

// The threshold must outlast every way a transcribe job can still be alive
// after stamping: the snooze window plus all attempts at their timeout.
func TestMAIStaleThresholdOutlastsTheTranscribeJob(t *testing.T) {
	maxAttempts := TranscribeJobArgs{}.InsertOpts().MaxAttempts
	jobTimeout := (&TranscribeWorker{}).Timeout(nil)
	rescueDelay := time.Hour // River's default RescueStuckJobsAfter
	assert.Greater(t, maiStaleSubmittedAfter,
		maxMAISnoozeAge+time.Duration(maxAttempts)*(jobTimeout+rescueDelay))
}

func TestFailStaleMAIWorker_FailsOnlyStaleMAISubmissions(t *testing.T) {
	repo := newFakeMAIRepo()
	stale := seedAgedTranscription(t, repo, maiStaleSubmittedAfter+time.Hour, (*domain.Transcription).SetSubmittedMAI)
	seedAgedTranscription(t, repo, time.Hour, (*domain.Transcription).SetSubmittedMAI)
	seedAgedTranscription(t, repo, maiStaleSubmittedAfter+time.Hour, func(*domain.Transcription) {})
	seedAgedTranscription(t, repo, maiStaleSubmittedAfter+time.Hour,
		func(tr *domain.Transcription) { tr.SetSubmittedSpeechmatics("sm-1") })
	failer := &recordingFailer{}

	w := NewFailStaleMAIWorker(repo, failer, nil)
	require.NoError(t, w.Work(context.Background(), makeFailStaleMAIJob()))
	assert.Equal(t, []string{stale.ID}, failer.calls,
		"fresh MAI rows, pending rows and Speechmatics rows are left alone")
}

func TestFailStaleMAIWorker_OneBadRowDoesNotStopTheBatch(t *testing.T) {
	repo := newFakeMAIRepo()
	first := seedAgedTranscription(t, repo, maiStaleSubmittedAfter+2*time.Hour, (*domain.Transcription).SetSubmittedMAI)
	second := seedAgedTranscription(t, repo, maiStaleSubmittedAfter+time.Hour, (*domain.Transcription).SetSubmittedMAI)
	failer := &recordingFailer{failFor: map[string]bool{first.ID: true}}

	w := NewFailStaleMAIWorker(repo, failer, nil)
	require.NoError(t, w.Work(context.Background(), makeFailStaleMAIJob()))
	assert.Equal(t, []string{first.ID, second.ID}, failer.calls)
}

func TestFailStaleMAIWorker_BatchIsBounded(t *testing.T) {
	repo := newFakeMAIRepo()
	for i := range 60 {
		seedAgedTranscription(t, repo, maiStaleSubmittedAfter+time.Duration(i+1)*time.Minute,
			(*domain.Transcription).SetSubmittedMAI)
	}
	failer := &recordingFailer{}

	w := NewFailStaleMAIWorker(repo, failer, nil)
	require.NoError(t, w.Work(context.Background(), makeFailStaleMAIJob()))
	assert.Len(t, failer.calls, 50, "one run fails at most 50 rows")
}
