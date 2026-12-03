import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { chmod, lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

const GUARD = resolve('qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard');
const VERIFIER = join(GUARD, 'g1-external-verifier-r13.mjs');
const WATCHDOG = join(GUARD, 'g1-independent-watchdog-r13.py');
const EXECUTOR = join(GUARD, 'g1-authority-executor-r13.mjs');
const SUPERVISOR = join(GUARD, 'g1-supervisor-r13.mjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function livePid(pid) {
  try {
    const state = execFileSync('/bin/ps', ['-o', 'stat=', '-p', String(pid)], {
      encoding: 'utf8', timeout: 1000,
    }).trim();
    return Boolean(state) && !state.startsWith('Z');
  } catch { return false; }
}

async function fixture(mode) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'folego-g1-r13-')));
  await chmod(root, 0o700);
  const decisionPath = join(root, 'chain-decision.json');
  const signaturePath = join(root, 'chain-decision.sig');
  const publicKeyPath = join(root, 'chain-public.pem');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const decision = {
    kind: 'G1_R13_SYNTHETIC_DECISION', mode, attemptId: 'chain',
    receiptDir: root, decisionId: randomBytes(32).toString('hex'),
    singleInvocation: true, zeroRetry: true,
    controlMs: 500, cleanupMs: 500, wallMs: 1000,
    watchdogPath: WATCHDOG, watchdogSha256: sha(await readFile(WATCHDOG)),
    executorPath: EXECUTOR, executorSha256: sha(await readFile(EXECUTOR)),
    supervisorPath: SUPERVISOR, supervisorSha256: sha(await readFile(SUPERVISOR)),
    verifierPath: VERIFIER, verifierSha256: sha(await readFile(VERIFIER)),
    topology: { watchdogDetachedFromVerifier: true, watchdogSpawnsExecutor: true,
      executorNewSession: true, supervisorDetached: false,
      descendantInheritsGroup: true, escapeIsNoGo: true },
  };
  const bytes = Buffer.from(JSON.stringify(decision));
  await writeFile(decisionPath, bytes, { mode: 0o600, flag: 'wx' });
  await writeFile(signaturePath, sign(null, bytes, privateKey), { mode: 0o600, flag: 'wx' });
  await writeFile(publicKeyPath, publicKey.export({ type: 'spki', format: 'pem' }),
    { mode: 0o600, flag: 'wx' });
  return { root, decision, decisionPath, signaturePath, publicKeyPath, privateKey,
    argv: [VERIFIER, '--synthetic', mode, root, decisionPath, signaturePath, publicKeyPath] };
}

async function terminal(root) {
  return JSON.parse(await readFile(join(root, 'chain-terminal.json'), 'utf8'));
}

async function waitTerminal(root) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try { return await terminal(root); }
    catch { await delay(25); }
  }
  throw new Error('R13 terminal absent');
}

test('signed R13 chain writes linked ARMED receipts before normal completion', async () => {
  const data = await fixture('normal');
  try {
    const run = spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 5000 });
    assert.equal(run.status, 0, run.stderr);
    const preBytes = await readFile(join(data.root, 'chain-pre-spawn.json'));
    const verifierArmedBytes = await readFile(join(data.root, 'verifier-armed.json'));
    const executorArmedBytes = await readFile(join(data.root, 'executor-armed.json'));
    const pre = JSON.parse(preBytes.toString('utf8'));
    const verifierArmed = JSON.parse(verifierArmedBytes.toString('utf8'));
    const executor = JSON.parse(executorArmedBytes.toString('utf8'));
    const supervisor = JSON.parse(await readFile(join(data.root, 'supervisor-armed.json')));
    const result = await terminal(data.root);
    assert.equal(pre.spawnStarted, false);
    assert.equal(verifierArmed.state, 'ARMED');
    assert.equal(verifierArmed.spawnStarted, false);
    assert.equal(pre.verifierArmedSha256, sha(verifierArmedBytes));
    assert.equal(executor.verifierArmedSha256, sha(verifierArmedBytes));
    assert.equal(supervisor.verifierArmedSha256, sha(verifierArmedBytes));
    assert.equal(supervisor.executorArmedSha256, sha(executorArmedBytes));
    assert.equal(executor.state, 'ARMED');
    assert.equal(supervisor.state, 'ARMED');
    assert.equal(executor.preSpawnSha256, sha(preBytes));
    assert.equal(supervisor.preSpawnSha256, sha(preBytes));
    assert.equal(result.preSpawnSha256, sha(preBytes));
    assert.equal(result.verifierArmedSha256, sha(verifierArmedBytes));
    assert.equal(result.status, 'SYNTHETIC_PASS');
    assert.equal(result.decisionSha256, sha(Buffer.from(JSON.stringify(data.decision))));
    assert.equal(result.workerPgid, executor.executorPid);
    assert.equal(supervisor.executorPid, executor.executorPid);
    assert.deepEqual(result.liveMembersAfter, []);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('TERM-resistant R13 chain reaches KILL and leaves no fixture process', async () => {
  const data = await fixture('term-resistant');
  try {
    const run = spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 5000 });
    assert.equal(run.status, 1, run.stderr);
    const result = await terminal(data.root);
    const pids = JSON.parse(await readFile(join(data.root, 'chain-pids.json')));
    assert.equal(result.status, 'SYNTHETIC_NO_GO');
    assert.equal(result.termSent, true);
    assert.equal(result.killSent, true);
    assert.equal(pids.supervisorPgid, pids.executor);
    assert.equal(livePid(pids.executor), false);
    assert.equal(livePid(pids.supervisor), false);
    assert.equal(livePid(pids.fixture), false);
    assert.equal(livePid(pids.grandchild), false);
    assert.deepEqual(result.liveMembersAfter, []);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('watchdog survives verifier crash after ARMED and closes hung group', async () => {
  const data = await fixture('hung-tree');
  try {
    const verifier = spawn(process.execPath, data.argv, { stdio: 'ignore' });
    let pre;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try { pre = await readFile(join(data.root, 'chain-pre-spawn.json')); break; }
      catch { await delay(10); }
    }
    assert.ok(pre, 'pre-spawn receipt absent');
    verifier.kill('SIGKILL');
    await new Promise(done => verifier.once('exit', done));
    const result = await waitTerminal(data.root);
    const pids = JSON.parse(await readFile(join(data.root, 'chain-pids.json')));
    assert.equal(result.status, 'SYNTHETIC_NO_GO');
    assert.equal(result.termSent, true);
    assert.equal(livePid(pids.executor), false);
    assert.equal(livePid(pids.supervisor), false);
    assert.equal(livePid(pids.grandchild), false);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('escaped fixture descendant is rejected, not promoted to PASS', async () => {
  const data = await fixture('escaped-tree');
  try {
    const run = spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 5000 });
    assert.equal(run.status, 1, run.stderr);
    const result = await terminal(data.root);
    const pids = JSON.parse(await readFile(join(data.root, 'chain-pids.json')));
    assert.equal(result.status, 'SYNTHETIC_NO_GO');
    assert.equal(result.firstFailure, 'ESCAPED_SESSION');
    assert.equal(result.escapedFixturePid, pids.grandchild);
    for (let attempt = 0; attempt < 40 && livePid(pids.grandchild); attempt += 1) await delay(10);
    assert.equal(livePid(pids.grandchild), false);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('signed watchdog hash drift refuses before watchdog spawn', async () => {
  const data = await fixture('normal');
  try {
    data.decision.watchdogSha256 = '0'.repeat(64);
    const bytes = Buffer.from(JSON.stringify(data.decision));
    await writeFile(data.decisionPath, bytes);
    await writeFile(data.signaturePath, sign(null, bytes, data.privateKey));
    const run = spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 3000 });
    assert.equal(run.status, 1, run.stderr);
    await assert.rejects(lstat(join(data.root, 'chain-pre-spawn.json')), /ENOENT/);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('abrupt watchdog death is classified INDETERMINATE with first failure', async () => {
  const data = await fixture('watchdog-crash');
  try {
    const run = spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 3000 });
    assert.equal(run.status, 1, run.stderr);
    const pre = JSON.parse(await readFile(join(data.root, 'chain-pre-spawn.json')));
    const verifierArmedBytes = await readFile(join(data.root, 'verifier-armed.json'));
    const verifierArmed = JSON.parse(verifierArmedBytes.toString('utf8'));
    const indeterminate = JSON.parse(await readFile(join(data.root, 'chain-indeterminate.json')));
    assert.equal(pre.spawnStarted, false);
    assert.equal(pre.verifierArmedSha256, sha(verifierArmedBytes));
    assert.equal(verifierArmed.state, 'ARMED');
    assert.equal(verifierArmed.spawnStarted, false);
    assert.equal(indeterminate.state, 'INDETERMINATE');
    assert.equal(indeterminate.firstFailure, 'WATCHDOG_EXIT_WITHOUT_TERMINAL');
    assert.equal(indeterminate.exit.code, 71);
    await assert.rejects(lstat(join(data.root, 'executor-armed.json')), /ENOENT/);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('FD token write failure cleans a spawned executor group', async () => {
  const data = await fixture('token-write-fail');
  try {
    const run = spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 3000 });
    assert.equal(run.status, 1, run.stderr);
    const result = await terminal(data.root);
    assert.equal(result.status, 'INDETERMINATE');
    assert.equal(result.firstFailure, 'FD_TOKEN_WRITE_FAILED');
    assert.match(result.failureDetail, /FD_TOKEN_WRITE_INJECTED/);
    assert.deepEqual(result.liveMembersAfter, []);
    assert.equal(livePid(result.workerPid), false);
    await assert.rejects(lstat(join(data.root, 'supervisor-armed.json')), /ENOENT/);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('FD5 rejects a mismatched exact executor ARMED digest before fixture spawn', async () => {
  const data = await fixture('fd5-hash-mismatch');
  try {
    const run = spawnSync(process.execPath, data.argv, { encoding: 'utf8', timeout: 3000 });
    assert.equal(run.status, 1, run.stderr);
    const result = await terminal(data.root);
    assert.equal(result.status, 'SYNTHETIC_NO_GO');
    assert.equal(result.firstFailure, 'WORKER_NONZERO');
    const executorArmed = JSON.parse(await readFile(join(data.root, 'executor-armed.json')));
    assert.equal(executorArmed.state, 'ARMED');
    await assert.rejects(lstat(join(data.root, 'supervisor-armed.json')), /ENOENT/);
    await assert.rejects(lstat(join(data.root, 'chain-pids.json')), /ENOENT/);
    assert.deepEqual(result.liveMembersAfter, []);
  } finally { await rm(data.root, { recursive: true, force: true }); }
});

test('all real entrypoints remain closed', () => {
  for (const [path, command] of [[VERIFIER, process.execPath],
    [EXECUTOR, process.execPath], [SUPERVISOR, process.execPath],
    [WATCHDOG, '/usr/bin/python3']]) {
    const run = spawnSync(command, [path, '--operational'], { timeout: 1000, encoding: 'utf8' });
    assert.equal(run.status, 2, path);
  }
});
