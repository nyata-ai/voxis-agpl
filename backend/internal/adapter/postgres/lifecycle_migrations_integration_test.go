//go:build integration

package postgres

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
	"github.com/voxis/backend/internal/domain"
)

// migrationsThrough000005 is every edition up migration before 000006.
var migrationsThrough000005 = []string{
	"000001_initial.up.sql",
	"000002_purge_deleted_content.up.sql",
	"000003_add_mai_provider.up.sql",
	"000004_retire_ui_languages.up.sql",
	"000005_recording_chunks_purged_at.up.sql",
}

const segmentHasContent = `SELECT COUNT(*) FROM transcription_segments WHERE transcription_id = $1
 AND (content_encrypted IS NOT NULL OR content_nonce IS NOT NULL OR wrapped_dek IS NOT NULL OR wrapping_nonce IS NOT NULL)`

// A final-state session is a chunk-purge candidate until it is marked purged,
// and becomes one again only when something updates it after the purge.
func TestRecordingRepositoryChunkPurgeCandidates(t *testing.T) {
	ctx, pool := purgeTestDatabase(t, append(migrationsThrough000005, "000006_clear_segment_content_with_parent.up.sql")...)
	seedPurgeRows(t, ctx, pool)
	_, err := pool.Exec(ctx, `UPDATE recording_sessions SET status = $1 WHERE id = $2`, domain.RecordingStatusAbandoned, ptSession)
	require.NoError(t, err)
	repo := NewRecordingRepository(pool)

	listIDs := func() []string {
		t.Helper()
		got, listErr := repo.ListChunkPurgeCandidates(ctx, domain.RecordingStatusAbandoned, time.Now().Add(time.Hour), 100)
		require.NoError(t, listErr)
		ids := make([]string, 0, len(got))
		for i := range got {
			ids = append(ids, got[i].ID)
		}
		return ids
	}

	require.Equal(t, []string{ptSession}, listIDs(), "not purged yet")
	require.NoError(t, repo.MarkChunksPurged(ctx, ptSession))
	require.Empty(t, listIDs(), "purged and not updated since")

	_, err = pool.Exec(ctx, `UPDATE recording_sessions SET microphone_label = 'other' WHERE id = $1`, ptSession)
	require.NoError(t, err)
	require.Equal(t, []string{ptSession}, listIDs(), "updated after the purge")
}

// 000006 clears segment content already left behind by a failed parent.
func TestMigration000006ClearsLeftoverSegmentContent(t *testing.T) {
	ctx, pool := purgeTestDatabase(t, migrationsThrough000005...)
	seedPurgeRows(t, ctx, pool)
	_, err := pool.Exec(ctx, `UPDATE transcriptions SET status = 'failed' WHERE id = $1`, ptTrans)
	require.NoError(t, err)
	requireCount(t, ctx, pool, 1, segmentHasContent, ptTrans)

	applyMigrationFiles(t, ctx, pool, "000006_clear_segment_content_with_parent.up.sql")

	requireCount(t, ctx, pool, 0, segmentHasContent, ptTrans)
}

// After 000006, segment content never outlives a parent that fails or is
// deleted, and a late segment write for such a parent stores no content.
func TestSegmentContentClearedWithParent(t *testing.T) {
	for _, status := range []string{domain.TranscriptionStatusFailed, domain.TranscriptionStatusDeleted} {
		t.Run(status, func(t *testing.T) {
			ctx, pool := purgeTestDatabase(t, append(migrationsThrough000005, "000006_clear_segment_content_with_parent.up.sql")...)
			seedPurgeRows(t, ctx, pool)
			requireCount(t, ctx, pool, 1, segmentHasContent, ptTrans)

			_, err := pool.Exec(ctx, `UPDATE transcriptions SET status = $1 WHERE id = $2`, status, ptTrans)
			require.NoError(t, err)
			requireCount(t, ctx, pool, 0, segmentHasContent, ptTrans)

			writeLateSegmentContent(t, ctx, pool)
			requireCount(t, ctx, pool, 0, segmentHasContent, ptTrans)
			requireCount(t, ctx, pool, 1, `SELECT COUNT(*) FROM transcriptions WHERE id = $1 AND content_encrypted IS NOT NULL`, ptKeptTrans)
		})
	}
}

// writeLateSegmentContent writes content the way a late provider result
// would: as an update of the existing segment and as a new segment.
func writeLateSegmentContent(t *testing.T, ctx context.Context, pool *pgxpool.Pool) {
	t.Helper()
	_, err := pool.Exec(ctx, `UPDATE transcription_segments SET status = 'completed',
 content_encrypted = 'late', content_nonce = 'n', wrapped_dek = 'k', wrapping_nonce = 'w' WHERE id = $1`, ptSegment)
	require.NoError(t, err)
	_, err = pool.Exec(ctx, `INSERT INTO transcription_segments (transcription_id, segment_index, start_offset_sec, end_offset_sec,
 status, content_encrypted, content_nonce, wrapped_dek, wrapping_nonce) VALUES ($1, 1, 1, 2, 'completed', 'late', 'n', 'k', 'w')`, ptTrans)
	require.NoError(t, err)
}
