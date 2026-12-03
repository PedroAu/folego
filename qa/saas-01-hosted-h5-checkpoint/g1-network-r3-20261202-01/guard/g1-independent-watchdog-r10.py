#!/usr/bin/env python3
"""G1 R10 watchdog candidate. The CLI runs synthetic local processes only.

The operational G1 entrypoint deliberately remains R9's fail-closed source.
The callable protocol is here for review, but it has no owner-decision parser,
frozen executable, sandbox closure, or authority to start P1/P1b.
"""

import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path


class WatchdogError(RuntimeError):
    pass


def _durable_exclusive(path, payload):
    directory = path.parent
    info = directory.lstat()
    if not directory.is_dir() or directory.is_symlink() or info.st_uid != os.getuid():
        raise WatchdogError("receipt directory invalid")
    if info.st_mode & 0o077:
        raise WatchdogError("receipt directory not private")
    data = (json.dumps(payload, sort_keys=True, separators=(",", ":")) + "\n").encode()
    if len(data) > 16384:
        raise WatchdogError("receipt too large")
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
    fd = os.open(path, flags, 0o600)
    try:
        with os.fdopen(fd, "wb", closefd=False) as stream:
            stream.write(data)
            stream.flush()
        os.fsync(fd)
    finally:
        os.close(fd)
    dir_fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(dir_fd)
    finally:
        os.close(dir_fd)


def _group_members(pgid):
    """Return live group members on Darwin; zombies are reported separately."""
    result = subprocess.run(
        ["/bin/ps", "-axo", "pid=,pgid=,stat="], check=True,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        timeout=1.0,
    )
    members = []
    for line in result.stdout.splitlines():
        columns = line.split()
        if len(columns) >= 3 and columns[1].isdigit() and int(columns[1]) == pgid:
            try:
                session = os.getsid(int(columns[0]))
            except ProcessLookupError:
                continue
            members.append({"pid": int(columns[0]), "session": session,
                            "stat": columns[2]})
    return members


def _live(members):
    return [row for row in members if not row["stat"].startswith("Z")]


def _signal_owned_group(pgid, sig):
    # The watchdog never accepts a PID/group from argv or a receipt. It owns
    # the child handle and checks the live group immediately before signalling.
    members = _group_members(pgid)
    if not members or not all(row["session"] == pgid for row in members):
        raise WatchdogError("owned session identity changed")
    if any(row["pid"] == pgid for row in members) and os.getpgid(pgid) != pgid:
        raise WatchdogError("owned group identity changed")
    os.killpg(pgid, sig)
    return members


def supervise_owned_group(command, receipt_dir, attempt_id,
                          control_seconds=0.5, cleanup_seconds=0.5):
    """Spawn a child group and monitor it; synthetic contract only.

    The caller must run this function in a separate watchdog process. It
    refuses a preexisting target PID and creates the group itself.
    """
    if not isinstance(command, (list, tuple)) or not command or not all(
            isinstance(item, str) and item for item in command):
        raise WatchdogError("command invalid")
    if not isinstance(attempt_id, str) or not attempt_id.isascii() or not (
            1 <= len(attempt_id) <= 64) or not attempt_id.replace("-", "").isalnum():
        raise WatchdogError("attempt ID invalid")
    if not (0.1 <= control_seconds <= 2.0 and 0.1 <= cleanup_seconds <= 2.0):
        raise WatchdogError("synthetic budget invalid")
    receipt_dir = Path(receipt_dir)
    if not receipt_dir.is_absolute() or receipt_dir.resolve() != receipt_dir:
        raise WatchdogError("receipt path not literal")
    started = time.monotonic()
    first_failure = None
    term_sent = False
    kill_sent = False
    signal_members = []
    child = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True,
    )
    pgid = child.pid
    control_deadline = started + control_seconds
    cleanup_deadline = control_deadline + cleanup_seconds
    try:
        if os.getpgid(pgid) != pgid:
            raise WatchdogError("child did not lead its group")
        while time.monotonic() < control_deadline:
            if child.poll() is not None:
                break
            time.sleep(0.01)
        members = _group_members(pgid)
        if child.poll() is None or _live(members):
            first_failure = "CONTROL_DEADLINE_OR_GROUP_SURVIVOR"
            if _live(members):
                signal_members = _signal_owned_group(pgid, signal.SIGTERM)
                term_sent = True
            while time.monotonic() < cleanup_deadline - 0.05:
                if child.poll() is not None and not _live(_group_members(pgid)):
                    break
                time.sleep(0.01)
            if child.poll() is None or _live(_group_members(pgid)):
                if _live(_group_members(pgid)):
                    _signal_owned_group(pgid, signal.SIGKILL)
                    kill_sent = True
        try:
            child.wait(timeout=max(0.01, cleanup_deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            first_failure = first_failure or "WORKER_REAP_TIMEOUT"
            if _live(_group_members(pgid)):
                _signal_owned_group(pgid, signal.SIGKILL)
                kill_sent = True
                child.wait(timeout=0.1)
        final_members = _group_members(pgid)
        live_members = _live(final_members)
        if live_members:
            first_failure = first_failure or "GROUP_SURVIVOR"
        if child.returncode != 0:
            first_failure = first_failure or "WORKER_NONZERO"
        status = "SYNTHETIC_PASS" if first_failure is None else "SYNTHETIC_NO_GO"
        receipt = {
            "schema": "g1-r10-synthetic-watchdog-v1", "attemptId": attempt_id,
            "status": status, "firstFailure": first_failure,
            "watchdogPid": os.getpid(), "workerPid": child.pid,
            "workerPgid": pgid, "workerExit": child.returncode,
            "termSent": term_sent, "killSent": kill_sent,
            "membersBeforeSignal": signal_members,
            "liveMembersAfter": live_members,
            "elapsedMs": round((time.monotonic() - started) * 1000),
            "controlMs": round(control_seconds * 1000),
            "cleanupMs": round(cleanup_seconds * 1000),
        }
        _durable_exclusive(receipt_dir / f"{attempt_id}-terminal.json", receipt)
        return receipt
    except BaseException as exc:
        # A distinct terminal is written on unexpected watchdog failure; the
        # operational protocol must still provide an external crash monitor.
        try:
            if _live(_group_members(pgid)):
                _signal_owned_group(pgid, signal.SIGKILL)
                child.wait(timeout=0.1)
        except (OSError, subprocess.TimeoutExpired, WatchdogError):
            pass
        payload = {"schema": "g1-r10-synthetic-watchdog-v1",
                   "attemptId": attempt_id, "status": "SYNTHETIC_NO_GO",
                   "firstFailure": type(exc).__name__,
                   "failureDetail": str(exc)[:200],
                   "watchdogPid": os.getpid(), "workerPid": child.pid,
                   "workerPgid": pgid, "elapsedMs": round((time.monotonic() - started) * 1000)}
        try:
            _durable_exclusive(receipt_dir / f"{attempt_id}-terminal.json", payload)
        except (OSError, WatchdogError):
            pass
        raise


def _synthetic_child(mode, marker):
    if mode == "normal":
        return 0
    if mode not in {"hung-tree", "orphan-tree"}:
        return 2
    grandchild = subprocess.Popen(
        [sys.executable, __file__, "--synthetic-grandchild"],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, close_fds=True,
    )
    Path(marker).write_text(json.dumps({"leader": os.getpid(),
                                        "grandchild": grandchild.pid}))
    if mode == "orphan-tree":
        return 0
    while True:
        time.sleep(1)


def _main(argv):
    # No arbitrary command, PID, sandbox or operational mode is accepted.
    if len(argv) == 2 and argv[1] == "--synthetic-grandchild":
        while True:
            time.sleep(1)
    if len(argv) == 4 and argv[1] == "--synthetic-child":
        return _synthetic_child(argv[2], argv[3])
    if len(argv) == 5 and argv[1] == "--synthetic-watchdog":
        mode, receipt_dir, attempt_id = argv[2:]
        if mode not in {"normal", "hung-tree", "orphan-tree"}:
            return 2
        marker = str(Path(receipt_dir) / f"{attempt_id}-pids.json")
        receipt = supervise_owned_group(
            [sys.executable, __file__, "--synthetic-child", mode, marker],
            receipt_dir, attempt_id,
        )
        return 0 if receipt["status"] == "SYNTHETIC_PASS" else 1
    return 2


if __name__ == "__main__":
    try:
        raise SystemExit(_main(sys.argv))
    except (OSError, ValueError, WatchdogError, subprocess.TimeoutExpired):
        raise SystemExit(1)
