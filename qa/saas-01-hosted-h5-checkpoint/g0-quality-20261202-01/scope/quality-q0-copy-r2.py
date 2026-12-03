"""Q0 quality-copy source candidate. The operational entrypoint always refuses.

Only the synthetic test imports the lower-level copy helpers. Future Q0 must
bind a signed owner/QA decision and an independently reviewed supervisor
*before* reading a single listed source file, including Gate B.
"""

import hashlib
import json
import os
import posixpath
import stat
import sys
import time
from pathlib import Path

SOURCE = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
DEST = SOURCE.parent / '.folego-h5-g0-quality-r2-20261202-01'
UNION = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/quality-isolated-union-r2.json'
PREP_SECONDS = 30 * 60
CLEANUP_SECONDS = 5 * 60
MAX_INCREMENTAL_BYTES = 2 * 1024 ** 3
MINIMUM_FREE_BYTES = 6 * 1024 ** 3
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
REGULAR_FLAGS = os.O_RDONLY | os.O_NOFOLLOW
TRUSTED_DECISION_KEY = None  # Must remain unset until separate QA and owner decision.
HEX = frozenset('0123456789abcdef')
PRIVATE_COMPONENTS = frozenset({'.sanitized-home', '.folego-q0-binding.json'})


def refuse(reason):
    raise RuntimeError('Q0_QUALITY_COPY_REFUSED:' + reason)


def safe_rel(value):
    if not isinstance(value, str) or not value or value.startswith('/') or '\\' in value:
        refuse('relative path required')
    parts = value.split('/')
    if any(part in ('', '.', '..') for part in parts):
        refuse('path traversal')
    for part in parts:
        low = part.lower()
        if low.startswith(('.env', '.dev.vars')) or low in {
            '.npmrc', '.wrangler', 'credentials.json', 'secrets.json',
            'auth-profile.json', 'token.json', 'session.json',
        } or low.endswith(('.pem', '.key', '.p12', '.pfx')):
            refuse('credential/config path')
    if any(part in PRIVATE_COMPONENTS for part in parts):
        refuse('private generated path')
    return tuple(parts)


def validate_union(data, *, expected_count=47112):
    if not isinstance(data, dict) or data.get('schema') != \
            'folego-h5-g0-quality-isolated-union-candidate-r2' or \
            not isinstance(data.get('items'), list):
        refuse('union schema')
    rows = data['items']
    if len(rows) != expected_count:
        refuse('union count')
    names = []
    regular = set()
    links = []
    for row in rows:
        if not isinstance(row, dict):
            refuse('invalid row')
        name = row.get('path')
        safe_rel(name)
        names.append(name)
        if row.get('type') == 'file':
            if type(row.get('sizeBytes')) is not int or row['sizeBytes'] < 0:
                refuse('invalid regular metadata')
            regular.add(name)
        elif row.get('type') == 'symlink':
            target = row.get('target')
            normalized = row.get('normalizedTargetPath')
            if not name.startswith('node_modules/') or not isinstance(target, str) \
                    or not target or target.startswith('/') or '\\' in target \
                    or not isinstance(normalized, str):
                refuse('invalid dependency link')
            lexical = posixpath.normpath(posixpath.join(posixpath.dirname(name), target))
            if lexical != normalized or not lexical.startswith('node_modules/'):
                refuse('link escapes dependency root')
            links.append(row)
        else:
            refuse('unknown row type')
    if names != sorted(set(names)):
        refuse('union names not unique and sorted')
    if any(row['normalizedTargetPath'] not in regular for row in links):
        refuse('link target not literal regular row')
    gate_b = data.get('selectedGateBNames')
    if expected_count == 47112:
        if not isinstance(gate_b, list) or len(gate_b) != 65 or \
                gate_b != sorted(set(gate_b)) or any(name not in regular for name in gate_b):
            refuse('Gate B names not exact')
        gate_b_set = set(gate_b)
        if any(name not in gate_b_set for name in names if name.startswith((
                'qa/saas-01-worker-sink-checkpoint/', 'tests/saas-worker-sink'))):
            refuse('unlisted Gate B family name')
        if data.get('counts', {}).get('distinctEntries') != expected_count:
            refuse('declared count mismatch')
    return rows


def open_parent(root_fd, parts, *, create=False):
    fd = os.dup(root_fd)
    try:
        for part in parts[:-1]:
            if create:
                try:
                    os.mkdir(part, 0o700, dir_fd=fd)
                    os.fsync(fd)
                except FileExistsError:
                    pass
            child = os.open(part, DIR_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise


def copy_regular(src_root_fd, dst_root_fd, row, budget):
    parts = safe_rel(row['path'])
    src_parent = open_parent(src_root_fd, parts)
    dst_parent = open_parent(dst_root_fd, parts, create=True)
    src_fd = dst_fd = None
    try:
        src_fd = os.open(parts[-1], REGULAR_FLAGS, dir_fd=src_parent)
        info = os.fstat(src_fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size != row['sizeBytes']:
            refuse('regular source drift')
        dst_fd = os.open(parts[-1], os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                         os.O_NOFOLLOW, 0o600, dir_fd=dst_parent)
        digest = hashlib.sha256()
        written = 0
        while True:
            budget.check()
            chunk = os.read(src_fd, 1024 * 1024)
            if not chunk:
                break
            budget.charge(len(chunk))
            digest.update(chunk)
            view = memoryview(chunk)
            while view:
                n = os.write(dst_fd, view)
                if n <= 0:
                    refuse('short copy write')
                written += n
                view = view[n:]
        if written != row['sizeBytes']:
            refuse('copy length drift')
        os.fchmod(dst_fd, stat.S_IMODE(info.st_mode))
        os.fsync(dst_fd)
        os.fsync(dst_parent)
        # Independent destination re-open; source re-open is a future Q0 receipt step.
        check_fd = os.open(parts[-1], REGULAR_FLAGS, dir_fd=dst_parent)
        try:
            destination_digest = hashlib.sha256()
            while True:
                budget.check()
                chunk = os.read(check_fd, 1024 * 1024)
                if not chunk:
                    break
                destination_digest.update(chunk)
            if destination_digest.digest() != digest.digest():
                refuse('destination byte mismatch')
        finally:
            os.close(check_fd)
        return {'path': row['path'], 'sizeBytes': written,
                'sha256': digest.hexdigest(), 'mode': oct(stat.S_IMODE(info.st_mode))}
    finally:
        if src_fd is not None:
            os.close(src_fd)
        if dst_fd is not None:
            os.close(dst_fd)
        os.close(src_parent)
        os.close(dst_parent)


def replay_link(src_root_fd, dst_root_fd, row, regular_names, budget):
    budget.check()
    parts = safe_rel(row['path'])
    if row['normalizedTargetPath'] not in regular_names:
        refuse('link target missing')
    src_parent = open_parent(src_root_fd, parts)
    dst_parent = open_parent(dst_root_fd, parts, create=True)
    try:
        if os.readlink(parts[-1], dir_fd=src_parent) != row['target']:
            refuse('link text drift')
        os.symlink(row['target'], parts[-1], dir_fd=dst_parent)
        os.fsync(dst_parent)
        if os.readlink(parts[-1], dir_fd=dst_parent) != row['target']:
            refuse('link replay mismatch')
        return {'path': row['path'], 'target': row['target']}
    finally:
        os.close(src_parent)
        os.close(dst_parent)


class Budget:
    def __init__(self, seconds, max_bytes):
        self.deadline = time.monotonic() + seconds
        self.max_bytes = max_bytes
        self.written = 0

    def check(self):
        if time.monotonic() >= self.deadline:
            refuse('acceptance deadline exceeded')

    def charge(self, count):
        self.check()
        if count < 0 or self.written + count > self.max_bytes:
            refuse('incremental byte cap exceeded')
        self.written += count


def copy_literal_rows(source_root, dest_root, rows, budget):
    """Synthetic-only helper until independent signed Q0 authority exists."""
    src_fd = os.open(source_root, DIR_FLAGS)
    dst_fd = os.open(dest_root, DIR_FLAGS)
    try:
        regular = [row for row in rows if row['type'] == 'file']
        links = [row for row in rows if row['type'] == 'symlink']
        results = [copy_regular(src_fd, dst_fd, row, budget) for row in regular]
        names = {row['path'] for row in regular}
        results.extend(replay_link(src_fd, dst_fd, row, names, budget) for row in links)
        return results
    finally:
        os.close(src_fd)
        os.close(dst_fd)


def verify_owner_qa_before_read(_decision):
    if TRUSTED_DECISION_KEY is None:
        refuse('signed owner/QA trust root not frozen')
    refuse('future pre-read decision verifier not implemented')


def main():
    # No manifest or listed source byte is read by this entrypoint.
    refuse('Q0_COPY_OWNER_QA_SCOPE_AND_SUPERVISOR_NOT_FROZEN')


if __name__ == '__main__':
    try:
        main()
    except RuntimeError:
        sys.stderr.write('Q0_QUALITY_COPY_NO_GO\n')
        raise SystemExit(2)
