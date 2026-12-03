"""Q0 R5 transaction fixtures: no real project copy or Gate B byte reads."""

import os
import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCOPE = ROOT / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope'
COPIER = SCOPE / 'quality-q0-copy-r5.py'
SUPERVISOR = SCOPE / 'quality-q0-supervisor-r5.py'
ATTEMPT = 'a' * 64


class R5FixtureTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='q0-r5-fixture-')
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

    def test_supervised_fd_handoff_and_three_way_closure(self):
        outcome = self.supervisor['simulate_fixture_only'](
            self.source, self.dest, self.evidence, self.rows, ATTEMPT)
        self.assertEqual(outcome, 'PASS_SYNTHETIC_ONLY')
        self.assertEqual((self.dest / 'node_modules/pkg/target.txt').read_bytes(),
                         b'fixture bytes\n')
        self.assertEqual(os.readlink(self.dest / 'node_modules/pkg/link.txt'),
                         'target.txt')
        terminal, _ = self.supervisor['read_receipt'](self.evidence, 'terminal-r5.json')
        self.assertEqual(terminal['summary']['sourceBeforeSha256'],
                         terminal['summary']['sourceAfterSha256'])
        self.assertEqual(set(os.listdir(self.evidence)),
                         {'armed-r5.json', 'terminal-r5.json'})

    def test_missing_terminal_is_external_indeterminate(self):
        armed = {'kind': 'H5_Q0_R5_ARMED', 'attemptId': ATTEMPT,
                 'zeroRetry': True}
        self.supervisor['write_receipt'](self.evidence, 'armed-r5.json', armed)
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

    def test_non_temp_fixture_rejected_before_armed(self):
        source = ROOT / 'definitely-not-a-fixture'
        with self.assertRaises((RuntimeError, FileNotFoundError)):
            self.supervisor['simulate_fixture_only'](
                source, self.dest, self.evidence, self.rows, ATTEMPT)
        self.assertEqual(os.listdir(self.evidence), [])


if __name__ == '__main__':
    unittest.main()
