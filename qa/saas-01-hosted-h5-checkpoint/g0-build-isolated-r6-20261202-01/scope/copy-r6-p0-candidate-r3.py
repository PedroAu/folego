"""R6/R7 P0 byte-copy source candidate R3. DO NOT EXECUTE until new QA/owner.

The entrypoint is deliberately blocked. Helpers illustrate exact-file, no-link
copy semantics; the receipt/binding and rollback contract still need review.
"""

import hashlib
import json
import os
import stat
import time
from pathlib import Path

SOURCE = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
SCOPE = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope'
DEST = SOURCE.parent / '.folego-h5-g0-r6-20261202-01'
CAP_BYTES = 2 * 1024 ** 3
FLOOR_BYTES = 6 * 1024 ** 3
PREP_SECONDS = 30 * 60
CLEANUP_SECONDS = 5 * 60
EMPTY_SHA256 = hashlib.sha256(b'').hexdigest()
# Generated-private paths are not source copies. They are required by R7's
# proposed HOME/cache branch and are part of the final exact destination set.
GENERATED_DIRS = ('.sanitized-home', '.sanitized-home/cache',
                  '.sanitized-home/config', '.sanitized-home/npm-cache',
                  '.sanitized-home/tmp')
GENERATED_EMPTY_FILES = ('.sanitized-home/npmrc',
                         '.sanitized-home/global-npmrc')
GATE = SCOPE.parent
EVIDENCE = GATE / 'evidence'
HEX = set('0123456789abcdef')
FORBIDDEN_BASENAMES = {'.npmrc', '.wrangler', 'credentials.json',
                       'auth-profile.json', 'secrets.json'}
SELF = Path(__file__).resolve()
ROLE_PATHS = {
    'plan': SOURCE / 'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R6-2026-12-02.md',
    'allowlist': SCOPE / 'copy-allowlist.json',
    'dependencies': SCOPE / 'dependency-allowlist.json',
    'copier': SELF,
    # Independent positive R6 scope QA and an owner decision do not exist.
    'scopeQa': None,
    'bindingR6': None,
}


def reject(reason):
    raise RuntimeError('R6_P0_COPY_REFUSED:' + reason)


def safe_rel(value, role):
    if not isinstance(value, str) or not value or '\\' in value:
        reject('invalid relative path')
    parts = value.split('/')
    if any(part in ('', '.', '..') for part in parts):
        reject('path traversal')
    if any(part.lower().startswith(('.env', '.dev.vars')) or
           part.lower() in FORBIDDEN_BASENAMES or
           part.lower().endswith(('.pem', '.crt', '.key', '.p12', '.pfx'))
           for part in parts):
        reject('forbidden basename')
    if role == 'first-party':
        if parts[0] in {'tests', 'qa', 'dist', '.browser-dist'} or \
                value == 'app/shell.ts' or value.startswith('public/assets/'):
            reject('first-party Gate B or generated source')
        if parts[0] == 'node_modules':
            reject('dependency in first-party role')
    elif role == 'dependency':
        if parts[0] != 'node_modules' or len(parts) < 2:
            reject('dependency outside node_modules')
        # Internal package paths named tests/ or qa/ are valid literal
        # dependencies. This does not permit root application tests/ or qa/.
        if 'saas-01-worker-sink-checkpoint' in (part.lower() for part in parts):
            reject('Gate B name inside dependency')
    else:
        reject('unknown path role')
    return Path(*parts)


def read_manifest(path, expected_schema, role):
    # A later receipt must bind this exact path and SHA before this read.
    expected_path = SCOPE / ('copy-allowlist.json' if role == 'first-party'
                             else 'dependency-allowlist.json')
    if path != expected_path:
        reject('unbound manifest path')
    data = json.loads(path.read_text(encoding='utf8'))
    if data.get('schema') != expected_schema or not isinstance(data.get('items'), list):
        reject('unexpected manifest schema')
    paths = []
    for item in data['items']:
        rel = safe_rel(item.get('path'), role)
        if item.get('type') not in ('file', 'symlink'):
            reject('special manifest type')
        if role == 'first-party' and item['type'] != 'file':
            reject('unexpected first-party symlink')
        if item['type'] == 'file':
            if not isinstance(item.get('size'), int) or item['size'] < 0 or \
                    not isinstance(item.get('mode'), str):
                reject('invalid file metadata')
        elif not isinstance(item.get('target'), str):
            reject('invalid symlink metadata')
        paths.append(rel.as_posix())
    if paths != sorted(set(paths)):
        reject('manifest order or duplicate path')
    return data['items']


def verify_ancestors(root, rel, allow_public_root=False):
    root_info = root.lstat()
    if not stat.S_ISDIR(root_info.st_mode) or root.is_symlink() or root.resolve() != root:
        reject('unsafe root ancestor')
    if not allow_public_root and (root_info.st_uid != os.getuid() or
                                  stat.S_IMODE(root_info.st_mode) & 0o077):
        reject('destination root not private')
    cursor = root
    for part in rel.parts[:-1]:
        cursor = cursor / part
        info = cursor.lstat()
        if not stat.S_ISDIR(info.st_mode) or cursor.is_symlink() or \
                not cursor.resolve().is_relative_to(root) or \
                info.st_dev != root_info.st_dev:
            reject('unsafe directory ancestor')
        if not allow_public_root and (info.st_uid != os.getuid() or
                                      stat.S_IMODE(info.st_mode) & 0o077):
            reject('destination ancestor not private')


def ensure_private_ancestors(root, rel):
    root_info = root.lstat()
    if not stat.S_ISDIR(root_info.st_mode) or root.is_symlink() or root.resolve() != root or \
            root_info.st_uid != os.getuid() or \
            stat.S_IMODE(root_info.st_mode) & 0o077:
        reject('destination root not private')
    cursor = root
    for part in rel.parts[:-1]:
        cursor = cursor / part
        created = False
        try:
            os.mkdir(cursor, 0o700)
            created = True
        except FileExistsError:
            pass
        info = cursor.lstat()
        if not stat.S_ISDIR(info.st_mode) or cursor.is_symlink() or \
                not cursor.resolve().is_relative_to(root) or \
                info.st_dev != root_info.st_dev or info.st_uid != os.getuid() or \
                stat.S_IMODE(info.st_mode) & 0o077:
            reject('destination ancestor unsafe or not private')
        if created:
            fsync_directory(cursor.parent)


def file_hash_nofollow(path, deadline=None):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or path.is_symlink():
        reject('hash target not regular')
    digest = hashlib.sha256()
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        while True:
            if deadline is not None and time.monotonic() > deadline:
                reject('hash deadline exceeded')
            block = os.read(fd, 1024 * 1024)
            if not block:
                break
            digest.update(block)
    finally:
        os.close(fd)
    after = path.lstat()
    if (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns) != (
            after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
        reject('hash target changed')
    return digest.hexdigest()


def verify_source_item(item, role, allowed_paths):
    rel = safe_rel(item['path'], role)
    source = SOURCE / rel
    verify_ancestors(SOURCE, rel, allow_public_root=True)
    info = source.lstat()  # No traversal through a selected symlink.
    if item['type'] == 'file':
        if not stat.S_ISREG(info.st_mode) or source.is_symlink():
            reject('source changed type')
        if info.st_size != item['size'] or oct(stat.S_IMODE(info.st_mode)) != item['mode']:
            reject('source metadata drift')
    else:
        if not stat.S_ISLNK(info.st_mode) or os.readlink(source) != item['target']:
            reject('symlink metadata drift')
        target = item['target']
        if os.path.isabs(target):
            reject('absolute symlink')
        normalized = Path(os.path.normpath(source.parent / target))
        if role != 'dependency' or not normalized.is_relative_to(SOURCE / 'node_modules'):
            reject('symlink outside dependency root')
        if normalized.relative_to(SOURCE).as_posix() != item.get('normalizedTargetPath'):
            reject('symlink target drift')
        if normalized.relative_to(SOURCE).as_posix() not in allowed_paths:
            reject('symlink target missing from dependency allowlist')
        canonical = source.resolve(strict=True)  # Metadata-only resolution.
        if not canonical.is_relative_to(SOURCE / 'node_modules') or \
                canonical.relative_to(SOURCE).as_posix() not in allowed_paths:
            reject('canonical symlink target escapes allowlist')
    return source, info


def copy_regular(item, role, allowed_paths, deadline, copied_bytes):
    source, before = verify_source_item(item, role, allowed_paths)
    if copied_bytes + before.st_size > CAP_BYTES or time.monotonic() > deadline:
        reject('copy budget exceeded')
    relative = safe_rel(item['path'], role)
    target = DEST / relative
    ensure_private_ancestors(DEST, relative)
    source_hash = hashlib.sha256()
    output_hash = hashlib.sha256()
    source_fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        output_fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            while True:
                if time.monotonic() > deadline:
                    reject('copy deadline exceeded')
                block = os.read(source_fd, 1024 * 1024)
                if not block:
                    break
                source_hash.update(block)
                view = memoryview(block)
                while view:
                    count = os.write(output_fd, view)
                    if count <= 0:
                        reject('short write')
                    output_hash.update(view[:count])
                    view = view[count:]
            os.fchmod(output_fd, stat.S_IMODE(before.st_mode))
            os.fsync(output_fd)
        finally:
            os.close(output_fd)
    finally:
        os.close(source_fd)
    fsync_directory(target.parent)
    after = source.lstat()
    if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != (
            after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
        reject('source changed during copy')
    streamed_sha = source_hash.hexdigest()
    if streamed_sha != output_hash.hexdigest() or \
            file_hash_nofollow(target, deadline) != streamed_sha:
        reject('copy hash mismatch')
    if file_hash_nofollow(source, deadline) != streamed_sha:
        reject('source changed after copy')
    return {'path': item['path'], 'type': 'file', 'size': before.st_size,
            'mode': item['mode'], 'sha256': streamed_sha}


def replay_dependency_symlink(item, allowed_paths):
    if item['type'] != 'symlink':
        reject('symlink replay called on regular file')
    source, _ = verify_source_item(item, 'dependency', allowed_paths)
    rel = safe_rel(item['path'], 'dependency')
    target = DEST / rel
    ensure_private_ancestors(DEST, rel)
    os.symlink(os.readlink(source), target)
    fsync_directory(target.parent)
    normalized = Path(os.path.normpath(target.parent / item['target']))
    if not normalized.is_relative_to(DEST / 'node_modules') or \
            normalized.relative_to(DEST).as_posix() not in allowed_paths:
        reject('destination symlink escapes copied dependency manifest')
    if target.resolve(strict=True) != normalized.resolve(strict=True):
        reject('destination symlink canonical target changed')
    if not target.resolve(strict=True).is_relative_to(DEST / 'node_modules'):
        reject('destination symlink canonical escape')
    return {'path': item['path'], 'type': 'symlink', 'target': item['target'],
            'normalizedTargetPath': item['normalizedTargetPath']}


def inventory_selected(items, role, root, deadline=None):
    """After authorization: reopen every selected regular file and hash it."""
    allowed_paths = {item['path'] for item in items}
    rows = []
    for item in items:
        if deadline is not None and time.monotonic() > deadline:
            reject('inventory deadline exceeded')
        rel = safe_rel(item['path'], role)
        if root == SOURCE:
            path, info = verify_source_item(item, role, allowed_paths)
        else:
            path = root / rel
            verify_ancestors(root, rel)
            info = path.lstat()
        if item['type'] == 'file':
            if not stat.S_ISREG(info.st_mode) or info.st_size != item['size']:
                reject('inventory file drift')
            rows.append({'path': item['path'], 'type': 'file',
                         'size': info.st_size, 'mode': oct(stat.S_IMODE(info.st_mode)),
                         'sha256': file_hash_nofollow(path, deadline)})
        else:
            if not stat.S_ISLNK(info.st_mode) or os.readlink(path) != item['target']:
                reject('inventory symlink drift')
            rows.append({'path': item['path'], 'type': 'symlink',
                         'target': item['target'],
                         'normalizedTargetPath': item['normalizedTargetPath']})
    return rows


def fsync_directory(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def create_generated_private():
    for name in GENERATED_DIRS:
        rel = Path(name)
        ensure_private_ancestors(DEST, rel)
        os.mkdir(DEST / rel, 0o700)
        fsync_directory((DEST / rel).parent)
    for name in GENERATED_EMPTY_FILES:
        rel = Path(name)
        ensure_private_ancestors(DEST, rel)
        fd = os.open(DEST / rel, os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                     os.O_NOFOLLOW, 0o600)
        try:
            os.fchmod(fd, 0o600)
            os.fsync(fd)
        finally:
            os.close(fd)
        fsync_directory((DEST / rel).parent)
    verify_generated_private()


def verify_generated_private():
    for name in GENERATED_DIRS:
        rel = Path(name)
        verify_ancestors(DEST, rel)
        path = DEST / rel
        info = path.lstat()
        if not stat.S_ISDIR(info.st_mode) or path.is_symlink() or \
                path.resolve() != path or info.st_uid != os.getuid() or \
                stat.S_IMODE(info.st_mode) != 0o700:
            reject('generated private directory changed')
    for name in GENERATED_EMPTY_FILES:
        rel = Path(name)
        verify_ancestors(DEST, rel)
        path = DEST / rel
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or path.is_symlink() or \
                info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600 or \
                info.st_size != 0 or file_hash_nofollow(path) != EMPTY_SHA256:
            reject('generated private config changed')


def verify_no_extra_destination(items):
    expected = {item['path'] for item in items} | set(GENERATED_EMPTY_FILES)
    expected_dirs = set()
    for name in expected:
        parts = Path(name).parts
        expected_dirs.update(Path(*parts[:index]).as_posix()
                             for index in range(1, len(parts)))
    expected_dirs.update(GENERATED_DIRS)
    observed_files, observed_dirs = set(), set()
    def walk(directory):
        with os.scandir(directory) as entries:
            for entry in entries:
                child = Path(entry.path)
                rel = child.relative_to(DEST).as_posix()
                if entry.is_symlink() or entry.is_file(follow_symlinks=False):
                    observed_files.add(rel)
                elif entry.is_dir(follow_symlinks=False):
                    observed_dirs.add(rel)
                    walk(child)
                else:
                    reject('special entry in copy')
    walk(DEST)
    if observed_files != expected or observed_dirs != expected_dirs:
        reject('destination contains missing or extra paths')
    verify_generated_private()


def write_json_exclusive(path, value):
    receipt_names = {'p0-source-allowed-before.json', 'p0-dependency-before.json',
                     'p0-copy-before.json', 'p0-source-allowed-after.json',
                     'p0-dependency-after.json', 'p0-terminal.json'}
    if path.parent != EVIDENCE or path.name not in receipt_names:
        reject('unbound receipt output path')
    evidence_info = EVIDENCE.lstat()
    if not stat.S_ISDIR(evidence_info.st_mode) or EVIDENCE.is_symlink() or \
            EVIDENCE.resolve() != EVIDENCE or evidence_info.st_uid != os.getuid() or \
            stat.S_IMODE(evidence_info.st_mode) != 0o700:
        reject('evidence directory not private')
    encoded = (json.dumps(value, ensure_ascii=False, sort_keys=True,
                          separators=(',', ':')) + '\n').encode()
    if len(encoded) > 32 * 1024 ** 2:
        reject('receipt exceeds bounded size')
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        offset = 0
        while offset < len(encoded):
            offset += os.write(fd, encoded[offset:])
        os.fsync(fd)
    finally:
        os.close(fd)
    directory_fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(directory_fd)
    finally:
        os.close(directory_fd)


def verify_binding(role, binding):
    expected = ROLE_PATHS.get(role)
    if expected is None or not isinstance(binding, dict) or \
            binding.get('path') != str(expected):
        reject('R6 binding role path unresolved: ' + role)
    digest = binding.get('sha256')
    if not isinstance(digest, str) or len(digest) != 64 or \
            set(digest) - HEX:
        reject('invalid binding SHA')
    if file_hash_nofollow(expected) != digest:
        reject('bound artifact changed: ' + role)


def validate_receipt_candidate(receipt_path):
    # Must never be called until R6 QA defines exact positive scope-QA and
    # original owner message verification. A local JSON cannot prove authorship.
    if receipt_path != SCOPE / 'P0-OWNER-RECEIPT-R6.json':
        reject('unexpected receipt path')
    receipt_info = receipt_path.lstat()
    if not stat.S_ISREG(receipt_info.st_mode) or receipt_path.is_symlink() or \
            receipt_path.resolve() != receipt_path or \
            receipt_info.st_uid != os.getuid() or \
            stat.S_IMODE(receipt_info.st_mode) & 0o077:
        reject('receipt not private canonical regular file')
    receipt = json.loads(receipt_path.read_text(encoding='utf8'))
    if receipt.get('schema') != 'folego-h5-g0-r6-p0-owner-receipt-v1' or \
            receipt.get('decisionCode') != 'H5-G0-BUILD-ISOLATE-R6-P0-AUTORIZAR' or \
            receipt.get('zeroRetry') is not True or \
            receipt.get('copyRoot') != str(DEST) or \
            receipt.get('maxPreparationSeconds') != PREP_SECONDS or \
            receipt.get('maxCleanupSeconds') != 300 or \
            receipt.get('maxIncrementalBytes') != CAP_BYTES:
        reject('receipt scope mismatch')
    for role in ROLE_PATHS:
        verify_binding(role, receipt.get('bindings', {}).get(role))
    reject('ORIGINAL_OWNER_MESSAGE_AND_POSITIVE_QA_NOT_VERIFIABLE_YET')


def free_bytes(path):
    space = os.statvfs(path)
    return space.f_bavail * space.f_frsize


def check_budget(deadline, start_free, logical_written):
    if time.monotonic() > deadline:
        reject('P0 preparation deadline exceeded')
    if logical_written > CAP_BYTES or start_free - free_bytes(DEST.parent) > CAP_BYTES:
        reject('P0 incremental byte cap exceeded')


def reserve_private_roots():
    if DEST.exists() or DEST.is_symlink():
        reject('copy root already exists; zero retry')
    if EVIDENCE.exists() or EVIDENCE.is_symlink():
        reject('P0 evidence destination already exists; zero retry')
    parent = DEST.parent
    if parent.resolve() != parent or SOURCE.resolve() != SOURCE or \
            GATE.resolve() != GATE or parent.stat().st_dev != GATE.stat().st_dev:
        reject('noncanonical or different-device destination')
    if free_bytes(parent) < FLOOR_BYTES:
        reject('below 6 GiB free-space floor')
    os.mkdir(DEST, 0o700)
    fsync_directory(parent)
    root_info = DEST.lstat()
    if not stat.S_ISDIR(root_info.st_mode) or DEST.is_symlink() or \
            DEST.resolve() != DEST or root_info.st_uid != os.getuid() or \
            stat.S_IMODE(root_info.st_mode) != 0o700:
        reject('reserved root is not private')
    os.mkdir(EVIDENCE, 0o700)
    fsync_directory(GATE)
    evidence_info = EVIDENCE.lstat()
    if not stat.S_ISDIR(evidence_info.st_mode) or EVIDENCE.is_symlink() or \
            evidence_info.st_uid != os.getuid() or \
            stat.S_IMODE(evidence_info.st_mode) != 0o700:
        reject('reserved evidence is not private')


def manifest_receipt(schema, attempt_id, owner_sha, binding_sha, rows):
    return {'schema': schema, 'attemptId': attempt_id,
            'ownerReceiptSha256': owner_sha, 'bindingR6Sha256': binding_sha,
            'items': rows, 'status': 'CANDIDATE_QA_REQUIRED'}


def generated_rows():
    rows = [{'path': name, 'type': 'directory', 'mode': '0o700',
             'purpose': 'private-build-environment'} for name in GENERATED_DIRS]
    rows.extend({'path': name, 'type': 'file', 'mode': '0o600',
                 'size': 0, 'sha256': EMPTY_SHA256,
                 'purpose': 'empty-private-npm-config'}
                for name in GENERATED_EMPTY_FILES)
    return rows


def transaction_body(receipt_path):
    """Unreachable source design until exact R7 QA, binding and owner proof exist."""
    started = time.monotonic()
    deadline = started + PREP_SECONDS
    # The receipt verifier currently always rejects after checking known roles.
    receipt = validate_receipt_candidate(receipt_path)
    first = read_manifest(SCOPE / 'copy-allowlist.json',
                          'folego-r6-first-party-allowlist-candidate-v1',
                          'first-party')
    dependencies = read_manifest(SCOPE / 'dependency-allowlist.json',
                                 'folego-r6-dependency-allowlist-candidate-v1',
                                 'dependency')
    selected = first + dependencies
    paths = {item['path'] for item in selected}
    if len(paths) != len(selected):
        reject('overlapping manifest path')
    start_free = free_bytes(DEST.parent)
    if start_free < FLOOR_BYTES:
        reject('insufficient preflight free space')
    reserve_private_roots()
    written = 0
    phase = 'source-before'
    first_before = dependency_before = None
    try:
        first_before = inventory_selected(first, 'first-party', SOURCE, deadline)
        dependency_before = inventory_selected(dependencies, 'dependency', SOURCE, deadline)
        check_budget(deadline, start_free, written)
        phase = 'regular-copy'
        copied = []
        for item in selected:
            if item['type'] != 'file':
                continue
            row = copy_regular(item, 'dependency' if item['path'].startswith('node_modules/')
                               else 'first-party', paths, deadline, written)
            copied.append(row)
            written += row['size']
            check_budget(deadline, start_free, written)
        phase = 'symlink-replay'
        for item in dependencies:
            if item['type'] == 'symlink':
                copied.append(replay_dependency_symlink(item, paths))
            check_budget(deadline, start_free, written)
        phase = 'private-environment'
        create_generated_private()
        verify_no_extra_destination(selected)
        check_budget(deadline, start_free, written)
        phase = 'copy-and-source-verify'
        first_copy = inventory_selected(first, 'first-party', DEST, deadline)
        dependency_copy = inventory_selected(dependencies, 'dependency', DEST, deadline)
        if first_copy != first_before or dependency_copy != dependency_before:
            reject('source to copy identity mismatch')
        first_after = inventory_selected(first, 'first-party', SOURCE, deadline)
        dependency_after = inventory_selected(dependencies, 'dependency', SOURCE, deadline)
        if first_after != first_before or dependency_after != dependency_before:
            reject('source changed during P0')
        copy_before = sorted(first_copy + dependency_copy + generated_rows(),
                             key=lambda item: item['path'])
        check_budget(deadline, start_free, written)
        phase = 'evidence-commit'
        bound = {'attemptId': receipt['attemptId'],
                 'ownerSha': receipt['ownerDecisionSha256'],
                 'bindingSha': receipt['bindings']['bindingR6']['sha256']}
        receipts = (
            ('p0-source-allowed-before.json', 'folego-r7-source-before-v1', first_before),
            ('p0-dependency-before.json', 'folego-r7-dependency-before-v1', dependency_before),
            ('p0-copy-before.json', 'folego-r7-copy-before-v1', copy_before),
            ('p0-source-allowed-after.json', 'folego-r7-source-after-v1', first_after),
            ('p0-dependency-after.json', 'folego-r7-dependency-after-v1', dependency_after),
        )
        for filename, schema, rows in receipts:
            value = manifest_receipt(schema, bound['attemptId'], bound['ownerSha'],
                                     bound['bindingSha'], rows)
            encoded_size = len(json.dumps(value, ensure_ascii=False).encode())
            if written + encoded_size > CAP_BYTES:
                reject('evidence would exceed byte cap')
            write_json_exclusive(EVIDENCE / filename, value)
            written += encoded_size
            check_budget(deadline, start_free, written)
        write_json_exclusive(EVIDENCE / 'p0-terminal.json',
                             {'schema': 'folego-r7-p0-terminal-v1', **bound,
                              'status': 'P0_COPY_CANDIDATE_QA_REQUIRED',
                              'logicalWrittenBytes': written,
                              'elapsedSeconds': time.monotonic() - started,
                              'zeroRetry': True})
    except BaseException as error:
        # Preserve the partial private root and the first failure. No retry or
        # automatic deletion/restoration is attempted by this source candidate.
        if EVIDENCE.is_dir():
            try:
                write_json_exclusive(EVIDENCE / 'p0-terminal.json',
                                     {'schema': 'folego-r7-p0-terminal-v1',
                                      'status': 'NO_GO', 'phase': phase,
                                      'reason': str(error)[:500],
                                      'elapsedSeconds': time.monotonic() - started,
                                      'zeroRetry': True})
            except Exception:
                pass
        raise


def main():
    # This guard is intentionally first. R7 literal allowlists, positive QA,
    # binding and independently verified owner decision do not exist. The
    # transaction body is reviewable source, not an execution path.
    reject('R7_P0_SCOPE_QA_BINDING_AND_OWNER_RECEIPT_NOT_FROZEN')


if __name__ == '__main__':
    main()
