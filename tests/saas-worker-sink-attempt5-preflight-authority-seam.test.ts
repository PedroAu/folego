import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import * as seamModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-authority-seam.mjs';

const { ATTEMPT5_PREFLIGHT_AUTHORITY_SEAM_PORTS,
  createAttempt5ConverterPreflightAuthoritySeam } = seamModule;
const HEX = ['a', 'b', 'c', 'd', 'e', 'f'].map(value => value.repeat(64));
const HASH_KEYS = ['checkerSha256', 'enforcementSha256', 'helperSha256', 'runnerSha256',
  'parentOpsSha256', 'childOpsSha256', 'sourceSetSha256', 'reviewSetSha256',
  'probePlanSha256', 'profilePolicySha256', 'rootPolicySha256', 'sandboxExecSha256',
  'nodeSha256'] as const;
const COMMAND =
  'node qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs --preflight-confinement';

function deepFreeze<T>(value: T, seen = new Set<unknown>()): T {
  if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

function authority(reference = 'owner-release-2026-10-25-host-ops-01') {
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY', schemaVersion: 1, attemptId: 'attempt-5',
    purpose: 'SEATBELT_CONFINEMENT_PREFLIGHT_ONLY', status: 'AUTHORIZED_ONE_SHOT',
    authorizationReference: reference, command: COMMAND, commandSha256: HEX[0],
    issuedAt: '2026-10-25T12:00:00.000Z', notBefore: '2026-10-25T12:00:00.000Z',
    expiresAt: '2026-10-25T13:00:00.000Z', oneShot: true,
    automaticRerunAllowed: false, budgetMs: 20_000,
    hashes: Object.fromEntries(HASH_KEYS.map((key, index) => [key, HEX[index % HEX.length]])),
    host: { platform: 'darwin', arch: 'arm64', build: '25G83' },
    scope: { converterImportAllowed: false, runtimeAllowed: false, attemptExecutionAllowed: false },
  });
}

function envelope(candidate = authority()) {
  return deepFreeze({ authorityBytes: [1, 2, 3, 4], authority: candidate,
    fileFacts: { type: 'regular', ownerMatches: true, mode0600: true, symlink: false,
      devInoStable: true, bytes: 4 },
    externalCommitment: { recordType: 'ATTEMPT_5_PREFLIGHT_EXTERNAL_COMMITMENT', schemaVersion: 1,
      trustRootId: 'caller-root', verificationMethod: 'PINNED_EXTERNAL_COMMITMENT_V1',
      authoritySha256: HEX[5], commitmentSha256: HEX[4] },
    observedNow: '2026-10-25T12:30:00.000Z' });
}

function callerConfiguration(verifier: (...args: unknown[]) => unknown) {
  const calls: string[] = [];
  const ports = deepFreeze({
    sha256AuthorityBytes: async () => { calls.push('sha'); return HEX[5]; },
    validateAuthorityFileFacts: async () => { calls.push('file'); return deepFreeze({
      status: 'SAFE', authoritySha256: HEX[5] }); },
    verifyPinnedExternalCommitment: verifier,
    observeAuthorityWindow: async (value: unknown) => { calls.push('window'); return value; },
    observeBoundIdentities: async (value: unknown) => { calls.push('identities'); return value; },
    observeReceiptAndProofAbsence: async () => { calls.push('absence'); return deepFreeze({
      receiptExists: false, proofExists: false }); },
  });
  const trustRoot = deepFreeze({ recordType: 'ATTEMPT_5_PREFLIGHT_PINNED_TRUST_ROOT',
    schemaVersion: 1, trustRootId: 'caller-root',
    verificationMethod: 'PINNED_EXTERNAL_COMMITMENT_V1', pinnedCommitmentSha256: HEX[4] });
  return { calls, configuration: deepFreeze({ ports, trustRoot }) };
}

function nominalVerifier() {
  return deepFreeze({ status: 'VERIFIED_EXTERNAL', authoritySha256: HEX[5],
    trustRootId: 'caller-root', verificationMethod: 'PINNED_EXTERNAL_COMMITMENT_V1',
    commitmentSha256: HEX[4] });
}

test('factory is import-inert and exposes only an uninstalled fail-closed projection boundary', async () => {
  const seam = createAttempt5ConverterPreflightAuthoritySeam();
  assert.deepEqual(ATTEMPT5_PREFLIGHT_AUTHORITY_SEAM_PORTS, [
    'sha256AuthorityBytes', 'validateAuthorityFileFacts', 'verifyPinnedExternalCommitment',
    'observeAuthorityWindow', 'observeBoundIdentities', 'observeReceiptAndProofAbsence',
  ]);
  assert.deepEqual(Reflect.ownKeys(seam), ['projectRunInput']);
  for (const forbidden of ['install', 'pin', 'buildAuthority', 'sign', 'export', 'generateKey',
    'trust', 'approve', 'authorize', 'default']) assert.equal(forbidden in seamModule, false, forbidden);
  const result = await seam.projectRunInput(undefined) as Readonly<Record<string, unknown>>;
  assert.deepEqual(Reflect.ownKeys(result), ['recordType', 'schemaVersion', 'attemptId', 'status',
    'reasonCode', 'runInput', 'staticImplementationAuthorized', 'converterPreflightAuthorized',
    'converterGateAuthorized', 'executionAuthorized', 'committedPass', 'automaticRerunAllowed']);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.getOwnPropertySymbols(result).length, 0);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(result))) {
    assert.equal(Object.hasOwn(descriptor, 'value'), true);
    assert.equal(descriptor.get, undefined);
    assert.equal(descriptor.set, undefined);
  }
});

test('QA-A5-HOST-OPS-01 RED: authenticated bytes can never project an independent authority object', async () => {
  const seam = createAttempt5ConverterPreflightAuthoritySeam();
  for (const candidate of [authority(), authority('owner-release-substituted-02')]) {
    const result = await seam.projectRunInput(envelope(candidate));
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.reasonCode, 'AUTHENTICITY_SEAM_ABSENT');
    assert.equal(result.runInput, null);
    for (const flag of ['staticImplementationAuthorized', 'converterPreflightAuthorized',
      'converterGateAuthorized', 'executionAuthorized', 'committedPass',
      'automaticRerunAllowed'] as const) assert.equal(result[flag], false, flag);
  }
});

test('QA-A5-HOST-OPS-02 RED: caller-controlled trust root and verifier configuration is refused', () => {
  const { calls, configuration } = callerConfiguration(() => nominalVerifier());
  assert.throws(() => createAttempt5ConverterPreflightAuthoritySeam(configuration),
    /AUTHORITY_SEAM_INSTALLATION_UNAVAILABLE/);
  assert.deepEqual(calls, []);
});

test('malicious verifier sign/export/build/key/trust capabilities and same issuer identity are refused', () => {
  for (const property of ['sign', 'export', 'buildAuthority', 'generateKey', 'trust', 'approve',
    'authorize', 'fallback']) {
    const verifier = () => nominalVerifier();
    Object.defineProperty(verifier, property, { enumerable: true, value: () => true });
    Object.freeze(verifier);
    const { calls, configuration } = callerConfiguration(verifier);
    assert.throws(() => createAttempt5ConverterPreflightAuthoritySeam(configuration),
      /AUTHORITY_SEAM_INSTALLATION_UNAVAILABLE/, property);
    assert.deepEqual(calls, [], property);

    const inheritedVerifier = () => nominalVerifier();
    Object.setPrototypeOf(inheritedVerifier, Object.freeze({ [property]: () => true }));
    Object.freeze(inheritedVerifier);
    const inherited = callerConfiguration(inheritedVerifier);
    assert.throws(() => createAttempt5ConverterPreflightAuthoritySeam(inherited.configuration),
      /AUTHORITY_SEAM_INSTALLATION_UNAVAILABLE/, `prototype:${property}`);
    assert.deepEqual(inherited.calls, [], `prototype:${property}`);
  }
  const sameIdentityVerifier = () => nominalVerifier();
  Object.defineProperties(sameIdentityVerifier, {
    issuerIdentity: { enumerable: true, value: 'same-identity' },
    verifierIdentity: { enumerable: true, value: 'same-identity' },
  });
  Object.freeze(sameIdentityVerifier);
  const sameIdentity = callerConfiguration(sameIdentityVerifier);
  assert.throws(() => createAttempt5ConverterPreflightAuthoritySeam(sameIdentity.configuration),
    /AUTHORITY_SEAM_INSTALLATION_UNAVAILABLE/);
  assert.deepEqual(sameIdentity.calls, []);

  const sameSigner = callerConfiguration(() => nominalVerifier());
  const selfCertified = deepFreeze({ ...sameSigner.configuration,
    issuerIdentity: 'same-identity', signerIdentity: 'same-identity', fallback: () => true });
  assert.throws(() => createAttempt5ConverterPreflightAuthoritySeam(selfCertified),
    /AUTHORITY_SEAM_INSTALLATION_UNAVAILABLE/);
  assert.deepEqual(sameSigner.calls, []);
});

test('caller fallback, envelope verifier/trust root and hostile inputs remain blocked without reads', async () => {
  const seam = createAttempt5ConverterPreflightAuthoritySeam();
  let reads = 0;
  const getter = { ...envelope() } as Record<string, unknown>;
  Object.defineProperty(getter, 'authority', { enumerable: true,
    get: () => { reads++; throw Error('/secret/getter'); } });
  const inputs = [Object.freeze(getter), deepFreeze({ ...envelope(), trustRoot: {} }),
    deepFreeze({ ...envelope(), verifier: () => nominalVerifier() }),
    deepFreeze({ ...envelope(), fallbackDigestOnly: true }),
    new Proxy(envelope(), { get: () => { reads++; throw Error('/secret/proxy'); } })];
  for (const input of inputs) {
    const result = await seam.projectRunInput(input);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.reasonCode, 'AUTHENTICITY_SEAM_ABSENT');
    assert.equal(result.runInput, null);
  }
  assert.equal(reads, 0);
});
