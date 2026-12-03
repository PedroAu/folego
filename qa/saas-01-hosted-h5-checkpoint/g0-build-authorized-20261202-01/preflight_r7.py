#!/usr/bin/env python3
"""Read-only R7 name/metadata preflight. Never opens build input bytes except the allowed profile."""

import json
import os
import stat
from pathlib import Path


SOURCE = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
SCOPE = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope'
OUTPUT = SOURCE / 'qa/saas-01-hosted-h5-checkpoint/g0-build-authorized-20261202-01'
FIRST = SCOPE / 'copy-allowlist-r7.json'
DEPS = SCOPE / 'dependency-allowlist-r7.json'
SETUP = SCOPE / 'setup-outputs-r7.json'
DENIED_PARTS = {'.env', '.dev.vars', '.npmrc', '.wrangler', 'qa', 'tests', 'dist', '.browser-dist'}


def under(child, parent):
    try:
        child.relative_to(parent)
        return True
    except ValueError:
        return False


def components_symlinked(root, rel):
    current = root
    for part in Path(rel).parts:
        current = current / part
        if current.is_symlink():
            return True
    return False


def main():
    first = json.loads(FIRST.read_text())
    deps = json.loads(DEPS.read_text())
    setup = json.loads(SETUP.read_text())
    target = Path(setup['copyRoot'])
    problems = []
    summary = {
        'schema': 'folego-g0-r7-readonly-preflight-v2',
        'firstPartyManifest': str(FIRST),
        'dependencyManifest': str(DEPS),
        'setupManifest': str(SETUP),
        'sourceRoot': str(SOURCE),
        'copyRoot': str(target),
        'profile': None,
        'firstPartyCount': len(first['items']),
        'dependencyCount': len(deps['items']),
        'dependencyLinkCount': 0,
        'sourceBytesRead': 'profile-only',
        'copyCreated': False,
        'buildExecuted': False,
    }
    if first.get('root') != str(SOURCE) or deps.get('root') != str(SOURCE / 'node_modules'):
        problems.append('manifest root mismatch')
    if first.get('planVersion') != 'R7' or deps.get('planVersion') != 'R7' or setup.get('planVersion') != 'R7':
        problems.append('manifest plan mismatch')
    if len(first['items']) != 132 or len(deps['items']) != 46809:
        problems.append('manifest count mismatch')
    if target.exists() or target.is_symlink():
        problems.append('copy root exists')
    if target.parent.resolve(strict=True) != target.parent or target.parent.is_symlink():
        problems.append('copy parent alias/symlink')
    if SOURCE.resolve(strict=True) != SOURCE:
        problems.append('source root alias/symlink')
    if os.stat(target.parent).st_dev != os.stat(SOURCE).st_dev:
        problems.append('source/copy device mismatch')
    disk = os.statvfs(target.parent)
    free = disk.f_bavail * disk.f_frsize
    summary['freeBytes'] = free
    if free < 6 * 1024 ** 3:
        problems.append('free space below 6 GiB')
    if setup['binding']['fields']['isolatedRoot'] != str(target):
        problems.append('setup binding root mismatch')
    if setup['binding']['fields']['sourceRoot'] != str(SOURCE):
        problems.append('setup binding source mismatch')
    first_paths = [item['path'] for item in first['items']]
    dep_paths = [item['path'] for item in deps['items']]
    if first_paths != sorted(set(first_paths)) or dep_paths != sorted(set(dep_paths)):
        problems.append('unsorted or duplicate literal paths')
    for item in first['items']:
        rel = item['path']
        p = Path(rel)
        if p.is_absolute() or '..' in p.parts or any(part in DENIED_PARTS or part.startswith('.env') or part.startswith('.dev.vars') for part in p.parts):
            problems.append('prohibited first-party name: ' + rel)
            continue
        source_path = SOURCE / p
        try:
            s = source_path.lstat()
        except OSError:
            problems.append('missing first-party path: ' + rel)
            continue
        if components_symlinked(SOURCE, rel) or not stat.S_ISREG(s.st_mode):
            problems.append('first-party symlink/type: ' + rel)
        if s.st_size != item['size'] or stat.S_IMODE(s.st_mode) != int(item['mode'], 8):
            problems.append('first-party metadata drift: ' + rel)
    dep_set = set(dep_paths)
    dep_regular = set()
    for item in deps['items']:
        rel = item['path']
        p = Path(rel)
        if p.is_absolute() or '..' in p.parts or len(p.parts) < 2 or p.parts[0] != 'node_modules':
            problems.append('unsafe dependency name: ' + rel)
            continue
        source_path = SOURCE / p
        try:
            s = source_path.lstat()
        except OSError:
            problems.append('missing dependency path: ' + rel)
            continue
        if item['type'] == 'file':
            dep_regular.add(rel)
            if components_symlinked(SOURCE, rel) or not stat.S_ISREG(s.st_mode):
                problems.append('dependency file symlink/type: ' + rel)
            if s.st_size != item['size'] or stat.S_IMODE(s.st_mode) != int(item['mode'], 8):
                problems.append('dependency metadata drift: ' + rel)
        elif item['type'] == 'symlink':
            summary['dependencyLinkCount'] += 1
            if not stat.S_ISLNK(s.st_mode) or os.readlink(source_path) != item['target']:
                problems.append('dependency link drift: ' + rel)
                continue
            if components_symlinked(SOURCE, str(p.parent)):
                problems.append('dependency link parent alias: ' + rel)
                continue
            lexical = os.path.normpath(os.path.join(str(p.parent), item['target']))
            if lexical != item['normalizedTargetPath'] or lexical not in dep_set:
                problems.append('dependency link target absent/changed: ' + rel)
            try:
                canonical = source_path.resolve(strict=True)
            except OSError:
                problems.append('dependency link unresolved: ' + rel)
                continue
            if not under(canonical, SOURCE / 'node_modules') or str(canonical.relative_to(SOURCE)) not in dep_set:
                problems.append('dependency link canonical target outside manifest: ' + rel)
        else:
            problems.append('unexpected dependency type: ' + rel)
    if summary['dependencyLinkCount'] != 32:
        problems.append('dependency link count mismatch')
    profile_rel = '.sites-runtime/execution-profile.json'
    if profile_rel in first_paths and not any('first-party metadata drift: ' + profile_rel in x for x in problems):
        try:
            profile_raw = (SOURCE / profile_rel).read_bytes()
            profile = json.loads(profile_raw)
            summary['profile'] = profile
            summary['profileBytesRead'] = len(profile_raw)
            if profile != {'executionProfile': 'portable'}:
                problems.append('profile is not portable')
        except (OSError, ValueError) as exc:
            problems.append('profile unreadable/invalid: ' + type(exc).__name__)
    else:
        problems.append('profile path not allowed or metadata drifted')
    summary['dependencyRegularCount'] = len(dep_regular)
    summary['problemCount'] = len(problems)
    summary['firstProblems'] = problems[:50]
    summary['status'] = 'NO_GO' if problems else 'METADATA_PASS_QA_STILL_REQUIRED'
    OUTPUT.mkdir(mode=0o700, parents=True, exist_ok=True)
    receipt = OUTPUT / 'preflight-r7-readonly-v2.json'
    with receipt.open('x') as f:
        json.dump(summary, f, sort_keys=True, indent=2)
        f.write('\n')
        f.flush()
        os.fsync(f.fileno())
    dirfd = os.open(OUTPUT, os.O_RDONLY)
    try:
        os.fsync(dirfd)
    finally:
        os.close(dirfd)
    print(json.dumps(summary, sort_keys=True, indent=2))


if __name__ == '__main__':
    main()
