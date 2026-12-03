import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent / "qa-independent-20261020-01"
sources = {
    "tests/helpers/saas-hosted-v1-fixtures.mjs": "3f272b055620982667be53d12d02c07a68437cb890927365dfd37673d3c41208",
    "tests/saas-hosted-h6-observer.runtime.ts": "659e216fb2afdb9934415ba9ca6f16411165ccc4cc5067f0087338199cb42ef8",
}
observed = {
    path: hashlib.sha256((root / path).read_bytes()).hexdigest()
    for path in sources
}
assert observed == sources, "Frozen H6 observer source changed"
out.mkdir(parents=True, exist_ok=False)
(out / "sources.json").write_text(json.dumps(observed, indent=2) + "\n")
cmd = [
    subprocess.check_output(["which", "node"], text=True).strip(),
    "--test",
    "tests/saas-hosted-h6-observer.runtime.ts",
]
(out / "invocation.json").write_text(
    json.dumps(
        {
            "argv": cmd,
            "deadlineSeconds": 180,
            "termGraceSeconds": 10,
            "retries": 0,
            "volume": False,
        },
        indent=2,
    )
    + "\n"
)
started = time.time()
owned = set()


def processes():
    rows = subprocess.check_output(
        ["ps", "-axo", "pid=,ppid=,pgid=,stat=,comm="], text=True
    )
    parsed = []
    for row in rows.splitlines():
        fields = row.split(None, 4)
        if len(fields) == 5:
            parsed.append(
                {
                    "pid": int(fields[0]),
                    "ppid": int(fields[1]),
                    "pgid": int(fields[2]),
                    "stat": fields[3],
                    "comm": fields[4],
                }
            )
    return parsed


def capture(pid):
    rows = processes()
    found = {pid} | owned
    while True:
        new = found | {row["pid"] for row in rows if row["ppid"] in found}
        if new == found:
            break
        found = new
    owned.update(found)
    return [row for row in rows if row["pid"] in found]


with (out / "command.log").open("w") as log:
    proc = subprocess.Popen(
        cmd,
        cwd=root,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    (out / "process.json").write_text(
        json.dumps(
            {"pid": proc.pid, "pgid": os.getpgid(proc.pid), "startedAt": started},
            indent=2,
        )
        + "\n"
    )
    interrupted = False
    while proc.poll() is None and time.time() - started < 180:
        capture(proc.pid)
        time.sleep(0.25)
    if proc.poll() is None:
        interrupted = True
        before = capture(proc.pid)
        (out / "deadline-processes.json").write_text(json.dumps(before, indent=2) + "\n")
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except ProcessLookupError:
            pass
        until = time.time() + 10
        while proc.poll() is None and time.time() < until:
            time.sleep(0.25)
        if proc.poll() is None:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except ProcessLookupError:
                pass
        proc.wait(timeout=5)

terminal = {
    "exitCode": proc.returncode,
    "interruptedByDeadline": interrupted,
    "elapsedSeconds": round(time.time() - started, 3),
    "remainingOwned": [
        row
        for row in processes()
        if row["pid"] in owned and not row["stat"].startswith("Z")
    ],
}
(out / "terminal.json").write_text(json.dumps(terminal, indent=2) + "\n")
print(json.dumps(terminal), flush=True)
sys.exit(124 if interrupted else proc.returncode)
