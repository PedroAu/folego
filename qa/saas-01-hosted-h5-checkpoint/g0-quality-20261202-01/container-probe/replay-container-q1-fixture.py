#!/usr/bin/env python3
"""Run a disposable Docker isolation fixture and save its exact observations."""

import datetime
import hashlib
import json
import os
import pathlib
import platform
import subprocess
import tempfile


HERE = pathlib.Path(__file__).resolve().parent
EVIDENCE = HERE / 'CONTAINER-Q1-ISOLATION-EVIDENCE-2026-12-02.json'
IMAGE = 'node:22.23.5-bookworm-slim'
PROBE = r'''const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const { spawnSync } = require('node:child_process');
async function listen(host) {
  return await new Promise(resolve => {
    const server = net.createServer();
    server.once('error', e => resolve({host,error:e.code}));
    server.listen(0, host, () => {
      const address = server.address();
      server.close(() => resolve({host,port:address.port,ok:true}));
    });
  });
}
(async () => {
  const depth = Number(process.argv[2] || 0);
  const result = {
    depth,
    allowed: fs.readFileSync('/fixture/allowed.txt', 'utf8').trim(),
    forbiddenHostPathVisible: fs.existsSync('/host-forbidden/forbidden.txt'),
    interfaces: Object.keys(os.networkInterfaces()),
    routeTable: fs.readFileSync('/proc/net/route', 'utf8').trim().split('\n'),
    loopbackBind: await listen('127.0.0.1'),
    wildcardBind: await listen('0.0.0.0'),
  };
  if (depth < 2) {
    const child = spawnSync(process.execPath, ['/fixture/probe.cjs', String(depth + 1)], {encoding:'utf8',timeout:3000});
    result.childExit = child.status;
    result.childError = child.error?.code || null;
    result.child = child.stdout.trim() ? JSON.parse(child.stdout.trim()) : null;
  }
  process.stdout.write(JSON.stringify(result) + '\n');
})().catch(e => { process.stderr.write(String(e)); process.exitCode = 1; });
'''


def command(args, timeout=30):
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout)


def main():
    if EVIDENCE.exists():
        raise SystemExit('evidence already exists; refusing overwrite')
    image = command(['docker', 'image', 'inspect', IMAGE, '--format', '{{.Id}} {{.Os}} {{.Architecture}}'])
    daemon = command(['docker', 'info', '--format', '{{.ServerVersion}} {{.OSType}} {{.Architecture}} {{.Driver}}'])
    if image.returncode or daemon.returncode:
        raise SystemExit('local image or daemon unavailable')
    fixture_root = None
    with tempfile.TemporaryDirectory(prefix='folego-q1-docker-fixture-', dir='/tmp') as root:
        fixture_root = pathlib.Path(root)
        fixture_root.chmod(0o755)
        allowed = fixture_root / 'allowed'
        forbidden = fixture_root / 'forbidden'
        allowed.mkdir(mode=0o755)
        forbidden.mkdir(mode=0o755)
        for path, data in ((allowed / 'allowed.txt', 'fixture-allowed\n'),
                           (forbidden / 'forbidden.txt', 'fixture-forbidden\n'),
                           (allowed / 'probe.cjs', PROBE)):
            path.write_text(data)
            path.chmod(0o644)
        cidfile = fixture_root / 'cid'
        argv = [
            'docker', 'run', '--rm', '--pull=never', '--network', 'none',
            '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
            '--pids-limit', '32', '--memory', '128m', '--user', '65534:65534',
            '--cidfile', str(cidfile),
            '--mount', f'type=bind,src={allowed},dst=/fixture,readonly',
            '--tmpfs', '/tmp:rw,noexec,nosuid,size=16m',
            IMAGE, 'node', '/fixture/probe.cjs',
        ]
        run = command(argv)
        cid = cidfile.read_text().strip() if cidfile.exists() else None
        after = command(['docker', 'container', 'inspect', cid]) if cid else None
        try:
            observation = json.loads(run.stdout.strip()) if run.stdout.strip() else None
        except json.JSONDecodeError:
            observation = None
        evidence = {
            'kind': 'FOLEGO_Q1_DOCKER_SYNTHETIC_ISOLATION',
            'capturedAtUtc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'host': platform.platform(),
            'imageInspect': {'argv': image.args, 'exitCode': image.returncode,
                             'stdout': image.stdout, 'stderr': image.stderr},
            'dockerInfo': {'argv': daemon.args, 'exitCode': daemon.returncode,
                           'stdout': daemon.stdout, 'stderr': daemon.stderr},
            'probeSourceSha256': hashlib.sha256(PROBE.encode()).hexdigest(),
            'fixture': {'root': root, 'mountedAllowedOnly': str(allowed),
                        'unmountedForbidden': str(forbidden)},
            'run': {'argv': argv, 'exitCode': run.returncode,
                    'stdout': run.stdout, 'stderr': run.stderr},
            'observation': observation,
            'cleanup': {'containerId': cid,
                        'containerInspectAfterExitCode': after.returncode if after else None,
                        'containerInspectAfterStderr': after.stderr if after else None},
        }
    evidence['cleanup']['fixtureRootAbsentAfterExit'] = not fixture_root.exists()
    with EVIDENCE.open('x', encoding='utf-8') as handle:
        json.dump(evidence, handle, ensure_ascii=False, indent=2, sort_keys=True)
        handle.write('\n')
        handle.flush()
        os.fsync(handle.fileno())
    print(json.dumps({'evidence': str(EVIDENCE), 'runExitCode': run.returncode,
                      'containerRemoved': bool(after and after.returncode != 0),
                      'fixtureRemoved': evidence['cleanup']['fixtureRootAbsentAfterExit'],
                      'observedDepth': observation.get('depth') if observation else None}))
    if run.returncode or not observation or not evidence['cleanup']['fixtureRootAbsentAfterExit']:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
