#!/usr/bin/env python3
"""Fail-closed source freeze prototype. Only fixed synthetic fixtures execute."""

import base64
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from protocol import (CLEANUP_NS, MAX_OUTPUT, PER_COMMAND_NS, PHASE, ROOT,
                      TOTAL_NS, exact_commands, preflight_documents)
from receipt_fd import ReceiptDir, canonical, sha256


HERE = Path(__file__).resolve().parent
SUPERVISOR = HERE / 'source_freeze_supervisor.py'
FIXTURE_CODE = 'import sys;sys.stdout.write("fixture-%02d\\n" % int(sys.argv[1]))'
FIXTURE_COMMANDS = tuple((sys.executable, '-B', '-c', FIXTURE_CODE, str(i)) for i in range(22))


def _frame(sock, deadline_ns):
    sock.settimeout(max(0.001, (deadline_ns - time.monotonic_ns()) / 1e9))
    data = bytearray()
    while True:
        chunk = sock.recv(1)
        if not chunk:
            raise RuntimeError('control EOF')
        if chunk == b'\n':
            break
        data.extend(chunk)
        if len(data) > 2_000_000:
            raise RuntimeError('control frame cap')
    value = json.loads(data)
    if canonical(value) != data:
        raise RuntimeError('noncanonical control frame')
    return value


def _send(sock, value):
    sock.sendall(canonical(value) + b'\n')


def _verify_stream(stream, expected):
    blob = base64.b64decode(stream['base64'], validate=True)
    if len(blob) > MAX_OUTPUT or len(blob) != stream['bytes'] or sha256(blob) != stream['sha256']:
        raise RuntimeError('stream identity/size mismatch')
    if stream['utf8'] is not True or stream['text'] != blob.decode('utf-8') or blob != expected:
        raise RuntimeError('fixture oracle mismatch')


def _verify_result(receipts, frame, index, observer_pid):
    if frame.get('kind') != 'result' or frame.get('index') != index:
        raise RuntimeError('result sequence mismatch')
    result, identity = receipts.read(f'command-{index:02d}.json', expected=frame['identity'])
    active, active_identity = receipts.read(f'active-{index:02d}.json', expected=result['activeIdentity'])
    if identity != frame['identity'] or result['schema'] != 'gb-b0b2-source-freeze-command-v2':
        raise RuntimeError('result receipt binding mismatch')
    if result['index'] != index or result['argv'] != list(FIXTURE_COMMANDS[index]):
        raise RuntimeError('result command mismatch')
    if result['observerPid'] != observer_pid or active['observerPid'] != observer_pid:
        raise RuntimeError('observer PID mismatch')
    if active['pid'] != active['pgid'] or active['index'] != index or active['released'] is not False:
        raise RuntimeError('active PID/PGID binding mismatch')
    if active['argvSha256'] != sha256(canonical(result['argv'])):
        raise RuntimeError('active argv binding mismatch')
    if result['exit'] != 0 or result['signal'] is not None or result['supervisorFailure']:
        raise RuntimeError('invoked fixture failed')
    if not result['groupQuiesced'] or not result['released'] or int(result['durationNs']) < 0:
        raise RuntimeError('process/clock binding mismatch')
    _verify_stream(result['streams']['stdout'], f'fixture-{index:02d}\n'.encode())
    _verify_stream(result['streams']['stderr'], b'')
    return identity


def run_fixed_synthetic(receipt_parent):
    """Exercise protocol with one built-in, immutable 22-line fixture only."""
    t0 = time.monotonic_ns()
    documents = preflight_documents()
    if len(exact_commands()) != 22 or len(FIXTURE_COMMANDS) != 22:
        raise RuntimeError('plan/fixture count mismatch')
    receipt_parent = Path(receipt_parent).resolve(strict=True)
    attempt_path = receipt_parent / f'fixture-{os.getpid()}-{t0}'
    receipts = ReceiptDir.create(attempt_path)
    armed = {
        'schema': 'gb-b0b2-source-freeze-armed-v2', 'phaseId': PHASE,
        'runnerPid': os.getpid(), 't0MonotonicNs': str(t0), 'budgetNs': str(TOTAL_NS),
        'cleanupNs': str(CLEANUP_NS), 'cwd': str(receipt_parent),
        'commandsPlanned': [list(x) for x in FIXTURE_COMMANDS],
        'operationalCommandsSha256': sha256(canonical(exact_commands())),
        'perCommandNs': list(PER_COMMAND_NS), 'documents': documents,
        'syntheticFixture': True, 'watchRoots': [],
        'authority': 'synthetic-only; operational globally write-locked',
        'writeSetCoverage': 'bounded-roots-only; global guard absent',
    }
    armed_identity = receipts.publish('armed.json', armed)
    parent, child = socket.socketpair()
    process = None
    validated = []
    failure = None
    terminal = None
    try:
        process = subprocess.Popen(
            [sys.executable, '-B', str(SUPERVISOR), str(child.fileno()),
             str(receipts.fd), json.dumps(receipts.identity, separators=(',', ':')),
             json.dumps(armed_identity, separators=(',', ':')), str(os.getpid())],
            pass_fds=(child.fileno(), receipts.fd), close_fds=True,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=None,
            start_new_session=True,
        )
        child.close()
        deadline = t0 + TOTAL_NS
        ready = _frame(parent, deadline)
        if ready.get('kind') != 'ready' or ready.get('observerPid') != process.pid:
            raise RuntimeError('observer handshake/PID mismatch')
        start, _ = receipts.read('observer-start.json', expected=ready['startIdentity'])
        if start['schema'] != 'gb-b0b2-source-freeze-observer-start-v2' or start['runnerPid'] != os.getpid():
            raise RuntimeError('observer-start schema/process mismatch')
        if start['observerPid'] != process.pid or start['armedIdentity'] != armed_identity:
            raise RuntimeError('observer-start armed identity mismatch')
        for index in range(22):
            _send(parent, {'kind': 'run', 'index': index})
            frame = _frame(parent, deadline)
            try:
                validated.append(_verify_result(receipts, frame, index, process.pid))
            except Exception as exc:
                failure = str(exc)
                break
        _send(parent, {'kind': 'finish', 'validatedCount': len(validated),
                       'firstFailure': failure, 'oracle': {'fixtureValidated': len(validated)}})
        frame = _frame(parent, deadline + CLEANUP_NS)
        if frame.get('kind') != 'terminal':
            raise RuntimeError('terminal control frame missing')
        terminal, identity = receipts.read('terminal.json', expected=frame['identity'])
        if terminal['schema'] != 'gb-b0b2-source-freeze-terminal-v2':
            raise RuntimeError('terminal schema mismatch')
        if terminal['armedIdentity'] != armed_identity or terminal['observerPid'] != process.pid:
            raise RuntimeError('terminal process/armed binding mismatch')
        if terminal['runnerPid'] != os.getpid() or terminal['observerStartIdentity'] != ready['startIdentity']:
            raise RuntimeError('terminal runner/start binding mismatch')
        attempted = terminal['attempted']
        if len(attempted) < len(validated) or terminal['omitted'] != list(range(len(attempted), 22)):
            raise RuntimeError('terminal attempted/omitted mismatch')
        for index, row in enumerate(attempted):
            if row['index'] != index:
                raise RuntimeError('terminal attempted index mismatch')
            value, command_identity = receipts.read(f'command-{index:02d}.json', expected=row['identity'])
            if row['result'] != value or command_identity != row['identity']:
                raise RuntimeError('terminal attempted receipt mismatch')
        if terminal['status'] != 'SOURCE_EVIDENCE_FOR_QA' or len(validated) != 22:
            raise RuntimeError('synthetic terminal did not validate all commands')
        if terminal['writeSetCoverage'] != 'bounded-roots-only; global guard absent':
            raise RuntimeError('coverage claim mismatch')
        if terminal['retries'] != 0 or terminal['committedPass'] is not False:
            raise RuntimeError('terminal status claim mismatch')
        process.wait(timeout=max(1, (deadline + CLEANUP_NS - time.monotonic_ns()) / 1e9))
        if process.returncode != 0:
            raise RuntimeError('observer exit mismatch')
        return attempt_path, terminal
    finally:
        parent.close()
        child.close()
        if process is not None and process.poll() is None:
            process.kill()
            process.wait(timeout=5)
        receipts.close()


def main():
    if sys.argv[1:] == ['--operational']:
        print('EXPLICIT_NO_GO: global write-set containment and independent QA absent')
        return 2
    if sys.argv[1:] == ['--synthetic-self-test']:
        with tempfile.TemporaryDirectory(prefix='b0b2-v2-fixture-') as temp:
            path, terminal = run_fixed_synthetic(temp)
            print(json.dumps({'status': terminal['status'], 'attempted': len(terminal['attempted'])}))
            return 0
    print('usage: source_freeze_runner.py --operational|--synthetic-self-test', file=sys.stderr)
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
