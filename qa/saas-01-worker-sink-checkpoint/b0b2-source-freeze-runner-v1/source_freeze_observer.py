#!/usr/bin/env python3
"""Independent synthetic watchdog and bounded write-set observer for source freeze."""

import hashlib
import json
import os
import signal
import stat
import sys
import time
from pathlib import Path


MAX_ENTRIES = 10_000
MAX_ROOTS = 8


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')


def write_once(path, obj):
    blob = canonical(obj)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        view = memoryview(blob)
        while view:
            count = os.write(fd, view)
            if count <= 0:
                raise OSError('short write')
            view = view[count:]
        os.fsync(fd)
    finally:
        os.close(fd)
    dfd = os.open(path.parent, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
    try:
        os.fsync(dfd)
    finally:
        os.close(dfd)
    if path.read_bytes() != blob:
        raise OSError('receipt readback mismatch')
    return digest(blob)


def snapshot(roots):
    if len(roots) > MAX_ROOTS:
        raise RuntimeError('too many watch roots')
    rows = {}
    for root in roots:
        path = Path(root)
        if not path.is_absolute() or path.is_symlink() or not path.exists():
            raise RuntimeError('invalid watch root')
        for base, dirs, files in os.walk(path, followlinks=False):
            for name in ['.'] + dirs + files:
                entry = Path(base) if name == '.' else Path(base) / name
                s = entry.lstat()
                if not (stat.S_ISREG(s.st_mode) or stat.S_ISDIR(s.st_mode) or stat.S_ISLNK(s.st_mode)):
                    raise RuntimeError('special watched entry')
                rows[str(entry)] = (s.st_dev, s.st_ino, s.st_mode, s.st_size, s.st_mtime_ns,
                                    os.readlink(entry) if stat.S_ISLNK(s.st_mode) else None)
                if len(rows) > MAX_ENTRIES:
                    raise RuntimeError('watch root entry cap exceeded')
    return rows


def parent_alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def stop_latest_child(attempt):
    rows = sorted(attempt.glob('active-*.json'))
    if not rows:
        return None
    try:
        active = json.loads(rows[-1].read_text())
        pid = active['pid']
        if not isinstance(pid, int) or pid <= 1 or os.getpgid(pid) != pid:
            return 'active pid/group invalid'
        os.killpg(pid, signal.SIGTERM)
        until = time.monotonic() + 2
        while time.monotonic() < until:
            try:
                os.getpgid(pid)
            except ProcessLookupError:
                return 'TERM group ended'
            time.sleep(0.02)
        os.killpg(pid, signal.SIGKILL)
        return 'KILL group sent'
    except ProcessLookupError:
        return 'active group already absent'
    except Exception as exc:
        return type(exc).__name__ + ': ' + str(exc)


def main():
    if len(sys.argv) < 5:
        return 2
    attempt = Path(sys.argv[1])
    parent_pid = int(sys.argv[2])
    deadline_ns = int(sys.argv[3])
    armed_sha = sys.argv[4]
    roots = sys.argv[5:]
    if not attempt.is_absolute() or attempt.is_symlink() or not attempt.is_dir():
        return 2
    armed = attempt / 'armed.json'
    data = armed.read_bytes()
    if digest(data) != armed_sha:
        return 2
    payload = json.loads(data)
    if payload.get('schema') != 'gb-b0b2-source-freeze-armed-v1' or payload.get('watchRoots') != roots:
        return 2
    before = snapshot(roots)
    write_once(attempt / 'observer-start.json', {
        'schema': 'gb-b0b2-source-freeze-observer-start-v1', 'armedSha256': armed_sha,
        'parentPid': parent_pid, 'watchRootCount': len(roots), 'entryCount': len(before),
        'coverage': 'watched-roots-only',
    })
    reason = None
    terminal_sha = None
    while True:
        terminal = attempt / 'terminal.json'
        if terminal.exists():
            terminal_sha = digest(terminal.read_bytes())
            break
        if not parent_alive(parent_pid):
            reason = 'parent missing before terminal'
            break
        if time.monotonic_ns() >= deadline_ns:
            reason = 'independent deadline'
            break
        time.sleep(0.02)
    child_action = stop_latest_child(attempt) if reason else None
    after = snapshot(roots)
    changed = sorted(key for key in before.keys() | after.keys() if before.get(key) != after.get(key))
    status = 'OBSERVED' if terminal_sha and not reason and not changed else 'NO_GO'
    write_once(attempt / 'observer-finish.json', {
        'schema': 'gb-b0b2-source-freeze-observer-finish-v1', 'armedSha256': armed_sha,
        'terminalSha256': terminal_sha, 'status': status, 'reason': reason,
        'childAction': child_action, 'watchedChanges': changed,
        'writeSetCoverage': 'watched-roots-only; not global proof',
    })
    return 0 if status == 'OBSERVED' else 1


if __name__ == '__main__':
    raise SystemExit(main())
