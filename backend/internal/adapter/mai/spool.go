package mai

import (
	"io"
	"log/slog"
	"time"

	"github.com/voxis/backend/internal/adapter/spool"
)

// Staging layout. The token is not a URL and is never persisted: the worker
// threads it straight into Transcribe. The directory prefix is a cross-component
// contract: the server's global temp sweeper reaps abandoned
// "voxis-mai-spool-*" directories on its own schedule, so neither half may be
// renamed without the other.
const (
	spoolTokenPrefix = "maispool:"
	spoolDirPrefix   = "voxis-mai-spool-"
)

// spoolLayout is never modified after package initialization.
var spoolLayout = spool.Layout{
	Label:       "mai",
	Provider:    "MAI",
	TokenPrefix: spoolTokenPrefix,
	TokenName:   "an MAI staging token",
	DirPrefix:   spoolDirPrefix,
}

// maxSpoolBytes is the staged-file ceiling. The staged file is NOT what goes to
// Microsoft — Transcribe re-encodes it to 16 kHz mono WAV pieces well under the
// 250 MB request cap — so the ceiling only bounds local disk use. It must admit
// the largest input the worker can hand over: a 1 GB media upload, or the
// enhance path's 48 kHz mono WAV (about 1 GB for three hours).
const maxSpoolBytes int64 = 2 << 30

// staleSpoolDirMaxAge is how old a sibling spool directory must be before the
// startup sweep reaps it (see spool.StaleDirMaxAge).
const staleSpoolDirMaxAge = spool.StaleDirMaxAge

func spoolFile(dir string, src io.Reader, maxBytes int64, logger *slog.Logger) (string, error) {
	return spoolLayout.Stage(dir, src, maxBytes, logger)
}

func spoolToken(path string) string { return spoolLayout.Token(path) }

func parseSpoolToken(token, spoolDir string) (string, error) {
	return spoolLayout.ParseToken(token, spoolDir)
}

func removeSpoolFile(path string, logger *slog.Logger) { spoolLayout.Remove(path, logger) }

func sweepStaleSpoolDirs(root, self string, maxAge time.Duration, logger *slog.Logger) {
	spoolLayout.SweepStaleDirs(root, self, maxAge, logger)
}
