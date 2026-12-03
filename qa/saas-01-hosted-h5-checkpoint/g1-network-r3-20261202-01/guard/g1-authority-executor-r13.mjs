import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, fsyncSync, openSync, readSync, writeSync } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const SUPERVISOR = join(GUARD, 'g1-supervisor-r13.mjs');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const modes = new Set(['normal', 'hung-tree', 'term-resistant', 'escaped-tree',
  'fd5-hash-mismatch']);

function readFrame(fd) {
  const bytes = [];
  while (bytes.length < 4096) {
    const byte = Buffer.alloc(1);
    if (readSync(fd, byte, 0, 1, null) !== 1) throw new Error('G1_R13_FD_MISSING');
    if (byte[0] === 10) break;
    bytes.push(byte[0]);
  }
  if (bytes.length === 0 || bytes.length >= 4096) throw new Error('G1_R13_FD_INVALID');
  return JSON.parse(Buffer.from(bytes).toString('utf8'));
}

function durableExclusive(path, payload) {
  const bytes = Buffer.from(JSON.stringify(payload) + '\n');
  const fd = openSync(path, 'wx', 0o600);
  try {
    for (let offset = 0; offset < bytes.length;) {
      const written = writeSync(fd, bytes, offset, bytes.length - offset);
      if (written <= 0) throw new Error('G1_R13_WRITE_FAILED');
      offset += written;
    }
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const parent = openSync(dirname(path), 'r');
  try { fsyncSync(parent); } finally { closeSync(parent); }
}

async function synthetic(mode, marker, receiptDir) {
  if (!modes.has(mode) || receiptDir !== resolve(receiptDir)
    || marker !== join(receiptDir, 'chain-pids.json')
    || !receiptDir.startsWith('/private/var/')
    || !/\/folego-g1-r13-[A-Za-z0-9]+$/.test(receiptDir)
    || await realpath(receiptDir) !== receiptDir) {
    throw new Error('G1_R13_SYNTHETIC_SCOPE_INVALID');
  }
  const dirInfo = await lstat(receiptDir);
  if (!dirInfo.isDirectory() || dirInfo.uid !== process.getuid()
    || (dirInfo.mode & 0o777) !== 0o700) throw new Error('G1_R13_RECEIPT_DIR_INVALID');
  const fd = Number(process.env.FOLEGO_R13_TOKEN_FD);
  if (!Number.isSafeInteger(fd) || fd < 3 || fd > 64) throw new Error('G1_R13_TOKEN_FD_INVALID');
  const token = readFrame(fd);
  const prePath = join(receiptDir, 'chain-pre-spawn.json');
  if (await realpath(prePath) !== prePath) throw new Error('G1_R13_PRE_PATH_ALIAS');
  const preInfo = await lstat(prePath);
  if (!preInfo.isFile() || preInfo.uid !== process.getuid()
    || (preInfo.mode & 0o777) !== 0o600 || preInfo.size > 16384) {
    throw new Error('G1_R13_PRE_METADATA_INVALID');
  }
  const preBytes = await readFile(prePath);
  const pre = JSON.parse(preBytes.toString('utf8'));
  const preSha = sha256(preBytes);
  const verifierArmedPath = join(receiptDir, 'verifier-armed.json');
  if (await realpath(verifierArmedPath) !== verifierArmedPath) {
    throw new Error('G1_R13_VERIFIER_ARMED_ALIAS');
  }
  const verifierArmedBytes = await readFile(verifierArmedPath);
  const verifierArmedSha = sha256(verifierArmedBytes);
  if (token.kind !== 'G1_R13_WATCHDOG_TOKEN' || token.mode !== mode
    || token.watchdogPid !== process.ppid || token.executorPid !== process.pid
    || token.preSpawnSha256 !== preSha || pre.schema !== 'g1-r13-synthetic-pre-spawn-v1'
    || pre.watchdogPid !== process.ppid || pre.spawnStarted !== false
    || pre.attemptId !== 'chain' || pre.mode !== mode
    || pre.decisionSha256 !== token.decisionSha256
    || pre.nonce !== token.nonce || pre.supervisorSha256 !== token.supervisorSha256
    || pre.verifierArmedSha256 !== token.verifierArmedSha256
    || verifierArmedSha !== token.verifierArmedSha256) {
    throw new Error('G1_R13_PRE_SPAWN_LINK_INVALID');
  }
  // ARMED is durable before creating the supervisor. No P1/P1b path uses
  // this synthetic branch; the real authority pins remain absent.
  const executorArmedPath = join(receiptDir, 'executor-armed.json');
  durableExclusive(executorArmedPath, {
    schema: 'g1-r13-executor-armed-v1', state: 'ARMED',
    executorPid: process.pid, watchdogPid: process.ppid,
    preSpawnSha256: preSha, decisionSha256: token.decisionSha256,
    verifierArmedSha256: verifierArmedSha, nonce: token.nonce, mode,
  });
  const executorArmedBytes = await readFile(executorArmedPath);
  const executorArmedSha256 = sha256(executorArmedBytes);
  const executorArmed = JSON.parse(executorArmedBytes.toString('utf8'));
  if (executorArmed.state !== 'ARMED' || executorArmed.executorPid !== process.pid
    || executorArmed.verifierArmedSha256 !== verifierArmedSha) {
    throw new Error('G1_R13_EXECUTOR_ARMED_READBACK_INVALID');
  }
  const child = spawn(process.execPath,
    [SUPERVISOR, '--synthetic', mode, marker, receiptDir], {
      cwd: GUARD, shell: false, detached: false,
      env: { PATH: '/usr/bin:/bin', LANG: 'C' },
      stdio: ['ignore', 'ignore', 'ignore', 'ignore', 'ignore', 'pipe'],
    });
  if (!child.pid || !child.stdio[5]) throw new Error('G1_R13_SUPERVISOR_SPAWN_FAILED');
  child.stdio[5].end(JSON.stringify({
    kind: 'G1_R13_EXECUTOR_TOKEN', executorPid: process.pid,
    supervisorPid: child.pid, preSpawnSha256: preSha,
    decisionSha256: token.decisionSha256, nonce: token.nonce,
    verifierArmedSha256: verifierArmedSha,
    executorArmedSha256: mode === 'fd5-hash-mismatch' ? '0'.repeat(64)
      : executorArmedSha256, mode, receiptDir,
  }) + '\n');
  const exit = await new Promise(done => {
    child.once('exit', (code, signal) => done({ code, signal }));
    child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' }));
  });
  if (exit.code !== 0 || exit.signal) throw new Error('G1_R13_SUPERVISOR_FAILED');
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  if (process.argv.length === 6 && process.argv[2] === '--synthetic') {
    synthetic(process.argv[3], process.argv[4], process.argv[5])
      .catch(() => { process.stderr.write('G1_R13_EXECUTOR_NO_GO\n'); process.exitCode = 1; });
  } else {
    process.stderr.write('G1_R13_EXECUTOR_OPERATIONAL_REFUSED\n'); process.exitCode = 2;
  }
}
