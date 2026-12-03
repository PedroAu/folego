#!/usr/bin/env python3
"""Fail-closed macOS AF_UNIX FD peer check before execing the frozen Node child."""

import hashlib
import os
import socket
import stat
import struct
import sys

SOL_LOCAL = 0
LOCAL_PEERPID = 2
PROOF_KEY = "FOLEGO_G1_FD_PEER_PROOF"


def reject():
    os.write(2, b"G1_FD_PEER_REJECTED\n")
    raise SystemExit(1)


def peer_pid(fd):
    if not stat.S_ISSOCK(os.fstat(fd).st_mode):
        reject()
    duplicate = os.dup(fd)
    # socket.socket owns and closes only the duplicate, never FD3/FD4.
    with socket.socket(fileno=duplicate) as channel:
        if channel.family != socket.AF_UNIX or channel.getsockopt(socket.SOL_SOCKET, socket.SO_TYPE) != socket.SOCK_STREAM:
            reject()
        raw = channel.getsockopt(SOL_LOCAL, LOCAL_PEERPID, 4)
        if len(raw) != 4:
            reject()
        return struct.unpack("=i", raw)[0]


def main():
    # Fixed positional contract; the supervisor supplies literal frozen paths.
    if len(sys.argv) < 8 or sys.argv[1] != "--parent-pid" or sys.argv[3] != "--node" or sys.argv[5] != "--script":
        reject()
    try:
        expected_parent = int(sys.argv[2])
    except ValueError:
        reject()
    node, script, child_args = sys.argv[4], sys.argv[6], sys.argv[7:]
    if expected_parent <= 1 or os.getppid() != expected_parent or not os.path.isabs(node) or not os.path.isabs(script):
        reject()
    if peer_pid(3) != expected_parent or peer_pid(4) != expected_parent:
        reject()
    # No extra inherited socket may bypass the Seatbelt policy.
    for name in os.listdir("/dev/fd"):
        if not name.isdigit() or int(name) < 5:
            continue
        try:
            info = os.fstat(int(name))
        except OSError:
            continue
        if stat.S_ISSOCK(info.st_mode):
            reject()
    with open(__file__, "rb") as source:
        wrapper_hash = hashlib.sha256(source.read()).hexdigest()
    environment = dict(os.environ)
    environment[PROOF_KEY] = f"{expected_parent}:{os.getpid()}:{wrapper_hash}"
    os.set_inheritable(3, True)
    os.set_inheritable(4, True)
    os.execve(node, [node, script, *child_args], environment)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, socket.error):
        reject()
