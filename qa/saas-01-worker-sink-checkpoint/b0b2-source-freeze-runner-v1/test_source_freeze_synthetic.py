#!/usr/bin/env python3
"""Synthetic-only checks. Never touches the two Gate B source files."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import source_freeze_runner as runner


class TextOracle:
    hashes = {}

    def check(self, index, stdout, stderr, returncode):
        if returncode != 0 or stderr or stdout != f'line-{index}\n':
            raise RuntimeError('synthetic output rejected')


def print_command(index):
    return (sys.executable, '-B', '-c', f"print('line-{index}')")


class SourceFreezeSynthetic(unittest.TestCase):
    def test_plan_hash_and_exact_22_argv(self):
        self.assertEqual(len(runner.exact_commands()), 22)
        self.assertEqual(len(runner.preflight_documents()), 5)
        self.assertEqual(runner.exact_commands()[18][-1], runner.CANON[0])
        self.assertEqual(runner.exact_commands()[19][-1], runner.CANON[1])

    def test_operational_entry_locked(self):
        output = subprocess.run([sys.executable, '-B', str(Path(runner.__file__)), '--operational'],
                                capture_output=True, text=True)
        self.assertEqual(output.returncode, 2)
        self.assertIn('OPERATIONAL_LOCKED', output.stderr)

    def test_two_successful_synthetic_commands(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            watched = base / 'watched'
            watched.mkdir()
            manifest, observed = runner.run_sequence(
                (print_command(0), print_command(1)), base / 'attempt', TextOracle(),
                cwd=base, total_ns=3_000_000_000, per_command_seconds=(1, 1),
                watch_roots=(watched,),
            )
            self.assertEqual(manifest['status'], 'SOURCE_EVIDENCE_FOR_QA')
            self.assertEqual(len(manifest['executed']), 2)
            self.assertEqual(manifest['omitted'], [])
            self.assertEqual(observed['status'], 'OBSERVED')
            self.assertEqual(observed['watchedChanges'], [])

    def test_first_failure_aborts_without_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            watched = base / 'watched'
            watched.mkdir()
            bad = (sys.executable, '-B', '-c', 'raise SystemExit(3)')
            manifest, observed = runner.run_sequence(
                (bad, print_command(1)), base / 'attempt', TextOracle(), cwd=base,
                total_ns=3_000_000_000, per_command_seconds=(1, 1), watch_roots=(watched,),
            )
            self.assertEqual(manifest['status'], 'EXPLICIT_NO_GO')
            self.assertEqual(manifest['retries'], 0)
            self.assertEqual(manifest['omitted'], [0, 1])
            self.assertEqual(manifest['firstFailure']['index'], 0)
            self.assertEqual(observed['status'], 'OBSERVED')

    def test_watched_write_rejects_even_after_exit_zero(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            watched = base / 'watched'
            watched.mkdir()
            cmd = (sys.executable, '-B', '-c',
                   f"from pathlib import Path; Path({str(watched / 'x')!r}).write_text('x'); print('line-0')")
            with self.assertRaisesRegex(RuntimeError, 'write-set'):
                runner.run_sequence((cmd,), base / 'attempt', TextOracle(), cwd=base,
                                    total_ns=3_000_000_000, per_command_seconds=(1,),
                                    watch_roots=(watched,))
            finish = json.loads((base / 'attempt/observer-finish.json').read_text())
            self.assertEqual(finish['status'], 'NO_GO')
            self.assertEqual(len(finish['watchedChanges']), 2)  # dir metadata and new file

    def test_existing_attempt_blocks_before_any_command(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            attempt = base / 'attempt'
            attempt.mkdir()
            with self.assertRaisesRegex(RuntimeError, 'zero retry'):
                runner.run_sequence((print_command(0),), attempt, TextOracle(), cwd=base,
                                    total_ns=3_000_000_000, per_command_seconds=(1,))
            self.assertEqual(list(attempt.iterdir()), [])

    def test_alias_inode_and_hash_oracles(self):
        oracle = runner.SourceOracle(os.getuid())
        metadata = f'||1|2|{os.getuid()}|100644|100|3\n'
        oracle.check(14, 'Regular File|' + runner.CANON[0] + metadata, '', 0)
        oracle.check(16, 'Regular File|' + runner.ALIAS[0] + metadata, '', 0)
        oracle.check(18, 'a' * 64 + '  ' + runner.CANON[0] + '\n', '', 0)
        self.assertEqual(oracle.hashes[0], 'a' * 64)
        with self.assertRaisesRegex(RuntimeError, 'alias inode'):
            oracle.check(16, 'Regular File|' + runner.ALIAS[0] +
                         f'||1|9|{os.getuid()}|100644|100|3\n', '', 0)


if __name__ == '__main__':
    unittest.main()
