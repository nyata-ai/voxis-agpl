# Voxis

Voxis turns audio into searchable transcripts and summaries. You can upload a file or record in your browser. You run the app on your own Linux server. Speechmatics transcribes the audio using your account, and a local Gemma model writes the summaries.

PT Karya Nyata Teknologi, Indonesia publishes this self-hosted edition under the **GNU Affero General Public License, version 3 only (AGPL-3.0-only)**. Anyone can use it commercially, host it for clients, or change and redistribute it under the license. [License](LICENSE)

![The Voxis reader with an audio player, export options, and speaker-labelled text](docs/images/reader.jpg)

## What you can do

- Upload audio or record in the browser. The recorder keeps unsent audio chunks in the browser so an interrupted recording can recover.
- Search the library for file details or transcript text. In the reader, follow the conversation with speaker labels and change the speaker names.
- Generate a summary, key points, action items, or a question-and-answer list on your server.
- Download audio and export transcripts and summaries as PDF, DOCX, or JSON. Use DOCX or JSON for Chinese, Japanese, and Korean text because the PDF exporter has limited font support.
- Connect another application through the REST API or the Model Context Protocol (MCP) server.

![A Voxis briefing with a summary, key points, action items, and questions and answers](docs/images/briefing.jpg)

## Install Voxis

Start with a Linux x86_64 host, Docker Engine with the Compose plugin, a domain name for HTTPS, and a Speechmatics API key. The supported media sandbox uses AppArmor. The bundled model runs on CPU. The tested host had eight CPU threads and about 32 GiB of RAM. The model used 6.50 GiB of storage. Allow additional space for Docker images, recordings, temporary files, and backups. [Installation guide](infra/oss/README.md) and [Test results](docs/acceptance-evidence.md)

```sh
git clone https://github.com/nyata-ai/voxis-source-available.git
cd voxis-source-available/infra/oss
```

Follow the [installation guide](infra/oss/README.md) to configure the hostname and credentials, build the images, and initialize the key store. The guide also covers backups, restores, and account setup. Administrators create accounts in the bundled Keycloak service. Users need the `voxis-user` role. Administrators need `voxis-admin` as well.

## Where your data goes

Voxis stores recordings, transcripts, and summaries on your server, encrypted with per-organization keys managed by OpenBao. File names, titles, account details, and job records are ordinary database data. A host administrator with access to the running application and its keys can read the content.

When you request transcription, Voxis sends audio to Speechmatics using a generic filename. The default endpoint is in the EU. After transcription Voxis asks Speechmatics to delete the job and retries if deletion fails. You manage the Speechmatics account, region, and charges. For summaries, Voxis sends transcript text to your configured Gemma endpoint.

Deleting a recording removes its audio, transcripts, summaries, and file details from the live installation. Earlier backups retain their copies until they expire or you delete them. For encryption limits, temporary plaintext files, and backup handling, see [Data handling](docs/data-handling.md).

## License and source

Copyright © 2026 PT Karya Nyata Teknologi, Indonesia. Contributors retain copyright in their contributions.

Voxis is free software. You can run, modify, host, and redistribute it under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). Voxis comes without warranty to the extent permitted by law. If you distribute copies, preserve the required notices and provide the license. Mark and date your changes when you distribute a modified version. If you distribute binaries, including the compiled web app, provide the corresponding source as required by section 6. If you modify Voxis and let people use that version over a network, section 13 requires you to offer those users its corresponding source at no charge.

The self-hosted app links to its source at `/source.tar.gz` and the full license at `/COPYING`. If you run a modified build, include your changes and the scripts needed to build and install that version. Your recordings, transcripts, credentials, and private configuration belong outside the source archive.

Third-party components retain their own licenses. Speechmatics access and charges are separate. The software license grants no trademark rights in the Voxis or Nyata names or logos. The historical [v1.0.0 release](https://github.com/nyata-ai/voxis-source-available/blob/v1.0.0/LICENSE) shipped under the Voxis Source-Available License 1.0. [Third-party notices](THIRD_PARTY_NOTICES.md)

## Contribute or get in touch

Read the [contribution guide](CONTRIBUTING.md) before sending a change. Report suspected vulnerabilities privately using the [security policy](SECURITY.md). For licensing questions, contact [oss@nyata.ai](mailto:oss@nyata.ai).

For more detail, see the [capability limits](docs/capability-limits.md), [model validation](docs/model-validation.md), and [roadmap](docs/roadmap.md).
