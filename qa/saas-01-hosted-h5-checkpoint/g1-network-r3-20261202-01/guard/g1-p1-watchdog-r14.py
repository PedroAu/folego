#!/usr/bin/env python3
"""Independent synthetic P1 watchdog for R6a receipt/topology validation.

No operational Seatbelt, WebKit, network or arbitrary command is accepted.
"""

import hashlib
import json
import os
import re
import signal
import stat
import subprocess
import sys
import time
from pathlib import Path


def canonical(value):
    if value is None or isinstance(value, bool):
        return json.dumps(value, separators=(",", ":"))
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    if isinstance(value, str) and all(32 <= ord(ch) <= 126 for ch in value):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, list):
        return "[" + ",".join(canonical(item) for item in value) + "]"
    if isinstance(value, dict) and all(key.isascii() and key[:1].isalpha()
                                       and key.isalnum() for key in value):
        return "{" + ",".join(canonical(key) + ":" + canonical(value[key])
                              for key in sorted(value)) + "}"
    raise ValueError("R14_JCS_VALUE_INVALID")


def bytes_of(value):
    return canonical(value).encode("utf-8")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def mono_ns():
    # Node process.hrtime.bigint() on this Darwin host uses the RAW clock.
    # A mismatched epoch fails closed at the first budget check below.
    return time.clock_gettime_ns(time.CLOCK_MONOTONIC_RAW)


def private_dir(path):
    directory = Path(path)
    if not directory.is_absolute() or str(directory) != os.path.realpath(path) \
            or not str(directory).startswith("/private/var/") \
            or re.fullmatch(r"folego-g1-r14-[A-Za-z0-9]+", directory.name) is None:
        raise ValueError("R14_RECEIPT_DIR_SCOPE")
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() \
            or stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError("R14_RECEIPT_DIR_METADATA")
    return directory


def durable_exclusive(directory, name, value):
    data = bytes_of(value)
    if len(data) > 16384:
        raise ValueError("R14_RECEIPT_TOO_LARGE")
    fd_dir = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                     0o600, dir_fd=fd_dir)
        try:
            total = 0
            while total < len(data):
                n = os.write(fd, data[total:])
                if n <= 0:
                    raise OSError("R14_RECEIPT_SHORT_WRITE")
                total += n
            os.fsync(fd)
        finally:
            os.close(fd)
        os.fsync(fd_dir)
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=fd_dir)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() \
                    or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size != len(data) \
                    or os.read(fd, len(data) + 1) != data:
                raise ValueError("R14_RECEIPT_READBACK")
        finally:
            os.close(fd)
    finally:
        os.close(fd_dir)
    return sha(data)


def read_private(directory, name, cap):
    fd_dir = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=fd_dir)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() \
                    or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size < 2 \
                    or info.st_size > cap:
                raise ValueError("R14_PRIVATE_FILE_METADATA")
            return os.read(fd, cap + 1)
        finally:
            os.close(fd)
    finally:
        os.close(fd_dir)


def frame_from_fd3():
    data = bytearray()
    while len(data) < 8192:
        chunk = os.read(3, 1)
        if not chunk:
            raise ValueError("R14_FRAME_EOF")
        if chunk == b"\n":
            break
        data.extend(chunk)
    if not data or len(data) >= 8192:
        raise ValueError("R14_FRAME_LENGTH")
    frame = json.loads(data.decode("utf-8"))
    if bytes_of(frame) != bytes(data):
        raise ValueError("R14_FRAME_NONCANONICAL")
    return frame


def live_group(pgid):
    try:
        os.killpg(pgid, 0)
        return True
    except ProcessLookupError:
        return False


def supervise(mode, directory, frame):
    t0 = int(frame["t0MonotonicNs"])
    wall_ns = int(frame["wallNs"])
    control_ns = int(frame["controlNs"])
    cleanup_ns = int(frame["cleanupNs"])
    if control_ns + cleanup_ns != wall_ns:
        raise ValueError("R14_PHASE_BUDGET_INVALID")
    cleanup_deadline = t0 + control_ns + cleanup_ns
    first_failure = None
    cleanup_failure = None
    term_sent = False
    kill_sent = False
    child = None
    pgid = None
    pre_sha = None
    exit_code = None
    try:
        if not (0 <= mono_ns() - t0 < control_ns):
            raise ValueError("R14_CONTROL_BUDGET_EXHAUSTED")
        pre_sha = durable_exclusive(directory, "p1-pre-spawn.json", {
            "schema": "g1-r14-p1-pre-spawn-v1", "phase": "P1", "attemptId": "p1",
            "spawnStarted": False, "watchdogPid": os.getpid(),
            "decisionSha256": frame["decisionSha256"],
            "armedSha256": frame["armedSha256"],
            "t0MonotonicNs": frame["t0MonotonicNs"],
        })
        if mode == "normal":
            code = "pass"
        else:
            code = ("import signal,time; "
                    "signal.signal(signal.SIGTERM, signal.SIG_IGN); time.sleep(5)")
        child = subprocess.Popen(["/usr/bin/python3", "-I", "-S", "-c", code],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, close_fds=True,
                                 start_new_session=True, env={"PATH": "/usr/bin:/bin",
                                                              "LANG": "C", "LC_ALL": "C"})
        pgid = child.pid
        if os.getpgid(child.pid) != pgid:
            raise ValueError("R14_GROUP_IDENTITY")
        deadline = t0 + control_ns
        while mono_ns() < deadline and child.poll() is None:
            time.sleep(0.005)
        if child.poll() is None:
            first_failure = "CONTROL_TIMEOUT"
            os.killpg(pgid, signal.SIGTERM)
            term_sent = True
            grace = min(cleanup_deadline - 100_000_000, mono_ns() + 40_000_000)
            while mono_ns() < grace and child.poll() is None:
                time.sleep(0.005)
            if child.poll() is None:
                os.killpg(pgid, signal.SIGKILL)
                kill_sent = True
        try:
            child.wait(timeout=max(0.01, (cleanup_deadline - mono_ns()) / 1e9))
            exit_code = child.returncode
        except subprocess.TimeoutExpired:
            first_failure = first_failure or "REAP_TIMEOUT"
            if child.poll() is None:
                os.killpg(pgid, signal.SIGKILL)
                kill_sent = True
                child.wait(timeout=0.1)
                exit_code = child.returncode
        if mode == "cleanup-fail":
            cleanup_failure = "INJECTED_CLEANUP_SAMPLE_FAILURE"
        if live_group(pgid):
            cleanup_failure = cleanup_failure or "GROUP_STILL_LIVE"
        if mono_ns() - t0 > wall_ns:
            first_failure = first_failure or "WALL_TIMEOUT"
    except BaseException as exc:
        first_failure = first_failure or type(exc).__name__
        cleanup_failure = cleanup_failure or str(exc)[:160]
        if child is not None and child.poll() is None:
            try:
                os.killpg(pgid, signal.SIGKILL)
                kill_sent = True
                child.wait(timeout=0.1)
                exit_code = child.returncode
            except (OSError, subprocess.TimeoutExpired):
                cleanup_failure = cleanup_failure or "CLEANUP_UNPROVEN"
    terminal = {
        "schema": "g1-r14-p1-terminal-v1", "phase": "P1", "attemptId": "p1",
        "state": "SYNTHETIC_PASS" if first_failure is None and cleanup_failure is None
                 and exit_code == 0 else "EXPLICIT_NO_GO",
        "firstFailure": first_failure, "cleanupFailure": cleanup_failure,
        "decisionSha256": frame["decisionSha256"], "armedSha256": frame["armedSha256"],
        "preSpawnSha256": pre_sha, "t0MonotonicNs": frame["t0MonotonicNs"],
        "observedElapsedNs": str(mono_ns() - t0),
        "watchdogPid": os.getpid(), "workerPid": pgid, "workerExitCode": exit_code,
        "termSent": term_sent, "killSent": kill_sent,
        "groupEmptyObserved": False if pgid is None else not live_group(pgid),
        "descendantInventoryComplete": False,
    }
    durable_exclusive(directory, "p1-terminal.json", terminal)
    return 0 if terminal["state"] == "SYNTHETIC_PASS" else 1


def main(argv):
    if len(argv) != 4 or argv[1] != "--synthetic" \
            or argv[2] not in ("normal", "hung", "watchdog-crash", "cleanup-fail"):
        print("G1_R14_P1_OPERATIONAL_REFUSED", file=sys.stderr)
        return 2
    mode = argv[2]
    directory = private_dir(argv[3])
    frame = frame_from_fd3()
    expected = {"schema": "g1-r14-watchdog-frame-v1", "phase": "P1", "mode": mode,
                "attemptId": "p1", "receiptDir": str(directory)}
    if any(frame.get(key) != value for key, value in expected.items()) \
            or frame.get("watchdogSha256") != sha(Path(__file__).read_bytes()) \
            or frame.get("verifierPid") != os.getppid() \
            or not isinstance(frame.get("decisionSha256"), str) \
            or re.fullmatch(r"[0-9a-f]{64}", frame["decisionSha256"]) is None \
            or not isinstance(frame.get("armedSha256"), str) \
            or re.fullmatch(r"[0-9a-f]{64}", frame["armedSha256"]) is None \
            or not isinstance(frame.get("t0MonotonicNs"), str) \
            or re.fullmatch(r"[0-9]+", frame["t0MonotonicNs"]) is None \
            or frame.get("controlNs") != "500000000" \
            or frame.get("cleanupNs") != "500000000" \
            or frame.get("wallNs") != "1000000000":
        raise ValueError("R14_FRAME_LINK_INVALID")
    armed_bytes = read_private(directory, "p1-armed.json", 8192)
    if sha(armed_bytes) != frame["armedSha256"]:
        raise ValueError("R14_ARMED_HASH_MISMATCH")
    armed = json.loads(armed_bytes.decode("utf-8"))
    if bytes_of(armed) != armed_bytes or armed.get("schema") != "g1-r14-p1-armed-v1" \
            or armed.get("state") != "ARMED" or armed.get("spawnStarted") is not False \
            or armed.get("decisionSha256") != frame["decisionSha256"] \
            or armed.get("t0MonotonicNs") != frame["t0MonotonicNs"] \
            or armed.get("verifierPid") != frame["verifierPid"] \
            or armed.get("controlNs") != frame["controlNs"] \
            or armed.get("cleanupNs") != frame["cleanupNs"] \
            or armed.get("wallNs") != frame["wallNs"]:
        raise ValueError("R14_ARMED_LINK_INVALID")
    if mode == "watchdog-crash":
        os._exit(73)
    return supervise(mode, directory, frame)


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Exception:
        print("G1_R14_P1_WATCHDOG_NO_GO", file=sys.stderr)
        sys.exit(1)
