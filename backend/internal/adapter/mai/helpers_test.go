package mai

import (
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// testEndpoint passes Config validation; requests to it are rerouted to an
// httptest server by rewriteTransport, so validation is never bypassed.
const testEndpoint = "https://voxis-test.cognitiveservices.azure.com"

func testConfig() Config {
	return Config{
		Endpoint:        testEndpoint,
		APIKey:          "test-key-not-real",
		Model:           ModelMAI25,
		TranscribeStyle: StyleClean,
	}
}

func discardLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// rewriteTransport sends every request to target, keeping path and query.
type rewriteTransport struct {
	target *url.URL
	inner  http.RoundTripper
}

func (rt rewriteTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	clone.URL.Scheme = rt.target.Scheme
	clone.URL.Host = rt.target.Host
	clone.Host = rt.target.Host
	return rt.inner.RoundTrip(clone)
}

// newTestClient wires a client to srv with fast retries and a temp spool root.
// extra options are applied after those defaults.
func newTestClient(t *testing.T, srv *httptest.Server, splitter WAVSplitter, cfg Config, extra ...Option) *Client {
	t.Helper()
	target, err := url.Parse(srv.URL)
	require.NoError(t, err)
	hc := &http.Client{Transport: rewriteTransport{target: target, inner: srv.Client().Transport}}

	opts := []Option{
		WithHTTPClient(hc),
		WithLogger(discardLogger()),
		withSpoolRoot(t.TempDir()),
		withBackoffBase(time.Millisecond),
		withRequestTimeout(5 * time.Second),
	}
	c, err := NewClient(cfg, splitter, append(opts, extra...)...)
	require.NoError(t, err)
	return c
}

// wavBytes renders a silent PCM WAV with the given layout.
func wavBytes(seconds float64, sampleRate, channels, bits int) []byte {
	blockAlign := channels * bits / 8
	dataBytes := int(seconds*float64(sampleRate)) * blockAlign

	header := make([]byte, 44)
	copy(header[0:4], "RIFF")
	binary.LittleEndian.PutUint32(header[4:8], uint32(36+dataBytes)) //nolint:gosec // test sizes are small
	copy(header[8:12], "WAVE")
	copy(header[12:16], "fmt ")
	binary.LittleEndian.PutUint32(header[16:20], 16)
	binary.LittleEndian.PutUint16(header[20:22], 1)
	binary.LittleEndian.PutUint16(header[22:24], uint16(channels))              //nolint:gosec // test value
	binary.LittleEndian.PutUint32(header[24:28], uint32(sampleRate))            //nolint:gosec // test value
	binary.LittleEndian.PutUint32(header[28:32], uint32(sampleRate*blockAlign)) //nolint:gosec // test value
	binary.LittleEndian.PutUint16(header[32:34], uint16(blockAlign))            //nolint:gosec // test value
	binary.LittleEndian.PutUint16(header[34:36], uint16(bits))                  //nolint:gosec // test value
	copy(header[36:40], "data")
	binary.LittleEndian.PutUint32(header[40:44], uint32(dataBytes)) //nolint:gosec // test sizes are small
	return append(header, make([]byte, dataBytes)...)
}

// fakeSplitter writes one silent 16 kHz mono WAV per entry in seconds and
// records what it was asked to do.
type fakeSplitter struct {
	mu       sync.Mutex
	seconds  []float64
	err      error
	calls    int
	maxSec   int
	inputSaw bool
}

func (f *fakeSplitter) SplitByDurationWAV(_ context.Context, inputPath, outputDir string, maxDurationSec int) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	f.maxSec = maxDurationSec
	if _, err := os.Stat(inputPath); err == nil {
		f.inputSaw = true
	}
	if f.err != nil {
		return nil, f.err
	}
	paths := make([]string, 0, len(f.seconds))
	for i, s := range f.seconds {
		p := filepath.Join(outputDir, fmt.Sprintf("chunk_%04d.wav", i))
		if err := writeWAVFile(p, s); err != nil {
			return nil, err
		}
		paths = append(paths, p)
	}
	return paths, nil
}

// writeWAVFile writes a silent 16 kHz mono 16-bit piece.
func writeWAVFile(path string, seconds float64) error {
	return os.WriteFile(path, wavBytes(seconds, 16000, 1, 16), 0o600)
}

func readFixture(t *testing.T, name string) []byte {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("testdata", name))
	require.NoError(t, err)
	return raw
}
