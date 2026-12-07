# Roadmap

This page describes the self-hosted edition and its known limits.

## What this edition contains

Voxis runs on a Linux host with Docker Compose. The installation includes:

- the web app and API;
- PostgreSQL, a local Keycloak for sign-in, and OpenBao for encryption keys;
- ClamAV malware scanning and a media-parsing sandbox;
- encrypted local storage for audio, transcripts, and summaries;
- a local Gemma 4 12B model for summaries; and
- transcription through the operator's own Speechmatics cloud account by default, Speechmatics' batch container on the operator's own hardware, or, as an opt-in, Microsoft MAI-Transcribe.

It supports uploads, browser recording with recovery, the library and reader, editing, search, summaries, exports, activity tracking, API keys, MCP, settings, and administration.

It leaves out URL transcription, privileged recording, billing, payments, credit purchases, self-service sign-up, social login, Turnstile, and contact-email workflows. These are not planned for this edition.

Gemini 4 Live is planned as an additional transcription engine. It has no date yet.

## Known gaps

These are areas where the software is limited today. We may address some of them; none has a date.

- **Release images.** Operators build the images locally from the published source and pinned inputs.
- **Record binding for encrypted fields.** Encrypted values are not yet bound to the ID of the record they belong to.
- **Signed backups.** Backups are encrypted but not signed.
- **Storage quotas.** Not enforced in this edition.
- **On-premises transcription.** Voxis can connect to Speechmatics' batch container on the operator's own hardware. It has been tested only against a simulated container, not a real one.
- **Speaker labels with MAI-Transcribe.** MAI numbers speakers afresh in every 30-minute piece and ignores a declared speaker count, so long recordings can show more speakers than took part until they are renamed.
- **Larger summary context on CPU.** The bundled CPU setup uses a 16K context. A 32K context has been tested only on a GPU.
- **Summary evidence.** Timestamp and speaker grounding, anchored summaries across several chunks, and speed on typical hardware have not been measured. See [model validation](model-validation.md).

For current limits, see [capability limits](capability-limits.md) and [data handling](data-handling.md). For what has been tested, see [acceptance evidence](acceptance-evidence.md).
