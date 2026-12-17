//go:build integration

package postgres

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// Concurrent first-login requests for one subject must run provisioning one at
// a time, or each creates its own organization and KEK before the user insert
// picks a winner.
func TestWithProvisioningLock_SerializesOneSubject(t *testing.T) {
	ctx, pool := purgeTestDatabase(t, "000001_initial.up.sql")
	repo := NewUserRepository(pool)
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()

	const requests = 8
	var inside, maxInside, ran atomic.Int32
	var wg sync.WaitGroup
	errs := make([]error, requests)
	start := make(chan struct{})
	for i := range requests {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			errs[i] = repo.WithProvisioningLock(ctx, "kc-first-login-race", func(context.Context) error {
				now := inside.Add(1)
				for {
					seen := maxInside.Load()
					if now <= seen || maxInside.CompareAndSwap(seen, now) {
						break
					}
				}
				time.Sleep(20 * time.Millisecond)
				inside.Add(-1)
				ran.Add(1)
				return nil
			})
		}()
	}
	close(start)
	wg.Wait()

	for _, err := range errs {
		require.NoError(t, err)
	}
	require.Equal(t, int32(requests), ran.Load())
	require.Equal(t, int32(1), maxInside.Load(), "provisioning for one subject must not overlap")
}
