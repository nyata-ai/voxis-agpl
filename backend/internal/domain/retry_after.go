package domain

import (
	"fmt"
	"time"
)

// RetryAfterError reports that a provider refused work for longer than an
// in-process wait is worth, and says when to come back. Workers turn it into a
// scheduled retry (a River snooze) instead of a fast retry that would burn the
// job's attempts against a quota that will not reset for hours.
type RetryAfterError struct {
	// RetryAfter is the provider's requested wait.
	RetryAfter time.Duration
	// Err is the underlying classified error (typically wraps ErrRateLimited).
	Err error
}

func (e *RetryAfterError) Error() string {
	return fmt.Sprintf("%v (retry after %s)", e.Err, e.RetryAfter.Round(time.Second))
}

func (e *RetryAfterError) Unwrap() error { return e.Err }
