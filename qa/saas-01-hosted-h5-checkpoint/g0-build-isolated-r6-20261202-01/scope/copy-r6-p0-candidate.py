"""R6 P0 byte-copy source candidate. DO NOT EXECUTE until new QA and owner receipt.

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


def reject(reason):
    raise RuntimeError('R6_P0_COPY_REFUSED:' + reason)


def safe_rel(value):
    if not isinstance(value, str) or not value or '\\' in value:
        reject('invalid relative path')
    parts = value.split('/')
    if any(part in ('', '.', '..') for part in parts):
        reject('path traversal')
    if any(part.lower().startswith(('.env', '.dev.vars')) or part.lower() in
           ('.npmrc', '.wrangler', 'tests', 'qa') for part in parts):
        reject('forbidden basename')
    if value in ('app/shell.ts', 'dist', '.browser-dist') or value.startswith('public/assets/'):
        reject('generated or forbidden source')
    return Path(*parts)


def read_manifest(path, expected_schema):
    # A later receipt must bind this exact path and SHA before this read.
    if path not in (SCOPE / 'copy-allowlist.json', SCOPE / 'dependency-allowlist.json'):
        reject('unbound manifest path')
    data = json.loads(path.read_text(encoding='utf8'))
    if data.get('schema') != expected_schema or not isinstance(data.get('items'), list):
        reject('unexpected manifest schema')
    paths = []
    for item in data['items']:
        rel = safe_rel(item.get('path'))
        if item.get('type') not in ('file', 'symlink'):
            reject('special manifest type')
        paths.append(rel.as_posix())
    if paths != sorted(set(paths)):
        reject('manifest order or duplicate path')
    return data['items']


def verify_source_item(item):
    rel = safe_rel(item['path'])
    source = SOURCE / rel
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
        if not normalized.is_relative_to(SOURCE / 'node_modules'):
            reject('symlink outside dependency root')
        if normalized.relative_to(SOURCE).as_posix() != item.get('normalizedTargetPath'):
            reject('symlink target drift')
    return source, info


def copy_regular(item, deadline, copied_bytes):
    source, before = verify_source_item(item)
    if copied_bytes + before.st_size > CAP_BYTES or time.monotonic() > deadline:
        reject('copy budget exceeded')
    target = DEST / safe_rel(item['path'])
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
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
            os.fsync(output_fd)
            os.fchmod(output_fd, stat.S_IMODE(before.st_mode))
        finally:
            os.close(output_fd)
    finally:
        os.close(source_fd)
    after = source.lstat()
    if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != (
            after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
        reject('source changed during copy')
    if source_hash.digest() != output_hash.digest():
        reject('copy hash mismatch')
    return before.st_size


def main():
    # This guard is intentionally first. R6 scope QA, exact binding, owner
    # decision, symlink map and no-clobber receipt design do not yet exist.
    reject('P0_SCOPE_QA_AND_OWNER_RECEIPT_NOT_FROZEN')


if __name__ == '__main__':
    main()
