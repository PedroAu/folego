import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { connect } from 'node:net';
import { fstatSync, readSync, readdirSync, writeSync } from 'node:fs';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// R3 source revision 2: frozen Python LOCAL_PEERPID wrapper for child/grandchild.

// P1 remains blocked until the exact reviewed host binaries and private output
// are pinned in a new source revision. No CLI or environment override exists.
const FREEZE = Object.freeze({
  nodePath: null, nodeSha256: null, sandboxExecSha256: null, lsofSha256: null,
  pythonPath: '/usr/bin/python3', pythonSha256: null,
  fdWrapperSha256: '587c803d30236096a6d8370f074dc2deb0283844d80fb29cc9542cc2a38039ec',
  outputPath: null, profileSha256: '9fdcca27373dfb4ab85b3bae582c767caa6b8b61d458e9746fe19ff5bc488d9a',
});
const SELF = fileURLToPath(import.meta.url);
const GUARD_DIR = dirname(SELF);
const PROFILE = join(GUARD_DIR, 'g1-webkit-5297.sb');
const FD_WRAPPER = join(GUARD_DIR, 'g1-fd-peer-exec-wrapper.py');
const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
const LSOF = '/usr/sbin/lsof';
const CONTROL_MS = 15_000;
const CLEANUP_MS = 10_000;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const inside = (root, path) => path.startsWith(root + sep);
const denied = code => code === 'EPERM' || code === 'EACCES';

async function recordPreconditionRejection(error) {
  const output = join(GUARD_DIR, `p1-rejected-${Date.now()}-${randomBytes(8).toString('hex')}`);
  await mkdir(output, { mode: 0o700 });
  const code = /^P1_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'P1_PRECONDITION_FAILED';
  const evidence = { kind: 'H5_R3_P1_PRECONDITION_REJECTION', state: 'NO_GO_PRECONDITION',
    firstFailure: { code }, command: { executable: process.execPath, argv: [SELF, '--verify'], cwd: process.cwd() },
    exitCode: 1, browserStarted: false, retries: 0, traceExported: false,
    profileSha256: FREEZE.profileSha256, fdWrapperSha256: FREEZE.fdWrapperSha256,
    recordedAt: new Date().toISOString() };
  await writeFile(join(output, 'rejection.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
}

async function frozenFile(path, expected) {
  if (!isAbsolute(path ?? '') || !hex64(expected)) throw new Error('P1_FREEZE_INCOMPLETE');
  const actual = await realpath(path), info = await stat(actual);
  if (!info.isFile() || (info.mode & 0o022) || ![0, process.getuid()].includes(info.uid)
    || sha256(await readFile(actual)) !== expected) throw new Error('P1_FROZEN_FILE_CHANGED');
  return { path: actual, sha256: expected };
}

async function requireFreeze() {
  if (FREEZE.nodePath !== process.execPath || !inside(GUARD_DIR, FREEZE.outputPath ?? '')
    || FREEZE.outputPath !== resolve(FREEZE.outputPath ?? '')
    || FREEZE.profileSha256 !== '9fdcca27373dfb4ab85b3bae582c767caa6b8b61d458e9746fe19ff5bc488d9a'
    || FREEZE.pythonPath !== '/usr/bin/python3'
    || FREEZE.fdWrapperSha256 !== '587c803d30236096a6d8370f074dc2deb0283844d80fb29cc9542cc2a38039ec') {
    throw new Error('P1_FREEZE_INCOMPLETE');
  }
  const files = {
    profile: await frozenFile(PROFILE, FREEZE.profileSha256),
    sandboxExec: await frozenFile(SANDBOX_EXEC, FREEZE.sandboxExecSha256),
    node: await frozenFile(FREEZE.nodePath, FREEZE.nodeSha256),
    python: await frozenFile(FREEZE.pythonPath, FREEZE.pythonSha256),
    fdWrapper: await frozenFile(FD_WRAPPER, FREEZE.fdWrapperSha256),
    lsof: await frozenFile(LSOF, FREEZE.lsofSha256),
  };
  if (files.profile.path !== PROFILE || files.sandboxExec.path !== SANDBOX_EXEC
    || files.node.path !== FREEZE.nodePath || files.python.path !== FREEZE.pythonPath
    || files.fdWrapper.path !== FD_WRAPPER || files.lsof.path !== LSOF) throw new Error('P1_FROZEN_FILE_CHANGED');
  return files;
}

function portCheck(port) {
  const result = spawnSync(LSOF, ['-nP', `-iTCP:${port}`], { encoding: 'utf8', timeout: 1000 });
  return { port, command: [LSOF, '-nP', `-iTCP:${port}`], exit: result.status,
    free: !result.error && result.status === 1 && !result.stdout.trim() };
}

function auditFds(required) {
  const marker = process.env.FOLEGO_G1_FD_PEER_PROOF ?? '';
  delete process.env.FOLEGO_G1_FD_PEER_PROOF;
  const match = /^(\d+):(\d+):([a-f0-9]{64})$/.exec(marker);
  if (!match || Number(match[1]) !== process.ppid || Number(match[2]) !== process.pid
    || match[3] !== FREEZE.fdWrapperSha256) throw new Error('P1_FD_PEER_UNPROVEN');
  const result = spawnSync(LSOF, ['-nP', '-a', '-p', String(process.pid), '-F', 'ftn'], { encoding: 'utf8', timeout: 1000 });
  if (result.error || result.status !== 0) throw new Error('P1_FD_AUDIT_FAILED');
  const types = new Map(); let current = null;
  for (const line of result.stdout.split('\n')) {
    if (line.startsWith('f')) { current = Number(/^f(\d+)/.exec(line)?.[1]); }
    else if (line.startsWith('t') && Number.isInteger(current)) types.set(current, line.slice(1).toLowerCase());
  }
  const observed = [];
  for (const fd of readdirSync('/dev/fd').map(Number).filter(Number.isInteger)) {
    let info; try { info = fstatSync(fd); } catch { continue; }
    const type = types.get(fd), socket = info.isSocket(), fifo = info.isFIFO();
    if (!type || (fd >= 5 && (socket || /^(ipv4|ipv6|inet)$/.test(type)))
      || (required.includes(fd) && !(socket && type === 'unix'))) {
      throw new Error('P1_FD_AUDIT_FAILED');
    }
    observed.push({ fd, type, socket, fifo });
  }
  if (required.some(fd => !observed.some(item => item.fd === fd))) throw new Error('P1_FD_AUDIT_FAILED');
  return { observed, peerLinked: true, peerPid: process.ppid, wrapperSha256: match[3] };
}

function readLineFd(fd) {
  const bytes = [];
  while (bytes.length <= 1024) {
    const byte = Buffer.alloc(1), count = readSync(fd, byte, 0, 1, null);
    if (!count) throw new Error('P1_CONTROL_PIPE_CLOSED');
    if (byte[0] === 10) return Buffer.from(bytes).toString('utf8');
    bytes.push(byte[0]);
  }
  throw new Error('P1_CONTROL_PIPE_INVALID');
}

function nextLine(iterator, deadline) {
  return new Promise((resolveLine, rejectLine) => {
    const remaining = Math.max(0, deadline - Date.now());
    const timer = setTimeout(() => rejectLine(new Error('P1_CONTROL_TIMEOUT')), remaining);
    iterator.next().then(result => {
      clearTimeout(timer);
      if (result.done) rejectLine(new Error('P1_CONTROL_PIPE_CLOSED'));
      else resolveLine(result.value);
    }, rejectLine);
  });
}

function connectOnce(host, port) {
  return new Promise(done => {
    const socket = connect({ host, port });
    socket.setTimeout(500, () => { socket.destroy(); done('TIMEOUT'); });
    socket.once('connect', () => { socket.destroy(); done('CONNECTED'); });
    socket.once('error', error => done(error.code ?? 'UNKNOWN'));
  });
}

function bindOnce(host, port) {
  return new Promise(done => {
    const server = createServer(socket => socket.destroy());
    server.once('error', error => done(error.code ?? 'UNKNOWN'));
    server.listen(port, host, () => server.close(() => done('BOUND')));
  });
}

async function listen(host, port) {
  const record = { host, port, accepted: 0, server: createServer(socket => { record.accepted += 1; socket.destroy(); }) };
  await new Promise((yes, no) => { record.server.once('error', no); record.server.listen(port, host, () => { record.server.off('error', no); yes(); }); });
  const address = record.server.address();
  if (!address || typeof address === 'string' || address.address !== host || address.port !== port) throw new Error('P1_BIND_CHANGED');
  return record;
}

async function closeListener(record) {
  if (record?.server.listening) await new Promise(done => record.server.close(done));
}

async function grandchild() {
  const fds = auditFds([3, 4]);
  await requireFreeze();
  const phase1 = { connect5298: await connectOnce('127.0.0.1', 5298),
    connectOtherV4: await connectOnce('127.0.0.2', 5297), connectV6: await connectOnce('::1', 5297) };
  process.stdout.write(JSON.stringify({ phase: 1, pid: process.pid, ppid: process.ppid, fds, ...phase1 }) + '\n');
  if (readLineFd(3) !== 'PHASE2') throw new Error('P1_CONTROL_PIPE_INVALID');
  const bind5298 = await bindOnce('127.0.0.1', 5298);
  process.stdout.write(JSON.stringify({ phase: 2, bind5298 }) + '\n');
  if (readLineFd(3) !== 'PHASE3') throw new Error('P1_CONTROL_PIPE_INVALID');
  const bindOtherV4 = await bindOnce('127.0.0.2', 5297);
  const bindV6 = await bindOnce('::1', 5297);
  process.stdout.write(JSON.stringify({ phase: 3, bindOtherV4, bindV6 }) + '\n');
  if (!denied(phase1.connect5298) || !denied(phase1.connectOtherV4)
    || !denied(phase1.connectV6) || !denied(bind5298)
    || !denied(bindOtherV4) || !denied(bindV6)) process.exitCode = 1;
}

async function child() {
  const receipt = JSON.parse(readLineFd(3));
  if (receipt.protocol !== 'folego-h5-r3-p1-v1' || receipt.parentPid !== process.ppid
    || !hex64(receipt.nonce)) throw new Error('P1_SUPERVISOR_REQUIRED');
  const fds = auditFds([3, 4]);
  await requireFreeze();
  const grand = spawn(FREEZE.pythonPath, [FD_WRAPPER, '--parent-pid', String(process.pid),
    '--node', FREEZE.nodePath, '--script', SELF, '--grandchild'],
  { stdio: ['ignore', 'pipe', 'ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '', TMPDIR: process.env.TMPDIR ?? '', LANG: process.env.LANG ?? '' } });
  const grandLines = createInterface({ input: grand.stdout })[Symbol.asyncIterator]();
  const phase1 = { connect5297: await connectOnce('127.0.0.1', 5297),
    connect5298: await connectOnce('127.0.0.1', 5298),
    connectOtherV4: await connectOnce('127.0.0.2', 5297), connectV6: await connectOnce('::1', 5297) };
  const grandPhase1 = JSON.parse(await nextLine(grandLines, receipt.controlDeadline));
  writeSync(4, JSON.stringify({ phase: 1, pid: process.pid, ppid: process.ppid, grandPid: grand.pid, fds, ...phase1, grandPhase1 }) + '\n');
  if (readLineFd(3) !== 'PHASE2') throw new Error('P1_CONTROL_PIPE_INVALID');
  grand.stdio[3].write('PHASE2\n');
  const bind5298 = await bindOnce('127.0.0.1', 5298);
  const bind5297 = await bindOnce('127.0.0.1', 5297);
  const grandPhase2 = JSON.parse(await nextLine(grandLines, receipt.controlDeadline));
  writeSync(4, JSON.stringify({ phase: 2, bind5298, bind5297, grandPhase2 }) + '\n');
  if (readLineFd(3) !== 'PHASE3') throw new Error('P1_CONTROL_PIPE_INVALID');
  grand.stdio[3].end('PHASE3\n');
  const bindOtherV4 = await bindOnce('127.0.0.2', 5297);
  const bindV6 = await bindOnce('::1', 5297);
  const grandPhase3 = JSON.parse(await nextLine(grandLines, receipt.controlDeadline));
  const grandExit = grand.exitCode !== null || grand.signalCode !== null
    ? { code: grand.exitCode, signal: grand.signalCode }
    : await new Promise(done => grand.once('exit', (code, signal) => done({ code, signal })));
  writeSync(4, JSON.stringify({ phase: 3, bindOtherV4, bindV6, grandPhase3, grandExit }) + '\n');
  if (phase1.connect5297 !== 'CONNECTED' || !denied(phase1.connect5298)
    || !denied(phase1.connectOtherV4) || !denied(phase1.connectV6)
    || !denied(bind5298) || bind5297 !== 'BOUND' || !denied(bindOtherV4)
    || !denied(bindV6) || grandExit.code !== 0) process.exitCode = 1;
}

async function supervise() {
  const startedAt = new Date().toISOString();
  const filesBefore = await requireFreeze();
  const portsBefore = [portCheck(5297), portCheck(5298)];
  if (portsBefore.some(item => !item.free)) throw new Error('P1_PORT_OCCUPIED_OR_UNKNOWN');
  await mkdir(FREEZE.outputPath, { mode: 0o700 });
  const listeners = [], signals = [];
  const seenDescendants = new Set();
  let childProcess = null, timedOut = false, phase1 = null, phase2 = null, phase3 = null, childExit = null;
  const deadline = Date.now() + CONTROL_MS, overallDeadline = deadline + CLEANUP_MS;
  const stop = signal => {
    if (!childProcess?.pid) return;
    for (const pid of [-childProcess.pid, ...seenDescendants]) {
      try { process.kill(pid, signal); signals.push({ signal, pid, delivered: true }); }
      catch { signals.push({ signal, pid, delivered: false }); }
    }
  };
  const controlTimer = setTimeout(() => { timedOut = true; stop('SIGTERM'); }, CONTROL_MS);
  const cleanupTimer = setTimeout(() => { timedOut = true; stop('SIGKILL'); }, CONTROL_MS + CLEANUP_MS);
  let firstFailure = null;
  try {
    listeners.push(await listen('127.0.0.1', 5297));
    listeners.push(await listen('127.0.0.1', 5298));
    listeners.push(await listen('127.0.0.2', 5297));
    listeners.push(await listen('::1', 5297));
    const childArgs = ['-f', PROFILE, FREEZE.pythonPath, FD_WRAPPER, '--parent-pid', String(process.pid),
      '--node', FREEZE.nodePath, '--script', SELF, '--child'];
    childProcess = spawn(SANDBOX_EXEC, childArgs, {
      detached: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '', TMPDIR: process.env.TMPDIR ?? '', LANG: process.env.LANG ?? '' },
    });
    const lines = createInterface({ input: childProcess.stdio[4] })[Symbol.asyncIterator]();
    childProcess.stdio[3].write(JSON.stringify({ protocol: 'folego-h5-r3-p1-v1', parentPid: process.pid,
      nonce: randomBytes(32).toString('hex'), controlDeadline: deadline }) + '\n');
    phase1 = JSON.parse(await nextLine(lines, deadline));
    if (Number.isSafeInteger(phase1.grandPid) && phase1.grandPid > 0) seenDescendants.add(phase1.grandPid);
    if (phase1.phase !== 1 || phase1.ppid !== process.pid || phase1.grandPhase1?.ppid !== phase1.pid
      || phase1.connect5297 !== 'CONNECTED' || !denied(phase1.connect5298)
      || !denied(phase1.connectOtherV4) || !denied(phase1.connectV6)
      || !denied(phase1.grandPhase1.connect5298) || !denied(phase1.grandPhase1.connectOtherV4)
      || !denied(phase1.grandPhase1.connectV6)) throw new Error('P1_NEGATIVE_CONNECT_FAILED');
    if (listeners[0].accepted !== 1 || listeners[1].accepted !== 0
      || listeners[2].accepted !== 0 || listeners[3].accepted !== 0) throw new Error('P1_NEGATIVE_ACCEPTED');
    await closeListener(listeners[0]);
    await closeListener(listeners[1]);
    childProcess.stdio[3].end('PHASE2\n');
    phase2 = JSON.parse(await nextLine(lines, deadline));
    if (phase2.phase !== 2 || !denied(phase2.bind5298) || phase2.bind5297 !== 'BOUND'
      || !denied(phase2.grandPhase2?.bind5298)) throw new Error('P1_BIND_POLICY_FAILED');
    await closeListener(listeners[2]);
    await closeListener(listeners[3]);
    childProcess.stdio[3].end('PHASE3\n');
    phase3 = JSON.parse(await nextLine(lines, deadline));
    if (phase3.phase !== 3 || !denied(phase3.bindOtherV4) || !denied(phase3.bindV6)
      || !denied(phase3.grandPhase3?.bindOtherV4) || !denied(phase3.grandPhase3?.bindV6)
      || phase3.grandExit?.code !== 0) throw new Error('P1_ADDRESS_BIND_POLICY_FAILED');
    childExit = childProcess.exitCode !== null || childProcess.signalCode !== null
      ? { code: childProcess.exitCode, signal: childProcess.signalCode }
      : await new Promise(done => childProcess.once('exit', (code, signal) => done({ code, signal })));
    if (childExit.code !== 0) throw new Error('P1_CHILD_FAILED');
  } catch (error) { firstFailure = { code: /^P1_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'P1_CONTROL_FAILED' }; }
  finally {
    clearTimeout(controlTimer);
    stop('SIGTERM');
    for (const record of listeners) { try { await closeListener(record); } catch { firstFailure ??= { code: 'P1_LISTENER_CLEANUP_FAILED' }; } }
    const cleanupDeadline = Math.min(Date.now() + CLEANUP_MS, overallDeadline);
    while (childProcess?.pid && Date.now() < cleanupDeadline) {
      let groupAlive = false;
      try { process.kill(-childProcess.pid, 0); groupAlive = true; } catch { groupAlive = false; }
      const descendantAlive = [...seenDescendants].some(pid => { try { process.kill(pid, 0); return true; } catch { return false; } });
      if (!groupAlive && !descendantAlive) break;
      stop('SIGKILL');
      await new Promise(done => setTimeout(done, 100));
    }
    clearTimeout(cleanupTimer);
    let groupGone = true;
    try { if (childProcess?.pid) process.kill(-childProcess.pid, 0); groupGone = !childProcess?.pid; } catch { groupGone = true; }
    const portsAfter = [portCheck(5297), portCheck(5298)];
    const descendantsGone = [...seenDescendants].every(pid => { try { process.kill(pid, 0); return false; } catch { return true; } });
    const cleanupComplete = groupGone && descendantsGone && portsAfter.every(item => item.free);
    const negativeAcceptCount = listeners.slice(1).reduce((sum, record) => sum + record.accepted, 0);
    if (!cleanupComplete || negativeAcceptCount !== 0 || timedOut) firstFailure ??= { code: 'P1_CLEANUP_OR_TIMEOUT_FAILED' };
    if (!phase1?.fds?.peerLinked || !phase1?.grandPhase1?.fds?.peerLinked) firstFailure ??= { code: 'P1_FD_PEER_UNPROVEN' };
    let filesAfter = null;
    try { filesAfter = await requireFreeze(); } catch { firstFailure ??= { code: 'P1_FROZEN_FILE_CHANGED' }; }
    const addressSpecificity = Boolean(phase1 && phase3 && denied(phase1.connectOtherV4)
      && denied(phase1.connectV6) && denied(phase1.grandPhase1?.connectOtherV4)
      && denied(phase1.grandPhase1?.connectV6) && denied(phase3.bindOtherV4)
      && denied(phase3.bindV6) && denied(phase3.grandPhase3?.bindOtherV4)
      && denied(phase3.grandPhase3?.bindV6));
    if (!addressSpecificity) firstFailure ??= { code: 'P1_ADDRESS_SPECIFICITY_UNPROVEN' };
    const receipt = { kind: 'H5_R3_P1_POLICY_RECEIPT', state: firstFailure ? 'HARNESS_OR_INFRA_FAIL' : 'PASS_LOCAL_POLICY',
      firstFailure, startedAt, finishedAt: new Date().toISOString(), command: { executable: SANDBOX_EXEC,
        argv: ['-f', PROFILE, FREEZE.pythonPath, FD_WRAPPER, '--parent-pid', String(process.pid),
          '--node', FREEZE.nodePath, '--script', SELF, '--child'], cwd: process.cwd() },
      profileSha256: FREEZE.profileSha256, allowedPort: 5297, addressSpecificity,
      negativeAcceptCount, cleanupComplete, timedOut, zeroRetry: true, filesBefore, filesAfter,
      fdPeerProven: phase1?.fds?.peerLinked === true && phase1?.grandPhase1?.fds?.peerLinked === true,
      parentPid: process.pid, childPid: childProcess?.pid ?? null, descendantPids: [...seenDescendants],
      descendantsGone, phase1, phase2, phase3, childExit, portsBefore, portsAfter,
      accepted: listeners.map(({ host, port, accepted }) => ({ host, port, accepted })), signals };
    await writeFile(join(FREEZE.outputPath, 'p1-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    process.exitCode = firstFailure ? 1 : 0;
  }
}

const args = process.argv.slice(2);
if (resolve(process.argv[1] ?? '') === SELF) {
  if (args.length === 1 && args[0] === '--verify') supervise().catch(async error => {
    try { await recordPreconditionRejection(error); } catch { /* Preserve fail-closed exit if evidence storage fails. */ }
    process.stderr.write('P1_PRECONDITION_REJECTED\n'); process.exitCode = 1;
  });
  else if (args.length === 1 && args[0] === '--child') child().catch(() => { process.stderr.write('P1_CHILD_FAILED\n'); process.exitCode = 1; });
  else if (args.length === 1 && args[0] === '--grandchild') grandchild().catch(() => { process.stderr.write('P1_GRANDCHILD_FAILED\n'); process.exitCode = 1; });
  else { process.stderr.write('P1_ARGUMENT_INVALID\n'); process.exitCode = 2; }
}
