import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTRACT_SCOPE, FIXTURE_NOW, SYNTHETIC_IDENTITIES, SYNTHETIC_BINDINGS,
  ContractFixtureError, createSyntheticAdapter, createContractProbe, eligibilityContract,
} from './helpers/saas02-identity-contract-fixture.ts';
import type { PublicIdentityAdapter, SyntheticEvidence, SyntheticState } from './helpers/saas02-identity-contract-fixture.ts';

const evidence = (overrides: Partial<SyntheticEvidence> = {}): SyntheticEvidence => ({
  identity: SYNTHETIC_IDENTITIES.A, state: 'active', recentProof: true, ...overrides,
});
const sensitive = { requiredAssurance: ['fixture-step-up'] };
const forgedHeaders = {
  authorization: 'Bearer SYNTHETIC_SECRET_SENTINEL',
  cookie: 'session=SYNTHETIC_COOKIE_SENTINEL',
  'x-account-id': 'fixture-account-B',
  'x-user-id': SYNTHETIC_IDENTITIES.B.subject,
  'x-provider': SYNTHETIC_IDENTITIES.B.provider,
  'x-subject': SYNTHETIC_IDENTITIES.B.subject,
  'x-email': SYNTHETIC_IDENTITIES.B.email!,
  'x-authenticated-at': FIXTURE_NOW,
  'x-auth-time': FIXTURE_NOW,
  'x-iat': FIXTURE_NOW,
  'x-created-at': FIXTURE_NOW,
  'x-assurance': 'fixture-step-up',
};

test('PREPARATION_ONLY preserves all gates and pending decisions', () => {
  assert.deepEqual(CONTRACT_SCOPE, { status: 'PREPARATION_ONLY', implementation: 'NO_GO',
    sandbox: 'NO_GO', beta: 'NO_GO', pendingDecisions: ['D-02', 'D-03', 'D-04'] });
});

test('same verified pair resolves stably, including parallel fixture lookups', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const first = fixture.issue(evidence()), second = fixture.issue(evidence());
  const results = await Promise.all([probe.inspect(first), probe.inspect(second), probe.inspect(first)]);
  assert.ok(results.every(result => result.ok && result.accountId === 'fixture-account-A'));
});

test('verified email equality never joins distinct principals or providers', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  assert.ok(Object.values(SYNTHETIC_IDENTITIES).every(identity =>
    identity.email === SYNTHETIC_IDENTITIES.A.email && identity.emailVerified));
  const results = await Promise.all(Object.values(SYNTHETIC_IDENTITIES).map(identity =>
    probe.inspect(fixture.issue(evidence({ identity })))));
  assert.equal(new Set(results.map(result => result.accountId)).size, 3);
  assert.ok(results.every(result => result.ok));
});

test('duplicate pair is rejected instead of rebinding ownership', () => {
  const fixture = createSyntheticAdapter();
  assert.throws(() => createContractProbe(fixture.adapter, [...SYNTHETIC_BINDINGS,
    { identity: SYNTHETIC_IDENTITIES.A, accountId: 'fixture-account-B' }]),
  error => error instanceof ContractFixtureError && error.message === 'CONTRACT_FIXTURE_REJECTED');
});

test('pair encoding preserves delimiters and subject case without collisions', async () => {
  const fixture = createSyntheticAdapter();
  const identities = [{ ...SYNTHETIC_IDENTITIES.A, provider: 'fixture:p', subject: 's' },
    { ...SYNTHETIC_IDENTITIES.A, provider: 'fixture', subject: 'p:s' },
    { ...SYNTHETIC_IDENTITIES.A, provider: 'fixture', subject: 'P:S' }];
  const probe = createContractProbe(fixture.adapter, identities.map((identity, index) =>
    ({ identity, accountId: `fixture-case-${index}` })));
  const results = await Promise.all(identities.map(identity => probe.inspect(fixture.issue(evidence({ identity })))));
  assert.equal(new Set(results.map(result => result.accountId)).size, 3);
});

test('unbound identity with matching contact cannot fall back to an existing account', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const identity = { ...SYNTHETIC_IDENTITIES.A, subject: 'synthetic-unbound' };
  assert.deepEqual(await probe.inspect(fixture.issue(evidence({ identity }), forgedHeaders)),
    { ok: false, code: 'IDENTITY_UNBOUND' });
});

test('forged headers and cookies cannot choose the verified owner', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  assert.deepEqual(await probe.inspect(fixture.issue(evidence(), forgedHeaders)),
    { ok: true, code: 'VERIFIED', accountId: 'fixture-account-A' });
});

test('copied request and all forged claims have no oracle authority', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const issued = fixture.issue(evidence(), forgedHeaders);
  assert.deepEqual(await probe.inspect(issued.clone(), sensitive), { ok: false, code: 'AUTH_REQUIRED' });
  assert.equal(await fixture.adapter.verifyRecentAuth(new Request(issued), ['fixture-step-up']), false);
});

for (const state of ['absent', 'invalid', 'revoked', 'unavailable'] satisfies SyntheticState[])
  test(`contract fails closed for ${state} evidence despite forged claims`, async () => {
    const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
    const request = fixture.issue(evidence({ state }), forgedHeaders);
    const expected = state === 'unavailable' ? 'ADAPTER_UNAVAILABLE' : 'AUTH_REQUIRED';
    assert.deepEqual(await probe.inspect(request), { ok: false, code: expected });
    assert.deepEqual(await probe.inspect(request, sensitive), { ok: false, code: expected });
    if (state === 'unavailable') await assert.rejects(fixture.adapter.verifyRecentAuth(request, ['fixture-step-up']),
      error => error instanceof ContractFixtureError && error.message === 'CONTRACT_FIXTURE_REJECTED');
    else assert.equal(await fixture.adapter.verifyRecentAuth(request, ['fixture-step-up']), false);
  });

test('revocation invalidates previously accepted identity and recent-auth on the next oracle read', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const request = fixture.issue(evidence());
  assert.equal((await probe.inspect(request, sensitive)).ok, true);
  fixture.revoke(request);
  assert.deepEqual(await probe.inspect(request, sensitive), { ok: false, code: 'AUTH_REQUIRED' });
});

test('adapter alone supplies immutable authenticatedAt and assurance', async () => {
  const fixture = createSyntheticAdapter();
  const identity = { ...SYNTHETIC_IDENTITIES.A, authenticatedAt: '2026-10-21T12:00:00.000Z', assurance: ['fixture-primary'] };
  const request = fixture.issue(evidence({ identity, recentProof: false }), forgedHeaders);
  identity.authenticatedAt = FIXTURE_NOW;
  identity.assurance.push('fixture-step-up');
  const verified = await fixture.adapter.verify(request);
  assert.ok(verified?.authenticatedAt === '2026-10-21T12:00:00.000Z');
  assert.ok(verified?.assurance.length === 1 && verified.assurance[0] === 'fixture-primary');
  assert.ok(Object.isFrozen(verified) && Object.isFrozen(verified?.assurance));
  assert.equal(await fixture.adapter.verifyRecentAuth(request, ['fixture-step-up']), false);
});

test('fresh timestamp and claimed step-up do not replace the adapter recent-auth proof', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const request = fixture.issue(evidence({ recentProof: false }), forgedHeaders);
  assert.equal((await probe.inspect(request)).ok, true);
  assert.deepEqual(await probe.inspect(request, sensitive), { ok: false, code: 'RECENT_AUTH_REQUIRED' });
});

test('all required assurances must come from the verified evidence', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const request = fixture.issue(evidence(), forgedHeaders);
  assert.equal((await probe.inspect(request, sensitive)).ok, true);
  for (const requiredAssurance of [[], [''], ['fixture-step-up', 'fixture-missing']]) {
    assert.deepEqual(await probe.inspect(request, { requiredAssurance }), { ok: false, code: 'RECENT_AUTH_REQUIRED' });
  }
});

for (const invalidClaim of ['empty-provider', 'empty-principal', 'invalid-time', 'future-time', 'blank-assurance'] as const)
  test(`malformed verified evidence is refused: ${invalidClaim}`, async () => {
    const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
    const identity = { ...SYNTHETIC_IDENTITIES.A,
      ...(invalidClaim === 'empty-provider' ? { provider: ' ' } : {}),
      ...(invalidClaim === 'empty-principal' ? { subject: ' ' } : {}),
      ...(invalidClaim === 'invalid-time' ? { authenticatedAt: 'invalid' } : {}),
      ...(invalidClaim === 'future-time' ? { authenticatedAt: '2026-10-23T12:00:00.000Z' } : {}),
      ...(invalidClaim === 'blank-assurance' ? { assurance: [' '] } : {}),
    };
    assert.deepEqual(await probe.inspect(fixture.issue(evidence({ identity }), forgedHeaders), sensitive),
      { ok: false, code: 'AUTH_REQUIRED' });
  });

test('A and B stay separate; stale expected owner blocks rather than reroutes B', async () => {
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const a = fixture.issue(evidence()), b = fixture.issue(evidence({ identity: SYNTHETIC_IDENTITIES.B }));
  assert.deepEqual(await probe.inspect(a, { expectedAccountId: 'fixture-account-A' }),
    { ok: true, code: 'VERIFIED', accountId: 'fixture-account-A' });
  assert.deepEqual(await probe.inspect(b, { expectedAccountId: 'fixture-account-A' }),
    { ok: false, code: 'ACCOUNT_CHANGED' });
  assert.deepEqual(await probe.inspect(b, { expectedAccountId: 'fixture-account-B' }),
    { ok: true, code: 'VERIFIED', accountId: 'fixture-account-B' });
});

test('probe results and audit are allowlisted and never echo adversarial errors or request material', async () => {
  const upstreamDetail = JSON.stringify(forgedHeaders);
  const adapter: PublicIdentityAdapter = {
    async verify() { throw new Error(upstreamDetail); },
    async verifyRecentAuth() { throw new Error(upstreamDetail); },
  };
  const fixture = createSyntheticAdapter(), probe = createContractProbe(fixture.adapter);
  const failed = createContractProbe(adapter);
  const results = [await probe.inspect(fixture.issue(evidence(), forgedHeaders)),
    await probe.inspect(fixture.issue(evidence({ recentProof: false }), forgedHeaders), sensitive),
    await failed.inspect(new Request('https://contract.fixture.invalid/', { headers: forgedHeaders }))];
  const serialized = JSON.stringify({ results, audit: [...probe.events(), ...failed.events()], scope: CONTRACT_SCOPE });
  for (const secret of ['SYNTHETIC_SECRET_SENTINEL', 'SYNTHETIC_COOKIE_SENTINEL',
    ...Object.values(SYNTHETIC_IDENTITIES).flatMap(identity => [identity.subject, identity.email!])])
    assert.equal(serialized.includes(secret), false, 'sensitive fixture material must not escape');
  assert.doesNotMatch(serialized, /token|cookie|subject|email|authorization|stack|cause/i);
  for (const result of results) assert.ok(Object.keys(result).every(key => ['ok', 'code', 'accountId'].includes(key)));
  for (const event of probe.events()) assert.deepEqual(Object.keys(event), ['phase', 'code']);
});

test('recent-auth adapter failure is sanitized and cannot fall back to claims', async () => {
  const adapter: PublicIdentityAdapter = {
    async verify() { return SYNTHETIC_IDENTITIES.A; },
    async verifyRecentAuth() { throw new Error(JSON.stringify(forgedHeaders)); },
  };
  const probe = createContractProbe(adapter);
  assert.deepEqual(await probe.inspect(new Request('https://contract.fixture.invalid/', { headers: forgedHeaders }), sensitive),
    { ok: false, code: 'ADAPTER_UNAVAILABLE' });
});

for (const ageBand of ['<16', '16', '17', '18+'] as const)
  test(`eligibility fixture ${ageBand} keeps policy pending and external activation closed`, () => {
    const result = eligibilityContract(ageBand);
    assert.equal(result.ageBand, ageBand);
    assert.equal(result.productIntent, ageBand === '<16' ? 'BELOW_PRODUCT_MINIMUM' : 'WITHIN_PRODUCT_AGE_INTENT');
    assert.equal(result.policyStatus, 'PENDING_D_02');
    assert.equal(result.legalDecision, 'NOT_MADE');
    assert.equal(result.provisionAccount, false);
    assert.equal(result.activateExternally, false);
    assert.equal(result.grantsGuardianFinancialAccess, false);
  });
