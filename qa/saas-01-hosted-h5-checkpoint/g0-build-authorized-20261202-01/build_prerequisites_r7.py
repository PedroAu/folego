#!/usr/bin/env python3
"""Read-only build preflight and private first-npm environment constructor.

This module deliberately has no build/spawn entrypoint. P1/P2 require a
separately reviewed sandbox policy, local denial proof, P0 QA and supervisor.
"""

import json
import os
import stat
from pathlib import Path


SOURCE = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
ROOT = SOURCE.parent / '.folego-h5-g0-r7-20261202-01'
NODE_BIN = Path('/Users/pedroaugusto/.nvm/versions/node/v25.8.1/bin')


def regular_private(path, mode, uid, empty=False):
    s = path.lstat()
    if path.is_symlink() or not stat.S_ISREG(s.st_mode) or s.st_uid != uid or stat.S_IMODE(s.st_mode) != mode:
        raise RuntimeError('invalid private file: ' + str(path))
    if empty and s.st_size != 0:
        raise RuntimeError('nonempty private config: ' + str(path))


def directory_private(path, uid):
    s = path.lstat()
    if path.is_symlink() or not stat.S_ISDIR(s.st_mode) or s.st_uid != uid or stat.S_IMODE(s.st_mode) != 0o700:
        raise RuntimeError('invalid private directory: ' + str(path))


def validate_copy_root(root=ROOT):
    if root != ROOT or root.resolve(strict=True) != root or root == SOURCE or SOURCE in root.parents:
        raise RuntimeError('isolated root mismatch/alias')
    uid = os.getuid()
    directory_private(root, uid)
    home = root / '.sanitized-home'
    for p in (home, home / 'npm-cache', home / 'config', home / 'cache', home / 'tmp'):
        directory_private(p, uid)
    for p in (home / 'npmrc', home / 'global-npmrc'):
        regular_private(p, 0o600, uid, empty=True)
    binding_path = root / '.folego-r7-isolation-binding.json'
    regular_private(binding_path, 0o600, uid)
    expected_binding = {
        'schemaVersion': 'R7', 'planVersion': 'R7', 'sourceRoot': str(SOURCE),
        'isolatedRoot': str(ROOT), 'tmpDir': str(home / 'tmp'),
    }
    if json.loads(binding_path.read_text()) != expected_binding:
        raise RuntimeError('R7 isolation binding mismatch')
    if (root / '.npmrc').exists() or (root / '.npmrc').is_symlink():
        raise RuntimeError('project npmrc in isolated root')
    for base, dirs, files in os.walk(root, followlinks=False):
        for name in dirs + files:
            if name.startswith('.env') or name.startswith('.dev.vars'):
                raise RuntimeError('dotenv/dev-vars path in isolated root')
    return home


def first_npm_env(root=ROOT):
    home = validate_copy_root(root)
    return {
        'PATH': f'{NODE_BIN}:/usr/bin:/bin',
        'HOME': str(home),
        'TMPDIR': str(home / 'tmp'),
        'XDG_CONFIG_HOME': str(home / 'config'),
        'XDG_CACHE_HOME': str(home / 'cache'),
        'npm_config_cache': str(home / 'npm-cache'),
        'npm_config_userconfig': str(home / 'npmrc'),
        'npm_config_globalconfig': str(home / 'global-npmrc'),
        'FOLEGO_R7_ISOLATED_BUILD': '1',
        'FOLEGO_R7_ISOLATED_ROOT': str(root),
        'CI': '1', 'NO_COLOR': '1',
        'CLOUDFLARE_CF_FETCH_ENABLED': 'false',
        'WRANGLER_SEND_METRICS': 'false',
    }


def initial_npm_argv(env):
    """A later supervisor must pass this exact argv, cwd=ROOT, with no shell."""
    return ['/usr/bin/env', '-i', *(f'{k}={v}' for k, v in env.items()), 'npm', 'run', 'build']


if __name__ == '__main__':
    raise SystemExit('NO_GO: build preflight source only; P0 and P1/P2 QA pending')
