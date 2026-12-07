package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"

	"github.com/voxis/backend/internal/adapter/mai"
	"github.com/voxis/backend/internal/adapter/speechmatics"
	"github.com/voxis/backend/internal/config"
	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
	"github.com/voxis/backend/internal/worker"
)

// Transcription provider wiring. Voxis submits new work to one provider,
// chosen by TRANSCRIPTION_PROVIDER: Speechmatics by default, or MAI-Transcribe
// as an opt-in. The Speechmatics client is also built whenever it is
// configured under MAI, so jobs submitted before a switch still finish and
// are deleted at Speechmatics.

// providerAuthChecker is the startup-probe surface of both adapters, kept as
// a local interface so the probe is unit-testable.
type providerAuthChecker interface {
	CheckAuth(context.Context) error
}

// speechmaticsRequested reports whether the Speechmatics client should be
// built: a cloud deployment has an API key, and an on-premises container
// deployment (SPEECHMATICS_MODE=container) has none.
func speechmaticsRequested(apiKey, mode string) bool {
	if strings.TrimSpace(apiKey) != "" {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(mode), speechmatics.ModeContainer)
}

// newSpeechmaticsProviderIfConfigured builds the Speechmatics client when
// speechmaticsRequested says so and returns nils otherwise.
func newSpeechmaticsProviderIfConfigured(logger *slog.Logger) (port.TranscriptionProvider, providerAuthChecker, error) {
	if !speechmaticsRequested(os.Getenv("SPEECHMATICS_API_KEY"), os.Getenv("SPEECHMATICS_MODE")) {
		return nil, nil, nil
	}
	smConfig, err := speechmatics.LoadConfig()
	if err != nil {
		return nil, nil, fmt.Errorf("load Speechmatics configuration: %w", err)
	}
	client, err := speechmatics.NewClient(smConfig, speechmatics.WithLogger(logger))
	if err != nil {
		return nil, nil, fmt.Errorf("create Speechmatics client: %w", err)
	}
	logger.Info("Speechmatics client initialized", "mode", smConfig.Mode)
	return client, client, nil
}

// maiTranscoder is what the MAI adapter needs from the ffmpeg stitcher: the
// 16 kHz mono WAV split, plus a readiness check (sandbox included) so a
// missing binary fails startup rather than every job.
type maiTranscoder interface {
	mai.WAVSplitter
	Available() bool
}

// newMAIProviderIfRequested builds the MAI client when the provider is "mai"
// and returns nils otherwise. Configuration is read from the environment only
// (MAI_ENDPOINT, MAI_API_KEY, MAI_MODEL, MAI_TRANSCRIBE_STYLE); anything
// missing or malformed fails startup.
func newMAIProviderIfRequested(
	provider string, transcoder maiTranscoder, logger *slog.Logger,
) (port.TranscriptionProvider, providerAuthChecker, error) {
	if provider != config.TranscriptionProviderMAI {
		return nil, nil, nil
	}
	cfg, err := mai.LoadConfig()
	if err != nil {
		return nil, nil, fmt.Errorf("TRANSCRIPTION_PROVIDER=mai: %w", err)
	}
	if transcoder == nil || !transcoder.Available() {
		return nil, nil, errors.New("TRANSCRIPTION_PROVIDER=mai requires ffmpeg " +
			"(and its bubblewrap sandbox when MEDIA_SANDBOX is required) to transcode audio to 16 kHz WAV")
	}
	client, err := mai.NewClient(cfg, transcoder, mai.WithLogger(logger))
	if err != nil {
		return nil, nil, fmt.Errorf("create MAI client: %w", err)
	}
	logger.Info("MAI-Transcribe client initialized",
		"model", cfg.Model, "transcribe_style", cfg.TranscribeStyle)
	return client, client, nil
}

// activeTranscriptionProvider returns the persisted provider name and client
// that new transcriptions go to. A provider that is selected but was not
// built is a startup error, never a silent fallback.
func activeTranscriptionProvider(
	provider string, speechmaticsProvider, maiProvider port.TranscriptionProvider,
) (string, port.TranscriptionProvider, error) {
	switch provider {
	case config.TranscriptionProviderMAI:
		if maiProvider == nil {
			return "", nil, errors.New("TRANSCRIPTION_PROVIDER=mai requires MAI_ENDPOINT, MAI_API_KEY and MAI_MODEL")
		}
		return domain.TranscriptionProviderMAI, maiProvider, nil
	case config.TranscriptionProviderSpeechmatics:
		if speechmaticsProvider == nil {
			return "", nil, errors.New("TRANSCRIPTION_PROVIDER=speechmatics requires SPEECHMATICS_API_KEY, " +
				"or SPEECHMATICS_MODE=container with SPEECHMATICS_API_URL")
		}
		return domain.TranscriptionProviderSpeechmatics, speechmaticsProvider, nil
	default:
		return "", nil, fmt.Errorf("unsupported TRANSCRIPTION_PROVIDER %q (use speechmatics or mai)", provider)
	}
}

// validateMAIWiring fails startup when MAI is the active provider but the
// transcribe worker could not run an MAI job: the client must transcribe
// synchronously, and the worker needs the MAI repository to stamp the row and
// a result processor to complete it. Any other provider needs nothing.
func validateMAIWiring(
	providerName string,
	provider port.TranscriptionProvider,
	maiRepo port.MAITranscriptionRepository,
	resultProcessor worker.TranscriptionResultProcessor,
) error {
	if providerName != domain.TranscriptionProviderMAI {
		return nil
	}
	if _, ok := provider.(port.SyncTranscriptionProvider); !ok {
		return errors.New("TRANSCRIPTION_PROVIDER=mai: the MAI client does not transcribe synchronously")
	}
	if maiRepo == nil || resultProcessor == nil {
		return errors.New("TRANSCRIPTION_PROVIDER=mai requires the transcription repository and service")
	}
	return nil
}

// probeProviderCredentials fails startup on a definitively rejected
// credential of the active provider, and only then. A 401/403 is a verdict
// (a bad key, or a key for another region or resource) and every
// transcription would fail, so startup stops. Anything else (DNS, timeout,
// 5xx) is inconclusive: warn and continue rather than let a transient network
// fault block a restart. In Speechmatics container mode the probe asks the
// container's GET /live instead, so an unreachable container is a warning.
func probeProviderCredentials(
	ctx context.Context, providerName string, probe providerAuthChecker, logger *slog.Logger,
) error {
	if probe == nil {
		return nil
	}
	err := probe.CheckAuth(ctx)
	switch {
	case err == nil:
		logger.Info("transcription provider reachable at startup", "provider", providerName)
		return nil
	case errors.Is(err, domain.ErrUnauthorized):
		return fmt.Errorf("%s credentials rejected; check the API key and endpoint: %w", providerName, err)
	default:
		logger.Warn("transcription provider startup probe was inconclusive; continuing",
			"provider", providerName, "error", err)
		return nil
	}
}
