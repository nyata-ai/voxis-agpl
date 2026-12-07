-- The one-off content cleanup in the up migration cannot be undone.
DROP TRIGGER IF EXISTS transcription_segments_drop_content_for_terminal_parent ON transcription_segments;
DROP FUNCTION IF EXISTS drop_segment_content_for_terminal_parent();
DROP TRIGGER IF EXISTS transcriptions_clear_segment_content ON transcriptions;
DROP FUNCTION IF EXISTS clear_segment_content_on_parent_terminal();
