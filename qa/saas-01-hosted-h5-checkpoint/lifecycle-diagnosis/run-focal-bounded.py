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
case = sys.argv[1]
assert case in ('09', '10')
out = Path(__file__).resolve().parent / f'postfix-{case}-20261020-01'
out.mkdir(exist_ok=False)
sources = ['src/cloud.ts', 'src/main.ts', 'tests/saas-lifecycle.test.ts',
           'tests/saas-hosted-h5.spec.ts', 'playwright.saas-hosted-h5.config.ts',
           'tests/helpers/saas-hosted-h5-fixture.ts', 'tests/helpers/saas-hosted-h5-runner.mjs']
(out / 'sources.json').write_text(json.dumps({p: hashlib.sha256((root / p).read_bytes()).hexdigest() for p in sources}, indent=2))
cmd = [shutil.which('node'), 'node_modules/@playwright/test/cli.js', 'test',
       '--config', 'playwright.saas-hosted-h5.config.ts', '--project', 'chromium-390',
       '--headed', '--grep', rf'\bH5-{case}\b']
env = os.environ.copy()
env.pop('FOLEGO_H5_CLI_PREFLIGHT', None)
env['FOLEGO_H5_OUTPUT'] = str(out)
(out / 'invocation.json').write_text(json.dumps({'argv': cmd, 'deadlineSeconds': 180, 'termGraceSeconds': 10, 'retries': 0, 'globalSetupRequired': True}, indent=2))
started = time.time()
owned = set()

def processes():
    rows = subprocess.check_output(['ps', '-axo', 'pid=,ppid=,pgid=,stat=,comm='], text=True)
    parsed = []
    for row in rows.splitlines():
        fields = row.split(None, 4)
        if len(fields) == 5:
            parsed.append({'pid': int(fields[0]), 'ppid': int(fields[1]), 'pgid': int(fields[2]), 'stat': fields[3], 'comm': fields[4]})
    return parsed

def capture(pid):
    rows = processes()
    found = {pid} | owned
    while True:
        new = found | {r['pid'] for r in rows if r['ppid'] in found}
        if new == found:
            break
        found = new
    owned.update(found)
    return [r for r in rows if r['pid'] in found]

with (out / 'command.log').open('w') as log:
    proc = subprocess.Popen(cmd, cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    (out / 'process.json').write_text(json.dumps({'pid': proc.pid, 'pgid': os.getpgid(proc.pid), 'startedAt': started}, indent=2))
    print(json.dumps({'case': case, 'pid': proc.pid, 'output': str(out)}), flush=True)
    interrupted = False
    while proc.poll() is None and time.time() - started < 180:
        capture(proc.pid)
        time.sleep(0.25)
    if proc.poll() is None:
        interrupted = True
        before = capture(proc.pid)
        (out / 'deadline-processes.json').write_text(json.dumps(before, indent=2))
        for row in reversed(before):
            try:
                os.kill(row['pid'], signal.SIGTERM)
            except ProcessLookupError:
                pass
        until = time.time() + 10
        while time.time() < until and any(r['pid'] in owned and not r['stat'].startswith('Z') for r in processes()):
            time.sleep(0.25)
        remaining = [r for r in processes() if r['pid'] in owned and not r['stat'].startswith('Z')]
        for row in remaining:
            try:
                os.kill(row['pid'], signal.SIGKILL)
            except ProcessLookupError:
                pass
        proc.wait(timeout=5)
    terminal = {'case': case, 'exitCode': proc.returncode, 'interruptedByDeadline': interrupted, 'elapsedSeconds': round(time.time()-started, 3), 'remainingOwned': [r for r in processes() if r['pid'] in owned]}
    (out / 'terminal.json').write_text(json.dumps(terminal, indent=2))
    print(json.dumps(terminal), flush=True)
sys.exit(124 if interrupted else proc.returncode)
