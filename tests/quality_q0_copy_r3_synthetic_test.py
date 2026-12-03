"""Harmless temporary fixtures only; never copies the active project."""

import json
import os
import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
SCOPE = PROJECT / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope'
COPY_PATH = SCOPE / 'quality-q0-copy-r3.py'
SUPERVISOR_PATH = SCOPE / 'quality-q0-supervisor-r2.py'


class QualityQ0SyntheticTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='q0-quality-fixture-')
        self.addCleanup(self.temp.cleanup)
        base = Path(self.temp.name)
        self.source = base / 'source'
        self.destination = base / 'destination'
        self.evidence = base / 'evidence'
        for path in (self.source, self.destination, self.evidence):
            path.mkdir(mode=0o700)
        (self.source / '.q0-synthetic-fixture').write_bytes(b'fixture\n')
        (self.source / 'pkg').mkdir(mode=0o700)
        (self.source / 'pkg/target.txt').write_bytes(b'known bytes\n')
        (self.source / 'pkg/link.txt').symlink_to('target.txt')
        self.rows = [
            {'path': 'pkg/target.txt', 'type': 'file', 'sizeBytes': 12},
            {'path': 'pkg/link.txt', 'type': 'symlink', 'target': 'target.txt',
             'normalizedTargetPath': 'pkg/target.txt'},
        ]
        self.copy = runpy.run_path(str(COPY_PATH))
        self.supervisor = runpy.run_path(str(SUPERVISOR_PATH))

    def test_normal_fixture_copy_and_terminal(self):
        verdict = self.supervisor['simulate_fixture_only'](
            self.source, self.destination, self.evidence, self.rows, 'fixture-1')
        self.assertEqual(verdict, 'PASS_SYNTHETIC_ONLY')
        self.assertEqual((self.destination / 'pkg/target.txt').read_bytes(), b'known bytes\n')
        self.assertEqual(os.readlink(self.destination / 'pkg/link.txt'), 'target.txt')
        self.assertEqual(self.supervisor['classify_attempt'](self.evidence, 'fixture-1'),
                         'PASS_SYNTHETIC_ONLY')

    def test_missing_terminal_is_indeterminate_no_go(self):
        verdict = self.supervisor['simulate_fixture_only'](
            self.source, self.destination, self.evidence, self.rows, 'fixture-2',
            crash_after_armed=True)
        self.assertEqual(verdict, 'INDETERMINATE_NO_GO')
        self.assertFalse((self.destination / 'pkg').exists())

    def test_no_armed_never_passes(self):
        self.assertEqual(self.supervisor['classify_attempt'](self.evidence, 'fixture-3'),
                         'NO_GO_NO_VALID_ARMED')

    def test_path_traversal_and_secret_names_refused(self):
        for name in ('../escape', 'x/../../escape', '.env.bank',
                     'qa/credentials.json', 'x/.sanitized-home/y'):
            with self.subTest(name=name), self.assertRaises(RuntimeError):
                self.copy['safe_rel'](name)

    def test_symlink_escape_rejected_by_union_validation(self):
        data = {'schema': 'folego-h5-g0-quality-isolated-union-candidate-r3',
                'items': [
                    {'path': 'node_modules/link', 'type': 'symlink',
                     'target': '../../escape', 'normalizedTargetPath': 'escape'},
                ]}
        with self.assertRaises(RuntimeError):
            self.copy['validate_union'](data, expected_count=1)

    def test_exact_gate_b_name_set_rejects_substitution(self):
        data = json.loads((SCOPE / 'quality-isolated-union-r3.json').read_text())
        self.assertEqual(len(self.copy['validate_union'](data)), 47112)
        replacement = 'app/api/bank/service.ts'
        data['selectedGateBNames'] = sorted(data['selectedGateBNames'][1:] + [replacement])
        with self.assertRaisesRegex(RuntimeError, 'Gate B names not exact'):
            self.copy['validate_union'](data)

    def test_alias_source_root_refused(self):
        alias = self.source.parent / 'source-alias'
        alias.symlink_to(self.source, target_is_directory=True)
        budget = self.copy['Budget'](5, 1 << 20)
        with self.assertRaisesRegex(RuntimeError, 'root alias'):
            self.copy['copy_literal_rows'](alias, self.destination, self.rows, budget)

    def test_budget_refuses_before_copy_write(self):
        with self.assertRaises(RuntimeError):
            self.supervisor['simulate_fixture_only'](
                self.source, self.destination, self.evidence, self.rows,
                'fixture-4', max_bytes=3)
        self.assertEqual(self.supervisor['classify_attempt'](self.evidence, 'fixture-4'),
                         'INDETERMINATE_NO_GO')

    def test_operational_entrypoints_refuse(self):
        for path in (COPY_PATH, SUPERVISOR_PATH):
            with self.subTest(path=path.name):
                result = subprocess.run([sys.executable, str(path)],
                                        capture_output=True, text=True, timeout=5)
                self.assertEqual(result.returncode, 2)
                self.assertIn('NO_GO', result.stderr)


if __name__ == '__main__':
    unittest.main()
