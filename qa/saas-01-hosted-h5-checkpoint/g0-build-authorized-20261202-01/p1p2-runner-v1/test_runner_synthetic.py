#!/usr/bin/env python3
"""Adversarial pure/temporary-fixture checks; never invokes Docker or build."""

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path


SPEC = importlib.util.spec_from_file_location('p1p2_runner', Path(__file__).with_name('runner.py'))
r = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(r)


def inspect_row(*, deps_rw=False):
    return {
        'Image': r.IMAGE,
        'HostConfig': {'NetworkMode': 'none', 'ReadonlyRootfs': True, 'Privileged': False,
                       'PortBindings': {}, 'CapDrop': ['ALL'], 'SecurityOpt': ['no-new-privileges'],
                       'PidsLimit': 256, 'Memory': 6 * 1024**3, 'NanoCpus': 4_000_000_000,
                       'Tmpfs': {'/tmp': 'rw,noexec,nosuid,size=64m'}},
        'Config': {'User': '501:501'},
        'Mounts': [
            {'Type': 'bind', 'Source': str(r.P1), 'Destination': str(r.LOGICAL), 'RW': True},
            {'Type': 'bind', 'Source': str(r.DEPS), 'Destination': str(r.LOGICAL / 'node_modules'), 'RW': deps_rw},
        ],
    }


class RunnerSynthetic(unittest.TestCase):
    def test_operational_entrypoints_fail_closed(self):
        with self.assertRaisesRegex(r.GateError, 'SOURCE_QA_RECORD_MISSING'):
            r.stage_execute()
        with self.assertRaisesRegex(r.GateError, 'SOURCE_QA_RECORD_MISSING'):
            r.build_execute()

    def test_relative_path_and_secret_names_rejected(self):
        for name in ('../x', '/tmp/x', 'src/../x', '.env.bank', 'x/.dev.vars', 'qa/secret', 'tests/x'):
            self.assertFalse(r.first_party_ok(name), name)
        self.assertTrue(r.first_party_ok('app/chatgpt-auth.ts'))

    def test_manifest_swap_rejected(self):
        obj = json.loads(r.FIRST.read_bytes())
        self.assertEqual(len(r.validate_first_manifest(obj)), 132)
        obj['items'][0]['path'] = '.env.bank'
        with self.assertRaises(r.GateError):
            r.validate_first_manifest(obj)

    def test_setup_extra_or_parent_rejected(self):
        obj = json.loads(r.SETUP.read_bytes())
        r.validate_setup(obj)
        obj['directories'][0]['path'] = str(r.P0 / '..' / 'escape')
        with self.assertRaises(r.GateError):
            r.validate_setup(obj)

    def test_parent_symlink_swap_blocks_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            src = base / 'src'
            dst = base / 'dst'
            outside = base / 'outside'
            src.mkdir(); dst.mkdir(); outside.mkdir()
            (src / 'safe').mkdir()
            (src / 'safe' / 'data').write_bytes(b'yes')
            (dst / 'safe').symlink_to(outside, target_is_directory=True)
            sfd = os.open(src, os.O_RDONLY | os.O_DIRECTORY)
            dfd = os.open(dst, os.O_RDONLY | os.O_DIRECTORY)
            try:
                with self.assertRaises(OSError):
                    r.copy_relative(sfd, dfd, 'safe/data', r.sha_bytes(b'yes'), 0o644)
                self.assertFalse((outside / 'data').exists())
            finally:
                os.close(sfd); os.close(dfd)

    def test_docker_mount_network_and_capability_oracles(self):
        r.validate_inspect(inspect_row(), patch=False)
        r.validate_inspect(inspect_row(deps_rw=True), patch=True)
        row = inspect_row()
        row['HostConfig']['NetworkMode'] = 'bridge'
        with self.assertRaises(r.GateError):
            r.validate_inspect(row, patch=False)
        row = inspect_row()
        row['Mounts'][1]['RW'] = True
        with self.assertRaises(r.GateError):
            r.validate_inspect(row, patch=False)
        row = inspect_row()
        row['HostConfig']['CapDrop'] = []
        with self.assertRaises(r.GateError):
            r.validate_inspect(row, patch=False)

    def test_docker_argv_never_pulls_or_reuses_failed_clone(self):
        for argv in (r.patch_create_argv(), r.build_create_argv()):
            self.assertIn('--pull=never', argv)
            self.assertIn('--network', argv)
            self.assertIn('none', argv)
            self.assertNotIn(str(r.APP / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/linux-braces-stage/work/node_modules'), ' '.join(argv))
        self.assertIn(',readonly', r.build_create_argv()[r.build_create_argv().index('--mount', r.build_create_argv().index('--mount') + 1) + 1])

    def test_write_set_rejects_unplanned_mutation(self):
        before = {'app/api/v1/health/route.ts': {'sha256': 'old'}}
        with self.assertRaises(r.GateError):
            r.validate_write_set(before, {'app/api/v1/health/route.ts': {'sha256': 'new'}})
        r.validate_write_set(before, {**before, 'dist/client/sw.js': {'sha256': 'new'}})

    def test_patch_diff_rejects_other_package_change(self):
        manifest = json.loads((r.APP / 'patches/braces-depth-v2/manifest.json').read_bytes())
        before = {'other/x': {'sha256': 'old'}}
        after = {'other/x': {'sha256': 'new'}}
        for name, entry in manifest['files'].items():
            after['braces/' + name] = {'type': 'file', 'sha256': entry['patchedSha256']}
        with self.assertRaises(r.GateError):
            r.check_patch_diff(before, after)

    def test_route_oracles_reject_default_or_non_loopback(self):
        r.validate_ipv4_routes('Iface\tDestination\tGateway\tFlags\n')
        r.validate_ipv6_routes('')
        with self.assertRaises(r.GateError):
            r.validate_ipv4_routes('Iface Destination Gateway Flags\neth0 00000000 00000000 0003\n')
        with self.assertRaises(r.GateError):
            r.validate_ipv6_routes('00000000000000000000000000000000 00 00000000000000000000000000000000 00 00000000 00000000 00000000 00000001 eth0\n')


if __name__ == '__main__':
    unittest.main()
