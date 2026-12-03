#!/usr/bin/env python3
"""Adversarial pure/temporary-fixture checks; never invokes Docker or build."""

import importlib.util
import json
import os
import tempfile
import time
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch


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
        empty = {'type': 'file', 'sha256': r.sha_bytes(b''), 'size': 0}
        before = {'app/api/v1/health/route.ts': {'sha256': 'old'},
                  '.sanitized-home/npmrc': empty, '.sanitized-home/global-npmrc': empty,
                  '.folego-r7-isolation-binding.json': {'sha256': 'binding'}}
        with self.assertRaises(r.GateError):
            r.validate_write_set(before, {**before, 'app/api/v1/health/route.ts': {'sha256': 'new'}})
        r.validate_write_set(before, {**before, 'dist/client/sw.js': {'sha256': 'new'}})
        with self.assertRaisesRegex(r.GateError, 'npmrc'):
            r.validate_write_set(before, {**before, '.sanitized-home/npmrc': {'type': 'file', 'sha256': r.sha_bytes(b'token='), 'size': 6}})
        with self.assertRaisesRegex(r.GateError, 'binding'):
            r.validate_write_set(before, {**before, '.folego-r7-isolation-binding.json': {'sha256': 'changed'}})
        with self.assertRaisesRegex(r.GateError, 'write-set outside'):
            r.validate_write_set(before, {**before, '.sanitized-home/extra-token': {'type': 'file', 'sha256': 'x'}})

    def test_home_directory_write_set_rejects_extra_or_mutated_dirs(self):
        before = {'.': {'uid': r.UID, 'mode': 0o700}, '.sanitized-home': {'uid': r.UID, 'mode': 0o700}}
        r.validate_directory_write_set(before, {**before, '.sanitized-home/tmp': {'uid': r.UID, 'mode': 0o700},
                                               '.sanitized-home/tmp/logs': {'uid': r.UID, 'mode': 0o700}})
        with self.assertRaisesRegex(r.GateError, 'outside'):
            r.validate_directory_write_set(before, {**before, '.sanitized-home/extra-token': {'uid': r.UID, 'mode': 0o700}})
        with self.assertRaisesRegex(r.GateError, 'pre-existing'):
            r.validate_directory_write_set(before, {**before, '.sanitized-home': {'uid': r.UID, 'mode': 0o777}})

    def test_dependency_root_mode_uid_inode_drift_before_mount(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            deps = base / 'deps'; deps.mkdir(mode=0o700)
            attempt = base / 'attempt'; attempt.mkdir()
            with patch.object(r, 'DEPS', deps), patch.object(r, 'ATTEMPT', attempt):
                dirs = r.snapshot_dirs(deps, time.monotonic_ns(), r.BUILD_NS)
                raw = json.dumps(dirs, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()
                (attempt / 'linux-deps-dirs-patched.json').write_bytes(raw)
                stage = {'rootOwnersAndModes': {'deps': r.root_identity(deps)},
                         'depsDirectoriesSha256': r.sha_bytes(raw)}
                self.assertEqual(r.validate_deps_mount_identity(stage, time.monotonic_ns()), r.root_identity(deps))
                deps.chmod(0o777)
                with self.assertRaisesRegex(r.GateError, 'uid/mode/inode'):
                    r.validate_deps_mount_identity(stage, time.monotonic_ns())
                deps.chmod(0o700)
                wrong_uid = {**stage, 'rootOwnersAndModes': {'deps': {**stage['rootOwnersAndModes']['deps'], 'uid': 0}}}
                with self.assertRaisesRegex(r.GateError, 'incomplete'):
                    r.validate_deps_mount_identity(wrong_uid, time.monotonic_ns())
                deps.rename(base / 'old-deps')
                deps.mkdir(mode=0o700)
                with self.assertRaisesRegex(r.GateError, 'uid/mode/inode'):
                    r.validate_deps_mount_identity(stage, time.monotonic_ns())

    def test_patch_diff_rejects_other_package_change(self):
        manifest = json.loads((r.APP / 'patches/braces-depth-v2/manifest.json').read_bytes())
        before = {'other/x': {'sha256': 'old'}}
        after = {'other/x': {'sha256': 'new'}}
        for name, entry in manifest['files'].items():
            after['braces/' + name] = {'type': 'file', 'sha256': entry['patchedSha256']}
        with tempfile.TemporaryDirectory() as tmp, patch.object(r, 'P1', Path(tmp)):
            path = Path(tmp) / 'patches/braces-depth-v2/manifest.json'
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps(manifest))
            pinned = {'files': {'patches/braces-depth-v2/manifest.json': {'type': 'file', 'sha256': r.sha_file(path)}}}
            with self.assertRaisesRegex(r.GateError, 'non-Braces'):
                r.check_patch_diff(before, after, pinned)
            path.write_text('{}')
            with self.assertRaisesRegex(r.GateError, 'P1 Braces manifest'):
                r.check_patch_diff(before, after, pinned)

    def test_q1_inventory_rejects_same_count_different_hash_or_target(self):
        expected = json.loads(r.Q1_INVENTORY.read_bytes())
        r.validate_q1_inventory(expected, expected)
        changed = dict(expected)
        name = next(n for n, row in expected.items() if row['type'] == 'file')
        changed[name] = {**expected[name], 'sha256': '0' * 64}
        with self.assertRaisesRegex(r.GateError, 'Q1 full inventory'):
            r.validate_q1_inventory(expected, changed)
        changed = dict(expected)
        name = next(n for n, row in expected.items() if row['type'] == 'symlink')
        changed[name] = {**expected[name], 'target': 'other'}
        with self.assertRaisesRegex(r.GateError, 'Q1 full inventory'):
            r.validate_q1_inventory(expected, changed)

    def test_armed_failure_prevents_operational_reads_and_spawn(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            authority = {'stage': {'qaSha256': 'declared'}, 'build': {'qaSha256': 'declared'},
                         'stageReceiptQa': {'qaSha256': 'declared', 'stageTerminalSha256': 'declared'}}
            with (patch.object(r, 'ATTEMPT', root / 'attempt'), patch.object(r, 'P1', root / 'p1'),
                  patch.object(r, 'DEPS', root / 'deps'),
                  patch.object(r, 'load_authority', return_value=(authority, 'authority')),
                  patch.object(r, 'preflight_documents', side_effect=AssertionError('manifest read before ARMED')),
                  patch.object(r, 'receipt', side_effect=r.GateError('ARMED WRITE FAILED')),
                  patch.object(r, 'image_precheck', side_effect=AssertionError('image read before ARMED')),
                  patch.object(r, 'require_stage_ready', side_effect=AssertionError('stage read before ARMED')),
                  patch.object(r, 'run_logged', side_effect=AssertionError('spawn before ARMED'))):
                with self.assertRaisesRegex(r.GateError, 'ARMED WRITE FAILED'):
                    r.stage_execute()
                with self.assertRaisesRegex(r.GateError, 'ARMED WRITE FAILED'):
                    r.build_execute()

    def test_unequivocal_absence_only(self):
        name = 'fixture-container'
        r.validate_absent_probe(name, 1, b'', b'Error: No such object: fixture-container\n')
        for result in ((1, b'', b'Cannot connect to the Docker daemon'),
                       (1, b'', b'permission denied'), (0, b'[]', b''),
                       (1, b'', b'Error: No such object: other')):
            with self.assertRaises(r.GateError):
                r.validate_absent_probe(name, *result)

    def test_ambiguous_cleanup_never_confirms_removal(self):
        with (patch.object(r, 'docker_probe', return_value=(1, b'', b'Cannot connect to Docker')),
              self.assertRaisesRegex(r.GateError, 'cleanup indeterminate')):
            r.cleanup_container('fixture', 'fixture-ambiguous')

    def test_cleanup_uses_fresh_budget_after_expired_execution(self):
        with patch.object(r, 'docker_probe', return_value=(1, b'', b'Error: No such object: fixture\n')) as probe, \
             patch.object(r, 'docker_absent', return_value={'containerAbsent': True}):
            result = r.cleanup_container('fixture', 'fixture-cleanup')
            self.assertEqual(result['cleanupBudgetNs'], str(r.CLEANUP_NS))
            self.assertTrue(result['absence']['containerAbsent'])
            self.assertEqual(probe.call_count, 1)

    def test_partial_create_failure_still_reconciles_container(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            seen = []
            def fake_receipt(path, obj):
                seen.append((path.name, obj))
                return 'receipt-digest'
            with (patch.object(r, 'ATTEMPT', root / 'attempt'), patch.object(r, 'P1', root / 'p1'),
                  patch.object(r, 'DEPS', root / 'deps'),
                  patch.object(r, 'load_authority', return_value=({'stage': {'qaSha256': 'approved'}}, 'authority')),
                  patch.object(r, 'preflight_documents', return_value=([], {})),
                  patch.object(r, 'receipt', side_effect=fake_receipt),
                  patch.object(r, 'free_bytes', return_value=r.MIN_FREE + 1),
                  patch.object(r, 'image_precheck', return_value={'id': r.IMAGE}),
                  patch.object(r, 'disk_measure', return_value={'freeBytes': r.MIN_FREE + 1}),
                  patch.object(r, 'checked_document', return_value=b'{"files":{}}'),
                  patch.object(r, 'copy_p0_first_party', return_value={'files': {}, 'directories': {}}),
                  patch.object(r, 'copy_linux_dependencies', return_value=({}, {})),
                  patch.object(r, 'measure_cap', return_value={}),
                  patch.object(r, 'run_logged', side_effect=r.GateError('create response lost')),
                  patch.object(r, 'cleanup_container', return_value={'absence': {'containerAbsent': True}}) as cleanup):
                with self.assertRaisesRegex(r.GateError, 'create response lost'):
                    r.stage_execute()
                cleanup.assert_called_once_with(r.PATCH_NAME, 'patch-failed-cleanup')
                terminal = next(obj for name, obj in seen if name == 'stage-terminal.json')
                self.assertEqual(terminal['status'], 'EXPLICIT_NO_GO')

    def test_post_build_p2_failure_records_build_executed_true(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            attempt = root / 'attempt'; attempt.mkdir()
            p1 = root / 'p1'; p1.mkdir()
            deps = root / 'deps'; deps.mkdir()
            (p1 / '.sites-runtime').mkdir()
            (p1 / '.sites-runtime/execution-profile.json').write_text('{"executionProfile":"portable"}')
            (p1 / '.sanitized-home').mkdir()
            (p1 / '.sanitized-home/npmrc').write_bytes(b'')
            (p1 / '.sanitized-home/global-npmrc').write_bytes(b'')
            (attempt / 'p1-input-manifest.json').write_text('{"files":{},"directories":{}}')
            stage = {'stageAttemptId': r.STAGE_ID, 'p1ManifestSha256': 'pinned',
                     'patchDiff': {'afterTreeSha256': r.sha_bytes(b'{}')}}
            authority = {'build': {'qaSha256': 'qa'}, 'stageReceiptQa': {'qaSha256': 'stage-qa',
                         'stageTerminalSha256': 'declared'}}
            seen = []
            def record(path, obj):
                seen.append((path.name, obj))
                return 'receipt'
            def spawned(_t0, state):
                state['buildSpawned'] = True
                return {'runningContainerId': 'a' * 64, 'exit': 0}
            with ExitStack() as stack:
                for key, value in (('ATTEMPT', attempt), ('P1', p1), ('DEPS', deps)):
                    stack.enter_context(patch.object(r, key, value))
                stack.enter_context(patch.object(r, 'load_authority', return_value=(authority, 'authority')))
                stack.enter_context(patch.object(r, 'preflight_documents'))
                stack.enter_context(patch.object(r, 'validate_stage_qa_observed'))
                stack.enter_context(patch.object(r, 'require_stage_ready', return_value=stage))
                stack.enter_context(patch.object(r, 'image_precheck', return_value={'id': r.IMAGE}))
                stack.enter_context(patch.object(r, 'disk_measure', return_value={'freeBytes': r.MIN_FREE + 1}))
                stack.enter_context(patch.object(r, 'receipt', side_effect=record))
                stack.enter_context(patch.object(r, 'sha_file', return_value='pinned'))
                stack.enter_context(patch.object(r, 'snapshot_tree', return_value={}))
                stack.enter_context(patch.object(r, 'snapshot_dirs', return_value={}))
                stack.enter_context(patch.object(r, 'p0_selected_intact'))
                stack.enter_context(patch.object(r, 'measure_cap'))
                stack.enter_context(patch.object(r, 'validate_deps_mount_identity', return_value={}))
                stack.enter_context(patch.object(r, 'run_logged', return_value={}))
                stack.enter_context(patch.object(r, 'docker_inspect', side_effect=lambda label, *_args, **_kw: {
                    'Id': 'a' * 64, 'State': {'ExitCode': 0}} if label == 'build-inspect-exited' else {'Id': 'a' * 64}))
                stack.enter_context(patch.object(r, 'build_start_attached', side_effect=spawned))
                cleanup = stack.enter_context(patch.object(r, 'cleanup_container', return_value={'containerId': 'a' * 64}))
                stack.enter_context(patch.object(r, 'validate_write_set', side_effect=r.GateError('P2 write-set failed')))
                with self.assertRaisesRegex(r.GateError, 'P2 write-set failed'):
                    r.build_execute()
                cleanup.assert_called_once()
                terminal = next(obj for name, obj in seen if name == 'build-terminal.json')
                self.assertEqual(terminal['status'], 'EXPLICIT_NO_GO')
                self.assertIs(terminal['buildExecuted'], True)
                cleanup.side_effect = r.GateError('cleanup uncertain')
                with self.assertRaisesRegex(r.GateError, 'cleanup uncertain'):
                    r.build_execute()
                self.assertEqual(cleanup.call_count, 2)  # no second cleanup for one failed attempt
                terminal = [obj for name, obj in seen if name == 'build-terminal.json'][-1]
                self.assertEqual(terminal['status'], 'INDETERMINATE_NO_GO')
                self.assertIs(terminal['buildExecuted'], True)

    def test_patch_verify_rejects_wrong_effective_module(self):
        manifest = json.loads((r.APP / 'patches/braces-depth-v2/manifest.json').read_bytes())
        row = {'revision': manifest['revision'], 'instances': [{
            'path': 'node_modules/braces', 'version': '3.0.3', 'state': 'patched',
            'hashes': {name: entry['patchedSha256'] for name, entry in manifest['files'].items()}}],
            'effective': {'dynamic': str(r.LOGICAL / 'node_modules/vite-plugin-dynamic-import/index.js'),
                          'fastGlob': str(r.LOGICAL / 'node_modules/fast-glob/index.js'),
                          'micromatch': str(r.LOGICAL / 'node_modules/micromatch/index.js'),
                          'braces': str(r.LOGICAL / 'node_modules/braces/index.js')}}
        r.validate_patch_verify(row, manifest)
        row['effective']['braces'] = str(r.LOGICAL / 'node_modules/other/index.js')
        with self.assertRaisesRegex(r.GateError, 'effective Braces'):
            r.validate_patch_verify(row, manifest)

    def test_route_oracles_reject_default_or_non_loopback(self):
        r.validate_ipv4_routes('Iface\tDestination\tGateway\tFlags\n')
        r.validate_ipv6_routes('')
        with self.assertRaises(r.GateError):
            r.validate_ipv4_routes('Iface Destination Gateway Flags\neth0 00000000 00000000 0003\n')
        with self.assertRaises(r.GateError):
            r.validate_ipv6_routes('00000000000000000000000000000000 00 00000000000000000000000000000000 00 00000000 00000000 00000000 00000001 eth0\n')


if __name__ == '__main__':
    unittest.main()
