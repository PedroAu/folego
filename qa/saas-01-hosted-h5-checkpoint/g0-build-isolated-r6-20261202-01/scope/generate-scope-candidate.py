"""Metadata-only R6 scope proposal. Never opens a source file or copies bytes.

The outputs are candidate allowlists, not a source freeze or P0 copy receipt.
"""

import json
import os
import stat
from pathlib import Path

ROOT = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
SCOPE = ROOT / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope'
GATE = SCOPE.parent
COPY_ROOT = ROOT.parent / '.folego-h5-g0-r6-20261202-01'
FIRST_PARTY_DIRS = ('scripts', 'patches', 'src', 'server', 'app', 'db', 'lib',
                    'public', 'drizzle', 'build')
ROOT_FILES = ('package.json', 'package-lock.json', 'vite.browser.config.ts',
              'vite.config.ts', 'next.config.ts', 'tsconfig.json',
              'tsconfig.worker.json', 'drizzle.config.ts', 'browser.html',
              'cloudflare-env.d.ts', 'next-env.d.ts', '.openai/hosting.json',
              '.sites-runtime/execution-profile.json')
OMITTED_ROOTS = ('tests', 'qa', '.wrangler', 'dist', '.browser-dist',
                 '.sanitized-home', '.npmrc', '.env', '.env.hosted',
                 '.env.local', '.env.hosted.local', '.dev.vars')


def prohibited_component(part):
    lower = part.lower()
    return (lower.startswith('.env') or lower.startswith('.dev.vars')
            or lower in {'.npmrc', '.wrangler'}
            or lower.endswith(('.pem', '.crt', '.key', '.p12', '.pfx'))
            or lower.startswith(('credentials.', 'secrets.')))


def omit_generated(rel):
    return (rel == 'app/shell.ts' or rel.startswith('public/assets/'))


def classify(path, purpose):
    metadata = path.lstat()
    rel = path.relative_to(ROOT).as_posix()
    if stat.S_ISLNK(metadata.st_mode):
        target = os.readlink(path)  # Symlink metadata, not target content.
        return {'path': rel, 'type': 'symlink', 'target': target,
                'purpose': purpose}
    if stat.S_ISREG(metadata.st_mode):
        return {'path': rel, 'type': 'file', 'size': metadata.st_size,
                'mode': oct(stat.S_IMODE(metadata.st_mode)), 'purpose': purpose}
    raise RuntimeError(f'SPECIAL_ENTRY:{rel}')


def scan_tree(path, purpose, selected, excluded):
    with os.scandir(path) as entries:
        for entry in sorted(entries, key=lambda item: item.name):
            child = Path(entry.path)
            rel = child.relative_to(ROOT).as_posix()
            if prohibited_component(entry.name) or omit_generated(rel):
                excluded.append({'path': rel, 'reason': 'name-excluded'})
                continue
            if entry.is_symlink():
                selected.append(classify(child, purpose))
            elif entry.is_dir(follow_symlinks=False):
                scan_tree(child, purpose, selected, excluded)
            elif entry.is_file(follow_symlinks=False):
                selected.append(classify(child, purpose))
            else:
                raise RuntimeError(f'SPECIAL_ENTRY:{rel}')


def main():
    if not SCOPE.is_dir() or COPY_ROOT.exists():
        raise RuntimeError('SCOPE_MISSING_OR_COPY_ROOT_EXISTS')
    selected, excluded = [], []
    for name in FIRST_PARTY_DIRS:
        base = ROOT / name
        if not base.is_dir() or base.is_symlink():
            raise RuntimeError(f'INVALID_FIRST_PARTY_ROOT:{name}')
        scan_tree(base, 'first-party-build-input', selected, excluded)
    for name in ROOT_FILES:
        path = ROOT / name
        if not path.is_file() or path.is_symlink():
            raise RuntimeError(f'ROOT_INPUT_MISSING_OR_NONREGULAR:{name}')
        selected.append(classify(path, 'root-config-or-profile'))
    root_omissions = set(OMITTED_ROOTS)
    # Root basename audit only: do not traverse any omitted tree.
    with os.scandir(ROOT) as entries:
        root_omissions.update(entry.name for entry in entries
                              if prohibited_component(entry.name))
    for name in sorted(root_omissions):
        path = ROOT / name
        try:
            metadata = path.lstat()
        except FileNotFoundError:
            continue
        kind = 'directory' if stat.S_ISDIR(metadata.st_mode) else 'symlink' if stat.S_ISLNK(metadata.st_mode) else 'file' if stat.S_ISREG(metadata.st_mode) else 'special'
        excluded.append({'path': name, 'reason': 'root-excluded', 'type': kind})
    selected.sort(key=lambda item: item['path'])
    if len({item['path'] for item in selected}) != len(selected):
        raise RuntimeError('DUPLICATE_FIRST_PARTY_PATH')
    dependency, dep_excluded = [], []
    modules = ROOT / 'node_modules'
    if not modules.is_dir() or modules.is_symlink():
        raise RuntimeError('NODE_MODULES_MISSING_OR_SYMLINK')
    scan_tree(modules, 'project-dependency', dependency, dep_excluded)
    dependency.sort(key=lambda item: item['path'])
    if len({item['path'] for item in dependency}) != len(dependency):
        raise RuntimeError('DUPLICATE_DEPENDENCY_PATH')
    symlink_issues = []
    for item in (*selected, *dependency):
        if item['type'] != 'symlink':
            continue
        base = modules if item['purpose'] == 'project-dependency' else ROOT
        link = ROOT / item['path']
        target = item['target']
        if os.path.isabs(target):
            symlink_issues.append({'path': item['path'], 'reason': 'absolute-target'})
            continue
        normalized = Path(os.path.normpath(link.parent / target))
        if not normalized.is_relative_to(base):
            symlink_issues.append({'path': item['path'], 'reason': 'lexical-target-outside-allowed-root'})
            continue
        item['normalizedTargetPath'] = normalized.relative_to(ROOT).as_posix()
    # No source content is read and no source SHA is computed here.
    free = os.statvfs(ROOT)
    parent = COPY_ROOT.parent.stat()
    gate = GATE.stat()
    checks = {'copyRoot': str(COPY_ROOT), 'copyRootExists': COPY_ROOT.exists(),
              'copyParentRealpath': str(COPY_ROOT.parent.resolve()),
              'copyParentDevice': parent.st_dev, 'gateDevice': gate.st_dev,
              'sameDevice': parent.st_dev == gate.st_dev,
              'freeBytes': free.f_bavail * free.f_frsize,
              'freeSpaceFloorBytes': 6 * 1024 ** 3,
              'p0IncrementalCapBytes': 2 * 1024 ** 3,
              'p0PreparationSeconds': 30 * 60,
              'p0CleanupSeconds': 5 * 60,
              'symlinkIssues': symlink_issues,
              'status': 'BLOCKED_SYMLINK_SCOPE' if symlink_issues else 'METADATA_ONLY_NO_COPY_NO_HASH'}
    for name, content in (
        ('copy-allowlist.json', {'schema': 'folego-r6-first-party-allowlist-candidate-v1',
                                 'root': str(ROOT), 'items': selected,
                                 'status': 'CANDIDATE_QA_REQUIRED'}),
        ('dependency-allowlist.json', {'schema': 'folego-r6-dependency-allowlist-candidate-v1',
                                       'root': str(modules), 'items': dependency,
                                       'status': 'CANDIDATE_QA_REQUIRED'}),
        ('excluded-basename-audit.json', {'schema': 'folego-r6-exclusion-metadata-v1',
                                          'firstPartyExcluded': excluded,
                                          'dependencyExcluded': dep_excluded,
                                          'status': 'NO_CONTENT_READ'}),
        ('destination-budget-check.json', checks)):
        target = SCOPE / name
        with target.open('x', encoding='utf8') as output:
            json.dump(content, output, ensure_ascii=False, indent=2)
            output.write('\n')
    print(json.dumps({'firstPartyItems': len(selected),
                      'dependencyItems': len(dependency),
                      'excludedNames': len(excluded) + len(dep_excluded),
                      'freeBytes': checks['freeBytes'],
                      'sameDevice': checks['sameDevice']}))


if __name__ == '__main__':
    main()
