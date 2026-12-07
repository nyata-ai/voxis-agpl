package port

import (
	"context"
	"io"
)

// TranscriptionRequest is the bounded Speechmatics batch-job request.
type TranscriptionRequest struct {
	AudioURL         string
	Diarization      bool
	ExpectedSpeakers int
	Languages        []string
	Reference        string
	CallbackEnabled  bool
	CallbackURL      string
	Vocabulary       []VocabTerm
}

// VocabTerm describes a custom vocabulary term when a provider supports it.
type VocabTerm struct {
	Value          string
	Pronunciations []string
	Intensity      float64
	Language       string
}

// TranscriptionResult is the sanitized provider result returned to workers.
type TranscriptionResult struct {
	Status         string
	FullTranscript string
	Utterances     []byte
	Languages      []string
	SpeakerCount   int
	WordCount      int
	AudioDuration  float64
	ErrorCode      int
	ErrorMessage   string
}

// TranscriptionProvider owns the complete upload, submit, poll, and deletion lifecycle.
type TranscriptionProvider interface {
	Upload(ctx context.Context, src io.Reader, filename, contentType string) (string, error)
	Submit(ctx context.Context, req TranscriptionRequest) (string, error)
	GetStatus(ctx context.Context, jobID string) (*TranscriptionResult, error)
	Delete(ctx context.Context, jobID string) error
	ConfirmDeleted(ctx context.Context, jobID string) error
}

// SyncTranscriptionProvider is the synchronous entry point of MAI-Transcribe:
// Transcribe answers with the final result, and req.AudioURL is the token
// Upload returned. It is not a generic capability — the transcribe worker's
// synchronous path is keyed on the provider being bound under the "mai" name
// and writes MAI-specific state (the provider='mai' stamp), so a new
// synchronous provider needs its own worker path, not just this method.
//
// The MAI client still implements TranscriptionProvider so the selector can
// bind it; its Submit and GetStatus are never called.
type SyncTranscriptionProvider interface {
	Transcribe(ctx context.Context, req TranscriptionRequest) (*TranscriptionResult, error)
}
