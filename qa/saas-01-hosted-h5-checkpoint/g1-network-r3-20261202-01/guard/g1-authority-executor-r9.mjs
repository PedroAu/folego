import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, fsyncSync, openSync, readSync, writeSync } from 'node:fs';
import { lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, signedDecision } from './g1-signed-decision-r9.mjs';

// Source-only candidate. Literal decision/key pins are deliberately absent.
const PIN = Object.freeze({ gate: null, decisionPath: null, signaturePath: null,
  decisionSha256: null, signedDecisionSourceSha256: null, publicKeyPem: null });
const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const VERIFIER = join(GUARD, 'g1-external-verifier-r9.mjs');
const SUPERVISORS = Object.freeze({
  P1: join(GUARD, 'g1-local-policy-verifier-r9.mjs'),
  P1b: join(GUARD, 'g1-fd-peer-auditor-r9.mjs'),
});
// No lock, directory, receipt or child is permitted until an independently
// reviewed watchdog owns the supervisor plus sandbox descendant groups.
const WHOLE_TREE_WATCHDOG_READY = false;

function readVerifierToken() {
  const bytes = [];
  while (bytes.length <= 2048) {
    const byte = Buffer.alloc(1);
    if (readSync(3, byte, 0, 1, null) !== 1) throw new Error('G1_R9_VERIFIER_TOKEN_MISSING');
    if (byte[0] === 10) break;
    bytes.push(byte[0]);
  }
  if (bytes.length > 2048) throw new Error('G1_R9_VERIFIER_TOKEN_LONG');
  return JSON.parse(Buffer.from(bytes).toString('utf8'));
}

function durableExclusive(path, bytes) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    for (let offset = 0; offset < bytes.length;) {
      const written = writeSync(fd, bytes, offset, bytes.length - offset);
      if (written <= 0) throw new Error('G1_R9_RECEIPT_WRITE_FAILED');
      offset += written;
    }
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const parentFd = openSync(dirname(path), 'r');
  try { fsyncSync(parentFd); } finally { closeSync(parentFd); }
}

async function mustBeAbsent(path) {
  try { await lstat(path); throw new Error('G1_R9_OUTPUT_ALREADY_EXISTS'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function run() {
  if (!Object.hasOwn(SUPERVISORS, PIN.gate)) throw new Error('G1_R9_EXECUTOR_UNFROZEN');
  const { decision, sha256: decisionSha256 } = await signedDecision(PIN, {
    gate: PIN.gate, verifierPath: VERIFIER, executorPath: SELF,
    supervisorPath: SUPERVISORS[PIN.gate],
  });
  const token = readVerifierToken();
  if (token.kind !== 'H5_R9_VERIFIER_TOKEN' || token.parentPid !== process.ppid
    || token.gate !== PIN.gate || token.decisionSha256 !== decisionSha256
    || token.verifierSha256 !== decision.verifierSha256
    || decision.nodePath !== process.execPath || resolve(process.cwd()) !== GUARD) {
    throw new Error('G1_R9_VERIFIER_LINK_INVALID');
  }
  await mustBeAbsent(decision.outputPath);
  await mustBeAbsent(dirname(decision.preSpawnPath));
  if (!WHOLE_TREE_WATCHDOG_READY) throw new Error('G1_R9_WHOLE_TREE_WATCHDOG_UNPROVEN');
  // The lock name is derived from the signed decision and is never removed.
  durableExclusive(join(GUARD, `${PIN.gate.toLowerCase()}-${decision.decisionId}.r9.lock`),
    Buffer.from(`${decisionSha256}\n`));
  await mkdir(dirname(decision.preSpawnPath), { mode: 0o700 });
  if (await realpath(dirname(decision.preSpawnPath)) !== dirname(decision.preSpawnPath)) {
    throw new Error('G1_R9_PRE_SPAWN_DIR_CHANGED');
  }
  const pre = { kind: 'H5_R9_PRE_SPAWN', gate: PIN.gate,
    state: 'VERIFIED_BEFORE_SPAWN', spawnStarted: false,
    executorPid: process.pid, verifierPid: process.ppid,
    decisionSha256, executorSha256: decision.executorSha256,
    supervisorPath: SUPERVISORS[PIN.gate], outputPath: decision.outputPath,
    p1Proof: PIN.gate === 'P1b' ? {
      outputPath: decision.p1OutputPath,
      receiptPath: decision.p1ReceiptPath, receiptSha256: decision.p1ReceiptSha256,
      qaPath: decision.p1QaPath, qaSha256: decision.p1QaSha256,
    } : null,
    nonce: randomBytes(32).toString('hex'), retries: 0,
    frozenFileCount: decision.files.length + 6, at: new Date().toISOString() };
  const preBytes = Buffer.from(JSON.stringify(pre, null, 2) + '\n');
  durableExclusive(decision.preSpawnPath, preBytes);
  const preSha256 = sha256(preBytes);
  const child = spawn(decision.nodePath, [SUPERVISORS[PIN.gate], '--verify'], {
    cwd: GUARD, shell: false, detached: true, env: decision.env,
    stdio: ['ignore', 'ignore', 'ignore', 'ignore', 'ignore', 'pipe'],
  });
  child.on('error', () => { /* exit promise below records spawn failure */ });
  if (!child.pid || !child.stdio[5]) throw new Error('G1_R9_SUPERVISOR_SPAWN_FAILED');
  child.stdio[5].end(JSON.stringify({ kind: 'H5_R9_EXECUTOR_TOKEN',
    gate: PIN.gate, parentPid: process.pid, decisionSha256,
    executorSha256: decision.executorSha256, preSpawnSha256: preSha256,
    nonce: pre.nonce }) + '\n');
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* terminal NO_GO */ }
  }, decision.controlMs + decision.cleanupMs + 1000);
  const exit = await new Promise(done => {
    child.once('exit', (code, signal) => done({ code, signal }));
    child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' }));
  });
  clearTimeout(timer);
  const receiptPath = join(decision.outputPath,
    PIN.gate === 'P1' ? 'p1-receipt.json' : 'p1b-receipt.json');
  let receiptSha256 = null, receiptState = null;
  try {
    const outputInfo = await lstat(decision.outputPath);
    const receiptInfo = await lstat(receiptPath);
    if (!outputInfo.isDirectory() || (outputInfo.mode & 0o777) !== 0o700
      || outputInfo.uid !== process.getuid() || !receiptInfo.isFile()
      || (receiptInfo.mode & 0o777) !== 0o600 || receiptInfo.uid !== process.getuid()
      || await realpath(receiptPath) !== receiptPath || receiptInfo.size > 1024 * 1024) {
      throw new Error('G1_R9_OPERATIONAL_RECEIPT_INVALID');
    }
    const bytes = await readFile(receiptPath);
    const receipt = JSON.parse(bytes.toString('utf8'));
    if (receipt.kind !== (PIN.gate === 'P1' ? 'H5_R9_P1_POLICY_RECEIPT' : 'H5_R9_P1B_FD_PEER_RECEIPT')
      || receipt.parentPid !== child.pid || receipt.preSpawnReceiptSha256 !== preSha256
      || receipt.preSpawnLink?.executorPid !== process.pid
      || receipt.preSpawnLink?.decisionSha256 !== decisionSha256
      || receipt.preSpawnLink?.nonce !== pre.nonce) {
      throw new Error('G1_R9_OPERATIONAL_LINK_INVALID');
    }
    receiptSha256 = sha256(bytes);
    receiptState = receipt.state;
  } catch { receiptState = 'RECEIPT_MISSING_OR_UNLINKED'; }
  const ok = !timedOut && exit.code === 0 && !exit.signal
    && receiptState === (PIN.gate === 'P1' ? 'PASS_LOCAL_POLICY' : 'PASS_LOCAL_FD_PEER');
  const final = { kind: 'H5_R9_EXECUTOR_FINAL', gate: PIN.gate,
    state: ok ? 'LOCAL_RESULT_FOR_QA' : 'NO_GO',
    decisionSha256, preSpawnSha256: preSha256, receiptSha256,
    receiptState, verifierPid: process.ppid, executorPid: process.pid,
    supervisorPid: child.pid, exit, timedOut, retries: 0,
    at: new Date().toISOString() };
  durableExclusive(join(dirname(decision.preSpawnPath), `${PIN.gate.toLowerCase()}-final.json`),
    Buffer.from(JSON.stringify(final, null, 2) + '\n'));
  if (!ok) throw new Error('G1_R9_OPERATIONAL_NO_GO');
}

if (process.argv.length === 2 && resolve(process.argv[1] ?? '') === SELF) {
  run().catch(() => { process.stderr.write('G1_R9_EXECUTOR_NO_GO\n'); process.exitCode = 1; });
} else if (resolve(process.argv[1] ?? '') === SELF) {
  process.stderr.write('G1_R9_EXECUTOR_ARGUMENT_INVALID\n'); process.exitCode = 2;
}
