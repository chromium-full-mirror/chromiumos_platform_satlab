# Copyright 2021 The Chromium OS Authors. All rights reserved.
# Use of this source code is governed by a BSD-style license that can be
# found in the LICENSE file.

import json
import logging
import os
import subprocess
import sys

from moblab_common import host_connector

DOCKER_BIN = "/usr/local/bin/docker"
DOCKER_REGISTRY = "gcr.io/chromeos-partner-moblab/"


def _run_docker(args, timeout, check=True):
    """Run the docker CLI with captured output so stderr cannot pollute stdout."""
    return subprocess.run(
        [DOCKER_BIN, *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=timeout,
        check=check,
    )


def _is_not_found(stderr):
    """Return True if docker stderr indicates a missing container/object."""
    lower = (stderr or "").lower()
    return "no such container" in lower or "no such object" in lower

def reboot():
    """Reboot the docker host box."""
    host_connector.HostServicesConnector().reboot()


def factory_reset():
    """Run a factory reset on the docker host box."""
    host_connector.HostServicesConnector.factory_reset()

def get_disk_info():
    """Executes df -h and lsblk command """
    print(host_connector.HostServicesConnector.get_disk_info())

def get_host_identifier():
    """Get the serial number for the satlab as a whole"""
    print(host_connector.HostServicesConnector.get_host_identifier())


def get_host_ip():
    """Get the IP address of the Satlab host"""
    print(host_connector.HostServicesConnector.get_ip())

def get_host_mac():
    """Get the external MAC address of the Satlab host"""
    print(host_connector.HostServicesConnector.get_external_mac_address())

def get_host_os_version():
    """Get the OS Version of the Satlab host"""
    print(host_connector.HostServicesConnector.get_system_version())


def is_update_available():
    """
        Check to see if there is a system update or any containers that
        have updated images.

        Scan the running containers, if the watchtower program has pulled
        down a newer image then the container to image reference tag
        is broken.

        Detect these image tag link breaks and assume that means we have
        an update. Looking through update tools and forums, it seems this
        is the way all update tools work.

    Returns:
        True if there is an update available.
    """

    try:
        response = (
            host_connector.HostServicesConnector.get_system_update_status()
        )
        if response.current_op.find("IDLE") == -1:
            print("true")
            return
    except host_connector.HostServicesException:
        logging.exception("Get system update status call failed.")

    ps_result = _run_docker(["ps", "-q", "--no-trunc"], timeout=300)
    container_ids = [
        line.strip()
        for line in ps_result.stdout.splitlines()
        if line.strip()
    ]
    if not container_ids:
        print("false")
        return

    inspect_result = _run_docker(
        ["container", "inspect", "--format", "{{.Image}}", *container_ids],
        timeout=300,
    )
    image_ids = list(
        dict.fromkeys(
            line.strip()
            for line in inspect_result.stdout.splitlines()
            if line.strip()
        )
    )
    if not image_ids:
        print("false")
        return

    image_result = _run_docker(
        ["image", "inspect", "--format", "{{json .RepoTags}}", *image_ids],
        timeout=300,
    )
    for line in image_result.stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        repo_tags = json.loads(line) or []
        tags = [tag for tag in repo_tags if tag != "<none>:<none>"]
        if not tags:
            print("true")
            return
    print("false")


def update_satlab():
    """
        Sets off an update of all docker containers, using watchtower

    Returns: String result message.
    """
    inspect = _run_docker(
        ["container", "inspect", "--format", "{{.State.Status}}", "update"],
        timeout=600,
        check=False,
    )
    if inspect.returncode == 0:
        if inspect.stdout.strip() != "running":
            _run_docker(["container", "rm", "-f", "update"], timeout=600)
        else:
            print("Already updating please wait.")
            return
    elif not _is_not_found(inspect.stderr):
        inspect.check_returncode()

    label = os.environ.get("WATCHTOWER_TAG", "release")
    run_result = _run_docker(
        [
            "run",
            "--detach",
            "--rm",
            "--name",
            "update",
            "--volume",
            "/var/run/docker.sock:/var/run/docker.sock",
            DOCKER_REGISTRY + "watchtower:%s" % label,
            "--run-once",
            "--include-restarting",
            "--include-stopped",
            "--revive-stopped",
            "-d",
        ],
        timeout=600,
    )
    container_id = run_result.stdout.strip() or "update"

    try:
        wait_result = _run_docker(
            ["container", "wait", container_id],
            timeout=60,
            check=False,
        )
        if wait_result.returncode != 0 and not _is_not_found(
            wait_result.stderr
        ):
            wait_result.check_returncode()
    except subprocess.TimeoutExpired:
        logging.error("Watchtower update timed out; stopping container.")
        _run_docker(
            ["container", "stop", container_id],
            timeout=600,
            check=False,
        )
        raise
    finally:
        _run_docker(
            ["container", "rm", "-f", container_id],
            timeout=600,
            check=False,
        )
    print("Update finished.")
    return


def update_system():
    """
        Initiates system update if it is available.
    Returns:
        An error message.
    """
    try:
        response = (
            host_connector.HostServicesConnector.install_system_update()
        )
        return response.error
    except host_connector.HostServicesException:
        logging.exception("Install system update raised an exception.")
        return "Failed to install update."


def stop_ui():
    """Stop ui of the host box."""
    host_connector.HostServicesConnector.stop_ui()


if __name__ == "__main__":
    if len(sys.argv) > 1:
        f = os.path.basename(sys.argv[1])
        locals()[f]()
