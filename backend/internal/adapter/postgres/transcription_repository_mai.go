package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/voxis/backend/internal/adapter/postgres/sqlcdb"
	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

// Additive MAI-Transcribe persistence for the existing TranscriptionRepository,
// in its own file like the Speechmatics twin so the other providers' paths stay
// untouched.

var _ port.MAITranscriptionRepository = (*TranscriptionRepository)(nil)

// MarkSubmittedToMAI stamps provider='mai' and status "submitted" in one write.
func (r *TranscriptionRepository) MarkSubmittedToMAI(ctx context.Context, transcriptionID, preprocessorUsed string) error {
	uuid, err := parseUUID(transcriptionID)
	if err != nil {
		return domain.ErrNotFound
	}

	_, err = r.queries.MarkTranscriptionSubmittedToMAI(ctx, sqlcdb.MarkTranscriptionSubmittedToMAIParams{
		ID:               uuid,
		PreprocessorUsed: pgtype.Text{String: preprocessorUsed, Valid: preprocessorUsed != ""},
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotFound
		}
		return err
	}
	return nil
}

// ListStaleSubmittedMAI returns MAI rows stuck in "submitted" past the cutoff.
func (r *TranscriptionRepository) ListStaleSubmittedMAI(ctx context.Context, olderThan time.Time) ([]*domain.Transcription, error) {
	rows, err := r.queries.ListStaleSubmittedMAI(ctx, olderThan)
	if err != nil {
		return nil, err
	}

	result := make([]*domain.Transcription, len(rows))
	for i, row := range rows {
		result[i] = transcriptionRowToDomain(row)
	}
	return result, nil
}
