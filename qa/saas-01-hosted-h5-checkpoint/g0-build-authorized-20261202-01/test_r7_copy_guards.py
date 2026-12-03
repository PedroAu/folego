#!/usr/bin/env python3
"""Synthetic guard checks only; never starts the real copier or touches build inputs."""

import copy
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch


HERE = Path(__file__).parent


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


copier = module('copy_r7_fixture', HERE / 'copy_r7_once.py')
watcher = module('supervise_r7_fixture', HERE / 'supervise_copy_r7_once.py')
build = module('build_r7_fixture', HERE / 'build_prerequisites_r7.py')


class CopyGuards(unittest.TestCase):
    def test_manifest_swap_rejected_before_source_access(self):
        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            scope = Path(tmp)
            worker = scope / 'worker.py'
            worker.write_bytes(b'worker')
            expected = {}
            for name in watcher.MANIFEST_SHA:
                (scope / name).write_bytes(name.encode())
                expected[name] = watcher.digest(name.encode())
            with patch.object(watcher, 'SCOPE', scope), patch.object(watcher, 'WORKER', worker), \
                 patch.object(watcher, 'WORKER_SHA', watcher.digest(b'worker')), \
                 patch.object(watcher, 'MANIFEST_SHA', expected):
                self.assertEqual(watcher.authority_hashes(), expected)
                (scope / 'copy-allowlist-r7.json').write_bytes(b'swapped')
                with self.assertRaisesRegex(RuntimeError, 'unapproved manifest bytes'):
                    watcher.authority_hashes()

    def test_setup_parent_escape_and_extra_output_rejected(self):
        setup = json.loads((copier.SETUP_PATH).read_text())
        copier.validate_setup(setup)
        escaped = copy.deepcopy(setup)
        escaped['directories'][0]['path'] = str(copier.ROOT / '..' / 'escape')
        with self.assertRaisesRegex(RuntimeError, 'setup directory'):
            copier.validate_setup(escaped)
        extra = copy.deepcopy(setup)
        extra['emptyFiles'].append({'path': str(copier.ROOT / 'other'), 'mode': '0o600', 'size': 0})
        with self.assertRaisesRegex(RuntimeError, 'setup file'):
            copier.validate_setup(extra)

    def test_dirfd_rejects_parent_symlink_and_survives_swap(self):
        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            base = Path(tmp)
            source, outside = base / 'source', base / 'outside'
            (source / 'safe').mkdir(parents=True)
            outside.mkdir()
            (source / 'safe' / 'file').write_bytes(b'allowed')
            (outside / 'file').write_bytes(b'forbidden')
            with copier.absolute_dir_fd(source) as rootfd:
                with copier.parent_dir_fd(rootfd, 'safe/file') as (parent, leaf):
                    (source / 'safe').rename(source / 'safe-old')
                    (source / 'safe').symlink_to(outside, target_is_directory=True)
                    fd = os.open(leaf, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
                    try:
                        self.assertEqual(os.read(fd, 20), b'allowed')
                    finally:
                        os.close(fd)
                with self.assertRaises(OSError):
                    with copier.parent_dir_fd(rootfd, 'safe/file'):
                        pass

    def test_setup_symlink_swap_never_writes_external_directory(self):
        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            base = Path(tmp)
            root, outside = base / 'copy', base / 'outside'
            root.mkdir(mode=0o700)
            outside.mkdir()
            synthetic_setup = {'binding': {'fields': {'schemaVersion': 'R7'}}}
            real_mkdir = os.mkdir

            def swap_after_home_create(path, mode=0o777, *, dir_fd=None):
                result = real_mkdir(path, mode, dir_fd=dir_fd)
                if path == '.sanitized-home':
                    (root / '.sanitized-home').rename(root / 'displaced-home')
                    (root / '.sanitized-home').symlink_to(outside, target_is_directory=True)
                return result

            with patch.object(copier, 'ROOT', root), patch.object(copier, 'validate_setup'), \
                 patch.object(copier.os, 'mkdir', side_effect=swap_after_home_create):
                with copier.absolute_dir_fd(root) as rootfd:
                    with self.assertRaises(OSError):
                        copier.setup_private(synthetic_setup, rootfd)
            self.assertEqual(list(outside.iterdir()), [])
            self.assertFalse((root / 'displaced-home' / 'npm-cache').exists())
            self.assertFalse((root / '.folego-r7-isolation-binding.json').exists())

    def test_setup_positive_fixture_has_exact_private_outputs(self):
        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            root = Path(tmp) / 'copy'
            root.mkdir(mode=0o700)
            fields = {'schemaVersion': 'R7', 'isolatedRoot': str(root)}
            with patch.object(copier, 'ROOT', root), patch.object(copier, 'validate_setup'):
                with copier.absolute_dir_fd(root) as rootfd:
                    binding_sha = copier.setup_private({'binding': {'fields': fields}}, rootfd)
            home = root / '.sanitized-home'
            self.assertEqual({p.name for p in home.iterdir()},
                             {'npm-cache', 'config', 'cache', 'tmp', 'npmrc', 'global-npmrc'})
            self.assertEqual(copier.sha_bytes((root / '.folego-r7-isolation-binding.json').read_bytes()), binding_sha)
            for p in (home, *(home / name for name in ('npm-cache', 'config', 'cache', 'tmp'))):
                self.assertEqual(p.stat().st_mode & 0o777, 0o700)
            for p in (home / 'npmrc', home / 'global-npmrc', root / '.folego-r7-isolation-binding.json'):
                self.assertEqual(p.stat().st_mode & 0o777, 0o600)

    def test_watchdog_kills_hung_child_group(self):
        with patch.object(watcher, 'PREP_NS', 100_000_000), patch.object(watcher, 'TOTAL_NS', 2_000_000_000):
            t0 = time.monotonic_ns()
            child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'],
                                     start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                exit_code, reason, signals, cleaned = watcher.watch_child(child, t0)
                self.assertEqual(reason, 'PREP_DEADLINE_EXCEEDED')
                self.assertTrue(cleaned)
                self.assertIsNotNone(exit_code)
                self.assertIn('SIGTERM', signals)
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait()

    def test_failed_armed_write_creates_prearm_failure(self):
        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            base = Path(tmp)
            source = base / 'source'
            evidence = base / 'evidence'
            source.mkdir()
            evidence.mkdir()
            attempt = evidence / 'attempt'
            real_write = watcher.write_once

            def refuse_armed(path, obj):
                if path.name == 'armed.json':
                    raise OSError('synthetic ARMED failure')
                return real_write(path, obj)

            with patch.object(watcher, 'SOURCE', source), patch.object(watcher, 'EVIDENCE', evidence), \
                 patch.object(watcher, 'ATTEMPT', attempt), patch.object(watcher, 'ROOT', base / 'copy'), \
                 patch.object(watcher, 'authority_hashes', return_value=watcher.MANIFEST_SHA), \
                 patch.object(watcher, 'write_once', side_effect=refuse_armed), \
                 patch.object(sys, 'argv', ['supervisor', '--execute']):
                with self.assertRaisesRegex(RuntimeError, 'synthetic ARMED failure'):
                    watcher.main()
            result = json.loads((attempt / 'prearm-failure.json').read_text())
            self.assertEqual(result['status'], 'EXPLICIT_NO_GO')
            self.assertIsNone(result['armedSha256'])

    def test_terminal_declares_measured_cap_without_physical_quota(self):
        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            base = Path(tmp)
            source, evidence = base / 'source', base / 'evidence'
            source.mkdir()
            evidence.mkdir()
            attempt = evidence / 'attempt'
            with patch.object(watcher, 'SOURCE', source), patch.object(watcher, 'EVIDENCE', evidence), \
                 patch.object(watcher, 'ATTEMPT', attempt), patch.object(watcher, 'ROOT', base / 'copy'), \
                 patch.object(watcher, 'authority_hashes', return_value=watcher.MANIFEST_SHA), \
                 patch.object(watcher.subprocess, 'Popen', side_effect=OSError('synthetic spawn refusal')), \
                 patch.object(sys, 'argv', ['supervisor', '--execute']):
                with self.assertRaisesRegex(RuntimeError, 'synthetic spawn refusal'):
                    watcher.main()
            armed = json.loads((attempt / 'armed.json').read_text())
            terminal = json.loads((attempt / 'terminal.json').read_text())
            for receipt in (armed, terminal):
                self.assertEqual(receipt['measuredCapBytes'], 2147483648)
                self.assertIs(receipt['physicalQuotaProved'], False)
            self.assertEqual(terminal['status'], 'EXPLICIT_NO_GO')
            self.assertFalse((base / 'copy').exists())

    def test_private_first_npm_env_has_no_real_home(self):
        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            base = Path(tmp)
            source, root = base / 'source', base / 'copy'
            source.mkdir()
            root.mkdir(mode=0o700)
            home = root / '.sanitized-home'
            for p in (home, home / 'npm-cache', home / 'config', home / 'cache', home / 'tmp'):
                p.mkdir(mode=0o700)
            for p in (home / 'npmrc', home / 'global-npmrc'):
                p.touch(mode=0o600)
            binding = {'schemaVersion': 'R7', 'planVersion': 'R7', 'sourceRoot': str(source),
                       'isolatedRoot': str(root), 'tmpDir': str(home / 'tmp')}
            (root / '.folego-r7-isolation-binding.json').write_text(json.dumps(binding))
            (root / '.folego-r7-isolation-binding.json').chmod(0o600)
            with patch.object(build, 'SOURCE', source), patch.object(build, 'ROOT', root), \
                 patch.object(build, 'NODE_BIN', base / 'node-bin'):
                env = build.first_npm_env(root)
                self.assertEqual(env['HOME'], str(home))
                self.assertEqual(env['npm_config_cache'], str(home / 'npm-cache'))
                self.assertEqual(env['FOLEGO_R7_ISOLATED_BUILD'], '1')
                self.assertNotIn('NODE_OPTIONS', env)
                self.assertNotIn('HTTPS_PROXY', env)
                argv = build.initial_npm_argv(env)
                self.assertEqual(argv[:2], ['/usr/bin/env', '-i'])
                self.assertEqual(argv[-3:], ['npm', 'run', 'build'])


if __name__ == '__main__':
    unittest.main()
