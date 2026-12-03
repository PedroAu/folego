"""FD-held, exclusive, atomically published canonical JSON receipts."""

import hashlib
import json
import os
import secrets
import stat
from pathlib import Path


DIR_FLAGS = os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0) | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW
MAX_RECEIPT = 8 * 1024 * 1024


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def open_dir_chain(path):
    path = Path(path)
    if not path.is_absolute():
        raise ValueError('directory must be absolute')
    fd = os.open('/', DIR_FLAGS)
    try:
        for part in path.parts[1:]:
            next_fd = os.open(part, DIR_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = next_fd
        return fd
    except BaseException:
        os.close(fd)
        raise


def _identity(info, digest):
    return {'sha256': digest, 'dev': info.st_dev, 'ino': info.st_ino,
            'uid': info.st_uid, 'mode': stat.S_IMODE(info.st_mode), 'size': info.st_size}


class ReceiptDir:
    def __init__(self, fd, *, expected=None):
        self.fd = fd
        info = os.fstat(fd)
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
            raise RuntimeError('receipt directory owner/mode/type mismatch')
        self.identity = {'dev': info.st_dev, 'ino': info.st_ino, 'uid': info.st_uid,
                         'mode': stat.S_IMODE(info.st_mode)}
        if expected is not None and self.identity != expected:
            raise RuntimeError('receipt directory identity mismatch')

    @classmethod
    def create(cls, absolute_path):
        path = Path(absolute_path)
        parent = open_dir_chain(path.parent)
        try:
            os.mkdir(path.name, mode=0o700, dir_fd=parent)
            os.fsync(parent)
            fd = os.open(path.name, DIR_FLAGS, dir_fd=parent)
        finally:
            os.close(parent)
        return cls(fd)

    @classmethod
    def from_passed_fd(cls, passed_fd, *, expected):
        return cls(os.dup(passed_fd), expected=expected)

    def close(self):
        os.close(self.fd)

    def _name(self, name):
        if not name or '/' in name or name in ('.', '..') or name.startswith('.tmp-'):
            raise ValueError('invalid receipt name')
        return name

    def publish(self, name, value):
        name = self._name(name)
        data = canonical(value)
        if len(data) > MAX_RECEIPT:
            raise RuntimeError('receipt byte cap exceeded')
        temp = '.tmp-' + name + '-' + secrets.token_hex(12)
        fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=self.fd)
        try:
            os.fchmod(fd, 0o600)
            view = memoryview(data)
            while view:
                written = os.write(fd, view)
                if written <= 0:
                    raise OSError('short receipt write')
                view = view[written:]
            os.fsync(fd)
            before = os.fstat(fd)
            # Hard-link publication is atomic and fails if the name already exists.
            os.link(temp, name, src_dir_fd=self.fd, dst_dir_fd=self.fd, follow_symlinks=False)
            os.fsync(self.fd)
            actual, identity = self.read(name)
            if actual != value or identity['ino'] != before.st_ino or identity['dev'] != before.st_dev:
                raise RuntimeError('receipt publication/readback mismatch')
            return identity
        finally:
            os.close(fd)
            os.unlink(temp, dir_fd=self.fd)
            os.fsync(self.fd)

    def read(self, name, *, expected=None):
        name = self._name(name)
        fd = os.open(name, FILE_FLAGS, dir_fd=self.fd)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
                raise RuntimeError('receipt file owner/mode/type mismatch')
            if info.st_size > MAX_RECEIPT:
                raise RuntimeError('receipt byte cap exceeded')
            data = bytearray()
            while True:
                chunk = os.read(fd, 1024 * 1024)
                if not chunk:
                    break
                data.extend(chunk)
                if len(data) > MAX_RECEIPT:
                    raise RuntimeError('receipt byte cap exceeded')
            after = os.fstat(fd)
            if (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns) != (
                after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns
            ):
                raise RuntimeError('receipt changed during FD read')
            blob = bytes(data)
            value = json.loads(blob)
            if canonical(value) != blob:
                raise RuntimeError('receipt is not canonical JSON')
            identity = _identity(info, sha256(blob))
            if expected is not None and identity != expected:
                raise RuntimeError('receipt identity/SHA mismatch')
            return value, identity
        finally:
            os.close(fd)
