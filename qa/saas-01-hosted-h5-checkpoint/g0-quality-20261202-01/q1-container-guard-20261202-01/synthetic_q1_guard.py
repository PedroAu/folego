#!/usr/bin/env python3
"""One-shot synthetic Docker containment probe. No product source is mounted."""

import datetime
import hashlib
import json
import os
import pathlib
import subprocess
import tempfile
import time


HERE = pathlib.Path(__file__).resolve().parent
EVIDENCE = HERE / 'synthetic-q1-guard-evidence.json'
IMAGE = 'node:22.23.5-bookworm-slim'
IMAGE_ID = 'sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
PROBE = r'''const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const {spawnSync} = require('node:child_process');

function attemptWrite(path) {
  try { fs.writeFileSync(path, 'synthetic\n'); return {ok:true}; }
  catch (e) { return {ok:false, code:e.code}; }
}
function attemptConnect() {
  return new Promise(resolve => {
    const socket = net.connect({host:'198.51.100.1',port:9});
    socket.setTimeout(1200);
    socket.once('connect', () => { socket.destroy(); resolve({ok:true}); });
    socket.once('error', e => resolve({ok:false, code:e.code}));
    socket.once('timeout', () => { socket.destroy(); resolve({ok:false, code:'TIMEOUT'}); });
  });
}
function attemptBind(host) {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', e => resolve({ok:false, code:e.code}));
    server.listen(0, host, () => server.close(() => resolve({ok:true})));
  });
}
(async () => {
  const depth = Number(process.argv[2] || 0);
  const record = {
    depth,
    allowed: fs.readFileSync('/input/allowed.txt','utf8').trim(),
    forbiddenVisible: fs.existsSync('/unmounted/forbidden.txt'),
    interfaces: Object.keys(os.networkInterfaces()),
    routeLines: fs.readFileSync('/proc/net/route','utf8').trim().split('\n'),
    home: process.env.HOME,
    tmpdir: process.env.TMPDIR,
    inputWrite: attemptWrite('/input/forbidden-write.txt'),
    outputWrite: attemptWrite('/output/depth-' + depth + '.txt'),
    tmpWrite: attemptWrite('/tmp/depth-' + depth + '.txt'),
    externalConnect: await attemptConnect(),
    loopbackBind: await attemptBind('127.0.0.1'),
    wildcardBind: await attemptBind('0.0.0.0'),
  };
  if (depth < 2) {
    const child = spawnSync(process.execPath, ['/input/probe.cjs', String(depth + 1)],
      {encoding:'utf8',timeout:4000});
    record.child = {exit:child.status, signal:child.signal, error:child.error?.code || null,
      stdout:child.stdout, stderr:child.stderr};
  }
  if (depth === 0) await new Promise(resolve => setTimeout(resolve, 3000));
  process.stdout.write(JSON.stringify(record) + '\n');
})().catch(e => { process.stderr.write(String(e)); process.exitCode = 1; });
'''


def run(args, timeout=15):
    p = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    return {'argv': args, 'exit': p.returncode, 'stdout': p.stdout, 'stderr': p.stderr}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def inspect_record(raw):
    obj = json.loads(raw['stdout'])[0]
    cfg = obj['HostConfig']
    return {
        'id': obj['Id'], 'state': obj['State']['Status'], 'networkMode': cfg['NetworkMode'],
        'readOnlyRootfs': cfg['ReadonlyRootfs'], 'capDrop': cfg['CapDrop'],
        'securityOpt': cfg['SecurityOpt'], 'pidsLimit': cfg['PidsLimit'],
        'memory': cfg['Memory'], 'user': obj['Config']['User'],
        'mounts': [{'type': m['Type'], 'destination': m['Destination'], 'rw': m['RW']}
                   for m in obj['Mounts']],
        'tmpfs': cfg['Tmpfs'],
    }


def check_tree(record, depth=0):
    require(record['depth'] == depth, 'depth mismatch')
    require(record['allowed'] == 'synthetic-allowed', 'allowlist input mismatch')
    require(record['forbiddenVisible'] is False, 'forbidden host sibling visible')
    require(record['interfaces'] == ['lo'], 'unexpected network interface')
    require(len(record['routeLines']) == 1, 'unexpected route')
    require(record['home'] == '/home/nobody' and record['tmpdir'] == '/tmp', 'private env mismatch')
    require(record['inputWrite']['ok'] is False, 'readonly input writable')
    require(record['outputWrite']['ok'] is True and record['tmpWrite']['ok'] is True,
            'private output/temp unwritable')
    require(record['externalConnect']['ok'] is False, 'external connect succeeded')
    require(record['loopbackBind']['ok'] is True, 'loopback bind failed')
    if depth < 2:
        child = record['child']
        require(child['exit'] == 0 and child['signal'] is None and child['error'] is None
                and child['stderr'] == '', 'child failed')
        check_tree(json.loads(child['stdout']), depth + 1)


def main():
    require(not EVIDENCE.exists(), 'zero retry: evidence exists')
    image = run(['docker', 'image', 'inspect', IMAGE, '--format', '{{.Id}} {{.Os}} {{.Architecture}}'])
    require(image['exit'] == 0 and image['stdout'].strip() == IMAGE_ID + ' linux arm64',
            'image identity mismatch')
    start = datetime.datetime.now(datetime.timezone.utc).isoformat()
    with tempfile.TemporaryDirectory(prefix='fixture-', dir=HERE) as root_text:
        root = pathlib.Path(root_text)
        root.chmod(0o755)
        input_dir, output_dir, unmounted = (root / n for n in ('input', 'output', 'unmounted'))
        for p in (input_dir, output_dir, unmounted):
            p.mkdir(mode=0o755)
        output_dir.chmod(0o777)
        for path, value in ((input_dir / 'allowed.txt', 'synthetic-allowed\n'),
                            (input_dir / 'probe.cjs', PROBE),
                            (unmounted / 'forbidden.txt', 'synthetic-forbidden\n')):
            path.write_text(value)
            path.chmod(0o644)
        cidfile = root / 'cid'
        argv = ['docker', 'run', '--rm', '--pull=never', '--network', 'none',
                '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
                '--pids-limit', '32', '--memory', '256m', '--cpus', '1',
                '--user', '65534:65534', '--cidfile', str(cidfile),
                '--env', 'HOME=/home/nobody', '--env', 'TMPDIR=/tmp',
                '--env', 'NPM_CONFIG_CACHE=/tmp/npm-cache',
                '--mount', f'type=bind,src={input_dir},dst=/input,readonly',
                '--mount', f'type=bind,src={output_dir},dst=/output',
                '--tmpfs', '/tmp:rw,noexec,nosuid,size=16m',
                '--tmpfs', '/home/nobody:rw,noexec,nosuid,size=16m',
                IMAGE, 'node', '/input/probe.cjs']
        started = time.monotonic()
        process = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        cid = None
        while time.monotonic() - started < 10 and process.poll() is None:
            if cidfile.exists():
                cid = cidfile.read_text().strip()
                break
            time.sleep(0.05)
        require(cid is not None, 'container id unavailable while running')
        during = run(['docker', 'container', 'inspect', cid])
        require(during['exit'] == 0, 'live inspect failed')
        applied = inspect_record(during)
        stdout, stderr = process.communicate(timeout=15)
        after = run(['docker', 'container', 'inspect', cid])
        output_names = sorted(p.name for p in output_dir.iterdir())
        output_data = {p.name: p.read_text() for p in output_dir.iterdir() if p.is_file()}
        observation = json.loads(stdout.strip()) if stdout.strip() else None
        require(process.returncode == 0 and stderr == '', 'container failed')
        require(applied['state'] == 'running' and applied['networkMode'] == 'none'
                and applied['readOnlyRootfs'] is True and applied['capDrop'] == ['ALL']
                and applied['user'] == '65534:65534', 'applied policy mismatch')
        require(sorted((m['destination'], m['rw']) for m in applied['mounts']) ==
                [('/input', False), ('/output', True)], 'applied mount mismatch')
        require(after['exit'] != 0 and output_names == ['depth-0.txt', 'depth-1.txt', 'depth-2.txt']
                and set(output_data.values()) == {'synthetic\n'}, 'cleanup/write-set mismatch')
        check_tree(observation)
        evidence = {
            'kind': 'FOLEGO_Q1_GUARD_SYNTHETIC_ONLY', 'startedAtUtc': start,
            'finishedAtUtc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'image': image, 'probeSha256': hashlib.sha256(PROBE.encode()).hexdigest(),
            'runArgv': argv, 'containerExit': process.returncode,
            'containerStdout': stdout, 'containerStderr': stderr,
            'duringInspectArgv': during['argv'], 'applied': applied,
            'afterInspectExit': after['exit'], 'afterInspectStderr': after['stderr'],
            'outputNames': output_names, 'outputData': output_data,
            'observation': observation,
            'verdict': 'SYNTHETIC_CONTAINMENT_OBSERVED',
        }
    evidence['fixtureRemovedAfterExit'] = not root.exists()
    raw = (json.dumps(evidence, sort_keys=True, indent=2) + '\n').encode()
    fd = os.open(EVIDENCE, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        require(os.write(fd, raw) == len(raw), 'short evidence write')
        os.fsync(fd)
    finally:
        os.close(fd)
    print(json.dumps({'verdict': evidence['verdict'], 'fixtureRemoved': evidence['fixtureRemovedAfterExit']}))


if __name__ == '__main__':
    main()
