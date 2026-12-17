# Voxis

Voxis turns audio into searchable transcripts and summaries. You can upload a file or record in your browser. You run the app on your own Linux server. By default Speechmatics transcribes the audio using your account. You can instead run Speechmatics on your own hardware or, if you prefer Microsoft services, use MAI-Transcribe. A local Gemma model writes the summaries.

PT Karya Nyata Teknologi, Indonesia publishes this self-hosted edition under the **GNU Affero General Public License, version 3 only (AGPL-3.0-only)**. Anyone can use it commercially, host it for clients, or change and redistribute it under the licence. [Licence](LICENSE)

![The Voxis reader with an audio player, export options, and speaker-labelled text](docs/images/reader.jpg)

## What you can do

- Upload audio or record in the browser. In Chrome or Edge on a computer you can also record a meeting playing in another tab or window; no bot joins the call. The recorder keeps unsent audio chunks in the browser so an interrupted recording can recover.
- Search the library for file details or transcript text. In the reader, follow the conversation with speaker labels and change the speaker names.
- Generate summaries on your server: Summary, Key points, To-dos and Q&A.
- Download audio and export transcripts and summaries as PDF, DOCX, or JSON. Use DOCX or JSON for Chinese, Japanese, and Korean text because the PDF exporter has limited font support.
- Connect another application through the REST API or the Model Context Protocol (MCP) server.
- Use the app in English, Indonesian, Spanish, German or Simplified Chinese.

![Summaries in Voxis: Summary, Key points, To-dos and Q&A](docs/images/briefing.jpg)

## What's new in 1.3.0

- **Spanish is back.** The interface and the in-app guide are available in Spanish, as a fifth language. A Spanish setting saved before 1.2.0 was moved to English then, so pick Spanish again under Settings if you want it.
- **Search finds words in transcripts.** Ctrl/Cmd+K search lists matches inside transcript text after title and file matches. When nothing matches, it offers "Search in Library instead", which looks through older transcripts too.
- **ClamAV recovers by itself.** clamd now runs as the main process of the `clamav` container, so a crash restarts the container instead of leaving uploads failing their malware scan.
- **First sign-in creates one organisation.** A new account's first page load sends several requests at once. Each one used to create its own organisation and key before one won, leaving the others empty. First-time setup for an account now runs one request at a time.
- **API keys need `summary:read` for summaries.** A transcript export made with a key that lacks `summary:read` now contains the transcript only, and the BAP export, which is built from the Q&A summary, answers 403.
- **Smaller fixes.** A transcription whose MAI-Transcribe job is still queued or retrying is no longer failed by the stale-row sweep. MAI-Transcribe stops growing a merged speaker turn once it reaches about 2,000 characters, so scripts without word spacing cannot grow without limit. Ctrl/Cmd+K no longer opens search over a confirmation dialog.
- **Updated dependencies and images,** including Go 1.26.12 and newer `golang.org/x` modules, a re-locked Temurin image with the glibc fix, and a Caddy build with `klauspost/compress` 1.20.2.

**Upgrading.** No database migrations. One setting changes: in your `.env`, set `TEMURIN_IMAGE` to the new value from `infra/oss/.env.example` (`eclipse-temurin@sha256:c862c5db428391582017756c09c9940070d33932830a4f6cc37ac2785077b52e`) and leave your other settings as they are. Compose passes your value to the Keycloak build, so without this step the rebuild keeps the old image. Then, in `infra/oss`, run `bash scripts/prepare-source.sh` so the build picks up the new source, rebuild the images, and restart with `docker compose ... up -d`, which also recreates the `clamav` service with its new command.

## What's new in 1.2.0

- **A new interface.** A calmer layout with one way in, "New transcript". Home and Library are rebuilt, and the Library adds sorting, selection and bulk delete. The reader has a docked player, keyboard navigation through the transcript and a list of shortcuts.
- **Meeting recording that holds up.** Record a meeting in Chrome or Edge on a computer for one to three hours. A network drop or a laptop waking from sleep no longer signs you out mid-recording, and an offline stretch keeps recording until browser storage runs low. A microphone that drops out is reopened, a minute of meeting silence raises a warning, and the remote side is no longer recorded twice when you use speakers. Firefox, Safari and phones record the microphone only.
- **Four interface languages.** English, Indonesian, German and Simplified Chinese, with a full review of the wording. A saved choice of Spanish, French, Japanese, Korean or Russian switches to English. Transcripts can still be in any language the transcription service supports.
- **More transcription choices.** Speechmatics stays the default. Voxis can now use Speechmatics' batch container on your own GPU server, with no API key; this has been tested only against a simulated container. For those who prefer Microsoft services, MAI-Transcribe is available as an opt-in. See the [installation guide](infra/oss/README.md#transcription-providers) for both, and for MAI's limits on speaker labels.
- **Stricter malware scanning.** A file too large for ClamAV to scan completely is no longer treated as clean. Scans that fail for a passing reason are retried before the file is marked as failed, and an upload stuck waiting for a scan for a day is marked as failed. The administration page reports malware signatures more than 72 hours old.
- **Reliability and data fixes.**
  - A job that Speechmatics has deleted or expired now fails its transcription instead of being checked forever.
  - A summary whose last attempt times out is marked as failed instead of staying pending.
  - Recording pieces left after a recording finishes are purged once per session.
  - Transcript text is cleared from the database when its transcription fails or is deleted.
  - A transcript whose audio was deleted can no longer be read.
  - Administration requests have a 1 MiB size limit.
  - Background jobs get a short grace period at shutdown, so an interrupted job is retried promptly.
  - Privileged recording, which this edition never offered, is refused by the API as well.
- **Updated dependencies,** including Go 1.26 and React Router 7.

**Upgrading.** Four database migrations (000003 to 000006) run when the new version starts. Migration 000006 permanently clears leftover transcript text of failed or deleted transcriptions; it cannot be undone. Take a backup first. Rebuild the images after you update the source, because the ClamAV image now carries the new scan limits.

## Install Voxis

Start with a Linux x86_64 host, Docker Engine with the Compose plugin, a domain name for HTTPS, and a Speechmatics API key (or one of the other transcription set-ups in the installation guide). The supported media sandbox uses AppArmor. The bundled model runs on CPU. The tested host had eight CPU threads and about 32 GiB of RAM. The model used 6.50 GiB of storage. Allow additional space for Docker images, recordings, temporary files, and backups. [Installation guide](infra/oss/README.md) and [Test results](docs/acceptance-evidence.md)

```sh
git clone https://github.com/nyata-ai/voxis-agpl.git
cd voxis-agpl/infra/oss
```

Follow the [installation guide](infra/oss/README.md) to configure the hostname and credentials, build the images, and initialize the key store. The guide also covers backups, restores, and account setup. Administrators create accounts in the bundled Keycloak service. Users need the `voxis-user` role. Administrators need `voxis-admin` as well.

## Where your data goes

Voxis stores recordings, transcripts, and summaries on your server, encrypted with per-organisation keys managed by OpenBao. File names, titles, account details, and job records are ordinary database data. A host administrator with access to the running application and its keys can read the content.

When you request transcription, Voxis sends audio to Speechmatics using a generic filename. The default endpoint is in the EU. After transcription Voxis asks Speechmatics to delete the job and retries if deletion fails. You manage the Speechmatics account, region, and charges. If you run Speechmatics' container on your own hardware instead, the audio stays on your network; Voxis has so far been tested only against a simulated container. If you choose MAI-Transcribe, Voxis sends the audio to your own Azure endpoint instead, and Microsoft receives it. For summaries, Voxis sends transcript text to your configured Gemma endpoint.

Deleting a recording removes its audio, transcripts, summaries, and file details from the live installation. Earlier backups retain their copies until they expire or you delete them. For encryption limits, temporary plaintext files, and backup handling, see [Data handling](docs/data-handling.md).

## Licence and source

Copyright © 2026 PT Karya Nyata Teknologi, Indonesia. Contributors retain copyright in their contributions.

Voxis is free software. You can run, modify, host, and redistribute it under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). Voxis comes without warranty to the extent permitted by law. If you distribute copies, preserve the required notices and provide the licence. Mark and date your changes when you distribute a modified version. If you distribute binaries, including the compiled web app, provide the corresponding source as required by section 6. If you modify Voxis and let people use that version over a network, section 13 requires you to offer those users its corresponding source at no charge.

The self-hosted app links to its source at `/source.tar.gz` and the full licence at `/COPYING`. If you run a modified build, include your changes and the scripts needed to build and install that version. Your recordings, transcripts, credentials, and private configuration belong outside the source archive.

Third-party components retain their own licences. Speechmatics and Microsoft access and charges are separate. The software licence grants no trademark rights in the Voxis or Nyata names or logos. The historical [v1.0.0 release](https://github.com/nyata-ai/voxis-agpl/blob/v1.0.0/LICENSE) shipped under the Voxis Source-Available License 1.0. [Third-party notices](THIRD_PARTY_NOTICES.md)

## Contribute or get in touch

Read the [contribution guide](CONTRIBUTING.md) before sending a change. Report suspected vulnerabilities privately using the [security policy](SECURITY.md). For licensing questions, contact [pranata@nyata.ai](mailto:pranata@nyata.ai).

For more detail, see the [capability limits](docs/capability-limits.md), [model validation](docs/model-validation.md), and [roadmap](docs/roadmap.md).
