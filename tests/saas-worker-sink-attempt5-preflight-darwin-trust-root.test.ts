import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
// @ts-expect-error Disconnected ESM has no declaration artifact.
import * as mod from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-trust-root-core.mjs';
// @ts-expect-error Disconnected ESM has no declaration artifact.
import * as wrapper from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-trust-root.mjs';
const f = Object.freeze;
const sha = (v: Buffer) => createHash('sha256').update(v).digest('hex');
const encode = (v: unknown) => Buffer.from(JSON.stringify(v) + '\n');
const PUBLIC = '302a300506032b6570032100d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
function fixture(bundleExtra = {}, manifestExtra = {}) {
  const fingerprint = sha(Buffer.from(PUBLIC, 'hex'));
  const bundleBytes = encode({ recordType: 'ATTEMPT_5_GATE_B_TRUST_BUNDLE', schemaVersion: 1, generation: '7', entries: [{ keyId: 'rfc-public', algorithm: 'Ed25519', publicSpkiDerHex: PUBLIC, publicSpkiSha256: fingerprint, issuedNotBefore: '2026-01-01T00:00:00.000Z', issuedNotAfter: '2027-01-01T00:00:00.000Z', status: 'active', purpose: 'FOLEGO/SAAS-01/ATTEMPT-5/PREFLIGHT-AUTHORITY/v1' }], ...bundleExtra });
  const manifestBytes = encode({ recordType: 'ATTEMPT_5_GATE_B_INSTALLATION_MANIFEST', schemaVersion: 1, generation: '7', bundleSha256: sha(bundleBytes), keys: [{ keyId: 'rfc-public', publicSpkiSha256: fingerprint }], helperSha256: 'a'.repeat(64), buildIdentity: 'SYNTHETIC', signingIdentity: 'SYNTHETIC', policyVersion: 1, ...manifestExtra });
  const identity = (bytes: Buffer) => f({ dev: '18446744073709551614', ino: bytes === bundleBytes ? '100' : '101', type: 'REGULAR', uid: 0, gid: 80, mode: 0o444, nlink: 1, size: String(bytes.length), mtimeNs: '1', ctimeNs: '2', atimeNs: '3' });
  return f({ bundleBytes, manifestBytes, rootBefore: identity(bundleBytes), rootAfter: identity(bundleBytes), manifestBefore: identity(manifestBytes), manifestAfter: identity(manifestBytes), ancestry: f({ rootOwned: true, noGroupOtherWrite: true, aclObserved: true, noWritableAcl: true, mountStable: true, descriptorRelative: true }) });
}
function harness(observed: Record<string, unknown> = fixture(), overrides = {}) {
  const calls: string[] = [];
  return { calls, core: mod.createAttempt5DarwinTrustRootCore(f({ administrativeGid: 80, syscalls: f({
    readInstallation: () => { calls.push('read'); return observed; },
    observeAdministrativeGeneration: () => f({ generation: '7', independentlyApproved: true, rollbackProtected: true }),
    revalidateInstallation: () => { calls.push('revalidate'); return f({ rootIdentity: observed.rootAfter, manifestIdentity: observed.manifestAfter, generation: '7' }); }, ...overrides,
  }) })) };
}
test('RED-TRUST: installation canonical byte/facts model is non-authorizing and no public material leaks', async () => {
  const h = harness(); assert.equal(h.calls.length, 0); const result = await h.core.validateInstallation();
  assert.equal(result.outcome, 'TRUST_BYTES_VALIDATED_NOT_AUTHORIZED'); assert.equal(result.generation, '7'); assert.equal(result.runInput, null);
  assert.equal(result.keyCount, 1); assert.equal(JSON.stringify(result).includes(PUBLIC), false); assert.equal(result.gateBRealAuthorized, false);
  assert.deepEqual(h.calls, ['read', 'revalidate']); assert.equal((await h.core.validateInstallation()).reasonCode, 'ALREADY_ATTEMPTED');
});
test('trust rejects identity/perms/ACL/mount/short reads and generation/manifest/fingerprint drift', async () => {
  const good = fixture();
  const cases = [f({ ...good, rootAfter: f({ ...good.rootAfter, ino: '102' }) }), f({ ...good, rootBefore: f({ ...good.rootBefore, nlink: 2 }) }),
    f({ ...good, rootBefore: f({ ...good.rootBefore, mode: 0o644 }) }), f({ ...good, ancestry: f({ ...good.ancestry, aclObserved: false }) }),
    f({ ...good, ancestry: f({ ...good.ancestry, mountStable: false }) }), f({ ...good, bundleBytes: good.bundleBytes.subarray(1) }),
    f({ ...good, bundleBytes: Buffer.alloc(16385) }), fixture({ generation: '6' }), fixture({}, { bundleSha256: 'b'.repeat(64) }),
    fixture({}, { keys: [{ keyId: 'rfc-public', publicSpkiSha256: 'b'.repeat(64) }] })];
  for (const input of cases) assert.equal((await harness(input).core.validateInstallation()).outcome, 'BLOCKED_NOT_AUTHORIZED');
  for (const overrides of [{ observeAdministrativeGeneration: () => f({ generation: '6', independentlyApproved: true, rollbackProtected: true }) },
    { observeAdministrativeGeneration: () => f({ generation: '7', independentlyApproved: true, rollbackProtected: false }) },
    { revalidateInstallation: () => f({ rootIdentity: good.rootAfter, manifestIdentity: good.manifestAfter, generation: '8' }) }]) assert.equal((await harness(good, overrides).core.validateInstallation()).outcome, 'BLOCKED_NOT_AUTHORIZED');
});
test('trust rejects hostile syscall values and config without trap or raw error leakage', async () => {
  let traps = 0; const hostile = f(Object.defineProperty({}, 'then', { get() { traps++; throw Error('/raw/then'); } }));
  const result = await harness(fixture(), { readInstallation: () => hostile }).core.validateInstallation();
  assert.equal(result.reasonCode, 'TRUST_UNAVAILABLE'); assert.equal(JSON.stringify(result).includes('/raw/'), false);
  for (const c of [new Proxy({}, { get() { traps++; } }), f({ syscalls: {}, administrativeGid: 80, extra: 1 }), f({ then() { traps++; } })]) assert.throws(() => mod.createAttempt5DarwinTrustRootCore(c), /CONFIG_INVALID/);
  assert.equal(traps, 0);
});
test('literal zero-arg wrapper is unavailable before I/O; source import graph contains no operational imports', () => {
  assert.equal(wrapper.ATTEMPT5_TRUST_ROOT_PATH, '/Library/Application Support/Folego/SAAS-01/attempt5/trust-root-v1.json');
  for (const args of [[undefined], [{}], [1, 2]]) assert.throws(() => wrapper.createAttempt5DarwinTrustRootWrapper(...args), /CONFIGURATION_FORBIDDEN/);
  assert.equal(wrapper.createAttempt5DarwinTrustRootWrapper().validateInstallation().reasonCode, 'CAPABILITY_UNAVAILABLE');
  // Text reads inspect repository source only, never the literal installation paths.
  for (const name of ['trust-root', 'trust-root-core', 'file-identity', 'ed25519-core', 'receipt', 'cleanup']) {
    const source = readFileSync(new URL(`../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-${name}.mjs`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from ['"]node:(?:fs|child_process|net|dns|os|process|timers)|process\.(?:env|argv|cwd|platform)|Date\.now|setTimeout|setInterval|queueMicrotask|import\(/);
  }
});
