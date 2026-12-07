#!/bin/bash
# Copyright 2026 The ChromiumOS Authors
# Use of this source code is governed by a BSD-style license that can be
# found in the LICENSE file.

set -e

chown_key=""
if [[ -n "${JSON_KEY_PATH:-}" && -f "${JSON_KEY_PATH}" && ! -L "${JSON_KEY_PATH}" && ! -r "${JSON_KEY_PATH}" ]]; then
  chown_key="${JSON_KEY_PATH}"
fi

{ cat ~/passwd 2>/dev/null || true; } | sudo -S sh -e -c '
  mount -o remount,exec /tmp/cloud-ate-shared
  mount -o remount,exec /tradefed
  if [ -n "$1" ] && [ -f "$1" ] && [ ! -L "$1" ]; then
    chown -h shell:root -- "$1" 2>/dev/null || true
  fi
  chown shell:root /run/satlab-secrets 2>/dev/null && chmod 700 /run/satlab-secrets 2>/dev/null || true
' _ "${chown_key}"

if timeout 30 python3 -I /tmp/cloud-ate-shared/fetch_gts_key.py \
    "${JSON_KEY_PATH:-}" \
    "projects/501735538094/secrets/gts-arc/versions/latest" \
    /run/satlab-secrets/gts-arc.json; then
  export APE_API_KEY=/run/satlab-secrets/gts-arc.json
else
  echo "WARNING: GTS API key not loaded; continuing without APE_API_KEY." >&2
fi

if [[ -f /creds/ssh_keys/partner_testing_rsa ]]; then
  install -d -m 0700 /home/shell/.ssh
  install -m 0400 /creds/ssh_keys/partner_testing_rsa /home/shell/.ssh/testing_rsa
else
  echo "WARNING: /creds/ssh_keys/partner_testing_rsa not found; skipping SSH key setup." >&2
fi

exec /tradefed/tradefed_host_up.sh "$@"
