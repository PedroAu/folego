import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { chmod, lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { canonicalBytes } from '../g1-p1-authority-r14.mjs';

const GUARD = resolve('qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard');
const VERIFIER = join(GUARD, 'g1-p1-authority-r14.mjs');
const WATCHDOG = join(GUARD, 'g1-p1-watchdog-r14.py');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture(mode) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'folego-g1-r14-')));
  await chmod(root, 0o700);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const decision = {
    schema: 'g1-r14-synthetic-decision-v1', phase: 'P1', planVersion: 'R6a',
    mode, attemptId: 'p1', receiptDir: root, zeroRetry: true,
    controlNs: '500000000', cleanupNs: '500000000', wallNs: '1000000000',
    verifierPath: VERIFIER, verifierSha256: sha(await readFile(VERIFIER)),
    watchdogPath: WATCHDOG, watchdogSha256: sha(await readFile(WATCHDOG)),
  };
  const decisionPath = join(root, 'decision.json');
  const signaturePath = join(root, 'decision.sig');
  const publicKeyPath = join(root, 'public.pem');
  const bytes = canonicalBytes(decision);
  await writeFile(decisionPath, bytes, { mode: 0o600, flag: 'wx' });
  await writeFile(signaturePath, sign(null, bytes, privateKey), { mode: 0o600, flag: 'wx' });
  await writeFile(publicKeyPath, publicKey.export({ type: 'spki', format: 'pem' }),
    { mode: 0o600, flag: 'wx' });
  return { root, decision, privateKey, decisionPath, signaturePath, publicKeyPath,
    argv: [VERIFIER, '--synthetic', mode, root, decisionPath, signaturePath, publicKeyPath] };
}

function run(data) {
  return spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 4000 });
}

async function receipt(root, name) {
  const bytes = await readFile(join(root, name));
  const data = JSON.parse(bytes.toString('utf8'));
  assert.deepEqual(bytes, canonicalBytes(data), `${name} is not canonical`);
  return { bytes, data };
}

test('P1 synthetic normal: signed decision and monotonic ARMED precede watchdog spawn', async () => {
  const data = await fixture('normal');
  try {
    const result = run(data);
    assert.equal(result.status, 0, result.stderr);
    const armed = await receipt(data.root, 'p1-armed.json');
    const pre = await receipt(data.root, 'p1-pre-spawn.json');
    const terminal = await receipt(data.root, 'p1-terminal.json');
    assert.equal(armed.data.state, 'ARMED');
    assert.equal(armed.data.spawnStarted, false);
    assert.match(armed.data.t0MonotonicNs, /^[0-9]+$/);
    assert.equal(pre.data.armedSha256, sha(armed.bytes));
    assert.equal(terminal.data.armedSha256, sha(armed.bytes));
    assert.equal(terminal.data.preSpawnSha256, sha(pre.bytes));
    assert.equal(terminal.data.state, 'SYNTHETIC_PASS');
    assert.equal(terminal.data.firstFailure, null);
    assert.equal(terminal.data.groupEmptyObserved, true);
    assert.equal(terminal.data.descendantInventoryComplete, false);
    assert.ok(BigInt(terminal.data.observedElapsedNs) < 1000000000n);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('P1 synthetic timeout: independent watchdog terminates owned group and keeps first failure', async () => {
  const data = await fixture('hung');
  try {
    const result = run(data);
    assert.equal(result.status, 1, result.stderr);
    const { data: terminal } = await receipt(data.root, 'p1-terminal.json');
    assert.equal(terminal.state, 'EXPLICIT_NO_GO');
    assert.equal(terminal.firstFailure, 'CONTROL_TIMEOUT');
    assert.equal(terminal.termSent, true);
    assert.equal(terminal.groupEmptyObserved, true);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('cleanup failure does not replace first control failure', async () => {
  const data = await fixture('cleanup-fail');
  try {
    const result = run(data);
    assert.equal(result.status, 1, result.stderr);
    const { data: terminal } = await receipt(data.root, 'p1-terminal.json');
    assert.equal(terminal.firstFailure, 'CONTROL_TIMEOUT');
    assert.equal(terminal.cleanupFailure, 'INJECTED_CLEANUP_SAMPLE_FAILURE');
    assert.equal(terminal.state, 'EXPLICIT_NO_GO');
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('watchdog death creates an external INDETERMINATE record, not a terminal', async () => {
  const data = await fixture('watchdog-crash');
  try {
    const result = run(data);
    assert.equal(result.status, 1, result.stderr);
    const { data: indeterminate } = await receipt(data.root, 'p1-indeterminate.json');
    assert.equal(indeterminate.state, 'INDETERMINATE_NO_GO');
    assert.equal(indeterminate.firstFailure, 'WATCHDOG_TERMINAL_MISSING');
    await assert.rejects(lstat(join(data.root, 'p1-terminal.json')), /ENOENT/);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('watchdog completes cleanup after verifier is killed following pre-spawn', async () => {
  const data = await fixture('hung');
  try {
    const verifier = spawn(process.execPath, data.argv, { stdio: 'ignore' });
    let preSpawnSeen = false;
    for (let n = 0; n < 80; n += 1) {
      try { await lstat(join(data.root, 'p1-pre-spawn.json')); preSpawnSeen = true; break; }
      catch { await delay(10); }
    }
    assert.equal(preSpawnSeen, true);
    verifier.kill('SIGKILL');
    await new Promise(done => verifier.once('exit', done));
    let terminal;
    for (let n = 0; n < 160; n += 1) {
      try { terminal = (await receipt(data.root, 'p1-terminal.json')).data; break; }
      catch { await delay(10); }
    }
    assert.ok(terminal, 'independent watchdog terminal absent');
    assert.equal(terminal.state, 'EXPLICIT_NO_GO');
    assert.equal(terminal.firstFailure, 'CONTROL_TIMEOUT');
    assert.equal(terminal.groupEmptyObserved, true);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('bad signature and occupied ARMED abort before watchdog spawn', async () => {
  const bad = await fixture('normal');
  try {
    await writeFile(bad.signaturePath, Buffer.alloc(64));
    const result = run(bad);
    assert.equal(result.status, 1, result.stderr);
    await assert.rejects(lstat(join(bad.root, 'p1-armed.json')), /ENOENT/);
  } finally { await rm(bad.root, { recursive: true, force: true }); }

  const occupied = await fixture('normal');
  try {
    await writeFile(join(occupied.root, 'p1-armed.json'), 'occupied', { mode: 0o600, flag: 'wx' });
    const result = run(occupied);
    assert.equal(result.status, 1, result.stderr);
    await assert.rejects(lstat(join(occupied.root, 'p1-pre-spawn.json')), /ENOENT/);
  } finally { await rm(occupied.root, { recursive: true, force: true }); }
});

test('operational entrypoints remain closed', () => {
  const verifier = spawnSync(process.execPath, [VERIFIER, '--operational'], { encoding: 'utf8', timeout: 1000 });
  const watchdog = spawnSync('/usr/bin/python3', ['-I', '-S', WATCHDOG, '--operational'],
    { encoding: 'utf8', timeout: 1000 });
  assert.equal(verifier.status, 2);
  assert.equal(watchdog.status, 2);
});
