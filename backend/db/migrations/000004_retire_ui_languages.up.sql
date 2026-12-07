-- es, fr, ja, ko and ru are no longer interface languages. Voxis ships en,
-- id, zh-CN and de only, and the server now rejects the other five on write.
-- Rows that already hold one are rewritten to "en".
--
-- "en" rather than removing the key: a stored ui_language means "the user
-- chose this", and these users did make a choice that opted them out of
-- browser detection. English is what the web app already shows them (it
-- treats an unshipped code as English), so no one's screen changes; this only
-- brings the stored value back inside the allowed list.
--
-- ->> on a value that is not an object yields NULL instead of raising, so a
-- hand-edited scalar or array row is skipped rather than aborting jsonb_set.
UPDATE users
SET preferences = jsonb_set(preferences, '{ui_language}', '"en"')
WHERE preferences ->> 'ui_language' IN ('es', 'fr', 'ja', 'ko', 'ru');
