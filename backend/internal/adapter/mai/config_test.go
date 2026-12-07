package mai

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
)

func setMAIEnv(t *testing.T, endpoint, key, model, style string) {
	t.Helper()
	t.Setenv("MAI_ENDPOINT", endpoint)
	t.Setenv("MAI_API_KEY", key)
	t.Setenv("MAI_MODEL", model)
	t.Setenv("MAI_TRANSCRIBE_STYLE", style)
}

func TestLoadConfig_Valid(t *testing.T) {
	tests := []struct {
		name, endpoint, model, style string
		wantEndpoint, wantStyle      string
	}{
		{"resource host, default style", "https://voxis-speech.cognitiveservices.azure.com/", ModelMAI25, "",
			"https://voxis-speech.cognitiveservices.azure.com", StyleClean},
		{"regional host, verbatim", "https://westeurope.api.cognitive.microsoft.com", ModelMAI2, "Verbatim",
			"https://westeurope.api.cognitive.microsoft.com", StyleVerbatim},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			setMAIEnv(t, tt.endpoint, " k ", tt.model, tt.style)
			cfg, err := LoadConfig()
			require.NoError(t, err)
			assert.Equal(t, tt.wantEndpoint, cfg.Endpoint)
			assert.Equal(t, "k", cfg.APIKey)
			assert.Equal(t, tt.model, cfg.Model)
			assert.Equal(t, tt.wantStyle, cfg.TranscribeStyle)
		})
	}
}

func TestLoadConfig_FailsClosed(t *testing.T) {
	const good = "https://voxis.cognitiveservices.azure.com"
	tests := []struct {
		name, endpoint, key, model, style string
	}{
		{"missing endpoint", "", "k", ModelMAI25, ""},
		{"plain http", "http://voxis.cognitiveservices.azure.com", "k", ModelMAI25, ""},
		{"foreign host", "https://example.com", "k", ModelMAI25, ""},
		{"suffix lookalike", "https://cognitiveservices.azure.com.evil.test", "k", ModelMAI25, ""},
		{"bare suffix", "https://.cognitiveservices.azure.com", "k", ModelMAI25, ""},
		{"path", good + "/speechtotext", "k", ModelMAI25, ""},
		{"query", good + "?x=1", "k", ModelMAI25, ""},
		{"credentials", "https://user:pw@voxis.cognitiveservices.azure.com", "k", ModelMAI25, ""},
		{"port", "https://voxis.cognitiveservices.azure.com:8443", "k", ModelMAI25, ""},
		{"missing key", good, "", ModelMAI25, ""},
		{"missing model (no default)", good, "k", "", ""},
		{"wrong model case", good, "k", "mai-transcribe-2", ""},
		{"unknown model", good, "k", "MAI-Transcribe-3", ""},
		{"unknown style", good, "k", ModelMAI2, "lyrical"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			setMAIEnv(t, tt.endpoint, tt.key, tt.model, tt.style)
			_, err := LoadConfig()
			require.Error(t, err)
			require.ErrorIs(t, err, domain.ErrInvalidInput)
		})
	}
}

// A key must never appear in a config error, even when it was pasted into the
// endpoint variable by mistake.
func TestLoadConfig_ErrorDoesNotEchoKey(t *testing.T) {
	setMAIEnv(t, "https://voxis.cognitiveservices.azure.com", "", ModelMAI25, "")
	_, err := LoadConfig()
	require.Error(t, err)

	setMAIEnv(t, "not a url sk-secret-value", "sk-secret-value", ModelMAI25, "")
	_, err = LoadConfig()
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "sk-secret-value")
}

func TestNewClient_RejectsInvalidConfigAndMissingSplitter(t *testing.T) {
	_, err := NewClient(Config{}, &fakeSplitter{})
	require.ErrorIs(t, err, domain.ErrInvalidInput)

	_, err = NewClient(testConfig(), nil)
	require.ErrorIs(t, err, domain.ErrInvalidInput)
}
