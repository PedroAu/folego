#!/usr/bin/env python3
"""One-shot, offline Braces patch staging on a private Linux dependency clone."""

import hashlib
import json
import os
import shutil
import stat
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path


APP = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
HERE = APP / 'qa/saas-01-hosted-h5-checkpoint/g0-build-authorized-20261202-01/linux-braces-stage'
SOURCE = APP / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/linux-deps-prep/input/node_modules'
WORK = HERE / 'work'
RECEIPT = HERE / 'stage-result.json'
IMAGE = 'node:22.23.5-bookworm-slim'
IMAGE_ID = 'sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
LOCK_SHA = '07359eebe3205de4282b03565990fcfb1c3fa924f6173ef8c8e57170593678ea'
PKG_SHA = '037d3e16370b55a6db14126e79ff317e51f71fb5a3467044850dd55ba52877cb'
CAP = 2 * 1024 ** 3
DEADLINE = 30 * 60
STATE = {}


def utc():
    return datetime.now(timezone.utc).isoformat()


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def tree_digest(root, started):
    h = hashlib.sha256()
    files = links = logical_bytes = 0
    stack = [('', root)]
    while stack:
        relbase, base = stack.pop()
        entries = sorted(os.scandir(base), key=lambda e: e.name)
        for entry in entries:
            if time.monotonic() - started > DEADLINE:
                raise TimeoutError('30-minute staging deadline exceeded during inventory')
            rel = relbase + entry.name
            st = entry.stat(follow_symlinks=False)
            if stat.S_ISDIR(st.st_mode):
                h.update(b'D\0' + rel.encode() + b'\0')
                stack.append((rel + '/', Path(entry.path)))
            elif stat.S_ISREG(st.st_mode):
                item_sha = digest(Path(entry.path))
                h.update(b'F\0' + rel.encode() + b'\0' + str(st.st_size).encode() + b'\0' + item_sha.encode() + b'\0')
                files += 1
                logical_bytes += st.st_size
            elif stat.S_ISLNK(st.st_mode):
                target = os.readlink(entry.path)
                h.update(b'L\0' + rel.encode() + b'\0' + target.encode() + b'\0')
                links += 1
            else:
                raise RuntimeError('special file in dependency tree: ' + rel)
    return {'sha256': h.hexdigest(), 'files': files, 'symlinks': links, 'logicalBytes': logical_bytes}


def run(argv, timeout):
    began = utc()
    t0 = time.monotonic()
    result = subprocess.run(argv, text=True, capture_output=True, timeout=timeout, check=False)
    return {'argv': argv, 'startedUtc': began, 'endedUtc': utc(),
            'elapsedMs': round((time.monotonic() - t0) * 1000),
            'exitCode': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr}


def docker_argv(script, writable):
    mount = f'type=bind,src={WORK},dst=/work' + ('' if writable else ',readonly')
    return ['docker', 'run', '--rm', '--pull=never', '--network', 'none', '--cap-drop=ALL',
            '--security-opt', 'no-new-privileges', '--read-only', '--memory', '1g',
            '--cpus', '1', '--pids-limit', '64', '--user', '501:20',
            '--tmpfs', '/tmp:rw,nosuid,size=64m', '--mount', mount,
            '--workdir', '/work', '--env', 'HOME=/tmp', '--env', 'npm_config_cache=/tmp/npm-cache',
            IMAGE, 'node', 'scripts/braces-patch.mjs', script]


def main():
    started = time.monotonic()
    state = STATE
    state.update({'schema': 'folego-linux-braces-stage-v1', 'startedUtc': utc(),
             'source': str(SOURCE), 'work': str(WORK), 'imageIdExpected': IMAGE_ID,
             'capBytes': CAP, 'deadlineSeconds': DEADLINE, 'productBuildExecuted': False,
             'productQualityGatesExecuted': False})
    if WORK.exists() or WORK.is_symlink() or RECEIPT.exists():
        raise RuntimeError('stage already exists; zero retry')
    if digest(APP / 'package-lock.json') != LOCK_SHA or digest(APP / 'package.json') != PKG_SHA:
        raise RuntimeError('package/lock drift')
    image = run(['docker', 'image', 'inspect', IMAGE, '--format', '{{.Id}}'], 15)
    if image['exitCode'] or image['stdout'].strip() != IMAGE_ID:
        raise RuntimeError('container image ID drift')
    state['imageCheck'] = image
    free_before = shutil.disk_usage(HERE).free
    if free_before < 4 * 1024 ** 3:
        raise RuntimeError('less than 4 GiB free')
    state['freeBeforeBytes'] = free_before
    state['sourceBefore'] = tree_digest(SOURCE, started)
    for path in [APP / 'patches/braces-depth-v2/manifest.json', APP / 'patches/braces-depth-v2/braces-3.0.3-depth.patch',
                 APP / 'scripts/braces-patch.mjs']:
        state[path.name + 'Sha256'] = digest(path)
    WORK.mkdir(mode=0o700)
    shutil.copy2(APP / 'package.json', WORK / 'package.json')
    shutil.copy2(APP / 'package-lock.json', WORK / 'package-lock.json')
    (WORK / 'scripts').mkdir(mode=0o700)
    shutil.copy2(APP / 'scripts/braces-patch.mjs', WORK / 'scripts/braces-patch.mjs')
    (WORK / 'patches').mkdir(mode=0o700)
    shutil.copytree(APP / 'patches/braces-depth-v2', WORK / 'patches/braces-depth-v2', symlinks=True)
    copied = run(['cp', '-cRP', str(SOURCE), str(WORK / 'node_modules')], 600)
    state['cloneCommand'] = copied
    if copied['exitCode']:
        raise RuntimeError('dependency clone failed')
    state['cloneBeforePatch'] = tree_digest(WORK / 'node_modules', started)
    if state['cloneBeforePatch'] != state['sourceBefore']:
        raise RuntimeError('clone differs from source before patch')
    state['sourceAfterClone'] = tree_digest(SOURCE, started)
    if state['sourceAfterClone'] != state['sourceBefore']:
        raise RuntimeError('source changed during clone')
    apply = run(docker_argv('apply', True), 300)
    state['apply'] = apply
    if apply['exitCode']:
        raise RuntimeError('offline patch application failed')
    verify = run(docker_argv('verify', False), 120)
    state['verify'] = verify
    if verify['exitCode']:
        raise RuntimeError('offline patch verification failed')
    probe_argv = docker_argv('verify', False)
    probe_argv[-3:] = ['node', '-e',
        "const b=require('braces'); const p=require('braces/package.json'); if(p.version!=='3.0.3'||JSON.stringify(b.expand('{1..3}'))!==JSON.stringify(['1','2','3'])) process.exit(7); console.log('braces-3.0.3-module-ok')"]
    probe = run(probe_argv, 120)
    state['moduleProbe'] = probe
    if probe['exitCode'] or probe['stdout'].strip() != 'braces-3.0.3-module-ok':
        raise RuntimeError('offline Braces module probe failed')
    state['cloneAfterPatch'] = tree_digest(WORK / 'node_modules', started)
    state['sourceAfterPatch'] = tree_digest(SOURCE, started)
    if state['sourceAfterPatch'] != state['sourceBefore']:
        raise RuntimeError('original Linux deps changed after patch')
    free_after = shutil.disk_usage(HERE).free
    state['freeAfterBytes'] = free_after
    state['measuredIncrementalBytes'] = max(0, free_before - free_after)
    if state['measuredIncrementalBytes'] > CAP:
        raise RuntimeError('measured incremental bytes exceeded 2 GiB')
    if time.monotonic() - started > DEADLINE:
        raise TimeoutError('30-minute staging deadline exceeded')
    state['endedUtc'] = utc()
    state['status'] = 'PATCHED_LINUX_DEPS_READY_FOR_QA'
    RECEIPT.write_text(json.dumps(state, ensure_ascii=False, sort_keys=True, indent=2) + '\n')
    print(state['status'])


if __name__ == '__main__':
    try:
        main()
    except BaseException as exc:
        if not RECEIPT.exists():
            STATE.update({'endedUtc': utc(), 'status': 'EXPLICIT_NO_GO',
                          'firstFailure': type(exc).__name__ + ': ' + str(exc),
                          'workExists': WORK.exists()})
            try:
                RECEIPT.write_text(json.dumps(STATE, ensure_ascii=False, sort_keys=True, indent=2) + '\n')
            except BaseException:
                pass
        print(type(exc).__name__ + ': ' + str(exc), file=sys.stderr)
        sys.exit(1)
