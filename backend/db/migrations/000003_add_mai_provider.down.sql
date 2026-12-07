-- Reverses 000003 by restoring the Speechmatics-only CHECK from 000001.
--
-- This FAILS while any transcription row still has provider = 'mai':
-- PostgreSQL validates existing rows when the constraint is added again. That
-- is deliberate. Relabelling MAI rows as Speechmatics would misstate which
-- service processed the audio. Decide what those rows should say, or delete
-- them, before rolling back. To stop using MAI, change TRANSCRIPTION_PROVIDER
-- instead; the schema can stay as it is.

ALTER TABLE transcriptions
    DROP CONSTRAINT IF EXISTS transcriptions_provider_check;

ALTER TABLE transcriptions
    ADD CONSTRAINT transcriptions_provider_check
    CHECK (provider = 'speechmatics');
