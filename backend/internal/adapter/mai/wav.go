package mai

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/voxis/backend/internal/domain"
)

// The exact PCM format every piece must have. The transcoder is asked for it;
// checking it here catches a transcoder that silently produced something else
// before the audio is shipped to Microsoft.
const (
	pieceSampleRate    = 16000
	pieceChannels      = 1
	pieceBitsPerSample = 16
)

// maxWAVChunks bounds the RIFF chunk walk (Power of 10 rule 2). ffmpeg writes
// "fmt ", an optional "LIST" and "data"; anything near this many chunks is not
// a file we produced.
const maxWAVChunks = 64

// wavInfo is what Transcribe needs to know about one transcoded piece.
type wavInfo struct {
	// DurationSeconds is derived from the data chunk length, which is exact for
	// PCM and independent of the provider.
	DurationSeconds float64
	// SizeBytes is the whole file, i.e. what goes on the wire.
	SizeBytes int64
}

// readWAVInfo validates that path is 16-bit 16 kHz mono PCM WAV and returns
// its duration and size.
func readWAVInfo(path string) (wavInfo, error) {
	f, err := os.Open(path) //nolint:gosec // path is a transcoder output inside our own temp dir
	if err != nil {
		return wavInfo{}, fmt.Errorf("mai: open transcoded piece: %w", err)
	}
	defer f.Close() //nolint:errcheck // read-only file

	stat, err := f.Stat()
	if err != nil {
		return wavInfo{}, fmt.Errorf("mai: stat transcoded piece: %w", err)
	}
	dataBytes, err := parseWAV(f, stat.Size())
	if err != nil {
		return wavInfo{}, err
	}
	const bytesPerSecond = pieceSampleRate * pieceChannels * pieceBitsPerSample / 8
	return wavInfo{
		DurationSeconds: float64(dataBytes) / bytesPerSecond,
		SizeBytes:       stat.Size(),
	}, nil
}

// parseWAV walks the RIFF chunks of r (fileSize bytes long), checks the fmt
// chunk, and returns the number of PCM bytes in the data chunk.
func parseWAV(r io.Reader, fileSize int64) (int64, error) {
	var riff [12]byte
	if _, err := io.ReadFull(r, riff[:]); err != nil {
		return 0, wavError("truncated RIFF header")
	}
	if string(riff[0:4]) != "RIFF" || string(riff[8:12]) != "WAVE" {
		return 0, wavError("not a RIFF/WAVE file")
	}

	offset := int64(len(riff))
	sawFormat := false
	for i := 0; i < maxWAVChunks; i++ {
		var header [8]byte
		if _, err := io.ReadFull(r, header[:]); err != nil {
			return 0, wavError("no data chunk")
		}
		offset += int64(len(header))
		id := string(header[0:4])
		size := int64(binary.LittleEndian.Uint32(header[4:8]))

		switch id {
		case "fmt ":
			if err := checkFormatChunk(r, size); err != nil {
				return 0, err
			}
			sawFormat = true
		case "data":
			if !sawFormat {
				return 0, wavError("data chunk before fmt chunk")
			}
			return dataChunkBytes(size, fileSize-offset), nil
		default:
			if _, err := io.CopyN(io.Discard, r, size+size%2); err != nil {
				return 0, wavError("truncated chunk")
			}
		}
		offset += size + size%2
	}
	return 0, wavError("too many RIFF chunks")
}

// checkFormatChunk reads one fmt chunk body and rejects anything but the
// expected PCM layout.
func checkFormatChunk(r io.Reader, size int64) error {
	if size < 16 || size > 64 {
		return wavError("unexpected fmt chunk size")
	}
	body := make([]byte, size+size%2)
	if _, err := io.ReadFull(r, body); err != nil {
		return wavError("truncated fmt chunk")
	}
	format := binary.LittleEndian.Uint16(body[0:2])
	channels := binary.LittleEndian.Uint16(body[2:4])
	sampleRate := binary.LittleEndian.Uint32(body[4:8])
	bits := binary.LittleEndian.Uint16(body[14:16])

	const (
		formatPCM        = 1
		formatExtensible = 0xFFFE
	)
	if format != formatPCM && format != formatExtensible {
		return wavError("not PCM")
	}
	if channels != pieceChannels || sampleRate != pieceSampleRate || bits != pieceBitsPerSample {
		return fmt.Errorf("mai: transcoded piece is %d ch / %d Hz / %d bit, want %d / %d / %d: %w",
			channels, sampleRate, bits, pieceChannels, pieceSampleRate, pieceBitsPerSample, domain.ErrInternal)
	}
	return nil
}

// dataChunkBytes trusts the declared data size unless it overruns the file,
// which is what a streaming writer leaves behind (0 or 0xFFFFFFFF). The result
// is rounded down to whole 16-bit mono frames.
func dataChunkBytes(declared, remaining int64) int64 {
	n := declared
	if n <= 0 || n > remaining {
		n = remaining
	}
	if n < 0 {
		n = 0
	}
	const frameBytes = pieceChannels * pieceBitsPerSample / 8
	return n - n%frameBytes
}

var errBadWAV = errors.New("mai: transcoded piece is not a usable WAV")

func wavError(reason string) error {
	return fmt.Errorf("%w (%s): %w", errBadWAV, reason, domain.ErrInternal)
}
