-- No-op: the up migration cannot be undone. It rewrote ui_language from es,
-- fr, ja, ko or ru to "en" without recording which row held which code. "en"
-- is valid before and after 000004, so leaving it in place is safe for an
-- older release.
SELECT 1;
