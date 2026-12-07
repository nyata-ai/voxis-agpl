package clamav

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"log/slog"
	"net"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/port"
)

func TestParseResponse(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		raw        string
		wantClean  bool
		wantThreat string
		wantErr    bool
	}{
		{
			name:      "clean response",
			raw:       "stream: OK",
			wantClean: true,
		},
		{
			name:      "clean response with null terminator",
			raw:       "stream: OK\x00",
			wantClean: true,
		},
		{
			name:      "clean response with newline",
			raw:       "stream: OK\n",
			wantClean: true,
		},
		{
			name:       "virus found",
			raw:        "stream: Win.Trojan.Agent-123 FOUND",
			wantClean:  false,
			wantThreat: "Win.Trojan.Agent-123",
		},
		{
			name:       "virus found with null terminator",
			raw:        "stream: Eicar-Signature FOUND\x00",
			wantClean:  false,
			wantThreat: "Eicar-Signature",
		},
		{
			name:       "virus found with newline",
			raw:        "stream: ClamAV-Test-File FOUND\n",
			wantClean:  false,
			wantThreat: "ClamAV-Test-File",
		},
		{
			name:    "error response",
			raw:     "INSTREAM size limit exceeded. ERROR",
			wantErr: true,
		},
		{
			// AlertExceedsMax=yes phrases a tripped scan limit as a detection.
			// The scan never completed, so it must be an error: neither a clean
			// verdict nor an accusation against the file.
			name:    "limits exceeded is an incomplete scan, not malware",
			raw:     "stream: Heuristics.Limits.Exceeded FOUND",
			wantErr: true,
		},
		{
			name:    "limits exceeded names the specific limit",
			raw:     "stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND\x00",
			wantErr: true,
		},
		{
			name:    "empty response",
			raw:     "",
			wantErr: true,
		},
		{
			name:    "unknown response",
			raw:     "some garbage",
			wantErr: true,
		},
	}

	scanner := New(slog.Default())
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			result, err := scanner.parseResponse(tt.raw)
			if tt.wantErr {
				require.Error(t, err)
				assert.Nil(t, result)
				return
			}
			require.NoError(t, err)
			require.NotNil(t, result)
			assert.Equal(t, tt.wantClean, result.Clean)
			assert.Equal(t, tt.wantThreat, result.ThreatName)
		})
	}
}

// End to end against a fake clamd: an oversized stream must surface as an
// error, so ScanMediaWorker records scan_error and the media stays blocked.
func TestScan_LimitsExceededIsAnError(t *testing.T) {
	t.Parallel()

	ln, err := (&net.ListenConfig{}).Listen(context.Background(), "tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()

		// Drain the INSTREAM command and framed chunks up to the client's
		// zero-length terminator, then answer the way clamd does with
		// AlertExceedsMax=yes. The read loop is bounded: this payload is one chunk.
		buf := make([]byte, 512)
		var got []byte
		for range 16 {
			n, readErr := conn.Read(buf)
			got = append(got, buf[:n]...)
			if readErr != nil {
				return
			}
			if bytes.HasSuffix(got, []byte{0, 0, 0, 0}) {
				break
			}
		}
		_, _ = conn.Write([]byte("stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND\x00"))
	}()

	scanner := New(slog.Default(), WithAddress(ln.Addr().String()))
	result, err := scanner.Scan(context.Background(), bytes.NewReader([]byte("oversized")))

	require.Error(t, err)
	assert.Nil(t, result, "an incomplete scan must not produce a verdict")
	assert.Contains(t, err.Error(), "Heuristics.Limits.Exceeded.MaxFileSize")
	require.ErrorIs(t, err, port.ErrScanIncomplete, "the worker keys its no-retry rule on this")
}

func TestAvailable_PongResponse(t *testing.T) {
	t.Parallel()

	// Start a mock TCP server that responds to PING with PONG.
	ln, err := (&net.ListenConfig{}).Listen(context.Background(), "tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()

		buf := make([]byte, 64)
		n, readErr := conn.Read(buf)
		if readErr != nil {
			return
		}

		// Verify we received zPING\x00 — respond with null-terminated PONG
		// matching real clamd z-protocol behavior.
		if string(buf[:n]) == "zPING\x00" {
			_, _ = conn.Write([]byte("PONG\x00"))
		}
	}()

	logger := slog.Default()
	scanner := New(logger, WithAddress(ln.Addr().String()))

	available := scanner.Available(context.Background())
	assert.True(t, available)
}

func TestAvailable_NotReachable(t *testing.T) {
	t.Parallel()

	logger := slog.Default()
	// Use an address that will refuse connections.
	scanner := New(logger, WithAddress("127.0.0.1:1"))

	available := scanner.Available(context.Background())
	assert.False(t, available)
}

func TestAvailable_BadResponse(t *testing.T) {
	t.Parallel()

	// Start a mock TCP server that responds with something other than PONG.
	ln, err := (&net.ListenConfig{}).Listen(context.Background(), "tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()

		buf := make([]byte, 64)
		_, _ = conn.Read(buf)
		_, _ = conn.Write([]byte("NOT-PONG"))
	}()

	logger := slog.Default()
	scanner := New(logger, WithAddress(ln.Addr().String()))

	available := scanner.Available(context.Background())
	assert.False(t, available)
}

// fakeClamd accepts one connection and parses it as clamd does: the
// "zINSTREAM\0" command, then [4-byte big-endian length][data] chunks until a
// zero length. Only that exact terminator gets reply; zero bytes inside the
// data never count as one. It reports whether the terminator arrived.
// Bounded: 1 MiB of chunk data at most.
func fakeClamd(t *testing.T, reply string) (addr string, sawTerminator <-chan bool) {
	t.Helper()
	ln, err := (&net.ListenConfig{}).Listen(context.Background(), "tcp", "127.0.0.1:0")
	require.NoError(t, err)
	t.Cleanup(func() { _ = ln.Close() })

	done := make(chan bool, 1)
	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			done <- false
			return
		}
		defer conn.Close()
		ok := readInstream(bufio.NewReader(conn), 1<<20)
		if ok {
			_, _ = conn.Write([]byte(reply))
		}
		done <- ok
	}()
	return ln.Addr().String(), done
}

// readInstream consumes one INSTREAM request and reports whether it ended
// with the zero-length terminator. Any framing error, EOF or more than limit
// bytes of chunk data returns false.
func readInstream(r *bufio.Reader, limit int) bool {
	cmd, err := r.ReadString(0)
	if err != nil || cmd != "zINSTREAM\x00" {
		return false
	}
	var lenBuf [4]byte
	for total := 0; total <= limit; {
		if _, err := io.ReadFull(r, lenBuf[:]); err != nil {
			return false
		}
		n := int(binary.BigEndian.Uint32(lenBuf[:]))
		if n == 0 {
			return true
		}
		total += n
		if total > limit {
			return false
		}
		if _, err := io.CopyN(io.Discard, r, int64(n)); err != nil {
			return false
		}
	}
	return false
}

// Input longer than the stream limit must fail without sending the
// terminator: clamd must never be asked for a verdict on a prefix.
func TestScan_OverLimitInputIsRefusedNotTruncated(t *testing.T) {
	t.Parallel()
	addr, sawTerminator := fakeClamd(t, "stream: OK\x00")

	scanner := New(slog.Default(), WithAddress(addr))
	scanner.maxStream = 10

	result, err := scanner.Scan(context.Background(), bytes.NewReader(make([]byte, 11)))

	require.Error(t, err)
	assert.Nil(t, result)
	assert.Contains(t, err.Error(), "refusing to scan a prefix")
	assert.False(t, <-sawTerminator, "the terminator must not be sent after a cut stream")
}

func TestScan_InputAtLimitIsScanned(t *testing.T) {
	t.Parallel()
	addr, sawTerminator := fakeClamd(t, "stream: OK\x00")

	scanner := New(slog.Default(), WithAddress(addr))
	scanner.maxStream = 10

	result, err := scanner.Scan(context.Background(), bytes.NewReader(make([]byte, 10)))

	require.NoError(t, err)
	assert.True(t, result.Clean)
	assert.True(t, <-sawTerminator)
}

func TestScan_ClamdDownIsAnError(t *testing.T) {
	t.Parallel()
	scanner := New(slog.Default(), WithAddress("127.0.0.1:1"))

	result, err := scanner.Scan(context.Background(), bytes.NewReader([]byte("audio")))

	require.Error(t, err)
	assert.Nil(t, result)
	assert.Contains(t, err.Error(), "connect to clamd")
}

// clamd accepting the stream but never answering must end at the deadline.
func TestScan_SilentClamdTimesOut(t *testing.T) {
	t.Parallel()
	ln, err := (&net.ListenConfig{}).Listen(context.Background(), "tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()
	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()
		_, _ = io.Copy(io.Discard, conn) // read everything, answer nothing
	}()

	scanner := New(slog.Default(), WithAddress(ln.Addr().String()))
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()

	start := time.Now()
	result, scanErr := scanner.Scan(ctx, bytes.NewReader([]byte("audio")))

	require.Error(t, scanErr)
	assert.Nil(t, result)
	assert.Less(t, time.Since(start), 5*time.Second)
}

func TestParseSignatureDate(t *testing.T) {
	t.Parallel()

	got, err := parseSignatureDate("ClamAV 1.4.3/27850/Sun Dec  6 08:30:02 2026")
	require.NoError(t, err)
	assert.Equal(t, time.Date(2026, time.December, 6, 8, 30, 2, 0, time.UTC), got)

	got, err = parseSignatureDate("ClamAV 1.4.3/27860/Wed Dec 16 08:30:02 2026")
	require.NoError(t, err)
	assert.Equal(t, 16, got.Day())

	_, err = parseSignatureDate("ClamAV 1.4.3")
	require.Error(t, err, "no database loaded")

	_, err = parseSignatureDate("ClamAV 1.4.3/27850/not a date")
	require.Error(t, err)
}
