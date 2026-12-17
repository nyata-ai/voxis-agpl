package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

var _ port.UserProvisioningLocker = (*UserRepository)(nil)

// provisioningLockWait bounds the wait for a lock slot, a connection and the
// advisory lock together. The holder generates and wraps a KEK, which can take
// a few seconds against the key service; anything longer means something is
// wrong and the request should fail rather than queue.
const provisioningLockWait = 15 * time.Second

// provisioningLockPrefix keeps the subject's lock key apart from the recording
// session locks, which hash bare session UUIDs into the same advisory key space.
const provisioningLockPrefix = "user-provisioning:"

// WithProvisioningLock serializes first-login provisioning for one Keycloak
// subject across API instances. The advisory lock belongs to a dedicated pooled
// connection, while fn uses the repository pool on other connections. Lock
// slots cap how many connections the lock can hold at once, so a burst of
// first logins cannot starve the holder of the connections it needs to finish.
func (r *UserRepository) WithProvisioningLock(ctx context.Context, subject string, fn func(context.Context) error) error {
	if subject == "" {
		return domain.ErrInvalidInput
	}
	if fn == nil {
		return fmt.Errorf("provisioning lock callback is required")
	}

	waitCtx, cancel := context.WithTimeout(ctx, provisioningLockWait)
	defer cancel()
	select {
	case r.lockSlots <- struct{}{}:
	case <-waitCtx.Done():
		return fmt.Errorf("wait for provisioning lock slot: %w", waitCtx.Err())
	}
	defer func() { <-r.lockSlots }()

	conn, err := r.pool.Acquire(waitCtx)
	if err != nil {
		return fmt.Errorf("acquire provisioning lock connection: %w", err)
	}
	defer conn.Release()
	// Release every lock before the connection goes back to the pool; a failed
	// unlock closes it instead, so no pooled session keeps the lock.
	defer releaseProvisioningLock(conn)

	if _, err = conn.Exec(waitCtx, "SELECT pg_advisory_lock(hashtextextended($1, 0))", provisioningLockPrefix+subject); err != nil {
		return fmt.Errorf("acquire provisioning lock: %w", err)
	}
	return fn(ctx)
}

func releaseProvisioningLock(conn *pgxpool.Conn) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := conn.Exec(ctx, "SELECT pg_advisory_unlock_all()"); err != nil {
		_ = conn.Conn().Close(ctx) //nolint:errcheck // Close marks the session closed even if graceful termination fails
	}
}
