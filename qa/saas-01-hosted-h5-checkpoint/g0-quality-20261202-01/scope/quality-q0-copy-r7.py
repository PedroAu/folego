"""Q0 R7 quality-copy transaction candidate. The operational entrypoint refuses.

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
UNION = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/quality-isolated-union-r7.json'
GATE_B_NAMES = UNION.with_name('gate-b-name-candidates-R7.json')
UNION_SHA256 = '958bd7372480d5d700546170a36470dd277af28628cf76c21e0431b824c34b1d'
GATE_B_NAMES_SHA256 = '319558aba4bdc57fcfac22656b616dfeaa8b34bc020cd20f6083d5a482d363ed'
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


def exact_gate_b_names():
    raw = GATE_B_NAMES.read_bytes()  # Name/metadata document, not Gate B source.
    if hashlib.sha256(raw).hexdigest() != GATE_B_NAMES_SHA256:
        refuse('Gate B name document drift')
    data = json.loads(raw)
    if data.get('schema') != 'folego-h5-g0-quality-gate-b-name-candidates-r7':
        refuse('Gate B name schema')
    names = [row['path'] for row in data.get('paths', [])]
    if len(names) != 65 or names != sorted(set(names)):
        refuse('Gate B exact names not sorted')
    return names


def validate_union(data):
    if not isinstance(data, dict) or data.get('schema') != \
            'folego-h5-g0-quality-isolated-union-candidate-r7' or \
            not isinstance(data.get('items'), list):
        refuse('union schema')
    rows = data['items']
    if len(rows) != 47116:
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
    exact = exact_gate_b_names()
    gate_b = data.get('selectedGateBNames')
    if not isinstance(gate_b, list) or gate_b != exact or \
            any(name not in regular for name in gate_b):
        refuse('Gate B names not exact')
    gate_b_set = set(gate_b)
    if any(name not in gate_b_set for name in names if name.startswith((
            'qa/saas-01-worker-sink-checkpoint/', 'tests/saas-worker-sink'))):
        refuse('unlisted Gate B family name')
    counts = data.get('counts')
    if not isinstance(counts, dict) or counts.get('distinctEntries') != 47116 or \
            counts.get('regularFiles') != 47084 or counts.get('symlinks') != 32 or \
            counts.get('gateBNameCandidates') != 65 or \
            len(regular) != 47084 or len(links) != 32:
        refuse('declared count mismatch')
    source = data.get('exactGateBNameSource')
    if not isinstance(source, dict) or source.get('sha256') != GATE_B_NAMES_SHA256 \
            or source.get('path') != str(GATE_B_NAMES) or source.get('count') != 65:
        refuse('Gate B source binding mismatch')
    if data.get('supersedesCandidateOnly') != 'quality-isolated-union-r4.json':
        refuse('union lineage mismatch')
    return rows


def pinned_union_rows():
    """Validate name/metadata only; the public copier still refuses execution."""
    raw = UNION.read_bytes()
    if hashlib.sha256(raw).hexdigest() != UNION_SHA256:
        refuse('union document drift')
    return validate_union(json.loads(raw))


def open_parent(root_fd, parts, *, create=False):
    fd = os.dup(root_fd)
    root_info = os.fstat(root_fd)
    try:
        for part in parts[:-1]:
            if create:
                try:
                    os.mkdir(part, 0o700, dir_fd=fd)
                    os.fsync(fd)
                except FileExistsError:
                    pass
            child = os.open(part, DIR_FLAGS, dir_fd=fd)
            info = os.fstat(child)
            if info.st_uid != root_info.st_uid or info.st_dev != root_info.st_dev or \
                    stat.S_IMODE(info.st_mode) & 0o022:
                os.close(child)
                refuse('ancestor owner/device/mode')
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
        if not stat.S_ISREG(info.st_mode) or info.st_size != row['sizeBytes'] or \
                info.st_uid != os.getuid() or info.st_nlink != 1 or \
                stat.S_IMODE(info.st_mode) & 0o022:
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
        source_after_fd = os.open(parts[-1], REGULAR_FLAGS, dir_fd=src_parent)
        try:
            after_info = os.fstat(source_after_fd)
            if (after_info.st_dev, after_info.st_ino, after_info.st_size,
                    stat.S_IMODE(after_info.st_mode)) != \
                    (info.st_dev, info.st_ino, info.st_size,
                     stat.S_IMODE(info.st_mode)):
                refuse('source identity drift')
            source_after_digest = hashlib.sha256()
            while True:
                budget.check()
                chunk = os.read(source_after_fd, 1024 * 1024)
                if not chunk:
                    break
                source_after_digest.update(chunk)
            if source_after_digest.digest() != digest.digest():
                refuse('source byte drift')
        finally:
            os.close(source_after_fd)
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
        before = os.stat(parts[-1], dir_fd=src_parent, follow_symlinks=False)
        if not stat.S_ISLNK(before.st_mode) or before.st_uid != os.getuid():
            refuse('source symlink identity')
        if os.readlink(parts[-1], dir_fd=src_parent) != row['target']:
            refuse('link text drift')
        lexical = posixpath.normpath(posixpath.join(
            posixpath.dirname(row['path']), row['target']))
        if lexical != row['normalizedTargetPath']:
            refuse('symlink lexical target mismatch')
        target_parts = safe_rel(lexical)
        target_parent = open_parent(src_root_fd, target_parts)
        target_fd = None
        try:
            target_fd = os.open(target_parts[-1], REGULAR_FLAGS,
                                dir_fd=target_parent)
            target_info = os.fstat(target_fd)
            if not stat.S_ISREG(target_info.st_mode) or \
                    target_info.st_uid != os.getuid() or \
                    target_info.st_dev != os.fstat(src_root_fd).st_dev:
                refuse('FD-held symlink target not regular/contained')
        finally:
            if target_fd is not None:
                os.close(target_fd)
            os.close(target_parent)
        dest_target_parent = open_parent(dst_root_fd, target_parts)
        dest_target_fd = None
        try:
            dest_target_fd = os.open(target_parts[-1], REGULAR_FLAGS,
                                     dir_fd=dest_target_parent)
            dest_info = os.fstat(dest_target_fd)
            if not stat.S_ISREG(dest_info.st_mode) or \
                    dest_info.st_uid != os.getuid() or \
                    dest_info.st_dev != os.fstat(dst_root_fd).st_dev:
                refuse('destination symlink target not regular/contained')
        finally:
            if dest_target_fd is not None:
                os.close(dest_target_fd)
            os.close(dest_target_parent)
        os.symlink(row['target'], parts[-1], dir_fd=dst_parent)
        os.fsync(dst_parent)
        if os.readlink(parts[-1], dir_fd=dst_parent) != row['target']:
            refuse('link replay mismatch')
        after = os.stat(parts[-1], dir_fd=src_parent, follow_symlinks=False)
        if (before.st_dev, before.st_ino, before.st_mtime_ns) != \
                (after.st_dev, after.st_ino, after.st_mtime_ns):
            refuse('source symlink drift')
        return {'path': row['path'], 'target': row['target']}
    finally:
        os.close(src_parent)
        os.close(dst_parent)


class Budget:
    def __init__(self, seconds, max_bytes, *, deadline_ns=None):
        self.deadline_ns = deadline_ns if deadline_ns is not None else \
            time.monotonic_ns() + int(seconds * 1_000_000_000)
        self.max_bytes = max_bytes
        self.written = 0

    def check(self):
        if time.monotonic_ns() >= self.deadline_ns:
            refuse('acceptance deadline exceeded')

    def charge(self, count):
        self.check()
        if count < 0 or self.written + count > self.max_bytes:
            refuse('incremental byte cap exceeded')
        self.written += count


def inventory_destination_names(root_fd):
    """List exact destination entries through held no-follow directory FDs."""
    root_info = os.fstat(root_fd)
    result = set()

    def visit(parent_fd, prefix):
        for name in os.listdir(parent_fd):
            if name in ('', '.', '..') or '/' in name:
                refuse('invalid destination entry')
            relative = prefix + name
            info = os.stat(name, dir_fd=parent_fd, follow_symlinks=False)
            if info.st_uid != os.getuid() or info.st_dev != root_info.st_dev:
                refuse('destination entry owner/device')
            result.add(relative)
            if stat.S_ISDIR(info.st_mode):
                if stat.S_IMODE(info.st_mode) != 0o700:
                    refuse('destination directory mode')
                child_fd = os.open(name, DIR_FLAGS, dir_fd=parent_fd)
                try:
                    held = os.fstat(child_fd)
                    if held.st_dev != info.st_dev or held.st_ino != info.st_ino:
                        refuse('destination directory swapped')
                    visit(child_fd, relative + '/')
                finally:
                    os.close(child_fd)
            elif not (stat.S_ISREG(info.st_mode) or stat.S_ISLNK(info.st_mode)):
                refuse('special destination entry')

    visit(root_fd, '')
    return result


def copy_literal_rows(source_root, dest_root, rows, budget):
    """Synthetic-only helper until independent signed Q0 authority exists."""
    source_root = Path(source_root)
    dest_root = Path(dest_root)
    if str(source_root) != os.path.realpath(source_root) or \
            str(dest_root) != os.path.realpath(dest_root):
        refuse('root alias/symlink')
    src_fd = os.open(source_root, DIR_FLAGS)
    dst_fd = os.open(dest_root, DIR_FLAGS)
    try:
        src_info = os.fstat(src_fd)
        dst_info = os.fstat(dst_fd)
        if src_info.st_uid != os.getuid() or dst_info.st_uid != os.getuid() or \
                src_info.st_dev != dst_info.st_dev or \
                stat.S_IMODE(src_info.st_mode) & 0o022 or \
                stat.S_IMODE(dst_info.st_mode) != 0o700 or \
                (str(dest_root).startswith(str(source_root) + os.sep) or
                 str(source_root).startswith(str(dest_root) + os.sep)):
            refuse('root owner/device/mode/containment')
        regular = [row for row in rows if row['type'] == 'file']
        links = [row for row in rows if row['type'] == 'symlink']
        results = [copy_regular(src_fd, dst_fd, row, budget) for row in regular]
        names = {row['path'] for row in regular}
        results.extend(replay_link(src_fd, dst_fd, row, names, budget) for row in links)
        expected = set(names) | {row['path'] for row in links}
        expected_dirs = {os.path.join(*name.split('/')[:n])
                         for name in expected for n in range(1, len(name.split('/')))}
        actual = inventory_destination_names(dst_fd)
        if actual != expected | expected_dirs:
            refuse('destination contains missing or extra names')
        budget.check()
        return results
    finally:
        os.close(src_fd)
        os.close(dst_fd)


def hash_source_rows(source_root, rows, budget):
    """Hash the entire literal source set through held, no-follow FDs."""
    source_root = Path(source_root)
    if str(source_root) != os.path.realpath(source_root):
        refuse('source root alias')
    root_fd = os.open(source_root, DIR_FLAGS)
    result = []
    try:
        root_info = os.fstat(root_fd)
        if root_info.st_uid != os.getuid() or stat.S_IMODE(root_info.st_mode) & 0o022:
            refuse('source root owner/mode')
        for row in rows:
            budget.check()
            parts = safe_rel(row['path'])
            parent_fd = open_parent(root_fd, parts)
            try:
                before = os.stat(parts[-1], dir_fd=parent_fd,
                                 follow_symlinks=False)
                if before.st_uid != os.getuid() or before.st_dev != root_info.st_dev:
                    refuse('source entry owner/device drift')
                if row['type'] == 'file':
                    fd = os.open(parts[-1], REGULAR_FLAGS, dir_fd=parent_fd)
                    try:
                        held = os.fstat(fd)
                        if not stat.S_ISREG(held.st_mode) or \
                                held.st_nlink != 1 or held.st_size != row['sizeBytes'] or \
                                (held.st_dev, held.st_ino) != (before.st_dev, before.st_ino):
                            refuse('source file identity/size drift')
                        digest = hashlib.sha256()
                        while True:
                            budget.check()
                            chunk = os.read(fd, 1024 * 1024)
                            if not chunk:
                                break
                            digest.update(chunk)
                        after = os.stat(parts[-1], dir_fd=parent_fd,
                                        follow_symlinks=False)
                        if (after.st_dev, after.st_ino, after.st_size,
                                after.st_mtime_ns) != \
                                (before.st_dev, before.st_ino, before.st_size,
                                 before.st_mtime_ns):
                            refuse('source changed during hash')
                        result.append({'path': row['path'], 'sha256': digest.hexdigest(),
                                       'sizeBytes': held.st_size, 'mode': stat.S_IMODE(held.st_mode)})
                    finally:
                        os.close(fd)
                elif row['type'] == 'symlink':
                    if not stat.S_ISLNK(before.st_mode) or \
                            os.readlink(parts[-1], dir_fd=parent_fd) != row['target']:
                        refuse('source link drift')
                    after = os.stat(parts[-1], dir_fd=parent_fd,
                                    follow_symlinks=False)
                    if (before.st_dev, before.st_ino, before.st_mtime_ns) != \
                            (after.st_dev, after.st_ino, after.st_mtime_ns):
                        refuse('source link changed during hash')
                    result.append({'path': row['path'], 'target': row['target']})
                else:
                    refuse('unknown source row')
            finally:
                os.close(parent_fd)
        budget.check()
        return result
    finally:
        os.close(root_fd)


def copy_transaction(source_root, dest_root, rows, budget, *, after_copy_hook=None):
    """Synthetic Q0 proof: source-before -> copy -> source-after, one attempt."""
    before = hash_source_rows(source_root, rows, budget)
    copied = copy_literal_rows(source_root, dest_root, rows, budget)
    if after_copy_hook is not None:
        after_copy_hook()  # Fixture-only fault injection; operational CLI refuses.
    after = hash_source_rows(source_root, rows, budget)
    if before != after:
        refuse('source set changed across copy')
    by_path = {item['path']: item for item in before}
    for item in copied:
        prior = by_path[item['path']]
        if 'sha256' in item and (prior['sha256'] != item['sha256'] or
                                 prior['sizeBytes'] != item['sizeBytes']):
            refuse('source/copy digest mismatch')
        if 'target' in item and prior['target'] != item['target']:
            refuse('source/copy link mismatch')
    budget.check()
    return {'sourceBefore': before, 'copy': copied, 'sourceAfter': after,
            'incrementalBytes': budget.written}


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
