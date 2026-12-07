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

-- name: ListStaleSubmittedMAI :many
-- MAI rows stamped "submitted" whose transcribe job is long gone: the result
-- was in hand but never saved, and no retry finished it. MAI has no remote job
-- for a poller to fetch, so the stale-row sweeper fails these.
SELECT * FROM transcriptions
WHERE status = 'submitted'
  AND provider = 'mai'
  AND updated_at < @older_than
ORDER BY updated_at ASC
LIMIT 50;
