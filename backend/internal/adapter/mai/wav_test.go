package mai

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
)

func TestReadWAVInfo_DurationAndSize(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.wav")
	require.NoError(t, writeWAVFile(path, 2.5))

	info, err := readWAVInfo(path)
	require.NoError(t, err)
	assert.InDelta(t, 2.5, info.DurationSeconds, 1e-9)
	assert.Equal(t, int64(44+2.5*16000*2), info.SizeBytes)
}

// ffmpeg puts a LIST chunk between fmt and data; it must be skipped, not
// counted as audio.
func TestParseWAV_SkipsExtraChunks(t *testing.T) {
	plain := wavBytes(1, 16000, 1, 16)
	list := []byte("LIST\x05\x00\x00\x00abcde\x00") // odd size + pad byte
	withList := append(append(append([]byte{}, plain[:36]...), list...), plain[36:]...)

	n, err := parseWAV(bytes.NewReader(withList), int64(len(withList)))
	require.NoError(t, err)
	assert.Equal(t, int64(32000), n)
}

// A streaming writer leaves 0 or 0xFFFFFFFF in the data size; the remaining
// file length is used instead.
func TestParseWAV_UnsizedDataChunk(t *testing.T) {
	raw := wavBytes(1, 16000, 1, 16)
	binary.LittleEndian.PutUint32(raw[40:44], 0xFFFFFFFF)
	n, err := parseWAV(bytes.NewReader(raw), int64(len(raw)))
	require.NoError(t, err)
	assert.Equal(t, int64(32000), n)
}

func TestParseWAV_RejectsWrongFormat(t *testing.T) {
	tests := map[string][]byte{
		"48 kHz":    wavBytes(0.1, 48000, 1, 16),
		"stereo":    wavBytes(0.1, 16000, 2, 16),
		"24-bit":    wavBytes(0.1, 16000, 1, 24),
		"not riff":  []byte("RIFX0000WAVEfmt "),
		"truncated": []byte("RIFF"),
	}
	for name, raw := range tests {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "bad.wav")
			require.NoError(t, os.WriteFile(path, raw, 0o600))
			_, err := readWAVInfo(path)
			require.ErrorIs(t, err, domain.ErrInternal)
		})
	}
}
