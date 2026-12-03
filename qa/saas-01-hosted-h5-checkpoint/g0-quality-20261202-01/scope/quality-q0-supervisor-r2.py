"""Fail-closed Q0 receipt/supervision candidate; operational CLI is disabled."""

import hashlib
import json
import os
import runpy
import stat
import sys
from pathlib import Path

COPY_SOURCE = Path(__file__).with_name('quality-q0-copy-r2.py')
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW
MAX_RECEIPT_BYTES = 64 * 1024


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':')) + '\n').encode()


def private_evidence_fd(path):
    fd = os.open(path, DIR_FLAGS)
    info = os.fstat(fd)
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or \
            stat.S_IMODE(info.st_mode) != 0o700:
        os.close(fd)
        raise ValueError('evidence directory not owner-private')
    return fd


def write_exclusive(path, name, payload):
    if name not in ('armed.json', 'terminal.json'):
        raise ValueError('receipt name refused')
    raw = canonical(payload)
    if len(raw) > MAX_RECEIPT_BYTES:
        raise ValueError('receipt too large')
    parent = private_evidence_fd(path)
    file_fd = None
    try:
        file_fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                          os.O_NOFOLLOW, 0o600, dir_fd=parent)
        view = memoryview(raw)
        while view:
            n = os.write(file_fd, view)
            if n <= 0:
                raise OSError('short receipt write')
            view = view[n:]
        os.fsync(file_fd)
        os.fsync(parent)
        return hashlib.sha256(raw).hexdigest()
    finally:
        if file_fd is not None:
            os.close(file_fd)
        os.close(parent)


def read_receipt(path, name):
    parent = private_evidence_fd(path)
    fd = None
    try:
        fd = os.open(name, FILE_FLAGS, dir_fd=parent)
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or \
                stat.S_IMODE(info.st_mode) != 0o600 or info.st_size > MAX_RECEIPT_BYTES:
            raise ValueError('receipt file properties')
        raw = os.read(fd, MAX_RECEIPT_BYTES + 1)
        if len(raw) != info.st_size:
            raise ValueError('receipt length drift')
        return json.loads(raw), hashlib.sha256(raw).hexdigest()
    finally:
        if fd is not None:
            os.close(fd)
        os.close(parent)


def classify_attempt(evidence, decision_id):
    """External observer: no terminal is indeterminate, never successful."""
    try:
        armed, armed_sha = read_receipt(evidence, 'armed.json')
    except (OSError, ValueError, json.JSONDecodeError):
        return 'NO_GO_NO_VALID_ARMED'
    if armed.get('kind') != 'Q0_R2_ARMED' or armed.get('decisionId') != decision_id:
        return 'NO_GO_ARMED_MISMATCH'
    try:
        terminal, _ = read_receipt(evidence, 'terminal.json')
    except FileNotFoundError:
        return 'INDETERMINATE_NO_GO'
    except (OSError, ValueError, json.JSONDecodeError):
        return 'NO_GO_INVALID_TERMINAL'
    if terminal.get('kind') != 'Q0_R2_TERMINAL' or \
            terminal.get('decisionId') != decision_id or \
            terminal.get('armedSha256') != armed_sha:
        return 'NO_GO_TERMINAL_MISMATCH'
    return 'PASS_SYNTHETIC_ONLY' if terminal.get('status') == 'PASS_SYNTHETIC' \
        else 'NO_GO_TERMINAL_STATUS'


def simulate_fixture_only(source, destination, evidence, rows, decision_id,
                          *, crash_after_armed=False, seconds=5, max_bytes=1 << 20):
    """Runs only on a marked temporary fixture, never on the active app."""
    source = Path(source).resolve()
    destination = Path(destination).resolve()
    evidence = Path(evidence).resolve()
    marker = source / '.q0-synthetic-fixture'
    if not marker.is_file() or source == destination or \
            str(source).startswith('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego'):
        raise ValueError('synthetic root required')
    if destination.parent != source.parent or evidence.parent != source.parent:
        raise ValueError('fixture siblings required')
    copy = runpy.run_path(str(COPY_SOURCE))
    # This is a focused fixture contract; the real 47,112-row validator is separate.
    for row in rows:
        copy['safe_rel'](row['path'])
    manifest_sha = hashlib.sha256(canonical(rows)).hexdigest()
    armed = {'kind': 'Q0_R2_ARMED', 'decisionId': decision_id,
             'manifestSha256': manifest_sha, 'synthetic': True}
    armed_sha = write_exclusive(evidence, 'armed.json', armed)
    if crash_after_armed:
        return classify_attempt(evidence, decision_id)
    budget = copy['Budget'](seconds, max_bytes)
    copied = copy['copy_literal_rows'](source, destination, rows, budget)
    terminal = {'kind': 'Q0_R2_TERMINAL', 'decisionId': decision_id,
                'armedSha256': armed_sha, 'manifestSha256': manifest_sha,
                'copiedRows': len(copied), 'status': 'PASS_SYNTHETIC'}
    write_exclusive(evidence, 'terminal.json', terminal)
    return classify_attempt(evidence, decision_id)


def main():
    # Not even a manifest is read by the operational CLI until separate QA and
    # a literal owner decision freeze a trusted pre-read verifier.
    raise RuntimeError('Q0_QUALITY_SUPERVISOR_OWNER_QA_AND_POLICY_NOT_FROZEN')


if __name__ == '__main__':
    try:
        main()
    except RuntimeError:
        sys.stderr.write('Q0_QUALITY_SUPERVISOR_NO_GO\n')
        raise SystemExit(2)
