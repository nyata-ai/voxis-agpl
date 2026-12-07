DROP INDEX IF EXISTS idx_recording_sessions_status_updated_at;
ALTER TABLE recording_sessions DROP COLUMN IF EXISTS chunks_purged_at;
