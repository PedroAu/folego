#!/usr/bin/env node
// R6a receipt/topology candidate. Only disposable synthetic P1 fixtures run.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { constants, closeSync, fstatSync, lstatSync, openSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const WATCHDOG = join(GUARD, 'g1-p1-watchdog-r16.py');
const MODES = new Set(['normal', 'hung', 'watchdog-crash', 'cleanup-fail', 'watchdog-stall', 'terminal-corrupt', 'late-terminal']);
const HEX = /^[0-9a-f]{64}$/;
const PRIVATE_NAME = /^folego-g1-r16-[A-Za-z0-9]+$/;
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
    if (!keys.every(key => /^[A-Za-z][A-Za-z0-9]*$/.test(key))) throw new Error('R16_JCS_KEY_INVALID');
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  throw new Error('R16_JCS_VALUE_INVALID');
}

export const canonicalBytes = value => Buffer.from(canonical(value), 'utf8');

// Node does not expose openat on Darwin. This constant Python helper receives
// a held directory descriptor as FD3 and performs all file I/O relative to
// that descriptor. Its code is part of this signed/hash-pinned verifier source.
const FD_IO = String.raw`import base64,hashlib,json,os,re,stat,sys
op,name,cap_s=sys.argv[1:4]
cap=int(cap_s)
if not re.fullmatch(r'[A-Za-z][A-Za-z0-9.-]{0,63}',name) or cap<2 or cap>1048576: raise ValueError('R16_NAME_OR_CAP')
d=os.fstat(3)
if not stat.S_ISDIR(d.st_mode) or d.st_uid!=os.getuid(): raise ValueError('R16_DIR_FD')
if op=='read':
 f=os.open(name,os.O_RDONLY|os.O_NOFOLLOW,dir_fd=3)
 try:
  a=os.fstat(f)
  if not stat.S_ISREG(a.st_mode) or a.st_uid!=os.getuid() or a.st_size>cap: raise ValueError('R16_FILE_METADATA')
  out=bytearray()
  while len(out)<=cap:
   b=os.read(f,min(65536,cap+1-len(out)))
   if not b: break
   out.extend(b)
  z=os.fstat(f)
  if len(out)>cap or (a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns,a.st_mode,a.st_uid)!=(z.st_dev,z.st_ino,z.st_size,z.st_mtime_ns,z.st_mode,z.st_uid): raise ValueError('R16_FILE_CHANGED')
  print(json.dumps({'data':base64.b64encode(out).decode(),'dev':str(a.st_dev),'ino':str(a.st_ino),'size':a.st_size,'mode':stat.S_IMODE(a.st_mode),'uid':a.st_uid},separators=(',',':')))
 finally: os.close(f)
elif op=='write':
 data=sys.stdin.buffer.read(cap+1)
 if len(data)>cap or len(data)<2: raise ValueError('R16_WRITE_SIZE')
 f=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=3)
 try:
  off=0
  while off<len(data):
   n=os.write(f,data[off:])
   if n<=0: raise OSError('R16_SHORT_WRITE')
   off+=n
  os.fsync(f)
 finally: os.close(f)
 os.fsync(3)
 f=os.open(name,os.O_RDONLY|os.O_NOFOLLOW,dir_fd=3)
 try:
  a=os.fstat(f)
  check=os.read(f,len(data)+1)
  if not stat.S_ISREG(a.st_mode) or a.st_uid!=os.getuid() or stat.S_IMODE(a.st_mode)!=0o600 or check!=data: raise ValueError('R16_WRITE_READBACK')
  print(json.dumps({'sha256':hashlib.sha256(check).hexdigest(),'dev':str(a.st_dev),'ino':str(a.st_ino),'size':a.st_size,'mode':stat.S_IMODE(a.st_mode),'uid':a.st_uid},separators=(',',':')))
 finally: os.close(f)
else: raise ValueError('R16_OPERATION')`;

export class PinnedDirectory {
  constructor(path, { privateMode = false } = {}) {
    if (typeof path !== 'string' || path !== resolve(path)
      || realpathSync(path) !== path || (privateMode
        && (!path.startsWith('/private/var/') || !PRIVATE_NAME.test(basename(path))))) {
      throw new Error('R16_DIR_SCOPE');
    }
    this.path = path;
    this.fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    this.info = fstatSync(this.fd);
    try { this.check(privateMode); }
    catch (error) { closeSync(this.fd); throw error; }
    this.privateMode = privateMode;
  }

  check(privateMode = this.privateMode) {
    const now = fstatSync(this.fd);
    const lexical = lstatSync(this.path);
    if (!now.isDirectory() || !lexical.isDirectory()
      || now.dev !== this.info.dev || now.ino !== this.info.ino
      || lexical.dev !== now.dev || lexical.ino !== now.ino
      || now.uid !== process.getuid() || lexical.uid !== now.uid
      || (privateMode && ((now.mode & 0o777) !== 0o700
        || (lexical.mode & 0o777) !== 0o700))) throw new Error('R16_DIR_IDENTITY_DRIFT');
  }

  call(op, name, cap, input) {
    this.check();
    const result = spawnSync('/usr/bin/python3', ['-I', '-S', '-c', FD_IO, op, name, String(cap)], {
      input, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe', this.fd], timeout: 1000,
      env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' },
    });
    this.check();
    if (result.status !== 0 || result.signal || result.error) throw new Error('R16_FD_IO_FAILED');
    return JSON.parse(result.stdout);
  }

  read(name, cap, requiredMode) {
    const result = this.call('read', name, cap);
    if (result.uid !== process.getuid() || (requiredMode !== undefined && result.mode !== requiredMode)) {
      throw new Error('R16_FD_FILE_METADATA');
    }
    const bytes = Buffer.from(result.data, 'base64');
    if (bytes.length !== result.size || bytes.length < 2) throw new Error('R16_FD_FILE_SIZE');
    return { bytes, identity: { dev: result.dev, ino: result.ino, mode: result.mode, size: result.size } };
  }

  write(name, bytes) {
    const result = this.call('write', name, Math.max(2, bytes.length), bytes);
    if (result.sha256 !== sha(bytes) || result.mode !== 0o600 || result.uid !== process.getuid()) {
      throw new Error('R16_FD_WRITE_READBACK');
    }
    return result.sha256;
  }

  close() { closeSync(this.fd); }
}

function exactDecision(decision, mode, receiptDir) {
  const keys = ['attemptId', 'cleanupNs', 'controlNs', 'mode', 'phase', 'planVersion',
    'receiptDir', 'schema', 'verifierPath', 'verifierSha256', 'wallNs',
    'watchdogPath', 'watchdogSha256', 'zeroRetry'];
  if (Object.keys(decision).sort().join(',') !== keys.sort().join(',')
    || decision.schema !== 'g1-r16-synthetic-decision-v1'
    || decision.phase !== 'P1' || decision.planVersion !== 'R6a'
    || decision.mode !== mode || decision.attemptId !== 'p1'
    || decision.receiptDir !== receiptDir || decision.zeroRetry !== true
    || decision.controlNs !== '1500000000' || decision.cleanupNs !== '500000000'
    || decision.wallNs !== '2000000000' || decision.verifierPath !== SELF
    || decision.watchdogPath !== WATCHDOG
    || !HEX.test(decision.verifierSha256) || !HEX.test(decision.watchdogSha256)) {
    throw new Error('R16_DECISION_SCHEMA');
  }
}

function verifiedDecision({ decisionPath, signaturePath, publicKeyPath, receiptDir, mode, receiptPin, guardPin }) {
  for (const [path, name] of [[decisionPath, 'decision.json'],
    [signaturePath, 'decision.sig'], [publicKeyPath, 'public.pem']]) {
    if (path !== join(receiptDir, name)) throw new Error('R16_DECISION_PATH');
  }
  const decisionBytes = receiptPin.read('decision.json', 8192, 0o600).bytes;
  const signature = receiptPin.read('decision.sig', 64, 0o600).bytes;
  if (signature.length !== 64) throw new Error('R16_SIGNATURE_LENGTH');
  const key = createPublicKey(receiptPin.read('public.pem', 2048, 0o600).bytes);
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, decisionBytes, key, signature)) {
    throw new Error('R16_SIGNATURE_INVALID');
  }
  const decision = JSON.parse(decisionBytes.toString('utf8'));
  if (!canonicalBytes(decision).equals(decisionBytes)) throw new Error('R16_DECISION_NONCANONICAL');
  exactDecision(decision, mode, receiptDir);
  const verifierSource = guardPin.read(basename(SELF), 131072);
  const watchdogSource = guardPin.read(basename(WATCHDOG), 131072);
  if (sha(verifierSource.bytes) !== decision.verifierSha256
    || sha(watchdogSource.bytes) !== decision.watchdogSha256) throw new Error('R16_SOURCE_DRIFT');
  return { decision, decisionSha256: sha(decisionBytes), verifierSource, watchdogSource };
}

function validateTerminal(value, { receiptPin, decisionSha256, armedSha256, t0, watchdogPid, exit }) {
  const keys = ['schema', 'phase', 'attemptId', 'state', 'firstFailure', 'cleanupFailure',
    'decisionSha256', 'armedSha256', 'preSpawnSha256', 't0MonotonicNs',
    'observedElapsedNs', 'watchdogPid', 'workerPid', 'workerExitCode', 'termSent',
    'killSent', 'groupEmptyObserved', 'descendantInventoryComplete'];
  const decimal = value => typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value);
  const failure = value => value === null || (typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,159}$/.test(value));
  const integerOrNull = value => value === null || (Number.isSafeInteger(value) && value >= -255);
  if (Object.keys(value).sort().join(',') !== keys.sort().join(',')
    || value.schema !== 'g1-r16-p1-terminal-v1' || value.phase !== 'P1'
    || value.attemptId !== 'p1' || !['SYNTHETIC_PASS', 'EXPLICIT_NO_GO'].includes(value.state)
    || !failure(value.firstFailure) || !failure(value.cleanupFailure)
    || value.decisionSha256 !== decisionSha256 || value.armedSha256 !== armedSha256
    || (value.preSpawnSha256 !== null && !HEX.test(value.preSpawnSha256))
    || value.t0MonotonicNs !== t0.toString() || !decimal(value.observedElapsedNs)
    || value.watchdogPid !== watchdogPid || !integerOrNull(value.workerPid)
    || !integerOrNull(value.workerExitCode)
    || typeof value.termSent !== 'boolean' || typeof value.killSent !== 'boolean'
    || typeof value.groupEmptyObserved !== 'boolean'
    || value.descendantInventoryComplete !== false
    || (value.state === 'EXPLICIT_NO_GO' && value.firstFailure === null
      && value.cleanupFailure === null)) throw new Error('R16_TERMINAL_SCHEMA');
  if (value.preSpawnSha256 !== null) {
    const preBytes = receiptPin.read('p1-pre-spawn.json', 8192, 0o600).bytes;
    const pre = JSON.parse(preBytes.toString('utf8'));
    const preKeys = ['schema', 'phase', 'attemptId', 'spawnStarted', 'watchdogPid',
      'decisionSha256', 'armedSha256', 't0MonotonicNs'];
    if (!canonicalBytes(pre).equals(preBytes) || sha(preBytes) !== value.preSpawnSha256
      || Object.keys(pre).sort().join(',') !== preKeys.sort().join(',')
      || pre.schema !== 'g1-r16-p1-pre-spawn-v1' || pre.phase !== 'P1'
      || pre.attemptId !== 'p1' || pre.spawnStarted !== false
      || pre.watchdogPid !== watchdogPid || pre.decisionSha256 !== decisionSha256
      || pre.armedSha256 !== armedSha256 || pre.t0MonotonicNs !== t0.toString()) {
      throw new Error('R16_PRE_SPAWN_SCHEMA');
    }
  }
  if (value.state === 'SYNTHETIC_PASS' && (value.preSpawnSha256 === null
    || value.firstFailure !== null || value.cleanupFailure !== null
    || value.workerPid === null || value.workerExitCode !== 0
    || value.termSent || value.killSent || !value.groupEmptyObserved
    || exit.code !== 0 || exit.signal !== null
    || BigInt(value.observedElapsedNs) > 2000000000n)) {
    throw new Error('R16_TERMINAL_PASS_INVALID');
  }
}

export async function syntheticP1({ mode, receiptDir, decisionPath, signaturePath, publicKeyPath }) {
  const t0 = process.hrtime.bigint();
  if (!MODES.has(mode)) throw new Error('R16_MODE_INVALID');
  const receiptPin = new PinnedDirectory(receiptDir, { privateMode: true });
  const guardPin = new PinnedDirectory(GUARD);
  try {
    const { decision, decisionSha256, verifierSource, watchdogSource } = verifiedDecision({
      decisionPath, signaturePath, publicKeyPath, receiptDir, mode, receiptPin, guardPin,
    });
    const armed = { schema: 'g1-r16-p1-armed-v1', phase: 'P1', attemptId: 'p1',
      state: 'ARMED', spawnStarted: false, decisionSha256,
      watchdogSha256: decision.watchdogSha256,
      receiptDev: String(receiptPin.info.dev), receiptIno: String(receiptPin.info.ino),
      t0MonotonicNs: t0.toString(), wallNs: decision.wallNs,
      controlNs: decision.controlNs, cleanupNs: decision.cleanupNs,
      verifierPid: process.pid };
    const armedSha256 = receiptPin.write('p1-armed.json', canonicalBytes(armed));
    if (process.hrtime.bigint() - t0 >= BigInt(decision.controlNs)) throw new Error('R16_AUTH_BUDGET_EXHAUSTED');
    for (const [name, prior, expected] of [[basename(SELF), verifierSource, decision.verifierSha256],
      [basename(WATCHDOG), watchdogSource, decision.watchdogSha256]]) {
      const now = guardPin.read(name, 131072);
      if (sha(now.bytes) !== expected || now.identity.dev !== prior.identity.dev
        || now.identity.ino !== prior.identity.ino) throw new Error('R16_SOURCE_DRIFT');
    }
    const externalNoGo = (firstFailure, watchdogPid, exit, watchdogReaped) => receiptPin.write(
      'p1-indeterminate.json', canonicalBytes({
        schema: 'g1-r16-external-indeterminate-v1', phase: 'P1', attemptId: 'p1',
        state: 'INDETERMINATE_NO_GO', firstFailure, decisionSha256, armedSha256,
        verifierElapsedNs: (process.hrtime.bigint() - t0).toString(),
        watchdogPid, watchdogReaped, watchdogExitCode: exit?.code ?? null,
        watchdogExitSignal: exit?.signal ?? null,
      }));
    const wallExpired = () => process.hrtime.bigint() - t0 >= BigInt(decision.wallNs);
    const child = spawn('/usr/bin/python3', ['-I', '-S', '-', '--synthetic', mode, receiptDir], {
      cwd: GUARD, shell: false, detached: true,
      env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' },
      stdio: ['pipe', 'ignore', 'ignore', 'pipe', receiptPin.fd],
    });
    if (!child.pid || !child.stdio[3]) {
      externalNoGo('WATCHDOG_SPAWN_FAILED', child.pid ?? null, null, false);
      throw new Error('R16_WATCHDOG_SPAWN');
    }
    child.stdin.end(watchdogSource.bytes);
    child.stdio[3].end(`${canonical({ schema: 'g1-r16-watchdog-frame-v1',
      phase: 'P1', mode, attemptId: 'p1', receiptDir, decisionSha256,
      armedSha256, watchdogSha256: decision.watchdogSha256,
      receiptDev: armed.receiptDev, receiptIno: armed.receiptIno,
      t0MonotonicNs: t0.toString(), wallNs: decision.wallNs,
      controlNs: decision.controlNs, cleanupNs: decision.cleanupNs,
      verifierPid: process.pid })}\n`);
    let watchdogReaped = false;
    const close = new Promise(done => {
      child.once('close', (code, signal) => { watchdogReaped = true; done({ code, signal }); });
      child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' }));
    });
    let timer;
    const first = await Promise.race([close,
      new Promise(done => { timer = setTimeout(() => done({ code: null, signal: 'OBSERVATION_TIMEOUT' }), 2800); })]);
    clearTimeout(timer);
    let exit = first;
    if (first.signal === 'OBSERVATION_TIMEOUT') {
      child.kill('SIGKILL');
      exit = await Promise.race([close,
        new Promise(done => setTimeout(() => done({ code: null, signal: 'REAP_TIMEOUT' }), 500))]);
      externalNoGo('OBSERVATION_TIMEOUT', child.pid, exit, watchdogReaped);
      throw new Error('R16_WATCHDOG_TIMEOUT');
    }
    // The watchdog's reported elapsed time cannot prove when its terminal was
    // durably persisted or when this verifier observed the reaped process.
    if (wallExpired()) {
      externalNoGo('VERIFIER_WALL_TIMEOUT', child.pid, exit, watchdogReaped);
      throw new Error('R16_VERIFIER_WALL_TIMEOUT');
    }
    let terminal;
    try {
      const bytes = receiptPin.read('p1-terminal.json', 16384, 0o600).bytes;
      terminal = JSON.parse(bytes.toString('utf8'));
      if (!canonicalBytes(terminal).equals(bytes)) throw new Error('R16_TERMINAL_NONCANONICAL');
      validateTerminal(terminal, { receiptPin, decisionSha256, armedSha256, t0,
        watchdogPid: child.pid, exit });
    } catch {
      externalNoGo('WATCHDOG_TERMINAL_INVALID', child.pid, exit, watchdogReaped);
      throw new Error('R16_TERMINAL_INVALID');
    }
    if (wallExpired()) {
      externalNoGo('VERIFIER_WALL_TIMEOUT', child.pid, exit, watchdogReaped);
      throw new Error('R16_VERIFIER_WALL_TIMEOUT');
    }
    if (terminal.state !== 'SYNTHETIC_PASS') throw new Error('R16_P1_NO_GO');
    return { armedSha256, terminal, watchdogReaped };
  } finally { guardPin.close(); receiptPin.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  if (process.argv.length === 8 && process.argv[2] === '--synthetic') {
    syntheticP1({ mode: process.argv[3], receiptDir: process.argv[4],
      decisionPath: process.argv[5], signaturePath: process.argv[6],
      publicKeyPath: process.argv[7] })
      .catch(() => { process.stderr.write('G1_R16_P1_SYNTHETIC_NO_GO\n'); process.exitCode = 1; });
  } else {
    // No owner key, host freeze or P1 Seatbelt/descendant proof is pinned.
    process.stderr.write('G1_R16_P1_OPERATIONAL_REFUSED\n'); process.exitCode = 2;
  }
}
