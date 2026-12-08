package postgres

import (
	"context"
	"errors"
	"fmt"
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

// ListStaleSubmittedMAI returns MAI rows stuck in "submitted" past the cutoff
// whose transcribe job is gone. A row whose job is still queued, snoozed,
// running or waiting to retry (say, after a long outage) is left to that job:
// the retry resumes a submitted MAI row and would finish it. 'transcribe' must
// match worker.TranscribeJobArgs.Kind(). The query lives here rather than in
// sqlc because river_job is not in the migrations sqlc reads. The column list
// is this edition's transcriptions table, in table order.
func (r *TranscriptionRepository) ListStaleSubmittedMAI(ctx context.Context, olderThan time.Time) ([]*domain.Transcription, error) {
	const q = `
SELECT t.id, t.organization_id, t.media_id, t.provider, t.speechmatics_job_id,
       t.speechmatics_deleted_at, t.status, t.languages, t.diarization,
       t.expected_speakers, t.vocabulary_packs, t.enhance_audio, t.preprocessor_used,
       t.content_encrypted, t.content_nonce, t.wrapped_dek, t.wrapping_nonce,
       t.speaker_count, t.word_count, t.duration_seconds, t.error_message,
       t.created_at, t.updated_at, t.completed_at
FROM transcriptions t
WHERE t.status = 'submitted'
  AND t.provider = 'mai'
  AND t.updated_at < $1
  AND NOT EXISTS (
    SELECT 1 FROM river_job j
    WHERE j.kind = 'transcribe'
      AND j.args->>'transcription_id' = t.id::text
      AND j.state IN ('available', 'pending', 'retryable', 'running', 'scheduled')
  )
ORDER BY t.updated_at ASC
LIMIT 50`
	rows, err := r.pool.Query(ctx, q, olderThan)
	if err != nil {
		return nil, fmt.Errorf("list stale MAI transcriptions: %w", err)
	}
	defer rows.Close()

	result := make([]*domain.Transcription, 0, 50)
	for rows.Next() {
		row, scanErr := scanTranscriptionRow(rows)
		if scanErr != nil {
			return nil, fmt.Errorf("scan stale MAI transcription: %w", scanErr)
		}
		result = append(result, transcriptionRowToDomain(row))
	}
	if rows.Err() != nil {
		return nil, rows.Err()
	}
	return result, nil
}

// scanTranscriptionRow scans the full transcriptions column list, in table
// order, into the sqlc row type, so hand-written queries share
// transcriptionRowToDomain with the generated ones.
func scanTranscriptionRow(rows pgx.Rows) (sqlcdb.Transcription, error) {
	var row sqlcdb.Transcription
	err := rows.Scan(
		&row.ID, &row.OrganizationID, &row.MediaID, &row.Provider, &row.SpeechmaticsJobID,
		&row.SpeechmaticsDeletedAt, &row.Status, &row.Languages, &row.Diarization,
		&row.ExpectedSpeakers, &row.VocabularyPacks, &row.EnhanceAudio, &row.PreprocessorUsed,
		&row.ContentEncrypted, &row.ContentNonce, &row.WrappedDek, &row.WrappingNonce,
		&row.SpeakerCount, &row.WordCount, &row.DurationSeconds, &row.ErrorMessage,
		&row.CreatedAt, &row.UpdatedAt, &row.CompletedAt,
	)
	return row, err
}
