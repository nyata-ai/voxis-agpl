-- Record when a failed/interrupted/abandoned recording session's chunk
-- artifacts were purged, so the periodic cleanup_recording sweep handles each
-- session once instead of re-listing storage for every such session on every
-- 5-minute run. Without it the sweep grew with every session ever abandoned
-- (any user can create them) until it ran past its deadline.
--
-- A session is eligible again if anything updates it after the purge
-- (updated_at > chunks_purged_at). The updated_at trigger and the purge write
-- share the statement's NOW(), so the purge itself leaves them equal.
ALTER TABLE recording_sessions ADD COLUMN chunks_purged_at TIMESTAMPTZ;

-- Serves the sweep's status + updated_at range scan.
CREATE INDEX idx_recording_sessions_status_updated_at
    ON recording_sessions (status, updated_at);
