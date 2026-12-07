// Package spool stages decrypted audio on local disk between a provider
// adapter's Upload and the call that sends it, and reaps what crashed
// processes left behind. Speechmatics and MAI share it; each names its own
// Layout so their tokens and directories never mix.
package spool

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/voxis/backend/internal/domain"
)

// Staged file names. The pattern is part of the cross-component contract with
// the server's global temp sweeper, which reaps abandoned spool directories by
// their Layout.DirPrefix on its own schedule.
const (
	FilePrefix  = "audio-"
	FileSuffix  = ".bin"
	FilePattern = FilePrefix + "*" + FileSuffix
)

// StaleDirMaxAge is how old a SIBLING spool directory must be before the
// startup sweep reaps it. A sibling belongs to a different process, so it can
// hold no in-flight submission of ours; an hour is only wide enough to avoid
// racing a sibling that is starting up at the same moment. Anything longer
// would leave decrypted audio on disk for no benefit.
const StaleDirMaxAge = time.Hour

// maxSweepEntries bounds both sweep loops (Power of 10 rule 2). Neither count
// is ours to reason about: os.TempDir() is shared with every other process on
// the host, and a spool directory's file count comes from the filesystem rather
// than from a value this package controls. 10k is far past any plausible real
// count, so the cap only ever fires on a pathological directory — where
// walking the whole thing is exactly what we do not want to do.
const maxSweepEntries = 10000

// Layout names one adapter's staging area.
//
// Each process gets its OWN directory from os.MkdirTemp(root, DirPrefix) — an
// unpredictable suffix the process creates itself. A fixed path under
// os.TempDir() could be pre-created (or symlinked elsewhere) by any local user
// before the service starts, which would hand decrypted audio to whoever won
// that race.
type Layout struct {
	// Label prefixes every returned error, e.g. "speechmatics".
	Label string
	// Provider names the adapter in log lines, e.g. "Speechmatics".
	Provider string
	// TokenPrefix marks the opaque staging token, e.g. "smspool:".
	TokenPrefix string
	// TokenName describes the token in errors, e.g. "a Speechmatics staging token".
	TokenName string
	// DirPrefix is the per-process directory prefix, e.g. "voxis-sm-spool-".
	DirPrefix string
}

// Stage copies src to a new file in dir and returns its path. The caller owns
// the file and must remove it. It stops one byte past maxBytes rather than
// filling the disk first, so an oversized job fails locally instead of after a
// long upload.
func (l Layout) Stage(dir string, src io.Reader, maxBytes int64, logger *slog.Logger) (string, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", fmt.Errorf("%s: create spool dir: %w", l.Label, err)
	}

	f, err := os.CreateTemp(dir, FilePattern)
	if err != nil {
		return "", fmt.Errorf("%s: create spool file: %w", l.Label, err)
	}
	path := f.Name()

	// One extra byte past the ceiling proves the source is oversized.
	written, copyErr := io.Copy(f, io.LimitReader(src, maxBytes+1))
	closeErr := f.Close()

	switch {
	case copyErr != nil:
		l.Remove(path, logger)
		return "", fmt.Errorf("%s: spool audio: %w", l.Label, copyErr)
	case closeErr != nil:
		l.Remove(path, logger)
		return "", fmt.Errorf("%s: close spool file: %w", l.Label, closeErr)
	case written > maxBytes:
		l.Remove(path, logger)
		return "", fmt.Errorf("%s: audio exceeds the %d byte submission ceiling: %w",
			l.Label, maxBytes, domain.ErrInvalidInput)
	}

	return path, nil
}

// Token wraps a staged path in the opaque staging token. It is not a URL.
func (l Layout) Token(path string) string { return l.TokenPrefix + path }

// ParseToken extracts the staged file path from a token produced by Token and
// proves it names a file in spoolDir.
//
// The token arrives as TranscriptionRequest.AudioURL, so it is attacker-shaped
// input as far as this package is concerned. Without the two checks below, a
// crafted AudioURL would make the adapter open — and then delete — any path on
// the host readable by the service account.
func (l Layout) ParseToken(token, spoolDir string) (string, error) {
	if !strings.HasPrefix(token, l.TokenPrefix) {
		return "", fmt.Errorf("%s: AudioURL is not %s "+
			"(the transcription was staged by a different provider): %w", l.Label, l.TokenName, domain.ErrInvalidInput)
	}
	raw := strings.TrimPrefix(token, l.TokenPrefix)
	if raw == "" {
		return "", fmt.Errorf("%s: empty staging token: %w", l.Label, domain.ErrInvalidInput)
	}

	path := filepath.Clean(raw)
	if filepath.Dir(path) != filepath.Clean(spoolDir) {
		return "", fmt.Errorf("%s: staging token points outside the spool directory: %w",
			l.Label, domain.ErrInvalidInput)
	}
	matched, matchErr := filepath.Match(FilePattern, filepath.Base(path))
	if matchErr != nil || !matched {
		return "", fmt.Errorf("%s: staging token is not a %s file: %w",
			l.Label, FilePattern, domain.ErrInvalidInput)
	}
	return path, nil
}

// Remove deletes a staged file, logging anything but "already gone".
// Plaintext audio must not outlive the submission it was staged for, so this
// runs on every exit path including early errors.
func (l Layout) Remove(path string, logger *slog.Logger) {
	if path == "" {
		return
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) && logger != nil {
		logger.Warn("failed to remove "+l.Provider+" spool file", "path", path, "error", err)
	}
}

// SweepStaleDirs removes spool directories left behind by earlier processes:
// every DirPrefix directory under root except self, once it is older than
// maxAge. A crash between staging and sending must not leave decrypted audio
// on disk indefinitely.
//
// Only spool-shaped files are removed, and only from a spool-shaped directory,
// so a name collision with something else cannot turn this into a delete
// primitive. Symlinks are skipped: DirEntry.IsDir is lstat-shaped, so a symlink
// pointing at, say, /var/lib never matches. Failures are logged, never fatal —
// a sweep is hygiene, not a precondition for transcribing.
func (l Layout) SweepStaleDirs(root, self string, maxAge time.Duration, logger *slog.Logger) {
	entries, err := os.ReadDir(root)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) && logger != nil {
			logger.Warn("failed to read the "+l.Provider+" spool root", "error", err)
		}
		return
	}

	cutoff := time.Now().Add(-maxAge)
	selfClean := filepath.Clean(self)
	removed := 0
	limit := min(len(entries), maxSweepEntries)

	for i := 0; i < limit; i++ {
		if !entries[i].IsDir() || !strings.HasPrefix(entries[i].Name(), l.DirPrefix) {
			continue
		}
		dir := filepath.Join(root, entries[i].Name())
		if filepath.Clean(dir) == selfClean {
			continue // this process's own directory holds live submissions
		}
		info, infoErr := entries[i].Info()
		if infoErr != nil || info.ModTime().After(cutoff) {
			continue
		}
		removed += l.purgeDir(dir, logger)
	}

	if removed > 0 && logger != nil {
		logger.Warn("removed orphaned "+l.Provider+" spool files", "count", removed)
	}
}

// purgeDir removes the staged files in one abandoned spool directory and then
// the directory itself, returning how many files it deleted. A directory
// holding anything else is left in place: os.Remove fails on a non-empty
// directory, which is the outcome we want.
func (l Layout) purgeDir(dir string, logger *slog.Logger) int {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) && logger != nil {
			logger.Warn("failed to read an orphaned "+l.Provider+" spool dir", "dir", dir, "error", err)
		}
		return 0
	}

	removed := 0
	limit := min(len(entries), maxSweepEntries)

	for i := 0; i < limit; i++ {
		if !entries[i].Type().IsRegular() {
			continue
		}
		matched, matchErr := filepath.Match(FilePattern, entries[i].Name())
		if matchErr != nil || !matched {
			continue
		}
		l.Remove(filepath.Join(dir, entries[i].Name()), logger)
		removed++
	}

	if err := os.Remove(dir); err != nil && !errors.Is(err, os.ErrNotExist) && logger != nil {
		logger.Warn("failed to remove an orphaned "+l.Provider+" spool dir", "dir", dir, "error", err)
	}
	return removed
}
