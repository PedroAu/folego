#!/usr/bin/env python3
"""Independent synthetic supervisor; owns held spawn, command receipts and terminal."""

import base64
import json
import os
import select
import selectors
import signal
import socket
import stat
import sys
import time
from pathlib import Path

from receipt_fd import ReceiptDir, canonical, sha256
from protocol import CLEANUP_NS, MAX_OUTPUT, PER_COMMAND_NS, TOTAL_NS, exact_commands


MAX_FRAME = 2 * 1024 * 1024


class Channel:
    def __init__(self, sock):
        self.sock = sock
        self.buffer = bytearray()

    def send(self, value):
        data = canonical(value) + b'\n'
        if len(data) > MAX_FRAME:
            raise RuntimeError('control frame too large')
        self.sock.sendall(data)

    def recv(self, deadline_ns, parent_pid):
        while True:
            end = self.buffer.find(b'\n')
            if end >= 0:
                data = bytes(self.buffer[:end])
                del self.buffer[:end + 1]
                value = json.loads(data)
                if canonical(value) != data:
                    raise RuntimeError('noncanonical control frame')
                return value
            if len(self.buffer) > MAX_FRAME:
                raise RuntimeError('control frame too large')
            if time.monotonic_ns() > deadline_ns or not alive(parent_pid):
                raise TimeoutError('control peer/deadline')
            ready, _, _ = select.select([self.sock], [], [], 0.05)
            if ready:
                chunk = self.sock.recv(65536)
                if not chunk:
                    return None
                self.buffer.extend(chunk)


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def group_alive(pgid):
    try:
        os.killpg(pgid, 0)
        return True
    except ProcessLookupError:
        return False


def stop_group(pgid):
    actions = []
    if group_alive(pgid):
        os.killpg(pgid, signal.SIGTERM)
        actions.append('TERM')
        until = time.monotonic() + 1
        while group_alive(pgid) and time.monotonic() < until:
            time.sleep(0.01)
    if group_alive(pgid):
        os.killpg(pgid, signal.SIGKILL)
        actions.append('KILL')
        until = time.monotonic() + 1
        while group_alive(pgid) and time.monotonic() < until:
            time.sleep(0.01)
    return actions, not group_alive(pgid)


def snapshot(roots):
    """Bounded metadata observation; deliberately not a global write-set proof."""
    rows = {}
    if len(roots) > 8:
        raise RuntimeError('watch root cap')
    for value in roots:
        root = Path(value)
        if not root.is_absolute() or root.is_symlink() or not root.is_dir():
            raise RuntimeError('watch root invalid')
        for base, dirs, files in os.walk(root, followlinks=False):
            for name in ['.'] + dirs + files:
                entry = Path(base) if name == '.' else Path(base) / name
                s = entry.lstat()
                if not (stat.S_ISREG(s.st_mode) or stat.S_ISDIR(s.st_mode) or stat.S_ISLNK(s.st_mode)):
                    raise RuntimeError('watched special file')
                rows[str(entry)] = [s.st_dev, s.st_ino, s.st_mode, s.st_size, s.st_mtime_ns,
                                    os.readlink(entry) if stat.S_ISLNK(s.st_mode) else None]
                if len(rows) > 10_000:
                    raise RuntimeError('watch entries cap')
    return rows


def child_spawn(argv, cwd, environment):
    gate_r, gate_w = os.pipe()
    ready_r, ready_w = os.pipe()
    stdout_r, stdout_w = os.pipe()
    stderr_r, stderr_w = os.pipe()
    pid = os.fork()
    if pid == 0:
        try:
            os.close(gate_w); os.close(ready_r)
            os.close(stdout_r); os.close(stderr_r)
            os.setsid()
            os.dup2(stdout_w, 1); os.dup2(stderr_w, 2)
            os.close(stdout_w); os.close(stderr_w)
            os.write(ready_w, b'R')
            os.close(ready_w)
            token = os.read(gate_r, 1)
            os.close(gate_r)
            if token != b'G':
                os._exit(126)
            os.chdir(cwd)
            os.execve(argv[0], argv, environment)
        except BaseException:
            os._exit(127)
    os.close(gate_r); os.close(ready_w)
    os.close(stdout_w); os.close(stderr_w)
    return pid, gate_w, ready_r, stdout_r, stderr_r


def collect(pid, out_fd, err_fd, deadline_ns, parent_pid):
    started = time.monotonic_ns()
    streams = {'stdout': bytearray(), 'stderr': bytearray()}
    selector = selectors.DefaultSelector()
    selector.register(out_fd, selectors.EVENT_READ, 'stdout')
    selector.register(err_fd, selectors.EVENT_READ, 'stderr')
    status = None
    failure = None
    actions = []
    while selector.get_map() or status is None:
        if not alive(parent_pid) and failure is None:
            failure = 'runner process missing'
        if time.monotonic_ns() > deadline_ns and failure is None:
            failure = 'command/global deadline'
        if failure and not actions:
            actions, _ = stop_group(pid)
        for key, _ in selector.select(timeout=0.02):
            chunk = os.read(key.fd, 65536)
            if chunk:
                room = MAX_OUTPUT - len(streams[key.data])
                streams[key.data].extend(chunk[:max(0, room)])
                if len(chunk) > room and failure is None:
                    failure = 'stream byte cap'
            else:
                selector.unregister(key.fd)
                os.close(key.fd)
        if status is None:
            done, candidate = os.waitpid(pid, os.WNOHANG)
            if done:
                status = candidate
        if failure and status is not None and not selector.get_map():
            break
    if status is None:
        _, status = os.waitpid(pid, 0)
    extra_actions, group_quiesced = stop_group(pid)
    actions.extend(extra_actions)
    exit_code = os.waitstatus_to_exitcode(status)
    signal_number = os.WTERMSIG(status) if os.WIFSIGNALED(status) else None
    output = {}
    for name, blob in streams.items():
        try:
            decoded = bytes(blob).decode('utf-8', 'strict')
            utf8 = True
        except UnicodeDecodeError:
            decoded = None
            utf8 = False
        output[name] = {'base64': base64.b64encode(blob).decode('ascii'), 'sha256': sha256(blob),
                        'bytes': len(blob), 'utf8': utf8, 'text': decoded}
    return {'exit': exit_code, 'signal': signal_number, 'durationNs': str(time.monotonic_ns() - started),
            'streams': output, 'supervisorFailure': failure, 'signals': actions,
            'groupQuiesced': group_quiesced}


def serve(control_fd, receipt_fd, directory_identity, armed_identity, runner_pid):
    receipts = ReceiptDir.from_passed_fd(receipt_fd, expected=directory_identity)
    armed, actual_armed_identity = receipts.read('armed.json', expected=armed_identity)
    if armed['schema'] != 'gb-b0b2-source-freeze-armed-v2' or armed['runnerPid'] != runner_pid:
        raise RuntimeError('armed schema/process binding mismatch')
    synthetic = armed['syntheticFixture'] is True
    planned = tuple(tuple(argv) for argv in armed['commandsPlanned'])
    budgets = tuple(armed['perCommandNs'])
    if not synthetic and (planned != exact_commands() or budgets != PER_COMMAND_NS):
        raise RuntimeError('operational command/budget mismatch')
    if not synthetic:
        raise RuntimeError('operational source freeze locked: global write guard and QA absent')
    if synthetic:
        fixture_code = 'import sys;sys.stdout.write("fixture-%02d\\n" % int(sys.argv[1]))'
        fixture = tuple((sys.executable, '-B', '-c', fixture_code, str(i)) for i in range(22))
        if planned != fixture or budgets != PER_COMMAND_NS or armed['watchRoots'] != []:
            raise RuntimeError('synthetic fixture allowlist/budget mismatch')
    if armed['cwd'] != str(Path(armed['cwd']).resolve(strict=True)):
        raise RuntimeError('cwd identity mismatch')
    if len(planned) != len(budgets) or not planned:
        raise RuntimeError('command/budget length mismatch')
    t0 = int(armed['t0MonotonicNs'])
    global_deadline = t0 + int(armed['budgetNs'])
    watched_before = snapshot(armed['watchRoots'])
    control = socket.socket(fileno=control_fd)
    channel = Channel(control)
    start = {'schema': 'gb-b0b2-source-freeze-observer-start-v2',
             'armedIdentity': actual_armed_identity, 'runnerPid': runner_pid,
             'observerPid': os.getpid(), 'watchedEntries': len(watched_before),
             'writeSetCoverage': 'bounded-roots-only; global guard absent'}
    start_identity = receipts.publish('observer-start.json', start)
    channel.send({'kind': 'ready', 'startIdentity': start_identity, 'observerPid': os.getpid()})
    attempted = []
    first_failure = None
    finish_frame = None
    try:
        while len(attempted) < len(planned):
            if not alive(runner_pid) or time.monotonic_ns() > global_deadline:
                first_failure = first_failure or 'runner missing/global deadline before command'
                break
            try:
                frame = channel.recv(global_deadline, runner_pid)
            except TimeoutError:
                first_failure = first_failure or 'runner control deadline'
                break
            if frame is None:
                first_failure = first_failure or 'runner control EOF'
                break
            if frame.get('kind') == 'finish':
                finish_frame = frame
                break
            index = len(attempted)
            if frame != {'kind': 'run', 'index': index}:
                first_failure = 'command control sequence mismatch'
                break
            argv = list(planned[index])
            pid, gate_fd, ready_fd, out_fd, err_fd = child_spawn(argv, armed['cwd'],
                {'PATH': '/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C'})
            try:
                selector = selectors.DefaultSelector()
                selector.register(ready_fd, selectors.EVENT_READ)
                if not selector.select(timeout=2) or os.read(ready_fd, 1) != b'R':
                    first_failure = 'held child did not report ready'
                    os.close(gate_fd)
                    stop_group(pid)
                    os.waitpid(pid, 0)
                    break
                active_identity = receipts.publish(f'active-{index:02d}.json', {
                    'schema': 'gb-b0b2-source-freeze-active-v2', 'index': index,
                    'pid': pid, 'pgid': pid, 'observerPid': os.getpid(),
                    'argvSha256': sha256(canonical(argv)), 'released': False,
                })
                os.write(gate_fd, b'G')
            finally:
                os.close(gate_fd)
                os.close(ready_fd)
            command_deadline = min(global_deadline, time.monotonic_ns() + int(budgets[index]))
            result = collect(pid, out_fd, err_fd, command_deadline, runner_pid)
            result.update({'schema': 'gb-b0b2-source-freeze-command-v2', 'index': index,
                           'argv': argv, 'activeIdentity': active_identity,
                           'released': True, 'observerPid': os.getpid()})
            identity = receipts.publish(f'command-{index:02d}.json', result)
            attempted.append({'index': index, 'identity': identity, 'result': result})
            channel.send({'kind': 'result', 'index': index, 'identity': identity})
            if result['supervisorFailure'] or result['exit'] != 0 or result['signal'] is not None or not result['groupQuiesced']:
                first_failure = 'command failed in supervisor'
                break
        if first_failure is None and finish_frame is None:
            try:
                finish_frame = channel.recv(global_deadline, runner_pid)
            except TimeoutError:
                first_failure = 'runner finish deadline'
        if finish_frame is None and first_failure is None:
            first_failure = 'missing finish frame'
        if finish_frame is not None and finish_frame.get('kind') != 'finish':
            first_failure = first_failure or 'invalid finish frame'
        watched_after = snapshot(armed['watchRoots'])
        changes = sorted(key for key in watched_before.keys() | watched_after.keys()
                         if watched_before.get(key) != watched_after.get(key))
        if changes and first_failure is None:
            first_failure = 'watched root changed'
        if finish_frame is not None:
            count = finish_frame.get('validatedCount')
            if not isinstance(count, int) or count < 0 or count > len(attempted):
                first_failure = first_failure or 'validated count invalid'
            elif count != len(attempted) and not finish_frame.get('firstFailure'):
                first_failure = first_failure or 'unexplained unvalidated command'
        if finish_frame is not None and finish_frame.get('firstFailure') and first_failure is None:
            first_failure = finish_frame['firstFailure']
        terminal = {
            'schema': 'gb-b0b2-source-freeze-terminal-v2', 'phaseId': armed['phaseId'],
            'status': 'EXPLICIT_NO_GO' if first_failure else 'SOURCE_EVIDENCE_FOR_QA',
            'armedIdentity': actual_armed_identity, 'observerStartIdentity': start_identity,
            'runnerPid': runner_pid, 'observerPid': os.getpid(), 't0MonotonicNs': str(t0),
            'elapsedNs': str(time.monotonic_ns() - t0), 'commandsPlanned': armed['commandsPlanned'],
            'attempted': attempted, 'validatedCount': finish_frame.get('validatedCount') if finish_frame else 0,
            'omitted': list(range(len(attempted), len(planned))), 'firstFailure': first_failure,
            'oracle': finish_frame.get('oracle') if finish_frame else None,
            'watchedChanges': changes, 'writeSetCoverage': 'bounded-roots-only; global guard absent',
            'retries': 0, 'clangInvoked': False, 'b0b2Authorized': False,
            'runInput': None, 'committedPass': False,
        }
        terminal_identity = receipts.publish('terminal.json', terminal)
        try:
            channel.send({'kind': 'terminal', 'identity': terminal_identity,
                          'status': terminal['status']})
        except (BrokenPipeError, ConnectionResetError):
            pass
        return 0 if not first_failure else 1
    finally:
        control.close()
        receipts.close()


def main():
    if len(sys.argv) != 6:
        return 2
    control_fd = int(sys.argv[1])
    receipt_fd = int(sys.argv[2])
    directory_identity = json.loads(sys.argv[3])
    armed_identity = json.loads(sys.argv[4])
    runner_pid = int(sys.argv[5])
    return serve(control_fd, receipt_fd, directory_identity, armed_identity, runner_pid)


if __name__ == '__main__':
    raise SystemExit(main())
