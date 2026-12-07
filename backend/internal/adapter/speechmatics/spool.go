package speechmatics

import (
	"io"
	"log/slog"
	"time"

	"github.com/voxis/backend/internal/adapter/spool"
)

// Staging layout. The token is not a URL; it reaches Submit through a database
// column, which is why spool.Layout.ParseToken treats it as attacker-shaped.
// The directory prefix is a cross-component contract: the server's global temp
// sweeper reaps abandoned "voxis-sm-spool-*" directories on its own schedule,
// so neither half may be renamed without the other.
const (
	spoolTokenPrefix = "smspool:"
	spoolDirPrefix   = "voxis-sm-spool-"
)

// spoolLayout is never modified after package initialization.
var spoolLayout = spool.Layout{
	Label:       "speechmatics",
	Provider:    "Speechmatics",
	TokenPrefix: spoolTokenPrefix,
	TokenName:   "a Speechmatics staging token",
	DirPrefix:   spoolDirPrefix,
}

// maxSpoolBytes is the staged-file ceiling. Speechmatics accepts up to 1 GB in
// the request body; the headroom below that covers multipart framing so an
// oversized job fails locally with a clear error instead of after a long
// upload. The 60-minute chunker keeps real jobs far under this (a 60-min
// 48 kHz mono 16-bit WAV is ~345 MB).
const maxSpoolBytes int64 = 900 << 20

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
