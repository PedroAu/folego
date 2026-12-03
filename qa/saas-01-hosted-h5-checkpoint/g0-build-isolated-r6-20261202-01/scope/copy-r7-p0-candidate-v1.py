"""R7 P0 isolated byte-copy candidate. Source review only; never executable yet.

No R7 literal allowlist, positive QA, owner attestation or trusted verifier key
exists. The public entrypoint rejects before any file or destination operation.
"""

import hashlib
import json
import os
import posixpath
import select
import signal
import stat
import sys
import time
from pathlib import Path

SOURCE = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
GATE = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01'
SCOPE = GATE / 'scope'
EVIDENCE = GATE / 'evidence-r7'
DEST = SOURCE.parent / '.folego-h5-g0-r7-20261202-01'
TMP_REL = '.sanitized-home/tmp'
PREP_SECONDS = 30 * 60
CLEANUP_SECONDS = 5 * 60
CAP_BYTES = 2 * 1024 ** 3
FLOOR_BYTES = 6 * 1024 ** 3
TERMINAL_RESERVE = 64 * 1024
EMPTY_SHA256 = hashlib.sha256(b'').hexdigest()
HEX = frozenset('0123456789abcdef')
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
REGULAR_READ_FLAGS = os.O_RDONLY | os.O_NOFOLLOW
GENERATED_DIRS = ('.sanitized-home', '.sanitized-home/cache',
                  '.sanitized-home/config', '.sanitized-home/npm-cache', TMP_REL)
EMPTY_CONFIG_FILES = ('.sanitized-home/npmrc', '.sanitized-home/global-npmrc')
ISOLATION_BINDING_REL = '.folego-r7-isolation-binding.json'
GENERATED_FILES = EMPTY_CONFIG_FILES + (ISOLATION_BINDING_REL,)
GENERATED_SET = frozenset(GENERATED_DIRS + GENERATED_FILES)
RECEIPT_NAMES = frozenset({'source-allowed-before.json', 'dependency-before.json',
                           'copy-before.json', 'source-allowed-after.json',
                           'dependency-after.json', 'p0-terminal.json',
                           'p0-watchdog-no-go.json'})
ROLE_PATHS = {
    'planR6': SOURCE / 'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R6-2026-12-02.md',
    'planR7': SOURCE / 'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R7-2026-12-02.md',
    'copier': Path(__file__).resolve(),
    # These must be populated only by a separately QA-reviewed R7 freeze.
    'firstPartyR7': SCOPE / 'copy-allowlist-r7.json',
    'dependencyR7': SCOPE / 'dependency-allowlist-r7.json',
    'setupOutputsR7': SCOPE / 'setup-outputs-r7.json',
    'bindingR7': None,
    'positiveScopeQaR7': None, 'signedOwnerPreflight': None,
    'signedQaPreflight': None,
}
TRUSTED_PREFLIGHT_PUBLIC_KEY = None


def refuse(reason):
    raise RuntimeError('R7_P0_COPY_REFUSED:' + reason)


def safe_rel(raw, role):
    if not isinstance(raw, str) or not raw or '\\' in raw or raw.startswith('/'):
        refuse('invalid relative path')
    parts = raw.split('/')
    if any(p in ('', '.', '..') for p in parts):
        refuse('path traversal')
    if any(p.lower().startswith(('.env', '.dev.vars')) or p.lower() in
           {'.npmrc', '.wrangler', 'credentials.json', 'auth-profile.json',
            'secrets.json'} or p.lower().endswith(('.pem', '.crt', '.key', '.p12', '.pfx'))
           for p in parts):
        refuse('prohibited basename')
    if raw in GENERATED_SET or parts[0] == '.sanitized-home':
        refuse('generated-private namespace collision')
    if role == 'first-party':
        if parts[0] in {'node_modules', 'tests', 'qa', 'dist', '.browser-dist'} or \
                raw == 'app/shell.ts' or raw.startswith('public/assets/'):
            refuse('first-party exclusion')
    elif role == 'dependency':
        if parts[0] != 'node_modules' or len(parts) < 2 or \
                'saas-01-worker-sink-checkpoint' in (p.lower() for p in parts):
            refuse('dependency outside allowed role')
        # Third-party package-internal tests/ and qa/ are literal dependencies.
    else:
        refuse('unknown role')
    return tuple(parts)


def validate_manifest_names(data, role):
    schema = ('folego-r7-first-party-allowlist-candidate-v1' if role == 'first-party'
              else 'folego-r7-dependency-allowlist-candidate-v1')
    if not isinstance(data, dict) or data.get('schema') != schema or \
            not isinstance(data.get('items'), list):
        refuse('R7 manifest schema missing')
    seen = []
    for item in data['items']:
        if not isinstance(item, dict):
            refuse('invalid manifest item')
        safe_rel(item.get('path'), role)
        if item.get('type') not in ('file', 'symlink') or \
                (role == 'first-party' and item['type'] != 'file'):
            refuse('invalid manifest type')
        if item['type'] == 'file' and (type(item.get('size')) is not int or
                                      item['size'] < 0 or not isinstance(item.get('mode'), str)):
            refuse('invalid regular-file metadata')
        if item['type'] == 'symlink' and not isinstance(item.get('target'), str):
            refuse('invalid symlink metadata')
        seen.append(item['path'])
    if seen != sorted(set(seen)):
        refuse('manifest order or duplicate')
    return data['items']


def require_binding(role, entry):
    expected = ROLE_PATHS.get(role)
    if expected is None or not isinstance(entry, dict) or entry.get('path') != str(expected):
        refuse('unresolved exact role binding:' + role)
    digest = entry.get('sha256')
    if not isinstance(digest, str) or len(digest) != 64 or set(digest) - HEX:
        refuse('invalid role digest:' + role)
    # Bound-file hashing is intentionally unavailable until signed preflight.
    return digest


def validate_signed_preflight(receipt):
    """Exact candidate contract; without a trust root no JSON is authorization."""
    if not isinstance(receipt, dict) or receipt.get('schema') != 'folego-h5-g0-r7-p0-receipt-v1' or \
            receipt.get('decisionCode') != 'H5-G0-BUILD-ISOLATE-R7-P0-AUTORIZAR' or \
            receipt.get('expectedCurrentRoot') != str(SOURCE) or \
            receipt.get('isolatedRoot') != str(DEST) or \
            receipt.get('tmpDir') != str(DEST / TMP_REL) or \
            receipt.get('zeroRetry') is not True or \
            receipt.get('maxPreparationSeconds') != PREP_SECONDS or \
            receipt.get('maxCleanupSeconds') != CLEANUP_SECONDS or \
            receipt.get('maxIncrementalBytes') != CAP_BYTES or \
            receipt.get('minimumFreeBytes') != FLOOR_BYTES:
        refuse('R7 receipt scope mismatch')
    bindings = receipt.get('bindings')
    if not isinstance(bindings, dict) or set(bindings) != set(ROLE_PATHS):
        refuse('R7 role set mismatch')
    for role in ROLE_PATHS:
        require_binding(role, bindings[role])
    if TRUSTED_PREFLIGHT_PUBLIC_KEY is None:
        refuse('external owner/QA signature trust root absent')
    # Future revision must verify detached signatures over the original owner
    # message, positive QA decision and exact binding, never self-asserted JSON.
    refuse('external signature verifier not implemented')


def open_absolute_dir(path, private=False):
    """Hold each ancestor by fd; never follow a symlink or path alias."""
    if not path.is_absolute() or str(path) != os.path.normpath(str(path)):
        refuse('noncanonical absolute directory')
    fd = os.open('/', DIR_FLAGS)
    try:
        for component in path.parts[1:]:
            next_fd = os.open(component, DIR_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = next_fd
        info = os.fstat(fd)
        if not stat.S_ISDIR(info.st_mode) or \
                (private and (info.st_uid != os.getuid() or
                              stat.S_IMODE(info.st_mode) != 0o700)):
            refuse('directory identity or private mode mismatch')
        return fd
    except BaseException:
        os.close(fd)
        raise


def open_parent(root_fd, parts, create=False, private=False):
    fd = os.dup(root_fd)
    try:
        root_dev = os.fstat(root_fd).st_dev
        for component in parts[:-1]:
            if create:
                try:
                    os.mkdir(component, 0o700, dir_fd=fd)
                    os.fsync(fd)
                except FileExistsError:
                    pass
            next_fd = os.open(component, DIR_FLAGS, dir_fd=fd)
            info = os.fstat(next_fd)
            if not stat.S_ISDIR(info.st_mode) or info.st_dev != root_dev or \
                    (private and (info.st_uid != os.getuid() or
                                  stat.S_IMODE(info.st_mode) != 0o700)):
                os.close(next_fd)
                refuse('unsafe directory ancestor')
            os.close(fd)
            fd = next_fd
        return fd
    except BaseException:
        os.close(fd)
        raise


def read_hash_at(parent_fd, basename, deadline):
    fd = os.open(basename, REGULAR_READ_FLAGS, dir_fd=parent_fd)
    try:
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode):
            refuse('nonregular hash target')
        digest = hashlib.sha256()
        while True:
            if time.monotonic() >= deadline:
                refuse('hash deadline')
            block = os.read(fd, 1024 * 1024)
            if not block:
                break
            digest.update(block)
        after = os.fstat(fd)
        if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != \
                (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
            refuse('file changed while hashed')
        return digest.hexdigest(), after
    finally:
        os.close(fd)


class Budget:
    def __init__(self, parent_fd, started):
        self.started = started
        self.prep_deadline = self.started + PREP_SECONDS
        self.cleanup_deadline = self.prep_deadline + CLEANUP_SECONDS
        space = os.fstatvfs(parent_fd)
        self.free_start = space.f_bavail * space.f_frsize
        if self.free_start < FLOOR_BYTES:
            refuse('below 6 GiB free-space floor')
        self.charged = 0
        self.parent_fd = parent_fd

    def charge(self, count, terminal=False):
        if count < 0 or self.charged + count > CAP_BYTES - (0 if terminal else TERMINAL_RESERVE):
            refuse('2 GiB charged-byte cap')
        self.charged += count
        self.check(cleanup=terminal)

    def check(self, cleanup=False):
        if time.monotonic() >= (self.cleanup_deadline if cleanup else self.prep_deadline):
            refuse('P0 cleanup deadline' if cleanup else '30-minute preparation deadline')
        space = os.fstatvfs(self.parent_fd)
        if self.free_start - space.f_bavail * space.f_frsize > CAP_BYTES:
            refuse('2 GiB physical free-space delta')


def copy_regular_at(source_fd, dest_fd, item, role, budget):
    parts = safe_rel(item['path'], role)
    src_parent = open_parent(source_fd, parts)
    dst_parent = open_parent(dest_fd, parts, create=True, private=True)
    try:
        src = os.open(parts[-1], REGULAR_READ_FLAGS, dir_fd=src_parent)
        try:
            info = os.fstat(src)
            if not stat.S_ISREG(info.st_mode) or info.st_size != item['size'] or \
                    oct(stat.S_IMODE(info.st_mode)) != item['mode']:
                refuse('source metadata drift')
            dst = os.open(parts[-1], os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                          os.O_NOFOLLOW, 0o600, dir_fd=dst_parent)
            try:
                streamed = hashlib.sha256()
                while True:
                    budget.check()
                    block = os.read(src, 1024 * 1024)
                    if not block:
                        break
                    budget.charge(len(block))
                    streamed.update(block)
                    view = memoryview(block)
                    while view:
                        written = os.write(dst, view)
                        if written <= 0:
                            refuse('short copy write')
                        view = view[written:]
                os.fchmod(dst, stat.S_IMODE(info.st_mode))
                os.fsync(dst)
            finally:
                os.close(dst)
            os.fsync(dst_parent)
        finally:
            os.close(src)
        expected = streamed.hexdigest()
        source_sha, _ = read_hash_at(src_parent, parts[-1], budget.prep_deadline)
        dest_sha, dest_info = read_hash_at(dst_parent, parts[-1], budget.prep_deadline)
        if source_sha != expected or dest_sha != expected or \
                oct(stat.S_IMODE(dest_info.st_mode)) != item['mode']:
            refuse('source/destination byte mismatch')
        return {'path': item['path'], 'type': 'file', 'size': info.st_size,
                'mode': item['mode'], 'sha256': expected}
    finally:
        os.close(src_parent)
        os.close(dst_parent)


def replay_symlink_at(source_fd, dest_fd, item, allowed_files):
    parts = safe_rel(item['path'], 'dependency')
    src_parent = open_parent(source_fd, parts)
    dst_parent = open_parent(dest_fd, parts, create=True, private=True)
    try:
        source_text = os.readlink(parts[-1], dir_fd=src_parent)
        if source_text != item['target'] or posixpath.isabs(source_text):
            refuse('symlink text or absolute target changed')
        normalized = posixpath.normpath(posixpath.join(posixpath.dirname(item['path']),
                                                   source_text))
        if not normalized.startswith('node_modules/') or normalized not in allowed_files or \
                normalized != item.get('normalizedTargetPath'):
            refuse('symlink target outside literal dependency files')
        target_parts = safe_rel(normalized, 'dependency')
        target_src_parent = open_parent(source_fd, target_parts)
        target_dst_parent = open_parent(dest_fd, target_parts)
        try:
            for parent_fd in (target_src_parent, target_dst_parent):
                info = os.stat(target_parts[-1], dir_fd=parent_fd, follow_symlinks=False)
                if not stat.S_ISREG(info.st_mode):
                    refuse('symlink target not direct regular file')
        finally:
            os.close(target_src_parent)
            os.close(target_dst_parent)
        os.symlink(source_text, parts[-1], dir_fd=dst_parent)
        os.fsync(dst_parent)
        if os.readlink(parts[-1], dir_fd=dst_parent) != source_text:
            refuse('copied symlink text mismatch')
    finally:
        os.close(src_parent)
        os.close(dst_parent)


def validate_setup_outputs(data):
    expected_dirs = {str(DEST / name) for name in GENERATED_DIRS}
    expected_configs = {str(DEST / name) for name in EMPTY_CONFIG_FILES}
    if data.get('schema') != 'folego-r7-private-setup-candidate-v1' or \
            data.get('planVersion') != 'R7' or data.get('copyRoot') != str(DEST):
        refuse('R7 setup schema/root mismatch')
    binding = data.get('binding')
    fields = {'schemaVersion': 'R7', 'planVersion': 'R7',
              'sourceRoot': str(SOURCE), 'isolatedRoot': str(DEST),
              'tmpDir': str(DEST / TMP_REL)}
    if not isinstance(binding, dict) or binding.get('path') != str(DEST / ISOLATION_BINDING_REL) or \
            binding.get('mode') != '0o600' or binding.get('maxBytes') != 4096 or \
            binding.get('fields') != fields:
        refuse('R7 isolation binding setup mismatch')
    if len(data.get('directories', [])) != len(expected_dirs) or \
            {row.get('path') for row in data.get('directories', [])} != expected_dirs or \
            any(row.get('mode') != '0o700' for row in data['directories']):
        refuse('R7 generated directory setup mismatch')
    if len(data.get('emptyFiles', [])) != len(expected_configs) or \
            {row.get('path') for row in data.get('emptyFiles', [])} != expected_configs or \
            any(row.get('mode') != '0o600' or row.get('size') != 0
                for row in data['emptyFiles']):
        refuse('R7 generated config setup mismatch')
    encoded = (json.dumps(fields, sort_keys=True, separators=(',', ':')) + '\n').encode()
    if len(encoded) > 4096:
        refuse('R7 isolation binding exceeds 4096 bytes')
    return encoded


def generated_private_at(dest_fd, budget, binding_bytes):
    for name in GENERATED_DIRS:
        parts = tuple(name.split('/'))
        parent = open_parent(dest_fd, parts, create=True, private=True)
        try:
            os.mkdir(parts[-1], 0o700, dir_fd=parent)
            os.fsync(parent)
            child = os.open(parts[-1], DIR_FLAGS, dir_fd=parent)
            try:
                info = os.fstat(child)
                if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
                    refuse('generated directory not private')
                os.fsync(child)
            finally:
                os.close(child)
        finally:
            os.close(parent)
    for name in EMPTY_CONFIG_FILES:
        parts = tuple(name.split('/'))
        parent = open_parent(dest_fd, parts, private=True)
        try:
            fd = os.open(parts[-1], os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                         os.O_NOFOLLOW, 0o600, dir_fd=parent)
            try:
                os.fchmod(fd, 0o600)
                os.fsync(fd)
            finally:
                os.close(fd)
            os.fsync(parent)
        finally:
            os.close(parent)
    budget.charge(len(binding_bytes))
    fd = os.open(ISOLATION_BINDING_REL, os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                 os.O_NOFOLLOW, 0o600, dir_fd=dest_fd)
    try:
        os.fchmod(fd, 0o600)
        view = memoryview(binding_bytes)
        while view:
            count = os.write(fd, view)
            if count <= 0:
                refuse('isolation binding short write')
            view = view[count:]
        os.fsync(fd)
    finally:
        os.close(fd)
    os.fsync(dest_fd)


def walk_names_at(root_fd):
    files, dirs = set(), set()
    def descend(fd, prefix):
        with os.scandir(fd) as entries:
            for entry in entries:
                rel = f'{prefix}/{entry.name}' if prefix else entry.name
                info = entry.stat(follow_symlinks=False)
                if stat.S_ISDIR(info.st_mode):
                    dirs.add(rel)
                    child = os.open(entry.name, DIR_FLAGS, dir_fd=fd)
                    try:
                        descend(child, rel)
                    finally:
                        os.close(child)
                elif stat.S_ISREG(info.st_mode) or stat.S_ISLNK(info.st_mode):
                    files.add(rel)
                else:
                    refuse('special destination entry')
    descend(root_fd, '')
    return files, dirs


def verify_final_names_at(root_fd, first, dependencies, binding_sha, binding_size):
    expected_files = {item['path'] for item in first + dependencies} | set(GENERATED_FILES)
    expected_dirs = set(GENERATED_DIRS)
    for name in expected_files:
        pieces = name.split('/')
        expected_dirs.update('/'.join(pieces[:index]) for index in range(1, len(pieces)))
    actual_files, actual_dirs = walk_names_at(root_fd)
    if actual_files != expected_files or actual_dirs != expected_dirs:
        refuse('missing or extra destination path')
    for name in GENERATED_DIRS:
        parts = tuple(name.split('/'))
        parent = open_parent(root_fd, parts, private=True)
        try:
            child = os.open(parts[-1], DIR_FLAGS, dir_fd=parent)
            try:
                info = os.fstat(child)
                if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
                    refuse('generated directory owner or mode drift')
            finally:
                os.close(child)
        finally:
            os.close(parent)
    for name in EMPTY_CONFIG_FILES:
        parts = tuple(name.split('/'))
        parent = open_parent(root_fd, parts, private=True)
        try:
            digest, info = read_hash_at(parent, parts[-1], time.monotonic() + 60)
            if digest != EMPTY_SHA256 or info.st_size or info.st_uid != os.getuid() or \
                    stat.S_IMODE(info.st_mode) != 0o600:
                refuse('generated config not empty and private')
        finally:
            os.close(parent)
    digest, info = read_hash_at(root_fd, ISOLATION_BINDING_REL,
                                time.monotonic() + 60)
    if digest != binding_sha or info.st_size != binding_size or \
            info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
        refuse('isolation binding bytes or mode drift')


def generated_manifest_rows(binding_sha, binding_size):
    rows = [{'path': name, 'type': 'directory', 'mode': '0o700',
             'purpose': 'private-build-environment'} for name in GENERATED_DIRS]
    rows.extend({'path': name, 'type': 'file', 'size': 0, 'mode': '0o600',
                 'sha256': EMPTY_SHA256, 'purpose': 'empty-private-npm-config'}
                for name in EMPTY_CONFIG_FILES)
    rows.append({'path': ISOLATION_BINDING_REL, 'type': 'file',
                 'size': binding_size, 'mode': '0o600', 'sha256': binding_sha,
                 'purpose': 'R7-isolation-root-binding'})
    return rows


def write_receipt_at(evidence_fd, name, payload, budget, terminal=False):
    if name not in RECEIPT_NAMES:
        refuse('unbound evidence name')
    encoded = (json.dumps(payload, sort_keys=True, separators=(',', ':')) + '\n').encode()
    if len(encoded) > 32 * 1024 ** 2:
        refuse('receipt exceeds 32 MiB')
    if terminal and len(encoded) > TERMINAL_RESERVE:
        refuse('terminal exceeds reserved 64 KiB')
    budget.charge(len(encoded), terminal=terminal)
    fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                 0o600, dir_fd=evidence_fd)
    try:
        view = memoryview(encoded)
        while view:
            written = os.write(fd, view)
            if written <= 0:
                refuse('short receipt write')
            view = view[written:]
        os.fsync(fd)
    finally:
        os.close(fd)
    os.fsync(evidence_fd)


def inventory_at(root_fd, items, role, deadline):
    rows = []
    for item in items:
        if time.monotonic() >= deadline:
            refuse('inventory deadline')
        parts = safe_rel(item['path'], role)
        parent = open_parent(root_fd, parts)
        try:
            if item['type'] == 'file':
                digest, info = read_hash_at(parent, parts[-1], deadline)
                if info.st_size != item['size'] or \
                        oct(stat.S_IMODE(info.st_mode)) != item['mode']:
                    refuse('inventory file metadata drift')
                rows.append({'path': item['path'], 'type': 'file',
                             'size': info.st_size, 'mode': item['mode'],
                             'sha256': digest})
            else:
                text = os.readlink(parts[-1], dir_fd=parent)
                info = os.stat(parts[-1], dir_fd=parent, follow_symlinks=False)
                if not stat.S_ISLNK(info.st_mode) or text != item['target']:
                    refuse('inventory symlink metadata drift')
                rows.append({'path': item['path'], 'type': 'symlink',
                             'target': text, 'normalizedTargetPath': item['normalizedTargetPath']})
        finally:
            os.close(parent)
    return rows


def load_bound_json(role, entry, deadline):
    # The trusted preflight must first verify exact R7 role/path/hash and the
    # original owner and QA signatures. This function cannot bypass it.
    digest = require_binding(role, entry)
    expected = ROLE_PATHS[role]
    parent = open_absolute_dir(expected.parent)
    try:
        fd = os.open(expected.name, REGULAR_READ_FLAGS, dir_fd=parent)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_size > 32 * 1024 ** 2:
                refuse('bound JSON not regular or too large')
            raw = os.read(fd, info.st_size + 1)
            after = os.fstat(fd)
        finally:
            os.close(fd)
        if len(raw) != info.st_size or (info.st_dev, info.st_ino, info.st_size,
                                       info.st_mtime_ns) != (after.st_dev,
                                       after.st_ino, after.st_size, after.st_mtime_ns):
            refuse('bound JSON changed while read')
        if hashlib.sha256(raw).hexdigest() != digest or time.monotonic() >= deadline:
            refuse('bound JSON hash/deadline mismatch')
        return json.loads(raw)
    finally:
        os.close(parent)


def reserve_roots_at(parent_fd, gate_fd):
    if os.fstat(parent_fd).st_dev != os.fstat(gate_fd).st_dev:
        refuse('isolated root and evidence on different devices')
    gate_info = os.fstat(gate_fd)
    if gate_info.st_uid != os.getuid() or stat.S_IMODE(gate_info.st_mode) & 0o022:
        refuse('evidence parent is writable by another principal')
    os.mkdir(DEST.name, 0o700, dir_fd=parent_fd)
    os.fsync(parent_fd)
    isolated_fd = os.open(DEST.name, DIR_FLAGS, dir_fd=parent_fd)
    try:
        isolated = os.fstat(isolated_fd)
        if isolated.st_uid != os.getuid() or stat.S_IMODE(isolated.st_mode) != 0o700:
            refuse('new root not private')
        os.mkdir(EVIDENCE.name, 0o700, dir_fd=gate_fd)
        os.fsync(gate_fd)
        evidence_fd = os.open(EVIDENCE.name, DIR_FLAGS, dir_fd=gate_fd)
        evidence = os.fstat(evidence_fd)
        if evidence.st_uid != os.getuid() or stat.S_IMODE(evidence.st_mode) != 0o700:
            os.close(evidence_fd)
            refuse('new evidence not private')
        return isolated_fd, evidence_fd
    except BaseException:
        os.close(isolated_fd)
        raise


def run_attempt_candidate(receipt, watchdog_write_fd):
    """Unreachable until external signed preflight and new R7 QA exist."""
    started = time.monotonic()  # Before the first precheck.
    validate_signed_preflight(receipt)  # Always refuses in this source.
    source_fd = open_absolute_dir(SOURCE)
    parent_fd = open_absolute_dir(DEST.parent)
    gate_fd = open_absolute_dir(GATE)
    isolated_fd = evidence_fd = None
    budget = Budget(parent_fd, started)
    phase = 'preflight'
    first_error = None
    try:
        first = validate_manifest_names(load_bound_json('firstPartyR7',
             receipt['bindings']['firstPartyR7'], budget.prep_deadline), 'first-party')
        dependencies = validate_manifest_names(load_bound_json('dependencyR7',
             receipt['bindings']['dependencyR7'], budget.prep_deadline), 'dependency')
        setup = load_bound_json('setupOutputsR7',
                                receipt['bindings']['setupOutputsR7'],
                                budget.prep_deadline)
        binding_bytes = validate_setup_outputs(setup)
        binding_sha = hashlib.sha256(binding_bytes).hexdigest()
        selected = first + dependencies
        names = [item['path'] for item in selected]
        if len(names) != len(set(names)) or \
                any(name in GENERATED_SET or name.startswith('.sanitized-home/')
                    for name in names):
            refuse('source/generated namespace collision')
        allowed_files = {item['path'] for item in dependencies if item['type'] == 'file'}
        phase = 'source-before'
        first_before = inventory_at(source_fd, first, 'first-party', budget.prep_deadline)
        dep_before = inventory_at(source_fd, dependencies, 'dependency', budget.prep_deadline)
        budget.check()
        phase = 'reserve'
        isolated_fd, evidence_fd = reserve_roots_at(parent_fd, gate_fd)
        phase = 'copy-regular'
        for item in selected:
            if item['type'] == 'file':
                role = 'dependency' if item['path'].startswith('node_modules/') else 'first-party'
                copy_regular_at(source_fd, isolated_fd, item, role, budget)
        phase = 'symlink-replay'
        for item in dependencies:
            if item['type'] == 'symlink':
                replay_symlink_at(source_fd, isolated_fd, item, allowed_files)
                budget.check()
        phase = 'generated-private'
        generated_private_at(isolated_fd, budget, binding_bytes)
        budget.check()
        phase = 'copy-verify'
        verify_final_names_at(isolated_fd, first, dependencies,
                              binding_sha, len(binding_bytes))
        first_copy = inventory_at(isolated_fd, first, 'first-party', budget.prep_deadline)
        dep_copy = inventory_at(isolated_fd, dependencies, 'dependency', budget.prep_deadline)
        if first_copy != first_before or dep_copy != dep_before:
            refuse('source to copy identity mismatch')
        first_after = inventory_at(source_fd, first, 'first-party', budget.prep_deadline)
        dep_after = inventory_at(source_fd, dependencies, 'dependency', budget.prep_deadline)
        if first_after != first_before or dep_after != dep_before:
            refuse('source drift during P0')
        phase = 'receipt-commit'
        common = {'schema': 'folego-h5-g0-r7-p0-manifest-v1',
                  'attemptId': receipt['attemptId'],
                  'ownerReceiptSha256': receipt['ownerReceiptSha256'],
                  'bindingR7Sha256': receipt['bindings']['bindingR7']['sha256']}
        receipts = (
            ('source-allowed-before.json', first_before),
            ('dependency-before.json', dep_before),
            ('copy-before.json', sorted(first_copy + dep_copy +
                                        generated_manifest_rows(binding_sha,
                                                                len(binding_bytes)),
                                        key=lambda x: x['path'])),
            ('source-allowed-after.json', first_after),
            ('dependency-after.json', dep_after))
        for name, rows in receipts:
            write_receipt_at(evidence_fd, name, {**common, 'items': rows}, budget)
        terminal = {**common, 'status': 'P0_COPY_CANDIDATE_QA_REQUIRED',
                    'generatedPrivateDirs': list(GENERATED_DIRS),
                    'generatedEmptyConfigsSha256': EMPTY_SHA256,
                    'isolationBindingSha256': binding_sha,
                    'chargedBytes': budget.charged,
                    'elapsedSeconds': time.monotonic() - started,
                    'zeroRetry': True}
        write_receipt_at(evidence_fd, 'p0-terminal.json', terminal, budget, terminal=True)
        os.write(watchdog_write_fd, b'P')  # Only after terminal fsync.
    except BaseException as error:
        first_error = str(error)[:500]
        if evidence_fd is not None:
            try:
                terminal = {'schema': 'folego-h5-g0-r7-p0-terminal-v1',
                            'status': 'NO_GO', 'phase': phase,
                            'reason': first_error, 'zeroRetry': True,
                            'elapsedSeconds': time.monotonic() - started}
                write_receipt_at(evidence_fd, 'p0-terminal.json', terminal,
                                 budget, terminal=True)
            except BaseException:
                pass  # A separate watchdog must write NO_GO or flag uncertainty.
        raise
    finally:
        for fd in (evidence_fd, isolated_fd, gate_fd, parent_fd, source_fd):
            if fd is not None:
                os.close(fd)


def open_watchdog_evidence_at(gate_fd):
    try:
        os.mkdir(EVIDENCE.name, 0o700, dir_fd=gate_fd)
        os.fsync(gate_fd)
    except FileExistsError:
        pass
    fd = os.open(EVIDENCE.name, DIR_FLAGS, dir_fd=gate_fd)
    info = os.fstat(fd)
    if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700 or \
            info.st_dev != os.fstat(gate_fd).st_dev:
        os.close(fd)
        refuse('watchdog evidence directory not private')
    return fd


def read_terminal_at(evidence_fd):
    fd = os.open('p0-terminal.json', REGULAR_READ_FLAGS, dir_fd=evidence_fd)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > 64 * 1024:
            refuse('terminal receipt invalid')
        raw = os.read(fd, info.st_size + 1)
        if len(raw) != info.st_size:
            refuse('terminal receipt changed')
        return json.loads(raw)
    finally:
        os.close(fd)


def watchdog_no_go_at(gate_fd, attempt_id, reason, survivors):
    evidence_fd = open_watchdog_evidence_at(gate_fd)
    try:
        payload = {'schema': 'folego-h5-g0-r7-p0-watchdog-v1',
                   'attemptId': attempt_id, 'status': 'NO_GO',
                   'reason': reason[:300], 'survivors': survivors,
                   'zeroRetry': True, 'atMonotonic': time.monotonic()}
        encoded = (json.dumps(payload, sort_keys=True, separators=(',', ':')) + '\n').encode()
        if len(encoded) > TERMINAL_RESERVE:
            refuse('watchdog terminal exceeds reserved bytes')
        fd = os.open('p0-watchdog-no-go.json', os.O_WRONLY | os.O_CREAT |
                     os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=evidence_fd)
        try:
            view = memoryview(encoded)
            while view:
                count = os.write(fd, view)
                if count <= 0:
                    refuse('watchdog terminal short write')
                view = view[count:]
            os.fsync(fd)
        finally:
            os.close(fd)
        os.fsync(evidence_fd)
    finally:
        os.close(evidence_fd)


def watchdog_protocol(read_fd, worker_pid, worker_pgid, gate_fd, attempt_id,
                      prep_deadline):
    """Candidate independent watchdog; launch/signature protocol remains gated."""
    if worker_pid <= 1 or worker_pgid != worker_pid or os.getpgid(worker_pid) != worker_pgid or \
            os.getpgrp() == worker_pgid:
        refuse('watchdog would signal an unowned process group')
    remaining = max(0, prep_deadline - time.monotonic())
    readable, _, _ = select.select([read_fd], [], [], remaining)
    if readable:
        signal_byte = os.read(read_fd, 1)
        if signal_byte == b'P':
            try:
                evidence_fd = open_watchdog_evidence_at(gate_fd)
                try:
                    terminal = read_terminal_at(evidence_fd)
                    if terminal.get('attemptId') == attempt_id and \
                            terminal.get('status') == 'P0_COPY_CANDIDATE_QA_REQUIRED':
                        return  # Parent reports candidate PASS after terminal fsync.
                finally:
                    os.close(evidence_fd)
            except (OSError, ValueError, KeyError):
                pass  # Invalid/missing terminal is a watchdog NO_GO.
    reason = 'deadline-or-worker-exit-without-valid-terminal'
    try:
        os.killpg(worker_pgid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    cleanup_deadline = time.monotonic() + CLEANUP_SECONDS
    while time.monotonic() < cleanup_deadline - 2:
        try:
            os.killpg(worker_pgid, 0)
        except ProcessLookupError:
            break
        time.sleep(0.2)
    try:
        os.killpg(worker_pgid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    survivors = False
    try:
        os.killpg(worker_pgid, 0)
        survivors = True
    except ProcessLookupError:
        pass
    watchdog_no_go_at(gate_fd, attempt_id, reason, survivors)
    refuse('watchdog recorded NO_GO')


def main():
    # No R7 allowlist, external signature trust root, binding or positive QA
    # exists. Neither copy nor watchdog mode is callable from this source.
    refuse('R7_SCOPE_QA_OWNER_SIGNED_PREFLIGHT_AND_WATCHDOG_NOT_FROZEN')


if __name__ == '__main__':
    main()
