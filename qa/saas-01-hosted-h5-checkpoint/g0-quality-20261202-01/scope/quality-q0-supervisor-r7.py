"""Q0 R7 one-attempt supervisor prototype, confined to disposable fixtures.

The operational CLI refuses. A synthetic invocation writes and reads back ARMED
before creating the copy or spawning the child. A pipe FD carries the binding to
the child; missing terminal is classified externally as INDETERMINATE_NO_GO.
"""

import hashlib
import json
import math
import os
import runpy
import signal
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SCOPE = Path(__file__).resolve().parent
COPIER = SCOPE / 'quality-q0-copy-r7.py'
HEX = frozenset('0123456789abcdef')
ARMED = 'armed-r7.json'
TERMINAL = 'terminal-r7.json'
MAX_FIXTURE_ROWS = 16
MAX_FIXTURE_BYTES = 1024 * 1024
FIXTURE_CLEANUP_SECONDS = 2


def fail(reason):
    raise RuntimeError('Q0_R7_' + reason)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'),
                      ensure_ascii=True, allow_nan=False).encode('ascii')


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def private_dir(path):
    path = Path(path)
    if str(path) != os.path.realpath(path):
        fail('ROOT_ALIAS')
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or \
            stat.S_IMODE(info.st_mode) != 0o700:
        fail('ROOT_NOT_PRIVATE')
    return path


def fixture_roots(source, dest, evidence, *, armed_exists=False):
    source = private_dir(source)
    evidence = private_dir(evidence)
    dest = Path(dest)
    temp = os.path.realpath(tempfile.gettempdir()) + os.sep
    values = [str(source), str(dest), str(evidence)]
    if any(not p.startswith(temp) for p in values) or len(set(values)) != 3 or \
            any(a.startswith(b + os.sep) for a in values for b in values if a != b) or \
            dest.exists() or dest.is_symlink() or str(dest) != os.path.realpath(dest):
        fail('FIXTURE_ROOTS_INVALID')
    if set(os.listdir(evidence)) != ({ARMED} if armed_exists else set()):
        fail('EVIDENCE_NOT_FRESH')
    return source, dest, evidence


def write_receipt(directory, name, payload):
    if name not in (ARMED, TERMINAL):
        fail('RECEIPT_NAME_INVALID')
    directory = private_dir(directory)
    raw = canonical(payload)
    dir_fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                     0o600, dir_fd=dir_fd)
        try:
            view = memoryview(raw)
            while view:
                count = os.write(fd, view)
                if count <= 0:
                    fail('RECEIPT_SHORT_WRITE')
                view = view[count:]
            os.fsync(fd)
        finally:
            os.close(fd)
        os.fsync(dir_fd)
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=dir_fd)
        try:
            info = os.fstat(fd)
            observed = b''
            while len(observed) < len(raw):
                part = os.read(fd, len(raw) - len(observed))
                if not part:
                    break
                observed += part
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or \
                    stat.S_IMODE(info.st_mode) != 0o600 or info.st_size != len(raw) or \
                    observed != raw:
                fail('RECEIPT_READBACK_MISMATCH')
        finally:
            os.close(fd)
        return digest(raw)
    finally:
        os.close(dir_fd)


def read_receipt(directory, name):
    directory = private_dir(directory)
    fd = os.open(directory / name, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or \
                stat.S_IMODE(info.st_mode) != 0o600 or info.st_size > 1024 * 1024:
            fail('RECEIPT_PROPERTIES')
        raw = os.read(fd, info.st_size + 1)
        if len(raw) != info.st_size:
            fail('RECEIPT_SHORT_READ')
        payload = json.loads(raw)
        if raw != canonical(payload):
            fail('RECEIPT_NOT_CANONICAL')
        return payload, digest(raw)
    finally:
        os.close(fd)


def classify_attempt(evidence, attempt_id):
    """Read-only external reconciliation; no terminal is never success."""
    try:
        armed, armed_sha = read_receipt(evidence, ARMED)
    except (OSError, ValueError, RuntimeError):
        return 'NO_GO_NO_VALID_ARMED'
    if armed.get('kind') != 'H5_Q0_R7_ARMED' or \
            armed.get('attemptId') != attempt_id or \
            armed.get('zeroRetry') is not True:
        return 'NO_GO_ARMED_MISMATCH'
    try:
        terminal, _ = read_receipt(evidence, TERMINAL)
    except (OSError, ValueError, RuntimeError):
        return 'INDETERMINATE_NO_GO'
    if terminal.get('kind') != 'H5_Q0_R7_TERMINAL' or \
            terminal.get('attemptId') != attempt_id or \
            terminal.get('armedSha256') != armed_sha:
        return 'NO_GO_TERMINAL_MISMATCH'
    if terminal.get('status') != 'PASS_SYNTHETIC' or \
            terminal.get('zeroRetry') is not True:
        return 'NO_GO_TERMINAL'
    if set(os.listdir(evidence)) != {ARMED, TERMINAL}:
        return 'NO_GO_EVIDENCE_WRITE_SET'
    summary = terminal.get('summary')
    budget_ns = armed.get('budgetNs')
    cap = armed.get('maxIncrementalBytes')
    if type(budget_ns) is not int or budget_ns <= 0 or \
            type(cap) is not int or cap <= 0 or \
            not isinstance(summary, dict) or \
            summary.get('sourceBeforeSha256') != summary.get('sourceAfterSha256') or \
            not isinstance(summary.get('sourceBeforeSha256'), str) or \
            len(summary['sourceBeforeSha256']) != 64 or \
            any(c not in HEX for c in summary['sourceBeforeSha256']) or \
            type(summary.get('rowCount')) is not int or summary['rowCount'] <= 0 or \
            summary['rowCount'] != armed.get('rowCount') or \
            type(summary.get('incrementalBytes')) is not int or \
            summary['incrementalBytes'] < 0 or \
            summary['incrementalBytes'] > cap or \
            not isinstance(summary.get('copySha256'), str) or \
            len(summary['copySha256']) != 64 or \
            any(c not in HEX for c in summary['copySha256']) or \
            not isinstance(terminal.get('elapsedNs'), str) or \
            not terminal['elapsedNs'].isdigit() or \
            int(terminal['elapsedNs']) >= budget_ns:
        return 'NO_GO_TERMINAL_CONTENT'
    return 'PASS_SYNTHETIC_ONLY'


def validate_fixture_rows(rows):
    copier = runpy.run_path(str(COPIER))
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_FIXTURE_ROWS:
        fail('FIXTURE_ROWS_INVALID')
    names = []
    total = 0
    for row in rows:
        if not isinstance(row, dict) or row.get('type') not in ('file', 'symlink'):
            fail('FIXTURE_ROW_INVALID')
        name = row.get('path')
        copier['safe_rel'](name)
        if not name.startswith('fixture/') and not name.startswith('node_modules/'):
            fail('FIXTURE_PATH_PREFIX')
        names.append(name)
        if row['type'] == 'file':
            size = row.get('sizeBytes')
            if type(size) is not int or not 0 <= size <= MAX_FIXTURE_BYTES:
                fail('FIXTURE_SIZE')
            total += size
    if names != sorted(set(names)) or total > MAX_FIXTURE_BYTES:
        fail('FIXTURE_ROW_SET')
    return copier


def terminate_fixture_group(child):
    """Best-effort bounded reaping; cannot contain a setsid escape."""
    try:
        os.killpg(child.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    try:
        child.communicate(timeout=FIXTURE_CLEANUP_SECONDS)
        return True
    except subprocess.TimeoutExpired:
        for stream in (child.stdout, child.stderr):
            if stream is not None:
                stream.close()
        try:
            child.wait(timeout=FIXTURE_CLEANUP_SECONDS)
        except subprocess.TimeoutExpired:
            return False
        return False


def _worker(handoff_fd):
    chunks = []
    total = 0
    while True:
        part = os.read(handoff_fd, 4096)
        if not part:
            break
        total += len(part)
        if total > 128 * 1024:
            fail('FD_HANDOFF_TOO_LARGE')
        chunks.append(part)
    raw = b''.join(chunks)
    os.close(handoff_fd)
    handoff = json.loads(raw)
    if raw != canonical(handoff) or handoff.get('kind') != 'H5_Q0_R7_FD_HANDOFF' or \
            handoff.get('zeroRetry') is not True or \
            type(handoff.get('remainingNs')) is not int or \
            not 0 < handoff['remainingNs'] <= 30 * 60 * 1_000_000_000:
        fail('FD_HANDOFF_INVALID')
    # Evidence-only validation precedes every source-root stat/read and dest effect.
    evidence = private_dir(handoff['evidenceRoot'])
    armed, armed_sha = read_receipt(evidence, ARMED)
    if armed.get('kind') != 'H5_Q0_R7_ARMED' or \
            armed_sha != handoff.get('armedSha256') or \
            armed.get('attemptId') != handoff.get('attemptId') or \
            armed.get('sourceRoot') != handoff.get('sourceRoot') or \
            armed.get('copyRoot') != handoff.get('copyRoot') or \
            armed.get('evidenceRoot') != str(evidence) or \
            armed.get('rowSetSha256') != digest(canonical(handoff.get('rows'))) or \
            armed.get('rowCount') != handoff.get('rowCount') or \
            armed.get('rowCount') != len(handoff.get('rows', [])) or \
            armed.get('maxIncrementalBytes') != handoff.get('maxIncrementalBytes') or \
            armed.get('handoffRemainingNs') != handoff.get('remainingNs') or \
            type(armed.get('budgetNs')) is not int or \
            type(armed.get('handoffRemainingNs')) is not int or \
            not 0 < armed['handoffRemainingNs'] <= armed['budgetNs'] or \
            armed.get('zeroRetry') is not True:
        fail('FD_ARMED_BINDING')
    source, dest, evidence = fixture_roots(
        handoff['sourceRoot'], handoff['copyRoot'], handoff['evidenceRoot'],
        armed_exists=True)
    t0_ns = int(armed['t0MonotonicNs'])
    deadline_ns = t0_ns + armed['budgetNs']
    now_ns = time.monotonic_ns()
    if now_ns >= deadline_ns:
        fail('FD_ARMED_BUDGET_EXPIRED')
    copier = validate_fixture_rows(handoff['rows'])
    os.mkdir(dest, 0o700)
    deadline_ns = min(deadline_ns, now_ns + handoff['remainingNs'])
    budget = copier['Budget'](0, handoff['maxIncrementalBytes'],
                              deadline_ns=deadline_ns)
    transaction = copier['copy_transaction'](source, dest, handoff['rows'], budget)
    budget.check()
    summary = {'sourceBeforeSha256': digest(canonical(transaction['sourceBefore'])),
               'copySha256': digest(canonical(transaction['copy'])),
               'sourceAfterSha256': digest(canonical(transaction['sourceAfter'])),
               'incrementalBytes': transaction['incrementalBytes'],
               'rowCount': len(handoff['rows'])}
    sys.stdout.buffer.write(canonical(summary))
    sys.stdout.buffer.flush()


def simulate_fixture_only(source, dest, evidence, rows, attempt_id,
                          *, budget_seconds=5, max_bytes=MAX_FIXTURE_BYTES):
    """One synthetic attempt; records ARMED before any listed source read."""
    t0_ns = time.monotonic_ns()
    if not isinstance(attempt_id, str) or len(attempt_id) != 64 or \
            any(c not in HEX for c in attempt_id):
        fail('ATTEMPT_ID_INVALID')
    source, dest, evidence = fixture_roots(source, dest, evidence)
    validate_fixture_rows(rows)  # Names/metadata only.
    if not isinstance(budget_seconds, (int, float)) or \
            not math.isfinite(budget_seconds) or \
            not 0 < budget_seconds <= 1800 or \
            type(max_bytes) is not int or not 0 < max_bytes <= MAX_FIXTURE_BYTES:
        fail('BUDGET_INVALID')
    budget_ns = int(budget_seconds * 1_000_000_000)
    if budget_ns <= 0:
        fail('BUDGET_INVALID')
    armed = {'kind': 'H5_Q0_R7_ARMED', 'attemptId': attempt_id,
             't0MonotonicNs': str(t0_ns), 'sourceRoot': str(source),
             'copyRoot': str(dest), 'evidenceRoot': str(evidence),
             'budgetNs': budget_ns, 'maxIncrementalBytes': max_bytes,
             'handoffRemainingNs': budget_ns,
             'rowSetSha256': digest(canonical(rows)), 'rowCount': len(rows),
             'zeroRetry': True,
             'spawnStarted': False, 'preimageObserved': False}
    armed_sha = write_receipt(evidence, ARMED, armed)
    remaining_ns = budget_ns - (time.monotonic_ns() - t0_ns)
    if remaining_ns <= 0:
        fail('POST_ARM_BUDGET_EXCEEDED')
    handoff = {'kind': 'H5_Q0_R7_FD_HANDOFF', 'attemptId': attempt_id,
               'armedSha256': armed_sha, 'sourceRoot': str(source),
               'copyRoot': str(dest), 'evidenceRoot': str(evidence),
               'rows': rows, 'rowCount': len(rows), 'remainingNs': budget_ns,
               'maxIncrementalBytes': max_bytes, 'zeroRetry': True}
    read_fd, write_fd = os.pipe()
    child = None
    status = 'NO_GO'
    summary = None
    cleanup_done = False
    cleanup_complete = True
    try:
        child = subprocess.Popen([sys.executable, str(Path(__file__).resolve()),
                                  '--fixture-worker', str(read_fd)],
                                 pass_fds=(read_fd,), start_new_session=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        os.close(read_fd)
        read_fd = -1
        view = memoryview(canonical(handoff))
        while view:
            count = os.write(write_fd, view)
            if count <= 0:
                fail('FD_HANDOFF_SHORT_WRITE')
            view = view[count:]
        os.close(write_fd)
        write_fd = -1
        try:
            output, _ = child.communicate(timeout=max(0.001, remaining_ns / 1e9))
        except subprocess.TimeoutExpired:
            cleanup_complete = terminate_fixture_group(child)
            cleanup_done = True
            output = b''
        if child.returncode == 0 and time.monotonic_ns() - t0_ns < budget_ns:
            summary = json.loads(output)
            if summary.get('sourceBeforeSha256') == summary.get('sourceAfterSha256') and \
                    summary.get('rowCount') == len(rows) and \
                    summary.get('incrementalBytes', max_bytes + 1) <= max_bytes:
                status = 'PASS_SYNTHETIC'
    finally:
        if read_fd >= 0:
            os.close(read_fd)
        if write_fd >= 0:
            os.close(write_fd)
        if child is not None and not cleanup_done and \
                (child.poll() is None or status != 'PASS_SYNTHETIC'):
            cleanup_complete = terminate_fixture_group(child)
    if not cleanup_complete:
        fail('CLEANUP_INDETERMINATE')
    terminal = {'kind': 'H5_Q0_R7_TERMINAL', 'attemptId': attempt_id,
                'armedSha256': armed_sha, 'status': status,
                'summary': summary if status == 'PASS_SYNTHETIC' else None,
                'elapsedNs': str(time.monotonic_ns() - t0_ns),
                'zeroRetry': True}
    write_receipt(evidence, TERMINAL, terminal)
    if set(os.listdir(evidence)) != {ARMED, TERMINAL}:
        fail('EVIDENCE_EXTRA_WRITE')
    return classify_attempt(evidence, attempt_id)


def main():
    if len(sys.argv) == 3 and sys.argv[1] == '--fixture-worker':
        try:
            _worker(int(sys.argv[2]))
            return
        except (OSError, RuntimeError, ValueError, KeyError, TypeError):
            sys.stderr.write('Q0_R7_FIXTURE_WORKER_NO_GO\n')
            raise SystemExit(2)
    sys.stderr.write('Q0_R7_OPERATIONAL_NO_GO\n')
    raise SystemExit(2)


if __name__ == '__main__':
    main()
