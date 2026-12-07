package main

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/voxis/backend/internal/port"
	"github.com/voxis/backend/internal/worker"
)

// clamAVProbe reports ClamAV as unhealthy when clamd is unreachable or its
// signature database is older than worker.StaleSignatureAge. Scans still run
// on old signatures; the System page is where an operator sees that freshclam
// has stopped updating.
func clamAVProbe(scanner port.MalwareScanner) func(context.Context) error {
	return func(ctx context.Context) error {
		if scanner == nil || !scanner.Available(ctx) {
			return errors.New("clamav is unavailable")
		}
		built, err := scanner.SignatureDate(ctx)
		if err != nil {
			return fmt.Errorf("read signature date: %w", err)
		}
		if age := time.Since(built); age > worker.StaleSignatureAge {
			return fmt.Errorf("signatures are %d hours old (built %s)", int(age.Hours()), built.Format(time.DateOnly))
		}
		return nil
	}
}
