# syntax=docker/dockerfile:1.7

ARG CLAMAV_IMAGE=clamav/clamav@sha256:71fbb76b397cd84a90043caf1178a7f81bd0c131a031e7b0619afd721fbfad41
FROM ${CLAMAV_IMAGE}

LABEL org.opencontainers.image.title="Voxis-OSS ClamAV runtime" \
      org.opencontainers.image.description="ClamAV runtime with supported Alpine security updates" \
      org.opencontainers.image.licenses="GPL-2.0-or-later"

RUN apk upgrade --no-cache \
    && apk add --no-cache 'libcrypto3>=3.5.8-r0' 'libssl3>=3.5.8-r0'

# Fail closed on large files. clamd's defaults (MaxFileSize and MaxScanSize
# 100 MB) stop scanning past the limit and still answer OK, so a large upload
# would count as clean after a partial scan. AlertExceedsMax turns that into a
# verdict Voxis treats as an incomplete scan, never a clean one.
# MaxFileSize and StreamMaxLength match the 1 GiB upload limit plus headroom.
# MaxScanSize is twice that because clamd counts some content more than once.
# MaxScanTime (8 minutes) lets a long recording finish inside the scan job's
# own timeout. ConcurrentDatabaseReload=no keeps one signature copy in memory
# during a reload, which leaves room for the larger scans. The settings are
# written at build time because the containers run with a read-only root.
RUN sed -i -E '/^[[:space:]]*(AlertExceedsMax|MaxFileSize|MaxScanSize|StreamMaxLength|MaxScanTime|ConcurrentDatabaseReload)[[:space:]]/d' /etc/clamav/clamd.conf \
    && printf '%s\n' \
        'AlertExceedsMax yes' \
        'MaxFileSize 1100M' \
        'MaxScanSize 2200M' \
        'StreamMaxLength 1100M' \
        'MaxScanTime 480000' \
        'ConcurrentDatabaseReload no' \
        >> /etc/clamav/clamd.conf
