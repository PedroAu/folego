import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { armAfterVerified, verifyBoundRoles, verifyPreReadEnvelope } from
  '../qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/quality-q0-pre-read-verifier-r3.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const SCOPE = join(ROOT, 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope');
const verifier = join(SCOPE, 'quality-q0-pre-read-verifier-r3.mjs');
const qa = join(ROOT, 'qa/SAAS-01-AC10-H5-G0-Q0-QUALITY-ISOLATION-R2-SOURCE-QA-REVIEW-2026-12-02.md');
const role = (name) => join(SCOPE, name);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture(evidenceRoot) {
  const owner = generateKeyPairSync('ed25519');
  const reviewer = generateKeyPairSync('ed25519');
  const bytes = async path => readFile(path);
  const roles = {
    unionPath: role('quality-isolated-union-r3.json'),
    gateBNamesPath: role('gate-b-name-candidates-R5.json'),
    selectionPath: role('test-selection-candidate-R5.json'),
    planPath: join(ROOT, 'qa/SAAS-01-AC10-H5-G0-QUALITY-ISOLATION-ADDENDUM-R2-2026-12-02.md'),
    scopeQaPath: qa,
    copierPath: role('quality-q0-copy-r3.py'),
    supervisorPath: role('quality-q0-supervisor-r2.py'),
    verifierPath: verifier,
  };
  const decision = {
    kind: 'H5_Q0_R3_OWNER_QA_DECISION', phase: 'Q0_COPY_ONLY',
    attemptId: 'a'.repeat(64), singleInvocation: true, zeroRetry: true,
    actions: ['READ_HASH_COPY_LITERAL_UNION'],
    sourceRoot: ROOT,
    copyRoot: join(ROOT, '../.folego-h5-g0-quality-r2-20261202-01'),
    evidenceRoot,
    maxPreparationSeconds: 1800, maxCleanupSeconds: 300,
    maxIncrementalBytes: 2 * 1024 ** 3, minimumFreeBytes: 6 * 1024 ** 3,
  };
  for (const [name, path] of Object.entries(roles)) {
    decision[name] = path;
    decision[name.replace(/Path$/, 'Sha256')] = hash(await bytes(path));
  }
  const decisionBytes = Buffer.from(JSON.stringify(decision));
  const signature = key => sign(null, decisionBytes, key.privateKey);
  return { decision, decisionBytes, ownerSignature: signature(owner),
    qaSignature: signature(reviewer),
    ownerPrivateKey: owner.privateKey, qaPrivateKey: reviewer.privateKey,
    ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }),
    qaPublicKeyPem: reviewer.publicKey.export({ type: 'spki', format: 'pem' }) };
}

test('two synthetic signatures bind exact roles before ARMED', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'q0-r3-authority-'));
  try {
    const root = await realpath(temp);
    const sample = await fixture(root);
    const proof = verifyPreReadEnvelope(sample);
    await verifyBoundRoles(proof); // Reads only scope/QA/source role files, never listed source.
    const armed = await armAfterVerified(proof, root);
    assert.match(armed.sha256, /^[0-9a-f]{64}$/);
    assert.equal((await stat(armed.path)).mode & 0o777, 0o600);
    await assert.rejects(armAfterVerified(proof, root), { code: 'EEXIST' });
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('owner signature alone cannot authorize', async () => {
  const sample = await fixture('/tmp/q0-r3-synthetic-evidence');
  sample.qaSignature = Buffer.alloc(64);
  assert.throws(() => verifyPreReadEnvelope(sample), /SIGNATURE/);
});

test('forged proof cannot reach role verification or ARMED', async () => {
  const proof = { decision: { evidenceRoot: '/tmp' }, decisionSha256: 'a'.repeat(64) };
  await assert.rejects(verifyBoundRoles(proof), /PROOF_INVALID/);
  await assert.rejects(armAfterVerified(proof, '/tmp'), /ROLES_NOT_VERIFIED/);
});

test('signed decision with changed literal union hash is rejected', async () => {
  const sample = await fixture('/tmp/q0-r3-synthetic-evidence');
  const changed = { ...sample.decision, unionSha256: 'f'.repeat(64) };
  const changedBytes = Buffer.from(JSON.stringify(changed));
  sample.decisionBytes = changedBytes;
  sample.ownerSignature = sign(null, changedBytes, sample.ownerPrivateKey);
  sample.qaSignature = sign(null, changedBytes, sample.qaPrivateKey);
  assert.throws(() => verifyPreReadEnvelope(sample), /DECISION_unionSha256_MISMATCH/);
});

test('operational verifier CLI refuses with unfrozen pins', async () => {
  assert.throws(() => execFileSync(process.execPath, [verifier], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }), error => error.status === 2 && error.stderr.includes('Q0_R3_VERIFIER_NO_GO'));
});
