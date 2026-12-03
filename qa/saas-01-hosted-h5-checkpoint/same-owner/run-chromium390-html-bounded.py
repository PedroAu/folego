import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[3]
phase = sys.argv[1]
assert phase in ("phase-client", "phase-journeys")
base = Path(__file__).resolve().parent / "chromium390-html-20261020-02"
out = base / phase

sources = {
    "src/cloud.ts": "a4d0b30de0df847b86e66da943fcdfdc7699f89b8227b836290409abaf488d49",
    "src/main.ts": "ad89f49efcfc53787d143e0a726d566de3b0e0da7aa8ccaee7b887a7c9aa3307",
    "tests/saas-lifecycle.test.ts": "a15f1de34985beed7e95d9131da56f05490c7a5af0840a2ad3531268033f47ef",
    "tests/saas-hosted-h5.spec.ts": "f7843e7b88274d938956018b08daef644492c908561cde5eab77fcafd1ed9c78",
    "playwright.saas-hosted-h5.config.ts": "6ab811fe29ee2e0f970a28d67b22c1e7bad5204145cf6d0e5854a9e90aaf1e88",
    "tests/helpers/saas-hosted-h5-fixture.ts": "2e565ab182382a82f630d9fcf61b9fa82f069c5d24503a5e99d0ab4e1f855fc2",
    "tests/helpers/saas-hosted-h5-runner.mjs": "4a106abea06a1c8f65f42f6b53bac0d40d17b5edae85ee0d34f7db6b4499006e",
    "tests/helpers/saas-hosted-runtime.mjs": "f67fe2e0f25b04f37fce13425ab935a3a4061572997c5cec7e1bf08cb1a30e49",
}

observed = {
    path: hashlib.sha256((root / path).read_bytes()).hexdigest()
    for path in sources
}
assert observed == sources, "Frozen same-owner source changed"
if phase == "phase-journeys":
    client = json.loads((base / "phase-client" / "terminal.json").read_text())
    assert client["exitCode"] == 0 and not client["interruptedByDeadline"], (
        "Client gate blocks same-owner journeys"
    )

out.mkdir(parents=True, exist_ok=False)
(out / "sources.json").write_text(json.dumps(observed, indent=2) + "\n")
grep = r"\bH5-00\b" if phase == "phase-client" else r"\bH5-(11|12|13)\b"
cmd = [
    shutil.which("node"),
    "node_modules/@playwright/test/cli.js",
    "test",
    "--config",
    "playwright.saas-hosted-h5.config.ts",
    "--project",
    "chromium-390",
    "--headed",
    "--grep",
    grep,
]
env = os.environ.copy()
env.pop("FOLEGO_H5_CLI_PREFLIGHT", None)
env["FOLEGO_H5_OUTPUT"] = str(out)
(out / "invocation.json").write_text(
    json.dumps(
        {
            "argv": cmd,
            "deadlineSeconds": 180,
            "termGraceSeconds": 10,
            "retries": 0,
            "globalSetupRequired": True,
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
        env=env,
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
    print(json.dumps({"phase": phase, "pid": proc.pid, "output": str(out)}), flush=True)
    interrupted = False
    while proc.poll() is None and time.time() - started < 180:
        capture(proc.pid)
        time.sleep(0.25)
    if proc.poll() is None:
        interrupted = True
        before = capture(proc.pid)
        (out / "deadline-processes.json").write_text(json.dumps(before, indent=2) + "\n")
        for row in reversed(before):
            try:
                os.kill(row["pid"], signal.SIGTERM)
            except ProcessLookupError:
                pass
        until = time.time() + 10
        while time.time() < until and any(
            row["pid"] in owned and not row["stat"].startswith("Z")
            for row in processes()
        ):
            time.sleep(0.25)
        remaining = [
            row
            for row in processes()
            if row["pid"] in owned and not row["stat"].startswith("Z")
        ]
        for row in remaining:
            try:
                os.kill(row["pid"], signal.SIGKILL)
            except ProcessLookupError:
                pass
        proc.wait(timeout=5)

terminal = {
    "phase": phase,
    "exitCode": proc.returncode,
    "interruptedByDeadline": interrupted,
    "elapsedSeconds": round(time.time() - started, 3),
    "remainingOwned": [row for row in processes() if row["pid"] in owned],
}
(out / "terminal.json").write_text(json.dumps(terminal, indent=2) + "\n")
print(json.dumps(terminal), flush=True)
sys.exit(124 if interrupted else proc.returncode)
