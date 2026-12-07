package worker

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/port"
)

// staleScanMediaRepo records the sweep's arguments. Only
// ExpireStalePendingScans is implemented; the embedded interface is nil, so
// any other call panics and fails the test. The SQL itself (ready rows only,
// no live scan job) is exercised against PostgreSQL, not here.
type staleScanMediaRepo struct {
	port.MediaRepository
	cutoff time.Time
	limit  int
	ids    []string
	err    error
}

func (r *staleScanMediaRepo) ExpireStalePendingScans(_ context.Context, cutoff time.Time, limit int) ([]string, error) {
	r.cutoff = cutoff
	r.limit = limit
	return r.ids, r.err
}

func TestExpireStaleScansWorker_UsesTheAgeAndBatchBounds(t *testing.T) {
	repo := &staleScanMediaRepo{ids: []string{"media-1"}}
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	w := NewExpireStaleScansWorker(repo, nil)
	w.now = func() time.Time { return now }

	require.NoError(t, w.Work(context.Background(), nil))

	assert.Equal(t, now.Add(-staleScanAge), repo.cutoff)
	assert.Equal(t, expireStaleScansBatch, repo.limit)
}

// A failed sweep is logged and swallowed: the next scheduled run retries.
func TestExpireStaleScansWorker_SwallowsRepositoryErrors(t *testing.T) {
	repo := &staleScanMediaRepo{err: errors.New("database unavailable")}
	w := NewExpireStaleScansWorker(repo, nil)

	assert.NoError(t, w.Work(context.Background(), nil))
}

func TestExpireStaleScansJobArgs(t *testing.T) {
	args := ExpireStaleScansJobArgs{}
	assert.Equal(t, "expire_stale_scans", args.Kind())
	assert.Equal(t, MaintenanceQueueName, args.InsertOpts().Queue)
	assert.Equal(t, 1, args.InsertOpts().MaxAttempts)
}
