"""Q0 R7 transaction fixtures: no real project copy or Gate B byte reads."""

import hashlib
import json
import os
import runpy
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

SCOPE = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[5]
COPIER = SCOPE / 'quality-q0-copy-r7.py'
SUPERVISOR = SCOPE / 'quality-q0-supervisor-r7.py'
ATTEMPT = 'a' * 64


class R7FixtureTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='q0-r7-fixture-')
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name).resolve()
        self.source = root / 'source'
        self.dest = root / 'copy'
        self.evidence = root / 'evidence'
        self.source.mkdir(mode=0o700)
        self.evidence.mkdir(mode=0o700)
        (self.source / 'node_modules').mkdir(mode=0o700)
        (self.source / 'node_modules/pkg').mkdir(mode=0o700)
        (self.source / 'node_modules/pkg/target.txt').write_bytes(b'fixture bytes\n')
        (self.source / 'node_modules/pkg/link.txt').symlink_to('target.txt')
        self.rows = [
            {'path': 'node_modules/pkg/link.txt', 'type': 'symlink',
             'target': 'target.txt',
             'normalizedTargetPath': 'node_modules/pkg/target.txt'},
            {'path': 'node_modules/pkg/target.txt', 'type': 'file', 'sizeBytes': 14},
        ]
        self.supervisor = runpy.run_path(str(SUPERVISOR))
        self.copier = runpy.run_path(str(COPIER))

    def assert_tampered_fd_refused_before_effect(self, change):
        budget_ns = 5_000_000_000
        cap = 1024
        armed = {
            'kind': 'H5_Q0_R7_ARMED', 'attemptId': ATTEMPT,
            't0MonotonicNs': str(time.monotonic_ns()),
            'sourceRoot': str(self.source), 'copyRoot': str(self.dest),
            'evidenceRoot': str(self.evidence), 'budgetNs': budget_ns,
            'maxIncrementalBytes': cap, 'handoffRemainingNs': budget_ns,
            'rowSetSha256': self.supervisor['digest'](
                self.supervisor['canonical'](self.rows)),
            'rowCount': len(self.rows), 'zeroRetry': True,
            'spawnStarted': False, 'preimageObserved': False,
        }
        armed_sha = self.supervisor['write_receipt'](
            self.evidence, 'armed-r7.json', armed)
        handoff = {
            'kind': 'H5_Q0_R7_FD_HANDOFF', 'attemptId': ATTEMPT,
            'armedSha256': armed_sha,
            'sourceRoot': str(self.source), 'copyRoot': str(self.dest),
            'evidenceRoot': str(self.evidence), 'rows': self.rows,
            'rowCount': len(self.rows), 'remainingNs': budget_ns,
            'maxIncrementalBytes': cap, 'zeroRetry': True,
        }
        change(handoff)
        read_fd, write_fd = os.pipe()
        try:
            child = subprocess.Popen(
                [sys.executable, str(SUPERVISOR), '--fixture-worker', str(read_fd)],
                pass_fds=(read_fd,), stdout=subprocess.PIPE,
                stderr=subprocess.PIPE)
            os.close(read_fd)
            read_fd = -1
            os.write(write_fd, self.supervisor['canonical'](handoff))
            os.close(write_fd)
            write_fd = -1
            output, error = child.communicate(timeout=5)
            self.assertEqual(child.returncode, 2, (output, error))
            self.assertIn(b'Q0_R7_FIXTURE_WORKER_NO_GO', error)
            self.assertFalse(self.dest.exists())
            self.assertEqual(set(os.listdir(self.evidence)), {'armed-r7.json'})
            self.assertEqual(self.supervisor['classify_attempt'](
                self.evidence, ATTEMPT), 'INDETERMINATE_NO_GO')
        finally:
            if read_fd >= 0:
                os.close(read_fd)
            if write_fd >= 0:
                os.close(write_fd)

    def test_fd_rows_hash_tamper_refused_before_effect(self):
        def change(handoff):
            handoff['rows'] = [dict(row) for row in handoff['rows']]
            handoff['rows'][0]['target'] = 'other.txt'
        self.assert_tampered_fd_refused_before_effect(change)

    def test_fd_row_count_tamper_refused_before_effect(self):
        self.assert_tampered_fd_refused_before_effect(
            lambda handoff: handoff.update(rowCount=3))

    def test_fd_byte_cap_tamper_refused_before_effect(self):
        self.assert_tampered_fd_refused_before_effect(
            lambda handoff: handoff.update(maxIncrementalBytes=2048))

    def test_fd_remaining_budget_tamper_refused_before_effect(self):
        self.assert_tampered_fd_refused_before_effect(
            lambda handoff: handoff.update(remainingNs=5_000_000_001))

    def test_supervised_fd_handoff_and_three_way_closure(self):
        outcome = self.supervisor['simulate_fixture_only'](
            self.source, self.dest, self.evidence, self.rows, ATTEMPT)
        self.assertEqual(outcome, 'PASS_SYNTHETIC_ONLY')
        self.assertEqual((self.dest / 'node_modules/pkg/target.txt').read_bytes(),
                         b'fixture bytes\n')
        self.assertEqual(os.readlink(self.dest / 'node_modules/pkg/link.txt'),
                         'target.txt')
        terminal, _ = self.supervisor['read_receipt'](self.evidence, 'terminal-r7.json')
        self.assertEqual(terminal['summary']['sourceBeforeSha256'],
                         terminal['summary']['sourceAfterSha256'])
        self.assertEqual(set(os.listdir(self.evidence)),
                         {'armed-r7.json', 'terminal-r7.json'})

    def test_missing_terminal_is_external_indeterminate(self):
        armed = {'kind': 'H5_Q0_R7_ARMED', 'attemptId': ATTEMPT,
                 'zeroRetry': True}
        self.supervisor['write_receipt'](self.evidence, 'armed-r7.json', armed)
        self.assertEqual(self.supervisor['classify_attempt'](self.evidence, ATTEMPT),
                         'INDETERMINATE_NO_GO')

    def test_source_drift_after_copy_refuses(self):
        self.dest.mkdir(mode=0o700)
        budget = self.copier['Budget'](5, 1024 * 1024)
        def change_source():
            (self.source / 'node_modules/pkg/target.txt').write_bytes(b'altered bytes\n')
        with self.assertRaisesRegex(RuntimeError, 'source set changed across copy'):
            self.copier['copy_transaction'](self.source, self.dest, self.rows,
                                            budget, after_copy_hook=change_source)

    def test_extra_copy_entry_refuses(self):
        self.dest.mkdir(mode=0o700)
        (self.dest / 'extra.txt').write_bytes(b'extra')
        with self.assertRaisesRegex(RuntimeError, 'destination contains'):
            self.copier['copy_transaction'](
                self.source, self.dest, self.rows,
                self.copier['Budget'](5, 1024 * 1024))

    def test_operational_entrypoints_refuse(self):
        for path in (COPIER, SUPERVISOR):
            result = subprocess.run([sys.executable, str(path)],
                                    capture_output=True, timeout=5)
            self.assertEqual(result.returncode, 2)

    def test_attempt_cannot_repeat_after_armed_and_terminal(self):
        self.assertEqual(self.supervisor['simulate_fixture_only'](
            self.source, self.dest, self.evidence, self.rows, ATTEMPT),
            'PASS_SYNTHETIC_ONLY')
        with self.assertRaisesRegex(RuntimeError, 'FIXTURE_ROOTS_INVALID|EVIDENCE_NOT_FRESH'):
            self.supervisor['simulate_fixture_only'](
                self.source, self.dest, self.evidence, self.rows, ATTEMPT)

    def test_post_arm_budget_exhaustion_is_indeterminate(self):
        with self.assertRaisesRegex(RuntimeError, 'POST_ARM_BUDGET_EXCEEDED'):
            self.supervisor['simulate_fixture_only'](
                self.source, self.dest, self.evidence, self.rows, ATTEMPT,
                budget_seconds=0.000000001)
        self.assertEqual(self.supervisor['classify_attempt'](
            self.evidence, ATTEMPT), 'INDETERMINATE_NO_GO')
        self.assertFalse(self.dest.exists())

    def test_worker_without_inherited_fd_refuses(self):
        result = subprocess.run(
            [sys.executable, str(SUPERVISOR), '--fixture-worker', '999999'],
            capture_output=True, timeout=5)
        self.assertEqual(result.returncode, 2)
        self.assertFalse(self.dest.exists())

    def test_cleanup_bounds_pipe_after_group_leader_exits(self):
        leader = (
            'import subprocess,sys; '
            'subprocess.Popen([sys.executable,"-c",'
            '"import time; time.sleep(5)"])'
        )
        child = subprocess.Popen(
            [sys.executable, '-c', leader], start_new_session=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            with self.assertRaises(subprocess.TimeoutExpired):
                child.communicate(timeout=0.05)
            started = time.monotonic()
            self.assertTrue(self.supervisor['terminate_fixture_group'](child))
            self.assertLess(time.monotonic() - started, 2.0)
        finally:
            if child.poll() is None:
                self.supervisor['terminate_fixture_group'](child)

    def test_non_temp_fixture_rejected_before_armed(self):
        source = ROOT / 'definitely-not-a-fixture'
        with self.assertRaises((RuntimeError, FileNotFoundError)):
            self.supervisor['simulate_fixture_only'](
                source, self.dest, self.evidence, self.rows, ATTEMPT)
        self.assertEqual(os.listdir(self.evidence), [])


class R7NameMetadataTest(unittest.TestCase):
    """Read only the approved manifest and literal-name metadata documents."""

    def test_pinned_r7_union_and_exact_gate_b_names(self):
        copier = runpy.run_path(str(COPIER))
        union_path = copier['UNION']
        self.assertEqual(hashlib.sha256(union_path.read_bytes()).hexdigest(),
                         copier['UNION_SHA256'])
        rows = copier['pinned_union_rows']()
        self.assertEqual(len(rows), 47116)
        self.assertEqual(sum(row['type'] == 'file' for row in rows), 47084)
        self.assertEqual(sum(row['type'] == 'symlink' for row in rows), 32)
        self.assertEqual(len(copier['exact_gate_b_names']()), 65)

    def test_r7_union_rejects_gate_b_name_and_count_drift(self):
        copier = runpy.run_path(str(COPIER))
        manifest = json.loads(copier['UNION'].read_bytes())
        changed_names = dict(manifest)
        changed_names['selectedGateBNames'] = manifest['selectedGateBNames'][:-1]
        with self.assertRaisesRegex(RuntimeError, 'Gate B names not exact'):
            copier['validate_union'](changed_names)
        changed_count = dict(manifest)
        changed_count['counts'] = dict(manifest['counts'], distinctEntries=47112)
        with self.assertRaisesRegex(RuntimeError, 'declared count mismatch'):
            copier['validate_union'](changed_count)


if __name__ == '__main__':
    unittest.main()
