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
    raise ValueError("R16_JCS_VALUE_INVALID")


def bytes_of(value):
    return canonical(value).encode("utf-8")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def mono_ns():
    # Node process.hrtime.bigint() on this Darwin host uses the RAW clock.
    # A mismatched epoch fails closed at the first budget check below.
    return time.clock_gettime_ns(time.CLOCK_MONOTONIC_RAW)


def private_dir(path):
    if not os.path.isabs(path) or path != os.path.realpath(path) \
            or not path.startswith("/private/var/") \
            or re.fullmatch(r"folego-g1-r16-[A-Za-z0-9]+", os.path.basename(path)) is None:
        raise ValueError("R16_RECEIPT_DIR_SCOPE")
    info = os.fstat(4)
    lexical = os.lstat(path)
    if not stat.S_ISDIR(info.st_mode) or not stat.S_ISDIR(lexical.st_mode) \
            or (info.st_dev, info.st_ino) != (lexical.st_dev, lexical.st_ino) \
            or info.st_uid != os.getuid() or lexical.st_uid != info.st_uid \
            or stat.S_IMODE(info.st_mode) != 0o700 \
            or stat.S_IMODE(lexical.st_mode) != 0o700:
        raise ValueError("R16_RECEIPT_DIR_METADATA")
    return info


def durable_exclusive(directory, name, value):
    data = bytes_of(value)
    if len(data) > 16384:
        raise ValueError("R16_RECEIPT_TOO_LARGE")
    fd_dir = directory
    if True:
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                     0o600, dir_fd=fd_dir)
        try:
            total = 0
            while total < len(data):
                n = os.write(fd, data[total:])
                if n <= 0:
                    raise OSError("R16_RECEIPT_SHORT_WRITE")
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
                raise ValueError("R16_RECEIPT_READBACK")
        finally:
            os.close(fd)
    return sha(data)


def read_private(directory, name, cap):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=directory)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() \
                or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size < 2 \
                or info.st_size > cap:
            raise ValueError("R16_PRIVATE_FILE_METADATA")
        data = os.read(fd, cap + 1)
        after = os.fstat(fd)
        if len(data) != info.st_size or (info.st_dev, info.st_ino, info.st_size,
                info.st_mtime_ns, info.st_mode, info.st_uid) != (after.st_dev,
                after.st_ino, after.st_size, after.st_mtime_ns, after.st_mode,
                after.st_uid):
            raise ValueError("R16_PRIVATE_FILE_CHANGED")
        return data
    finally:
        os.close(fd)


def frame_from_fd3():
    data = bytearray()
    while len(data) < 8192:
        chunk = os.read(3, 1)
        if not chunk:
            raise ValueError("R16_FRAME_EOF")
        if chunk == b"\n":
            break
        data.extend(chunk)
    if not data or len(data) >= 8192:
        raise ValueError("R16_FRAME_LENGTH")
    frame = json.loads(data.decode("utf-8"))
    if bytes_of(frame) != bytes(data):
        raise ValueError("R16_FRAME_NONCANONICAL")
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
        raise ValueError("R16_PHASE_BUDGET_INVALID")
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
            raise ValueError("R16_CONTROL_BUDGET_EXHAUSTED")
        pre_sha = durable_exclusive(directory, "p1-pre-spawn.json", {
            "schema": "g1-r16-p1-pre-spawn-v1", "phase": "P1", "attemptId": "p1",
            "spawnStarted": False, "watchdogPid": os.getpid(),
            "decisionSha256": frame["decisionSha256"],
            "armedSha256": frame["armedSha256"],
            "t0MonotonicNs": frame["t0MonotonicNs"],
        })
        if mode in ("normal", "late-terminal"):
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
            raise ValueError("R16_GROUP_IDENTITY")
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
        "schema": "g1-r16-p1-terminal-v1", "phase": "P1", "attemptId": "p1",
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
    if mode == "terminal-corrupt":
        terminal["armedSha256"] = "0" * 64
    if mode == "late-terminal":
        # Adversarial fixture: a credible early elapsed value is retained,
        # while the terminal is persisted after the authorized wall deadline.
        delay_ns = t0 + wall_ns + 100_000_000 - mono_ns()
        if delay_ns > 0:
            time.sleep(delay_ns / 1e9)
    durable_exclusive(directory, "p1-terminal.json", terminal)
    return 0 if terminal["state"] == "SYNTHETIC_PASS" else 1


def main(argv):
    if len(argv) != 4 or argv[1] != "--synthetic" \
            or argv[2] not in ("normal", "hung", "watchdog-crash", "cleanup-fail",
                               "watchdog-stall", "terminal-corrupt", "late-terminal"):
        print("G1_R16_P1_OPERATIONAL_REFUSED", file=sys.stderr)
        return 2
    mode = argv[2]
    frame = frame_from_fd3()
    info = private_dir(argv[3])
    directory = 4
    expected = {"schema": "g1-r16-watchdog-frame-v1", "phase": "P1", "mode": mode,
                "attemptId": "p1", "receiptDir": argv[3],
                "receiptDev": str(info.st_dev), "receiptIno": str(info.st_ino)}
    if any(frame.get(key) != value for key, value in expected.items()) \
            or set(frame) != {"schema", "phase", "mode", "attemptId", "receiptDir",
                              "receiptDev", "receiptIno", "watchdogSha256", "verifierPid",
                              "decisionSha256", "armedSha256", "t0MonotonicNs",
                              "controlNs", "cleanupNs", "wallNs"} \
            or not isinstance(frame.get("watchdogSha256"), str) \
            or re.fullmatch(r"[0-9a-f]{64}", frame["watchdogSha256"]) is None \
            or frame.get("verifierPid") != os.getppid() \
            or not isinstance(frame.get("decisionSha256"), str) \
            or re.fullmatch(r"[0-9a-f]{64}", frame["decisionSha256"]) is None \
            or not isinstance(frame.get("armedSha256"), str) \
            or re.fullmatch(r"[0-9a-f]{64}", frame["armedSha256"]) is None \
            or not isinstance(frame.get("t0MonotonicNs"), str) \
            or re.fullmatch(r"[0-9]+", frame["t0MonotonicNs"]) is None \
            or frame.get("controlNs") != "1500000000" \
            or frame.get("cleanupNs") != "500000000" \
            or frame.get("wallNs") != "2000000000":
        raise ValueError("R16_FRAME_LINK_INVALID")
    armed_bytes = read_private(directory, "p1-armed.json", 8192)
    if sha(armed_bytes) != frame["armedSha256"]:
        raise ValueError("R16_ARMED_HASH_MISMATCH")
    armed = json.loads(armed_bytes.decode("utf-8"))
    if bytes_of(armed) != armed_bytes or armed.get("schema") != "g1-r16-p1-armed-v1" \
            or set(armed) != {"schema", "phase", "attemptId", "state", "spawnStarted",
                              "decisionSha256", "watchdogSha256", "receiptDev", "receiptIno",
                              "t0MonotonicNs", "wallNs", "controlNs", "cleanupNs", "verifierPid"} \
            or armed.get("state") != "ARMED" or armed.get("spawnStarted") is not False \
            or armed.get("decisionSha256") != frame["decisionSha256"] \
            or armed.get("watchdogSha256") != frame["watchdogSha256"] \
            or armed.get("receiptDev") != frame["receiptDev"] \
            or armed.get("receiptIno") != frame["receiptIno"] \
            or armed.get("t0MonotonicNs") != frame["t0MonotonicNs"] \
            or armed.get("verifierPid") != frame["verifierPid"] \
            or armed.get("controlNs") != frame["controlNs"] \
            or armed.get("cleanupNs") != frame["cleanupNs"] \
            or armed.get("wallNs") != frame["wallNs"]:
        raise ValueError("R16_ARMED_LINK_INVALID")
    if mode == "watchdog-crash":
        os._exit(73)
    if mode == "watchdog-stall":
        time.sleep(5)
        return 1
    return supervise(mode, directory, frame)


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Exception:
        print("G1_R16_P1_WATCHDOG_NO_GO", file=sys.stderr)
        sys.exit(1)
