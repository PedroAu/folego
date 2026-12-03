import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createIndependentD1 } from './helpers/saas01-d1.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { statement } from '../server/saas/storage.ts';
import { SaasError } from '../server/saas/types.ts';
import type { AccountContext, Row, VerifiedIdentity } from '../server/saas/types.ts';
import { ensureEmptyAuthority, migrateLegacy, migrationPreflight, readMigrationLedger, rollbackMigration, verifyMigration } from '../server/saas/migration.ts';
import { readFinanceSnapshot, restoreFinanceSnapshot, saveFinanceSnapshot } from '../server/saas/finance.ts';
import type { FinanceScope } from '../server/saas/finance.ts';
import { D1RateLimiter, enforceRateLimit } from '../server/saas/rate-limit.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import type { SaasApiContext } from '../server/saas/api.ts';
import type { ApiEvent } from '../server/saas/observability.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { emptyState } from '../src/core.ts';

const WHEN = '2026-10-20T12:00:00.000Z';
const identity = (subject: string, provider = 'chatgpt-sites'): VerifiedIdentity => ({ provider, subject, email: 'same@example.invalid', emailVerified: true });
const state = (description: string) => ({ ...emptyState(), transactions: [{ id: 'synthetic-tx', description,
  amountCents: 12345, type: 'income' as const, date: '2026-10-20', category: 'Renda', source: 'manual' as const }] });
const expectedError = (status: number, code?: string) => (error: unknown) => error instanceof SaasError && error.status === status && (!code || error.code === code);

describe('SAAS-01 independent adversarial workerd/D1', { concurrency: false }, () => {
  let fixture: Awaited<ReturnType<typeof createIndependentD1>>;
  before(async () => { fixture = await createIndependentD1(); });
  after(async () => { await fixture?.dispose(); });
  beforeEach(async () => { await fixture.reset(); });
  const provision = (subject: string) => resolveAccount(fixture.db, identity(subject), { allowProvision: true, now: WHEN });
  async function ready(subject: string): Promise<FinanceScope> {
    const verified = identity(subject), account = await provision(subject);
    const manifest = await migrationPreflight(fixture.db, verified, account);
    await migrateLegacy(fixture.db, verified, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true }, { now: WHEN });
    return { db: fixture.db, account, identity: verified, now: WHEN };
  }
  async function financialRows() {
    return Promise.all(['account_current', 'account_history', 'account_mutations', 'cloud_current', 'cloud_history', 'cloud_mutations']
      .map(async table => (await fixture.db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all<Row>()).results));
  }
  const body = (account: AccountContext, baseRevision: number, description: string, mutationId = randomUUID()) => ({
    expectedAccountId: account.accountId, baseRevision, mutationId, reason: 'save', snapshot: state(description),
  });
  function apiContext(subject: string, extra: Partial<SaasApiContext> = {}): SaasApiContext {
    return { db: fixture.db, allowProvision: true, identityProvider: { verify: async () => identity(subject) },
      flags: { readEnabled: true, writeEnabled: true, shadowWriteEnabled: false }, now: () => WHEN, clock: () => Date.parse(WHEN),
      limiter: new D1RateLimiter(fixture.db, { admission: { limit: 10_000, windowMs: 60_000 }, health: { limit: 10_000, windowMs: 60_000 }, auth: { limit: 10_000, windowMs: 60_000 }, read: { limit: 10_000, windowMs: 60_000 },
        mutation: { limit: 10_000, windowMs: 60_000 }, restore: { limit: 10_000, windowMs: 60_000 } }), ...extra };
  }
  function apiRequest(path: string, method = 'GET', data?: unknown, headers: Record<string, string> = {}) {
    return new Request(`https://qa.invalid/api/v1/${path}`, { method, headers: {
      ...(data !== undefined ? { 'Content-Type': 'application/json', 'X-Finance-App': '1', Origin: 'https://qa.invalid' } : {}), ...headers,
    }, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });
  }
  async function legacySave(subject: string) {
    const operation = { expectedUserId: subject, baseRevision: 0, mutationId: randomUUID(), reason: 'save', snapshot: state(`legacy-${subject}`) };
    const response = await handleCloudRequest(new Request('https://qa.invalid/api/cloud/snapshot', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1', Origin: 'https://qa.invalid' }, body: JSON.stringify(operation),
    }), { db: fixture.db, userId: subject, now: () => WHEN });
    assert.equal(response.status, 200, await response.text());
    return operation;
  }

  test('AC2/3 T02: missing identity, denied provision and suspended account do not create accounts', async () => {
    await assert.rejects(resolveAccount(fixture.db, null, { allowProvision: true }), expectedError(401));
    await assert.rejects(resolveAccount(fixture.db, identity('denied'), { allowProvision: false }), expectedError(403));
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM accounts').first<Row>())?.n, 0);
    const account = await provision('suspended');
    await fixture.db.batch([statement(fixture.db, "UPDATE accounts SET status='suspended' WHERE id=?", account.accountId)]);
    await assert.rejects(provision('suspended'), expectedError(403));
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM accounts').first<Row>())?.n, 1);
  });

  test('AC2/3 T03: concurrent provision converges without orphans and email never merges identities', async () => {
    const accounts = await Promise.all(Array.from({ length: 20 }, () => provision('same-subject')));
    assert.equal(new Set(accounts.map(account => account.accountId)).size, 1);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM accounts').first<Row>())?.n, 1);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM auth_identities').first<Row>())?.n, 1);
    const b = await provision('different-subject');
    const c = await resolveAccount(fixture.db, identity('same-subject', 'other-provider'), { allowProvision: true });
    assert.equal(new Set([accounts[0].accountId, b.accountId, c.accountId]).size, 3);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM accounts a LEFT JOIN auth_identities i ON i.account_id=a.id WHERE i.id IS NULL').first<Row>())?.n, 0);
    await fixture.applyMigrations();
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM accounts').first<Row>())?.n, 3, 'official migrator replay preserves data');
  });

  test('AC2 T01: actual D1 enforces foreign keys, account status, revision and reason constraints', async () => {
    const account = await provision('constraints');
    for (const sql of [
      statement(fixture.db, "INSERT INTO account_history VALUES (?,1,?,?,'save')", randomUUID(), JSON.stringify(emptyState()), WHEN),
      statement(fixture.db, "INSERT INTO account_history VALUES (?,0,?,?,'save')", account.accountId, JSON.stringify(emptyState()), WHEN),
      statement(fixture.db, "INSERT INTO account_history VALUES (?,1,?,?,'forged')", account.accountId, JSON.stringify(emptyState()), WHEN),
      statement(fixture.db, "UPDATE accounts SET status='forged' WHERE id=?", account.accountId),
    ]) await assert.rejects(fixture.db.batch([sql]));
    assert.deepEqual((await fixture.db.prepare('PRAGMA foreign_key_check').all()).results, []);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM account_history').first<Row>())?.n, 0);
  });

  test('AC6 T13: copying requires account-bound manifest and explicit backup confirmation', async () => {
    await legacySave('consent');
    const account = await provision('consent'), verified = identity('consent');
    const manifest = await migrationPreflight(fixture.db, verified, account), before = await financialRows();
    await assert.rejects(migrateLegacy(fixture.db, verified, account, { accountId: randomUUID(), manifestHash: manifest.hash, backupVerified: true }), expectedError(409));
    await assert.rejects(migrateLegacy(fixture.db, verified, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: false }), expectedError(409));
    assert.equal(await readMigrationLedger(fixture.db, account.accountId), null);
    assert.deepEqual(await financialRows(), before);
  });

  for (const stage of ['fenced', 'copied'] as const) test(`AC6 T13: crash at ${stage} preserves source and fences writes until explicit resume`, async () => {
    const operation = await legacySave(`crash-${stage}`), verified = identity(`crash-${stage}`), account = await provision(verified.subject);
    const manifest = await migrationPreflight(fixture.db, verified, account);
    const confirmation = { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true };
    await assert.rejects(migrateLegacy(fixture.db, verified, account, confirmation, {
      onStage: value => { if (value === stage) throw new Error('Synthetic crash'); },
    }), /Synthetic crash/);
    assert.equal((await readMigrationLedger(fixture.db, account.accountId))?.state, 'preparing');
    const scope = { db: fixture.db, account, identity: verified };
    await assert.rejects(saveFinanceSnapshot(scope, body(account, 1, 'must-not-save')), expectedError(503));
    await assert.rejects(migrateLegacy(fixture.db, verified, account, confirmation), expectedError(409, 'MIGRATION_BUSY'));
    await migrateLegacy(fixture.db, verified, account, confirmation, { resume: true });
    assert.equal((await verifyMigration(fixture.db, verified, account)).verified, true);
    const receipt = await statement(fixture.db, 'SELECT * FROM account_mutations WHERE account_id=? AND mutation_id=?', account.accountId, operation.mutationId).first<Row>();
    assert.equal(receipt?.hash_version, 'legacy-user-v1');
    assert.equal((await readFinanceSnapshot(scope)).revision, 1);
  });

  test('AC5/9 T01 T04 T05 T18: A/B isolate receipt IDs, expected ownership and restore', async () => {
    const a = await ready('account-a'), b = await ready('account-b'), id = randomUUID();
    const aRequest = body(a.account, 0, 'ONLY-A', id), bRequest = body(b.account, 0, 'ONLY-B', id);
    assert.equal((await saveFinanceSnapshot(a, aRequest)).revision, 1);
    assert.equal((await saveFinanceSnapshot(b, bRequest)).snapshot?.transactions[0].description, 'ONLY-B');
    await saveFinanceSnapshot(b, body(b.account, 1, 'ONLY-B-REVISION-2'));
    const before = await financialRows();
    await assert.rejects(saveFinanceSnapshot(b, aRequest), expectedError(409, 'ACCOUNT_CHANGED'));
    await assert.rejects(saveFinanceSnapshot(a, { ...aRequest, snapshot: state('changed') }), expectedError(409, 'IDEMPOTENCY_CONFLICT'));
    await assert.rejects(restoreFinanceSnapshot(a, { expectedAccountId: a.account.accountId, baseRevision: 1, mutationId: randomUUID(), restoreRevision: 2 }), expectedError(404));
    assert.deepEqual(await financialRows(), before);
    assert.equal((await saveFinanceSnapshot(a, aRequest)).revision, 1);
    assert.equal((await readFinanceSnapshot(a)).snapshot?.transactions[0].description, 'ONLY-A');
  });

  test('AC5/9 T05: concurrent CAS and old receipt after pruning cannot duplicate effects', async () => {
    const a = await ready('prune'), first = body(a.account, 0, 'first');
    const outcomes = await Promise.allSettled([saveFinanceSnapshot(a, first), saveFinanceSnapshot(a, body(a.account, 0, 'competitor'))]);
    assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(outcomes.filter(result => result.status === 'rejected' && expectedError(409)(result.reason)).length, 1);
    const acceptedFirst = outcomes[0].status === 'fulfilled';
    for (let revision = 1; revision < 51; revision++) await saveFinanceSnapshot(a, body(a.account, revision, `revision-${revision + 1}`));
    assert.equal((await statement(fixture.db, 'SELECT count(*) AS n FROM account_history WHERE account_id=?', a.account.accountId).first<Row>())?.n, 50);
    const before = await financialRows();
    if (acceptedFirst) await assert.rejects(saveFinanceSnapshot(a, first), expectedError(409, 'MUTATION_RESULT_PRUNED'));
    else await assert.rejects(saveFinanceSnapshot(a, first), expectedError(409));
    assert.deepEqual(await financialRows(), before);
    assert.equal((await readFinanceSnapshot(a)).revision, 51);
  });

  test('AC8/9 T13 T19: rollback fence survives crash; divergent v2 never returns to stale legacy', async () => {
    await legacySave('rollback');
    const a = await ready('rollback'), audit = { operator: 'synthetic-qa', reason: 'QA_REHEARSAL', correlationId: randomUUID() };
    await assert.rejects(rollbackMigration(fixture.db, a.identity, a.account, audit, { onStage: () => { throw new Error('Synthetic rollback crash'); } }), /Synthetic rollback crash/);
    assert.equal((await readMigrationLedger(fixture.db, a.account.accountId))?.state, 'rolling_back');
    await assert.rejects(saveFinanceSnapshot(a, body(a.account, 1, 'blocked')), expectedError(503));
    await rollbackMigration(fixture.db, a.identity, a.account, audit, { resume: true });
    assert.equal((await readMigrationLedger(fixture.db, a.account.accountId))?.state, 'rolled_back');
    const manifest = await migrationPreflight(fixture.db, a.identity, a.account);
    await migrateLegacy(fixture.db, a.identity, a.account, { accountId: a.account.accountId, manifestHash: manifest.hash, backupVerified: true });
    await saveFinanceSnapshot(a, body(a.account, 1, 'exclusive-v2'));
    const before = await financialRows(), rejectedLedger = await readMigrationLedger(fixture.db, a.account.accountId);
    await assert.rejects(rollbackMigration(fixture.db, a.identity, a.account, audit), expectedError(409, 'MIGRATION_DIVERGED'));
    assert.deepEqual(await financialRows(), before);
    assert.deepEqual(await readMigrationLedger(fixture.db, a.account.accountId), rejectedLedger);
    assert.equal((await readMigrationLedger(fixture.db, a.account.accountId))?.state, 'verified');
    assert.equal((await statement(fixture.db, 'SELECT revision FROM account_current WHERE account_id=?', a.account.accountId).first<Row>())?.revision, 2);
  });

  test('AC9 T09: explicit global admission shares durable buckets; absent principal dimensions fail closed', async () => {
    const policy = { admission: { limit: 2, windowMs: 60_000 }, health: { limit: 2, windowMs: 60_000 }, read: { limit: 2, windowMs: 60_000 }, auth: { limit: 2, windowMs: 60_000 }, mutation: { limit: 2, windowMs: 60_000 }, restore: { limit: 1, windowMs: 60_000 } };
    const one = new D1RateLimiter(fixture.db, policy), two = new D1RateLimiter(fixture.db, policy);
    const input = { category: 'admission' as const, nowMs: 1000 };
    await enforceRateLimit(one, input); await enforceRateLimit(two, input);
    await assert.rejects(enforceRateLimit(one, input), expectedError(429));
    await enforceRateLimit(two, { ...input, category: 'auth', provider: 'chatgpt-sites', subject: 'rate-synthetic' });
    for (const category of ['auth', 'read', 'mutation', 'restore'] as const) {
      await assert.rejects(enforceRateLimit(one, { ...input, category }), expectedError(503));
    }
    await enforceRateLimit(one, { ...input, nowMs: 60_000 });
    await assert.rejects(enforceRateLimit(undefined, input), expectedError(503));
  });

  test('AC3/4: first authenticated access without any legacy data returns empty snapshot without manual migration', async () => {
    const context = apiContext('first-access-no-legacy');
    const response = await handleSaasRequest(apiRequest('finance/snapshot'), context);
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json() as Row;
    assert.equal(result.revision, 0); assert.equal(result.snapshot, null); assert.equal(result.updatedAt, null);
    assert.match(String(result.accountId), /^[a-f\d-]{36}$/);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM cloud_current').first<Row>())?.n, 0);
  });

  test('AC6: first access with legacy data cannot silently copy it on login', async () => {
    await legacySave('first-access-with-legacy');
    const response = await handleSaasRequest(apiRequest('finance/snapshot'), apiContext('first-access-with-legacy'));
    assert.ok([409, 503].includes(response.status), await response.text());
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM account_current').first<Row>())?.n, 0);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM cloud_current').first<Row>())?.n, 1);
  });

  test('AC4/5: invalid first mutation cannot bootstrap a ledger before ownership and payload validation', async () => {
    const account = await provision('invalid-first-put'), context = apiContext('invalid-first-put');
    const invalids: Array<[Row, number]> = [
      [{ ...body(account, 0, 'wrong-account'), expectedAccountId: randomUUID() }, 409],
      [{ ...body(account, 0, 'invalid-state'), snapshot: { version: 999 } }, 400],
    ];
    for (const [operation, status] of invalids) {
      const response = await handleSaasRequest(apiRequest('finance/snapshot', 'PUT', operation), context);
      assert.equal(response.status, status, await response.text());
      assert.equal(await readMigrationLedger(fixture.db, account.accountId), null, 'invalid first operation must not create authority');
      assert.deepEqual(await financialRows(), [[], [], [], [], [], []]);
    }
  });

  test('AC6/9: suspension after migration fence prevents copy and verification', async () => {
    await legacySave('suspend-during-copy');
    const verified = identity('suspend-during-copy'), account = await provision(verified.subject);
    const manifest = await migrationPreflight(fixture.db, verified, account);
    await assert.rejects(migrateLegacy(fixture.db, verified, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true }, {
      onStage: async stage => {
        if (stage === 'fenced') await fixture.db.batch([statement(fixture.db, "UPDATE accounts SET status='suspended' WHERE id=?", account.accountId)]);
      },
    }));
    assert.notEqual((await readMigrationLedger(fixture.db, account.accountId))?.state, 'verified');
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM account_current').first<Row>())?.n, 0);
  });

  for (const column of ['manifest', 'source_hash', 'target_hash'] as const) test(`AC6: verify rejects independently corrupted ledger ${column}`, async () => {
    const a = await ready(`corrupt-${column}`);
    await fixture.db.batch([statement(fixture.db, `UPDATE migration_ledger SET ${column}=? WHERE account_id=?`, column === 'manifest' ? '{}' : '0'.repeat(64), a.account.accountId)]);
    await assert.rejects(verifyMigration(fixture.db, a.identity, a.account), expectedError(409));
  });

  test('AC6/8: resumed migration supersedes stale worker without allowing stale finalization', async () => {
    await legacySave('superseded');
    const verified = identity('superseded'), account = await provision('superseded');
    const manifest = await migrationPreflight(fixture.db, verified, account), confirmation = { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true };
    let resumedLedger: Row | null = null, resumedRows: Row[][] | null = null;
    await assert.rejects(migrateLegacy(fixture.db, verified, account, confirmation, {
      onStage: async stage => {
        if (stage === 'copied') {
          await migrateLegacy(fixture.db, verified, account, confirmation, { resume: true });
          resumedLedger = await readMigrationLedger(fixture.db, account.accountId);
          resumedRows = await financialRows();
        }
      },
    }), expectedError(409, 'MIGRATION_BUSY'));
    assert.ok(resumedLedger); assert.ok(resumedRows);
    assert.deepEqual(await readMigrationLedger(fixture.db, account.accountId), resumedLedger);
    assert.deepEqual(await financialRows(), resumedRows);
  });

  test('AC6/7: legacy write winning before empty bootstrap cannot be hidden by a verified empty ledger', async () => {
    const account = await provision('legacy-wins-bootstrap');
    let injected = false;
    const wrapped = { prepare: fixture.db.prepare.bind(fixture.db), batch: async (statements: Parameters<typeof fixture.db.batch>[0]) => {
      if (!injected) { injected = true; await legacySave('legacy-wins-bootstrap'); }
      return fixture.db.batch(statements);
    } };
    const response = await handleSaasRequest(apiRequest('finance/snapshot'), apiContext('legacy-wins-bootstrap', {
      db: wrapped, limiter: { consume: async () => ({ allowed: true }) },
    }));
    assert.equal(response.status, 409, await response.text());
    assert.equal(await readMigrationLedger(fixture.db, account.accountId), null);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM cloud_current').first<Row>())?.n, 1);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM account_current').first<Row>())?.n, 0);
  });

  test('AC6/7: empty bootstrap winning after legacy precheck fences the competing legacy CAS batch', async () => {
    const verified = identity('bootstrap-wins-legacy'), account = await provision(verified.subject);
    let injected = false;
    const wrapped = { prepare: fixture.db.prepare.bind(fixture.db), batch: async (statements: Parameters<typeof fixture.db.batch>[0]) => {
      if (!injected) { injected = true; await ensureEmptyAuthority(fixture.db, verified, account); }
      return fixture.db.batch(statements);
    } };
    const operation = { expectedUserId: verified.subject, baseRevision: 0, mutationId: randomUUID(), reason: 'save', snapshot: state('stale-legacy-attempt') };
    const response = await handleCloudRequest(new Request('https://qa.invalid/api/cloud/snapshot', { method: 'PUT', headers: {
      'X-Finance-App': '1', 'Content-Type': 'application/json', Origin: 'https://qa.invalid',
    }, body: JSON.stringify(operation) }), { db: wrapped, userId: verified.subject });
    assert.equal(response.status, 503, await response.text());
    assert.equal((await readMigrationLedger(fixture.db, account.accountId))?.state, 'verified');
    assert.deepEqual(await financialRows(), [[], [], [], [], [], []]);
  });

  test('AC4/9 T02 T10: forged principal cannot provision and provider error/health never disclose internals', async () => {
    const events: ApiEvent[] = [], sensitive = 'provider-subject-secret@example.invalid';
    const denied = apiContext('unused', { identityProvider: { verify: async () => null }, telemetry: event => { events.push(event); } });
    const response = await handleSaasRequest(apiRequest('account', 'GET', undefined, {
      'oai-authenticated-user-id': sensitive, 'oai-authenticated-user-email': sensitive, 'X-Correlation-Id': 'qa-correlation-0001',
    }), denied);
    assert.equal(response.status, 401);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM accounts').first<Row>())?.n, 0);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(response.headers.get('Vary'), 'Cookie');
    const serverCorrelation = response.headers.get('X-Correlation-Id');
    assert.match(serverCorrelation ?? '', /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i);
    assert.notEqual(serverCorrelation, 'qa-correlation-0001');
    const envelope = await response.json() as { error: { code: string; message: string; correlationId: string } };
    assert.equal(envelope.error.correlationId, serverCorrelation);
    assert.equal(events[0]?.correlationId, serverCorrelation);
    const unavailable = await handleSaasRequest(apiRequest('account'), apiContext('unused', { telemetry: event => { events.push(event); },
      identityProvider: { verify: async () => { throw new Error(`SQL SELECT cookie token ${sensitive}`); } } }));
    assert.equal(unavailable.status, 503);
    assert.doesNotMatch(await unavailable.text(), /SELECT|cookie|token|provider-subject-secret/);
    const health = await handleSaasRequest(apiRequest('health'), denied);
    assert.equal(health.status, 200); assert.deepEqual(await health.json(), { ready: true });
    assert.ok(events.length >= 2);
    assert.equal(JSON.stringify(events).includes(sensitive), false);
  });

  test('AC4/9 T01 T06 T14 T20: HTTP ownership selectors, cross-site, missing CSRF, type and excess body cannot mutate D1', async () => {
    const a = await ready('http-a'), context = apiContext('http-a'), before = await financialRows();
    const valid = body(a.account, 0, 'must-not-write');
    const attempts: Array<[Request, number]> = [
      [apiRequest('finance/snapshot?accountId=other'), 400],
      [apiRequest('finance/history', 'GET', undefined, { 'X-Account-Id': randomUUID() }), 400],
      [apiRequest('finance/snapshot', 'PUT', { ...valid, accountId: randomUUID() }), 400],
      [apiRequest('finance/snapshot', 'PUT', { ...valid, expectedAccountId: randomUUID() }), 409],
      [apiRequest('finance/snapshot', 'PUT', valid, { Origin: 'https://evil.invalid' }), 403],
      [apiRequest('finance/snapshot', 'PUT', valid, { 'X-Finance-App': '' }), 403],
      [apiRequest('finance/snapshot', 'PUT', valid, { 'Content-Type': 'text/plain' }), 415],
      [apiRequest('finance/snapshot', 'DELETE'), 405],
      [apiRequest('finance/snapshot', 'PUT', { ...valid, snapshot: { ...emptyState(), padding: 'é'.repeat(600_000) } }), 413],
    ];
    for (const [request, status] of attempts) {
      const result = await handleSaasRequest(request, context);
      assert.equal(result.status, status, `${request.method} ${request.url}: ${await result.text()}`);
      assert.ok(result.headers.get('X-Correlation-Id'));
      assert.deepEqual(await financialRows(), before);
    }
  });

  test('AC7/9 T09 T19: rate errors block writes; enabled shadow projects atomically and SQL failure preserves it', async () => {
    const a = await ready('rate-http'), before = await financialRows();
    const context = apiContext('rate-http', { limiter: new D1RateLimiter(fixture.db, {
      admission: { limit: 100, windowMs: 60_000 }, health: { limit: 100, windowMs: 60_000 },
      auth: { limit: 1, windowMs: 60_000 }, read: { limit: 100, windowMs: 60_000 }, mutation: { limit: 100, windowMs: 60_000 }, restore: { limit: 1, windowMs: 60_000 },
    }) });
    assert.equal((await handleSaasRequest(apiRequest('account'), context)).status, 200);
    const limited = await handleSaasRequest(apiRequest('finance/snapshot', 'PUT', body(a.account, 0, 'limited')), context);
    assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get('Retry-After')) > 0);
    assert.deepEqual(await financialRows(), before);
    const shadowContext = apiContext('rate-http', {
      flags: { readEnabled: true, writeEnabled: true, shadowWriteEnabled: true }, limiter: { consume: async () => ({ allowed: true }) },
    });
    const shadow = await handleSaasRequest(apiRequest('finance/snapshot', 'PUT', body(a.account, 0, 'shadow')), shadowContext);
    assert.equal(shadow.status, 200, await shadow.clone().text());
    assert.equal(((await shadow.json()) as { revision: number }).revision, 1);
    const primary = await statement(fixture.db, 'SELECT snapshot,revision,mutation_id FROM account_current WHERE account_id=?', a.account.accountId).first<Row>();
    const legacy = await statement(fixture.db, 'SELECT snapshot,revision,mutation_id FROM cloud_current WHERE user_id=?', a.identity.subject).first<Row>();
    assert.deepEqual(primary, legacy);
    const accepted = await financialRows(), ledger = await readMigrationLedger(fixture.db, a.account.accountId);
    const mappings = (await fixture.db.prepare('SELECT * FROM account_mutation_protocols').all<Row>()).results;
    assert.equal(mappings.length, 1);
    await fixture.db.batch([fixture.db.prepare("CREATE TRIGGER qa_previous_shadow_fault BEFORE INSERT ON cloud_history BEGIN SELECT RAISE(ABORT,'synthetic shadow unavailable'); END")]);
    try {
      const failed = await handleSaasRequest(apiRequest('finance/snapshot', 'PUT', body(a.account, 1, 'unavailable-shadow')), shadowContext);
      assert.equal(failed.status, 503);
      assert.equal(((await failed.json()) as { error: { code: string } }).error.code, 'SHADOW_WRITE_FAILED');
      assert.deepEqual(await financialRows(), accepted);
      assert.deepEqual(await readMigrationLedger(fixture.db, a.account.accountId), ledger);
      assert.deepEqual((await fixture.db.prepare('SELECT * FROM account_mutation_protocols').all<Row>()).results, mappings);
    } finally { await fixture.db.batch([fixture.db.prepare('DROP TRIGGER qa_previous_shadow_fault')]); }
  });
});
