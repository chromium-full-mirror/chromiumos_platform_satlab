# Copyright 2020 The Chromium OS Authors. All rights reserved.
# Use of this source code is governed by a BSD-style license that can be
# found in the LICENSE file.

# Crashing on Moblab
#FROM envoyproxy/envoy:v1.16.0

ARG BASE_REGISTRY_URI=us-docker.pkg.dev/chromeos-partner-moblab/base-containers

# Keep the Envoy v1.15.2 binary (for v2 xDS config compatibility), copied onto
# a maintained Debian base image instead of its EOL Ubuntu 18.04 (Bionic) base.
FROM ${BASE_REGISTRY_URI}/envoyproxy/envoy:v1.15.2 AS envoy

FROM ${BASE_REGISTRY_URI}/debian:trixie-slim

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /etc/envoy /var/log/satlab

ARG UID=246

RUN groupadd --system --gid "${UID}" moblab \
    && useradd --system --gid "${UID}" --uid "${UID}" --no-create-home --shell /usr/sbin/nologin moblab \
    && chown moblab:moblab /var/log/satlab

COPY --from=envoy /usr/local/bin/envoy /usr/local/bin/envoy
COPY --chown=moblab:moblab --chmod=0644 dockerfiles/envoy/envoy.yaml /etc/envoy/envoy.yaml

USER moblab

CMD ["/usr/local/bin/envoy", "-c", "/etc/envoy/envoy.yaml"]

