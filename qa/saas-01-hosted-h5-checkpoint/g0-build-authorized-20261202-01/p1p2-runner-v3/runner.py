#!/usr/bin/env python3
"""Fail-closed G0 R7 Linux build evidence runner. Operational gates remain sealed.

This file is a candidate for source QA. The two execution entrypoints refuse
until their independent review digests are pinned below. Synthetic tests use
the pure validators without touching P0, Docker, or product build inputs.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import signal
import stat
import subprocess
import sys
import time
from pathlib import Path, PurePosixPath


HERE = Path(__file__).resolve().parent
APP = HERE.parents[3]
APPS = APP.parent
CHECKPOINT = HERE.parent
SCOPE = APP / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope'
FIRST = SCOPE / 'copy-allowlist-r7.json'
SETUP = SCOPE / 'setup-outputs-r7.json'
P0 = APPS / '.folego-h5-g0-r7-20261202-01'
P1 = APPS / '.folego-h5-g0-p1-work-20261202-01'
DEPS = APPS / '.folego-h5-g0-p1-linux-deps-20261202-01'
LOGICAL = P0
LINUX_INPUT = APP / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/linux-deps-prep/input/node_modules'
LINUX_PACKAGE = LINUX_INPUT.parent / 'package.json'
LINUX_LOCK = LINUX_INPUT.parent / 'package-lock.json'
Q1_QA = APP / 'qa/SAAS-01-AC10-H5-G0-Q1-LINUX-DEPS-PREP-QA-REVIEW-2026-12-02.md'
Q1_INVENTORY = HERE / 'q1-deps-inventory.json'
ATTEMPT = CHECKPOINT / 'build-evidence-attempt-20261202-01'
PLAN = CHECKPOINT / 'G0-R7-P1P2-LINUX-OPERATIONAL-PLAN-V2-2026-12-02.md'
PLAN_QA = APP / 'qa/SAAS-01-AC10-H5-G0-R7-P1P2-LINUX-OPERATIONAL-PLAN-QA-REVIEW-V2-2026-12-02.md'
RECONCILIATION = CHECKPOINT / 'G0-R7-R8A-P0-TO-P1P2-EVIDENCE-RECONCILIATION-2026-12-02.md'
P0_TERMINAL = CHECKPOINT / 'copy-attempt-20261202-01/terminal.json'
P0_COPY = CHECKPOINT / 'copy-attempt-20261202-01/copy-before.json'
IMAGE = 'sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
PATCH_NAME = 'folego-g0-r7-patch-stage-v2-20261202-01'
BUILD_NAME = 'folego-g0-r7-build-evidence-20261202-01'
STAGE_ID = 'G0-R7-LINUX-BRACES-STAGE-V2-20261202-01'
BUILD_ID = 'G0-R7-LINUX-BUILD-EVIDENCE-20261202-01'
EXPECTED = {
    'plan': '2fcb67bbc2b45205bb768c16c48c6c700beb0a1f6b1c535bea97ad6798e9429f',
    'planQa': 'd1cf29be3eefe885822bd9a0c1ce3c1369b29fedab2d27c0deed94105819571c',
    'reconciliation': '1c4c7596ac52e469d50e40ddbb29eb784d37a428d9f81a5632114502b69c86ac',
    'first': '6cc2c72bf7508f6fec8cd242c5fbda7d39945e08b7336de8d13c91b1e8be6178',
    'setup': 'eee47c586e25067b018ccb9c0d0fb674844c7cd21ce26f57d35ba43084522731',
    'p0Terminal': '68ac742b90c291593e378e2c9143c691a41cc2a3217d08f77cbe5fab36415144',
    'p0Copy': 'f922c17eead99c5ad3fdc97b1e2b2ed7364a7d88113f27d9df8f8673b260dc96',
    'q1Qa': 'c970404a34322fa43e2e40418c9f7fd3fc028d47a46b898b326ee602df6ac3e4',
    'q1Inventory': 'fd0395d7decf12c9946daa7b0cc3d2d0fffc2607d24345b9ed854ba3554bce58',
    'q1Package': '037d3e16370b55a6db14126e79ff317e51f71fb5a3467044850dd55ba52877cb',
    'q1Lock': '07359eebe3205de4282b03565990fcfb1c3fa924f6173ef8c8e57170593678ea',
}

# QA writes this separate record only after approving the exact runner bytes.
# Keeping the authority external avoids changing the source after its review.
# It is a process receipt, not a cryptographic signature of the QA reviewer.
AUTHORITY = HERE / 'review-authority.json'
THREAD_ID = '01a23465-51c1-7e31-8c02-5e37892b1fc8'
OWNER_MESSAGE_ID = '01a237dd-3fd1-7443-a010-65ffebeab2e4'
CAP_BYTES = 2 * 1024 ** 3
MIN_FREE = 6 * 1024 ** 3
STAGE_NS = 600 * 1_000_000_000
BUILD_NS = 330 * 1_000_000_000
CLEANUP_NS = 30 * 1_000_000_000
CHUNK = 1024 * 1024
MAX_LOG = 16 * 1024 * 1024
UID = 501
DENIED_PARTS = {'qa', 'tests', '.npmrc', '.wrangler'}


class GateError(RuntimeError):
    pass


def sha_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha_file(path: Path) -> str:
    h = hashlib.sha256()
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        while block := os.read(fd, CHUNK):
            h.update(block)
    finally:
        os.close(fd)
    return h.hexdigest()


def fsync_dir(path: Path) -> None:
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write_once(path: Path, data: bytes, mode: int = 0o600) -> str:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    try:
        view = memoryview(data)
        while view:
            n = os.write(fd, view)
            if n <= 0:
                raise GateError('short receipt write')
            view = view[n:]
        os.fsync(fd)
    finally:
        os.close(fd)
    fsync_dir(path.parent)
    if sha_file(path) != sha_bytes(data):
        raise GateError('receipt readback drift')
    return sha_bytes(data)


def receipt(path: Path, obj: dict) -> str:
    return write_once(path, json.dumps(obj, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode())


def checked_document(path: Path, expected: str) -> bytes:
    data = path.read_bytes()
    if sha_bytes(data) != expected:
        raise GateError('document hash drift: ' + path.name)
    return data


def rel_parts(name: str) -> tuple[str, ...]:
    p = PurePosixPath(name)
    if p.is_absolute() or not p.parts or any(x in ('', '.', '..') for x in p.parts):
        raise GateError('unsafe relative path')
    return p.parts


def first_party_ok(name: str) -> bool:
    try:
        parts = rel_parts(name)
    except GateError:
        return False
    return not any(x in DENIED_PARTS or x.startswith('.env') or x.startswith('.dev.vars') for x in parts)


def ensure_absent(paths: tuple[Path, ...]) -> None:
    for p in paths:
        if p.exists() or p.is_symlink():
            raise GateError('one-attempt path already exists: ' + str(p))


def deadline(t0: int, budget_ns: int) -> None:
    if time.monotonic_ns() - t0 > budget_ns:
        raise GateError('monotonic budget exceeded')


def free_bytes(path: Path) -> int:
    s = os.statvfs(path)
    return s.f_bavail * s.f_frsize


def validate_first_manifest(obj: dict) -> list[dict]:
    if obj.get('root') != str(APP) or obj.get('planVersion') != 'R7':
        raise GateError('first-party manifest identity drift')
    items = obj.get('items')
    if not isinstance(items, list) or len(items) != 132:
        raise GateError('first-party manifest count drift')
    names = [i.get('path') for i in items]
    if names != sorted(set(names)):
        raise GateError('first-party paths unsorted or duplicate')
    for i in items:
        if i.get('type') != 'file' or not first_party_ok(i['path']):
            raise GateError('first-party path/type outside allowlist')
        if int(i['mode'], 8) not in (0o644, 0o755) or i['size'] < 0:
            raise GateError('first-party metadata invalid')
    return items


def validate_setup(obj: dict) -> tuple[list[str], list[str], str]:
    if obj.get('copyRoot') != str(P0) or obj.get('planVersion') != 'R7':
        raise GateError('setup identity drift')
    dirs = [str(Path(e['path']).relative_to(P0)) for e in obj['directories']]
    files = [str(Path(e['path']).relative_to(P0)) for e in obj['emptyFiles']]
    bind = str(Path(obj['binding']['path']).relative_to(P0))
    expected_dirs = ['.sanitized-home', '.sanitized-home/npm-cache', '.sanitized-home/config', '.sanitized-home/cache', '.sanitized-home/tmp']
    if dirs != expected_dirs or files != ['.sanitized-home/npmrc', '.sanitized-home/global-npmrc'] or bind != '.folego-r7-isolation-binding.json':
        raise GateError('setup paths differ from literal R7')
    if any(e.get('mode') != '0o700' for e in obj['directories']) or any(e.get('mode') != '0o600' or e.get('size') != 0 for e in obj['emptyFiles']):
        raise GateError('setup mode/size drift')
    if obj['binding'].get('mode') != '0o600':
        raise GateError('binding mode drift')
    return dirs, files, bind


def open_parent(root_fd: int, name: str, create: bool = False) -> tuple[int, str]:
    parts = rel_parts(name)
    fd = os.dup(root_fd)
    try:
        for part in parts[:-1]:
            if create:
                try:
                    os.mkdir(part, 0o700, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        return fd, parts[-1]
    except BaseException:
        os.close(fd)
        raise


def hash_relative(root_fd: int, name: str) -> tuple[str, int, int, int]:
    parent, leaf = open_parent(root_fd, name)
    try:
        fd = os.open(leaf, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
        try:
            st = os.fstat(fd)
            if not stat.S_ISREG(st.st_mode):
                raise GateError('non-regular file: ' + name)
            h = hashlib.sha256()
            while block := os.read(fd, CHUNK):
                h.update(block)
            return h.hexdigest(), st.st_size, stat.S_IMODE(st.st_mode), st.st_uid
        finally:
            os.close(fd)
    finally:
        os.close(parent)


def read_relative(root_fd: int, name: str, max_bytes: int = 1024 * 1024) -> bytes:
    parent, leaf = open_parent(root_fd, name)
    try:
        fd = os.open(leaf, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise GateError('non-regular pinned input: ' + name)
            chunks = []
            total = 0
            while block := os.read(fd, min(CHUNK, max_bytes + 1 - total)):
                total += len(block)
                if total > max_bytes:
                    raise GateError('pinned input oversize: ' + name)
                chunks.append(block)
            return b''.join(chunks)
        finally:
            os.close(fd)
    finally:
        os.close(parent)


def copy_relative(src_root_fd: int, dst_root_fd: int, name: str, expected_hash: str, expected_mode: int) -> None:
    src_parent, leaf = open_parent(src_root_fd, name)
    try:
        sfd = os.open(leaf, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=src_parent)
        try:
            st = os.fstat(sfd)
            if not stat.S_ISREG(st.st_mode) or stat.S_IMODE(st.st_mode) != expected_mode:
                raise GateError('source mode/type drift: ' + name)
            dst_parent, dst_leaf = open_parent(dst_root_fd, name, create=True)
            try:
                dfd = os.open(dst_leaf, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, expected_mode, dir_fd=dst_parent)
                try:
                    os.fchmod(dfd, expected_mode)
                    h = hashlib.sha256()
                    while block := os.read(sfd, CHUNK):
                        h.update(block)
                        view = memoryview(block)
                        while view:
                            n = os.write(dfd, view)
                            if n <= 0:
                                raise GateError('short copy write')
                            view = view[n:]
                    os.fsync(dfd)
                finally:
                    os.close(dfd)
            finally:
                os.close(dst_parent)
            if h.hexdigest() != expected_hash:
                raise GateError('source copy hash drift: ' + name)
        finally:
            os.close(sfd)
    finally:
        os.close(src_parent)


def snapshot_tree(root: Path, t0: int, budget_ns: int) -> dict[str, dict]:
    if root.is_symlink() or not root.is_dir():
        raise GateError('tree root missing or symlink')
    out = {}
    root_fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for base, dirs, files in os.walk(root, followlinks=False):
            deadline(t0, budget_ns)
            base_path = Path(base)
            for name in dirs[:]:
                p = base_path / name
                if p.is_symlink():
                    dirs.remove(name)
                    files.append(name)
            for name in files:
                p = base_path / name
                rel = p.relative_to(root).as_posix()
                st = p.lstat()
                if stat.S_ISREG(st.st_mode):
                    digest, size, mode, uid = hash_relative(root_fd, rel)
                    out[rel] = {'type': 'file', 'sha256': digest, 'size': size, 'mode': mode, 'uid': uid}
                elif stat.S_ISLNK(st.st_mode):
                    target = os.readlink(p)
                    normalized = os.path.normpath(os.path.join(os.path.dirname(rel), target))
                    if os.path.isabs(target) or normalized.startswith('..'):
                        raise GateError('dependency symlink escape: ' + rel)
                    out[rel] = {'type': 'symlink', 'target': target, 'mode': stat.S_IMODE(st.st_mode), 'uid': st.st_uid}
                else:
                    raise GateError('special dependency file: ' + rel)
    finally:
        os.close(root_fd)
    return dict(sorted(out.items()))


def snapshot_dirs(root: Path, t0: int, budget_ns: int) -> dict[str, dict]:
    out = {}
    for base, dirs, _files in os.walk(root, followlinks=False):
        deadline(t0, budget_ns)
        p = Path(base)
        st = p.lstat()
        if not stat.S_ISDIR(st.st_mode) or p.is_symlink():
            raise GateError('directory replaced by link: ' + str(p))
        out[p.relative_to(root).as_posix()] = {'uid': st.st_uid, 'mode': stat.S_IMODE(st.st_mode)}
        for name in dirs:
            if (p / name).is_symlink():
                raise GateError('symlink used as directory: ' + name)
    return dict(sorted(out.items()))


def compare_name_sets(actual: set[str], expected: set[str]) -> None:
    if actual != expected:
        raise GateError('exact name set mismatch: missing=' + str(len(expected - actual)) + ', extra=' + str(len(actual - expected)))


def validate_inspect(row: dict, *, patch: bool) -> None:
    host = row.get('HostConfig') or {}
    mounts = row.get('Mounts') or []
    if row.get('Image') != IMAGE:
        raise GateError('Docker image ID drift')
    if host.get('NetworkMode') != 'none' or host.get('ReadonlyRootfs') is not True:
        raise GateError('Docker network/rootfs drift')
    if host.get('Privileged') or host.get('PortBindings') not in (None, {}):
        raise GateError('Docker privilege/port drift')
    if host.get('CapDrop') != ['ALL'] or 'no-new-privileges' not in (host.get('SecurityOpt') or []):
        raise GateError('Docker capabilities drift')
    if (host.get('PidsLimit') != 256 or host.get('Memory') not in (6_000_000_000, 6 * 1024**3)
            or host.get('NanoCpus') != 4_000_000_000):
        raise GateError('Docker limits drift')
    if (row.get('Config') or {}).get('User') != '501:501':
        raise GateError('Docker user drift')
    expected = {
        str(LOGICAL): (str(P1), True),
        str(LOGICAL / 'node_modules'): (str(DEPS), patch),
    }
    if len(mounts) != 2 or {m.get('Destination') for m in mounts} != set(expected):
        raise GateError('Docker mount set drift')
    for m in mounts:
        src, rw = expected[m['Destination']]
        if m.get('Source') != src or m.get('RW') is not rw or m.get('Type') != 'bind':
            raise GateError('Docker bind drift')
    if host.get('Tmpfs') != {'/tmp': 'rw,noexec,nosuid,size=64m'}:
        raise GateError('Docker tmpfs drift')


def validate_write_set(before: dict, after: dict) -> None:
    allowed = ('.browser-dist/', 'public/assets/', 'dist/',
               '.sanitized-home/npm-cache/', '.sanitized-home/config/',
               '.sanitized-home/cache/', '.sanitized-home/tmp/')
    for name in ('.sanitized-home/npmrc', '.sanitized-home/global-npmrc', '.folego-r7-isolation-binding.json'):
        if before.get(name) != after.get(name):
            raise GateError('private config/binding mutated: ' + name)
    for name in ('.sanitized-home/npmrc', '.sanitized-home/global-npmrc'):
        row = after.get(name)
        if not row or row.get('type') != 'file' or row.get('size') != 0 or row.get('sha256') != sha_bytes(b''):
            raise GateError('private npmrc not empty after build: ' + name)
    for name in set(before) | set(after):
        if before.get(name) == after.get(name):
            continue
        if name == 'app/shell.ts' or any(name.startswith(p) for p in allowed):
            continue
        raise GateError('write-set outside build outputs: ' + name)


def validate_directory_write_set(before: dict, after: dict) -> None:
    allowed_roots = ('.browser-dist', 'public/assets', 'dist',
                     '.sanitized-home/npm-cache', '.sanitized-home/config',
                     '.sanitized-home/cache', '.sanitized-home/tmp')
    if not isinstance(before, dict) or not isinstance(after, dict):
        raise GateError('directory inventory missing')
    for name, row in before.items():
        if after.get(name) != row:
            raise GateError('pre-existing directory changed: ' + name)
    for name, row in after.items():
        if name in before:
            continue
        if not any(name == root or name.startswith(root + '/') for root in allowed_roots):
            raise GateError('new directory outside build outputs: ' + name)
        if row.get('uid') != UID or not isinstance(row.get('mode'), int) or row['mode'] & 0o022:
            raise GateError('new directory owner/mode invalid: ' + name)


def root_identity(path: Path) -> dict:
    st = path.lstat()
    if not stat.S_ISDIR(st.st_mode) or path.is_symlink():
        raise GateError('root is not a real directory: ' + str(path))
    return {'uid': st.st_uid, 'mode': stat.S_IMODE(st.st_mode),
            'inode': st.st_ino, 'device': st.st_dev}


def validate_deps_mount_identity(stage: dict, t0: int) -> dict:
    expected = (stage.get('rootOwnersAndModes') or {}).get('deps')
    if not isinstance(expected, dict) or expected.get('uid') != UID or expected.get('mode') != 0o700:
        raise GateError('stage dependency root identity incomplete')
    before = root_identity(DEPS)
    if before != expected:
        raise GateError('Linux dependency root uid/mode/inode drift')
    dirs_path = ATTEMPT / 'linux-deps-dirs-patched.json'
    if sha_file(dirs_path) != stage.get('depsDirectoriesSha256'):
        raise GateError('stage dependency directory receipt drift')
    expected_dirs = json.loads(dirs_path.read_bytes())
    if snapshot_dirs(DEPS, t0, BUILD_NS) != expected_dirs:
        raise GateError('Linux dependency directory inventory drift')
    after = root_identity(DEPS)
    if after != before:
        raise GateError('Linux dependency root swapped during pre-mount check')
    return after


def preflight_documents() -> tuple[list[dict], dict]:
    checked_document(PLAN, EXPECTED['plan'])
    checked_document(PLAN_QA, EXPECTED['planQa'])
    checked_document(RECONCILIATION, EXPECTED['reconciliation'])
    checked_document(Q1_QA, EXPECTED['q1Qa'])
    first = json.loads(checked_document(FIRST, EXPECTED['first']))
    setup = json.loads(checked_document(SETUP, EXPECTED['setup']))
    return validate_first_manifest(first), setup


def load_authority(phase: str) -> tuple[dict, str]:
    if not AUTHORITY.is_file() or AUTHORITY.is_symlink():
        raise GateError('SOURCE_QA_RECORD_MISSING')
    raw = AUTHORITY.read_bytes()
    row = json.loads(raw)
    if row.get('schema') != 'folego-g0-r7-runner-source-review-v1':
        raise GateError('source QA authority schema drift')
    if row.get('runnerSha256') != sha_file(Path(__file__)):
        raise GateError('runner bytes differ from reviewed source')
    if row.get('planSha256') != EXPECTED['plan'] or row.get('planQaSha256') != EXPECTED['planQa']:
        raise GateError('source QA authority plan drift')
    if (row.get('ownerChatText') != 'Autorizo tudo' or row.get('threadId') != THREAD_ID or
            row.get('ownerMessageId') != OWNER_MESSAGE_ID or row.get('literalOwnerOptionPresent') is not False):
        raise GateError('owner chat authority record drift')
    item = row.get(phase)
    if not isinstance(item, dict) or item.get('approved') is not True:
        raise GateError('phase source QA not approved')
    qa_path = Path(item.get('qaPath', ''))
    if (not qa_path.is_absolute() or not qa_path.is_relative_to(APP / 'qa') or
            qa_path.is_symlink() or not qa_path.is_file() or sha_file(qa_path) != item.get('qaSha256')):
        raise GateError('phase source QA document drift')
    if row['runnerSha256'].encode() not in qa_path.read_bytes():
        raise GateError('QA document does not bind runner source')
    if row.get('stageReceiptQa') is not None and phase == 'build':
        stage_qa = row['stageReceiptQa']
        stage_path = Path(stage_qa.get('qaPath', ''))
        if (not stage_path.is_absolute() or not stage_path.is_relative_to(APP / 'qa') or
                stage_path.is_symlink() or not stage_path.is_file() or sha_file(stage_path) != stage_qa.get('qaSha256')):
            raise GateError('stage receipt QA document drift')
        if (not isinstance(stage_qa.get('stageTerminalSha256'), str) or
                stage_qa['stageTerminalSha256'].encode() not in stage_path.read_bytes()):
            raise GateError('stage receipt QA does not declare terminal')
        if stage_qa.get('approved') is not True:
            raise GateError('stage receipt QA did not approve stage')
    elif phase == 'build':
        raise GateError('stage receipt QA not pinned')
    return row, sha_bytes(raw)


def validate_stage_qa_observed(authority: dict) -> None:
    if sha_file(ATTEMPT / 'stage-terminal.json') != authority['stageReceiptQa']['stageTerminalSha256']:
        raise GateError('observed stage terminal differs from approved declaration')


def validate_q1_source(t0: int, budget_ns: int) -> dict:
    checked_document(LINUX_PACKAGE, EXPECTED['q1Package'])
    checked_document(LINUX_LOCK, EXPECTED['q1Lock'])
    expected = json.loads(checked_document(Q1_INVENTORY, EXPECTED['q1Inventory']))
    observed = snapshot_tree(LINUX_INPUT, t0, budget_ns)
    validate_q1_inventory(expected, observed)
    return observed


def validate_q1_inventory(expected: dict, observed: dict) -> None:
    if (not isinstance(expected, dict) or len(expected) != 46821 or
            sum(row.get('type') == 'file' for row in expected.values()) != 46789 or
            sum(row.get('type') == 'symlink' for row in expected.values()) != 32 or
            observed != expected):
        raise GateError('Q1 full inventory drift')


def mkdir_relative(root_fd: int, name: str, mode: int = 0o700) -> None:
    parent, leaf = open_parent(root_fd, name, create=True)
    try:
        os.mkdir(leaf, mode, dir_fd=parent)
        fd = os.open(leaf, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
        try:
            st = os.fstat(fd)
            if st.st_uid != UID or stat.S_IMODE(st.st_mode) != mode:
                raise GateError('created directory owner/mode drift: ' + name)
            os.fsync(fd)
        finally:
            os.close(fd)
    finally:
        os.close(parent)


def copy_p0_first_party(items: list[dict], setup: dict, p0_files: dict, t0: int) -> dict:
    dirs, generated, binding = validate_setup(setup)
    selected = [i['path'] for i in items] + generated + [binding]
    if len(selected) != 135 or len(set(selected)) != 135:
        raise GateError('P1 selected file count/name drift')
    for name in selected:
        row = p0_files.get(name)
        if not row or row.get('type') != 'file' or not isinstance(row.get('sha256'), str):
            raise GateError('P0 manifest row missing: ' + name)
    P1.mkdir(mode=0o700)
    if P1.is_symlink() or P1.stat().st_uid != UID or stat.S_IMODE(P1.stat().st_mode) != 0o700:
        raise GateError('P1 root owner/mode drift')
    src_fd = os.open(P0, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    dst_fd = os.open(P1, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        before = {}
        for i in items:
            deadline(t0, STAGE_NS)
            name = i['path']
            digest, size, mode, uid = hash_relative(src_fd, name)
            if digest != p0_files[name]['sha256'] or size != i['size'] or mode != int(i['mode'], 8) or uid != UID:
                raise GateError('P0 first-party drift: ' + name)
            before[name] = {'sha256': digest, 'size': size, 'mode': mode}
            copy_relative(src_fd, dst_fd, name, digest, mode)
        for name in dirs:
            mkdir_relative(dst_fd, name)
        for name in generated + [binding]:
            digest, size, mode, uid = hash_relative(src_fd, name)
            if digest != p0_files[name]['sha256'] or uid != UID or mode != 0o600:
                raise GateError('P0 generated file drift: ' + name)
            if name in generated and size != 0:
                raise GateError('P0 npmrc not empty')
            before[name] = {'sha256': digest, 'size': size, 'mode': mode}
            copy_relative(src_fd, dst_fd, name, digest, mode)
        mkdir_relative(dst_fd, 'node_modules')
        after = {name: hash_relative(src_fd, name)[:3] for name in selected}
        for name, row in before.items():
            if after[name] != (row['sha256'], row['size'], row['mode']):
                raise GateError('P0 changed during P1 copy: ' + name)
            if hash_relative(dst_fd, name)[:3] != after[name]:
                raise GateError('P1 copy mismatch: ' + name)
    finally:
        os.close(src_fd)
        os.close(dst_fd)
    inv = snapshot_tree(P1, t0, STAGE_NS)
    compare_name_sets(set(inv), set(selected))
    parent_names = {'.'}
    for name in selected + dirs + ['node_modules']:
        p = PurePosixPath(name)
        while p != PurePosixPath('.'):
            p = p.parent
            parent_names.add(p.as_posix())
    parent_names.update(dirs + ['node_modules'])
    dirs_observed = snapshot_dirs(P1, t0, STAGE_NS)
    compare_name_sets(set(dirs_observed), parent_names)
    if any(row != {'uid': UID, 'mode': 0o700} for row in dirs_observed.values()):
        raise GateError('P1 directory uid/mode drift')
    return {'files': inv, 'directories': dirs_observed, 'selectedCount': len(selected)}


def copy_linux_dependencies(t0: int) -> tuple[dict, dict]:
    if LINUX_INPUT.is_symlink() or not LINUX_INPUT.is_dir():
        raise GateError('Linux dependency input missing')
    source_before = validate_q1_source(t0, STAGE_NS)
    if sum(v['type'] == 'file' for v in source_before.values()) != 46789 or sum(v['type'] == 'symlink' for v in source_before.values()) != 32:
        raise GateError('Linux dependency count drift')
    DEPS.mkdir(mode=0o700)
    src_fd = os.open(LINUX_INPUT, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    dst_fd = os.open(DEPS, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for name, row in source_before.items():
            deadline(t0, STAGE_NS)
            if row['type'] == 'file':
                copy_relative(src_fd, dst_fd, name, row['sha256'], row['mode'])
            else:
                parent, leaf = open_parent(dst_fd, name, create=True)
                try:
                    os.symlink(row['target'], leaf, dir_fd=parent)
                finally:
                    os.close(parent)
        source_after = validate_q1_source(t0, STAGE_NS)
        if source_after != source_before:
            raise GateError('Linux dependency input changed during clone')
        cloned = snapshot_tree(DEPS, t0, STAGE_NS)
        if cloned != source_before:
            raise GateError('Linux dependency clone differs')
    finally:
        os.close(src_fd)
        os.close(dst_fd)
    return source_before, cloned


def run_logged(label: str, argv: list[str], *, timeout: int, t0: int, budget_ns: int) -> dict:
    deadline(t0, budget_ns)
    out_path = ATTEMPT / (label + '.stdout')
    err_path = ATTEMPT / (label + '.stderr')
    out_fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    err_fd = os.open(err_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    started = time.monotonic_ns()
    proc = None
    timed_out = False
    try:
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=out_fd, stderr=err_fd,
                                env={'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C'},
                                start_new_session=True, close_fds=True)
        try:
            while proc.poll() is None:
                if (time.monotonic_ns() - started > timeout * 1_000_000_000 or
                        time.monotonic_ns() - t0 > budget_ns or
                        os.fstat(out_fd).st_size > MAX_LOG or os.fstat(err_fd).st_size > MAX_LOG):
                    raise subprocess.TimeoutExpired(argv, timeout)
                time.sleep(0.05)
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait(timeout=5)
    finally:
        os.close(out_fd)
        os.close(err_fd)
    elapsed = time.monotonic_ns() - started
    out_size = out_path.stat().st_size
    err_size = err_path.stat().st_size
    row = {'argv': argv, 'exit': proc.returncode if proc else None, 'timedOut': timed_out,
           'elapsedNs': str(elapsed), 'stdoutBytes': out_size, 'stderrBytes': err_size,
           'stdoutSha256': sha_file(out_path), 'stderrSha256': sha_file(err_path)}
    receipt(ATTEMPT / (label + '.json'), row)
    if timed_out or proc.returncode != 0 or out_size > MAX_LOG or err_size > MAX_LOG:
        raise GateError('command failed/oversized: ' + label)
    deadline(t0, budget_ns)
    return row


def run_patch_exec(label: str, action: str, timeout: int, t0: int) -> dict:
    argv = patch_exec_argv(action)
    out_path = ATTEMPT / (label + '.stdout')
    err_path = ATTEMPT / (label + '.stderr')
    out_fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    err_fd = os.open(err_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    started = time.monotonic_ns()
    top = None
    proc = None
    try:
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=out_fd, stderr=err_fd,
                                env={'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C'},
                                start_new_session=True, close_fds=True)
        if proc.poll() is None:
            top = run_logged(label + '-top', ['docker', 'top', PATCH_NAME], timeout=5,
                             t0=t0, budget_ns=STAGE_NS)
            top['execStillRunningAtSampleEnd'] = proc.poll() is None
        while proc.poll() is None:
            if (time.monotonic_ns() - started > timeout * 1_000_000_000 or
                    time.monotonic_ns() - t0 > STAGE_NS or
                    os.fstat(out_fd).st_size > MAX_LOG or os.fstat(err_fd).st_size > MAX_LOG):
                raise GateError('patch exec deadline/log cap: ' + action)
            time.sleep(0.05)
    except BaseException:
        if proc and proc.poll() is None:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait(timeout=5)
        raise
    finally:
        os.close(out_fd)
        os.close(err_fd)
    row = {'argv': argv, 'exit': proc.returncode, 'elapsedNs': str(time.monotonic_ns() - started),
           'stdoutBytes': out_path.stat().st_size, 'stderrBytes': err_path.stat().st_size,
           'stdoutSha256': sha_file(out_path), 'stderrSha256': sha_file(err_path),
           'topAttemptedDuringExec': top is not None,
           'topReceiptSha256': sha_file(ATTEMPT / (label + '-top.json')) if top else None,
           'execStillRunningAtSampleEnd': top['execStillRunningAtSampleEnd'] if top else False,
           'shortExecNoTop': top is None}
    receipt(ATTEMPT / (label + '.json'), row)
    if row['exit'] != 0 or row['stdoutBytes'] > MAX_LOG or row['stderrBytes'] > MAX_LOG:
        raise GateError('patch exec failed/oversized: ' + action)
    return row


def parse_log_json(label: str) -> object:
    data = (ATTEMPT / (label + '.stdout')).read_bytes()
    try:
        return json.loads(data)
    except json.JSONDecodeError as e:
        raise GateError('command JSON invalid: ' + label) from e


def docker_inspect(label: str, name: str, *, patch: bool, t0: int, budget_ns: int) -> dict:
    run_logged(label, ['docker', 'inspect', name], timeout=10, t0=t0, budget_ns=budget_ns)
    rows = parse_log_json(label)
    if not isinstance(rows, list) or len(rows) != 1:
        raise GateError('Docker inspect row count')
    validate_inspect(rows[0], patch=patch)
    return rows[0]


def docker_base(name: str, *, patch: bool) -> list[str]:
    return [
        'docker', 'create', '--pull=never', '--name', name, '--platform', 'linux/arm64',
        '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
        '--user', '501:501', '--pids-limit', '256', '--memory', '6g', '--cpus', '4',
        '--mount', f'type=bind,src={P1},dst={LOGICAL}',
        '--mount', f'type=bind,src={DEPS},dst={LOGICAL / "node_modules"}' + ('' if patch else ',readonly'),
        '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--workdir', str(LOGICAL),
    ]


def patch_create_argv() -> list[str]:
    return docker_base(PATCH_NAME, patch=True) + ['--entrypoint', '/bin/sleep', IMAGE, 'infinity']


def patch_exec_argv(action: str) -> list[str]:
    if action not in ('apply', 'verify'):
        raise GateError('unknown patch action')
    return ['docker', 'exec', '--user', '501:501', '--workdir', str(LOGICAL), PATCH_NAME,
            '/usr/bin/env', '-i', 'PATH=/usr/local/bin:/usr/bin:/bin',
            f'HOME={LOGICAL / ".sanitized-home"}', f'TMPDIR={LOGICAL / ".sanitized-home/tmp"}',
            'CI=1', 'NO_COLOR=1', '/usr/local/bin/node', 'scripts/braces-patch.mjs', action]


def build_create_argv() -> list[str]:
    env = ['-i', 'PATH=/usr/local/bin:/usr/bin:/bin', f'HOME={LOGICAL / ".sanitized-home"}',
           f'TMPDIR={LOGICAL / ".sanitized-home/tmp"}',
           f'XDG_CONFIG_HOME={LOGICAL / ".sanitized-home/config"}',
           f'XDG_CACHE_HOME={LOGICAL / ".sanitized-home/cache"}',
           f'npm_config_cache={LOGICAL / ".sanitized-home/npm-cache"}',
           f'npm_config_userconfig={LOGICAL / ".sanitized-home/npmrc"}',
           f'npm_config_globalconfig={LOGICAL / ".sanitized-home/global-npmrc"}',
           'FOLEGO_R7_ISOLATED_BUILD=1', f'FOLEGO_R7_ISOLATED_ROOT={LOGICAL}', 'CI=1',
           'NO_COLOR=1', 'CLOUDFLARE_CF_FETCH_ENABLED=false', 'WRANGLER_SEND_METRICS=false']
    return docker_base(BUILD_NAME, patch=False) + ['--entrypoint', '/usr/bin/env', IMAGE] + env + ['npm', 'run', 'build']


def image_precheck() -> dict:
    result = subprocess.run(['docker', 'image', 'inspect', IMAGE], stdin=subprocess.DEVNULL,
                            capture_output=True, timeout=15,
                            env={'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C'})
    if result.returncode or result.stderr or len(result.stdout) > MAX_LOG:
        raise GateError('local image inspect failed')
    rows = json.loads(result.stdout)
    if len(rows) != 1 or rows[0].get('Id') != IMAGE or rows[0].get('Architecture') != 'arm64' or rows[0].get('Os') != 'linux':
        raise GateError('image identity/platform drift')
    return {'id': IMAGE, 'inspectSha256': sha_bytes(result.stdout)}


def disk_measure() -> dict:
    return {'freeBytes': free_bytes(APPS),
            'p1AllocatedBytes': allocated_bytes(P1) if P1.exists() else 0,
            'depsAllocatedBytes': allocated_bytes(DEPS) if DEPS.exists() else 0,
            'evidenceAllocatedBytes': allocated_bytes(ATTEMPT) if ATTEMPT.exists() else 0}


def allocated_bytes(root: Path) -> int:
    total = 0
    for base, dirs, files in os.walk(root, followlinks=False):
        for name in dirs + files:
            s = (Path(base) / name).lstat()
            total += s.st_blocks * 512
    return total


def measure_cap(initial: dict) -> dict:
    now = disk_measure()
    increase = max(0, initial['freeBytes'] - now['freeBytes'])
    p0_baseline = json.loads(checked_document(P0_TERMINAL, EXPECTED['p0Terminal']))['freeAtArmedBytes']
    since_p0 = max(0, p0_baseline - now['freeBytes'])
    allocated = now['p1AllocatedBytes'] + now['depsAllocatedBytes'] + now['evidenceAllocatedBytes']
    if increase > CAP_BYTES or allocated > CAP_BYTES or since_p0 > CAP_BYTES:
        raise GateError('2 GiB measured cap exceeded')
    return {'initialFreeBytes': initial['freeBytes'], 'freeSpaceDeltaBytes': increase,
            'sinceP0ArmedFreeDeltaBytes': since_p0, 'allocatedBytes': allocated,
            'measuredCapBytes': CAP_BYTES, 'physicalQuotaProved': False}


def read_p1_patch_manifest(p1_manifest: dict) -> dict:
    rel = 'patches/braces-depth-v2/manifest.json'
    pinned = p1_manifest['files'].get(rel)
    root_fd = os.open(P1, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        data = read_relative(root_fd, rel)
    finally:
        os.close(root_fd)
    if not pinned or pinned.get('type') != 'file' or sha_bytes(data) != pinned.get('sha256'):
        raise GateError('P1 Braces manifest differs from P0 copy')
    manifest = json.loads(data)
    if manifest.get('revision') != 'folego-braces-depth-v2' or manifest.get('lockSha256') != EXPECTED['q1Lock']:
        raise GateError('P1 Braces manifest identity/lock drift')
    return manifest


def check_patch_diff(before: dict, after: dict, p1_manifest: dict) -> dict:
    manifest = read_p1_patch_manifest(p1_manifest)
    expected = manifest['files']
    for name in set(before) | set(after):
        if name.startswith('braces/'):
            continue
        if before.get(name) != after.get(name):
            raise GateError('non-Braces dependency changed: ' + name)
    braces_names = {name[7:] for name in after if name.startswith('braces/')}
    if braces_names != set(expected):
        raise GateError('Braces installed names differ from patched manifest')
    for name, row in expected.items():
        item = after.get('braces/' + name)
        if not item or item['type'] != 'file' or item['sha256'] != row['patchedSha256']:
            raise GateError('Braces patched hash mismatch: ' + name)
    if any(name.endswith('.braces-depth-v2.lock') or '.braces-depth-v2.lock/' in name for name in after):
        raise GateError('Braces lock not removed')
    return {'patchedFiles': {name: after['braces/' + name]['sha256'] for name in sorted(expected)},
            'beforeTreeSha256': sha_bytes(json.dumps(before, sort_keys=True, separators=(',', ':')).encode()),
            'afterTreeSha256': sha_bytes(json.dumps(after, sort_keys=True, separators=(',', ':')).encode())}


def validate_patch_verify(row: dict, manifest: dict) -> None:
    if not isinstance(row, dict) or row.get('revision') != manifest.get('revision'):
        raise GateError('patch verification revision drift')
    instances = row.get('instances')
    if not isinstance(instances, list) or len(instances) != 1:
        raise GateError('patch verification instance count drift')
    instance = instances[0]
    if (instance.get('path') != 'node_modules/braces' or instance.get('version') != '3.0.3' or
            instance.get('state') != 'patched' or
            instance.get('hashes') != {name: item['patchedSha256'] for name, item in manifest['files'].items()}):
        raise GateError('patch verification instance/hash mismatch')
    effective = row.get('effective')
    if not isinstance(effective, dict) or set(effective) != {'dynamic', 'fastGlob', 'micromatch', 'braces'}:
        raise GateError('patch effective module shape mismatch')
    for key in ('dynamic', 'fastGlob', 'micromatch'):
        path = effective[key]
        if (not isinstance(path, str) or path != os.path.normpath(path) or
                not path.startswith(str(LOGICAL / 'node_modules') + '/')):
            raise GateError('patch effective dependency escapes Linux tree')
    if effective['braces'] != str(LOGICAL / 'node_modules/braces/index.js'):
        raise GateError('patch effective Braces module differs from frozen instance')


def docker_probe(name: str, label: str, t0: int) -> tuple[int, bytes, bytes]:
    deadline(t0, CLEANUP_NS)
    result = subprocess.run(['docker', 'inspect', name], stdin=subprocess.DEVNULL,
                            capture_output=True, timeout=min(5, max(1, (CLEANUP_NS - (time.monotonic_ns() - t0)) // 1_000_000_000)),
                            env={'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C'})
    write_once(ATTEMPT / (label + '.stdout'), result.stdout)
    write_once(ATTEMPT / (label + '.stderr'), result.stderr)
    receipt(ATTEMPT / (label + '.json'), {'argv': ['docker', 'inspect', name], 'exit': result.returncode,
            'stdoutSha256': sha_bytes(result.stdout), 'stderrSha256': sha_bytes(result.stderr)})
    return result.returncode, result.stdout, result.stderr


def validate_absent_probe(name: str, exit_code: int, stdout: bytes, stderr: bytes) -> None:
    if exit_code != 1 or stdout or stderr.strip() != f'Error: No such object: {name}'.encode():
        raise GateError('Docker inspect absence is not unequivocal')


def docker_absent(name: str, *, label: str, t0: int, container_id: str | None = None) -> dict:
    # Two independent not-found observations, with daemon health between them.
    first = docker_probe(name, label + '-first', t0)
    validate_absent_probe(name, *first)
    daemon = run_logged(label + '-daemon', ['docker', 'info', '--format', '{{.ServerVersion}}'],
                        timeout=5, t0=t0, budget_ns=CLEANUP_NS)
    if not (ATTEMPT / (label + '-daemon.stdout')).read_bytes().strip():
        raise GateError('Docker daemon health response empty')
    second = docker_probe(name, label + '-second', t0)
    validate_absent_probe(name, *second)
    id_probe = None
    if container_id:
        third = docker_probe(container_id, label + '-id', t0)
        validate_absent_probe(container_id, *third)
        id_probe = sha_file(ATTEMPT / (label + '-id.json'))
    return {'firstProbeSha256': sha_file(ATTEMPT / (label + '-first.json')),
            'daemonSha256': sha_file(ATTEMPT / (label + '-daemon.json')),
            'secondProbeSha256': sha_file(ATTEMPT / (label + '-second.json')),
            'idProbeSha256': id_probe,
            'containerAbsent': True}


def cleanup_container(name: str, label: str) -> dict:
    cleanup_t0 = time.monotonic_ns()
    results = {'cleanupT0MonotonicNs': str(cleanup_t0), 'cleanupBudgetNs': str(CLEANUP_NS)}
    try:
        exit_code, stdout, stderr = docker_probe(name, label + '-initial', cleanup_t0)
        if exit_code == 0:
            rows = json.loads(stdout)
            if not isinstance(rows, list) or len(rows) != 1 or rows[0].get('Name') != '/' + name:
                raise GateError('cleanup inspect identity mismatch')
            results['containerId'] = rows[0].get('Id')
            if (rows[0].get('State') or {}).get('Running'):
                try:
                    results['stop'] = run_logged(label + '-stop', ['docker', 'stop', '-t', '5', name],
                                                 timeout=9, t0=cleanup_t0, budget_ns=CLEANUP_NS)
                except BaseException as stop_error:
                    results['stopError'] = type(stop_error).__name__ + ': ' + str(stop_error)
            try:
                results['rm'] = run_logged(label + '-rm', ['docker', 'rm', name],
                                           timeout=9, t0=cleanup_t0, budget_ns=CLEANUP_NS)
            except BaseException as rm_error:
                results['rmError'] = type(rm_error).__name__ + ': ' + str(rm_error)
        else:
            validate_absent_probe(name, exit_code, stdout, stderr)
        results['absence'] = docker_absent(name, label=label + '-absent', t0=cleanup_t0,
                                           container_id=results.get('containerId'))
        if 'stopError' in results or 'rmError' in results:
            raise GateError('cleanup command error despite observed absence')
        results['cleanupElapsedNs'] = str(time.monotonic_ns() - cleanup_t0)
        return results
    except BaseException as e:
        results['cleanupError'] = type(e).__name__ + ': ' + str(e)
        results['cleanupElapsedNs'] = str(time.monotonic_ns() - cleanup_t0)
        raise GateError('cleanup indeterminate: ' + results['cleanupError']) from e


def no_extra_names(root: Path, expected_files: set[str], expected_dirs: set[str]) -> None:
    files, dirs = set(), {'.'}
    for base, children, names in os.walk(root, followlinks=False):
        rel_base = Path(base).relative_to(root)
        dirs.add(rel_base.as_posix())
        for name in children[:]:
            p = Path(base) / name
            if p.is_symlink():
                children.remove(name)
                names.append(name)
        for name in names:
            files.add((rel_base / name).as_posix())
    compare_name_sets(files, expected_files)
    compare_name_sets(dirs, expected_dirs)


def stage_execute() -> None:
    t0 = time.monotonic_ns()
    authority, authority_sha = load_authority('stage')
    ensure_absent((P1, DEPS, ATTEMPT))
    ATTEMPT.mkdir(mode=0o700)
    armed_sha = receipt(ATTEMPT / 'prep-armed.json', {
        'schema': 'folego-g0-r7-linux-stage-armed-v1', 'stageAttemptId': STAGE_ID,
        't0MonotonicNs': str(t0), 'deadlineNs': str(STAGE_NS), 'p0Root': str(P0),
        'p1Root': str(P1), 'depsRoot': str(DEPS), 'imageIdDeclared': IMAGE,
        'declaredSha256': EXPECTED, 'sourceQaSha256': authority['stage']['qaSha256'],
        'sourceAuthoritySha256': authority_sha,
        'measuredCapBytes': CAP_BYTES, 'physicalQuotaProved': False,
        'previousFailedStageAccepted': False, 'spawnStarted': False})
    create_attempted = False
    cleanup_indeterminate = False
    first_failure = None
    try:
        items, setup = preflight_documents()
        if free_bytes(APPS) < MIN_FREE or os.stat(P0).st_dev != os.stat(APPS).st_dev:
            raise GateError('stage free space/device precheck failed')
        image = image_precheck()
        initial = disk_measure()
        checked_document(P0_TERMINAL, EXPECTED['p0Terminal'])
        p0_manifest = json.loads(checked_document(P0_COPY, EXPECTED['p0Copy']))
        p1_manifest = copy_p0_first_party(items, setup, p0_manifest['files'], t0)
        receipt(ATTEMPT / 'p1-input-manifest.json', p1_manifest)
        original, clone = copy_linux_dependencies(t0)
        receipt(ATTEMPT / 'linux-deps-before.json', original)
        receipt(ATTEMPT / 'linux-deps-clone-before.json', clone)
        measure_cap(initial)
        create_attempted = True
        run_logged('patch-create', patch_create_argv(), timeout=15, t0=t0, budget_ns=STAGE_NS)
        created_row = docker_inspect('patch-inspect-created', PATCH_NAME, patch=True, t0=t0, budget_ns=STAGE_NS)
        container_id = created_row.get('Id')
        if not isinstance(container_id, str) or len(container_id) != 64:
            raise GateError('patch container ID missing')
        run_logged('patch-start', ['docker', 'start', PATCH_NAME], timeout=15, t0=t0, budget_ns=STAGE_NS)
        row = docker_inspect('patch-inspect-started', PATCH_NAME, patch=True, t0=t0, budget_ns=STAGE_NS)
        if row.get('Id') != container_id or (row.get('State') or {}).get('Running') is not True:
            raise GateError('patch container not running')
        apply_run = run_patch_exec('patch-apply', 'apply', 120, t0)
        applied = parse_log_json('patch-apply')
        if not isinstance(applied, dict) or applied.get('status') != 'applied':
            raise GateError('patch apply status not applied')
        if docker_inspect('patch-inspect-after-apply', PATCH_NAME, patch=True, t0=t0, budget_ns=STAGE_NS).get('Id') != container_id:
            raise GateError('patch container changed after apply')
        verify_run = run_patch_exec('patch-verify', 'verify', 30, t0)
        verified = parse_log_json('patch-verify')
        patch_manifest = read_p1_patch_manifest(p1_manifest)
        validate_patch_verify(verified, patch_manifest)
        if docker_inspect('patch-inspect-after-verify', PATCH_NAME, patch=True, t0=t0, budget_ns=STAGE_NS).get('Id') != container_id:
            raise GateError('patch container changed after verify')
        create_attempted = False
        try:
            cleanup = cleanup_container(PATCH_NAME, 'patch-cleanup')
        except BaseException:
            cleanup_indeterminate = True
            raise
        if cleanup.get('containerId') != container_id:
            raise GateError('patch cleanup ID differs from created container')
        patched = snapshot_tree(DEPS, t0, STAGE_NS)
        patch_diff = check_patch_diff(clone, patched, p1_manifest)
        receipt(ATTEMPT / 'linux-deps-patched.json', patched)
        receipt(ATTEMPT / 'linux-deps-dirs-patched.json', snapshot_dirs(DEPS, t0, STAGE_NS))
        p1_after = snapshot_tree(P1, t0, STAGE_NS)
        if p1_after != p1_manifest['files']:
            raise GateError('P1 first-party changed during patch')
        if snapshot_dirs(P1, t0, STAGE_NS) != p1_manifest['directories']:
            raise GateError('P1 directories changed during patch')
        if validate_q1_source(t0, STAGE_NS) != original:
            raise GateError('Linux dependency source changed during patch')
        measure = measure_cap(initial)
        root_modes = {}
        for label, path in (('p1', P1), ('deps', DEPS), ('attempt', ATTEMPT)):
            root_modes[label] = root_identity(path)
            if root_modes[label]['uid'] != UID or root_modes[label]['mode'] != 0o700:
                raise GateError('stage root owner/mode drift: ' + label)
        lock_removed = not (P1 / '.braces-depth-v2.lock').exists()
        staging_removed = not any(p.name.startswith('.braces-depth-stage-') for p in P1.iterdir())
        if not lock_removed or not staging_removed:
            raise GateError('patch lock/staging remains')
        deadline(t0, STAGE_NS)
        receipt(ATTEMPT / 'stage-terminal.json', {
            'schema': 'folego-g0-r7-linux-stage-terminal-v1', 'status': 'STAGE_READY_FOR_INDEPENDENT_QA',
            'stageAttemptId': STAGE_ID, 'armedReceiptSha256': armed_sha,
            'p1ManifestSha256': sha_file(ATTEMPT / 'p1-input-manifest.json'),
            'depsBeforeSha256': sha_file(ATTEMPT / 'linux-deps-before.json'),
            'depsPatchedSha256': sha_file(ATTEMPT / 'linux-deps-patched.json'),
            'depsDirectoriesSha256': sha_file(ATTEMPT / 'linux-deps-dirs-patched.json'),
            'patchDiff': patch_diff, 'applyExit': 0, 'verifyExit': 0,
            'verificationRootWasRW': True, 'previousFailedStageAccepted': False,
            'lockRemoved': lock_removed,
            'stagingRemoved': staging_removed,
            'readOnlyMountPending': True, 'cleanup': cleanup, 'measure': measure,
            'rootOwnersAndModes': root_modes,
            'imageInspectSha256': image['inspectSha256'],
            'containerId': container_id,
            'patchCreateReceiptSha256': sha_file(ATTEMPT / 'patch-create.json'),
            'patchApplyReceiptSha256': sha_file(ATTEMPT / 'patch-apply.json'),
            'patchVerifyReceiptSha256': sha_file(ATTEMPT / 'patch-verify.json'),
            'patchLogDigests': {
                'apply': {'stdoutSha256': apply_run['stdoutSha256'], 'stderrSha256': apply_run['stderrSha256'],
                          'stdoutBytes': apply_run['stdoutBytes'], 'stderrBytes': apply_run['stderrBytes']},
                'verify': {'stdoutSha256': verify_run['stdoutSha256'], 'stderrSha256': verify_run['stderrSha256'],
                           'stdoutBytes': verify_run['stdoutBytes'], 'stderrBytes': verify_run['stderrBytes']}},
            'patchTopObservations': {
                'apply': {'attempted': apply_run['topAttemptedDuringExec'], 'duringExec': apply_run['execStillRunningAtSampleEnd'],
                          'receiptSha256': apply_run['topReceiptSha256']},
                'verify': {'attempted': verify_run['topAttemptedDuringExec'], 'duringExec': verify_run['execStillRunningAtSampleEnd'],
                           'receiptSha256': verify_run['topReceiptSha256']}},
            'patchInspectReceiptSha256': [sha_file(ATTEMPT / (label + '.json')) for label in
                ('patch-inspect-created', 'patch-inspect-started', 'patch-inspect-after-apply', 'patch-inspect-after-verify')],
            'elapsedNs': str(time.monotonic_ns() - t0), 'buildExecuted': False})
    except BaseException as e:
        first_failure = type(e).__name__ + ': ' + str(e)
        if create_attempted:
            try:
                cleanup_container(PATCH_NAME, 'patch-failed-cleanup')
            except BaseException as cleanup_error:
                cleanup_indeterminate = True
                first_failure += '; cleanup=' + type(cleanup_error).__name__ + ': ' + str(cleanup_error)
        receipt(ATTEMPT / 'stage-terminal.json', {
            'schema': 'folego-g0-r7-linux-stage-terminal-v1',
            'status': 'INDETERMINATE_NO_GO' if cleanup_indeterminate else 'EXPLICIT_NO_GO',
            'stageAttemptId': STAGE_ID, 'armedReceiptSha256': armed_sha,
            'firstFailure': first_failure, 'elapsedNs': str(time.monotonic_ns() - t0),
            'buildExecuted': False, 'previousFailedStageAccepted': False})
        raise


def build_start_attached(t0: int, run_state: dict) -> dict:
    label = 'build-start-attached'
    out_path = ATTEMPT / (label + '.stdout')
    err_path = ATTEMPT / (label + '.stderr')
    out_fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    err_fd = os.open(err_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    argv = ['docker', 'start', '--attach', BUILD_NAME]
    started = time.monotonic_ns()
    proc = None
    mid_inspect = None
    route_checked = False
    process_sampled = False
    try:
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=out_fd, stderr=err_fd,
                                env={'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C'},
                                close_fds=True, start_new_session=True)
        # Retain this fact even if P2 validation or cleanup later fails.
        run_state['buildSpawned'] = True
        while proc.poll() is None:
            deadline(t0, BUILD_NS)
            if os.fstat(out_fd).st_size > MAX_LOG or os.fstat(err_fd).st_size > MAX_LOG:
                raise GateError('build log cap exceeded')
            if time.monotonic_ns() - started > 1_000_000_000 and mid_inspect is None:
                mid_inspect = docker_inspect('build-inspect-running', BUILD_NAME, patch=False, t0=t0, budget_ns=BUILD_NS)
                run_logged('build-route-v4', ['docker', 'exec', BUILD_NAME, '/bin/cat', '/proc/net/route'],
                           timeout=10, t0=t0, budget_ns=BUILD_NS)
                validate_ipv4_routes((ATTEMPT / 'build-route-v4.stdout').read_text())
                run_logged('build-route-v6', ['docker', 'exec', BUILD_NAME, '/bin/cat', '/proc/net/ipv6_route'],
                           timeout=10, t0=t0, budget_ns=BUILD_NS)
                validate_ipv6_routes((ATTEMPT / 'build-route-v6.stdout').read_text())
                route_checked = True
                run_logged('build-top', ['docker', 'top', BUILD_NAME], timeout=10, t0=t0, budget_ns=BUILD_NS)
                process_sampled = bool((ATTEMPT / 'build-top.stdout').read_bytes())
            if time.monotonic_ns() - started > 180_000_000_000:
                raise GateError('build 180-second deadline')
            time.sleep(0.2)
        proc.wait(timeout=5)
    except BaseException:
        if proc and proc.poll() is None:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait(timeout=5)
        raise
    finally:
        os.close(out_fd)
        os.close(err_fd)
    row = {'argv': argv, 'exit': proc.returncode, 'elapsedNs': str(time.monotonic_ns() - started),
           'stdoutBytes': out_path.stat().st_size, 'stderrBytes': err_path.stat().st_size,
           'stdoutSha256': sha_file(out_path), 'stderrSha256': sha_file(err_path),
           'runningInspectObserved': mid_inspect is not None,
           'runningContainerId': mid_inspect.get('Id') if mid_inspect else None,
           'routeChecked': route_checked, 'processSampled': process_sampled}
    receipt(ATTEMPT / (label + '.json'), row)
    if (proc.returncode != 0 or row['stdoutBytes'] > MAX_LOG or row['stderrBytes'] > MAX_LOG or
            mid_inspect is None or not route_checked or not process_sampled):
        raise GateError('build failed, oversized or no mid-run inspect')
    return row


def validate_ipv4_routes(data: str) -> None:
    rows = data.strip().splitlines()
    if not rows or not rows[0].startswith('Iface'):
        raise GateError('IPv4 route table missing')
    for line in rows[1:]:
        cols = line.split()
        if len(cols) < 4 or cols[0] != 'lo' or cols[1] == '00000000':
            raise GateError('non-loopback/default IPv4 route')


def validate_ipv6_routes(data: str) -> None:
    for line in data.strip().splitlines():
        cols = line.split()
        if len(cols) < 10 or cols[-1] != 'lo':
            raise GateError('non-loopback IPv6 route')


def require_stage_ready() -> dict:
    path = ATTEMPT / 'stage-terminal.json'
    data = json.loads(path.read_bytes())
    if data.get('status') != 'STAGE_READY_FOR_INDEPENDENT_QA' or data.get('previousFailedStageAccepted') is not False:
        raise GateError('stage receipt not positive')
    if data.get('lockRemoved') is not True or data.get('stagingRemoved') is not True:
        raise GateError('stage lock/staging not clean')
    return data


def p0_selected_intact(selected: dict) -> None:
    root_fd = os.open(P0, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for name, row in selected.items():
            digest, size, mode, uid = hash_relative(root_fd, name)
            if (digest, size, mode) != (row['sha256'], row['size'], row['mode']) or uid != UID:
                raise GateError('P0 source changed: ' + name)
    finally:
        os.close(root_fd)


def build_execute() -> None:
    t0 = time.monotonic_ns()
    authority, authority_sha = load_authority('build')
    if (ATTEMPT / 'build-armed.json').exists() or (ATTEMPT / 'build-terminal.json').exists():
        raise GateError('build attempt already exists; zero retry')
    armed_sha = receipt(ATTEMPT / 'build-armed.json', {
        'schema': 'folego-g0-r7-linux-build-evidence-armed-v1', 'attemptId': BUILD_ID,
        't0MonotonicNs': str(t0), 'deadlineNs': str(BUILD_NS),
        'p0Root': str(P0), 'p1Root': str(P1), 'depsRoot': str(DEPS),
        'logicalRoot': str(LOGICAL), 'imageIdDeclared': IMAGE, 'declaredSha256': EXPECTED,
        'stageTerminalSha256Declared': authority['stageReceiptQa']['stageTerminalSha256'],
        'stageReceiptQaSha256': authority['stageReceiptQa']['qaSha256'],
        'sourceQaSha256': authority['build']['qaSha256'], 'sourceAuthoritySha256': authority_sha,
        'spawnStarted': False,
        'measuredCapBytes': CAP_BYTES, 'physicalQuotaProved': False,
        'runInput': None, 'committedPass': False})
    create_attempted = False
    run_state = {'buildSpawned': False}
    cleanup_indeterminate = False
    first_failure = None
    try:
        preflight_documents()
        validate_stage_qa_observed(authority)
        stage = require_stage_ready()
        image = image_precheck()
        initial = disk_measure()
        if stage.get('stageAttemptId') != STAGE_ID or not P1.is_dir() or not DEPS.is_dir():
            raise GateError('stage identity/root drift')
        p1_before = snapshot_tree(P1, t0, BUILD_NS)
        deps_before = snapshot_tree(DEPS, t0, BUILD_NS)
        p1_manifest = json.loads((ATTEMPT / 'p1-input-manifest.json').read_bytes())
        if (sha_file(ATTEMPT / 'p1-input-manifest.json') != stage.get('p1ManifestSha256') or
                p1_before != p1_manifest.get('files')):
            raise GateError('P1 first-party baseline drift')
        p1_dirs_before = snapshot_dirs(P1, t0, BUILD_NS)
        if p1_dirs_before != p1_manifest['directories']:
            raise GateError('P1 directories drift before build')
        p0_selected_intact(p1_manifest['files'])
        if sha_bytes(json.dumps(deps_before, sort_keys=True, separators=(',', ':')).encode()) != stage['patchDiff']['afterTreeSha256']:
            raise GateError('patched Linux dependency drift')
        if (P1 / '.braces-depth-v2.lock').exists() or any(x.name.startswith('.braces-depth-stage-') for x in P1.iterdir()):
            raise GateError('patch lock/staging reappeared')
        if json.loads((P1 / '.sites-runtime/execution-profile.json').read_bytes()) != {'executionProfile': 'portable'}:
            raise GateError('execution profile not portable')
        for rel in ('.sanitized-home/npmrc', '.sanitized-home/global-npmrc'):
            if (P1 / rel).read_bytes():
                raise GateError('private npmrc not empty')
        if any(x.name.startswith('.env') or x.name.startswith('.dev.vars') for x in P1.iterdir()):
            raise GateError('environment file in P1 root')
        measure_cap(initial)
        deps_root_at_mount = validate_deps_mount_identity(stage, t0)
        create_attempted = True
        run_logged('build-create', build_create_argv(), timeout=15, t0=t0, budget_ns=BUILD_NS)
        created_row = docker_inspect('build-inspect-created', BUILD_NAME, patch=False, t0=t0, budget_ns=BUILD_NS)
        container_id = created_row.get('Id')
        if not isinstance(container_id, str) or len(container_id) != 64:
            raise GateError('build container ID missing')
        run_result = build_start_attached(t0, run_state)
        if run_result.get('runningContainerId') != container_id:
            raise GateError('build running container ID drift')
        after_inspect = docker_inspect('build-inspect-exited', BUILD_NAME, patch=False, t0=t0, budget_ns=BUILD_NS)
        if after_inspect.get('Id') != container_id or (after_inspect.get('State') or {}).get('ExitCode') != 0:
            raise GateError('container exit not zero')
        create_attempted = False
        try:
            cleanup = cleanup_container(BUILD_NAME, 'build-cleanup')
        except BaseException:
            cleanup_indeterminate = True
            raise
        if cleanup.get('containerId') != container_id:
            raise GateError('build cleanup ID differs from created container')
        p1_after = snapshot_tree(P1, t0, BUILD_NS)
        p1_dirs_after = snapshot_dirs(P1, t0, BUILD_NS)
        deps_after = snapshot_tree(DEPS, t0, BUILD_NS)
        if deps_after != deps_before:
            raise GateError('read-only dependency tree changed')
        if validate_deps_mount_identity(stage, t0) != deps_root_at_mount:
            raise GateError('Linux dependency root changed during build')
        p0_selected_intact(p1_manifest['files'])
        validate_write_set(p1_before, p1_after)
        validate_directory_write_set(p1_dirs_before, p1_dirs_after)
        for rel in ('.sanitized-home/npmrc', '.sanitized-home/global-npmrc'):
            if (P1 / rel).read_bytes():
                raise GateError('private npmrc changed after build: ' + rel)
        for rel in ('dist/client/sw.js', '.browser-dist/sw.js'):
            if rel not in p1_after or p1_after[rel]['size'] <= 0:
                raise GateError('expected service worker missing')
        if p1_after['dist/client/sw.js']['sha256'] != p1_after['.browser-dist/sw.js']['sha256']:
            raise GateError('service worker copy hash mismatch')
        if not any(name.startswith('public/assets/') for name in p1_after):
            raise GateError('built public assets missing')
        measure = measure_cap(initial)
        receipt(ATTEMPT / 'build-before.json', p1_before)
        receipt(ATTEMPT / 'build-after.json', p1_after)
        receipt(ATTEMPT / 'build-directories-before.json', p1_dirs_before)
        receipt(ATTEMPT / 'build-directories-after.json', p1_dirs_after)
        deadline(t0, BUILD_NS)
        receipt(ATTEMPT / 'build-terminal.json', {
            'schema': 'folego-g0-r7-linux-build-evidence-terminal-v1',
            'status': 'BUILD_EVIDENCE_READY_FOR_INDEPENDENT_QA', 'attemptId': BUILD_ID,
            'armedReceiptSha256': armed_sha, 'buildExecuted': True,
            'buildExit': run_result['exit'], 'readOnlyMounted': True,
            'beforeSha256': sha_file(ATTEMPT / 'build-before.json'),
            'afterSha256': sha_file(ATTEMPT / 'build-after.json'),
            'directoriesBeforeSha256': sha_file(ATTEMPT / 'build-directories-before.json'),
            'directoriesAfterSha256': sha_file(ATTEMPT / 'build-directories-after.json'),
            'depsRootAtMount': deps_root_at_mount,
            'stdoutSha256': run_result['stdoutSha256'], 'stderrSha256': run_result['stderrSha256'],
            'stdoutBytes': run_result['stdoutBytes'], 'stderrBytes': run_result['stderrBytes'],
            'containerId': container_id,
            'createReceiptSha256': sha_file(ATTEMPT / 'build-create.json'),
            'runningInspectReceiptSha256': sha_file(ATTEMPT / 'build-inspect-running.json'),
            'createdInspectReceiptSha256': sha_file(ATTEMPT / 'build-inspect-created.json'),
            'exitedInspectReceiptSha256': sha_file(ATTEMPT / 'build-inspect-exited.json'),
            'runReceiptSha256': sha_file(ATTEMPT / 'build-start-attached.json'),
            'cleanup': cleanup, 'firstFailure': None,
            'measure': measure, 'elapsedNs': str(time.monotonic_ns() - t0),
            'runInput': None, 'committedPass': False})
    except BaseException as e:
        first_failure = type(e).__name__ + ': ' + str(e)
        if create_attempted:
            try:
                cleanup_container(BUILD_NAME, 'build-failed-cleanup')
            except BaseException as cleanup_error:
                cleanup_indeterminate = True
                first_failure += '; cleanup=' + type(cleanup_error).__name__ + ': ' + str(cleanup_error)
        receipt(ATTEMPT / 'build-terminal.json', {
            'schema': 'folego-g0-r7-linux-build-evidence-terminal-v1',
            'status': 'INDETERMINATE_NO_GO' if cleanup_indeterminate else 'EXPLICIT_NO_GO', 'attemptId': BUILD_ID,
            'armedReceiptSha256': armed_sha, 'buildExecuted': run_state['buildSpawned'],
            'firstFailure': first_failure, 'elapsedNs': str(time.monotonic_ns() - t0),
            'runInput': None, 'committedPass': False})
        raise


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('phase', choices=('stage', 'build'))
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    if not args.execute:
        raise GateError('SOURCE_ONLY_NO_OPERATIONAL_FLAG')
    if args.phase == 'stage':
        stage_execute()
    else:
        build_execute()
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except BaseException as e:
        print(type(e).__name__ + ': ' + str(e), file=sys.stderr)
        sys.exit(2)



