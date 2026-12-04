#!/usr/bin/env sh
set -eu

# Nginx configuration.
envsubst '${DOCKER_GCS_IMAGE_STORAGE_SERVER}' < /root/nginx.conf > /mnt/conf/nginx/nginx.conf

# ATE shared volume (/tmp/cloud-ate-shared in ate-labserver and ate-tradefed).
# Stage via a private temp file + atomic rename so concurrent container starts
# never see ENOENT/0600 files or lose ownership races in the 1777 directory.
chmod 1777 /mnt/conf/ate
stage_tmp=""
trap '[ -z "${stage_tmp}" ] || rm -f -- "${stage_tmp}"' EXIT

stage() {
  mode="$1"
  src="$2"
  dst="$3"
  stage_tmp="$(mktemp /mnt/conf/ate/.stage.XXXXXX)"
  cat "$src" > "$stage_tmp"
  chmod "$mode" "$stage_tmp"
  mv -fT "$stage_tmp" "$dst"
  stage_tmp=""
}

stage 0644 /root/al_ate_mh_device_config /mnt/conf/ate/al_ate_mh_device_config
stage 0755 /root/fetch_gts_key.py /mnt/conf/ate/fetch_gts_key.py
stage 0755 /root/ate_labserver_entrypoint.sh /mnt/conf/ate/ate_labserver_entrypoint.sh
stage 0755 /root/ate_tradefed_entrypoint.sh /mnt/conf/ate/ate_tradefed_entrypoint.sh

exec "$@"
