package clamav

import (
	"bytes"
	"context"
	"encoding/base64"
	"log/slog"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// eicarBase64 is the EICAR anti-malware test file, base64-encoded so that
// neither this source file nor the compiled test binary contains the
// plaintext signature (Windows Defender quarantines files that do). It is
// decoded only in memory, at test time.
const eicarBase64 = "WDVPIVAlQEFQWzRcUFpYNTQoUF4pN0NDKTd9JEVJQ0FSLVNUQU5EQVJELUFOVElWSVJVUy1URVNULUZJTEUhJEgrSCo="

// realClamd returns a scanner pointed at a real clamd, or skips. Run with,
// for example:
//
//	docker run -d -p 127.0.0.1:3310:3310 clamav/clamav:1.4
//	CLAMAV_TEST_ADDRESS=127.0.0.1:3310 go test ./internal/adapter/clamav/
func realClamd(t *testing.T) *Scanner {
	t.Helper()
	addr := os.Getenv("CLAMAV_TEST_ADDRESS")
	if addr == "" {
		t.Skip("CLAMAV_TEST_ADDRESS not set; skipping tests against a real clamd")
	}
	s := New(slog.Default(), WithAddress(addr))
	require.True(t, s.Available(context.Background()), "clamd at %s is not answering PING", addr)
	return s
}

func TestRealClamd_EICARIsInfected(t *testing.T) {
	s := realClamd(t)
	eicar, err := base64.StdEncoding.DecodeString(eicarBase64)
	require.NoError(t, err)

	result, err := s.Scan(context.Background(), bytes.NewReader(eicar))

	require.NoError(t, err)
	assert.False(t, result.Clean)
	assert.Contains(t, result.ThreatName, "Eicar")
}

func TestRealClamd_CleanBytesAreClean(t *testing.T) {
	s := realClamd(t)

	result, err := s.Scan(context.Background(), bytes.NewReader(bytes.Repeat([]byte("RIFF....WAVEfmt "), 4096)))

	require.NoError(t, err)
	assert.True(t, result.Clean)
}

func TestRealClamd_SignatureDateParses(t *testing.T) {
	s := realClamd(t)

	built, err := s.SignatureDate(context.Background())

	require.NoError(t, err)
	assert.WithinDuration(t, time.Now(), built, 60*24*time.Hour, "an implausible date means the VERSION reply format changed")
}
