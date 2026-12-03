#!/usr/bin/env python3
"""Read-only follow-up to the retained failed lock-based verification receipt."""

import hashlib
import importlib.util
import json
import os
import stat
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path


HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location('stage_linux_braces', HERE / 'stage_linux_braces.py')
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)
OUTPUT = HERE / 'readonly-reconciliation.json'


def utc():
    return datetime.now(timezone.utc).isoformat()


def digest(path):
    return MODULE.digest(path)


def without_braces(root):
    h = hashlib.sha256()
    files = links = logical = 0
    stack = [('', root)]
    while stack:
        prefix, base = stack.pop()
        for entry in sorted(os.scandir(base), key=lambda e: e.name):
            rel = prefix + entry.name
            if rel == 'braces':
                continue
            st = entry.stat(follow_symlinks=False)
            if stat.S_ISDIR(st.st_mode):
                h.update(b'D\0' + rel.encode() + b'\0')
                stack.append((rel + '/', Path(entry.path)))
            elif stat.S_ISREG(st.st_mode):
                sha = digest(Path(entry.path))
                h.update(b'F\0' + rel.encode() + b'\0' + str(st.st_size).encode() + b'\0' + sha.encode() + b'\0')
                files += 1
                logical += st.st_size
            elif stat.S_ISLNK(st.st_mode):
                h.update(b'L\0' + rel.encode() + b'\0' + os.readlink(entry.path).encode() + b'\0')
                links += 1
            else:
                raise RuntimeError('special entry outside Braces: ' + rel)
    return {'sha256': h.hexdigest(), 'files': files, 'symlinks': links, 'logicalBytes': logical}


def docker(argv):
    base = ['docker', 'run', '--rm', '--pull=never', '--network', 'none', '--cap-drop=ALL',
            '--security-opt', 'no-new-privileges', '--read-only', '--memory', '1g',
            '--cpus', '1', '--pids-limit', '64', '--user', '501:20',
            '--tmpfs', '/tmp:rw,nosuid,size=64m', '--mount',
            f'type=bind,src={MODULE.WORK},dst=/work,readonly', '--workdir', '/work',
            '--env', 'HOME=/tmp', '--env', 'npm_config_cache=/tmp/npm-cache', MODULE.IMAGE]
    full = base + argv
    t0 = time.monotonic()
    result = subprocess.run(full, text=True, capture_output=True, check=False, timeout=120)
    return {'argv': full, 'exitCode': result.returncode, 'stdout': result.stdout,
            'stderr': result.stderr, 'elapsedMs': round((time.monotonic() - t0) * 1000)}


def main():
    if OUTPUT.exists():
        raise RuntimeError('reconciliation receipt exists; zero retry')
    original = json.loads(MODULE.RECEIPT.read_text())
    if original.get('status') != 'EXPLICIT_NO_GO' or original.get('firstFailure') != 'RuntimeError: offline patch verification failed':
        raise RuntimeError('unexpected first-attempt state')
    if original.get('apply', {}).get('exitCode') != 0 or original.get('verify', {}).get('exitCode') != 1:
        raise RuntimeError('unexpected apply/verify exits')
    if 'application or guarded command already in progress' not in original['verify'].get('stderr', ''):
        raise RuntimeError('unexpected verify failure')
    if not MODULE.WORK.is_dir():
        raise RuntimeError('private clone absent')
    result = {'schema': 'folego-linux-braces-readonly-reconciliation-v1', 'startedUtc': utc(),
              'firstAttemptReceiptSha256': digest(MODULE.RECEIPT),
              'stageSourceSha256': digest(HERE / 'stage_linux_braces.py'),
              'firstAttemptStatus': original['status'], 'patchReapplied': False,
              'productBuildExecuted': False, 'productQualityGatesExecuted': False}
    started = time.monotonic()
    result['sourceAfter'] = MODULE.tree_digest(MODULE.SOURCE, started)
    if result['sourceAfter'] != original['sourceBefore']:
        raise RuntimeError('original Linux dependency tree changed')
    result['cloneAfter'] = MODULE.tree_digest(MODULE.WORK / 'node_modules', started)
    result['sourceWithoutBraces'] = without_braces(MODULE.SOURCE)
    result['cloneWithoutBraces'] = without_braces(MODULE.WORK / 'node_modules')
    if result['sourceWithoutBraces'] != result['cloneWithoutBraces']:
        raise RuntimeError('dependency drift outside Braces')
    manifest = json.loads((MODULE.APP / 'patches/braces-depth-v2/manifest.json').read_text())
    installed = MODULE.WORK / 'node_modules/braces'
    expected = {k: v['patchedSha256'] for k, v in manifest['files'].items()}
    observed = {}
    for path in sorted(installed.rglob('*')):
        if path.is_file() and not path.is_symlink():
            observed[str(path.relative_to(installed))] = digest(path)
    result['installedBracesHashes'] = observed
    if observed != expected:
        raise RuntimeError('patched Braces differs from checked-in manifest')
    verify_js = "import('./scripts/braces-patch.mjs').then(m=>console.log(JSON.stringify(m.verifyUnlocked())))"
    result['verifyUnlocked'] = docker(['node', '--input-type=module', '-e', verify_js])
    if result['verifyUnlocked']['exitCode'] != 0:
        raise RuntimeError('read-only verifyUnlocked failed')
    probe_js = "const b=require('braces');const p=require('braces/package.json');if(p.version!=='3.0.3'||JSON.stringify(b.expand('{1..3}'))!==JSON.stringify(['1','2','3']))process.exit(7);console.log('braces-3.0.3-module-ok')"
    result['moduleProbe'] = docker(['node', '-e', probe_js])
    if result['moduleProbe']['exitCode'] != 0 or result['moduleProbe']['stdout'].strip() != 'braces-3.0.3-module-ok':
        raise RuntimeError('read-only module probe failed')
    result['endedUtc'] = utc()
    result['status'] = 'PATCHED_CLONE_READONLY_RECONCILED_AFTER_VERIFY_LOCK_FAILURE'
    OUTPUT.write_text(json.dumps(result, sort_keys=True, ensure_ascii=False, indent=2) + '\n')
    print(result['status'])


if __name__ == '__main__':
    try:
        main()
    except BaseException as exc:
        print(type(exc).__name__ + ': ' + str(exc), file=sys.stderr)
        sys.exit(1)
