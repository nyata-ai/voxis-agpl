package main

import (
	"io"
	"log/slog"
)

// discardLogger returns a logger that drops every record, for tests that need
// a logger but do not assert on its output.
func discardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}
