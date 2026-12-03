import json
import os
from pathlib import Path
import signal
import subprocess
import time

destination = Path(__file__).resolve().parent
started = time.monotonic()
environment = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "TMPDIR": "/tmp", "LANG": "en_US.UTF-8"}
command = ["node", str(destination / "probe.mjs")]
process = subprocess.Popen(command, env=environment, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True, text=True)
(destination / "launch.json").write_text(json.dumps({"pid": process.pid, "watchdogPid": os.getpid(), "command": command, "timeoutSeconds": 60, "attempt": 2}, indent=2) + "\n")
print(json.dumps({"started": True, "pid": process.pid, "watchdogPid": os.getpid(), "destination": str(destination)}), flush=True)
timeout = False
killed = []
try:
    stdout, stderr = process.communicate(timeout=60)
except subprocess.TimeoutExpired:
    timeout = True
    records = subprocess.check_output(["ps", "-axo", "pid=,ppid="], text=True)
    parents = {int(parts[0]): int(parts[1]) for line in records.splitlines() if len(parts := line.split()) == 2}
    owned = {process.pid}
    while True:
        more = {pid for pid, parent in parents.items() if parent in owned}
        if more.issubset(owned):
            break
        owned.update(more)
    for sig in (signal.SIGTERM, signal.SIGKILL):
        for pid in sorted(owned, reverse=True):
            try:
                os.kill(pid, sig)
                killed.append({"pid": pid, "signal": sig.value})
            except ProcessLookupError:
                pass
        if sig == signal.SIGTERM:
            time.sleep(0.3)
    stdout, stderr = process.communicate(timeout=3)
(destination / "stdout.log").write_text(stdout)
(destination / "stderr.log").write_text(stderr)
result = {"exitCode": process.returncode, "timeout": timeout, "elapsedSeconds": round(time.monotonic() - started, 3), "ownedSignals": killed, "attempt": 2}
(destination / "terminal.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result), flush=True)
raise SystemExit(1 if timeout else process.returncode)

