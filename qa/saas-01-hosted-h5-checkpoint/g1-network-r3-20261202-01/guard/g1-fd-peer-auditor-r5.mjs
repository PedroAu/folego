import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fstatSync, readSync, readdirSync, writeFileSync, writeSync } from 'node:fs';
import { lstat, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FD_PROTOCOL, expectedAttestation, frameBytes, frameReader, sha256 as protocolSha256,
  validateAttestation } from './g1-fd-peer-protocol-r4.mjs';
import { preSpawnLinkUnchanged, requirePreSpawnLink } from './g1-pre-spawn-link-r5.mjs';

// P1b is separate from policy P1 and focus P2. Null freeze fields block use.
const FREEZE = Object.freeze({
  profileSha256: '9fdcca27373dfb4ab85b3bae582c767caa6b8b61d458e9746fe19ff5bc488d9a',
  fdWrapperSha256: '4039bc68d5abb3444cc4689c9f6b65d5f4be1959d323f338727aba1348e0c07f',
  fdProtocolSha256: '2430b894912ac8e2c69b79a445fad829f176fd7ea59fabbef1117bb77e889260',
  planSha256: 'd6088564ff694c76ef281eec2c73d3f554b00593b6fb429ab1c1619ff8d83f04',
  sandboxExecSha256: null, pythonPath: '/usr/bin/python3', pythonSha256: null,
  pythonClosurePath: null, pythonClosureSha256: null, nodePath: null, nodeSha256: null,
  lsofSha256: null, outputPath: null, p1ReceiptPath: null, p1ReceiptSha256: null,
  p1QaPath: null, p1QaSha256: null,
  preSpawnPath: null, preSpawnSha256: null, decisionSha256: null,
  executorSha256: null, preSpawnLinkSourceSha256: null,
});
const SELF = fileURLToPath(import.meta.url);
const DIR = dirname(SELF);
const PROFILE = join(DIR, 'g1-webkit-5297.sb');
const WRAPPER = join(DIR, 'g1-fd-peer-exec-wrapper-r4.py');
const PROTOCOL_SOURCE = join(DIR, 'g1-fd-peer-protocol-r4.mjs');
const PYTHON_CLOSURE = join(DIR, 'g1-python-closure-r4.json');
const PYTHON_ROOTS = [
  '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework',
  '/System/Library/Frameworks/Python.framework', '/usr/lib/python3', '/Library/Apple/usr/lib/python3',
];
const PLAN = join(DIR, '../../../SAAS-01-AC10-H5-G1-NETWORK-RECOVERY-PLAN-R4-2026-12-02.md');
const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
const LSOF = '/usr/sbin/lsof';
const CONTROL_MS = 5_000, CLEANUP_MS = 5_000;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const closureEntryAllowed = path => isAbsolute(path ?? '') && path === resolve(path)
  && !/(^|\/)(gate[-_ ]?b|auth|authorization)(\/|$)/i.test(path)
  && PYTHON_ROOTS.some(root => path === root || path.startsWith(root + sep));
async function scopedEvidenceFile(path, filename) {
  if (!isAbsolute(path ?? '') || path !== resolve(path) || !path.startsWith(DIR + sep)
    || basename(path) !== filename || /(gate[-_ ]?b|auth)/i.test(relative(DIR, path))
    || await realpath(path) !== path) throw new Error('P1B_FROZEN_FILE_CHANGED');
  const info = await lstat(path);
  if (!info.isFile() || (info.mode & 0o022) !== 0 || ![0, process.getuid()].includes(info.uid)) {
    throw new Error('P1B_FROZEN_FILE_CHANGED');
  }
  return path;
}

async function frozenFile(path, expected) {
  if (!isAbsolute(path ?? '') || !hex64(expected)) throw new Error('P1B_FREEZE_INCOMPLETE');
  const actual = await realpath(path), info = await stat(actual);
  if (!info.isFile() || (info.mode & 0o022) || ![0, process.getuid()].includes(info.uid)
    || hash(await readFile(actual)) !== expected) throw new Error('P1B_FROZEN_FILE_CHANGED');
  return { path: actual, sha256: expected };
}

async function verifyClosure() {
  if (FREEZE.pythonClosurePath !== PYTHON_CLOSURE || await realpath(PYTHON_CLOSURE) !== PYTHON_CLOSURE) throw new Error('P1B_FREEZE_INCOMPLETE');
  const source = await frozenFile(FREEZE.pythonClosurePath, FREEZE.pythonClosureSha256);
  const value = JSON.parse(await readFile(source.path, 'utf8'));
  if (value.kind !== 'H5_R4_PYTHON_CLOSURE' || !Array.isArray(value.files)
    || value.files.length === 0 || !Array.isArray(value.modules)
    || value.modules.join(',') !== 'hashlib,json,os,socket,stat,struct,sys') throw new Error('P1B_FREEZE_INCOMPLETE');
  for (const entry of value.files) {
    if (!closureEntryAllowed(entry.path) || !closureEntryAllowed(await realpath(entry.path))) throw new Error('P1B_FROZEN_FILE_CHANGED');
    await frozenFile(entry.path, entry.sha256);
    if (!Number.isSafeInteger(entry.size) || (await stat(entry.path)).size !== entry.size) throw new Error('P1B_FROZEN_FILE_CHANGED');
  }
  return source;
}

async function requireFreeze() {
  if (FREEZE.nodePath !== process.execPath || FREEZE.pythonPath !== '/usr/bin/python3'
    || !isAbsolute(FREEZE.outputPath ?? '') || !FREEZE.outputPath.startsWith(DIR + sep)
    || FREEZE.outputPath !== resolve(FREEZE.outputPath ?? '')
    || !isAbsolute(FREEZE.p1ReceiptPath ?? '') || !hex64(FREEZE.p1ReceiptSha256)
    || !isAbsolute(FREEZE.p1QaPath ?? '') || !hex64(FREEZE.p1QaSha256)) throw new Error('P1B_FREEZE_INCOMPLETE');
  const files = { profile: await frozenFile(PROFILE, FREEZE.profileSha256),
    sandboxExec: await frozenFile(SANDBOX_EXEC, FREEZE.sandboxExecSha256),
    python: await frozenFile(FREEZE.pythonPath, FREEZE.pythonSha256),
    node: await frozenFile(FREEZE.nodePath, FREEZE.nodeSha256),
    wrapper: await frozenFile(WRAPPER, FREEZE.fdWrapperSha256),
    protocol: await frozenFile(PROTOCOL_SOURCE, FREEZE.fdProtocolSha256),
    closure: await verifyClosure(), lsof: await frozenFile(LSOF, FREEZE.lsofSha256),
    plan: await frozenFile(PLAN, FREEZE.planSha256) };
  if (files.profile.path !== PROFILE || files.sandboxExec.path !== SANDBOX_EXEC
    || files.python.path !== FREEZE.pythonPath || files.node.path !== FREEZE.nodePath
    || files.wrapper.path !== WRAPPER || files.protocol.path !== PROTOCOL_SOURCE
    || files.lsof.path !== LSOF || files.plan.path !== PLAN) throw new Error('P1B_FROZEN_FILE_CHANGED');
  const p1Bytes = await readFile(await scopedEvidenceFile(FREEZE.p1ReceiptPath, 'p1-receipt.json'));
  const qaBytes = await readFile(await scopedEvidenceFile(FREEZE.p1QaPath, 'p1-qa.json'));
  const p1 = JSON.parse(p1Bytes);
  const qa = JSON.parse(qaBytes);
  if (hash(p1Bytes) !== FREEZE.p1ReceiptSha256
    || hash(qaBytes) !== FREEZE.p1QaSha256
    || p1.kind !== 'H5_R5_P1_POLICY_RECEIPT' || p1.state !== 'PASS_LOCAL_POLICY'
    || p1.profileSha256 !== FREEZE.profileSha256
    || p1.sandboxExecSha256 !== FREEZE.sandboxExecSha256
    || p1.addressSpecificity !== true || p1.cleanupComplete !== true
    || qa.kind !== 'H5_R4_P1_QA' || qa.verdict !== 'APPROVED') throw new Error('P1B_POLICY_UNPROVEN');
  return files;
}

function readReceipt() {
  const bytes = [];
  while (bytes.length <= 512) {
    const buffer = Buffer.alloc(1), count = readSync(3, buffer, 0, 1, null);
    if (!count) throw new Error('P1B_RECEIPT_MISSING');
    if (buffer[0] === 10) break;
    bytes.push(buffer[0]);
  }
  if (bytes.length > 512) throw new Error('P1B_RECEIPT_INVALID');
  const receipt = JSON.parse(Buffer.from(bytes).toString('utf8'));
  const expected = protocolSha256(frameBytes(expectedAttestation(process.pid, process.ppid, FREEZE.fdWrapperSha256)));
  if (Object.keys(receipt).sort().join(',') !== 'controlDeadline,fdPeerAttestationDigest,nonce,parentPid,protocol'
    || receipt.protocol !== FD_PROTOCOL || receipt.parentPid !== process.ppid
    || !hex64(receipt.nonce) || receipt.fdPeerAttestationDigest !== expected) throw new Error('P1B_RECEIPT_INVALID');
  return { receipt, expected };
}

function fdInventory() {
  const result = spawnSync(LSOF, ['-nP', '-a', '-p', String(process.pid), '-F', 'ftn'], { encoding: 'utf8', timeout: 1000 });
  if (result.error || result.status !== 0) throw new Error('P1B_FD_INVENTORY_FAILED');
  const types = new Map(); let current = null;
  for (const line of result.stdout.split('\n')) {
    if (line.startsWith('f')) current = Number(/^f(\d+)/.exec(line)?.[1]);
    else if (line.startsWith('t') && Number.isInteger(current)) types.set(current, line.slice(1).toLowerCase());
  }
  const observed = [];
  for (const fd of readdirSync('/dev/fd').map(Number).filter(Number.isInteger)) {
    let info; try { info = fstatSync(fd); } catch { continue; }
    const type = types.get(fd), socket = info.isSocket();
    if (!type || (fd <= 2 && socket) || ((fd === 3 || fd === 4) && !(socket && type === 'unix'))
      || (fd >= 5 && (socket || /^(ipv4|ipv6|inet)$/.test(type)))) throw new Error('P1B_FD_INVENTORY_FAILED');
    observed.push({ fd, type, socket });
  }
  if (![3, 4].every(fd => observed.some(item => item.fd === fd))) throw new Error('P1B_FD_INVENTORY_FAILED');
  return observed;
}

function exitBefore(exitPromise, deadline) {
  return new Promise(done => {
    const timer = setTimeout(() => done({ code: null, signal: 'EXIT_DEADLINE' }),
      Math.max(0, deadline - Date.now()));
    exitPromise.then(result => { clearTimeout(timer); done(result); });
  });
}

async function audit() {
  const { receipt, expected } = readReceipt();
  if (!Number.isSafeInteger(receipt.controlDeadline) || Date.now() >= receipt.controlDeadline) throw new Error('P1B_CONTROL_TIMEOUT');
  const files = await requireFreeze();
  const fds = fdInventory();
  writeSync(4, JSON.stringify({ kind: 'FD_PEER_ACK', pid: process.pid, ppid: process.ppid,
    digest: expected, fds }) + '\n');
  if (Date.now() >= receipt.controlDeadline) throw new Error('P1B_CONTROL_TIMEOUT');
  return { pid: process.pid, ppid: process.ppid, digest: expected, fds, files };
}

async function recordRejection(error) {
  const output = join(DIR, `p1b-rejected-${Date.now()}-${randomBytes(8).toString('hex')}`);
  await mkdir(output, { mode: 0o700 });
  const code = /^P1B_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'P1B_PRECONDITION_FAILED';
  await writeFile(join(output, 'rejection.json'), JSON.stringify({ kind: 'H5_R4_P1B_PRECONDITION_REJECTION',
    state: 'NO_GO_PRECONDITION', firstFailure: { code }, exitCode: 1,
    command: { executable: process.execPath, argv: [SELF, '--verify'], cwd: process.cwd() },
    at: new Date().toISOString(), browserStarted: false, retries: 0 }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
}

async function supervise() {
  const preSpawnLink = await requirePreSpawnLink({ gate: 'P1b', path: FREEZE.preSpawnPath,
    expectedSha256: FREEZE.preSpawnSha256, decisionSha256: FREEZE.decisionSha256,
    executorSha256: FREEZE.executorSha256, outputPath: FREEZE.outputPath,
    supervisorPath: SELF });
  await frozenFile(join(DIR, 'g1-pre-spawn-link-r5.mjs'), FREEZE.preSpawnLinkSourceSha256);
  const filesBefore = await requireFreeze();
  await mkdir(FREEZE.outputPath, { mode: 0o700 });
  const startedAt = new Date().toISOString(), started = Date.now();
  const controlDeadline = started + CONTROL_MS, overallDeadline = controlDeadline + CLEANUP_MS;
  const argv = ['-f', PROFILE, FREEZE.pythonPath, '-I', '-S', WRAPPER,
    '--parent-pid', String(process.pid), '--exec-node', FREEZE.nodePath, SELF, '--audit'];
  const child = spawn(SANDBOX_EXEC, argv, { detached: true, shell: false,
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '', TMPDIR: process.env.TMPDIR ?? '', LANG: process.env.LANG ?? '' } });
  const exitPromise = new Promise(done => { child.once('exit', (code, signal) => done({ code, signal }));
    child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' })); });
  const frames = child.stdio[4] ? frameReader(child.stdio[4], 2, 4096) : null;
  const signals = [];
  const stop = signal => { try { process.kill(-child.pid, signal); signals.push({ signal, delivered: true }); }
    catch { signals.push({ signal, delivered: false }); } };
  let firstFailure = null, attestation = null, acknowledged = false, auditorAck = null, exit = null;
  const controlTimer = setTimeout(() => { firstFailure ??= 'P1B_CONTROL_TIMEOUT'; stop('SIGTERM'); }, CONTROL_MS);
  const cleanupTimer = setTimeout(() => {
    firstFailure ??= 'P1B_CLEANUP_TIMEOUT'; stop('SIGKILL');
    try { writeFileSync(join(FREEZE.outputPath, 'hard-deadline.json'), JSON.stringify({ kind: 'H5_R4_P1B_HARD_DEADLINE',
      firstFailure: { code: firstFailure }, parentPid: process.pid, childPid: child.pid,
      controlDeadline, overallDeadline, signals }) + '\n', { mode: 0o600, flag: 'wx' }); }
    catch { /* Failure remains NO-GO even if storage fails. */ }
    process.exit(1);
  }, CONTROL_MS + CLEANUP_MS);
  try {
    if (!frames || !child.stdio[3] || !child.pid) throw new Error('P1B_SPAWN_FAILED');
    attestation = validateAttestation(await frames.next(controlDeadline), child.pid, process.pid, FREEZE.fdWrapperSha256);
    child.stdio[3].end(JSON.stringify({ protocol: FD_PROTOCOL, parentPid: process.pid,
      nonce: randomBytes(32).toString('hex'), controlDeadline,
      fdPeerAttestationDigest: attestation.digest }) + '\n');
    auditorAck = JSON.parse(await frames.next(controlDeadline));
    acknowledged = auditorAck.kind === 'FD_PEER_ACK' && auditorAck.pid === child.pid
      && auditorAck.ppid === process.pid && auditorAck.digest === attestation.digest
      && Array.isArray(auditorAck.fds) && [3, 4].every(fd => auditorAck.fds.some(item => item.fd === fd && item.type === 'unix'));
    if (!acknowledged) throw new Error('P1B_ACK_INVALID');
    exit = await exitBefore(exitPromise, controlDeadline);
    if (exit.code !== 0) throw new Error('P1B_CHILD_FAILED');
  } catch (error) {
    firstFailure ??= /^P1B_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'P1B_CONTROL_FAILED';
    child.stdio[3]?.destroy(); stop('SIGTERM');
  }
  clearTimeout(controlTimer);
  const cleanupDeadline = Math.min(Date.now() + CLEANUP_MS, overallDeadline);
  while (Date.now() < cleanupDeadline) {
    try { process.kill(-child.pid, 0); stop('SIGKILL'); await new Promise(done => setTimeout(done, 100)); }
    catch { break; }
  }
  let groupGone = false;
  try { process.kill(-child.pid, 0); } catch { groupGone = true; }
  let filesAfter = null;
  try { filesAfter = await requireFreeze(); } catch { firstFailure ??= 'P1B_FROZEN_FILE_CHANGED'; }
  try { if (!await preSpawnLinkUnchanged(preSpawnLink)) firstFailure ??= 'P1B_PRE_SPAWN_CHANGED'; }
  catch { firstFailure ??= 'P1B_PRE_SPAWN_CHANGED'; }
  const frameStatus = frames?.status() ?? null;
  const cleanupComplete = groupGone && child.stdio[4]?.readableEnded === true;
  if (!cleanupComplete || frameStatus?.count !== 2 || frameStatus?.failed || frameStatus?.pendingBytes !== 0
    || !attestation || !acknowledged) firstFailure ??= 'P1B_CLEANUP_OR_FRAME_FAILED';
  const receipt = { kind: 'H5_R5_P1B_FD_PEER_RECEIPT', state: firstFailure ? 'FD_PEER_UNPROVEN' : 'PASS_LOCAL_FD_PEER',
    preSpawnLink, preSpawnReceiptSha256: preSpawnLink.sha256,
    firstFailure: firstFailure ? { code: firstFailure } : null,
    command: { executable: SANDBOX_EXEC, argv, cwd: process.cwd() },
    startedAt, finishedAt: new Date().toISOString(), parentPid: process.pid, childPid: child.pid,
    attestation, frameStatus, acknowledged, auditorAck, exit, signals, cleanupComplete,
    profileSha256: FREEZE.profileSha256, sandboxExecSha256: FREEZE.sandboxExecSha256,
    pythonSha256: FREEZE.pythonSha256, pythonClosureSha256: FREEZE.pythonClosureSha256,
    fdWrapperSha256: FREEZE.fdWrapperSha256, fdProtocolSha256: FREEZE.fdProtocolSha256,
    auditorSha256: hash(await readFile(SELF)), planSha256: FREEZE.planSha256,
    filesBefore, filesAfter, controlMs: CONTROL_MS, cleanupMs: CLEANUP_MS, retries: 0, browserStarted: false };
  await writeFile(join(FREEZE.outputPath, 'p1b-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  clearTimeout(cleanupTimer);
  process.exitCode = firstFailure ? 1 : 0;
}

const args = process.argv.slice(2);
if (resolve(process.argv[1] ?? '') === SELF) {
  if (args.length === 1 && args[0] === '--verify') supervise().catch(async error => {
    try { await recordRejection(error); } catch { /* Rejection storage failure is still NO-GO. */ }
    process.stderr.write('P1B_REJECTED\n'); process.exitCode = 1;
  });
  else if (args.length === 1 && args[0] === '--audit') audit().catch(() => {
    process.stderr.write('P1B_AUDIT_FAILED\n'); process.exitCode = 1;
  });
  else { process.stderr.write('P1B_ARGUMENT_INVALID\n'); process.exitCode = 2; }
}
