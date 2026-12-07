-- Microsoft MAI-Transcribe as an opt-in transcription provider
-- (TRANSCRIPTION_PROVIDER=mai). Only the provider CHECK changes.
--
-- MAI is synchronous: the worker holds the finished transcript before it
-- stamps the row, so there is no provider job id to track and no
-- provider-side deletion to schedule. That is why there is no MAI twin of the
-- Speechmatics job id and deletion columns.
--
-- 000001 declares the CHECK inline without a name, so PostgreSQL named it
-- transcriptions_provider_check. The replacement keeps that name.

ALTER TABLE transcriptions
    DROP CONSTRAINT IF EXISTS transcriptions_provider_check;

ALTER TABLE transcriptions
    ADD CONSTRAINT transcriptions_provider_check
    CHECK (provider IN ('speechmatics', 'mai'));
