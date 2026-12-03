import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

const PYTHON = '/usr/bin/python3';
const WATCHDOG = resolve('qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-independent-watchdog-r10.py');

async function privateDir() {
  const path = await mkdtemp(join(tmpdir(), 'folego-g1-r10-'));
  await chmod(path, 0o700);
  return realpath(path);
}

async function receipt(path, id) {
  return JSON.parse(await readFile(join(path, `${id}-terminal.json`), 'utf8'));
}

function livePid(pid) {
  try {
    const state = execFileSync('/bin/ps', ['-o', 'stat=', '-p', String(pid)], {
      encoding: 'utf8', timeout: 1000,
    }).trim();
    return Boolean(state) && !state.startsWith('Z');
  } catch { return false; }
}

test('normal synthetic child exits with a durable PASS receipt', async () => {
  const dir = await privateDir();
  try {
    const run = spawnSync(PYTHON, [WATCHDOG, '--synthetic-watchdog', 'normal', dir, 'normal'], {
      encoding: 'utf8', timeout: 5000,
    });
    assert.equal(run.status, 0, run.stderr);
    const result = await receipt(dir, 'normal');
    assert.equal(result.status, 'SYNTHETIC_PASS');
    assert.equal(result.workerExit, 0);
    assert.deepEqual(result.liveMembersAfter, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('hung leader and descendant are stopped within synthetic budget', async () => {
  const dir = await privateDir();
  try {
    const run = spawnSync(PYTHON, [WATCHDOG, '--synthetic-watchdog', 'hung-tree', dir, 'hung'], {
      encoding: 'utf8', timeout: 5000,
    });
    assert.equal(run.status, 1, run.stderr);
    const result = await receipt(dir, 'hung');
    const pids = JSON.parse(await readFile(join(dir, 'hung-pids.json'), 'utf8'));
    assert.equal(result.status, 'SYNTHETIC_NO_GO');
    assert.equal(result.firstFailure, 'CONTROL_DEADLINE_OR_GROUP_SURVIVOR');
    assert.equal(result.termSent, true);
    assert.equal(livePid(pids.leader), false);
    assert.equal(livePid(pids.grandchild), false);
    assert.deepEqual(result.liveMembersAfter, []);
    assert.ok(result.elapsedMs <= 1500, JSON.stringify(result));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('descendant is stopped after its group leader exits', async () => {
  const dir = await privateDir();
  try {
    const run = spawnSync(PYTHON, [WATCHDOG, '--synthetic-watchdog', 'orphan-tree', dir, 'leader-exit'], {
      encoding: 'utf8', timeout: 5000,
    });
    assert.equal(run.status, 1, run.stderr);
    const result = await receipt(dir, 'leader-exit');
    const pids = JSON.parse(await readFile(join(dir, 'leader-exit-pids.json'), 'utf8'));
    assert.equal(result.status, 'SYNTHETIC_NO_GO');
    assert.equal(result.termSent, true);
    assert.equal(livePid(pids.grandchild), false);
    assert.deepEqual(result.liveMembersAfter, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('watchdog survives a synthetic launcher crash', async () => {
  const dir = await privateDir();
  try {
    const launcher = [
      'import os,subprocess,sys',
      'subprocess.Popen([sys.executable,sys.argv[1],"--synthetic-watchdog","normal",sys.argv[2],"orphan"],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,close_fds=True)',
      'os._exit(17)',
    ].join(';');
    const run = spawnSync(PYTHON, ['-c', launcher, WATCHDOG, dir], {
      encoding: 'utf8', timeout: 3000,
    });
    assert.equal(run.status, 17);
    let result;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      try { result = await receipt(dir, 'orphan'); break; }
      catch { await delay(25); }
    }
    assert.ok(result, 'watchdog terminal receipt was absent');
    assert.equal(result.status, 'SYNTHETIC_PASS');
    assert.deepEqual(result.liveMembersAfter, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('orphaned watchdog stops a hung descendant group', async () => {
  const dir = await privateDir();
  try {
    const launcher = [
      'import os,subprocess,sys',
      'subprocess.Popen([sys.executable,sys.argv[1],"--synthetic-watchdog","hung-tree",sys.argv[2],"orphan-hung"],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,close_fds=True)',
      'os._exit(17)',
    ].join(';');
    const run = spawnSync(PYTHON, ['-c', launcher, WATCHDOG, dir], {
      encoding: 'utf8', timeout: 3000,
    });
    assert.equal(run.status, 17);
    let result;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try { result = await receipt(dir, 'orphan-hung'); break; }
      catch { await delay(25); }
    }
    assert.ok(result, 'watchdog terminal receipt was absent');
    const pids = JSON.parse(await readFile(join(dir, 'orphan-hung-pids.json'), 'utf8'));
    assert.equal(result.status, 'SYNTHETIC_NO_GO');
    assert.equal(result.termSent, true);
    assert.equal(livePid(pids.leader), false);
    assert.equal(livePid(pids.grandchild), false);
    assert.deepEqual(result.liveMembersAfter, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('operational entrypoint remains closed', () => {
  const run = spawnSync(PYTHON, [WATCHDOG, '--operational'], {
    encoding: 'utf8', timeout: 1000,
  });
  assert.equal(run.status, 2);
});
