"""Synthetic P0 watchdog tests; never touch the live Fôlego source tree."""

import importlib.util
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import time
import unittest


WATCHDOG_PATH = (pathlib.Path(__file__).resolve().parents[1] /
                 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01'
                 '/scope/p0-watchdog-r7-v2.py')
COPIER_PATH = WATCHDOG_PATH.with_name('copy-r7-p0-candidate-v2.py')
spec = importlib.util.spec_from_file_location('p0_watchdog_r7_v2', WATCHDOG_PATH)
watchdog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(watchdog)

WORKER = r'''import hashlib, json, os, pathlib, subprocess, sys, time
scenario, evidence, attempt, charged = sys.argv[1:5]
if scenario == 'crash': os._exit(7)
if scenario == 'hang': time.sleep(5)
if scenario == 'extra': subprocess.Popen([sys.executable, '-c', 'import time;time.sleep(5)'])
terminal = pathlib.Path(evidence) / 'p0-terminal.json'
names = ('source-allowed-before.json', 'dependency-before.json',
         'copy-before.json', 'source-allowed-after.json', 'dependency-after.json')
digests = {}
for name in names:
    raw = (json.dumps({'schema': 'folego-h5-g0-r7-p0-manifest-v1',
                       'attemptId': attempt, 'items': []}) + '\n').encode()
    with os.fdopen(os.open(pathlib.Path(evidence) / name,
                          os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as stream:
        stream.write(raw); stream.flush(); os.fsync(stream.fileno())
    digests[name] = hashlib.sha256(raw).hexdigest()
row = {'schema': 'folego-h5-g0-r7-p0-manifest-v1',
       'attemptId': attempt, 'status': 'P0_COPY_CANDIDATE_QA_REQUIRED',
       'zeroRetry': True, 'chargedBytes': int(charged),
       'manifestReceiptSha256': digests}
with os.fdopen(os.open(terminal, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as stream:
    stream.write('{' if scenario == 'malformed' else json.dumps(row))
    stream.flush(); os.fsync(stream.fileno())
'''


class WatchdogSyntheticTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='folego-p0-watchdog-v2-')
        self.addCleanup(self.temp.cleanup)
        self.root = pathlib.Path(self.temp.name)
        self.root.chmod(0o700)
        self.worker = self.root / 'worker.py'
        self.worker.write_text(WORKER)
        self.worker.chmod(0o600)
        self.cap = 2 * 1024 * 1024

    def run_case(self, scenario, *, charged=0, prep=1.0, clean=0.5):
        name = 'evidence-' + scenario
        argv = [sys.executable, str(self.worker), scenario,
                str(self.root / name), scenario, str(charged)]
        started = time.monotonic()
        try:
            result = watchdog.supervise(argv, self.root, name, scenario,
                                        prep, clean, self.cap)
            error = None
        except watchdog.WatchdogError as caught:
            result = None
            error = caught
        elapsed = time.monotonic() - started
        return result, error, elapsed, self.root / name

    def test_valid_terminal_and_empty_group_pass(self):
        result, error, _, evidence = self.run_case('success')
        self.assertIsNone(error)
        self.assertEqual(result['status'], 'SOURCE_COPY_CANDIDATE_QA_REQUIRED')
        self.assertTrue((evidence / watchdog.PASS_NAME).is_file())
        self.assertFalse((evidence / watchdog.FAIL_NAME).exists())

    def test_real_copier_entrypoint_refuses_before_copy(self):
        run = subprocess.run([sys.executable, str(COPIER_PATH)],
                             cwd=self.root, capture_output=True, text=True,
                             timeout=2, check=False)
        self.assertNotEqual(run.returncode, 0)
        self.assertIn('R7_SCOPE_QA_OWNER_SIGNED_PREFLIGHT_AND_WORKER_LAUNCH_NOT_FROZEN',
                      run.stderr)

    def test_worker_crash_records_no_go(self):
        _, error, _, evidence = self.run_case('crash')
        self.assertIsNotNone(error)
        row = json.loads((evidence / watchdog.FAIL_NAME).read_text())
        self.assertEqual(row['status'], 'NO_GO')
        self.assertTrue(row['groupAbsent'])

    def test_hang_is_killed_within_combined_budget(self):
        _, error, elapsed, evidence = self.run_case('hang', prep=0.2, clean=0.4)
        self.assertIsNotNone(error)
        self.assertLess(elapsed, 0.8)
        row = json.loads((evidence / watchdog.FAIL_NAME).read_text())
        self.assertEqual(row['status'], 'NO_GO')
        self.assertTrue(row['groupAbsent'])

    def test_malformed_terminal_records_no_go(self):
        _, error, _, evidence = self.run_case('malformed')
        self.assertIsNotNone(error)
        self.assertEqual(json.loads((evidence / watchdog.FAIL_NAME).read_text())['status'], 'NO_GO')

    def test_extra_descendant_prevents_pass_and_is_signalled(self):
        _, error, _, evidence = self.run_case('extra')
        self.assertIsNotNone(error)
        self.assertFalse((evidence / watchdog.PASS_NAME).exists())
        row = json.loads((evidence / watchdog.FAIL_NAME).read_text())
        self.assertEqual(row['status'], 'NO_GO')
        self.assertTrue(row['groupAbsent'])

    def test_charged_byte_budget_is_checked(self):
        _, error, _, evidence = self.run_case('budget', charged=self.cap)
        self.assertIsNotNone(error)
        self.assertIn('budget', str(error))
        self.assertEqual(json.loads((evidence / watchdog.FAIL_NAME).read_text())['status'], 'NO_GO')

    def test_watchdog_survives_launcher_crash_and_cleans_worker(self):
        evidence = self.root / 'evidence-orphan'
        worker_argv = [sys.executable, str(self.worker), 'hang',
                       str(evidence), 'orphan', '0']
        watch_code = (
            'import importlib.util;'
            f's=importlib.util.spec_from_file_location("wd",{str(WATCHDOG_PATH)!r});'
            'm=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
            f'm.supervise({worker_argv!r},{str(self.root)!r},"evidence-orphan",'
            f'"orphan",0.25,0.5,{self.cap})'
        )
        launcher_code = (
            'import os,subprocess,sys;'
            f'p=subprocess.Popen([sys.executable,"-c",{watch_code!r}],'
            'start_new_session=True,stdout=subprocess.DEVNULL,'
            'stderr=subprocess.DEVNULL);'
            'print(p.pid,flush=True);os._exit(9)'
        )
        launcher = subprocess.Popen([sys.executable, '-c', launcher_code],
                                    stdout=subprocess.PIPE, text=True)
        line = launcher.stdout.readline()
        launcher.stdout.close()
        self.assertTrue(line.strip().isdigit())
        watchdog_pid = int(line)
        self.assertGreater(watchdog_pid, 1)
        self.assertEqual(launcher.wait(timeout=1), 9)
        deadline = time.monotonic() + 2
        while not (evidence / watchdog.FAIL_NAME).exists() and time.monotonic() < deadline:
            time.sleep(0.02)
        self.assertTrue((evidence / watchdog.FAIL_NAME).exists())
        row = json.loads((evidence / watchdog.FAIL_NAME).read_text())
        self.assertEqual(row['status'], 'NO_GO')
        self.assertTrue(row['groupAbsent'])
        worker = json.loads((evidence / watchdog.WORKER_NAME).read_text())
        self.assertGreater(worker['workerPid'], 1)
        self.assertEqual(worker['workerPid'], worker['workerPgid'])


if __name__ == '__main__':
    unittest.main()
