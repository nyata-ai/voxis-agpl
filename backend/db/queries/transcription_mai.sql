-- name: MarkTranscriptionSubmittedToMAI :one
-- Stamps provider = 'mai' and moves the row to "submitted". MAI is
-- synchronous, so the worker calls this only once it already holds the
-- transcript; there is no provider job id to record. Only a pending row, or
-- one MAI already owns (a retry re-stamping its own row), may move: a row
-- submitted to Speechmatics is never re-stamped as MAI's. A NULL
-- preprocessor_used leaves the stored value untouched.
UPDATE transcriptions SET
    status = 'submitted',
    provider = 'mai',
    preprocessor_used = COALESCE(sqlc.narg('preprocessor_used'), preprocessor_used)
WHERE id = @id
  AND (status = 'pending' OR (status = 'submitted' AND provider = 'mai'))
RETURNING *;
