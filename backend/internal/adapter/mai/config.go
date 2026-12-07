// Package mai implements Microsoft MAI-Transcribe (Azure Speech "fast
// transcription" with enhancedMode) as an opt-in, SYNCHRONOUS transcription
// provider.
//
// The port's Upload -> Submit -> GetStatus split assumes an asynchronous
// provider. MAI answers one multipart POST with the finished transcript, so the
// adapter bridges it like the Speechmatics one does: Upload spools the
// plaintext audio to a per-process temp dir and returns an opaque staging
// token, and Transcribe (port.SyncTranscriptionProvider) performs the real
// work. Submit and GetStatus exist only to satisfy the port and always fail.
//
// Nothing is stored provider-side after the response ("no data trace"), so
// Delete has nothing to do. Microsoft does become a processor of the audio:
// check its region and terms against your own data-handling commitments
// before turning this on.
package mai

import (
	"fmt"
	"net/url"
	"os"
	"strings"

	"github.com/voxis/backend/internal/domain"
)

// Supported models. There is deliberately no default: the operator chooses.
const (
	ModelMAI2  = "MAI-Transcribe-2"
	ModelMAI25 = "MAI-Transcribe-2.5"
)

// Transcription styles. Clean drops fillers and false starts; verbatim keeps
// them.
const (
	StyleClean    = "clean"
	StyleVerbatim = "verbatim"
)

// allowedHostSuffixes are the two Azure endpoint host forms: a custom
// resource subdomain or a regional endpoint. Anything else would send audio
// and the subscription key to a host we never meant to trust.
var allowedHostSuffixes = []string{
	".cognitiveservices.azure.com",
	".api.cognitive.microsoft.com",
}

// Config holds the adapter's environment-derived settings.
type Config struct {
	// Endpoint is the https origin of the Speech resource, without a trailing
	// slash or path.
	Endpoint string
	// APIKey is the resource key. Never logged.
	APIKey string
	// Model is ModelMAI2 or ModelMAI25.
	Model string
	// TranscribeStyle is StyleClean or StyleVerbatim.
	TranscribeStyle string
}

// LoadConfig reads the adapter configuration from the environment:
//
//	MAI_ENDPOINT          required; https://<resource>.cognitiveservices.azure.com
//	                      or https://<region>.api.cognitive.microsoft.com
//	MAI_API_KEY           required
//	MAI_MODEL             required; MAI-Transcribe-2 | MAI-Transcribe-2.5
//	MAI_TRANSCRIBE_STYLE  optional; clean (default) | verbatim
//
// It fails closed: every problem is a domain.ErrInvalidInput so startup wiring
// reports it uniformly, and no field has a guessed fallback except the style.
func LoadConfig() (Config, error) {
	cfg := Config{
		Endpoint:        strings.TrimRight(strings.TrimSpace(os.Getenv("MAI_ENDPOINT")), "/"),
		APIKey:          strings.TrimSpace(os.Getenv("MAI_API_KEY")),
		Model:           strings.TrimSpace(os.Getenv("MAI_MODEL")),
		TranscribeStyle: strings.ToLower(strings.TrimSpace(os.Getenv("MAI_TRANSCRIBE_STYLE"))),
	}
	if cfg.TranscribeStyle == "" {
		cfg.TranscribeStyle = StyleClean
	}
	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// Validate checks every field. NewClient calls it too, so a hand-built Config
// cannot bypass the endpoint allowlist.
func (c Config) Validate() error {
	if err := validateEndpoint(c.Endpoint); err != nil {
		return err
	}
	if c.APIKey == "" {
		return fmt.Errorf("mai: MAI_API_KEY is required: %w", domain.ErrInvalidInput)
	}
	if c.Model != ModelMAI2 && c.Model != ModelMAI25 {
		return fmt.Errorf("mai: MAI_MODEL must be exactly %q or %q: %w",
			ModelMAI2, ModelMAI25, domain.ErrInvalidInput)
	}
	if c.TranscribeStyle != StyleClean && c.TranscribeStyle != StyleVerbatim {
		return fmt.Errorf("mai: MAI_TRANSCRIBE_STYLE must be %q or %q: %w",
			StyleClean, StyleVerbatim, domain.ErrInvalidInput)
	}
	return nil
}

// validateEndpoint accepts only a bare https origin on an Azure Speech host.
// The value is never echoed in errors, so a key pasted into the wrong variable
// cannot reach a log line.
func validateEndpoint(raw string) error {
	if raw == "" {
		return fmt.Errorf("mai: MAI_ENDPOINT is required: %w", domain.ErrInvalidInput)
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return fmt.Errorf("mai: MAI_ENDPOINT is not a valid URL: %w", domain.ErrInvalidInput)
	}
	if u.Scheme != "https" {
		return fmt.Errorf("mai: MAI_ENDPOINT must be https: %w", domain.ErrInvalidInput)
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return fmt.Errorf("mai: MAI_ENDPOINT must be a bare origin with no path, query or credentials: %w",
			domain.ErrInvalidInput)
	}
	if u.Port() != "" {
		return fmt.Errorf("mai: MAI_ENDPOINT must not carry a port: %w", domain.ErrInvalidInput)
	}
	host := strings.ToLower(u.Hostname())
	for _, suffix := range allowedHostSuffixes {
		// The label before the suffix must be non-empty: a bare suffix is
		// not a resource.
		if strings.HasSuffix(host, suffix) && len(host) > len(suffix) {
			return nil
		}
	}
	return fmt.Errorf("mai: MAI_ENDPOINT host is not an Azure Speech endpoint (*%s or *%s): %w",
		allowedHostSuffixes[0], allowedHostSuffixes[1], domain.ErrInvalidInput)
}
