"""Bounded R7 P0 process-group watchdog candidate.

The caller must be an independently authenticated launcher. This module does
not authorize P0 copying. It starts one worker, owns its process group, and
commits a terminal observation before returning. A process which calls setsid
or joins another group is outside this candidate's proved boundary.
"""

import json
import hashlib
import os
import signal
import stat
import subprocess
import time
from pathlib import Path


START_NAME = 'p0-watchdog-start.json'
PASS_NAME = 'p0-watchdog-pass.json'
FAIL_NAME = 'p0-watchdog-no-go.json'
WORKER_NAME = 'p0-watchdog-worker.json'
WORKER_TERMINAL = 'p0-terminal.json'
MANIFEST_NAMES = ('source-allowed-before.json', 'dependency-before.json',
                  'copy-before.json', 'source-allowed-after.json',
                  'dependency-after.json')
MAX_RECEIPT_BYTES = 64 * 1024
TERMINAL_RESERVE = 64 * 1024
PASS_SCHEMA = 'folego-h5-g0-r7-p0-manifest-v1'
PASS_STATUS = 'P0_COPY_CANDIDATE_QA_REQUIRED'
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


class WatchdogError(RuntimeError):
    pass


def _write_exclusive(directory_fd, name, data):
    raw = (json.dumps(data, sort_keys=True, separators=(',', ':')) + '\n').encode()
    if len(raw) > MAX_RECEIPT_BYTES:
        raise WatchdogError('receipt too large')
    fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                 0o600, dir_fd=directory_fd)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or \
                stat.S_IMODE(info.st_mode) != 0o600:
            raise WatchdogError('receipt mode or owner mismatch')
        view = memoryview(raw)
        while view:
            written = os.write(fd, view)
            if written <= 0:
                raise WatchdogError('short receipt write')
            view = view[written:]
        os.fsync(fd)
    finally:
        os.close(fd)
    os.fsync(directory_fd)


def _read_terminal(directory_fd, attempt_id, cap_bytes):
    fd = os.open(WORKER_TERMINAL, os.O_RDONLY | os.O_NOFOLLOW,
                 dir_fd=directory_fd)
    try:
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode) or before.st_uid != os.getuid() or \
                stat.S_IMODE(before.st_mode) != 0o600 or \
                before.st_size < 2 or before.st_size > MAX_RECEIPT_BYTES:
            raise WatchdogError('worker terminal type, owner, mode or size')
        raw = os.read(fd, before.st_size + 1)
        after = os.fstat(fd)
        if len(raw) != before.st_size or \
                (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != \
                (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
            raise WatchdogError('worker terminal changed while read')
    finally:
        os.close(fd)
    try:
        row = json.loads(raw)
    except (UnicodeDecodeError, ValueError) as error:
        raise WatchdogError('worker terminal JSON invalid') from error
    if not isinstance(row, dict) or row.get('schema') != PASS_SCHEMA or \
            row.get('attemptId') != attempt_id or row.get('status') != PASS_STATUS or \
            row.get('zeroRetry') is not True or \
            type(row.get('chargedBytes')) is not int or \
            not 0 <= row['chargedBytes'] <= cap_bytes - TERMINAL_RESERVE or \
            not isinstance(row.get('manifestReceiptSha256'), dict) or \
            set(row['manifestReceiptSha256']) != set(MANIFEST_NAMES):
        raise WatchdogError('worker terminal schema or budget mismatch')
    for name in MANIFEST_NAMES:
        expected = row['manifestReceiptSha256'][name]
        if not isinstance(expected, str) or len(expected) != 64 or \
                set(expected) - set('0123456789abcdef'):
            raise WatchdogError('manifest digest malformed')
        receipt_fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW,
                             dir_fd=directory_fd)
        try:
            info = os.fstat(receipt_fd)
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or \
                    stat.S_IMODE(info.st_mode) != 0o600 or \
                    info.st_size < 2 or info.st_size > 32 * 1024 * 1024:
                raise WatchdogError('manifest receipt type, owner, mode or size')
            raw_receipt = os.read(receipt_fd, info.st_size + 1)
            if len(raw_receipt) != info.st_size or \
                    hashlib.sha256(raw_receipt).hexdigest() != expected:
                raise WatchdogError('manifest receipt digest mismatch')
            manifest = json.loads(raw_receipt)
            if not isinstance(manifest, dict) or manifest.get('schema') != PASS_SCHEMA or \
                    manifest.get('attemptId') != attempt_id or \
                    not isinstance(manifest.get('items'), list):
                raise WatchdogError('manifest receipt schema mismatch')
        finally:
            os.close(receipt_fd)
    return row


def _group_exists(pgid):
    try:
        os.killpg(pgid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def _signal_group(pgid, sig):
    if pgid <= 1 or pgid == os.getpgrp():
        raise WatchdogError('unsafe process-group target')
    try:
        os.killpg(pgid, sig)
    except ProcessLookupError:
        pass


def _wait_group_absent(pgid, until):
    while time.monotonic() < until:
        if not _group_exists(pgid):
            return True
        time.sleep(min(0.025, max(0, until - time.monotonic())))
    return not _group_exists(pgid)


def _reserve_evidence(parent, name):
    if not isinstance(name, str) or not name or name in ('.', '..') or \
            '/' in name or '\\' in name:
        raise WatchdogError('invalid evidence leaf')
    parent = Path(parent)
    if not parent.is_absolute() or str(parent) != os.path.normpath(str(parent)):
        raise WatchdogError('noncanonical evidence parent')
    parent_fd = os.open(parent, DIR_FLAGS)
    try:
        parent_info = os.fstat(parent_fd)
        if parent_info.st_uid != os.getuid() or \
                stat.S_IMODE(parent_info.st_mode) & 0o022:
            raise WatchdogError('evidence parent not owner-controlled')
        os.mkdir(name, 0o700, dir_fd=parent_fd)
        os.fsync(parent_fd)
        directory_fd = os.open(name, DIR_FLAGS, dir_fd=parent_fd)
        info = os.fstat(directory_fd)
        if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700 or \
                info.st_dev != parent_info.st_dev:
            os.close(directory_fd)
            raise WatchdogError('evidence directory not private')
        return directory_fd, parent / name
    finally:
        os.close(parent_fd)


def supervise(worker_argv, evidence_parent, evidence_leaf, attempt_id,
              preparation_seconds, cleanup_seconds, cap_bytes, *, worker_env=None):
    """Supervise a synthetic or future authenticated P0 worker.

    The caller must launch this function in a process independent of the
    request/owner-verification process. The function is intentionally not
    exposed by the P0 copier entrypoint while signed authority is absent.
    """
    if not isinstance(worker_argv, (list, tuple)) or not worker_argv or \
            any(not isinstance(arg, str) or not arg for arg in worker_argv):
        raise WatchdogError('worker argv invalid')
    if not isinstance(attempt_id, str) or not attempt_id or len(attempt_id) > 128 or \
            any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_' for c in attempt_id):
        raise WatchdogError('attempt ID invalid')
    if not 0 < preparation_seconds <= 30 * 60 or \
            not 0 < cleanup_seconds <= 5 * 60 or \
            not isinstance(cap_bytes, int) or cap_bytes < TERMINAL_RESERVE:
        raise WatchdogError('budget invalid')
    started = time.monotonic()
    prep_deadline = started + preparation_seconds
    final_deadline = prep_deadline + cleanup_seconds
    evidence_fd, evidence_path = _reserve_evidence(evidence_parent, evidence_leaf)
    child = None
    pgid = None
    failure = None
    group_absent = False
    try:
        _write_exclusive(evidence_fd, START_NAME, {
            'schema': 'folego-h5-g0-r7-p0-watchdog-start-v2',
            'attemptId': attempt_id, 'zeroRetry': True,
            'preparationSeconds': preparation_seconds,
            'cleanupSeconds': cleanup_seconds, 'capBytes': cap_bytes})
        if time.monotonic() >= prep_deadline:
            raise WatchdogError('preparation expired before spawn')
        child = subprocess.Popen(worker_argv, shell=False, start_new_session=True,
                                 env=worker_env, close_fds=True)
        pgid = child.pid
        if pgid <= 1 or pgid == os.getpgrp() or os.getpgid(child.pid) != pgid:
            raise WatchdogError('worker group not owned')
        _write_exclusive(evidence_fd, WORKER_NAME, {
            'schema': 'folego-h5-g0-r7-p0-watchdog-worker-v2',
            'attemptId': attempt_id, 'workerPid': child.pid,
            'workerPgid': pgid, 'zeroRetry': True})
        while time.monotonic() < prep_deadline:
            code = child.poll()
            if code is not None:
                if code != 0:
                    raise WatchdogError('worker exited nonzero')
                _read_terminal(evidence_fd, attempt_id, cap_bytes)
                group_absent = _wait_group_absent(pgid,
                    min(prep_deadline, time.monotonic() + 0.25))
                if not group_absent:
                    raise WatchdogError('worker descendants remain after exit')
                _write_exclusive(evidence_fd, PASS_NAME, {
                    'schema': 'folego-h5-g0-r7-p0-watchdog-pass-v2',
                    'attemptId': attempt_id, 'status': 'SOURCE_COPY_CANDIDATE_QA_REQUIRED',
                    'workerExitCode': code, 'groupAbsent': True,
                    'zeroRetry': True, 'elapsedSeconds': time.monotonic() - started})
                return {'status': 'SOURCE_COPY_CANDIDATE_QA_REQUIRED',
                        'evidence': str(evidence_path)}
            time.sleep(min(0.025, max(0, prep_deadline - time.monotonic())))
        raise WatchdogError('preparation deadline reached')
    except BaseException as error:
        failure = str(error)[:300]
        raise
    finally:
        if failure is not None:
            cleanup_until = min(final_deadline, time.monotonic() + cleanup_seconds)
            if pgid is not None:
                try:
                    _signal_group(pgid, signal.SIGTERM)
                    group_absent = _wait_group_absent(pgid,
                        min(cleanup_until, time.monotonic() + 0.2))
                    if not group_absent:
                        _signal_group(pgid, signal.SIGKILL)
                except BaseException:
                    group_absent = False
            if child is not None:
                try:
                    child.wait(timeout=max(0.0, min(0.2, cleanup_until - time.monotonic())))
                except (subprocess.TimeoutExpired, OSError):
                    pass
            if pgid is not None:
                group_absent = _wait_group_absent(pgid,
                    max(time.monotonic(), cleanup_until - 0.1))
            try:
                _write_exclusive(evidence_fd, FAIL_NAME, {
                    'schema': 'folego-h5-g0-r7-p0-watchdog-no-go-v2',
                    'attemptId': attempt_id, 'status': 'NO_GO',
                    'firstFailure': failure, 'workerExitCode': child.poll() if child else None,
                    'groupAbsent': group_absent, 'zeroRetry': True,
                    'elapsedSeconds': time.monotonic() - started})
            except BaseException:
                # The caller must treat missing terminal evidence as NO_GO.
                pass
        os.close(evidence_fd)
