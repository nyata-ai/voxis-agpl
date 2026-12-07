-- Segment transcript content must not outlive its parent transcription.
--
-- Long media is transcribed in segments; each completed segment stores its
-- sealed transcript in transcription_segments until the parent is finalized.
-- When the parent instead fails or is (soft-)deleted, nothing cleared that
-- content, and a segment result arriving later was still stored.
--
-- The invariant is enforced here, where every code path goes through, rather
-- than in each failure/delete path:
--   1. When a transcription moves to 'failed' or 'deleted', clear the content
--      of all its segments.
--   2. A segment written while its parent is 'failed' or 'deleted' keeps its
--      status bookkeeping but never its content (late provider results, and
--      the race with step 1).

CREATE OR REPLACE FUNCTION clear_segment_content_on_parent_terminal()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE transcription_segments SET
        content_encrypted = NULL,
        content_nonce = NULL,
        wrapped_dek = NULL,
        wrapping_nonce = NULL
    WHERE transcription_id = NEW.id
      AND (content_encrypted IS NOT NULL OR content_nonce IS NOT NULL
           OR wrapped_dek IS NOT NULL OR wrapping_nonce IS NOT NULL);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transcriptions_clear_segment_content
    AFTER UPDATE OF status ON transcriptions
    FOR EACH ROW
    WHEN (NEW.status IN ('failed', 'deleted') AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION clear_segment_content_on_parent_terminal();

CREATE OR REPLACE FUNCTION drop_segment_content_for_terminal_parent()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM transcriptions t
        WHERE t.id = NEW.transcription_id AND t.status IN ('failed', 'deleted')
    ) THEN
        NEW.content_encrypted := NULL;
        NEW.content_nonce := NULL;
        NEW.wrapped_dek := NULL;
        NEW.wrapping_nonce := NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transcription_segments_drop_content_for_terminal_parent
    BEFORE INSERT OR UPDATE ON transcription_segments
    FOR EACH ROW EXECUTE FUNCTION drop_segment_content_for_terminal_parent();

-- One-off cleanup of content already left behind by failed or deleted parents.
UPDATE transcription_segments s SET
    content_encrypted = NULL,
    content_nonce = NULL,
    wrapped_dek = NULL,
    wrapping_nonce = NULL
FROM transcriptions t
WHERE t.id = s.transcription_id
  AND t.status IN ('failed', 'deleted')
  AND (s.content_encrypted IS NOT NULL OR s.content_nonce IS NOT NULL
       OR s.wrapped_dek IS NOT NULL OR s.wrapping_nonce IS NOT NULL);
