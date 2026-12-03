import { createHash, createPublicKey, verify } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, fsyncSync, openSync, writeSync } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const WATCHDOG = join(GUARD, 'g1-independent-watchdog-r13.py');
const EXECUTOR = join(GUARD, 'g1-authority-executor-r13.mjs');
const SUPERVISOR = join(GUARD, 'g1-supervisor-r13.mjs');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hex64 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const modes = new Set(['normal', 'hung-tree', 'term-resistant', 'escaped-tree',
  'watchdog-crash', 'token-write-fail', 'fd5-hash-mismatch']);

// The synthetic branch accepts an ephemeral key only to test the launch
// topology. P1/P1b owner pins are null and no operational branch exists.
const OPERATIONAL_PIN = Object.freeze({ ownerKey: null, gate: null,
  decisionSha256: null, qaSha256: null, hostFreezeSha256: null });

async function privateDir(path) {
  if (typeof path !== 'string' || path !== resolve(path)
    || !path.startsWith('/private/var/')
    || !/^folego-g1-r13-[A-Za-z0-9]+$/.test(basename(path))
    || await realpath(path) !== path) throw new Error('G1_R13_DIR_SCOPE_INVALID');
  const info = await lstat(path);
  if (!info.isDirectory() || info.uid !== process.getuid()
    || (info.mode & 0o777) !== 0o700) throw new Error('G1_R13_DIR_METADATA_INVALID');
}

async function privateFile(path, dir, name, maxBytes) {
  if (path !== join(dir, name) || await realpath(path) !== path) {
    throw new Error('G1_R13_PRIVATE_FILE_PATH_INVALID');
  }
  const info = await lstat(path);
  if (!info.isFile() || info.uid !== process.getuid()
    || (info.mode & 0o777) !== 0o600 || info.size < 2
    || info.size > maxBytes) throw new Error('G1_R13_PRIVATE_FILE_METADATA_INVALID');
  return readFile(path);
}

function durableExclusive(path, payload) {
  const bytes = Buffer.from(JSON.stringify(payload) + '\n');
  const fd = openSync(path, 'wx', 0o600);
  try {
    for (let offset = 0; offset < bytes.length;) {
      const count = writeSync(fd, bytes, offset, bytes.length - offset);
      if (count <= 0) throw new Error('G1_R13_RECEIPT_WRITE_FAILED');
      offset += count;
    }
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const parent = openSync(dirname(path), 'r');
  try { fsyncSync(parent); } finally { closeSync(parent); }
}

export async function verifySyntheticR13Decision({ mode, receiptDir,
  decisionBytes, signature, publicKeyPem }) {
  if (!modes.has(mode) || !Buffer.isBuffer(decisionBytes)
    || decisionBytes.length < 2 || decisionBytes.length > 65536
    || !Buffer.isBuffer(signature) || signature.length !== 64
    || typeof publicKeyPem !== 'string') throw new Error('G1_R13_DECISION_INPUT_INVALID');
  await privateDir(receiptDir);
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== 'ed25519'
    || !verify(null, decisionBytes, key, signature)) {
    throw new Error('G1_R13_DECISION_SIGNATURE_INVALID');
  }
  const decision = JSON.parse(decisionBytes.toString('utf8'));
  const exact = ['kind', 'mode', 'attemptId', 'receiptDir', 'decisionId',
    'singleInvocation', 'zeroRetry', 'controlMs', 'cleanupMs', 'wallMs',
    'watchdogPath', 'watchdogSha256', 'executorPath', 'executorSha256',
    'supervisorPath', 'supervisorSha256', 'verifierPath', 'verifierSha256',
    'topology'];
  if (Object.keys(decision).sort().join(',') !== exact.sort().join(',')
    || decision.kind !== 'G1_R13_SYNTHETIC_DECISION'
    || decision.mode !== mode || decision.attemptId !== 'chain'
    || decision.receiptDir !== receiptDir || !hex64(decision.decisionId)
    || decision.singleInvocation !== true || decision.zeroRetry !== true
    || decision.controlMs !== 500 || decision.cleanupMs !== 500
    || decision.wallMs !== 1000 || decision.watchdogPath !== WATCHDOG
    || decision.executorPath !== EXECUTOR || decision.supervisorPath !== SUPERVISOR
    || decision.verifierPath !== SELF
    || ![decision.watchdogSha256, decision.executorSha256,
      decision.supervisorSha256, decision.verifierSha256].every(hex64)
    || JSON.stringify(decision.topology) !== JSON.stringify({
      watchdogDetachedFromVerifier: true, watchdogSpawnsExecutor: true,
      executorNewSession: true, supervisorDetached: false,
      descendantInheritsGroup: true, escapeIsNoGo: true,
    })) throw new Error('G1_R13_DECISION_SCHEMA_INVALID');
  for (const [path, digest] of [[WATCHDOG, decision.watchdogSha256],
    [EXECUTOR, decision.executorSha256], [SUPERVISOR, decision.supervisorSha256],
    [SELF, decision.verifierSha256]]) {
    if (await realpath(path) !== path || sha256(await readFile(path)) !== digest) {
      throw new Error('G1_R13_SOURCE_CHANGED');
    }
  }
  return { decision, decisionSha256: sha256(decisionBytes) };
}

async function synthetic(mode, receiptDir, decisionPath, signaturePath, keyPath) {
  const t0WallMs = Date.now();
  await privateDir(receiptDir);
  const decisionBytes = await privateFile(decisionPath, receiptDir,
    'chain-decision.json', 65536);
  const signature = await privateFile(signaturePath, receiptDir,
    'chain-decision.sig', 64);
  const keyBytes = await privateFile(keyPath, receiptDir,
    'chain-public.pem', 2048);
  const { decision, decisionSha256 } = await verifySyntheticR13Decision({
    mode, receiptDir, decisionBytes, signature,
    publicKeyPem: keyBytes.toString('utf8'),
  });
  const nonce = createHash('sha256').update(`${decisionSha256}:${process.pid}`)
    .digest('hex');
  const armedPath = join(receiptDir, 'verifier-armed.json');
  durableExclusive(armedPath, {
    schema: 'g1-r13-verifier-armed-v1', state: 'ARMED',
    spawnStarted: false, verifierPid: process.pid,
    decisionSha256, nonce, mode, t0WallMs,
    controlMs: decision.controlMs, cleanupMs: decision.cleanupMs,
    watchdogSha256: decision.watchdogSha256,
    executorSha256: decision.executorSha256,
    supervisorSha256: decision.supervisorSha256,
  });
  const armedBytes = await privateFile(armedPath, receiptDir,
    'verifier-armed.json', 16384);
  const armed = JSON.parse(armedBytes.toString('utf8'));
  if (armed.state !== 'ARMED' || armed.spawnStarted !== false
    || armed.verifierPid !== process.pid || armed.decisionSha256 !== decisionSha256
    || Date.now() - t0WallMs >= decision.controlMs - 100) {
    throw new Error('G1_R13_VERIFIER_ARMED_OR_BUDGET_INVALID');
  }
  const verifierArmedSha256 = sha256(armedBytes);
  const child = spawn('/usr/bin/python3',
    [WATCHDOG, '--synthetic-chain', mode, receiptDir, 'chain'], {
      cwd: GUARD, shell: false, detached: true,
      env: { PATH: '/usr/bin:/bin', LANG: 'C' },
      stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
    });
  if (!child.pid || !child.stdio[3]) throw new Error('G1_R13_WATCHDOG_SPAWN_FAILED');
  child.stdio[3].end(JSON.stringify({
    kind: 'G1_R13_VERIFIER_FRAME', mode, attemptId: 'chain', receiptDir,
    decisionSha256, watchdogSha256: decision.watchdogSha256,
    executorSha256: decision.executorSha256,
    supervisorSha256: decision.supervisorSha256,
    verifierPid: process.pid, nonce, nodePath: process.execPath,
    verifierArmedSha256, t0WallMs,
  }) + '\n');
  let timer;
  const exit = await Promise.race([
    new Promise(done => {
      child.once('exit', (code, signal) => done({ code, signal }));
      child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' }));
    }),
    new Promise(done => { timer = setTimeout(() => done({
      code: null, signal: 'OBSERVATION_TIMEOUT',
    }), 2200); }),
  ]);
  clearTimeout(timer);
  child.unref();
  let terminal;
  try {
    terminal = JSON.parse((await privateFile(join(receiptDir, 'chain-terminal.json'),
      receiptDir, 'chain-terminal.json', 16384)).toString('utf8'));
  } catch {
    durableExclusive(join(receiptDir, 'chain-indeterminate.json'), {
      schema: 'g1-r13-verifier-indeterminate-v1', state: 'INDETERMINATE',
      firstFailure: 'WATCHDOG_EXIT_WITHOUT_TERMINAL', decisionSha256,
      watchdogPid: child.pid, exit,
    });
    throw new Error('G1_R13_WATCHDOG_TERMINAL_MISSING');
  }
  if (terminal.decisionSha256 !== decisionSha256 || terminal.nonce !== nonce
    || terminal.verifierArmedSha256 !== verifierArmedSha256
    || terminal.watchdogPid !== child.pid || terminal.attemptId !== 'chain'
    || terminal.mode !== mode || terminal.status === 'INDETERMINATE') {
    throw new Error('G1_R13_TERMINAL_LINK_INVALID');
  }
  if (terminal.status !== 'SYNTHETIC_PASS' || exit.code !== 0 || exit.signal) {
    throw new Error('G1_R13_SYNTHETIC_NO_GO');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  if (process.argv.length === 8 && process.argv[2] === '--synthetic') {
    synthetic(process.argv[3], process.argv[4], process.argv[5],
      process.argv[6], process.argv[7])
      .catch(() => { process.stderr.write('G1_R13_VERIFIER_NO_GO\n'); process.exitCode = 1; });
  } else {
    // Null pins mean P1/P1b cannot be reached even with a signed synthetic
    // decision. No operational dispatch exists in this version.
    void OPERATIONAL_PIN;
    process.stderr.write('G1_R13_OPERATIONAL_REFUSED\n'); process.exitCode = 2;
  }
}
