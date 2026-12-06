# syntax=docker/dockerfile:1.7

ARG OPENBAO_IMAGE=quay.io/openbao/openbao@sha256:91f37e006ca5a1ea274b146c5406e2abfb67e5338267ce56c0874285879d9e2d
FROM ${OPENBAO_IMAGE}

LABEL org.opencontainers.image.title="Voxis-OSS OpenBao runtime" \
      org.opencontainers.image.description="OpenBao runtime with supported Alpine security updates" \
      org.opencontainers.image.licenses="MPL-2.0"

USER root
RUN apk upgrade --no-cache \
    && apk add --no-cache 'libcrypto3>=3.5.8-r0' 'libssl3>=3.5.8-r0'
USER openbao
