import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, fsyncSync, openSync, readSync, writeSync } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const FIXTURE = join(GUARD, 'g1-independent-watchdog-r13.py');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const modes = new Set(['normal', 'hung-tree', 'term-resistant', 'escaped-tree',
  'fd5-hash-mismatch']);

function readFd5() {
  const bytes = [];
  while (bytes.length < 4096) {
    const byte = Buffer.alloc(1);
    if (readSync(5, byte, 0, 1, null) !== 1) throw new Error('G1_R13_FD5_MISSING');
    if (byte[0] === 10) break;
    bytes.push(byte[0]);
  }
  if (!bytes.length || bytes.length >= 4096) throw new Error('G1_R13_FD5_INVALID');
  return JSON.parse(Buffer.from(bytes).toString('utf8'));
}

function durableExclusive(path, payload) {
  const bytes = Buffer.from(JSON.stringify(payload) + '\n');
  const fd = openSync(path, 'wx', 0o600);
  try {
    for (let offset = 0; offset < bytes.length;) {
      const count = writeSync(fd, bytes, offset, bytes.length - offset);
      if (count <= 0) throw new Error('G1_R13_ARMED_WRITE_FAILED');
      offset += count;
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
    || await realpath(receiptDir) !== receiptDir) throw new Error('G1_R13_SCOPE_INVALID');
  const dirInfo = await lstat(receiptDir);
  if (!dirInfo.isDirectory() || dirInfo.uid !== process.getuid()
    || (dirInfo.mode & 0o777) !== 0o700) throw new Error('G1_R13_DIR_INVALID');
  const token = readFd5();
  const prePath = join(receiptDir, 'chain-pre-spawn.json');
  const armedPath = join(receiptDir, 'executor-armed.json');
  const verifierArmedPath = join(receiptDir, 'verifier-armed.json');
  if (await realpath(prePath) !== prePath || await realpath(armedPath) !== armedPath
    || await realpath(verifierArmedPath) !== verifierArmedPath) {
    throw new Error('G1_R13_LINK_ALIAS');
  }
  const preBytes = await readFile(prePath), armedBytes = await readFile(armedPath);
  const verifierArmedBytes = await readFile(verifierArmedPath);
  const pre = JSON.parse(preBytes.toString('utf8'));
  const armed = JSON.parse(armedBytes.toString('utf8'));
  if (token.kind !== 'G1_R13_EXECUTOR_TOKEN' || token.mode !== mode
    || token.executorPid !== process.ppid || token.supervisorPid !== process.pid
    || token.receiptDir !== receiptDir || token.preSpawnSha256 !== sha256(preBytes)
    || token.executorArmedSha256 !== sha256(armedBytes)
    || token.verifierArmedSha256 !== sha256(verifierArmedBytes)
    || pre.verifierArmedSha256 !== token.verifierArmedSha256
    || pre.decisionSha256 !== token.decisionSha256 || pre.nonce !== token.nonce
    || armed.schema !== 'g1-r13-executor-armed-v1' || armed.state !== 'ARMED'
    || armed.executorPid !== process.ppid || armed.preSpawnSha256 !== sha256(preBytes)
    || armed.decisionSha256 !== token.decisionSha256 || armed.nonce !== token.nonce
    || armed.verifierArmedSha256 !== token.verifierArmedSha256) {
    throw new Error('G1_R13_FD5_LINK_INVALID');
  }
  durableExclusive(join(receiptDir, 'supervisor-armed.json'), {
    schema: 'g1-r13-supervisor-armed-v1', state: 'ARMED',
    supervisorPid: process.pid, executorPid: process.ppid,
    preSpawnSha256: token.preSpawnSha256,
    executorArmedSha256: token.executorArmedSha256,
    verifierArmedSha256: token.verifierArmedSha256,
    decisionSha256: token.decisionSha256, nonce: token.nonce, mode,
  });
  const child = spawn('/usr/bin/python3',
    [FIXTURE, '--fixture-child', mode, marker, String(process.ppid)], {
      cwd: GUARD, shell: false, detached: false,
      env: { PATH: '/usr/bin:/bin', LANG: 'C' }, stdio: 'ignore',
    });
  const exit = await new Promise(done => {
    child.once('exit', (code, signal) => done({ code, signal }));
    child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' }));
  });
  if (exit.code !== 0 || exit.signal) throw new Error('G1_R13_FIXTURE_FAILED');
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  if (process.argv.length === 6 && process.argv[2] === '--synthetic') {
    synthetic(process.argv[3], process.argv[4], process.argv[5])
      .catch(() => { process.stderr.write('G1_R13_SUPERVISOR_NO_GO\n'); process.exitCode = 1; });
  } else {
    process.stderr.write('G1_R13_SUPERVISOR_OPERATIONAL_REFUSED\n'); process.exitCode = 2;
  }
}
