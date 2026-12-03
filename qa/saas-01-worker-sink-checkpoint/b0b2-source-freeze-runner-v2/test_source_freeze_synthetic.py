#!/usr/bin/env python3
"""Synthetic-only checks; never touches native source or Clang."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from protocol import PER_COMMAND_NS, exact_commands, preflight_documents
from receipt_fd import ReceiptDir
from source_freeze_runner import HERE, run_fixed_synthetic
from source_freeze_supervisor import child_spawn, collect, snapshot


class SourceFreezeV2Tests(unittest.TestCase):
    def test_exact_plan_and_budgets(self):
        self.assertEqual(len(exact_commands()), 22)
        self.assertEqual(sum(x == 30_000_000_000 for x in PER_COMMAND_NS), 2)
        self.assertEqual(len(preflight_documents()), 5)

    def test_operational_fails_closed_before_source(self):
        process = subprocess.run([sys.executable, '-B', str(HERE / 'source_freeze_runner.py'),
                                  '--operational'], capture_output=True, text=True)
        self.assertEqual(process.returncode, 2)
        self.assertIn('EXPLICIT_NO_GO', process.stdout)

    def test_fixed_fixture_has_22_bound_attempts(self):
        with tempfile.TemporaryDirectory() as temp:
            path, terminal = run_fixed_synthetic(temp)
            self.assertEqual(terminal['status'], 'SOURCE_EVIDENCE_FOR_QA')
            self.assertEqual(len(terminal['attempted']), 22)
            self.assertEqual(terminal['omitted'], [])
            self.assertEqual(terminal['validatedCount'], 22)
            self.assertFalse(terminal['committedPass'])
            self.assertIn('global guard absent', terminal['writeSetCoverage'])
            self.assertTrue((path / 'terminal.json').exists())

    def test_fd_receipt_rejects_swap_and_partial_publication(self):
        with tempfile.TemporaryDirectory() as temp:
            temp = str(Path(temp).resolve(strict=True))
            receipts = ReceiptDir.create(Path(temp) / 'receipt')
            try:
                identity = receipts.publish('terminal.json', {'status': 'NO_GO'})
                self.assertEqual(receipts.read('terminal.json', expected=identity)[0]['status'], 'NO_GO')
                with self.assertRaises(FileExistsError):
                    receipts.publish('terminal.json', {'status': 'PASS'})
                replacement = Path(temp) / 'replacement'
                replacement.mkdir(mode=0o700)
                original = Path(temp) / 'original'
                (Path(temp) / 'receipt').rename(original)
                replacement.rename(Path(temp) / 'receipt')
                self.assertEqual(receipts.read('terminal.json', expected=identity)[0]['status'], 'NO_GO')
                with self.assertRaises(RuntimeError):
                    ReceiptDir.from_passed_fd(receipts.fd, expected={'dev': 0, 'ino': 0,
                                                                      'uid': os.getuid(), 'mode': 0o700})
            finally:
                receipts.close()

    def test_failed_invocation_streams_exit_and_duration(self):
        with tempfile.TemporaryDirectory() as temp:
            argv = [sys.executable, '-B', '-c',
                    'import sys; print("attempted"); print("bad", file=sys.stderr); sys.exit(7)']
            pid, gate, ready, out, err = child_spawn(argv, temp, {'PATH': '/usr/bin:/bin'})
            try:
                self.assertEqual(os.read(ready, 1), b'R')
                os.write(gate, b'G')
                result = collect(pid, out, err, __import__('time').monotonic_ns() + 2_000_000_000,
                                 os.getpid())
            finally:
                os.close(gate)
                os.close(ready)
            self.assertEqual(result['exit'], 7)
            self.assertIn('attempted', result['streams']['stdout']['text'])
            self.assertIn('bad', result['streams']['stderr']['text'])
            self.assertGreaterEqual(int(result['durationNs']), 0)
            self.assertTrue(result['groupQuiesced'])

    def test_finite_snapshot_is_explicitly_finite(self):
        with tempfile.TemporaryDirectory() as temp:
            before = snapshot([temp])
            (Path(temp) / 'changed').write_text('x')
            after = snapshot([temp])
            self.assertNotEqual(before, after)


if __name__ == '__main__':
    unittest.main()
