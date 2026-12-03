#!/usr/bin/env python3
"""One-attempt, allowlist-only private build copy. No Gate B or env-file reads."""

import hashlib
import json
import os
import stat
import sys
import time
from contextlib import contextmanager
from pathlib import Path


SOURCE = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
EVIDENCE = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-authorized-20261202-01'
SCOPE = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope'
FIRST_PATH = SCOPE / 'copy-allowlist-r7.json'
DEPS_PATH = SCOPE / 'dependency-allowlist-r7.json'
SETUP_PATH = SCOPE / 'setup-outputs-r7.json'
ROOT = SOURCE.parent / '.folego-h5-g0-r7-20261202-01'
ATTEMPT = EVIDENCE / 'copy-attempt-20261202-01'
CAP_BYTES = 2 * 1024 ** 3
MIN_FREE = 6 * 1024 ** 3
DEADLINE_NS = 35 * 60 * 1_000_000_000
CHUNK = 1024 * 1024
DENIED = {'.npmrc', '.wrangler', 'qa', 'tests', 'dist', '.browser-dist'}
EXPECTED_MANIFEST_SHA = {
    'copy-allowlist-r7.json': '6cc2c72bf7508f6fec8cd242c5fbda7d39945e08b7336de8d13c91b1e8be6178',
    'dependency-allowlist-r7.json': '8db7c78098e5baa058f6ca6d19f8838ac0d25ca20182fb27be2ed5398cfd89eb',
    'setup-outputs-r7.json': 'eee47c586e25067b018ccb9c0d0fb674844c7cd21ce26f57d35ba43084522731',
}
EXPECTED_NAME_SHA = {
    'copy-allowlist-r7.json': '91bfa1d5d27dc32df58c439036caf0a7283c8d42d61233066d9d9041e2023398',
    'dependency-allowlist-r7.json': '5efc5e13e4cc10c2265c42c243afa2ff11098b100b71b543cc594965fea4ce6e',
}
SETUP_DIRS = tuple(str(ROOT / '.sanitized-home' / suffix) for suffix in ('', 'npm-cache', 'config', 'cache', 'tmp'))
SETUP_FILES = tuple(str(ROOT / '.sanitized-home' / name) for name in ('npmrc', 'global-npmrc'))
BINDING_PATH = str(ROOT / '.folego-r7-isolation-binding.json')


def sha_bytes(data):
    return hashlib.sha256(data).hexdigest()


def fsync_dir(path):
    fd = os.open(path, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write_once(path, obj):
    data = json.dumps(obj, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        n = os.write(fd, data)
        if n != len(data):
            raise OSError('short write')
        os.fsync(fd)
    finally:
        os.close(fd)
    fsync_dir(path.parent)
    if path.read_bytes() != data:
        raise OSError('receipt readback mismatch')
    return sha_bytes(data)


def load(path):
    data = path.read_bytes()
    digest = sha_bytes(data)
    if digest != EXPECTED_MANIFEST_SHA[path.name]:
        raise RuntimeError('unapproved manifest bytes: ' + path.name)
    return json.loads(data), digest


def deadline(t0):
    if time.monotonic_ns() - t0 > DEADLINE_NS:
        raise RuntimeError('35-minute preparation budget exceeded')


def free_bytes(path):
    v = os.statvfs(path)
    return v.f_bavail * v.f_frsize


def relative_ok(name, dependency):
    p = Path(name)
    if p.is_absolute() or not p.parts or '..' in p.parts or '.' in p.parts:
        return False
    if dependency:
        return p.parts[0] == 'node_modules' and len(p.parts) > 1 and not any(
            part.startswith('.env') or part.startswith('.dev.vars') or part == '.npmrc' for part in p.parts
        )
    return not any(part in DENIED or part.startswith('.env') or part.startswith('.dev.vars') for part in p.parts) and name != 'app/shell.ts' and not name.startswith('public/assets/')


def validate_setup(setup):
    if setup.get('schema') != 'folego-r7-private-setup-candidate-v1' or setup.get('planVersion') != 'R7':
        raise RuntimeError('setup schema/version mismatch')
    if setup.get('copyRoot') != str(ROOT) or setup.get('copyRootMode') != '0o700':
        raise RuntimeError('setup root/mode mismatch')
    dirs = setup.get('directories')
    files = setup.get('emptyFiles')
    if not isinstance(dirs, list) or not isinstance(files, list):
        raise RuntimeError('setup entry type mismatch')
    if tuple(e.get('path') for e in dirs) != SETUP_DIRS or any(e.get('mode') != '0o700' for e in dirs):
        raise RuntimeError('setup directory list/mode mismatch')
    if tuple(e.get('path') for e in files) != SETUP_FILES or any(e.get('mode') != '0o600' or e.get('size') != 0 for e in files):
        raise RuntimeError('setup file list/mode/size mismatch')
    binding = setup.get('binding')
    expected_binding = {
        'schemaVersion': 'R7', 'planVersion': 'R7', 'sourceRoot': str(SOURCE),
        'isolatedRoot': str(ROOT), 'tmpDir': str(ROOT / '.sanitized-home/tmp'),
    }
    if not isinstance(binding, dict) or binding.get('path') != BINDING_PATH or binding.get('mode') != '0o600' or binding.get('maxBytes') != 4096 or binding.get('fields') != expected_binding:
        raise RuntimeError('setup binding mismatch')
    for path in SETUP_DIRS + SETUP_FILES + (BINDING_PATH,):
        if '..' in Path(path).parts or not path.startswith(str(ROOT) + '/') or os.path.normpath(path) != path:
            raise RuntimeError('setup path escape/alias: ' + path)


def check_name_digests(first, deps):
    for name, manifest in (('copy-allowlist-r7.json', first), ('dependency-allowlist-r7.json', deps)):
        digest = sha_bytes('\n'.join(i['path'] for i in manifest['items']).encode())
        if digest != EXPECTED_NAME_SHA[name]:
            raise RuntimeError('unapproved path-name set: ' + name)


def no_symlink_components(root, rel):
    cur = root
    for part in Path(rel).parts[:-1]:
        cur /= part
        if cur.is_symlink():
            raise RuntimeError('symlink parent: ' + str(cur))


@contextmanager
def absolute_dir_fd(path):
    """Anchor every directory component at / with O_NOFOLLOW."""
    if not path.is_absolute() or '..' in path.parts:
        raise RuntimeError('unsafe absolute directory')
    fd = os.open('/', os.O_RDONLY | os.O_DIRECTORY)
    try:
        for part in path.parts[1:]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


@contextmanager
def parent_dir_fd(root_fd, rel, create=False):
    parts = Path(rel).parts
    if not parts or Path(rel).is_absolute() or any(part in ('.', '..') for part in parts):
        raise RuntimeError('unsafe relative path: ' + rel)
    fd = os.dup(root_fd)
    try:
        for part in parts[:-1]:
            if create:
                try:
                    os.mkdir(part, 0o700, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            if create and stat.S_IMODE(os.fstat(child).st_mode) != 0o700:
                os.close(child)
                raise RuntimeError('unsafe destination directory mode: ' + rel)
            os.close(fd)
            fd = child
        yield fd, parts[-1]
    finally:
        os.close(fd)


def read_file_hash(root_fd, item):
    rel = item['path']
    with parent_dir_fd(root_fd, rel) as (parent, leaf):
        before = os.stat(leaf, dir_fd=parent, follow_symlinks=False)
        if not stat.S_ISREG(before.st_mode) or before.st_size != item['size'] or stat.S_IMODE(before.st_mode) != int(item['mode'], 8):
            raise RuntimeError('source metadata drift: ' + rel)
        fd = os.open(leaf, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
        try:
            opened = os.fstat(fd)
            if (opened.st_dev, opened.st_ino, opened.st_size) != (before.st_dev, before.st_ino, before.st_size):
                raise RuntimeError('source changed before open: ' + rel)
            h = hashlib.sha256()
            length = 0
            while True:
                block = os.read(fd, CHUNK)
                if not block:
                    break
                h.update(block)
                length += len(block)
        finally:
            os.close(fd)
        after = os.stat(leaf, dir_fd=parent, follow_symlinks=False)
        if length != item['size'] or (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns) != (
            before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns
        ):
            raise RuntimeError('source changed during hash: ' + rel)
        return h.hexdigest()


def check_items(first, deps):
    if first.get('root') != str(SOURCE) or deps.get('root') != str(SOURCE / 'node_modules'):
        raise RuntimeError('manifest root mismatch')
    if first.get('planVersion') != 'R7' or deps.get('planVersion') != 'R7':
        raise RuntimeError('manifest version mismatch')
    if len(first['items']) != 132 or len(deps['items']) != 46809:
        raise RuntimeError('manifest count drift')
    for manifest, dependency in ((first, False), (deps, True)):
        names = [i['path'] for i in manifest['items']]
        if names != sorted(set(names)):
            raise RuntimeError('manifest paths unsorted/duplicate')
        for item in manifest['items']:
            rel = item['path']
            if not relative_ok(rel, dependency):
                raise RuntimeError('prohibited path: ' + rel)
            no_symlink_components(SOURCE, rel)
            p = SOURCE / rel
            s = p.lstat()
            if item['type'] == 'file':
                if not stat.S_ISREG(s.st_mode) or s.st_size != item['size'] or stat.S_IMODE(s.st_mode) != int(item['mode'], 8):
                    raise RuntimeError('file metadata drift: ' + rel)
            elif dependency and item['type'] == 'symlink':
                if not stat.S_ISLNK(s.st_mode) or os.readlink(p) != item['target']:
                    raise RuntimeError('link metadata drift: ' + rel)
                lexical = os.path.normpath(os.path.join(str(Path(rel).parent), item['target']))
                if lexical != item['normalizedTargetPath'] or lexical not in names:
                    raise RuntimeError('link target absent from manifest: ' + rel)
                canonical = p.resolve(strict=True)
                if not canonical.is_relative_to(SOURCE / 'node_modules') or str(canonical.relative_to(SOURCE)) not in names:
                    raise RuntimeError('link canonical target outside manifest: ' + rel)
            else:
                raise RuntimeError('unexpected entry type: ' + rel)


def snapshot(items, t0, source_fd):
    result = {}
    for n, item in enumerate(items):
        deadline(t0)
        rel = item['path']
        if item['type'] == 'file':
            result[rel] = {'type': 'file', 'size': item['size'], 'sha256': read_file_hash(source_fd, item)}
        else:
            with parent_dir_fd(source_fd, rel) as (parent, leaf):
                target = os.readlink(leaf, dir_fd=parent)
            if target != item['target']:
                raise RuntimeError('source link drift: ' + rel)
            result[rel] = {'type': 'symlink', 'target': target, 'normalizedTargetPath': item['normalizedTargetPath']}
        if n and n % 10000 == 0:
            print(f'snapshot {n}/{len(items)}', flush=True)
    return result


def copy_one(item, expected_hash, source_fd, dest_fd):
    rel = item['path']
    if item['type'] == 'symlink':
        with parent_dir_fd(source_fd, rel) as (source_parent, source_leaf):
            if os.readlink(source_leaf, dir_fd=source_parent) != item['target']:
                raise RuntimeError('source link changed before copy: ' + rel)
        with parent_dir_fd(dest_fd, rel, create=True) as (dest_parent, dest_leaf):
            os.symlink(item['target'], dest_leaf, dir_fd=dest_parent)
        return
    with parent_dir_fd(source_fd, rel) as (source_parent, source_leaf):
        before = os.stat(source_leaf, dir_fd=source_parent, follow_symlinks=False)
        if not stat.S_ISREG(before.st_mode) or before.st_size != item['size']:
            raise RuntimeError('source changed before copy: ' + rel)
        sfd = os.open(source_leaf, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=source_parent)
        try:
            with parent_dir_fd(dest_fd, rel, create=True) as (dest_parent, dest_leaf):
                dfd = os.open(dest_leaf, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, int(item['mode'], 8), dir_fd=dest_parent)
                try:
                    os.fchmod(dfd, int(item['mode'], 8))
                    opened = os.fstat(sfd)
                    if (opened.st_dev, opened.st_ino, opened.st_size) != (before.st_dev, before.st_ino, before.st_size):
                        raise RuntimeError('source fd changed before copy: ' + rel)
                    h = hashlib.sha256()
                    size = 0
                    while True:
                        block = os.read(sfd, CHUNK)
                        if not block:
                            break
                        h.update(block)
                        size += len(block)
                        view = memoryview(block)
                        while view:
                            wrote = os.write(dfd, view)
                            if wrote <= 0:
                                raise OSError('copy short write')
                            view = view[wrote:]
                    if h.hexdigest() != expected_hash or size != item['size']:
                        raise RuntimeError('source hash changed during copy: ' + rel)
                    os.fsync(dfd)
                finally:
                    os.close(dfd)
        finally:
            os.close(sfd)
        after = os.stat(source_leaf, dir_fd=source_parent, follow_symlinks=False)
        if (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns) != (
            before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns
        ):
            raise RuntimeError('source metadata changed after copy: ' + rel)


def checked_private_dir(parent_fd, name):
    os.mkdir(name, 0o700, dir_fd=parent_fd)
    child_fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent_fd)
    try:
        opened = os.fstat(child_fd)
        named = os.stat(name, dir_fd=parent_fd, follow_symlinks=False)
        if (opened.st_dev, opened.st_ino) != (named.st_dev, named.st_ino) or not stat.S_ISDIR(named.st_mode):
            raise RuntimeError('private directory renamed/replaced: ' + name)
        if opened.st_uid != os.getuid() or stat.S_IMODE(opened.st_mode) != 0o700:
            raise RuntimeError('private directory owner/mode mismatch: ' + name)
        os.fsync(child_fd)
        os.fsync(parent_fd)
        return child_fd
    except BaseException:
        os.close(child_fd)
        raise


def check_held_directory(parent_fd, name, held_fd):
    opened = os.fstat(held_fd)
    named = os.stat(name, dir_fd=parent_fd, follow_symlinks=False)
    if not stat.S_ISDIR(named.st_mode) or (opened.st_dev, opened.st_ino) != (named.st_dev, named.st_ino):
        raise RuntimeError('private directory renamed/replaced: ' + name)
    if opened.st_uid != os.getuid() or stat.S_IMODE(opened.st_mode) != 0o700:
        raise RuntimeError('private directory owner/mode mismatch: ' + name)


def create_private_file(parent_fd, name, data):
    fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=parent_fd)
    try:
        os.fchmod(fd, 0o600)
        view = memoryview(data)
        while view:
            wrote = os.write(fd, view)
            if wrote <= 0:
                raise OSError('private file short write: ' + name)
            view = view[wrote:]
        os.fsync(fd)
        opened = os.fstat(fd)
        named = os.stat(name, dir_fd=parent_fd, follow_symlinks=False)
        if not stat.S_ISREG(named.st_mode) or (opened.st_dev, opened.st_ino) != (named.st_dev, named.st_ino):
            raise RuntimeError('private file renamed/replaced: ' + name)
        if opened.st_uid != os.getuid() or stat.S_IMODE(opened.st_mode) != 0o600 or opened.st_size != len(data):
            raise RuntimeError('private file owner/mode/size mismatch: ' + name)
    finally:
        os.close(fd)
    os.fsync(parent_fd)
    return sha_bytes(data)


def setup_private(setup, root_fd):
    validate_setup(setup)
    root_stat = os.fstat(root_fd)
    named_root = ROOT.lstat()
    if not stat.S_ISDIR(named_root.st_mode) or (root_stat.st_dev, root_stat.st_ino) != (named_root.st_dev, named_root.st_ino):
        raise RuntimeError('private root renamed/replaced')
    if root_stat.st_uid != os.getuid() or stat.S_IMODE(root_stat.st_mode) != 0o700:
        raise RuntimeError('private root owner/mode mismatch')
    home_fd = checked_private_dir(root_fd, '.sanitized-home')
    try:
        for name in ('npm-cache', 'config', 'cache', 'tmp'):
            check_held_directory(root_fd, '.sanitized-home', home_fd)
            child_fd = checked_private_dir(home_fd, name)
            os.close(child_fd)
        for name in ('npmrc', 'global-npmrc'):
            check_held_directory(root_fd, '.sanitized-home', home_fd)
            create_private_file(home_fd, name, b'')
        check_held_directory(root_fd, '.sanitized-home', home_fd)
    finally:
        os.close(home_fd)
    binding_data = json.dumps(setup['binding']['fields'], sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()
    if len(binding_data) > 4096:
        raise RuntimeError('private binding too large')
    binding_sha = create_private_file(root_fd, '.folego-r7-isolation-binding.json', binding_data)
    os.fsync(root_fd)
    return binding_sha


def destination_inventory(items, setup, t0):
    expected_files = {i['path']: i for i in items}
    expected_generated = {str(Path(e['path']).relative_to(ROOT)) for e in setup['emptyFiles']}
    expected_generated.add('.folego-r7-isolation-binding.json')
    expected_dirs = {'.'}
    for rel in set(expected_files) | expected_generated:
        expected_dirs.update(str(p) for p in Path(rel).parents)
    for entry in setup['directories']:
        rel = Path(entry['path']).relative_to(ROOT)
        expected_dirs.add(str(rel))
        expected_dirs.update(str(p) for p in rel.parents)
    observed_files, observed_dirs = {}, set()

    def walk(dirfd, prefix):
        deadline(t0)
        observed_dirs.add(prefix or '.')
        with os.scandir(dirfd) as entries:
            names = sorted(entry.name for entry in entries)
        for name in names:
            rel = f'{prefix}/{name}' if prefix else name
            s = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
            if stat.S_ISDIR(s.st_mode):
                child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dirfd)
                try:
                    walk(child, rel)
                finally:
                    os.close(child)
            elif stat.S_ISREG(s.st_mode):
                fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=dirfd)
                h = hashlib.sha256()
                try:
                    while block := os.read(fd, CHUNK):
                        h.update(block)
                finally:
                    os.close(fd)
                observed_files[rel] = {'type': 'file', 'size': s.st_size, 'sha256': h.hexdigest()}
            elif stat.S_ISLNK(s.st_mode):
                observed_files[rel] = {'type': 'symlink', 'target': os.readlink(name, dir_fd=dirfd)}
            else:
                raise RuntimeError('special destination file: ' + rel)

    with absolute_dir_fd(ROOT) as rootfd:
        walk(rootfd, '')
    if set(observed_files) != set(expected_files) | expected_generated:
        raise RuntimeError('destination file names differ from exact allowlist')
    if observed_dirs != expected_dirs:
        raise RuntimeError('destination directory names differ from exact allowlist')
    for rel, item in expected_files.items():
        actual = observed_files[rel]
        if actual['type'] != item['type']:
            raise RuntimeError('destination type mismatch: ' + rel)
        if item['type'] == 'file':
            if actual['size'] != item['size']:
                raise RuntimeError('destination size mismatch: ' + rel)
        elif actual['target'] != item['target']:
            raise RuntimeError('destination link mismatch: ' + rel)
    return observed_files, sorted(observed_dirs)


def worker_main():
    if sys.argv[1:] != ['--worker'] or not ATTEMPT.is_dir():
        raise RuntimeError('standalone copier disabled; invoke reviewed supervisor')
    self_expected = os.environ.get('FOLEGO_R7_EXPECTED_COPIER_SHA256')
    if not self_expected or sha_bytes(Path(__file__).read_bytes()) != self_expected:
        raise RuntimeError('copier source hash mismatch')
    armed_bytes = (ATTEMPT / 'armed.json').read_bytes()
    armed_sha = sha_bytes(armed_bytes)
    if armed_sha != os.environ.get('FOLEGO_R7_ARMED_SHA256'):
        raise RuntimeError('supervisor ARMED binding mismatch')
    armed = json.loads(armed_bytes)
    if armed.get('schema') != 'folego-r7-copy-armed-v2' or armed.get('sourceRoot') != str(SOURCE) or armed.get('copyRoot') != str(ROOT):
        raise RuntimeError('invalid ARMED scope')
    t0 = int(armed['t0MonotonicNs'])
    deadline(t0)
    first, first_sha = load(FIRST_PATH)
    deps, deps_sha = load(DEPS_PATH)
    setup, setup_sha = load(SETUP_PATH)
    if (first_sha, deps_sha, setup_sha) != (
        armed['firstPartyManifestSha256'], armed['dependencyManifestSha256'], armed['setupManifestSha256']
    ):
        raise RuntimeError('ARMED manifest mismatch')
    check_name_digests(first, deps)
    validate_setup(setup)
    if ROOT.exists() or ROOT.is_symlink():
        raise RuntimeError('copy root already exists; zero retry')
    if ROOT.parent.resolve(strict=True) != ROOT.parent or SOURCE.resolve(strict=True) != SOURCE:
        raise RuntimeError('root alias')
    if os.stat(ROOT.parent).st_dev != os.stat(SOURCE).st_dev:
        raise RuntimeError('cross-device copy')
    initial_free = free_bytes(ROOT.parent)
    if initial_free < MIN_FREE:
        raise RuntimeError('free space below 6 GiB')
    check_items(first, deps)
    try:
        items = first['items'] + deps['items']
        if sum(i['size'] for i in items if i['type'] == 'file') > CAP_BYTES:
            raise RuntimeError('logical allowlist bytes exceed 2 GiB')
        with absolute_dir_fd(SOURCE) as source_fd:
            source_before = snapshot(items, t0, source_fd)
        source_before_sha = write_once(ATTEMPT / 'source-before.json', source_before)
        deadline(t0)
        ROOT.mkdir(mode=0o700)
        fsync_dir(ROOT.parent)
        if ROOT.resolve(strict=True) != ROOT or stat.S_IMODE(ROOT.lstat().st_mode) != 0o700:
            raise RuntimeError('copy root mode/alias mismatch')
        with absolute_dir_fd(SOURCE) as source_fd, absolute_dir_fd(ROOT) as dest_fd:
            setup_private(setup, dest_fd)
            for n, item in enumerate(items):
                deadline(t0)
                copy_one(item, source_before[item['path']].get('sha256'), source_fd, dest_fd)
                if n and n % 10000 == 0:
                    if max(0, initial_free - free_bytes(ROOT.parent)) > CAP_BYTES:
                        raise RuntimeError('measured incremental bytes exceed 2 GiB during copy')
                    print(f'copy {n}/{len(items)}', flush=True)
            source_after = snapshot(items, t0, source_fd)
        source_after_sha = write_once(ATTEMPT / 'source-after.json', source_after)
        if source_before != source_after:
            raise RuntimeError('source changed after copy')
        inventory, directories = destination_inventory(items, setup, t0)
        for rel, entry in source_before.items():
            copied = inventory[rel]
            if entry['type'] == 'file' and copied['sha256'] != entry['sha256']:
                raise RuntimeError('source/copy hash mismatch: ' + rel)
            if entry['type'] == 'symlink' and copied['target'] != entry['target']:
                raise RuntimeError('source/copy link mismatch: ' + rel)
        copy_sha = write_once(ATTEMPT / 'copy-before.json', {'files': inventory, 'directories': directories})
        elapsed = time.monotonic_ns() - t0
        deadline(t0)
        write_once(ATTEMPT / 'worker-result.json', {
            'schema': 'folego-r7-copy-worker-result-v2', 'status': 'COPY_READY_FOR_INDEPENDENT_QA',
            'armedSha256': armed_sha, 'sourceBeforeSha256': source_before_sha,
            'sourceAfterSha256': source_after_sha, 'copyBeforeSha256': copy_sha,
            'fileCount': len(inventory), 'directoryCount': len(directories),
            'elapsedNs': str(elapsed),
            'initialFreeBytes': initial_free, 'endingFreeBytes': free_bytes(ROOT.parent),
            'copyRoot': str(ROOT), 'buildExecuted': False,
        })
        print('WORKER_COPY_READY_FOR_INDEPENDENT_QA', flush=True)
    except BaseException as exc:
        try:
            write_once(ATTEMPT / 'worker-error.json', {
                'schema': 'folego-r7-copy-worker-error-v2', 'status': 'EXPLICIT_NO_GO',
                'armedSha256': armed_sha, 'firstFailure': type(exc).__name__ + ': ' + str(exc),
                'copyRootExists': ROOT.exists(), 'buildExecuted': False,
            })
        except BaseException:
            pass
        raise


if __name__ == '__main__':
    try:
        worker_main()
    except BaseException as exc:
        print(type(exc).__name__ + ': ' + str(exc), file=sys.stderr)
        sys.exit(1)
