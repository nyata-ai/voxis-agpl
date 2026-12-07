package main

import (
	"context"
	"log/slog"
	"time"
)

// River's share of the shutdown budget. Together they keep the 30 s River had
// before, so the whole shutdown (HTTP drain plus River) still fits systemd's
// TimeoutStopSec=60 on the production unit.
//
// The soft stop lets running jobs finish. Whatever is still running after it
// is canceled by the hard stop rather than abandoned by process exit: an
// abandoned job stays "running" in River until the rescuer reclaims it after
// its own Timeout (two hours for a transcribe job), and a lost final attempt
// never reaches the worker's failure handling at all. A canceled job returns
// through its normal error path, so River records the attempt and the worker
// can release credits and, on a final attempt, fail its row.
const (
	riverSoftStopTimeout = 20 * time.Second
	riverHardStopTimeout = 10 * time.Second
)

// riverStopper is the shutdown surface of *river.Client, kept as an interface
// so the escalation is unit-testable.
type riverStopper interface {
	Stop(ctx context.Context) error
	StopAndCancel(ctx context.Context) error
}

// stopRiver stops the River client gracefully, escalating to StopAndCancel when
// running jobs outlast riverSoftStopTimeout. A soft stop that times out leaves
// the client running, so the hard stop is still able to take over.
func stopRiver(client riverStopper, logger *slog.Logger) {
	softCtx, softCancel := context.WithTimeout(context.Background(), riverSoftStopTimeout)
	defer softCancel()
	softErr := client.Stop(softCtx)
	if softErr == nil {
		logger.Info("River client stopped")
		return
	}

	logger.Warn("River jobs still running after the graceful stop window; canceling them",
		"error", softErr, "window", riverSoftStopTimeout)
	hardCtx, hardCancel := context.WithTimeout(context.Background(), riverHardStopTimeout)
	defer hardCancel()
	if err := client.StopAndCancel(hardCtx); err != nil {
		logger.Error("failed to stop River client", "error", err)
		return
	}
	logger.Info("River client stopped after canceling running jobs")
}
