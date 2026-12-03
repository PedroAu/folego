#!/usr/bin/env python3
"""R4: attest both macOS Unix peers on FD4 before Node can read FD3."""

import hashlib
import json
import os
import socket
import stat
import struct
import sys

SOL_LOCAL = 0
LOCAL_PEERPID = 2
PROTOCOL = "folego-h5-r4-fd-peer-v1"
FRAME_LIMIT = 512


def reject():
    os.write(2, b"G1_R4_FD_PEER_REJECTED\n")
    raise SystemExit(1)


def peer_pid(fd):
    if not stat.S_ISSOCK(os.fstat(fd).st_mode):
        reject()
    duplicate = os.dup(fd)
    with socket.socket(fileno=duplicate) as channel:
        if channel.family != socket.AF_UNIX or channel.getsockopt(socket.SOL_SOCKET, socket.SO_TYPE) != socket.SOCK_STREAM:
            reject()
        raw = channel.getsockopt(SOL_LOCAL, LOCAL_PEERPID, 4)
        if len(raw) != 4:
            reject()
        return struct.unpack("=i", raw)[0]


def main():
    if (sys.flags.isolated != 1 or sys.flags.no_site != 1 or len(sys.argv) < 7
            or sys.argv[1] != "--parent-pid"
            or sys.argv[3] != "--exec-node"):
        reject()
    expected_text = sys.argv[2]
    if not expected_text.isascii() or not expected_text.isdecimal() or str(int(expected_text)) != expected_text:
        reject()
    expected_supervisor_pid = int(expected_text)
    node, script, child_args = sys.argv[4], sys.argv[5], sys.argv[6:]
    if not os.path.isabs(node) or not os.path.isabs(script) or not child_args:
        reject()
    parent = os.getppid()
    if parent <= 1 or expected_supervisor_pid != parent:
        reject()
    fd3_peer = peer_pid(3)
    fd4_peer = peer_pid(4)
    if fd3_peer != expected_supervisor_pid or fd4_peer != expected_supervisor_pid:
        reject()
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
    frame = {
        "fd3PeerPid": fd3_peer,
        "fd3Type": "AF_UNIX_SOCK_STREAM",
        "fd4PeerPid": fd4_peer,
        "fd4Type": "AF_UNIX_SOCK_STREAM",
        "kind": "FD_PEER_ATTESTED",
        "pid": os.getpid(),
        "ppid": parent,
        "protocol": PROTOCOL,
        "wrapperSha256": wrapper_hash,
    }
    wire = (json.dumps(frame, sort_keys=True, separators=(",", ":")) + "\n").encode("ascii")
    if len(wire) > FRAME_LIMIT or os.write(4, wire) != len(wire):
        reject()
    os.set_inheritable(3, True)
    os.set_inheritable(4, True)
    os.execve(node, [node, script, *child_args], dict(os.environ))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError):
        reject()
