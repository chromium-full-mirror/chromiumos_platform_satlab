#!/usr/bin/env python3
# Copyright 2026 The ChromiumOS Authors
# Use of this source code is governed by a BSD-style license that can be
# found in the LICENSE file.

"""Fetch a GCP Secret Manager secret into a RAM-only tmpfs using an SA key."""

import base64
import http.client
import json
import os
import re
import secrets
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

TOKEN_URI = "https://oauth2.googleapis.com/token"
SCOPE = "https://www.googleapis.com/auth/cloud-platform"
SECRET_API = "https://secretmanager.googleapis.com/v1"
SECRET_RE = re.compile(
    r"\Aprojects/[A-Za-z0-9_-]+/secrets/[A-Za-z0-9_-]+/versions/([0-9]+|latest)\Z"
)
MAX_PEM_BYTES = 65536
MAX_RESPONSE_BYTES = 1024 * 1024
REQUEST_TIMEOUT = 10
TOTAL_TIMEOUT = 25
BACKOFFS = (1, 2)
RETRYABLE_CODES = frozenset({408, 429})


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(
            req.full_url, code, f"Unexpected HTTP redirect ({code})", headers, fp
        )


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _is_tmpfs(path: str) -> bool:
    res = subprocess.run(
        ["stat", "-f", "-c", "%T", path], capture_output=True, text=True, check=False
    )
    return res.returncode == 0 and res.stdout.strip() == "tmpfs"


def _ensure_tmpfs(key_dir: str) -> None:
    os.makedirs(key_dir, mode=0o700, exist_ok=True)
    is_mp = subprocess.run(["mountpoint", "-q", key_dir], check=False).returncode == 0
    if not is_mp or not _is_tmpfs(key_dir):
        subprocess.run(
            [
                "mount", "-t", "tmpfs",
                "-o", "rw,noexec,nosuid,nodev,size=1m,mode=0700",
                "tmpfs", key_dir,
            ],
            capture_output=True, check=False,
        )
    if not _is_tmpfs(key_dir):
        raise RuntimeError(f"{key_dir} is not a tmpfs mount.")
    os.chmod(key_dir, 0o700)


def _sign_rs256(signing_input: bytes, private_key_pem: str, timeout: float) -> bytes:
    pem = private_key_pem.encode("utf-8")
    if len(pem) > MAX_PEM_BYTES:
        raise ValueError("Private key exceeds expected size.")

    fd = os.memfd_create("sa_key", os.MFD_CLOEXEC)
    try:
        offset = 0
        while offset < len(pem):
            offset += os.pwrite(fd, pem[offset:], offset)
        proc = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", f"/dev/fd/{fd}"],
            input=signing_input, capture_output=True, pass_fds=(fd,),
            timeout=timeout, check=False,
        )
    finally:
        os.close(fd)

    if proc.returncode != 0 or not proc.stdout:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"openssl signing failed (rc={proc.returncode}): {err}")
    return proc.stdout


def _request_json(
    url: str,
    *,
    method: str,
    headers: dict[str, str],
    deadline: float,
    data: bytes | None = None,
) -> dict:
    opener = urllib.request.build_opener(
        _NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context())
    )
    for attempt in range(len(BACKOFFS) + 1):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError(f"Timed out before requesting {url}.")
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with opener.open(req, timeout=min(REQUEST_TIMEOUT, remaining)) as resp:
                raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                raise RuntimeError(f"Response from {url} exceeded size limit.")
            body = json.loads(raw.decode("utf-8"))
            if not isinstance(body, dict):
                raise RuntimeError(f"Expected JSON object from {url}.")
            return body
        except urllib.error.HTTPError as exc:
            retryable = exc.code in RETRYABLE_CODES or 500 <= exc.code < 600
            if not retryable or attempt == len(BACKOFFS):
                raise
            exc.close()
        except (urllib.error.URLError, http.client.HTTPException, OSError):
            if attempt == len(BACKOFFS):
                raise
        delay = BACKOFFS[attempt]
        if time.monotonic() + delay >= deadline:
            raise TimeoutError(f"Timed out retrying {url}.")
        time.sleep(delay)
    raise AssertionError("unreachable")


def _write_atomic(output_path: str, data: bytes) -> None:
    parent = os.path.dirname(os.path.abspath(output_path))
    tmp = os.path.join(parent, f".{os.path.basename(output_path)}.{secrets.token_hex(8)}.tmp")
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(tmp, flags, 0o600)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as fh:
            fd = -1
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, output_path)
    except BaseException:
        if fd >= 0:
            os.close(fd)
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def fetch_gts_key(
    sa_key_path: str,
    secret_resource: str,
    output_path: str,
    *,
    ensure_tmpfs: bool = False,
) -> None:
    if not SECRET_RE.fullmatch(secret_resource):
        raise ValueError("Invalid secret resource name.")

    key_dir = os.path.dirname(os.path.abspath(output_path))
    if ensure_tmpfs:
        _ensure_tmpfs(key_dir)
    elif not _is_tmpfs(key_dir):
        raise RuntimeError(f"{key_dir} is not a tmpfs mount.")

    if not sa_key_path or not os.access(sa_key_path, os.R_OK):
        raise ValueError(f"Service account key ({sa_key_path or 'unset'}) is not readable.")

    deadline = time.monotonic() + TOTAL_TIMEOUT
    try:
        with open(sa_key_path, "r", encoding="utf-8") as fh:
            sa = json.load(fh)
        if not isinstance(sa, dict):
            raise ValueError("Service account key must be a JSON object.")
        email, key = sa.get("client_email"), sa.get("private_key")
        if not (isinstance(email, str) and email and isinstance(key, str) and key):
            raise ValueError("Service account key missing 'client_email' or 'private_key'.")

        now = int(time.time())
        hdr = _b64url(b'{"alg":"RS256","typ":"JWT"}')
        claims = _b64url(json.dumps({
            "iss": email, "scope": SCOPE, "aud": TOKEN_URI, "iat": now, "exp": now + 3600,
        }, separators=(",", ":")).encode("utf-8"))
        sig = _b64url(_sign_rs256(
            f"{hdr}.{claims}".encode("ascii"), key, min(REQUEST_TIMEOUT, max(1.0, deadline - time.monotonic()))
        ))

        tok = _request_json(
            TOKEN_URI, method="POST", deadline=deadline,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            data=urllib.parse.urlencode({
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                "assertion": f"{hdr}.{claims}.{sig}",
            }).encode("utf-8"),
        ).get("access_token")
        if not isinstance(tok, str) or not tok:
            raise RuntimeError("OAuth2 response missing 'access_token'.")

        payload = _request_json(
            f"{SECRET_API}/{secret_resource}:access", method="GET", deadline=deadline,
            headers={"Authorization": f"Bearer {tok}"},
        ).get("payload")
        encoded = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(encoded, str) or not encoded:
            raise RuntimeError("Secret Manager response missing 'payload.data'.")

        secret_bytes = base64.b64decode(encoded, validate=True)
        if not isinstance(json.loads(secret_bytes.decode("utf-8")), dict):
            raise ValueError("Fetched GTS key payload must be a JSON object.")
        _write_atomic(output_path, secret_bytes)
    except BaseException:
        try:
            os.unlink(output_path)
        except OSError:
            pass
        raise


def main(argv: list[str] | None = None) -> int:
    os.umask(0o077)
    args = list(sys.argv[1:] if argv is None else argv)
    ensure_tmpfs = False
    if args and args[0] == "--ensure-tmpfs":
        ensure_tmpfs = True
        args.pop(0)
    if len(args) != 3:
        print(
            "Usage: fetch_gts_key.py [--ensure-tmpfs] <sa_key_path> <secret_resource> <output_path>",
            file=sys.stderr,
        )
        return 2
    try:
        fetch_gts_key(*args, ensure_tmpfs=ensure_tmpfs)
    except urllib.error.HTTPError as exc:
        try:
            detail = exc.read(512).decode("utf-8", errors="replace").strip()
        except Exception:
            detail = ""
        finally:
            exc.close()
        print(f"ERROR: Secret Manager/OAuth HTTP {exc.code}: {detail}", file=sys.stderr)
        return 1
    except (
        urllib.error.URLError, http.client.HTTPException, OSError,
        ValueError, RuntimeError, subprocess.SubprocessError,
    ) as exc:
        print(f"ERROR: Failed to fetch GTS API key: {exc}", file=sys.stderr)
        return 1
    print(f"Loaded GTS Business Logic API key into {args[2]} (tmpfs).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
