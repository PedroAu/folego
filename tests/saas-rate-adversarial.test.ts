import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createIndependentD1 } from './helpers/saas01-d1.ts';
import { D1RateLimiter, enforceRateLimit, readRatePolicy } from '../server/saas/rate-limit.ts';
import type { RateCategory, RateInput, RatePolicy } from '../server/saas/rate-limit.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import type { SaasApiContext } from '../server/saas/api.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { ensureEmptyAuthority } from '../server/saas/migration.ts';
import { statement } from '../server/saas/storage.ts';
import { SaasError } from '../server/saas/types.ts';
import type { Row, VerifiedIdentity } from '../server/saas/types.ts';

const CLOCK = 120_000;
const FLAGS = { readEnabled: true, writeEnabled: true, shadowWriteEnabled: false };
const categories: RateCategory[] = ['admission', 'health', 'auth', 'read', 'mutation', 'restore'];
const policy = (rules: Partial<RatePolicy> = {}): RatePolicy => ({
  admission: { limit: 1000, windowMs: 60_000 }, health: { limit: 1000, windowMs: 60_000 },
  auth: { limit: 100, windowMs: 60_000 }, read: { limit: 100, windowMs: 60_000 },
  mutation: { limit: 100, windowMs: 60_000 }, restore: { limit: 100, windowMs: 60_000 }, ...rules,
});
const identity = (subject: string): VerifiedIdentity => ({ provider: 'chatgpt-sites', subject, email: 'same@example.invalid' });
const unavailable = (error: unknown) => error instanceof SaasError && error.status === 503 && error.code === 'RATE_LIMIT_UNAVAILABLE';
const key = (version: string, category: RateCategory, dimension: string[], window: number) => createHash('sha256').update(JSON.stringify([version, category, dimension, window])).digest('hex');

describe('SAAS-01 independent principal quotas and explicit admission in native D1', { concurrency: false }, () => {
  let fixture: Awaited<ReturnType<typeof createIndependentD1>>;
  before(async () => { fixture = await createIndependentD1(); });
  after(async () => { await fixture?.dispose(); });
  beforeEach(async () => { await fixture.reset(); });
  const request = (path = 'account', headers: Record<string, string> = {}) => new Request(`https://rate.qa.invalid/api/v1/${path}`, { headers });
  function context(subject: string, rules = policy(), extra: Partial<SaasApiContext> = {}): SaasApiContext {
    return { db: fixture.db, flags: FLAGS, allowProvision: true, identityProvider: { verify: async () => identity(subject) },
      limiter: new D1RateLimiter(fixture.db, rules), clock: () => CLOCK, ...extra };
  }
  async function count(table: string) { return Number((await fixture.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<Row>())?.n); }
  function trace(rules: RatePolicy) {
    const calls: RateInput[] = [], native = new D1RateLimiter(fixture.db, rules);
    return { calls, limiter: { consume: async (input: RateInput) => { calls.push({ ...input }); return native.consume(input); } } };
  }

  test('A exhaustion never consumes B auth/read/mutation/restore quotas when no trusted IP exists', async () => {
    const rules = policy(Object.fromEntries(['auth', 'read', 'mutation', 'restore'].map(category => [category, { limit: 2, windowMs: 60_000 }])));
    const limiter = new D1RateLimiter(fixture.db, rules), a = randomUUID(), b = randomUUID();
    for (const category of ['auth', 'read', 'mutation', 'restore'] as const) {
      const inputA = { category, provider: 'chatgpt-sites', subject: 'PRIVATE_A_SUBJECT', ...(category === 'auth' ? {} : { accountId: a }), nowMs: CLOCK };
      const inputB = { category, provider: 'chatgpt-sites', subject: 'PRIVATE_B_SUBJECT', ...(category === 'auth' ? {} : { accountId: b }), nowMs: CLOCK };
      assert.equal((await limiter.consume(inputA)).allowed, true);
      assert.equal((await limiter.consume(inputA)).allowed, true);
      assert.equal((await limiter.consume(inputA)).allowed, false);
      assert.equal((await limiter.consume(inputB)).allowed, true, `B ${category} must remain available`);
    }
    const stored = (await fixture.db.prepare('SELECT * FROM rate_limit_buckets').all<Row>()).results;
    assert.equal(stored.length, 14, 'only identity plus available account dimensions; no shared fallback');
    for (const row of stored) assert.match(String(row.bucket_key), /^[a-f0-9]{64}$/);
    for (const secret of ['PRIVATE_A_SUBJECT', 'PRIVATE_B_SUBJECT', a, b]) assert.equal(JSON.stringify(stored).includes(secret), false);
  });

  test('real API A auth quota cannot lock out B and auth denial happens before provisioning', async () => {
    const rules = policy({ auth: { limit: 1, windowMs: 60_000 } }), limiter = new D1RateLimiter(fixture.db, rules);
    await limiter.consume({ category: 'auth', provider: 'chatgpt-sites', subject: 'new-blocked-a', nowMs: CLOCK });
    const a = await handleSaasRequest(request(), context('new-blocked-a', rules));
    assert.equal(a.status, 429); assert.ok(Number(a.headers.get('Retry-After')) > 0);
    assert.equal(await count('accounts'), 0); assert.equal(await count('auth_identities'), 0);
    assert.equal((await handleSaasRequest(request(), context('new-allowed-b', rules))).status, 200);
    assert.equal(await count('accounts'), 1);
    assert.equal(await statement(fixture.db, 'SELECT 1 AS n FROM auth_identities WHERE subject=?', 'new-blocked-a').first(), null);
  });

  test('real API read exhaustion is personal and does not touch another account or finances', async () => {
    const rules = policy({ read: { limit: 1, windowMs: 60_000 } });
    assert.equal((await handleSaasRequest(request(), context('read-a', rules))).status, 200);
    assert.equal((await handleSaasRequest(request(), context('read-a', rules))).status, 429);
    assert.equal((await handleSaasRequest(request(), context('read-b', rules))).status, 200);
    assert.equal(await count('accounts'), 2);
    for (const table of ['account_current', 'account_history', 'account_mutations', 'migration_ledger']) assert.equal(await count(table), 0);
  });

  test('global admission is deliberate, bounded separately and denied before provider or personal quotas', async () => {
    const traced = trace(policy({ admission: { limit: 2, windowMs: 60_000 } }));
    let verified = 0;
    const shared = { limiter: traced.limiter, identityProvider: { verify: async () => { verified++; return null; } } };
    assert.equal((await handleSaasRequest(request(), context('unused', policy(), shared))).status, 401);
    assert.equal((await handleSaasRequest(request(), context('unused', policy(), shared))).status, 401);
    const denied = await handleSaasRequest(request(), context('unused', policy(), shared));
    assert.equal(denied.status, 429); assert.equal(verified, 2);
    assert.deepEqual(traced.calls.map(call => call.category), ['admission', 'admission', 'admission']);
    assert.equal(await count('accounts'), 0);
    // A global denial has not consumed the unrelated principal's read quota.
    assert.equal((await new D1RateLimiter(fixture.db, policy()).consume({ category: 'read', provider: 'chatgpt-sites', subject: 'b', accountId: randomUUID(), nowMs: CLOCK })).allowed, true);
  });

  test('health has its own global ceiling and never calls provider/resolver or consumes admission/auth/read', async () => {
    const rules = policy({ health: { limit: 1, windowMs: 1000 }, admission: { limit: 1, windowMs: 60_000 } }), traced = trace(rules);
    let providerCalls = 0;
    const ctx = context('health-user', rules, { limiter: traced.limiter, identityProvider: { verify: async () => { providerCalls++; return identity('health-user'); } } });
    assert.equal((await handleSaasRequest(request('health'), ctx)).status, 200);
    assert.equal((await handleSaasRequest(request('health'), ctx)).status, 429);
    assert.equal(providerCalls, 0); assert.equal(await count('accounts'), 0);
    assert.deepEqual(traced.calls.map(call => call.category), ['health', 'health']);
    assert.equal((await handleSaasRequest(request(), ctx)).status, 200);
    assert.equal((await handleSaasRequest(request(), ctx)).status, 429);
    ctx.clock = () => CLOCK + 1000;
    assert.equal((await handleSaasRequest(request('health'), ctx)).status, 200);
    assert.equal(providerCalls, 1);
  });

  test('trusted IP is charged once before verification, verified auth once before resolve, and operation last', async () => {
    const rules = policy({ auth: { limit: 1, windowMs: 60_000 } }), traced = trace(rules), trustedIp = '192.0.2.10';
    const result = await handleSaasRequest(request(), context('ip-user', rules, { trustedIp, limiter: traced.limiter }));
    assert.equal(result.status, 200);
    assert.deepEqual(traced.calls.map(call => call.category), ['admission', 'auth', 'auth', 'read']);
    assert.equal(traced.calls[0].trustedIp, undefined);
    assert.deepEqual(Object.keys(traced.calls[1]).sort(), ['category', 'nowMs', 'trustedIp']);
    assert.equal(traced.calls[2].trustedIp, undefined); assert.equal(traced.calls[2].accountId, undefined);
    assert.equal(traced.calls[2].subject, 'ip-user'); assert.ok(traced.calls[3].accountId);
    let otherProviderCalls = 0;
    const other = await handleSaasRequest(request(), context('same-nat-other-user', rules, { trustedIp, limiter: traced.limiter,
      identityProvider: { verify: async () => { otherProviderCalls++; return identity('same-nat-other-user'); } } }));
    assert.equal(other.status, 429); assert.equal(otherProviderCalls, 0, 'explicit shared trusted-IP ceiling is intentional');
  });

  test('browser IP and identity headers never become trusted dimensions or select the authenticated account', async () => {
    const rules = policy({ auth: { limit: 2, windowMs: 60_000 } }), traced = trace(rules);
    const forged = { 'X-Forwarded-For': '198.51.100.99', 'Forwarded': 'for=198.51.100.88', 'CF-Connecting-IP': '203.0.113.99',
      'oai-authenticated-user-id': 'PRIVATE_BROWSER_ID', 'oai-authenticated-user-email': 'PRIVATE_BROWSER@example.invalid' };
    const result = await handleSaasRequest(request('account', forged), context('real-server-subject', rules, { limiter: traced.limiter }));
    assert.equal(result.status, 200);
    assert.deepEqual(traced.calls.map(call => call.category), ['admission', 'auth', 'read']);
    assert.ok(traced.calls.every(call => call.trustedIp === undefined));
    assert.ok(traced.calls.filter(call => call.category !== 'admission').every(call => call.subject === 'real-server-subject'));
    const headersAgain = { ...forged, 'CF-Connecting-IP': '203.0.113.111' };
    assert.equal((await handleSaasRequest(request('account', headersAgain), context('real-server-subject', rules, { limiter: traced.limiter }))).status, 200);
    assert.equal((await handleSaasRequest(request('account', forged), context('real-server-subject', rules, { limiter: traced.limiter }))).status, 429);
    const stored = JSON.stringify((await fixture.db.prepare('SELECT * FROM rate_limit_buckets').all()).results);
    for (const value of Object.values(forged)) assert.equal(stored.includes(value), false);
    assert.equal(await statement(fixture.db, 'SELECT 1 AS n FROM auth_identities WHERE subject=?', 'PRIVATE_BROWSER_ID').first(), null);
  });

  test('old four-category, malformed and unknown configurations fail closed before counters or verification', async () => {
    const valid = policy(), old = { auth: valid.auth, read: valid.read, mutation: valid.mutation, restore: valid.restore };
    const invalid: unknown[] = [undefined, null, [], 'not-json', old, { ...valid, unexpected: valid.read }, { ...valid, admission: undefined }];
    for (const limit of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) invalid.push({ ...valid, read: { limit, windowMs: 60_000 } });
    invalid.push({ ...valid, health: { limit: 1, windowMs: 0 } }, { ...valid, auth: { limit: 1, windowMs: 1.5 } });
    for (const config of invalid) {
      assert.throws(() => readRatePolicy(config), unavailable);
      let verified = false;
      const result = await handleSaasRequest(request(), context('config-denied', valid, {
        configuration: () => ({ flags: FLAGS, limiter: new D1RateLimiter(fixture.db, readRatePolicy(config)) }),
        identityProvider: { verify: async () => { verified = true; return identity('config-denied'); } },
      }));
      assert.equal(result.status, 503); assert.equal(verified, false);
      assert.equal(((await result.json()) as { error: { code: string } }).error.code, 'RATE_LIMIT_UNAVAILABLE');
    }
    assert.equal(await count('rate_limit_buckets'), 0); assert.equal(await count('accounts'), 0);
    assert.deepEqual(Object.keys(readRatePolicy(JSON.stringify(valid))).sort(), [...categories].sort());
  });

  test('non-global categories without a complete nonblank dimension never receive an anonymous fallback', async () => {
    const limiter = new D1RateLimiter(fixture.db, policy());
    for (const category of ['auth', 'read', 'mutation', 'restore'] as const) {
      for (const partial of [{}, { trustedIp: '  ' }, { provider: 'chatgpt-sites' }, { subject: 'alone' }, { provider: ' ', subject: ' ' }, { accountId: '' }]) {
        await assert.rejects(enforceRateLimit(limiter, { category, nowMs: CLOCK, ...partial }), unavailable);
      }
    }
    assert.equal(await count('rate_limit_buckets'), 0);
    await assert.rejects(enforceRateLimit(undefined, { category: 'admission', nowMs: CLOCK }), unavailable);
  });

  test('independent limiter instances serialize final-slot races and implement fixed-window expiry precisely', async () => {
    const rules = policy({ auth: { limit: 3, windowMs: 60_000 } }), one = new D1RateLimiter(fixture.db, rules), two = new D1RateLimiter(fixture.db, rules);
    const input: RateInput = { category: 'auth', provider: 'chatgpt-sites', subject: 'concurrent-principal', nowMs: CLOCK };
    const results = await Promise.all(Array.from({ length: 12 }, (_, index) => (index % 2 ? one : two).consume(input)));
    assert.equal(results.filter(result => result.allowed).length, 3); assert.equal(results.filter(result => !result.allowed).length, 9);
    const edge = await one.consume({ ...input, nowMs: CLOCK + 59_999 });
    assert.equal(edge.allowed, false); if (!edge.allowed) assert.equal(edge.retryAfterSeconds, 1);
    assert.equal((await two.consume({ ...input, nowMs: CLOCK + 60_000 })).allowed, true);
    for (const nowMs of [-1, 0.5, Infinity, NaN]) await assert.rejects(enforceRateLimit(one, { ...input, nowMs }), unavailable);
    assert.equal((await two.consume({ ...input, subject: 'other-concurrent-principal', nowMs: CLOCK + 60_000 })).allowed, true);
  });

  test('rate-v2 retires exhausted rate-v1 counters and bounded cleanup removes at most 100 expired rows', async () => {
    const subject = 'namespace-principal', oldKey = key('rate-v1', 'auth', ['identity', 'chatgpt-sites', subject], 2);
    await fixture.db.batch([statement(fixture.db, 'INSERT INTO rate_limit_buckets VALUES (?,?,?)', oldKey, 999, CLOCK + 60_000)]);
    const limiter = new D1RateLimiter(fixture.db, policy({ auth: { limit: 1, windowMs: 60_000 } }));
    assert.equal((await limiter.consume({ category: 'auth', provider: 'chatgpt-sites', subject, nowMs: CLOCK })).allowed, true);
    assert.equal((await statement(fixture.db, 'SELECT hits FROM rate_limit_buckets WHERE bucket_key=?', oldKey).first<Row>())?.hits, 999);
    const expectedNew = key('rate-v2', 'auth', ['identity', 'chatgpt-sites', subject], 2);
    assert.equal((await statement(fixture.db, 'SELECT hits FROM rate_limit_buckets WHERE bucket_key=?', expectedNew).first<Row>())?.hits, 1);
    for (let index = 0; index < 101; index++) await fixture.db.batch([statement(fixture.db, 'INSERT INTO rate_limit_buckets VALUES (?,1,1)', `expired-fixture-${index}`)]);
    await limiter.consume({ category: 'health', nowMs: CLOCK });
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM rate_limit_buckets WHERE expires_at=1').first<Row>())?.n, 1);
  });

  test('v1 and legacy share personal read quota and preserve their own 429 envelope with Retry-After', async () => {
    const verified = identity('legacy-rate-owner'), account = await resolveAccount(fixture.db, verified, { allowProvision: true });
    await ensureEmptyAuthority(fixture.db, verified, account);
    const ctx = context(verified.subject, policy({ read: { limit: 1, windowMs: 60_000 } }));
    assert.equal((await handleSaasRequest(request('finance/snapshot'), ctx)).status, 200);
    const legacy = await handleCloudRequest(new Request('https://rate.qa.invalid/api/cloud/snapshot'), { db: fixture.db, userId: verified.subject, saas: ctx });
    assert.equal(legacy.status, 429); assert.ok(Number(legacy.headers.get('Retry-After')) > 0);
    const body = await legacy.json() as Row; assert.equal(typeof body.message, 'string'); assert.equal(body.error, undefined);
    assert.equal(await count('account_current'), 0); assert.equal(await count('account_mutations'), 0);
  });
});
