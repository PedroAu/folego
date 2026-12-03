#!/usr/bin/env python3
"""G1 R13 watchdog authority-chain candidate; synthetic processes only.

The R13 verifier accepts only a signed synthetic fixture decision. R9 remains
the last operational candidate and is still fail-closed. This Python source
has no owner-decision parser, sandbox closure or authority to start P1/P1b.
"""

import json
import hashlib
import os
import signal
import stat
import subprocess
import sys
import time
from pathlib import Path


class WatchdogError(RuntimeError):
    pass


def _private_directory(directory):
    info = directory.lstat()
    if not directory.is_dir() or directory.is_symlink() or info.st_uid != os.getuid():
        raise WatchdogError("receipt directory invalid")
    if info.st_mode & 0o077:
        raise WatchdogError("receipt directory not private")


def _durable_exclusive(path, payload):
    directory = path.parent
    _private_directory(directory)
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


def _group_members(pgid, wall_deadline):
    """Return live group members on Darwin; zombies are reported separately."""
    remaining = wall_deadline - time.monotonic()
    if remaining <= 0:
        raise WatchdogError("wall deadline before group sample")
    result = subprocess.run(
        ["/bin/ps", "-axo", "pid=,pgid=,stat="], check=True,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        timeout=min(0.05, remaining),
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


def _signal_owned_group(pgid, sig, wall_deadline):
    # The watchdog never accepts a PID/group from argv or a receipt. It owns
    # the child handle and checks the live group immediately before signalling.
    members = _group_members(pgid, wall_deadline)
    if not members or not all(row["session"] == pgid for row in members):
        raise WatchdogError("owned session identity changed")
    if any(row["pid"] == pgid for row in members) and os.getpgid(pgid) != pgid:
        raise WatchdogError("owned group identity changed")
    os.killpg(pgid, sig)
    return members


def supervise_owned_group(command, receipt_dir, attempt_id,
                          control_seconds=0.5, cleanup_seconds=0.5,
                          synthetic_escape_marker=None, child_fd_token=None,
                          pre_spawn_fields=None, child_env=None,
                          terminal_fields=None, inject_fd_failure=False):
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
    _private_directory(receipt_dir)
    pre_path = receipt_dir / f"{attempt_id}-pre-spawn.json"
    pre_payload = {"schema": "g1-r13-synthetic-pre-spawn-v1",
                   "attemptId": attempt_id, "spawnStarted": False,
                   "watchdogPid": os.getpid(), **(pre_spawn_fields or {})}
    _durable_exclusive(pre_path, pre_payload)
    pre_sha = hashlib.sha256(pre_path.read_bytes()).hexdigest()
    started = time.monotonic()
    first_failure = None
    term_sent = False
    kill_sent = False
    signal_members = []
    control_deadline = started + control_seconds
    cleanup_deadline = control_deadline + cleanup_seconds
    child = None
    pgid = None
    read_fd = write_fd = None
    env = child_env
    if child_fd_token is not None:
        read_fd, write_fd = os.pipe()
        env = {**(child_env or os.environ), "FOLEGO_R13_TOKEN_FD": str(read_fd)}
    try:
        child = subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, close_fds=True, start_new_session=True,
            pass_fds=(read_fd,) if read_fd is not None else (), env=env,
        )
        pgid = child.pid
        if read_fd is not None:
            os.close(read_fd)
            read_fd = None
            token = {**child_fd_token, "preSpawnSha256": pre_sha,
                     "watchdogPid": os.getpid(), "executorPid": child.pid}
            if inject_fd_failure:
                raise WatchdogError("FD_TOKEN_WRITE_INJECTED")
            os.write(write_fd, (json.dumps(token, sort_keys=True) + "\n").encode())
    except BaseException as exc:
        # Popen and FD handoff are inside supervision: a created executor is
        # never abandoned merely because the token write failed.
        survivors = []
        try:
            if child is not None and time.monotonic() < cleanup_deadline:
                survivors = _live(_group_members(pgid, cleanup_deadline))
                if survivors:
                    _signal_owned_group(pgid, signal.SIGTERM, cleanup_deadline)
                    time.sleep(0.03)
                    survivors = _live(_group_members(pgid, cleanup_deadline))
                    if survivors:
                        _signal_owned_group(pgid, signal.SIGKILL, cleanup_deadline)
                child.wait(timeout=max(0.01, cleanup_deadline - time.monotonic()))
                survivors = _live(_group_members(pgid, cleanup_deadline))
        except (OSError, subprocess.TimeoutExpired, WatchdogError):
            survivors = [{"state": "CLEANUP_UNPROVEN"}]
            try:
                if child is not None and time.monotonic() < cleanup_deadline:
                    child.wait(timeout=max(0.01, cleanup_deadline - time.monotonic()))
                    survivors = _live(_group_members(pgid, cleanup_deadline))
            except (OSError, subprocess.TimeoutExpired, WatchdogError):
                pass
        payload = {"schema": "g1-r13-synthetic-watchdog-v1",
                   "attemptId": attempt_id, "status": "INDETERMINATE",
                   "firstFailure": "FD_TOKEN_WRITE_FAILED" if child is not None
                   else "EXECUTOR_SPAWN_FAILED",
                   "failureDetail": str(exc)[:200],
                   "watchdogPid": os.getpid(), "workerPid": pgid,
                   "workerPgid": pgid, "preSpawnSha256": pre_sha,
                   "liveMembersAfter": survivors,
                   **(terminal_fields or {})}
        try:
            _durable_exclusive(receipt_dir / f"{attempt_id}-terminal.json", payload)
        except (OSError, WatchdogError):
            pass
        raise
    finally:
        if read_fd is not None:
            os.close(read_fd)
        if write_fd is not None:
            os.close(write_fd)
    try:
        if os.getpgid(pgid) != pgid:
            raise WatchdogError("child did not lead its group")
        while time.monotonic() < control_deadline:
            if child.poll() is not None:
                break
            time.sleep(0.01)
        members = _group_members(pgid, cleanup_deadline)
        if child.poll() is None or _live(members):
            first_failure = "CONTROL_DEADLINE_OR_GROUP_SURVIVOR"
            if _live(members):
                signal_members = _signal_owned_group(pgid, signal.SIGTERM,
                                                      cleanup_deadline)
                term_sent = True
            # Reserve time for KILL, reaping, a final sample and fsync. The
            # TERM grace is deliberately shorter than the cleanup window.
            term_grace_deadline = min(cleanup_deadline - 0.20,
                                      time.monotonic() + 0.12)
            while time.monotonic() < term_grace_deadline:
                if child.poll() is not None and not _live(_group_members(pgid,
                                                              cleanup_deadline)):
                    break
                time.sleep(0.01)
            if time.monotonic() < cleanup_deadline - 0.10 and (
                    child.poll() is None or _live(_group_members(pgid,
                                                        cleanup_deadline))):
                if _live(_group_members(pgid, cleanup_deadline)):
                    _signal_owned_group(pgid, signal.SIGKILL,
                                        cleanup_deadline)
                    kill_sent = True
        try:
            child.wait(timeout=max(0.01, cleanup_deadline - time.monotonic() - 0.05))
        except subprocess.TimeoutExpired:
            first_failure = first_failure or "WORKER_REAP_TIMEOUT"
            if time.monotonic() < cleanup_deadline and _live(
                    _group_members(pgid, cleanup_deadline)):
                _signal_owned_group(pgid, signal.SIGKILL,
                                    cleanup_deadline)
                kill_sent = True
                child.wait(timeout=0.1)
        final_members = _group_members(pgid, cleanup_deadline)
        live_members = _live(final_members)
        escaped_pid = None
        if synthetic_escape_marker is not None:
            marker = Path(synthetic_escape_marker)
            if marker.exists():
                fixture = json.loads(marker.read_text())
                escaped_pid = fixture.get("grandchild")
                if isinstance(escaped_pid, int) and escaped_pid > 1:
                    try:
                        if os.getsid(escaped_pid) == escaped_pid:
                            # Only the fixed synthetic grandchild mode writes
                            # this fixture marker. This is not a general tree
                            # containment or production process-identity proof.
                            os.kill(escaped_pid, signal.SIGKILL)
                            first_failure = first_failure or "ESCAPED_SESSION"
                    except ProcessLookupError:
                        pass
        if live_members:
            first_failure = first_failure or "GROUP_SURVIVOR"
        if child.returncode != 0:
            first_failure = first_failure or "WORKER_NONZERO"
        status = "SYNTHETIC_PASS" if first_failure is None else "SYNTHETIC_NO_GO"
        receipt = {
            "schema": "g1-r13-synthetic-watchdog-v1", "attemptId": attempt_id,
            "status": status, "firstFailure": first_failure,
            "watchdogPid": os.getpid(), "workerPid": child.pid,
            "workerPgid": pgid, "workerExit": child.returncode,
            "termSent": term_sent, "killSent": kill_sent,
            "membersBeforeSignal": signal_members,
            "liveMembersAfter": live_members,
            "escapedFixturePid": escaped_pid,
            "preSpawnSha256": pre_sha,
            "elapsedMs": round((time.monotonic() - started) * 1000),
            "controlMs": round(control_seconds * 1000),
            "cleanupMs": round(cleanup_seconds * 1000),
            **(terminal_fields or {}),
        }
        _durable_exclusive(receipt_dir / f"{attempt_id}-terminal.json", receipt)
        return receipt
    except BaseException as exc:
        # A distinct terminal is written on unexpected watchdog failure; the
        # operational protocol must still provide an external crash monitor.
        try:
            if time.monotonic() < cleanup_deadline and _live(
                    _group_members(pgid, cleanup_deadline)):
                _signal_owned_group(pgid, signal.SIGKILL,
                                    cleanup_deadline)
                child.wait(timeout=0.1)
        except (OSError, subprocess.TimeoutExpired, WatchdogError):
            pass
        payload = {"schema": "g1-r13-synthetic-watchdog-v1",
                   "attemptId": attempt_id, "status": "INDETERMINATE",
                   "firstFailure": type(exc).__name__,
                   "failureDetail": str(exc)[:200],
                   "watchdogPid": os.getpid(), "workerPid": child.pid,
                   "workerPgid": pgid, "elapsedMs": round((time.monotonic() - started) * 1000)}
        try:
            _durable_exclusive(receipt_dir / f"{attempt_id}-terminal.json", payload)
        except (OSError, WatchdogError):
            pass
        raise


def _synthetic_executor(mode, marker):
    # The executor is the watchdog-created session/group leader. Its
    # supervisor is deliberately NOT detached, matching the proposed R11
    # topology. The real R9 executor still has detached=True and is blocked.
    supervisor = subprocess.Popen(
        [sys.executable, __file__, "--synthetic-supervisor", mode, marker],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, close_fds=True, start_new_session=False,
    )
    return supervisor.wait()


def _synthetic_supervisor(mode, marker, executor_pid=None):
    if mode == "normal":
        return 0
    if mode not in {"hung-tree", "orphan-tree", "term-resistant", "escaped-tree"}:
        return 2
    resistant = mode == "term-resistant"
    if resistant:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
    grandchild = subprocess.Popen(
        [sys.executable, __file__, "--synthetic-grandchild",
         "resistant" if resistant else "normal"],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, close_fds=True,
        start_new_session=mode == "escaped-tree",
    )
    Path(marker).write_text(json.dumps({"executor": executor_pid or os.getppid(),
                                        "supervisor": os.getppid() if executor_pid else os.getpid(),
                                        "fixture": os.getpid(),
                                        "grandchild": grandchild.pid,
                                        "supervisorPgid": os.getpgid(0),
                                        "supervisorSession": os.getsid(0)}))
    if mode in {"orphan-tree", "escaped-tree"}:
        return 0
    while True:
        time.sleep(1)


def _read_control_frame(fd):
    data = bytearray()
    while len(data) < 4096:
        byte = os.read(fd, 1)
        if byte == b"\n":
            break
        if not byte:
            raise WatchdogError("verifier control frame missing")
        data.extend(byte)
    if not data or len(data) >= 4096:
        raise WatchdogError("verifier control frame invalid")
    return json.loads(data)


def _sha_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        while True:
            block = stream.read(1024 * 1024)
            if not block:
                break
            digest.update(block)
    return digest.hexdigest()


def _synthetic_chain(mode, receipt_dir, attempt_id):
    guard = Path(__file__).resolve().parent
    executor = guard / "g1-authority-executor-r13.mjs"
    supervisor = guard / "g1-supervisor-r13.mjs"
    frame = _read_control_frame(3)
    expected = {"kind", "mode", "attemptId", "receiptDir", "decisionSha256",
                "watchdogSha256", "executorSha256", "supervisorSha256",
                "verifierPid", "nonce", "nodePath",
                "verifierArmedSha256", "t0WallMs"}
    if set(frame) != expected or frame.get("kind") != "G1_R13_VERIFIER_FRAME" \
            or frame.get("mode") != mode or frame.get("attemptId") != attempt_id \
            or frame.get("receiptDir") != receipt_dir \
            or frame.get("verifierPid") != os.getppid() \
            or mode not in {"normal", "hung-tree", "term-resistant",
                            "escaped-tree", "watchdog-crash", "token-write-fail",
                            "fd5-hash-mismatch"} \
            or not all(isinstance(frame.get(key), str) and len(frame[key]) == 64
                       for key in ("decisionSha256", "watchdogSha256",
                                   "executorSha256", "supervisorSha256", "nonce",
                                   "verifierArmedSha256")) \
            or _sha_file(__file__) != frame["watchdogSha256"] \
            or _sha_file(executor) != frame["executorSha256"] \
            or _sha_file(supervisor) != frame["supervisorSha256"] \
            or not Path(frame["nodePath"]).is_absolute() \
            or Path(frame["nodePath"]).resolve() != Path(frame["nodePath"]):
        raise WatchdogError("R13 verifier frame/source mismatch")
    directory = Path(receipt_dir)
    _private_directory(directory)
    armed_path = directory / "verifier-armed.json"
    armed_info = armed_path.lstat()
    if armed_path.resolve() != armed_path or not stat.S_ISREG(armed_info.st_mode) \
            or armed_info.st_uid != os.getuid() \
            or stat.S_IMODE(armed_info.st_mode) != 0o600 \
            or armed_info.st_size > 16384:
        raise WatchdogError("R13 verifier ARMED metadata invalid")
    armed_bytes = armed_path.read_bytes()
    armed = json.loads(armed_bytes)
    if hashlib.sha256(armed_bytes).hexdigest() != frame["verifierArmedSha256"] \
            or armed.get("schema") != "g1-r13-verifier-armed-v1" \
            or armed.get("state") != "ARMED" \
            or armed.get("spawnStarted") is not False \
            or armed.get("verifierPid") != frame["verifierPid"] \
            or armed.get("decisionSha256") != frame["decisionSha256"] \
            or armed.get("nonce") != frame["nonce"] \
            or armed.get("mode") != mode \
            or armed.get("t0WallMs") != frame["t0WallMs"] \
            or armed.get("controlMs") != 500 \
            or armed.get("cleanupMs") != 500:
        raise WatchdogError("R13 verifier ARMED link invalid")
    elapsed_ms = int(time.time() * 1000) - frame["t0WallMs"]
    if elapsed_ms < 0 or elapsed_ms >= 400:
        raise WatchdogError("R13 t0 control budget exhausted")
    remaining_control = (500 - elapsed_ms) / 1000
    if mode == "watchdog-crash":
        _durable_exclusive(directory / "chain-pre-spawn.json",
                           {"schema": "g1-r13-synthetic-pre-spawn-v1",
                            "attemptId": "chain", "spawnStarted": False,
                            "watchdogPid": os.getpid(), "mode": mode,
                            "decisionSha256": frame["decisionSha256"],
                            "verifierArmedSha256": frame["verifierArmedSha256"]})
        os._exit(71)  # Synthetic abrupt death before executor creation.
    marker = str(Path(receipt_dir) / f"{attempt_id}-pids.json")
    receipt = supervise_owned_group(
        [frame["nodePath"], str(executor), "--synthetic", mode,
         marker, receipt_dir], receipt_dir, attempt_id,
        control_seconds=remaining_control, cleanup_seconds=0.5,
        synthetic_escape_marker=marker if mode == "escaped-tree" else None,
        child_fd_token={"kind": "G1_R13_WATCHDOG_TOKEN",
                        "decisionSha256": frame["decisionSha256"],
                        "nonce": frame["nonce"], "mode": mode,
                        "supervisorSha256": frame["supervisorSha256"],
                        "verifierArmedSha256": frame["verifierArmedSha256"]},
        pre_spawn_fields={"decisionSha256": frame["decisionSha256"],
                          "verifierPid": frame["verifierPid"],
                          "nonce": frame["nonce"], "mode": mode,
                          "watchdogSha256": frame["watchdogSha256"],
                          "executorSha256": frame["executorSha256"],
                          "supervisorSha256": frame["supervisorSha256"],
                          "verifierArmedSha256": frame["verifierArmedSha256"]},
        terminal_fields={"decisionSha256": frame["decisionSha256"],
                         "nonce": frame["nonce"], "mode": mode,
                         "verifierArmedSha256": frame["verifierArmedSha256"]},
        inject_fd_failure=mode == "token-write-fail",
    )
    return 0 if receipt["status"] == "SYNTHETIC_PASS" else 1


def _main(argv):
    # No arbitrary command, PID, sandbox or operational mode is accepted.
    if len(argv) == 3 and argv[1] == "--synthetic-grandchild":
        if argv[2] == "resistant":
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
        elif argv[2] != "normal":
            return 2
        while True:
            time.sleep(1)
    if len(argv) == 4 and argv[1] == "--synthetic-child":
        return 2
    if len(argv) == 4 and argv[1] == "--synthetic-executor":
        return _synthetic_executor(argv[2], argv[3])
    if len(argv) == 4 and argv[1] == "--synthetic-supervisor":
        return _synthetic_supervisor(argv[2], argv[3])
    if len(argv) == 5 and argv[1] == "--fixture-child":
        if not argv[4].isdigit():
            return 2
        return _synthetic_supervisor(argv[2], argv[3], int(argv[4]))
    if len(argv) == 5 and argv[1] == "--synthetic-chain":
        return _synthetic_chain(argv[2], argv[3], argv[4])
    if len(argv) == 5 and argv[1] == "--synthetic-watchdog":
        mode, receipt_dir, attempt_id = argv[2:]
        if mode not in {"normal", "hung-tree", "orphan-tree",
                        "term-resistant", "escaped-tree"}:
            return 2
        marker = str(Path(receipt_dir) / f"{attempt_id}-pids.json")
        receipt = supervise_owned_group(
            [sys.executable, __file__, "--synthetic-executor", mode, marker],
            receipt_dir, attempt_id,
            synthetic_escape_marker=marker if mode == "escaped-tree" else None,
        )
        return 0 if receipt["status"] == "SYNTHETIC_PASS" else 1
    return 2


if __name__ == "__main__":
    try:
        raise SystemExit(_main(sys.argv))
    except (OSError, ValueError, WatchdogError, subprocess.TimeoutExpired):
        raise SystemExit(1)
