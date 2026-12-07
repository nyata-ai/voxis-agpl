package service

import (
	"context"
	"errors"
	"testing"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// readGuardTransRepo serves one transcription by id.
type readGuardTransRepo struct {
	port.TranscriptionRepository
	trans *domain.Transcription
}

func (r *readGuardTransRepo) GetByID(_ context.Context, id string) (*domain.Transcription, error) {
	if r.trans == nil || r.trans.ID != id {
		return nil, domain.ErrNotFound
	}
	copied := *r.trans
	return &copied, nil
}

// The transcript of deleted media stays unreadable even when the
// transcription row itself missed the delete cascade (a transcription created
// while its media was being deleted).
func TestTranscriptionReadsRefuseDeletedMedia(t *testing.T) {
	trans := &domain.Transcription{
		ID: "trans-1", OrganizationID: "org-1", MediaID: "media-1",
		Status: domain.TranscriptionStatusPending,
	}
	media := &domain.Media{ID: "media-1", OrganizationID: "org-1", Status: domain.MediaStatusDeleted}
	svc := NewTranscriptionService(&readGuardTransRepo{trans: trans},
		&purgeMediaRepo{media: map[string]*domain.Media{"media-1": media}}, nil, nil, nil)

	got, err := svc.GetByID(context.Background(), "org-1", "trans-1")
	if got != nil || !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("GetByID() = %v, %v; want nil, ErrNotFound", got, err)
	}
	if err := svc.ProbeAccess(context.Background(), "org-1", "trans-1"); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("ProbeAccess() error = %v, want ErrNotFound", err)
	}

	media.Status = domain.MediaStatusReady
	if _, err := svc.GetByID(context.Background(), "org-1", "trans-1"); err != nil {
		t.Fatalf("GetByID() on live media error = %v", err)
	}
	if err := svc.ProbeAccess(context.Background(), "org-1", "trans-1"); err != nil {
		t.Fatalf("ProbeAccess() on live media error = %v", err)
	}
}
