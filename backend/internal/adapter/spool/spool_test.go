package spool

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
)

var testLayout = Layout{
	Label:       "test",
	Provider:    "Test",
	TokenPrefix: "testspool:",
	TokenName:   "a Test staging token",
	DirPrefix:   "voxis-test-spool-",
}

func TestStage_WritesWithinTheCeiling(t *testing.T) {
	dir := t.TempDir()
	path, err := testLayout.Stage(dir, strings.NewReader("audio-bytes"), 11, nil)
	require.NoError(t, err)

	assert.Equal(t, dir, filepath.Dir(path))
	matched, err := filepath.Match(FilePattern, filepath.Base(path))
	require.NoError(t, err)
	assert.True(t, matched, "the sweeper only reaps %s files", FilePattern)
	content, err := os.ReadFile(path) //nolint:gosec // test-owned temp path
	require.NoError(t, err)
	assert.Equal(t, "audio-bytes", string(content))
}

func TestStage_RefusesOversizedAudioAndRemovesIt(t *testing.T) {
	dir := t.TempDir()
	_, err := testLayout.Stage(dir, strings.NewReader("twelve bytes"), 11, nil)
	require.ErrorIs(t, err, domain.ErrInvalidInput)
	assert.True(t, strings.HasPrefix(err.Error(), "test: "), "errors carry the adapter label")

	entries, err := os.ReadDir(dir)
	require.NoError(t, err)
	assert.Empty(t, entries, "the oversized spool file must be removed")
}

// The token is attacker-shaped input, so it must prove it names a file staged
// in this spool dir. Without that, a crafted AudioURL turns the adapter into
// an arbitrary open-and-delete.
func TestParseToken_RejectsAnythingOutsideTheSpoolDir(t *testing.T) {
	spoolDir := t.TempDir()
	elsewhere := t.TempDir()

	valid := filepath.Join(spoolDir, "audio-abc.bin")
	got, err := testLayout.ParseToken(testLayout.Token(valid), spoolDir)
	require.NoError(t, err)
	assert.Equal(t, valid, got)

	tests := []struct {
		name  string
		token string
	}{
		{"no prefix", "/etc/passwd"},
		{"another layout's prefix", "otherspool:" + valid},
		{"empty path", testLayout.TokenPrefix},
		{"another directory", testLayout.Token(filepath.Join(elsewhere, "audio-abc.bin"))},
		{"absolute escape", testLayout.Token("/etc/passwd")},
		{"traversal out and back", testLayout.Token(filepath.Join(spoolDir, "..", "audio-abc.bin"))},
		{"nested subdirectory", testLayout.Token(filepath.Join(spoolDir, "sub", "audio-abc.bin"))},
		{"wrong basename prefix", testLayout.Token(filepath.Join(spoolDir, "secret.bin"))},
		{"wrong basename suffix", testLayout.Token(filepath.Join(spoolDir, "audio-abc.key"))},
		{"the spool dir itself", testLayout.Token(spoolDir)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, parseErr := testLayout.ParseToken(tt.token, spoolDir)
			require.ErrorIs(t, parseErr, domain.ErrInvalidInput)
		})
	}

	_, err = testLayout.ParseToken("/etc/passwd", spoolDir)
	assert.Contains(t, err.Error(), "is not a Test staging token")
}

func TestRemove_IgnoresMissingAndEmptyPaths(t *testing.T) {
	path := filepath.Join(t.TempDir(), "audio-1.bin")
	require.NoError(t, os.WriteFile(path, []byte("x"), 0o600))

	testLayout.Remove(path, nil)
	assert.NoFileExists(t, path)
	testLayout.Remove(path, nil) // already gone: no panic, nothing to log
	testLayout.Remove("", nil)
}

func TestSweepStaleDirs_ReapsOnlyOldSiblingsOfThisLayout(t *testing.T) {
	root := t.TempDir()
	mkSpool := func(name, file string) (string, string) {
		dir := filepath.Join(root, name)
		require.NoError(t, os.Mkdir(dir, 0o700))
		path := filepath.Join(dir, file)
		require.NoError(t, os.WriteFile(path, []byte("plaintext"), 0o600))
		return dir, path
	}

	deadDir, deadFile := mkSpool(testLayout.DirPrefix+"dead", "audio-1.bin")
	liveDir, liveFile := mkSpool(testLayout.DirPrefix+"live", "audio-2.bin")
	selfDir, selfFile := mkSpool(testLayout.DirPrefix+"self", "audio-3.bin")
	otherDir, otherFile := mkSpool("voxis-other-spool-old", "audio-4.bin")

	old := time.Now().Add(-2 * time.Hour)
	for _, dir := range []string{deadDir, selfDir, otherDir} {
		require.NoError(t, os.Chtimes(dir, old, old))
	}

	testLayout.SweepStaleDirs(root, selfDir, StaleDirMaxAge, nil)

	assert.NoFileExists(t, deadFile, "a dead process cannot have in-flight submissions")
	assert.NoDirExists(t, deadDir, "the emptied directory goes too")
	assert.FileExists(t, liveFile, "a sibling younger than the cutoff is left alone")
	assert.DirExists(t, liveDir)
	assert.FileExists(t, selfFile, "the sweep must not reap this process's own dir")
	assert.FileExists(t, otherFile, "only this layout's directories are swept")
}

func TestSweepStaleDirs_LeavesUnexpectedContentAlone(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, testLayout.DirPrefix+"mixed")
	require.NoError(t, os.Mkdir(dir, 0o700))

	spooled := filepath.Join(dir, "audio-1.bin")
	foreign := filepath.Join(dir, "notes.txt")
	require.NoError(t, os.WriteFile(spooled, []byte("audio"), 0o600))
	require.NoError(t, os.WriteFile(foreign, []byte("someone else's"), 0o600))

	old := time.Now().Add(-2 * time.Hour)
	require.NoError(t, os.Chtimes(dir, old, old))

	testLayout.SweepStaleDirs(root, filepath.Join(root, "self"), StaleDirMaxAge, nil)

	assert.NoFileExists(t, spooled, "spool-shaped files are removed")
	assert.FileExists(t, foreign, "anything else is left in place")
	assert.DirExists(t, dir, "so the non-empty directory survives too")
}

func TestSweepStaleDirs_MissingRootIsNotAnError(t *testing.T) {
	testLayout.SweepStaleDirs(filepath.Join(t.TempDir(), "gone"), "", StaleDirMaxAge, nil)
}
