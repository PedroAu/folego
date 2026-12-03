#!/usr/bin/env python3
"""Independent one-attempt watchdog for the R7 allowlist copy worker.

The acceptance limits are measured PASS predicates, not a filesystem quota or
an uninterruptible-I/O deadline guarantee. A missing terminal is NO-GO until
independently reconciled. This source is not an operational approval by itself.
"""

import hashlib
import json
import os
import signal
import stat
import subprocess
import sys
import time
from pathlib import Path


SOURCE = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
EVIDENCE = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-authorized-20261202-01'
SCOPE = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope'
ROOT = SOURCE.parent / '.folego-h5-g0-r7-20261202-01'
ATTEMPT = EVIDENCE / 'copy-attempt-20261202-01'
WORKER = EVIDENCE / 'copy_r7_once.py'
WORKER_SHA = 'cf5c3d69afbc828f11d5c820b158db7ed94ee1b86d47ec35f7675d0543cfb615'
MANIFEST_SHA = {
    'copy-allowlist-r7.json': '6cc2c72bf7508f6fec8cd242c5fbda7d39945e08b7336de8d13c91b1e8be6178',
    'dependency-allowlist-r7.json': '8db7c78098e5baa058f6ca6d19f8838ac0d25ca20182fb27be2ed5398cfd89eb',
    'setup-outputs-r7.json': 'eee47c586e25067b018ccb9c0d0fb674844c7cd21ce26f57d35ba43084522731',
}
CAP_BYTES = 2 * 1024 ** 3
MIN_FREE_BYTES = 6 * 1024 ** 3
PREP_NS = 30 * 60 * 1_000_000_000
TOTAL_NS = 35 * 60 * 1_000_000_000
TERMINAL_RESERVE_BYTES = 64 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fsync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write_once(path, obj):
    data = json.dumps(obj, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        view = memoryview(data)
        while view:
            n = os.write(fd, view)
            if n <= 0:
                raise OSError('short receipt write')
            view = view[n:]
        os.fsync(fd)
    finally:
        os.close(fd)
    fsync_dir(path.parent)
    if path.read_bytes() != data or stat.S_IMODE(path.lstat().st_mode) != 0o600:
        raise OSError('receipt readback/mode mismatch')
    return digest(data)


def authority_hashes():
    if WORKER.resolve(strict=True) != WORKER or digest(WORKER.read_bytes()) != WORKER_SHA:
        raise RuntimeError('copier source hash/path differs from reviewed binding')
    found = {}
    for name, expected in MANIFEST_SHA.items():
        path = SCOPE / name
        if path.resolve(strict=True) != path:
            raise RuntimeError('manifest alias: ' + name)
        found[name] = digest(path.read_bytes())
        if found[name] != expected:
            raise RuntimeError('unapproved manifest bytes: ' + name)
    return found


def free_bytes(path):
    v = os.statvfs(path)
    return v.f_bavail * v.f_frsize


def allocated_bytes(path):
    if not path.exists() and not path.is_symlink():
        return 0
    top = path.lstat()
    if not stat.S_ISDIR(top.st_mode) or path.is_symlink() or stat.S_IMODE(top.st_mode) != 0o700:
        raise RuntimeError('allocation root type/mode/alias mismatch: ' + str(path))
    total = 0
    for base, dirs, files in os.walk(path, followlinks=False):
        total += os.lstat(base).st_blocks * 512
        for name in dirs[:]:
            p = Path(base) / name
            if p.is_symlink():
                dirs.remove(name)
                files.append(name)
        for name in files:
            total += os.lstat(Path(base) / name).st_blocks * 512
    return total


def group_empty(pgid):
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return True
    except PermissionError:
        return False
    return False


def stop_group(proc, cleanup_deadline_ns):
    observations = []
    if proc is None:
        return observations, True
    pgid = proc.pid
    for sig in (signal.SIGTERM, signal.SIGKILL):
        if group_empty(pgid):
            break
        try:
            os.killpg(pgid, sig)
            observations.append(signal.Signals(sig).name)
        except ProcessLookupError:
            observations.append('GROUP_ALREADY_EMPTY')
            break
        remaining = max(0, (cleanup_deadline_ns - time.monotonic_ns()) / 1e9)
        if remaining == 0:
            break
        try:
            proc.wait(timeout=min(remaining, 5 if sig == signal.SIGTERM else remaining))
        except subprocess.TimeoutExpired:
            observations.append('WAIT_TIMEOUT')
    try:
        proc.wait(timeout=max(0, (cleanup_deadline_ns - time.monotonic_ns()) / 1e9))
    except subprocess.TimeoutExpired:
        observations.append('REAP_TIMEOUT')
    return observations, proc.poll() is not None and group_empty(pgid)


def watch_child(proc, t0):
    prep_deadline = t0 + PREP_NS
    remaining = max(0, (prep_deadline - time.monotonic_ns()) / 1e9)
    if remaining == 0:
        observations, cleaned = stop_group(proc, t0 + TOTAL_NS)
        return None, 'PREP_DEADLINE_BEFORE_WAIT', observations, cleaned
    try:
        exit_code = proc.wait(timeout=remaining)
        return exit_code, None, [], group_empty(proc.pid)
    except subprocess.TimeoutExpired:
        observations, cleaned = stop_group(proc, t0 + TOTAL_NS)
        return proc.poll(), 'PREP_DEADLINE_EXCEEDED', observations, cleaned


def validate_worker_result(armed_sha):
    path = ATTEMPT / 'worker-result.json'
    if not path.is_file() or path.is_symlink():
        raise RuntimeError('worker result missing/aliased')
    data = path.read_bytes()
    result = json.loads(data)
    if result.get('schema') != 'folego-r7-copy-worker-result-v2' or result.get('status') != 'COPY_READY_FOR_INDEPENDENT_QA' or result.get('armedSha256') != armed_sha or result.get('copyRoot') != str(ROOT):
        raise RuntimeError('invalid worker result binding')
    if result.get('fileCount') != 132 + 46809 + 3 or not result.get('sourceBeforeSha256') or result.get('sourceBeforeSha256') != result.get('sourceAfterSha256'):
        raise RuntimeError('worker count or source equality mismatch')
    for name, field in (('source-before.json', 'sourceBeforeSha256'), ('source-after.json', 'sourceAfterSha256'), ('copy-before.json', 'copyBeforeSha256')):
        receipt = ATTEMPT / name
        if receipt.is_symlink() or digest(receipt.read_bytes()) != result[field]:
            raise RuntimeError('worker receipt hash mismatch: ' + name)
    return digest(data), result


def main():
    if sys.argv[1:] != ['--execute']:
        raise RuntimeError('only --execute is supported')
    t0 = time.monotonic_ns()
    reserved = False
    armed_sha = None
    proc = None
    logfd = None
    first_failure = None
    cleanup = []
    cleaned = False
    worker_exit = None
    result_sha = None
    free_at_armed = None
    observed_free_delta = None
    try:
        approved_hashes = authority_hashes()
        if ATTEMPT.exists() or ATTEMPT.is_symlink():
            raise RuntimeError('attempt already exists; zero retry')
        if EVIDENCE.resolve(strict=True) != EVIDENCE or SOURCE.resolve(strict=True) != SOURCE or ROOT.parent.resolve(strict=True) != ROOT.parent:
            raise RuntimeError('path ancestor alias')
        ATTEMPT.mkdir(mode=0o700)
        reserved = True
        fsync_dir(ATTEMPT.parent)
        if stat.S_IMODE(ATTEMPT.lstat().st_mode) != 0o700:
            raise RuntimeError('attempt directory mode mismatch')
        armed_sha = write_once(ATTEMPT / 'armed.json', {
            'schema': 'folego-r7-copy-armed-v2', 'attemptId': '20261202-01',
            't0MonotonicNs': str(t0), 'sourceRoot': str(SOURCE), 'copyRoot': str(ROOT),
            'firstPartyManifestSha256': approved_hashes['copy-allowlist-r7.json'],
            'dependencyManifestSha256': approved_hashes['dependency-allowlist-r7.json'],
            'setupManifestSha256': approved_hashes['setup-outputs-r7.json'],
            'copierSha256': WORKER_SHA, 'acceptanceCapBytes': CAP_BYTES,
            'measuredCapBytes': CAP_BYTES, 'physicalQuotaProved': False,
            'preparationLimitNs': PREP_NS, 'totalLimitNs': TOTAL_NS,
            'spawnStarted': False,
        })
        if ROOT.exists() or ROOT.is_symlink():
            raise RuntimeError('copy root already exists')
        free_at_armed = free_bytes(ROOT.parent)
        if free_at_armed < MIN_FREE_BYTES:
            raise RuntimeError('free space below 6 GiB')
        if os.stat(ROOT.parent).st_dev != os.stat(SOURCE).st_dev:
            raise RuntimeError('cross-device copy')
        home = ATTEMPT / 'home'
        tmp = ATTEMPT / 'tmp'
        home.mkdir(mode=0o700)
        tmp.mkdir(mode=0o700)
        for p in (home, tmp):
            if stat.S_IMODE(p.lstat().st_mode) != 0o700:
                raise RuntimeError('private environment directory mode mismatch')
        env = {
            'PATH': '/usr/bin:/bin', 'HOME': str(home), 'TMPDIR': str(tmp),
            'PYTHONDONTWRITEBYTECODE': '1', 'FOLEGO_R7_EXPECTED_COPIER_SHA256': WORKER_SHA,
            'FOLEGO_R7_ARMED_SHA256': armed_sha,
        }
        logfd = os.open(ATTEMPT / 'worker.log', os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        proc = subprocess.Popen([sys.executable, str(WORKER), '--worker'], cwd=EVIDENCE,
                                env=env, stdin=subprocess.DEVNULL, stdout=logfd, stderr=subprocess.STDOUT,
                                start_new_session=True, close_fds=True)
        worker_exit, first_failure, cleanup, cleaned = watch_child(proc, t0)
        if first_failure is None and worker_exit != 0:
            first_failure = f'worker exit {worker_exit}'
        if first_failure is None and not cleaned:
            first_failure = 'worker group not empty'
        if first_failure is None:
            result_sha, result = validate_worker_result(armed_sha)
            if result['buildExecuted'] is not False:
                raise RuntimeError('worker claimed build execution')
            allocated = allocated_bytes(ROOT) + allocated_bytes(ATTEMPT)
            observed_free_delta = max(0, free_at_armed - free_bytes(ROOT.parent))
            if max(allocated, observed_free_delta) > CAP_BYTES - TERMINAL_RESERVE_BYTES:
                raise RuntimeError('measured allocation/free-space delta exceeds 2 GiB less terminal reserve')
            if time.monotonic_ns() - t0 > TOTAL_NS:
                raise RuntimeError('total 35-minute deadline exceeded')
    except BaseException as exc:
        if first_failure is None:
            first_failure = type(exc).__name__ + ': ' + str(exc)
        if proc is not None and not cleaned:
            cleanup, cleaned = stop_group(proc, t0 + TOTAL_NS)
    finally:
        if logfd is not None:
            try:
                os.fsync(logfd)
            except BaseException as exc:
                if first_failure is None:
                    first_failure = 'worker log fsync failed: ' + type(exc).__name__ + ': ' + str(exc)
            finally:
                os.close(logfd)
        if reserved:
            try:
                measured_allocation = allocated_bytes(ROOT) + allocated_bytes(ATTEMPT)
                measurement_error = None
            except BaseException as exc:
                measured_allocation = None
                measurement_error = type(exc).__name__ + ': ' + str(exc)
                if first_failure is None:
                    first_failure = 'allocation measurement failed: ' + measurement_error
            final = {
                'schema': 'folego-r7-copy-supervisor-terminal-v2',
                'status': 'COPY_READY_FOR_INDEPENDENT_QA' if first_failure is None and cleaned else 'EXPLICIT_NO_GO',
                'armedSha256': armed_sha, 'workerSourceSha256': WORKER_SHA,
                'workerExit': worker_exit, 'workerPidPgid': proc.pid if proc else None,
                'cleanupSignals': cleanup, 'groupEmptyAndReaped': cleaned,
                'firstFailure': first_failure, 'workerResultSha256': result_sha,
                'allocatedBytesObserved': measured_allocation,
                'freeAtArmedBytes': free_at_armed,
                'observedFreeDeltaBytes': observed_free_delta,
                'terminalReserveBytes': TERMINAL_RESERVE_BYTES,
                'measuredCapBytes': CAP_BYTES,
                'physicalQuotaProved': False,
                'measurementError': measurement_error,
                'elapsedNs': str(time.monotonic_ns() - t0), 'buildExecuted': False,
            }
            name = 'terminal.json' if armed_sha else 'prearm-failure.json'
            try:
                write_once(ATTEMPT / name, final)
            except BaseException as exc:
                print('terminal write failed; independent reconciliation required: ' + str(exc), file=sys.stderr)
                raise
    if first_failure is not None or not cleaned:
        raise RuntimeError(first_failure or 'cleanup incomplete')
    print('COPY_READY_FOR_INDEPENDENT_QA; no build executed')


if __name__ == '__main__':
    try:
        main()
    except BaseException as exc:
        print(type(exc).__name__ + ': ' + str(exc), file=sys.stderr)
        sys.exit(1)
