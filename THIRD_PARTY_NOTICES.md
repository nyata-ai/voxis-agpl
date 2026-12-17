# Third-party notices and release inventory

PT Karya Nyata Teknologi, Indonesia publishes the original Voxis code, documentation, and project assets in this repository under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). Third-party material retains its own copyright notices and terms.

This repository distributes source, build recipes, pinned inputs, and notices. Operators obtain runtime images, model weights, and media binaries separately under their upstream terms. Before distributing a built image or binary, review its actual contents and include the licenses, attribution, and source its components require. The security results below record earlier checks of the listed inputs.

| Component | Source and current terms | Delivery status | Release action |
| --- | --- | --- | --- |
| Original Voxis material | [AGPL-3.0-only](LICENSE) | Distributed source | Preserve license, notices, and explicit provenance map. |
| Keycloak runtime 26.7.5 | [Keycloak Apache License 2.0](https://github.com/keycloak/keycloak/blob/main/LICENSE.txt); [Eclipse Temurin OpenJDK](https://adoptium.net/docs/faq) is GPLv2 with the Classpath Exception; Ubuntu Noble packages retain their own notices | Build recipe copies the pinned Keycloak distribution `quay.io/keycloak/keycloak@sha256:6529db34610ce6328824218dce3bbe55c4ba4757bc5c8a09b5a4c746e28b6e9d` onto `eclipse-temurin:21-jre-noble@sha256:c862c5db428391582017756c09c9940070d33932830a4f6cc37ac2785077b52e` | Trivy 0.74 reports two HIGH or CRITICAL Keycloak-library results, mssql-jdbc and Guava, and one operating-system result, CVE-2026-150246 in the Ubuntu shadow-utils packages `login` and `passwd`, which has no fixed noble package yet. All are under reviewed VEX statements. Preserve `/opt/java/openjdk/legal`, Ubuntu package notices, Keycloak notices, and exact provenance for any separately distributed image. This source release does not republish the image. |
| PostgreSQL 16.15 Alpine 3.24 | [PostgreSQL License](https://www.postgresql.org/about/licence/) | Image built by the security workflow from the pinned input | The workflow's no-exemption Trivy 0.74 scan finds zero HIGH or CRITICAL rows. Preserve notices and exact provenance for any separately distributed image. |
| Gosu 1.19 | [Apache License 2.0](https://github.com/tianon/gosu/blob/master/LICENSE); source revision [`6456aaa0f3c854d199d0f037f068eb97515b7513`](https://github.com/tianon/gosu/archive/6456aaa0f3c854d199d0f037f068eb97515b7513.tar.gz), source SHA-256 `33d7537d588ea49458b9509bcf4554bdf5ceacc66da71e5caa1058ea3b689c3b` | Source-built helper in the PostgreSQL image above | The PostgreSQL image scan has zero HIGH or CRITICAL rows. Preserve the Gosu license, build information, and module manifest for any separately distributed image. |
| OpenBao 2.6.6 | [MPL-2.0](https://github.com/openbao/openbao); release commit `f8b155203a250347dc0866a3b615d44dbfec111f` | Derived image built from `quay.io/openbao/openbao@sha256:91f37e006ca5a1ea274b146c5406e2abfb67e5338267ce56c0874285879d9e2d` | Trivy 0.74 reports fifteen package matches across twelve advisories: fourteen HIGH and one CRITICAL (CVE-2026-104088). Six concern issues fixed before OpenBao 2.6.6. Two match CVE-2026-116587 in separate go-jose modules. Seven match five advisories in the Go 1.26.11 standard library and golang.org/x/net v0.62.0 that `bao` is built with. All are under reviewed VEX statements in `infra/oss/security`. Preserve terms and exact evidence for any separately distributed image. |
| Caddy 2.11.7-voxis.1 | [Apache License 2.0](https://github.com/caddyserver/caddy/blob/master/LICENSE); Caddy source revision [`72dd0fb067f6d7826c7f79907670ba4a713bfe37`](https://github.com/caddyserver/caddy/archive/72dd0fb067f6d7826c7f79907670ba4a713bfe37.tar.gz), source SHA-256 `e86c49311c0c9f7e9b3b80527f0139e5739dfe28effeaa41c444dd743f0bbd7e` | Local runtime built from the pinned source; runs as UID/GID 10001 | Trivy 0.74 reports one HIGH row, CVE-2026-116587 on go-jose v3, under a reviewed VEX statement, and no CRITICAL row. This is source-acceptance evidence, not a public binary release or evidence for the rest of the stack. Preserve the Caddy license, source archive, and module manifest. |
| Moby seccomp and AppArmor policies | [Apache License 2.0](infra/oss/security/LICENSE.moby) | Includes the adapted Docker Engine 29.7.2 seccomp policy and the 29.2.0 AppArmor template and adapted profile. | Keep the [seccomp](infra/oss/security/bwrap-moby-v29.7.2.provenance.json) and [AppArmor](infra/oss/security/bwrap-moby-v29.2.0-apparmor.provenance.json) records of authorship and changes, the license, and the Docker notice below. |
| ClamAV 1.4.6 | [GPLv2](https://github.com/Cisco-Talos/clamav) with its own third-party notices | Measured cached image `sha256:2950c4349d01f6f6ecbe4cb1750ea5a4a2bf54c4f85cab743b6c9def3d07af9f`; runtime reports `ClamAV 1.4.6/28115` | A current no-ignore scan found zero HIGH or CRITICAL rows; report SHA-256 `c8d73d89f3a7dcd1594f8be31dd9eb2cabedda524639fef3732dc25d6eae89f9`. This does not replace the ClamAV license or bundled-notice review. Preserve those materials with any delivered image. |
| Voxis application and web | Original Voxis source under [the project license](LICENSE), plus their pinned upstream build inputs | Images built by the security workflow from the pinned inputs | The workflow's Trivy 0.74 scan finds zero HIGH or CRITICAL rows in the application image without exemptions. The web image inherits Caddy's one HIGH row, CVE-2026-116587 on go-jose v3, under a reviewed VEX statement. This source release does not distribute either image. |
| FFmpeg and ffprobe 9.0.1 | GPL-3.0-or-later, as recorded by current `-L` output. The source recipe uses `mwader/static-ffmpeg:9.0.1@sha256:54e55b0cb8f672870fc38ceb2e6c411855cb3b39c505f5f3b2505ee01ed5f2b7`. See [FFmpeg licensing](https://ffmpeg.org/legal.html). | Current source-acceptance API image `sha256:230ab685ac9751de2e2b0b4172239b1fddf5834ab4a855d4345e61ae46a53fe4`; binary SHA-256 values are `bafab020a1052f44e338e10305035080766cf9ae122c74fcde332152c7550a2c` for FFmpeg and `6d6e9d9550b931afa0bf268eddd54f8202def8a39102ccb1071eb3794af13aa5` for ffprobe. | Current `-buildconf` includes `--enable-gpl --enable-version3`. Preserve the applicable GPL notice and refreshed artifact evidence before any separate binary or image distribution. |
| static-ffmpeg build recipes | [wader/static-ffmpeg](https://github.com/wader/static-ffmpeg) repository is MIT | Build tooling used as the pinned FFmpeg source image above | The recipe license does not decide the FFmpeg binary license. Preserve the binary evidence separately. |
| Bubblewrap 0.12.0 | [LGPL-2.1-or-later](https://github.com/containers/bubblewrap/blob/v0.12.0/COPYING); source revision `2a76602a8c71f36c1527cf9fc3417d9149822e0c`; source SHA-256 `3f66d9e3f85396f6d7d7fbd2859f277e4fd3a9303341bfe2ff325251bda65fd4` | Built from pinned source in the current API image above; `/usr/share/licenses/bubblewrap/COPYING` is present | Preserve that copied license, source archive, build options, and image provenance before any separate binary or image distribution. |
| DeepFilterNet 0.5.6 binary | [DeepFilterNet v0.5.6 release](https://github.com/Rikorose/DeepFilterNet/releases/tag/v0.5.6); upstream source is dual-licensed under [MIT](https://github.com/Rikorose/DeepFilterNet/blob/main/LICENSE-MIT) or [Apache-2.0](https://github.com/Rikorose/DeepFilterNet/blob/main/LICENSE-APACHE). The pinned x86_64 musl release asset SHA-256 is `70775e251eee44c0f2451a1e833326cf8bcbbe304d3e7cd12851e6fce72ef7da`. | The current source-acceptance API runtime reports `deep_filter 0.5.6` | Retain the exact release asset terms and notice before any separate binary or image delivery. The Voxis license does not cover this binary. |
| llama.cpp runtime | Upstream license at pinned revision `5266f24da75dc449bd56cbed7addb9c8e4a6a73e` | Derived image built from `editions/oss/runtime/llama/Dockerfile` | The scan of the pinned runtime operating-system layer reported 50 HIGH or CRITICAL rows across 13 distinct advisories on 6 December 2026; three more advisories without a fixed Debian package (dpkg, krb5 and sqlite, six rows) followed on 17 December, also under reviewed VEX statements. Release CI builds the complete image, checks its packages against the VEX record, and rescans it. The layer result alone does not establish the complete image result. Preserve the included license and exact evidence for any separately distributed image. |
| Gemma 4 12B artifacts | [Google's Gemma 4 model card](https://ai.google.dev/gemma/docs/core/model_card_4) and the exact [12B](https://huggingface.co/google/gemma-4-12B-it) and [QAT GGUF](https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf) artifact cards declare Apache-2.0 | Downloaded model, not Voxis-licensed | Preserve the exact Apache-2.0 notice delivered with the selected file. Redistribution is subject to the selected artifact's Apache-2.0 terms; the Voxis license does not cover it. |
| Speechmatics | Operator service agreement | External service, not bundled | The operator supplies credentials and pays applicable charges. On-premises use needs a separate arrangement and has not been verified end to end. |
| shadcn/ui component templates | [MIT License, copyright 2023 shadcn](https://github.com/shadcn-ui/ui/blob/6ea6856f5a1082d4d9c231559b6bc3ee73827493/LICENSE.md) | The source tree includes components adapted from the shadcn/ui registry in `frontend/src/components/ui/`. | Keep the [included copyright and license notice](frontend/THIRD_PARTY_BROWSER_NOTICES.txt) with copies of these components and in the browser build. |
| Go and Node dependencies | Exact Go module and npm package versions are pinned in the lock files. Package licenses apply individually. | The web build generates `third-party-licenses.md` for the bundled modules. The API image includes Go and linked-module notices at `/usr/share/licenses/voxis/dependencies`. | Review the actual shipped artifacts and their notices before distributing images. |
| Container images | Terms for each upstream image and digest | Referenced build and runtime inputs; not distributed by this source release | Record exact digests and notices. Pulling or building an image does not establish redistribution rights. |
| Fonts | Proprietary Tiempos and Sohne assets are excluded | System font stacks only | Do not reintroduce proprietary font files without documented rights. |
| Synthetic guide images | Project-created synthetic UI fixtures | Edition asset | Keep provenance with the asset. Do not imply that unrelated commercial marketing assets have been cleared. |

## Docker attribution

The Moby files listed above include software developed at Docker, Inc. The following attribution comes from the [Docker notice](https://github.com/moby/moby/blob/docker-v29.7.2/NOTICE).

> Docker
> Copyright 2012-2017 Docker, Inc.
>
> This product includes software developed at Docker, Inc. (https://www.docker.com).

## Keycloak vulnerability review

The runtime copies the Keycloak 26.7.5 distribution from
`quay.io/keycloak/keycloak@sha256:6529db34610ce6328824218dce3bbe55c4ba4757bc5c8a09b5a4c746e28b6e9d`
onto the pinned Linux amd64 Temurin Noble JRE
`eclipse-temurin@sha256:c862c5db428391582017756c09c9940070d33932830a4f6cc37ac2785077b52e`.
The upstream `26.7.5` source tag resolves to
`44299f39868f252ea02236134618c8c5c70a6e9d`. The Temurin container recipe
uses Ubuntu 24.04 and installs the signed Temurin JRE; it does not make the
Ubuntu layers or their package notices Apache-licensed.

Trivy 0.74.0 reports two HIGH or CRITICAL library results for this runtime:
mssql-jdbc for CVE-2025-59250, a version-normalization match on the fixed
`13.2.1.jre11` build, and Guava 33.5.0 for CVE-2026-102554, a reviewed judgement
about this deployment. The final security job binds its two reviewed statements
to those exact Maven PURLs in the derived image SBOM and still fails every other
HIGH or CRITICAL finding.

The detailed package, advisory, source-path, configuration, and guard evidence
is in [the runtime security record](infra/oss/security/README.md). A changed
image, runtime Dockerfile, Compose file, realm, or proxy configuration requires
a new scan and review. This is image and identity-runtime evidence; it does not
establish security for the rest of the application. This source release does
not distribute the Keycloak image.
## Model, binary, and service limits

The intended local summary model is `google/gemma-4-12B-it` or the official `google/gemma-4-12B-it-qat-q4_0-gguf` variant selected by the operator. Those selected Gemma 4 artifacts declare Apache-2.0. The 26B-A4B model is a separate comparison candidate. The model file, runtime, revision, quantization, hardware, and license must be recorded for each release candidate.

The first intended configuration sends audio to Speechmatics cloud with the installation owner's credentials. Speechmatics has separately arranged on-premises offerings, but this edition has not been tested end to end with one. No term in this document grants access to Speechmatics, model weights, registries, hosting, or other third-party services.
