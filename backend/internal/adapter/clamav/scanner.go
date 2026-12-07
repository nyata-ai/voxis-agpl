package clamav

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"log/slog"
	"net"
	"strings"
	"time"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

const (
	defaultAddr    = "localhost:3310"
	defaultTimeout = 120 * time.Second
	chunkSize      = 65536                                  // 64 KB — balances syscall overhead and memory
	maxStreamSize  = int64(domain.MaxMediaSize) + 1024*1024 // MaxMediaSize + 1 MB overhead
	maxRespSize    = 4096                                   // clamd responses are short

	responseClean       = "stream: OK"
	responseFoundPrefix = "stream: "
	responseFoundSuffix = " FOUND"

	// clamd running with AlertExceedsMax=yes reports input that tripped a scan
	// limit (max file size, recursion depth, scan time) as a heuristic
	// "detection". The scan did not finish, so the verdict is neither clean nor
	// malware — see parseResponse.
	responseLimitsPrefix = "Heuristics.Limits.Exceeded"
)

// Scanner implements port.MalwareScanner using ClamAV's clamd daemon.
// Connects via TCP to clamd's INSTREAM protocol. The connection should
// be localhost-only (Docker bridge). For remote clamd, use TLS or SSH
// tunnel to protect decrypted audio in transit.
type Scanner struct {
	addr      string
	timeout   time.Duration
	maxStream int64 // bytes; maxStreamSize outside tests
	logger    *slog.Logger
}

// Option configures a Scanner.
type Option func(*Scanner)

// WithAddress sets the clamd TCP address.
func WithAddress(addr string) Option { return func(s *Scanner) { s.addr = addr } }

// WithTimeout sets the scan timeout.
func WithTimeout(d time.Duration) Option { return func(s *Scanner) { s.timeout = d } }

// New creates a ClamAV scanner with the given options.
func New(logger *slog.Logger, opts ...Option) *Scanner {
	if logger == nil {
		logger = slog.Default()
	}
	s := &Scanner{addr: defaultAddr, timeout: defaultTimeout, maxStream: maxStreamSize, logger: logger}
	for _, o := range opts {
		o(s)
	}
	return s
}

// closeConn closes a clamd connection, logging any close error. The read path
// has already returned by the time deferred closes run, so a close failure
// cannot affect the scan result — but it is worth surfacing in logs.
func (s *Scanner) closeConn(conn net.Conn) {
	if err := conn.Close(); err != nil {
		s.logger.Warn("close clamd connection", "error", err)
	}
}

// Scan reads from r and returns the scan result using clamd's INSTREAM protocol.
func (s *Scanner) Scan(ctx context.Context, r io.Reader) (*port.ScanResult, error) {
	deadline, ok := ctx.Deadline()
	if !ok {
		deadline = time.Now().Add(s.timeout)
	}

	dialer := &net.Dialer{Timeout: 10 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", s.addr)
	if err != nil {
		return nil, fmt.Errorf("connect to clamd at %s: %w", s.addr, err)
	}
	defer s.closeConn(conn)

	if err := conn.SetDeadline(deadline); err != nil {
		return nil, fmt.Errorf("set deadline: %w", err)
	}

	// Send INSTREAM command
	if _, err := conn.Write([]byte("zINSTREAM\x00")); err != nil {
		return nil, fmt.Errorf("send INSTREAM command: %w", err)
	}

	if err := streamChunks(conn, r, s.maxStream); err != nil {
		return nil, err
	}

	// Send zero-length terminator
	if _, err := conn.Write([]byte{0, 0, 0, 0}); err != nil {
		return nil, fmt.Errorf("send terminator: %w", err)
	}

	// Read response (bounded to prevent memory exhaustion)
	var resp bytes.Buffer
	if _, err := io.Copy(&resp, io.LimitReader(conn, maxRespSize)); err != nil {
		return nil, fmt.Errorf("read response: %w", err)
	}

	return s.parseResponse(resp.String())
}

// streamChunks writes r to conn using clamd's INSTREAM framing:
// [4-byte big-endian length][data] per chunk. The caller sends the
// zero-length terminator.
//
// Input longer than limit is an error, never a silent cut: sending the
// terminator after a prefix would get a verdict on bytes nobody checked past
// that point, and a clean verdict would clear the whole file.
func streamChunks(conn net.Conn, r io.Reader, limit int64) error {
	buf := make([]byte, chunkSize)
	limited := io.LimitReader(r, limit+1)
	var sent int64
	for {
		n, readErr := limited.Read(buf)
		sent += int64(n)
		if sent > limit {
			return fmt.Errorf("input exceeds the %d-byte scan limit; refusing to scan a prefix", limit)
		}
		if n > 0 {
			if n > chunkSize {
				// Defensive: Read must not return more than len(buf); guard the
				// int→uint32 conversion below against overflow regardless.
				return fmt.Errorf("read returned %d bytes, exceeds chunk size %d", n, chunkSize)
			}
			var lenBuf [4]byte
			binary.BigEndian.PutUint32(lenBuf[:], uint32(n))
			if _, err := conn.Write(lenBuf[:]); err != nil {
				return fmt.Errorf("write chunk length: %w", err)
			}
			if _, err := conn.Write(buf[:n]); err != nil {
				return fmt.Errorf("write chunk data: %w", err)
			}
		}
		if readErr == io.EOF {
			return nil
		}
		if readErr != nil {
			return fmt.Errorf("read input: %w", readErr)
		}
	}
}

// Available reports whether the clamd daemon is reachable by sending a PING.
func (s *Scanner) Available(ctx context.Context) bool {
	reply, err := s.command(ctx, "zPING\x00")
	return err == nil && reply == "PONG"
}

// SignatureDate reports when clamd's loaded daily signature database was
// built, read from its VERSION reply, e.g.
// "ClamAV 1.4.3/27850/Sun Dec  6 08:30:02 2026". clamd prints that date with
// ctime(3), which carries no zone; the official image runs in UTC.
func (s *Scanner) SignatureDate(ctx context.Context) (time.Time, error) {
	reply, err := s.command(ctx, "zVERSION\x00")
	if err != nil {
		return time.Time{}, err
	}
	return parseSignatureDate(reply)
}

// parseSignatureDate extracts the database build date from a VERSION reply.
// A reply without the "/<db version>/<date>" part means clamd has no database
// loaded, which is an error: nothing can be scanned against it.
func parseSignatureDate(reply string) (time.Time, error) {
	parts := strings.SplitN(reply, "/", 3)
	if len(parts) != 3 {
		return time.Time{}, fmt.Errorf("clamd VERSION reply has no signature date: %q", reply)
	}
	built, err := time.Parse(time.ANSIC, strings.TrimSpace(parts[2]))
	if err != nil {
		return time.Time{}, fmt.Errorf("parse clamd signature date %q: %w", parts[2], err)
	}
	return built, nil
}

// command sends one short z-protocol command and returns clamd's trimmed
// reply. A read error after the reply arrived is not fatal: some clamd
// deployments drop the connection right after answering, so whatever was read
// still decides the outcome.
func (s *Scanner) command(ctx context.Context, cmd string) (string, error) {
	dialer := &net.Dialer{Timeout: 3 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", s.addr)
	if err != nil {
		return "", fmt.Errorf("connect to clamd at %s: %w", s.addr, err)
	}
	defer s.closeConn(conn)

	if err := conn.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		return "", fmt.Errorf("set deadline: %w", err)
	}
	if _, err := conn.Write([]byte(cmd)); err != nil {
		return "", fmt.Errorf("send clamd command: %w", err)
	}

	var resp bytes.Buffer
	if _, err := io.Copy(&resp, io.LimitReader(conn, maxRespSize)); err != nil {
		s.logger.Debug("clamd reply read ended with error", "error", err)
	}
	return strings.TrimRight(resp.String(), "\x00\n\r "), nil
}

// parseResponse maps one clamd reply onto a verdict. Anything it does not
// recognize is an error, which the caller turns into scan_error — the media
// then stays blocked rather than being waved through unscanned.
func (s *Scanner) parseResponse(raw string) (*port.ScanResult, error) {
	resp := strings.TrimRight(raw, "\x00\n\r ")
	if resp == responseClean {
		return &port.ScanResult{Clean: true}, nil
	}
	if strings.HasSuffix(resp, responseFoundSuffix) {
		threat := strings.TrimPrefix(resp, responseFoundPrefix)
		threat = strings.TrimSuffix(threat, responseFoundSuffix)
		if strings.HasPrefix(threat, responseLimitsPrefix) {
			// An incomplete scan, not a detection: clamd gave up at a configured
			// limit. Reporting it as malware would accuse a clean file; reporting
			// it clean would admit bytes nothing looked at.
			s.logger.Error("clamd stopped scanning at a configured limit",
				"limit", threat, "addr", s.addr)
			return nil, fmt.Errorf("%w: clamd stopped at %s", port.ErrScanIncomplete, threat)
		}
		return &port.ScanResult{Clean: false, ThreatName: threat}, nil
	}
	return nil, fmt.Errorf("unexpected clamd response: %q", resp)
}
