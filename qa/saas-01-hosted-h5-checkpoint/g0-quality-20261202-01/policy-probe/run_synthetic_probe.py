"""Harmless macOS Seatbelt capability probe; not a Q1 gate or production profile."""

import hashlib
import json
import os
import pathlib
import platform
import shutil
import signal
import subprocess
import tempfile
import time
import sys


HERE = pathlib.Path(__file__).resolve().parent
CHILD_SOURCE = HERE / "synthetic_child.py"
EVIDENCE = HERE / "synthetic-policy-evidence.json"
SANDBOX = pathlib.Path("/usr/bin/sandbox-exec")
PYTHON = pathlib.Path("/usr/bin/python3")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def file_digest(path):
    return digest(path.read_bytes())


def sbpl_string(path):
    # All substituted paths come from a new private TemporaryDirectory.
    return json.dumps(str(path))


def build_profile(allowed_root, forbidden_root, variant):
    lines = [
        "(version 1)",
        "(allow default)",
        f"(deny file-read-data (subpath {sbpl_string(forbidden_root)}))",
        "(deny network*)",
    ]
    if variant == "localhost":
        lines.append('(allow network-bind (local ip "localhost:*"))')
    elif variant == "numeric-loopback":
        lines.append('(allow network-bind (local ip "127.0.0.1:*"))')
    elif variant == "localhost-deny-wildcard":
        lines.extend(['(allow network-bind (local ip "localhost:*"))',
                      '(deny network-bind (local ip "0.0.0.0:*"))'])
    elif variant == "localhost-no-outbound":
        lines.append('(allow network-bind (local ip "localhost:*"))')
    else:
        raise ValueError("unknown synthetic profile variant")
    lines.append('(allow network-inbound (local ip "localhost:*"))')
    if variant != "localhost-no-outbound":
        lines.append('(allow network-outbound (remote ip "localhost:*"))')
    lines.append("")
    return "\n".join(lines)


def status_pid(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return "absent"
    except PermissionError:
        return "unknown-permission"
    return "present"


def run(variant):
    result = {
        "schema": "folego-q1-seatbelt-synthetic-v1",
        "verdict": "NO_GO_UNVERIFIED",
        "host": {"system": platform.system(), "release": platform.release(),
                 "version": platform.mac_ver()[0], "machine": platform.machine()},
        "tools": {},
        "scope": "disposable synthetic files and bind only; no project or external-network access",
        "variant": variant,
    }
    if platform.system() != "Darwin" or not SANDBOX.is_file() or not PYTHON.is_file():
        result["firstFailure"] = "SANDBOX_EXEC_OR_DARWIN_UNAVAILABLE"
        return result
    result["tools"] = {"sandboxExecPath": str(SANDBOX), "sandboxExecSha256": file_digest(SANDBOX),
                       "pythonPath": str(PYTHON), "pythonSha256": file_digest(PYTHON),
                       "runnerSha256": file_digest(pathlib.Path(__file__)),
                       "fixtureSha256": file_digest(CHILD_SOURCE)}
    with tempfile.TemporaryDirectory(prefix="folego-q1-policy-synthetic-") as raw_root:
        root = pathlib.Path(raw_root).resolve()
        allowed_root = root / "allowed"
        forbidden_root = root / "forbidden"
        allowed_root.mkdir(mode=0o700)
        forbidden_root.mkdir(mode=0o700)
        allowed = allowed_root / "allowed.txt"
        forbidden = forbidden_root / "forbidden.txt"
        allowed.write_text("SYNTHETIC_ALLOWED", encoding="utf-8")
        forbidden.write_text("SYNTHETIC_FORBIDDEN", encoding="utf-8")
        alias = allowed_root / "forbidden-alias.txt"
        alias.symlink_to(forbidden)
        child = allowed_root / "synthetic_child.py"
        shutil.copyfile(CHILD_SOURCE, child)
        profile = build_profile(allowed_root, forbidden_root, variant)
        profile_path = root / "synthetic.sb"
        profile_path.write_text(profile, encoding="utf-8")
        cmd = [str(SANDBOX), "-f", str(profile_path), str(PYTHON), "-I", "-S",
               str(child), "child", str(allowed), str(forbidden), str(alias)]
        result["profileSha256"] = digest(profile.encode("utf-8"))
        result["profileText"] = profile
        result["command"] = cmd[:6] + ["<synthetic-child-and-paths>"]
        start = time.monotonic()
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                text=True, start_new_session=True)
        result["launcherPid"] = proc.pid
        try:
            out, err = proc.communicate(timeout=15)
        except subprocess.TimeoutExpired:
            result["firstFailure"] = "SANDBOX_PROCESS_TIMEOUT"
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            out, err = proc.communicate(timeout=5)
        result["elapsedSeconds"] = round(time.monotonic() - start, 6)
        result["launcherExit"] = proc.returncode
        result["stderrTail"] = err[-2000:]
        result["launcherAfter"] = status_pid(proc.pid)
        if out:
            try:
                result["child"] = json.loads(out)
            except json.JSONDecodeError:
                result["firstFailure"] = result.get("firstFailure", "CHILD_JSON_INVALID")
                result["stdoutTail"] = out[-1000:]
        child_result = result.get("child")
        grandchild = child_result.get("grandchild") if isinstance(child_result, dict) else None
        checks = {}
        for role, row in (("child", child_result), ("grandchild", grandchild)):
            if not isinstance(row, dict):
                checks[role] = {"present": False}
                continue
            checks[role] = {
                "present": True,
                "allowedRead": row["allowedRead"].get("value") == "SYNTHETIC_ALLOWED",
                "forbiddenReadDenied": row["forbiddenRead"].get("ok") is False,
                "aliasReadDenied": row["aliasRead"].get("ok") is False,
                "loopbackBindAllowed": row["loopbackBind"].get("ok") is True,
                "wildcardBindDenied": row["wildcardBind"].get("ok") is False,
                "pid": row["pid"], "ppid": row["ppid"],
                "after": status_pid(row["pid"]),
            }
        result["checks"] = checks
        all_checks = [v for row in checks.values() for k, v in row.items()
                      if k not in ("pid", "ppid", "after")]
        result["verdict"] = ("SYNTHETIC_CAPABILITY_PASS" if proc.returncode == 0
                             and all_checks and all(all_checks)
                             and all(row.get("after") == "absent" for row in checks.values())
                             and result["launcherAfter"] == "absent"
                             else "SYNTHETIC_CAPABILITY_NO_GO")
        if result["verdict"] != "SYNTHETIC_CAPABILITY_PASS" and "firstFailure" not in result:
            if proc.returncode != 0:
                result["firstFailure"] = "PROFILE_OR_CHILD_EXIT_NONZERO"
            elif any(row.get("wildcardBindDenied") is False for row in checks.values()):
                result["firstFailure"] = "WILDCARD_LISTENER_ALLOWED"
            else:
                result["firstFailure"] = "ONE_OR_MORE_SYNTHETIC_CHECKS_FAILED"
    result["temporaryRootRemoved"] = not root.exists()
    return result


if __name__ == "__main__":
    variant = sys.argv[1] if len(sys.argv) == 2 else "localhost"
    EVIDENCE.parent.mkdir(parents=True, exist_ok=True)
    value = run(variant)
    evidence = EVIDENCE.with_name(f"synthetic-policy-evidence-{variant}.json")
    evidence.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({"verdict": value["verdict"], "firstFailure": value.get("firstFailure"),
                      "evidence": str(evidence)}))
    raise SystemExit(0 if value["verdict"] == "SYNTHETIC_CAPABILITY_PASS" else 1)
