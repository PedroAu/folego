import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { armAfterVerified, canonicalJcsSubset, verifyBoundRoles,
  verifyPreReadEnvelope, writeCanonicalArmed, requirePositiveQa } from
  '../qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/quality-q0-pre-read-verifier-r4.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const SCOPE = join(ROOT, 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope');
const verifier = join(SCOPE, 'quality-q0-pre-read-verifier-r4.mjs');
const qa = join(ROOT, 'qa/SAAS-01-AC10-H5-G0-Q0-QUALITY-ISOLATION-R2-SOURCE-QA-REVIEW-2026-12-02.md');
const role = name => join(SCOPE, name);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function decisionFixture(evidenceRoot, { sameKey = false } = {}) {
  const owner = generateKeyPairSync('ed25519');
  const reviewer = sameKey ? owner : generateKeyPairSync('ed25519');
  const roles = {
    unionPath: role('quality-isolated-union-r4.json'),
    gateBNamesPath: role('gate-b-name-candidates-R5.json'),
    selectionPath: role('test-selection-candidate-R5.json'),
    planPath: join(ROOT, 'qa/SAAS-01-AC10-H5-G0-QUALITY-ISOLATION-ADDENDUM-R2-2026-12-02.md'),
    scopeQaPath: qa,
    copierPath: role('quality-q0-copy-r4.py'),
    supervisorPath: role('quality-q0-supervisor-r2.py'),
    verifierPath: verifier,
  };
  const decision = {
    kind: 'H5_Q0_R4_OWNER_QA_DECISION', phase: 'Q0_COPY_ONLY',
    attemptId: 'a'.repeat(64), singleInvocation: true, zeroRetry: true,
    actions: ['READ_HASH_COPY_LITERAL_UNION'], sourceRoot: ROOT,
    copyRoot: join(ROOT, '../.folego-h5-g0-quality-r2-20261202-01'),
    evidenceRoot, maxPreparationSeconds: 1800, maxCleanupSeconds: 300,
    maxIncrementalBytes: 2 * 1024 ** 3, minimumFreeBytes: 6 * 1024 ** 3,
  };
  for (const [name, path] of Object.entries(roles)) {
    decision[name] = path;
    decision[name.replace(/Path$/, 'Sha256')] = hash(await readFile(path));
  }
  const decisionBytes = Buffer.from(JSON.stringify(decision));
  return { decisionBytes,
    ownerSignature: sign(null, decisionBytes, owner.privateKey),
    qaSignature: sign(null, decisionBytes, reviewer.privateKey),
    ownerPublicKeyPem: owner.publicKey.export({ type: 'spki', format: 'pem' }),
    qaPublicKeyPem: reviewer.publicKey.export({ type: 'spki', format: 'pem' }) };
}

test('two distinct synthetic keys pass envelope, NEEDS_WORK QA blocks pre-read proof', async () => {
  const fixture = await decisionFixture('/tmp/q0-r4-synthetic-evidence');
  const proof = verifyPreReadEnvelope(fixture);
  assert.match(proof.t0MonotonicNs, /^[0-9]+$/);
  await assert.rejects(verifyBoundRoles(proof), /POSITIVE_QA_REQUIRED/);
  await assert.rejects(armAfterVerified(proof, '/tmp'), /ROLES_NOT_VERIFIED/);
});

test('one key cannot occupy owner and QA roles', async () => {
  const fixture = await decisionFixture('/tmp/q0-r4-synthetic-evidence', { sameKey: true });
  assert.throws(() => verifyPreReadEnvelope(fixture), /SIGNATURE_OR_INPUT_INVALID/);
});

test('positive QA schema accepts only GO tied to all role hashes', async () => {
  const fixture = await decisionFixture('/tmp/q0-r4-synthetic-evidence');
  const d = JSON.parse(fixture.decisionBytes.toString('utf8'));
  const qa = { schema: 'folego-h5-q0-r4-positive-qa-v1',
    verdict: 'GO_QUALITY_SCOPE', unionSha256: d.unionSha256,
    gateBNamesSha256: d.gateBNamesSha256,
    selectionSha256: d.selectionSha256, planSha256: d.planSha256,
    copierSha256: d.copierSha256, supervisorSha256: d.supervisorSha256,
    verifierSha256: d.verifierSha256 };
  assert.equal(requirePositiveQa(Buffer.from(JSON.stringify(qa)), d).verdict,
    'GO_QUALITY_SCOPE');
  qa.verdict = 'NEEDS_WORK';
  assert.throws(() => requirePositiveQa(Buffer.from(JSON.stringify(qa)), d),
    /POSITIVE_QA_REQUIRED/);
  qa.verdict = 'GO_QUALITY_SCOPE';
  qa.copierSha256 = 'f'.repeat(64);
  assert.throws(() => requirePositiveQa(Buffer.from(JSON.stringify(qa)), d),
    /POSITIVE_QA_REQUIRED/);
});

test('JCS subset sorts ASCII keys and rejects noncanonical values', () => {
  assert.equal(canonicalJcsSubset({ z: 1, a: { y: true, b: 'x' } }),
    '{"a":{"b":"x","y":true},"z":1}');
  assert.throws(() => canonicalJcsSubset({ bad: 1.5 }), /JCS_VALUE_INVALID/);
  assert.throws(() => canonicalJcsSubset({ bad: 'é' }), /JCS_VALUE_INVALID/);
});

test('ARMED fixture bytes are canonical, fsynced/read back and exclusive', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'q0-r4-armed-'));
  try {
    const evidenceRoot = await realpath(temp);
    const armed = { kind: 'H5_Q0_R4_ARMED', attemptId: 'a'.repeat(64),
      evidenceRoot, t0MonotonicNs: '123456789', spawnStarted: false,
      preimageObserved: false };
    const receipt = await writeCanonicalArmed(evidenceRoot, armed);
    const raw = await readFile(receipt.path);
    assert.equal(raw.toString('utf8'), canonicalJcsSubset(armed));
    assert.equal(raw.includes(10), false);
    assert.equal((await stat(receipt.path)).mode & 0o777, 0o600);
    assert.equal(receipt.sha256, hash(raw));
    await assert.rejects(writeCanonicalArmed(evidenceRoot, armed), { code: 'EEXIST' });
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('operational verifier CLI refuses before source reads', () => {
  assert.throws(() => execFileSync(process.execPath, [verifier], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }), error => error.status === 2 && error.stderr.includes('Q0_R4_VERIFIER_NO_GO'));
});
