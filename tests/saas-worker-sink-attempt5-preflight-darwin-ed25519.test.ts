import assert from 'node:assert/strict';
import { createHash, createPublicKey } from 'node:crypto';
import test from 'node:test';
// @ts-expect-error Disconnected ESM has no declaration artifact.
import * as mod from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-ed25519-core.mjs';
const f = Object.freeze;
const DOMAIN = 'FOLEGO/SAAS-01/ATTEMPT-5/PREFLIGHT-AUTHORITY/v1';
// RFC 8032 section 7.1 TEST 1, public data only. No signing or key generation.
const PUBLIC = '302a300506032b6570032100d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
const SIGNATURE = 'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b';
function authorityBytes() {
  const names = ['checker', 'enforcement', 'helper', 'runner', 'parentOps', 'childOps', 'sourceSet', 'reviewSet', 'probePlan', 'profilePolicy', 'rootPolicy', 'sandboxExec', 'node'];
  return Buffer.from(JSON.stringify({ recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY', schemaVersion: 1,
    attemptId: 'attempt-5', purpose: 'SEATBELT_CONFINEMENT_PREFLIGHT_ONLY', status: 'AUTHORIZED_ONE_SHOT',
    authorizationReference: 'synthetic-only', command: 'node qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs --preflight-confinement',
    commandSha256: 'a'.repeat(64), issuedAt: '2026-10-25T12:00:00.000Z', notBefore: '2026-10-25T12:00:00.000Z', expiresAt: '2026-10-25T13:00:00.000Z',
    oneShot: true, automaticRerunAllowed: false, budgetMs: 20000, hashes: Object.fromEntries(names.map(n => [n + 'Sha256', 'b'.repeat(64)])),
    host: { platform: 'darwin', arch: 'arm64', build: 'SYNTHETIC' }, scope: { converterImportAllowed: false, runtimeAllowed: false, attemptExecutionAllowed: false } }) + '\n');
}
function envelope(extra = {}) { return Buffer.from(JSON.stringify({ recordType: 'ATTEMPT_5_GATE_B_DETACHED_COMMITMENT', schemaVersion: 1,
  algorithm: 'Ed25519', domain: DOMAIN, keyId: 'public-fixture', authoritySha256: createHash('sha256').update(authorityBytes()).digest('hex'), signatureHex: SIGNATURE, ...extra }) + '\n'); }
function harness(overrides = {}) {
  const calls: unknown[][] = [];
  return { calls, core: mod.createAttempt5DarwinEd25519Core(f({
    selectTrustedKey: () => f({ installationValidated: true, keyId: 'public-fixture', status: 'active', purpose: DOMAIN, publicSpkiDerHex: PUBLIC, issuedNotBefore: '2026-01-01T00:00:00.000Z', issuedNotAfter: '2027-01-01T00:00:00.000Z' }),
    verifyPublic: (...args: unknown[]) => { calls.push(args); return true; }, ...overrides,
  })) };
}
test('RED-ED25519: exact protocol framing with a double never grants authorization', () => {
  const h = harness(); assert.equal(h.calls.length, 0);
  const result = h.core.verifyCommitment(authorityBytes(), envelope());
  assert.equal(result.outcome, 'VERIFIED_BYTES_NOT_AUTHORIZED'); assert.equal(result.runInput, null);
  for (const [name, value] of Object.entries(result)) if (name.endsWith('Authorized') || name === 'committedPass') assert.equal(value, false);
  const [algorithm, message, key, signature] = h.calls[0]; assert.equal(algorithm, null);
  assert.equal((message as Buffer).toString('utf8'), `${DOMAIN}\0Ed25519\0public-fixture\0${createHash('sha256').update(authorityBytes()).digest('hex')}\n`);
  assert.equal((key as ReturnType<typeof createPublicKey>).type, 'public'); assert.equal((key as ReturnType<typeof createPublicKey>).asymmetricKeyType, 'ed25519');
  assert.equal((signature as Buffer).length, 64);
  assert.equal(JSON.stringify(result).includes(SIGNATURE), false); assert.equal(JSON.stringify(result).includes(PUBLIC), false);
  assert.equal(h.core.verifyCommitment(authorityBytes(), envelope()).reasonCode, 'ALREADY_ATTEMPTED');
});
test('real primitive verifies only public RFC8032 vectors, altered bytes fail', () => {
  assert.equal(mod.verifyAttempt5DarwinEd25519PublicVector(PUBLIC, Buffer.alloc(0), SIGNATURE), true);
  assert.equal(mod.verifyAttempt5DarwinEd25519PublicVector(PUBLIC, Buffer.from('changed'), SIGNATURE), false);
  assert.equal(mod.verifyAttempt5DarwinEd25519PublicVector(PUBLIC, Buffer.alloc(0), '0'.repeat(128)), false);
  assert.equal(mod.verifyAttempt5DarwinEd25519PublicVector(PUBLIC, Buffer.alloc(0), SIGNATURE.slice(2)), false);
  assert.equal(mod.verifyAttempt5DarwinEd25519PublicVector('302a300506032b656e032100' + '00'.repeat(32), Buffer.alloc(0), SIGNATURE), false);
});
test('envelope canonical limits, domain/digest, duplicate/extra/BOM/CR/UTF8 reject terminally', () => {
  const canonical = envelope();
  const cases: Array<[Buffer, string?]> = [[envelope({ domain: 'wrong' }), 'DOMAIN_MISMATCH'], [envelope({ authoritySha256: 'c'.repeat(64) }), 'DIGEST_MISMATCH'],
    [envelope({ algorithm: 'RSA' })], [envelope({ signatureHex: 'ff' })], [envelope({ extra: true })],
    [Buffer.from(' ' + canonical)], [Buffer.from(canonical.toString().replace('{', '{"schemaVersion":1,'))],
    [Buffer.concat([Buffer.from([239, 187, 191]), canonical])], [Buffer.from(canonical.toString().replace('\n', '\r\n'))], [Buffer.from([0xc3, 0x28])], [Buffer.alloc(2049)]];
  for (const [bytes, reason] of cases) { const h = harness(); const r = h.core.verifyCommitment(authorityBytes(), bytes);
    assert.equal(r.outcome, 'BLOCKED_NOT_AUTHORIZED'); if (reason) assert.equal(r.reasonCode, reason); assert.equal(h.calls.length, 0);
    assert.equal(h.core.verifyCommitment(authorityBytes(), canonical).reasonCode, 'ALREADY_ATTEMPTED'); }
});
test('key status/public-only/purpose and hostile inputs fail without raw leaks or traps', () => {
  let traps = 0;
  for (const status of ['revoked', 'retired']) { const h = harness({ selectTrustedKey: () => f({ installationValidated: true, keyId: 'public-fixture', status, purpose: DOMAIN, publicSpkiDerHex: PUBLIC, issuedNotBefore: '2026-01-01T00:00:00.000Z', issuedNotAfter: '2027-01-01T00:00:00.000Z' }) });
    assert.equal(h.core.verifyCommitment(authorityBytes(), envelope()).reasonCode, 'KEY_REVOKED'); assert.equal(h.calls.length, 0); }
  for (const override of [{ selectTrustedKey: () => null }, { verifyPublic: () => false }, { verifyPublic: () => { throw Error('/raw/private'); } },
    { selectTrustedKey: () => f({ installationValidated: true, keyId: 'public-fixture', status: 'active', purpose: 'other', publicSpkiDerHex: PUBLIC, issuedNotBefore: '2026-01-01T00:00:00.000Z', issuedNotAfter: '2027-01-01T00:00:00.000Z' }) },
    { selectTrustedKey: () => f({ installationValidated: true, keyId: 'public-fixture', status: 'active', purpose: DOMAIN, publicSpkiDerHex: 'PRIVATE KEY' }) }]) {
    const result = harness(override).core.verifyCommitment(authorityBytes(), envelope()); assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(JSON.stringify(result).includes('/raw/'), false);
  }
  const proxy = new Proxy({}, { get() { traps++; throw Error('trap'); } });
  const getter = f(Object.defineProperty({}, 'selectTrustedKey', { get() { traps++; throw Error('trap'); } }));
  for (const c of [proxy, getter, f({ selectTrustedKey() {}, verifyPublic() {}, [Symbol()]: true }), f({ toJSON() { traps++; } }), f({ then() { traps++; } })]) assert.throws(() => mod.createAttempt5DarwinEd25519Core(c), /CONFIG_INVALID/);
  assert.equal(traps, 0);
});

test('key issuance window, alias mutation, native promise and thenable values cannot upgrade the core', () => {
  const a = authorityBytes(); const e = envelope();
  const h = harness({ selectTrustedKey: () => { a.fill(0); e.fill(0); return f({ installationValidated: true, keyId: 'public-fixture',
    status: 'active', purpose: DOMAIN, publicSpkiDerHex: PUBLIC, issuedNotBefore: '2026-01-01T00:00:00.000Z', issuedNotAfter: '2027-01-01T00:00:00.000Z' }); } });
  assert.equal(h.core.verifyCommitment(a, e).outcome, 'VERIFIED_BYTES_NOT_AUTHORIZED');
  for (const extra of [{ issuedNotBefore: '2027-01-01T00:00:00.000Z' }, { issuedNotAfter: '2026-01-01T00:00:00.000Z' }]) {
    const result = harness({ selectTrustedKey: () => f({ installationValidated: true, keyId: 'public-fixture', status: 'active', purpose: DOMAIN,
      publicSpkiDerHex: PUBLIC, issuedNotBefore: '2026-01-01T00:00:00.000Z', issuedNotAfter: '2027-01-01T00:00:00.000Z', ...extra }) }).core.verifyCommitment(authorityBytes(), envelope());
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED');
  }
  const p2 = '302a300506032b65700321003d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c';
  const s2 = '92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00';
  assert.equal(mod.verifyAttempt5DarwinEd25519PublicVector(p2, Buffer.from('72', 'hex'), s2), true);
  let traps = 0; const thenable = f(Object.defineProperty({}, 'then', { get() { traps++; throw Error('/raw/then'); } }));
  for (const override of [{ selectTrustedKey: () => thenable }, { verifyPublic: () => thenable }, { verifyPublic: async () => false }]) assert.equal(harness(override).core.verifyCommitment(authorityBytes(), envelope()).outcome, 'BLOCKED_NOT_AUTHORIZED');
  assert.equal(traps, 0);
});

test('selected public entry must bind the exact envelope keyId, without alternative lookup', () => {
  const h = harness(); const result = h.core.verifyCommitment(authorityBytes(), envelope({ keyId: 'another-public-id' }));
  assert.equal(result.reasonCode, 'KEY_UNKNOWN'); assert.equal(h.calls.length, 0);
});
