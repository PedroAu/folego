"""Disposable Seatbelt fixture. Never reads project or account data."""

import json
import os
import pathlib
import socket
import subprocess
import sys


def read_result(path):
    try:
        return {"ok": True, "value": pathlib.Path(path).read_text(encoding="utf-8")}
    except OSError as exc:
        return {"ok": False, "errno": exc.errno, "type": type(exc).__name__}


def bind_result(address):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind((address, 0))
        bound = sock.getsockname()[0]
    except OSError as exc:
        return {"ok": False, "bindOk": False, "errno": exc.errno, "type": type(exc).__name__}
    try:
        sock.listen(1)
        return {"ok": True, "bindOk": True, "listenOk": True, "bound": bound}
    except OSError as exc:
        return {"ok": False, "bindOk": True, "listenOk": False,
                "bound": bound, "errno": exc.errno, "type": type(exc).__name__}
    finally:
        sock.close()


def main():
    role, allowed, forbidden, alias = sys.argv[1:5]
    result = {
        "role": role,
        "pid": os.getpid(),
        "ppid": os.getppid(),
        "allowedRead": read_result(allowed),
        "forbiddenRead": read_result(forbidden),
        "aliasRead": read_result(alias),
        "loopbackBind": bind_result("127.0.0.1"),
        "wildcardBind": bind_result("0.0.0.0"),
    }
    if role == "child":
        cmd = [sys.executable, "-I", "-S", __file__, "grandchild", allowed, forbidden, alias]
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=8, check=False)
            result["grandchildExit"] = proc.returncode
            result["grandchild"] = json.loads(proc.stdout) if proc.stdout else None
            result["grandchildStderr"] = proc.stderr[-1000:]
        except (subprocess.TimeoutExpired, json.JSONDecodeError) as exc:
            result["grandchildError"] = type(exc).__name__
    print(json.dumps(result, sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
