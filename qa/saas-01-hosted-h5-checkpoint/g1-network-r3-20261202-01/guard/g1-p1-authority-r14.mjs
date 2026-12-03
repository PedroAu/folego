#!/usr/bin/env node
// R6a receipt/topology candidate. Only disposable synthetic P1 fixtures run.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { spawn } from 'node:child_process';
import { constants, closeSync, fsyncSync, fstatSync, openSync, readFileSync, writeSync } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const WATCHDOG = join(GUARD, 'g1-p1-watchdog-r14.py');
const MODES = new Set(['normal', 'hung', 'watchdog-crash', 'cleanup-fail']);
const HEX = /^[0-9a-f]{64}$/;
const PRIVATE_NAME = /^folego-g1-r14-[A-Za-z0-9]+$/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// All accepted strings and keys are printable ASCII, and numbers are safe
// integers. JSON.stringify therefore has the RFC 8785 representation for
// this deliberately narrow schema. Wider Unicode/number input fails closed.
export function canonical(value) {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isSafeInteger(value)) return JSON.stringify(value);
  if (typeof value === 'string' && /^[\x20-\x7e]*$/.test(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const keys = Object.keys(value).sort();
    if (!keys.every(key => /^[A-Za-z][A-Za-z0-9]*$/.test(key))) throw new Error('R14_JCS_KEY_INVALID');
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  throw new Error('R14_JCS_VALUE_INVALID');
}

export const canonicalBytes = value => Buffer.from(canonical(value), 'utf8');

async function privateDirectory(path) {
  if (typeof path !== 'string' || path !== resolve(path)
    || !path.startsWith('/private/var/') || !PRIVATE_NAME.test(basename(path))
    || await realpath(path) !== path) throw new Error('R14_RECEIPT_DIR_SCOPE');
  const info = await lstat(path);
  if (!info.isDirectory() || info.uid !== process.getuid()
    || (info.mode & 0o777) !== 0o700) throw new Error('R14_RECEIPT_DIR_METADATA');
}

function durableExclusive(path, bytes) {
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    for (let offset = 0; offset < bytes.length;) {
      const written = writeSync(fd, bytes, offset, bytes.length - offset);
      if (written <= 0) throw new Error('R14_RECEIPT_SHORT_WRITE');
      offset += written;
    }
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const dfd = openSync(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { fsyncSync(dfd); } finally { closeSync(dfd); }
  const rfd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(rfd);
    if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o777) !== 0o600
      || info.size !== bytes.length || !readFileSync(rfd).equals(bytes)) {
      throw new Error('R14_RECEIPT_READBACK');
    }
  } finally { closeSync(rfd); }
  return sha(bytes);
}

function exactDecision(decision, mode, receiptDir) {
  const keys = ['attemptId', 'cleanupNs', 'controlNs', 'mode', 'phase', 'planVersion',
    'receiptDir', 'schema', 'verifierPath', 'verifierSha256', 'wallNs',
    'watchdogPath', 'watchdogSha256', 'zeroRetry'];
  if (Object.keys(decision).sort().join(',') !== keys.sort().join(',')
    || decision.schema !== 'g1-r14-synthetic-decision-v1'
    || decision.phase !== 'P1' || decision.planVersion !== 'R6a'
    || decision.mode !== mode || decision.attemptId !== 'p1'
    || decision.receiptDir !== receiptDir || decision.zeroRetry !== true
    || decision.controlNs !== '500000000' || decision.cleanupNs !== '500000000'
    || decision.wallNs !== '1000000000' || decision.verifierPath !== SELF
    || decision.watchdogPath !== WATCHDOG
    || !HEX.test(decision.verifierSha256) || !HEX.test(decision.watchdogSha256)) {
    throw new Error('R14_DECISION_SCHEMA');
  }
}

async function verifiedDecision({ decisionPath, signaturePath, publicKeyPath, receiptDir, mode }) {
  for (const [path, name, cap] of [[decisionPath, 'decision.json', 8192],
    [signaturePath, 'decision.sig', 64], [publicKeyPath, 'public.pem', 2048]]) {
    if (path !== join(receiptDir, name) || await realpath(path) !== path) throw new Error('R14_DECISION_PATH');
    const info = await lstat(path);
    if (!info.isFile() || info.uid !== process.getuid()
      || (info.mode & 0o777) !== 0o600 || info.size < 2 || info.size > cap) {
      throw new Error('R14_DECISION_METADATA');
    }
  }
  const decisionBytes = readFileSync(decisionPath);
  const signature = readFileSync(signaturePath);
  if (signature.length !== 64) throw new Error('R14_SIGNATURE_LENGTH');
  const key = createPublicKey(readFileSync(publicKeyPath));
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, decisionBytes, key, signature)) {
    throw new Error('R14_SIGNATURE_INVALID');
  }
  const decision = JSON.parse(decisionBytes.toString('utf8'));
  if (!canonicalBytes(decision).equals(decisionBytes)) throw new Error('R14_DECISION_NONCANONICAL');
  exactDecision(decision, mode, receiptDir);
  for (const [path, expected] of [[SELF, decision.verifierSha256], [WATCHDOG, decision.watchdogSha256]]) {
    if (await realpath(path) !== path || sha(readFileSync(path)) !== expected) throw new Error('R14_SOURCE_DRIFT');
  }
  return { decision, decisionSha256: sha(decisionBytes) };
}

export async function syntheticP1({ mode, receiptDir, decisionPath, signaturePath, publicKeyPath }) {
  const t0 = process.hrtime.bigint();
  if (!MODES.has(mode)) throw new Error('R14_MODE_INVALID');
  await privateDirectory(receiptDir);
  const { decision, decisionSha256 } = await verifiedDecision({
    decisionPath, signaturePath, publicKeyPath, receiptDir, mode,
  });
  if (sha(readFileSync(WATCHDOG)) !== decision.watchdogSha256) throw new Error('R14_WATCHDOG_DRIFT');
  const armedPath = join(receiptDir, 'p1-armed.json');
  const armed = { schema: 'g1-r14-p1-armed-v1', phase: 'P1', attemptId: 'p1',
    state: 'ARMED', spawnStarted: false, decisionSha256,
    t0MonotonicNs: t0.toString(), wallNs: decision.wallNs,
    controlNs: decision.controlNs, cleanupNs: decision.cleanupNs,
    verifierPid: process.pid };
  const armedSha256 = durableExclusive(armedPath, canonicalBytes(armed));
  if (process.hrtime.bigint() - t0 >= BigInt(decision.controlNs)) throw new Error('R14_AUTH_BUDGET_EXHAUSTED');
  const externalNoGo = (firstFailure, watchdogPid, exit) => durableExclusive(
    join(receiptDir, 'p1-indeterminate.json'), canonicalBytes({
      schema: 'g1-r14-external-indeterminate-v1', phase: 'P1', attemptId: 'p1',
      state: 'INDETERMINATE_NO_GO', firstFailure, decisionSha256, armedSha256,
      watchdogPid, watchdogExitCode: exit?.code ?? null,
      watchdogExitSignal: exit?.signal ?? null,
    }));
  const child = spawn('/usr/bin/python3', ['-I', '-S', WATCHDOG, '--synthetic', mode, receiptDir], {
    cwd: GUARD, shell: false, detached: true,
    env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' },
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
  });
  if (!child.pid || !child.stdio[3]) {
    externalNoGo('WATCHDOG_SPAWN_FAILED', child.pid ?? null, null);
    throw new Error('R14_WATCHDOG_SPAWN');
  }
  child.stdio[3].end(`${canonical({ schema: 'g1-r14-watchdog-frame-v1',
    phase: 'P1', mode, attemptId: 'p1', receiptDir, decisionSha256,
    armedSha256, watchdogSha256: decision.watchdogSha256,
    t0MonotonicNs: t0.toString(), wallNs: decision.wallNs,
    controlNs: decision.controlNs, cleanupNs: decision.cleanupNs,
    verifierPid: process.pid })}\n`);
  const exit = await new Promise(done => {
    const timer = setTimeout(() => done({ code: null, signal: 'OBSERVATION_TIMEOUT' }), 1800);
    child.once('exit', (code, signal) => { clearTimeout(timer); done({ code, signal }); });
    child.once('error', () => { clearTimeout(timer); done({ code: null, signal: 'SPAWN_ERROR' }); });
  });
  child.unref();
  let terminal;
  try {
    const bytes = readFileSync(join(receiptDir, 'p1-terminal.json'));
    terminal = JSON.parse(bytes.toString('utf8'));
    if (!canonicalBytes(terminal).equals(bytes)) throw new Error('R14_TERMINAL_NONCANONICAL');
  } catch {
    externalNoGo('WATCHDOG_TERMINAL_MISSING', child.pid, exit);
    throw new Error('R14_TERMINAL_MISSING');
  }
  if (terminal.armedSha256 !== armedSha256 || terminal.decisionSha256 !== decisionSha256
    || terminal.watchdogPid !== child.pid || terminal.phase !== 'P1'
    || terminal.attemptId !== 'p1' || terminal.t0MonotonicNs !== t0.toString()) {
    externalNoGo('WATCHDOG_TERMINAL_LINK_INVALID', child.pid, exit);
    throw new Error('R14_TERMINAL_LINK_INVALID');
  }
  if (terminal.state !== 'SYNTHETIC_PASS' || exit.code !== 0 || exit.signal) {
    throw new Error('R14_P1_NO_GO');
  }
  return { armedSha256, terminal };
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  if (process.argv.length === 8 && process.argv[2] === '--synthetic') {
    syntheticP1({ mode: process.argv[3], receiptDir: process.argv[4],
      decisionPath: process.argv[5], signaturePath: process.argv[6],
      publicKeyPath: process.argv[7] })
      .catch(() => { process.stderr.write('G1_R14_P1_SYNTHETIC_NO_GO\n'); process.exitCode = 1; });
  } else {
    // No owner key, host freeze or P1 Seatbelt/descendant proof is pinned.
    process.stderr.write('G1_R14_P1_OPERATIONAL_REFUSED\n'); process.exitCode = 2;
  }
}
