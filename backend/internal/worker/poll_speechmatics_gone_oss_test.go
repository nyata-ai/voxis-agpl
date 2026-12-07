package worker

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/voxis/backend/internal/domain"
)

// A job Speechmatics no longer has is final only once the row is older than
// the grace window; any other error is an outage the next cycle retries.
func TestOSSJobGoneForGood(t *testing.T) {
	old := time.Now().Add(-2 * speechmaticsGoneGrace)
	fresh := time.Now()
	gone := fmt.Errorf("speechmatics: job gone (HTTP 404): %w", domain.ErrNotFound)

	assert.True(t, jobGoneForGood(gone, old))
	assert.False(t, jobGoneForGood(gone, fresh), "a just-submitted job keeps its grace window")
	assert.False(t, jobGoneForGood(fmt.Errorf("speechmatics: not found (HTTP 404): %w", domain.ErrInternal), old),
		"an unproven 404 stays transient")
	assert.False(t, jobGoneForGood(errors.New("connection reset"), old))
}
