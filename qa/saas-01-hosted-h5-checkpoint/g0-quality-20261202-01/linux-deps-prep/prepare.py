#!/usr/bin/env python3
"""Prepare lockfile-pinned Linux arm64 dependencies in an isolated container."""

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from urllib.parse import urlparse


HERE = Path(__file__).resolve().parent
APP = HERE.parents[3]
INPUT = HERE / "input"
CACHE = HERE / "cache"
LOG = HERE / "npm-ci.log"
RESULT = HERE / "install-result.json"
IMAGE = "node:22.23.5-bookworm-slim"
EXPECTED = {
    "package.json": "037d3e16370b55a6db14126e79ff317e51f71fb5a3467044850dd55ba52877cb",
    "package-lock.json": "07359eebe3205de4282b03565990fcfb1c3fa924f6173ef8c8e57170593678ea",
}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(args):
    return subprocess.run(args, check=True, text=True, capture_output=True).stdout.strip()


def main():
    if RESULT.exists() or (INPUT / "node_modules").exists():
        raise SystemExit("Refusing to overwrite existing dependency result")
    for name, expected in EXPECTED.items():
        if sha(APP / name) != expected:
            raise SystemExit(f"Manifest changed: {name}")
    lock = json.loads((APP / "package-lock.json").read_text())
    hosts = sorted({urlparse(entry["resolved"]).hostname for entry in lock["packages"].values() if entry.get("resolved")})
    if hosts != ["registry.npmjs.org"]:
        raise SystemExit(f"Unexpected lockfile hosts: {hosts}")
    image = json.loads(run(["docker", "image", "inspect", IMAGE]))[0]
    if (image["Os"], image["Architecture"]) != ("linux", "arm64"):
        raise SystemExit("Image must be Linux arm64")

    INPUT.mkdir(parents=True, exist_ok=False)
    CACHE.mkdir(parents=True, exist_ok=False)
    for name in EXPECTED:
        shutil.copyfile(APP / name, INPUT / name)
        if sha(INPUT / name) != EXPECTED[name]:
            raise SystemExit(f"Copy failed hash check: {name}")

    command = [
        "docker", "run", "--rm", "--pull=never", "--network", "bridge",
        "--cap-drop=ALL", "--security-opt", "no-new-privileges",
        "--read-only", "--memory", "3g", "--cpus", "2", "--pids-limit", "256",
        "--user", f"{os.getuid()}:{os.getgid()}",
        "--tmpfs", "/tmp:rw,nosuid,size=256m",
        "--mount", f"type=bind,src={INPUT},dst=/work",
        "--mount", f"type=bind,src={CACHE},dst=/npm-cache",
        "--workdir", "/work", "--env", "HOME=/tmp",
        "--env", "npm_config_cache=/npm-cache",
        "--env", "npm_config_registry=https://registry.npmjs.org/",
        IMAGE, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund",
    ]
    start = datetime.now(timezone.utc).isoformat()
    with LOG.open("w") as log:
        proc = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT)
    data = {
        "started_utc": start,
        "finished_utc": datetime.now(timezone.utc).isoformat(),
        "exit_code": proc.returncode,
        "command_argv": command,
        "image_id": image["Id"],
        "image_platform": "linux/arm64",
        "manifest_sha256": EXPECTED,
        "copied_manifest_sha256": {name: sha(INPUT / name) for name in EXPECTED},
        "resolved_hosts": hosts,
        "log_sha256": sha(LOG),
        "lifecycle_scripts": "disabled by npm ci --ignore-scripts",
    }
    RESULT.write_text(json.dumps(data, indent=2) + "\n")
    if proc.returncode:
        shutil.rmtree(INPUT / "node_modules", ignore_errors=True)
        raise SystemExit(proc.returncode)
    print(json.dumps({"exit_code": proc.returncode, "image_id": image["Id"], "log": str(LOG)}, indent=2))


if __name__ == "__main__":
    main()
