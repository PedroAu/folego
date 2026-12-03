import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { verifyR11TopologyEnvelope } from '../qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-r11-authority-topology.mjs';

const GUARD = resolve('qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard');
const WATCHDOG = join(GUARD, 'g1-independent-watchdog-r11.py');
const AUTHORITY = join(GUARD, 'g1-r11-authority-topology.mjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture() {
  const sourceHash = hash(await readFile(WATCHDOG));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const decision = {
    kind: 'H5_R11_WATCHDOG_TOPOLOGY_DECISION', gate: 'P1',
    decisionId: 'c'.repeat(64), singleInvocation: true, zeroRetry: true,
    watchdogPath: WATCHDOG, watchdogSha256: sourceHash,
    verifierPath: join(GUARD, 'g1-external-verifier-r11.mjs'),
    verifierSha256: 'a'.repeat(64),
    executorPath: join(GUARD, 'g1-authority-executor-r11.mjs'),
    executorSha256: 'b'.repeat(64),
    watchdogReceiptDir: join(GUARD, `p1-r11-${'c'.repeat(64)}-watchdog`),
    controlMs: 15000, cleanupMs: 10000, wallMs: 25000,
    topology: {
      watchdog: { independent: true, spawnsExecutor: true, detachedFromVerifier: true },
      executor: { newSession: true, processGroupLeader: true, spawnedByWatchdog: true },
      supervisor: { detached: false, spawnedByExecutor: true, inheritsExecutorGroup: true },
      sandboxDescendants: { inheritSupervisorGroup: true, escapeIsNoGo: true },
    },
  };
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const verify = async value => {
    const decisionBytes = Buffer.from(JSON.stringify(value));
    const signature = sign(null, decisionBytes, privateKey);
    return verifyR11TopologyEnvelope({ decisionBytes, signature,
      publicKeyPem, expectedWatchdogSha256: sourceHash });
  };
  return { sourceHash, privateKey, publicKeyPem, decision, verify };
}

test('signed topology binds the watchdog source and single process group', async () => {
  const data = await fixture();
  const result = await data.verify(data.decision);
  assert.equal(result.decision.watchdogSha256, data.sourceHash);
  assert.equal(result.decision.topology.supervisor.detached, false);
  assert.equal(result.decisionSha256.length, 64);
});

test('a signed detached supervisor is rejected', async () => {
  const data = await fixture();
  const changed = structuredClone(data.decision);
  changed.topology.supervisor.detached = true;
  await assert.rejects(data.verify(changed), /TOPOLOGY_INVALID/);
});

test('a signed watchdog hash or wall budget change is rejected', async () => {
  const data = await fixture();
  const changedHash = structuredClone(data.decision);
  changedHash.watchdogSha256 = '0'.repeat(64);
  await assert.rejects(data.verify(changedHash), /SCHEMA_INVALID/);
  const changedBudget = structuredClone(data.decision);
  changedBudget.wallMs += 1;
  await assert.rejects(data.verify(changedBudget), /SCHEMA_INVALID/);
});

test('a tampered signature is rejected', async () => {
  const data = await fixture();
  const decisionBytes = Buffer.from(JSON.stringify(data.decision));
  const signature = sign(null, decisionBytes, data.privateKey);
  signature[0] ^= 1;
  await assert.rejects(verifyR11TopologyEnvelope({ decisionBytes, signature,
    publicKeyPem: data.publicKeyPem,
    expectedWatchdogSha256: data.sourceHash }), /SIGNATURE_INVALID/);
});

test('direct authority entrypoint refuses operation', () => {
  const run = spawnSync(process.execPath, [AUTHORITY], { encoding: 'utf8', timeout: 1000 });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /G1_R11_NO_GO/);
  assert.equal(dirname(AUTHORITY), GUARD);
});
