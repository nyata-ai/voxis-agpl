package port

import (
	"context"
	"time"

	"github.com/voxis/backend/internal/domain"
)

// MAITranscriptionRepository is the parent-row persistence the synchronous
// MAI-Transcribe path needs. Deliberately narrow and separate from
// TranscriptionRepository, like SpeechmaticsTranscriptionRepository, so no
// existing mock or fake has to grow a method it will never use.
type MAITranscriptionRepository interface {
	// MarkSubmittedToMAI stamps provider='mai' and moves the row to
	// "submitted". MAI answers synchronously, so the caller already holds the
	// transcript when it calls this and there is no provider job id to record.
	//
	// preprocessorUsed carries the audio-preprocessing pipeline that produced
	// the submitted audio; empty leaves the stored value untouched.
	//
	// Returns domain.ErrNotFound if the transcription does not exist, or is
	// neither pending nor already a submitted MAI row (a row another provider
	// owns is never re-stamped).
	MarkSubmittedToMAI(ctx context.Context, transcriptionID, preprocessorUsed string) error

	// ListStaleSubmittedMAI returns MAI-owned transcriptions still "submitted"
	// whose last update is older than the cutoff, oldest first. Bounded to 50
	// rows. A row whose transcribe job is still live in the job queue (queued,
	// snoozed, running or waiting to retry) is left out: that job can still
	// finish it.
	ListStaleSubmittedMAI(ctx context.Context, olderThan time.Time) ([]*domain.Transcription, error)
}
