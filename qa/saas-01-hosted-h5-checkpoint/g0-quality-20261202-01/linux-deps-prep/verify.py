#!/usr/bin/env python3
"""Inventory the prepared Linux dependencies without network or project code."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
from datetime import datetime, timezone


HERE = Path(__file__).resolve().parent
INPUT = HERE / "input"
MODULES = INPUT / "node_modules"
IMAGE = "node:22.23.5-bookworm-slim"
RESULT = HERE / "verification.json"


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as data:
        for chunk in iter(lambda: data.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def offline(args):
    command = [
        "docker", "run", "--rm", "--pull=never", "--network", "none",
        "--cap-drop=ALL", "--security-opt", "no-new-privileges",
        "--read-only", "--memory", "1g", "--cpus", "1", "--pids-limit", "64",
        "--user", f"{os.getuid()}:{os.getgid()}",
        "--tmpfs", "/tmp:rw,nosuid,size=64m",
        "--mount", f"type=bind,src={INPUT},dst=/work,readonly",
        "--workdir", "/work", "--env", "HOME=/tmp",
        "--env", "npm_config_cache=/tmp/npm-cache", IMAGE,
    ] + args
    proc = subprocess.run(command, text=True, capture_output=True)
    return {"command_argv": command, "exit_code": proc.returncode,
            "stdout": proc.stdout.strip(), "stderr": proc.stderr.strip()}


def main():
    install = json.loads((HERE / "install-result.json").read_text())
    if install["exit_code"] != 0:
        raise SystemExit("Installation did not succeed")
    lock = json.loads((INPUT / "package-lock.json").read_text())
    native = {}
    for key, meta in sorted(lock["packages"].items()):
        if not ("linux-arm64" in key or "workerd-linux-arm64" in key):
            continue
        package_dir = INPUT / key
        if not (package_dir / "package.json").exists():
            continue
        installed = json.loads((package_dir / "package.json").read_text())
        if installed["version"] != meta["version"]:
            raise SystemExit(f"Version mismatch: {key}")
        binaries = []
        for path in sorted(package_dir.rglob("*")):
            if not path.is_file():
                continue
            with path.open("rb") as data:
                head = data.read(20)
            if head[:4] != b"\x7fELF":
                continue
            machine = int.from_bytes(head[18:20], "little")
            if machine != 183:
                raise SystemExit(f"Non-AArch64 ELF: {path}")
            binaries.append({"path": str(path.relative_to(INPUT)), "size": path.stat().st_size,
                             "elf_machine": machine, "sha256": sha(path)})
        native[key] = {"version": installed["version"], "binaries": binaries}
    if not native or any(not value["binaries"] for value in native.values()):
        raise SystemExit("Missing expected native package binary")
    darwin = [key for key in lock["packages"] if "darwin" in key and (INPUT / key).exists()]
    if darwin:
        raise SystemExit(f"Darwin packages in Linux install: {darwin}")
    probes = {
        "toolchain": offline(["sh", "-c", "node --version && npm --version"]),
        "native_bins": offline(["sh", "-c", "./node_modules/.bin/esbuild --version && ./node_modules/.bin/workerd --version"]),
        "native_modules": offline(["node", "-e", "for (const name of ['sharp', 'lightningcss', '@tailwindcss/oxide', 'rolldown', '@next/swc-linux-arm64-gnu']) { require(name); console.log(name + ': loaded') }"]),
        "dependency_tree": offline(["npm", "ls", "--depth=0", "--json"]),
    }
    if any(probe["exit_code"] for probe in probes.values()):
        raise SystemExit("Offline dependency verification failed")
    tree = json.loads(probes["dependency_tree"]["stdout"])
    probes["dependency_tree"]["stdout"] = {"name": tree.get("name"),
                                              "version": tree.get("version"),
                                              "top_level_dependency_count": len(tree.get("dependencies", {}))}
    result = {
        "verified_utc": datetime.now(timezone.utc).isoformat(),
        "install_result_sha256": sha(HERE / "install-result.json"),
        "npm_ci_log_sha256": sha(HERE / "npm-ci.log"),
        "manifest_sha256": {name: sha(INPUT / name) for name in ("package.json", "package-lock.json")},
        "hidden_lock_sha256": sha(MODULES / ".package-lock.json"),
        "native_packages": native,
        "darwin_package_count": len(darwin),
        "offline_probes": probes,
    }
    RESULT.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"native_packages": len(native),
                      "native_elf_binaries": sum(len(v["binaries"]) for v in native.values()),
                      "darwin_package_count": len(darwin),
                      "offline_probe_exit_codes": {k: v["exit_code"] for k, v in probes.items()}}, indent=2))


if __name__ == "__main__":
    main()
