"""R4 copier tests use disposable bytes; no active-project copy occurs."""

import json
import os
import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCOPE = ROOT / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope'
COPIER = SCOPE / 'quality-q0-copy-r4.py'


class DirectR4CopierTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='q0-r4-direct-')
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name).resolve()
        self.source = root / 'source'
        self.destination = root / 'destination'
        self.source.mkdir(mode=0o700)
        self.destination.mkdir(mode=0o700)
        (self.source / 'node_modules').mkdir(mode=0o700)
        (self.source / 'node_modules/pkg').mkdir(mode=0o700)
        (self.source / 'node_modules/pkg/target.txt').write_bytes(b'known bytes\n')
        (self.source / 'node_modules/pkg/link.txt').symlink_to('target.txt')
        self.rows = [
            {'path': 'node_modules/pkg/target.txt', 'type': 'file', 'sizeBytes': 12},
            {'path': 'node_modules/pkg/link.txt', 'type': 'symlink',
             'target': 'target.txt',
             'normalizedTargetPath': 'node_modules/pkg/target.txt'},
        ]
        self.module = runpy.run_path(str(COPIER))

    def test_r4_direct_regular_and_symlink_replay(self):
        results = self.module['copy_literal_rows'](
            self.source, self.destination, self.rows, self.module['Budget'](5, 1 << 20))
        self.assertEqual(len(results), 2)
        self.assertEqual((self.destination / 'node_modules/pkg/target.txt').read_bytes(),
                         b'known bytes\n')
        self.assertEqual(os.readlink(self.destination / 'node_modules/pkg/link.txt'),
                         'target.txt')

    def test_symlink_target_escape_refused(self):
        (self.source / 'node_modules/pkg/link.txt').unlink()
        (self.source / 'node_modules/pkg/link.txt').symlink_to('../../../outside')
        with self.assertRaisesRegex(RuntimeError, 'link text drift'):
            self.module['copy_literal_rows'](
                self.source, self.destination, self.rows,
                self.module['Budget'](5, 1 << 20))

    def test_root_alias_refused_before_copy(self):
        alias = self.source.parent / 'alias'
        alias.symlink_to(self.source, target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, 'root alias'):
            self.module['copy_literal_rows'](
                alias, self.destination, self.rows,
                self.module['Budget'](5, 1 << 20))

    def test_destination_extra_name_detected(self):
        (self.destination / 'extra.txt').write_bytes(b'extra')
        with self.assertRaisesRegex(RuntimeError, 'destination contains'):
            self.module['copy_literal_rows'](
                self.source, self.destination, self.rows,
                self.module['Budget'](5, 1 << 20))

    def test_exact_gate_b_names_bound_to_pinned_document(self):
        data = json.loads((SCOPE / 'quality-isolated-union-r4.json').read_text())
        self.assertEqual(len(self.module['validate_union'](data)), 47112)
        data['selectedGateBNames'] = sorted(data['selectedGateBNames'][1:] + [
            'app/api/bank/service.ts'])
        with self.assertRaisesRegex(RuntimeError, 'Gate B names not exact'):
            self.module['validate_union'](data)

    def test_operational_entrypoint_refuses(self):
        result = subprocess.run([sys.executable, str(COPIER)],
                                capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 2)
        self.assertIn('Q0_QUALITY_COPY_NO_GO', result.stderr)


if __name__ == '__main__':
    unittest.main()
