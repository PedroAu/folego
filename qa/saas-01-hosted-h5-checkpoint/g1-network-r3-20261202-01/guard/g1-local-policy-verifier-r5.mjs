import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { connect } from 'node:net';
import { fstatSync, readSync, readdirSync, writeFileSync, writeSync } from 'node:fs';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FD_PROTOCOL, expectedAttestation, frameBytes, frameReader, sha256 as protocolSha256,
  validateAttestation } from './g1-fd-peer-protocol-r4.mjs';
import { preSpawnLinkUnchanged, requirePreSpawnLink } from './g1-pre-spawn-link-r5.mjs';

// R5 policy source: external pre-spawn authority links to the operational receipt.

// P1 remains blocked until the exact reviewed host binaries and private output
// are pinned in a new source revision. No CLI or environment override exists.
const FREEZE = Object.freeze({
  nodePath: null, nodeSha256: null, sandboxExecSha256: null, lsofSha256: null,
  pythonPath: '/usr/bin/python3', pythonSha256: null,
  fdWrapperSha256: '4039bc68d5abb3444cc4689c9f6b65d5f4be1959d323f338727aba1348e0c07f',
  fdProtocolSha256: '2430b894912ac8e2c69b79a445fad829f176fd7ea59fabbef1117bb77e889260',
  pythonClosurePath: null, pythonClosureSha256: null,
  planSha256: 'd6088564ff694c76ef281eec2c73d3f554b00593b6fb429ab1c1619ff8d83f04',
  outputPath: null, profileSha256: '9fdcca27373dfb4ab85b3bae582c767caa6b8b61d458e9746fe19ff5bc488d9a',
  preSpawnPath: null, preSpawnSha256: null, decisionSha256: null,
  executorSha256: null, preSpawnLinkSourceSha256: null,
});
const SELF = fileURLToPath(import.meta.url);
const GUARD_DIR = dirname(SELF);
const PROFILE = join(GUARD_DIR, 'g1-webkit-5297.sb');
const FD_WRAPPER = join(GUARD_DIR, 'g1-fd-peer-exec-wrapper-r4.py');
const FD_PROTOCOL_SOURCE = join(GUARD_DIR, 'g1-fd-peer-protocol-r4.mjs');
const PYTHON_CLOSURE = join(GUARD_DIR, 'g1-python-closure-r4.json');
const PYTHON_ROOTS = [
  '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework',
  '/System/Library/Frameworks/Python.framework', '/usr/lib/python3', '/Library/Apple/usr/lib/python3',
];
const PLAN = join(GUARD_DIR, '../../../SAAS-01-AC10-H5-G1-NETWORK-RECOVERY-PLAN-R4-2026-12-02.md');
const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
const LSOF = '/usr/sbin/lsof';
const CONTROL_MS = 15_000;
const CLEANUP_MS = 10_000;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const inside = (root, path) => path.startsWith(root + sep);
const closureEntryAllowed = path => isAbsolute(path ?? '') && path === resolve(path)
  && !/(^|\/)(gate[-_ ]?b|auth|authorization)(\/|$)/i.test(path)
  && PYTHON_ROOTS.some(root => path === root || inside(root, path));
const denied = code => code === 'EPERM' || code === 'EACCES';

async function recordPreconditionRejection(error) {
  const output = join(GUARD_DIR, `p1-rejected-${Date.now()}-${randomBytes(8).toString('hex')}`);
  await mkdir(output, { mode: 0o700 });
  const code = /^P1_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'P1_PRECONDITION_FAILED';
  const evidence = { kind: 'H5_R4_P1_PRECONDITION_REJECTION', state: 'NO_GO_PRECONDITION',
    firstFailure: { code }, command: { executable: process.execPath, argv: [SELF, '--verify'], cwd: process.cwd() },
    exitCode: 1, browserStarted: false, retries: 0, traceExported: false,
    profileSha256: FREEZE.profileSha256, fdWrapperSha256: FREEZE.fdWrapperSha256,
    fdProtocolSha256: FREEZE.fdProtocolSha256, sandboxExecSha256: FREEZE.sandboxExecSha256,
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

async function verifyPythonClosure() {
  if (FREEZE.pythonClosurePath !== PYTHON_CLOSURE || await realpath(PYTHON_CLOSURE) !== PYTHON_CLOSURE) throw new Error('P1_FREEZE_INCOMPLETE');
  const closure = await frozenFile(FREEZE.pythonClosurePath, FREEZE.pythonClosureSha256);
  const manifest = JSON.parse(await readFile(closure.path, 'utf8'));
  if (manifest.kind !== 'H5_R4_PYTHON_CLOSURE' || !Array.isArray(manifest.files)
    || manifest.files.length === 0 || !Array.isArray(manifest.modules)
    || manifest.modules.join(',') !== 'hashlib,json,os,socket,stat,struct,sys') throw new Error('P1_FREEZE_INCOMPLETE');
  for (const entry of manifest.files) {
    if (!closureEntryAllowed(entry.path) || !closureEntryAllowed(await realpath(entry.path))) throw new Error('P1_FROZEN_FILE_CHANGED');
    await frozenFile(entry.path, entry.sha256);
    if (!Number.isSafeInteger(entry.size) || (await stat(entry.path)).size !== entry.size) throw new Error('P1_FROZEN_FILE_CHANGED');
  }
  return closure;
}

async function requireFreeze() {
  if (FREEZE.nodePath !== process.execPath || !inside(GUARD_DIR, FREEZE.outputPath ?? '')
    || FREEZE.outputPath !== resolve(FREEZE.outputPath ?? '')
    || FREEZE.profileSha256 !== '9fdcca27373dfb4ab85b3bae582c767caa6b8b61d458e9746fe19ff5bc488d9a'
    || FREEZE.pythonPath !== '/usr/bin/python3'
    || FREEZE.fdWrapperSha256 !== '4039bc68d5abb3444cc4689c9f6b65d5f4be1959d323f338727aba1348e0c07f'
    || FREEZE.fdProtocolSha256 !== '2430b894912ac8e2c69b79a445fad829f176fd7ea59fabbef1117bb77e889260'
    || FREEZE.planSha256 !== 'd6088564ff694c76ef281eec2c73d3f554b00593b6fb429ab1c1619ff8d83f04') {
    throw new Error('P1_FREEZE_INCOMPLETE');
  }
  const files = {
    profile: await frozenFile(PROFILE, FREEZE.profileSha256),
    sandboxExec: await frozenFile(SANDBOX_EXEC, FREEZE.sandboxExecSha256),
    node: await frozenFile(FREEZE.nodePath, FREEZE.nodeSha256),
    python: await frozenFile(FREEZE.pythonPath, FREEZE.pythonSha256),
    fdWrapper: await frozenFile(FD_WRAPPER, FREEZE.fdWrapperSha256),
    fdProtocol: await frozenFile(FD_PROTOCOL_SOURCE, FREEZE.fdProtocolSha256),
    pythonClosure: await verifyPythonClosure(),
    plan: await frozenFile(PLAN, FREEZE.planSha256),
    lsof: await frozenFile(LSOF, FREEZE.lsofSha256),
  };
  if (files.profile.path !== PROFILE || files.sandboxExec.path !== SANDBOX_EXEC
    || files.node.path !== FREEZE.nodePath || files.python.path !== FREEZE.pythonPath
    || files.fdWrapper.path !== FD_WRAPPER || files.fdProtocol.path !== FD_PROTOCOL_SOURCE
    || files.plan.path !== PLAN || files.lsof.path !== LSOF) throw new Error('P1_FROZEN_FILE_CHANGED');
  return files;
}

function portCheck(port) {
  const result = spawnSync(LSOF, ['-nP', `-iTCP:${port}`], { encoding: 'utf8', timeout: 1000 });
  return { port, command: [LSOF, '-nP', `-iTCP:${port}`], exit: result.status,
    free: !result.error && result.status === 1 && !result.stdout.trim() };
}

function auditFds(required, receipt) {
  const expectedDigest = protocolSha256(frameBytes(expectedAttestation(process.pid, process.ppid, FREEZE.fdWrapperSha256)));
  if (Object.keys(receipt).sort().join(',') !== 'controlDeadline,fdPeerAttestationDigest,nonce,parentPid,protocol'
    || receipt.protocol !== FD_PROTOCOL || receipt.parentPid !== process.ppid
    || receipt.fdPeerAttestationDigest !== expectedDigest || !hex64(receipt.nonce)) throw new Error('P1_FD_PEER_UNPROVEN');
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
    if (!type || (fd <= 2 && socket) || (fd >= 5 && (socket || /^(ipv4|ipv6|inet)$/.test(type)))
      || (required.includes(fd) && !(socket && type === 'unix'))) {
      throw new Error('P1_FD_AUDIT_FAILED');
    }
    observed.push({ fd, type, socket, fifo });
  }
  if (required.some(fd => !observed.some(item => item.fd === fd))) throw new Error('P1_FD_AUDIT_FAILED');
  return { observed, peerLinked: true, peerPid: process.ppid,
    fdPeerAttestationDigest: expectedDigest, wrapperSha256: FREEZE.fdWrapperSha256 };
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
    }, error => { clearTimeout(timer); rejectLine(error); });
  });
}

function exitBefore(exitPromise, deadline, timeoutSignal) {
  return new Promise(done => {
    const timer = setTimeout(() => done({ code: null, signal: timeoutSignal }),
      Math.max(0, deadline - Date.now()));
    exitPromise.then(result => { clearTimeout(timer); done(result); });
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
  const record = { host, port, accepted: 0, sockets: new Set(), server: createServer(socket => {
    record.accepted += 1; record.sockets.add(socket);
    socket.once('close', () => record.sockets.delete(socket)); socket.destroy();
  }) };
  await new Promise((yes, no) => { record.server.once('error', no); record.server.listen(port, host, () => { record.server.off('error', no); yes(); }); });
  const address = record.server.address();
  if (!address || typeof address === 'string' || address.address !== host || address.port !== port) throw new Error('P1_BIND_CHANGED');
  return record;
}

async function closeListener(record, deadline = Date.now() + 1_000) {
  if (!record?.server.listening) return;
  for (const socket of record.sockets) socket.destroy();
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('P1_LISTENER_CLEANUP_FAILED')),
      Math.max(0, deadline - Date.now()));
    record.server.close(() => { clearTimeout(timer); done(); });
  });
}

async function grandchild() {
  const receipt = JSON.parse(readLineFd(3));
  const fds = auditFds([3, 4], receipt);
  if (!Number.isSafeInteger(receipt.controlDeadline) || Date.now() >= receipt.controlDeadline) throw new Error('P1_CONTROL_TIMEOUT');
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
  const fds = auditFds([3, 4], receipt);
  if (!Number.isSafeInteger(receipt.controlDeadline) || Date.now() >= receipt.controlDeadline) throw new Error('P1_CONTROL_TIMEOUT');
  await requireFreeze();
  const grand = spawn(FREEZE.pythonPath, ['-I', '-S', FD_WRAPPER,
    '--parent-pid', String(process.pid), '--exec-node', FREEZE.nodePath, SELF, '--grandchild'],
  { stdio: ['ignore', 'pipe', 'ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '', TMPDIR: process.env.TMPDIR ?? '', LANG: process.env.LANG ?? '' } });
  const grandExitPromise = new Promise(done => { grand.once('exit', (code, signal) => done({ code, signal }));
    grand.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' })); });
  const grandFrames = frameReader(grand.stdio[4], 1);
  const grandAttestation = validateAttestation(await grandFrames.next(Math.min(receipt.controlDeadline, Date.now() + 2_000)),
    grand.pid, process.pid, FREEZE.fdWrapperSha256);
  grand.stdio[3].write(JSON.stringify({ protocol: FD_PROTOCOL, parentPid: process.pid,
    nonce: randomBytes(32).toString('hex'), controlDeadline: receipt.controlDeadline,
    fdPeerAttestationDigest: grandAttestation.digest }) + '\n');
  const grandLines = createInterface({ input: grand.stdout })[Symbol.asyncIterator]();
  const phase1 = { connect5297: await connectOnce('127.0.0.1', 5297),
    connect5298: await connectOnce('127.0.0.1', 5298),
    connectOtherV4: await connectOnce('127.0.0.2', 5297), connectV6: await connectOnce('::1', 5297) };
  const grandPhase1 = JSON.parse(await nextLine(grandLines, receipt.controlDeadline));
  writeSync(4, JSON.stringify({ phase: 1, pid: process.pid, ppid: process.ppid, grandPid: grand.pid,
    fds, grandAttestation, ...phase1, grandPhase1 }) + '\n');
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
  const grandExit = await exitBefore(grandExitPromise, receipt.controlDeadline, 'GRANDCHILD_DEADLINE');
  if (grandExit.signal === 'GRANDCHILD_DEADLINE') { try { grand.kill('SIGKILL'); } catch { /* Already exited. */ } }
  writeSync(4, JSON.stringify({ phase: 3, bindOtherV4, bindV6, grandPhase3, grandExit,
    grandFdFrameStatus: grandFrames.status() }) + '\n');
  if (phase1.connect5297 !== 'CONNECTED' || !denied(phase1.connect5298)
    || !denied(phase1.connectOtherV4) || !denied(phase1.connectV6)
    || !denied(bind5298) || bind5297 !== 'BOUND' || !denied(bindOtherV4)
    || !denied(bindV6) || grandExit.code !== 0) process.exitCode = 1;
}

async function supervise() {
  const startedAt = new Date().toISOString();
  const preSpawnLink = await requirePreSpawnLink({ gate: 'P1', path: FREEZE.preSpawnPath,
    expectedSha256: FREEZE.preSpawnSha256, decisionSha256: FREEZE.decisionSha256,
    executorSha256: FREEZE.executorSha256, outputPath: FREEZE.outputPath,
    supervisorPath: SELF });
  await frozenFile(join(GUARD_DIR, 'g1-pre-spawn-link-r5.mjs'), FREEZE.preSpawnLinkSourceSha256);
  const filesBefore = await requireFreeze();
  const portsBefore = [portCheck(5297), portCheck(5298)];
  if (portsBefore.some(item => !item.free)) throw new Error('P1_PORT_OCCUPIED_OR_UNKNOWN');
  await mkdir(FREEZE.outputPath, { mode: 0o700 });
  const listeners = [], signals = [];
  const seenDescendants = new Set();
  let childProcess = null, timedOut = false, phase1 = null, phase2 = null, phase3 = null, childExit = null;
  let fdAttestation = null, fdFrames = null;
  const deadline = Date.now() + CONTROL_MS, overallDeadline = deadline + CLEANUP_MS;
  const stop = signal => {
    if (!childProcess?.pid) return;
    for (const pid of [-childProcess.pid, ...seenDescendants]) {
      try { process.kill(pid, signal); signals.push({ signal, pid, delivered: true }); }
      catch { signals.push({ signal, pid, delivered: false }); }
    }
  };
  const controlTimer = setTimeout(() => { timedOut = true; stop('SIGTERM'); }, CONTROL_MS);
  const cleanupTimer = setTimeout(() => {
    timedOut = true; stop('SIGKILL');
    try { writeFileSync(join(FREEZE.outputPath, 'hard-deadline.json'), JSON.stringify({ kind: 'H5_R4_P1_HARD_DEADLINE',
      firstFailure: { code: 'P1_CLEANUP_OR_TIMEOUT_FAILED' }, parentPid: process.pid,
      childPid: childProcess?.pid ?? null, deadline, overallDeadline, signals }) + '\n', { mode: 0o600, flag: 'wx' }); }
    catch { /* Failure remains NO-GO even if storage fails. */ }
    process.exit(1);
  }, CONTROL_MS + CLEANUP_MS);
  let firstFailure = null;
  try {
    listeners.push(await listen('127.0.0.1', 5297));
    listeners.push(await listen('127.0.0.1', 5298));
    listeners.push(await listen('127.0.0.2', 5297));
    listeners.push(await listen('::1', 5297));
    const childArgs = ['-f', PROFILE, FREEZE.pythonPath, '-I', '-S', FD_WRAPPER,
      '--parent-pid', String(process.pid), '--exec-node', FREEZE.nodePath, SELF, '--child'];
    childProcess = spawn(SANDBOX_EXEC, childArgs, {
      detached: true, shell: false, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '', TMPDIR: process.env.TMPDIR ?? '', LANG: process.env.LANG ?? '' },
    });
    const childExitPromise = new Promise(done => { childProcess.once('exit', (code, signal) => done({ code, signal }));
      childProcess.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' })); });
    fdFrames = frameReader(childProcess.stdio[4], 4, 4096);
    fdAttestation = validateAttestation(await fdFrames.next(Math.min(deadline, Date.now() + 2_000)),
      childProcess.pid, process.pid, FREEZE.fdWrapperSha256);
    childProcess.stdio[3].write(JSON.stringify({ protocol: FD_PROTOCOL, parentPid: process.pid,
      nonce: randomBytes(32).toString('hex'), controlDeadline: deadline,
      fdPeerAttestationDigest: fdAttestation.digest }) + '\n');
    phase1 = JSON.parse(await fdFrames.next(deadline));
    if (Number.isSafeInteger(phase1.grandPid) && phase1.grandPid > 0) seenDescendants.add(phase1.grandPid);
    if (phase1.phase !== 1 || phase1.ppid !== process.pid || phase1.grandPhase1?.ppid !== phase1.pid
      || phase1.grandAttestation?.pid !== phase1.grandPid
      || phase1.grandAttestation?.parentPid !== phase1.pid
      || phase1.grandPhase1?.fds?.fdPeerAttestationDigest !== phase1.grandAttestation?.digest
      || phase1.connect5297 !== 'CONNECTED' || !denied(phase1.connect5298)
      || !denied(phase1.connectOtherV4) || !denied(phase1.connectV6)
      || !denied(phase1.grandPhase1.connect5298) || !denied(phase1.grandPhase1.connectOtherV4)
      || !denied(phase1.grandPhase1.connectV6)) throw new Error('P1_NEGATIVE_CONNECT_FAILED');
    if (listeners[0].accepted !== 1 || listeners[1].accepted !== 0
      || listeners[2].accepted !== 0 || listeners[3].accepted !== 0) throw new Error('P1_NEGATIVE_ACCEPTED');
    await closeListener(listeners[0]);
    await closeListener(listeners[1]);
    childProcess.stdio[3].write('PHASE2\n');
    phase2 = JSON.parse(await fdFrames.next(deadline));
    if (phase2.phase !== 2 || !denied(phase2.bind5298) || phase2.bind5297 !== 'BOUND'
      || !denied(phase2.grandPhase2?.bind5298)) throw new Error('P1_BIND_POLICY_FAILED');
    await closeListener(listeners[2]);
    await closeListener(listeners[3]);
    childProcess.stdio[3].end('PHASE3\n');
    phase3 = JSON.parse(await fdFrames.next(deadline));
    if (phase3.phase !== 3 || !denied(phase3.bindOtherV4) || !denied(phase3.bindV6)
      || !denied(phase3.grandPhase3?.bindOtherV4) || !denied(phase3.grandPhase3?.bindV6)
      || phase3.grandExit?.code !== 0 || phase3.grandFdFrameStatus?.count !== 1
      || phase3.grandFdFrameStatus?.failed || phase3.grandFdFrameStatus?.pendingBytes !== 0) {
      throw new Error('P1_ADDRESS_BIND_POLICY_FAILED');
    }
    childExit = await exitBefore(childExitPromise, deadline, 'CHILD_DEADLINE');
    if (childExit.signal === 'CHILD_DEADLINE') { stop('SIGTERM'); throw new Error('P1_CONTROL_TIMEOUT'); }
    if (childExit.code !== 0) throw new Error('P1_CHILD_FAILED');
  } catch (error) { firstFailure = { code: /^P1_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'P1_CONTROL_FAILED' }; }
  finally {
    clearTimeout(controlTimer);
    stop('SIGTERM');
    for (const record of listeners) { try { await closeListener(record, overallDeadline); } catch { firstFailure ??= { code: 'P1_LISTENER_CLEANUP_FAILED' }; } }
    const cleanupDeadline = Math.min(Date.now() + CLEANUP_MS, overallDeadline);
    while (childProcess?.pid && Date.now() < cleanupDeadline) {
      let groupAlive = false;
      try { process.kill(-childProcess.pid, 0); groupAlive = true; } catch { groupAlive = false; }
      const descendantAlive = [...seenDescendants].some(pid => { try { process.kill(pid, 0); return true; } catch { return false; } });
      if (!groupAlive && !descendantAlive) break;
      stop('SIGKILL');
      await new Promise(done => setTimeout(done, 100));
    }
    let groupGone = true;
    try { if (childProcess?.pid) process.kill(-childProcess.pid, 0); groupGone = !childProcess?.pid; } catch { groupGone = true; }
    const portsAfter = [portCheck(5297), portCheck(5298)];
    const descendantsGone = [...seenDescendants].every(pid => { try { process.kill(pid, 0); return false; } catch { return true; } });
    const cleanupComplete = groupGone && descendantsGone && portsAfter.every(item => item.free);
    const negativeAcceptCount = listeners.slice(1).reduce((sum, record) => sum + record.accepted, 0);
    if (!cleanupComplete || negativeAcceptCount !== 0 || timedOut) firstFailure ??= { code: 'P1_CLEANUP_OR_TIMEOUT_FAILED' };
    if (!phase1?.fds?.peerLinked || !phase1?.grandPhase1?.fds?.peerLinked) firstFailure ??= { code: 'P1_FD_PEER_UNPROVEN' };
    const fdFrameStatus = fdFrames?.status() ?? null;
    if (!fdAttestation || fdFrameStatus?.count !== 4 || fdFrameStatus.failed
      || fdFrameStatus.pendingBytes !== 0 || !childProcess?.stdio[4]?.readableEnded) {
      firstFailure ??= { code: 'P1_FD_FRAME_INVALID' };
    }
    let filesAfter = null;
    try { filesAfter = await requireFreeze(); } catch { firstFailure ??= { code: 'P1_FROZEN_FILE_CHANGED' }; }
    try { if (!await preSpawnLinkUnchanged(preSpawnLink)) firstFailure ??= { code: 'P1_PRE_SPAWN_CHANGED' }; }
    catch { firstFailure ??= { code: 'P1_PRE_SPAWN_CHANGED' }; }
    const addressSpecificity = Boolean(phase1 && phase3 && denied(phase1.connectOtherV4)
      && denied(phase1.connectV6) && denied(phase1.grandPhase1?.connectOtherV4)
      && denied(phase1.grandPhase1?.connectV6) && denied(phase3.bindOtherV4)
      && denied(phase3.bindV6) && denied(phase3.grandPhase3?.bindOtherV4)
      && denied(phase3.grandPhase3?.bindV6));
    if (!addressSpecificity) firstFailure ??= { code: 'P1_ADDRESS_SPECIFICITY_UNPROVEN' };
    const receipt = { kind: 'H5_R5_P1_POLICY_RECEIPT', state: firstFailure ? 'HARNESS_OR_INFRA_FAIL' : 'PASS_LOCAL_POLICY',
      preSpawnLink, preSpawnReceiptSha256: preSpawnLink.sha256,
      firstFailure, startedAt, finishedAt: new Date().toISOString(), command: { executable: SANDBOX_EXEC,
        argv: ['-f', PROFILE, FREEZE.pythonPath, '-I', '-S', FD_WRAPPER,
          '--parent-pid', String(process.pid), '--exec-node', FREEZE.nodePath, SELF, '--child'], cwd: process.cwd() },
      profileSha256: FREEZE.profileSha256, sandboxExecSha256: FREEZE.sandboxExecSha256,
      pythonSha256: FREEZE.pythonSha256, pythonClosureSha256: FREEZE.pythonClosureSha256,
      fdWrapperSha256: FREEZE.fdWrapperSha256, fdProtocolSha256: FREEZE.fdProtocolSha256,
      planSha256: FREEZE.planSha256, verifierSha256: sha256(await readFile(SELF)),
      fdAttestation, fdFrameStatus, allowedPort: 5297, addressSpecificity,
      negativeAcceptCount, cleanupComplete, timedOut, zeroRetry: true, filesBefore, filesAfter,
      fdPeerProven: phase1?.fds?.peerLinked === true && phase1?.grandPhase1?.fds?.peerLinked === true,
      parentPid: process.pid, childPid: childProcess?.pid ?? null, descendantPids: [...seenDescendants],
      descendantsGone, phase1, phase2, phase3, childExit, portsBefore, portsAfter,
      accepted: listeners.map(({ host, port, accepted }) => ({ host, port, accepted })), signals };
    await writeFile(join(FREEZE.outputPath, 'p1-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    clearTimeout(cleanupTimer);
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
