import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createIndependentD1 } from './helpers/saas01-d1.ts';
import { emptyState } from '../src/core.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import type { SaasApiContext } from '../server/saas/api.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { migrateLegacy, migrationPreflight, readMigrationLedger, rollbackMigration, verifyMigration } from '../server/saas/migration.ts';
import { statement } from '../server/saas/storage.ts';
import { SaasError } from '../server/saas/types.ts';
import type { AccountContext, CloudDatabase, CloudStatement, Row, VerifiedIdentity } from '../server/saas/types.ts';
import { createSaasObservability } from '../server/saas/observability.ts';

const NOW = '2026-10-20T14:00:00.000Z';
const FLAGS = { readEnabled: true, writeEnabled: true, shadowWriteEnabled: true };
const OFF = { readEnabled: false, writeEnabled: false, shadowWriteEnabled: false };
const tables = ['account_current', 'account_history', 'account_mutations', 'account_mutation_protocols', 'cloud_current', 'cloud_history', 'cloud_mutations', 'migration_ledger'];
type Owner = { account: AccountContext; identity: VerifiedIdentity; context: SaasApiContext };
const syntheticState = (description: string) => ({ ...emptyState(), transactions: [{ id: 'synthetic-shadow-income', description,
  amountCents: 12345, type: 'income' as const, date: '2026-10-20', category: 'Renda', source: 'manual' as const }] });
const legacyHash = (operation: Row) => createHash('sha256').update(JSON.stringify(operation)).digest('hex');
const expectedSaasError = (status: number) => (error: unknown) => error instanceof SaasError && error.status === status;

/** Control race boundaries without modifying production or replacing the native D1 statements. */
function interceptDatabase(db: CloudDatabase, hooks: {
  beforeBatch?: (sql: string[]) => Promise<void>;
  beforeRead?: (sql: string) => Promise<void>;
  afterFirst?: (sql: string) => Promise<void>;
}): CloudDatabase {
  const native = new WeakMap<CloudStatement, CloudStatement>(), queries = new WeakMap<CloudStatement, string>();
  function wrap(statement: CloudStatement, sql: string): CloudStatement {
    const exposed: CloudStatement = {
      bind: (...values) => wrap(statement.bind(...values), sql),
      async first<T>() { await hooks.beforeRead?.(sql); const row = await statement.first<T>(); await hooks.afterFirst?.(sql); return row; },
      async all<T>() { await hooks.beforeRead?.(sql); return statement.all<T>(); },
    };
    native.set(exposed, statement); queries.set(exposed, sql); return exposed;
  }
  return {
    prepare: sql => wrap(db.prepare(sql), sql),
    async batch(statements) {
      await hooks.beforeBatch?.(statements.map(statement => queries.get(statement) ?? ''));
      for (const statement of statements) await hooks.beforeRead?.(queries.get(statement) ?? '');
      return db.batch(statements.map(statement => native.get(statement) ?? statement));
    },
  };
}

describe('SAAS-01 independent atomic shadow and replay in workerd/D1', { concurrency: false }, () => {
  let fixture: Awaited<ReturnType<typeof createIndependentD1>>;
  before(async () => { fixture = await createIndependentD1(); });
  after(async () => { await fixture?.dispose(); });
  beforeEach(async () => {
    // RESTRICT FK intentionally prevents deleting a primary receipt before its mapping.
    await fixture.db.batch([fixture.db.prepare('DELETE FROM account_mutation_protocols')]);
    await fixture.reset();
  });
  async function rows() {
    return Promise.all(tables.map(async table => (await fixture.db.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all<Row>()).results));
  }
  async function owner(subject: string): Promise<Owner> {
    const identity: VerifiedIdentity = { provider: 'chatgpt-sites', subject, email: 'same-shadow@example.invalid' };
    const account = await resolveAccount(fixture.db, identity, { allowProvision: true, now: NOW });
    const manifest = await migrationPreflight(fixture.db, identity, account);
    await migrateLegacy(fixture.db, identity, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true }, { now: NOW });
    return { account, identity, context: { db: fixture.db, flags: FLAGS, identityProvider: { verify: async () => identity },
      limiter: { consume: async () => ({ allowed: true }) }, now: () => NOW } };
  }
  const saveBody = (a: Owner, baseRevision: number, description: string, mutationId = randomUUID()) => ({
    expectedAccountId: a.account.accountId, baseRevision, mutationId, reason: 'save', snapshot: syntheticState(description),
  });
  function req(path: string, method = 'GET', body?: Row, legacy = false) {
    return new Request(`https://shadow.qa.invalid/api/${legacy ? 'cloud' : 'v1/finance'}/${path}`, { method,
      headers: body ? { 'Content-Type': 'application/json', 'X-Finance-App': '1', Origin: 'https://shadow.qa.invalid' } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  const v1 = (a: Owner, path: string, method = 'GET', body?: Row) => handleSaasRequest(req(path, method, body), a.context);
  const cloud = (a: Owner, path: string, method = 'GET', body?: Row) => handleCloudRequest(req(path, method, body, true), {
    db: a.context.db, userId: a.identity.subject, now: () => NOW, saas: a.context,
  });
  const legacyBody = (a: Owner, body: Row): Row => {
    const operation = { ...body };
    delete operation.expectedAccountId;
    return { ...operation, expectedUserId: a.identity.subject };
  };
  async function responseRevision(response: Response, status = 200): Promise<number> {
    const text = await response.text(); assert.equal(response.status, status, text);
    return (JSON.parse(text) as { revision: number }).revision;
  }
  async function rollback(a: Owner) {
    return rollbackMigration(fixture.db, a.identity, a.account, { operator: 'independent-shadow-qa', reason: 'SYNTHETIC_REHEARSAL', correlationId: randomUUID() });
  }
  async function assertProjection(a: Owner, revision: number) {
    const current = await statement(fixture.db, 'SELECT * FROM account_current WHERE account_id=?', a.account.accountId).first<Row>();
    const shadow = await statement(fixture.db, 'SELECT * FROM cloud_current WHERE user_id=?', a.identity.subject).first<Row>();
    assert.equal(current?.revision, revision); assert.equal(shadow?.revision, revision);
    for (const field of ['snapshot', 'updated_at', 'mutation_id']) assert.equal(current?.[field], shadow?.[field], field);
    const [primaryHistory, legacyHistory] = await Promise.all([
      statement(fixture.db, 'SELECT revision,snapshot,updated_at,reason FROM account_history WHERE account_id=? ORDER BY revision', a.account.accountId).all<Row>(),
      statement(fixture.db, 'SELECT revision,snapshot,updated_at,reason FROM cloud_history WHERE user_id=? ORDER BY revision', a.identity.subject).all<Row>(),
    ]);
    assert.deepEqual(primaryHistory.results, legacyHistory.results);
  }

  test('AC5/7: raw request hashes remain distinct and canonical v1 retry never rewrites legacy provenance', async () => {
    const a = await owner('raw-order'), normal = syntheticState('SENSITIVE_DESCRIPTION_RAW');
    const rawSnapshot = Object.fromEntries(Object.entries(normal).reverse());
    const operation = { ...saveBody(a, 0, 'unused'), snapshot: rawSnapshot };
    assert.equal(await responseRevision(await v1(a, 'snapshot', 'PUT', operation)), 1);
    await assertProjection(a, 1);
    const primary = await statement(fixture.db, 'SELECT * FROM account_mutations WHERE account_id=? AND mutation_id=?', a.account.accountId, operation.mutationId).first<Row>();
    const shadow = await statement(fixture.db, 'SELECT * FROM cloud_mutations WHERE user_id=? AND mutation_id=?', a.identity.subject, operation.mutationId).first<Row>();
    const mapping = await statement(fixture.db, 'SELECT * FROM account_mutation_protocols WHERE account_id=? AND mutation_id=?', a.account.accountId, operation.mutationId).first<Row>();
    const expectedLegacy = legacyHash({ kind: 'save', expectedUserId: a.identity.subject, baseRevision: 0, snapshot: rawSnapshot, reason: 'save' });
    assert.equal(primary?.hash_version, 'account-v1'); assert.notEqual(primary?.request_hash, expectedLegacy);
    assert.equal(shadow?.request_hash, expectedLegacy); assert.equal(mapping?.legacy_request_hash, expectedLegacy);
    assert.equal(mapping?.account_request_hash, primary?.request_hash);
    assert.equal(mapping?.mapping_version, 'account-legacy-v1'); assert.equal(mapping?.revision, 1);
    assert.equal(mapping?.updated_at, primary?.updated_at);
    assert.equal(JSON.stringify(mapping).includes('SENSITIVE_DESCRIPTION_RAW'), false);
    assert.equal('snapshot' in mapping!, false);
    const before = await rows();
    assert.equal(await responseRevision(await v1(a, 'snapshot', 'PUT', { ...operation, snapshot: normal })), 1);
    assert.equal(await responseRevision(await cloud(a, 'snapshot', 'PUT', legacyBody(a, operation))), 1);
    assert.equal((await cloud(a, 'snapshot', 'PUT', legacyBody(a, { ...operation, snapshot: normal }))).status, 409);
    assert.deepEqual(await rows(), before, 'retries preserve both receipts, mapping, generation and timestamps');
  });

  test('AC7/8: restore replay is idempotent in both routes and survives rollback', async () => {
    const a = await owner('restore-replay');
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'first')));
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 1, 'second')));
    const operation = { expectedAccountId: a.account.accountId, baseRevision: 2, restoreRevision: 1, mutationId: randomUUID() };
    assert.equal(await responseRevision(await v1(a, 'restore', 'POST', operation)), 3);
    const mapping = await statement(fixture.db, 'SELECT * FROM account_mutation_protocols WHERE account_id=? AND mutation_id=?', a.account.accountId, operation.mutationId).first<Row>();
    assert.equal(mapping?.legacy_request_hash, legacyHash({ kind: 'restore', expectedUserId: a.identity.subject, baseRevision: 2, restoreRevision: 1 }));
    const before = await rows();
    assert.equal(await responseRevision(await v1(a, 'restore', 'POST', operation)), 3);
    assert.equal(await responseRevision(await cloud(a, 'restore', 'POST', legacyBody(a, operation))), 3);
    assert.deepEqual(await rows(), before);
    await rollback(a); a.context.flags = OFF;
    const rolledBack = await rows();
    assert.equal(await responseRevision(await cloud(a, 'restore', 'POST', legacyBody(a, operation))), 3);
    assert.deepEqual(await rows(), rolledBack);
    assert.equal((await v1(a, 'snapshot')).status, 503);
  });

  test('AC6/7/8: rollback, new legacy write and re-migration preserve original primary protocol and both retries', async () => {
    const a = await owner('full-cycle'), original = saveBody(a, 0, 'original-account-v1');
    await responseRevision(await v1(a, 'snapshot', 'PUT', original));
    const oldPrimary = await statement(fixture.db, 'SELECT * FROM account_mutations WHERE account_id=? AND mutation_id=?', a.account.accountId, original.mutationId).first<Row>();
    const oldMapping = await statement(fixture.db, 'SELECT * FROM account_mutation_protocols WHERE account_id=? AND mutation_id=?', a.account.accountId, original.mutationId).first<Row>();
    await rollback(a); a.context.flags = OFF;
    assert.equal(await responseRevision(await cloud(a, 'snapshot', 'PUT', legacyBody(a, original))), 1);
    const legacyNew = { expectedUserId: a.identity.subject, baseRevision: 1, mutationId: randomUUID(), reason: 'save', snapshot: syntheticState('new-legacy-after-rollback') };
    assert.equal(await responseRevision(await cloud(a, 'snapshot', 'PUT', legacyNew)), 2);
    assert.equal((await readMigrationLedger(fixture.db, a.account.accountId))?.shadow_state, 'unverified');
    a.context.flags = FLAGS;
    assert.ok([409, 503].includes((await v1(a, 'snapshot')).status), 'flags cannot reactivate stale account data');
    const manifest = await migrationPreflight(fixture.db, a.identity, a.account);
    await migrateLegacy(fixture.db, a.identity, a.account, { accountId: a.account.accountId, manifestHash: manifest.hash, backupVerified: true });
    assert.deepEqual(await statement(fixture.db, 'SELECT * FROM account_mutations WHERE account_id=? AND mutation_id=?', a.account.accountId, original.mutationId).first<Row>(), oldPrimary);
    assert.deepEqual(await statement(fixture.db, 'SELECT * FROM account_mutation_protocols WHERE account_id=? AND mutation_id=?', a.account.accountId, original.mutationId).first<Row>(), oldMapping);
    assert.equal((await statement(fixture.db, 'SELECT hash_version FROM account_mutations WHERE account_id=? AND mutation_id=?', a.account.accountId, legacyNew.mutationId).first<Row>())?.hash_version, 'legacy-user-v1');
    assert.equal(await responseRevision(await v1(a, 'snapshot', 'PUT', original)), 1);
    assert.equal(await responseRevision(await cloud(a, 'snapshot', 'PUT', legacyNew)), 2);
    await assertProjection(a, 2);
  });

  test('AC9 T01: equal mutation IDs in accounts A/B never share projection or mappings', async () => {
    const a = await owner('shadow-a'), b = await owner('shadow-b'), id = randomUUID();
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'ONLY-A', id)));
    await responseRevision(await v1(b, 'snapshot', 'PUT', saveBody(b, 0, 'ONLY-B', id)));
    const mappings = (await statement(fixture.db, 'SELECT * FROM account_mutation_protocols WHERE mutation_id=? ORDER BY account_id', id).all<Row>()).results;
    assert.equal(mappings.length, 2); assert.notEqual(mappings[0].legacy_key, mappings[1].legacy_key);
    const before = await rows();
    assert.equal((await v1(b, 'snapshot', 'PUT', saveBody(a, 1, 'illegal-cross-account'))).status, 409);
    assert.deepEqual(await rows(), before);
    await assertProjection(a, 1); await assertProjection(b, 1);
  });

  for (const table of ['account_mutation_protocols', 'cloud_current', 'cloud_history', 'cloud_mutations']) {
    test(`AC7/8 T19: SQL failure inserting ${table} rolls back every table and ledger`, async () => {
      const a = await owner(`fault-${table}`), before = await rows();
      await fixture.db.batch([fixture.db.prepare(`CREATE TRIGGER qa_shadow_fault BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'SQL_PRIVATE_SENTINEL'); END`)]);
      try {
        const response = await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'FINANCE_PRIVATE_SENTINEL'));
        assert.equal(response.status, 503); assert.doesNotMatch(await response.text(), /PRIVATE_SENTINEL|TRIGGER|INSERT/);
        assert.deepEqual(await rows(), before);
      } finally { await fixture.db.batch([fixture.db.prepare('DROP TRIGGER qa_shadow_fault')]); }
    });
  }

  test('AC5/7: concurrent shadow CAS and identical retries admit one effect and no orphan mapping', async () => {
    const a = await owner('concurrent-shadow'), one = saveBody(a, 0, 'candidate-one'), two = saveBody(a, 0, 'candidate-two');
    const candidates = await Promise.all([v1(a, 'snapshot', 'PUT', one), v1(a, 'snapshot', 'PUT', two)]);
    assert.deepEqual(candidates.map(value => value.status).sort(), [200, 409]);
    const accepted = candidates[0].status === 200 ? one : two, before = await rows();
    const replay = await Promise.all([v1(a, 'snapshot', 'PUT', accepted), cloud(a, 'snapshot', 'PUT', legacyBody(a, accepted))]);
    assert.deepEqual(replay.map(value => value.status), [200, 200]);
    assert.deepEqual(await rows(), before); await assertProjection(a, 1);
    for (const table of ['account_mutations', 'account_mutation_protocols', 'cloud_mutations']) assert.equal((await fixture.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<Row>())?.n, 1);
  });

  test('AC5/7: simultaneous new same-ID requests cannot fabricate another mapping or generation', async () => {
    const a = await owner('new-same-id'), operation = saveBody(a, 0, 'same-content');
    const responses = await Promise.all([v1(a, 'snapshot', 'PUT', operation), v1(a, 'snapshot', 'PUT', operation)]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
    assert.deepEqual(await Promise.all(responses.map(response => responseRevision(response))), [1, 1]);
    for (const table of ['account_mutations', 'account_mutation_protocols', 'cloud_mutations']) assert.equal((await fixture.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<Row>())?.n, 1);
    assert.equal((await readMigrationLedger(fixture.db, a.account.accountId))?.data_generation, 1);
    const before = await rows();
    assert.equal((await v1(a, 'snapshot', 'PUT', { ...operation, snapshot: syntheticState('conflicting-content') })).status, 409);
    assert.deepEqual(await rows(), before);
  });

  test('AC7/8: concurrent same-ID requests with sidecar insertion failure cannot commit a primary receipt', async () => {
    const a = await owner('same-id-sidecar-fault'), operation = saveBody(a, 0, 'never-accepted'), before = await rows();
    await fixture.db.batch([fixture.db.prepare("CREATE TRIGGER qa_shadow_fault BEFORE INSERT ON account_mutation_protocols BEGIN SELECT RAISE(ABORT,'SIDECAR_PRIVATE_SENTINEL'); END")]);
    try {
      const responses = await Promise.all([v1(a, 'snapshot', 'PUT', operation), v1(a, 'snapshot', 'PUT', operation)]);
      assert.deepEqual(responses.map(response => response.status), [503, 503]);
      assert.deepEqual(await rows(), before);
      assert.deepEqual((await fixture.db.prepare('PRAGMA foreign_key_check').all()).results, []);
    } finally { await fixture.db.batch([fixture.db.prepare('DROP TRIGGER qa_shadow_fault')]); }
  });

  test('AC5/7/8: pruned save and restore receipts remain durable across shadow and rollback', async () => {
    const a = await owner('pruned-shadow'), first = saveBody(a, 0, 'first');
    await responseRevision(await v1(a, 'snapshot', 'PUT', first));
    const restore = { expectedAccountId: a.account.accountId, baseRevision: 1, restoreRevision: 1, mutationId: randomUUID() };
    await responseRevision(await v1(a, 'restore', 'POST', restore));
    for (let revision = 2; revision < 53; revision++) await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, revision, `revision-${revision + 1}`)));
    await assertProjection(a, 53);
    for (const table of ['account_history', 'cloud_history']) assert.equal((await fixture.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<Row>())?.n, 50);
    for (const table of ['account_mutations', 'account_mutation_protocols', 'cloud_mutations']) assert.equal((await fixture.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<Row>())?.n, 53);
    const before = await rows();
    assert.equal((await v1(a, 'snapshot', 'PUT', first)).status, 409);
    assert.equal((await v1(a, 'restore', 'POST', restore)).status, 409);
    assert.deepEqual(await rows(), before);
    await rollback(a); a.context.flags = OFF;
    const afterRollback = await rows();
    assert.equal((await cloud(a, 'snapshot', 'PUT', legacyBody(a, first))).status, 409);
    assert.equal((await cloud(a, 'restore', 'POST', legacyBody(a, restore))).status, 409);
    assert.deepEqual(await rows(), afterRollback);
  });

  test('AC5/6/8: copied legacy 51-history retry and lost CAS never prune history or change generation', async () => {
    const identity: VerifiedIdentity = { provider: 'chatgpt-sites', subject: 'pure-legacy-fifty-one' };
    const account = await resolveAccount(fixture.db, identity, { allowProvision: true });
    let first: Row | undefined;
    for (let revision = 1; revision <= 51; revision++) {
      const mutationId = randomUUID(), snapshot = syntheticState(`legacy-${revision}`), operation = {
        expectedUserId: identity.subject, baseRevision: revision - 1, mutationId, reason: 'save', snapshot,
      };
      if (revision === 1) first = operation;
      const hash = legacyHash({ kind: 'save', expectedUserId: identity.subject, baseRevision: revision - 1, snapshot, reason: 'save' });
      await fixture.db.batch([
        statement(fixture.db, 'INSERT INTO cloud_history(user_id,revision,snapshot,updated_at,reason) VALUES (?,?,?,?,?)', identity.subject, revision, JSON.stringify(snapshot), NOW, 'save'),
        statement(fixture.db, 'INSERT INTO cloud_mutations(user_id,mutation_id,request_hash,revision,updated_at) VALUES (?,?,?,?,?)', identity.subject, mutationId, hash, revision, NOW),
        ...(revision === 51 ? [statement(fixture.db, 'INSERT INTO cloud_current(user_id,revision,snapshot,updated_at,mutation_id,request_hash) VALUES (?,?,?,?,?,?)', identity.subject, revision, JSON.stringify(snapshot), NOW, mutationId, hash)] : []),
      ]);
    }
    assert.ok(first);
    const manifest = await migrationPreflight(fixture.db, identity, account);
    await migrateLegacy(fixture.db, identity, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true });
    const a: Owner = { account, identity, context: { db: fixture.db, flags: OFF, identityProvider: { verify: async () => identity },
      limiter: { consume: async () => ({ allowed: true }) }, now: () => NOW } };
    await rollback(a);
    const before = await rows(), generation = (await readMigrationLedger(fixture.db, account.accountId))?.data_generation;
    const results = await Promise.all([
      cloud(a, 'snapshot', 'PUT', first),
      cloud(a, 'snapshot', 'PUT', { ...first, mutationId: randomUUID(), snapshot: syntheticState('lost-stale-cas') }),
    ]);
    assert.deepEqual(results.map(response => response.status), [200, 409]);
    assert.deepEqual(await rows(), before);
    assert.equal((await readMigrationLedger(fixture.db, account.accountId))?.data_generation, generation);
    for (const table of ['account_history', 'cloud_history']) assert.equal((await fixture.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<Row>())?.n, 51);
    const again = await migrationPreflight(fixture.db, identity, account);
    await migrateLegacy(fixture.db, identity, account, { accountId: account.accountId, manifestHash: again.hash, backupVerified: true });
    a.context.flags = FLAGS;
    const remigrated = await rows();
    const native: Row = { ...first, expectedAccountId: account.accountId }; delete native.expectedUserId;
    assert.equal((await v1(a, 'snapshot', 'PUT', native)).status, 200);
    assert.equal((await v1(a, 'snapshot', 'PUT', { ...native, mutationId: randomUUID() })).status, 409);
    assert.deepEqual(await rows(), remigrated);
  });

  for (const change of [
    "legacy_request_hash='" + '0'.repeat(64) + "'", "account_request_hash='" + '0'.repeat(64) + "'",
    "legacy_key='[\"chatgpt-sites\",\"other-owner\"]'", 'revision=revision+1', "updated_at='2000-01-01T00:00:00.000Z'",
  ]) test(`AC8/9: corrupted mapping ${change.split('=')[0]} blocks verification and rollback`, async () => {
    const a = await owner('mapping-tamper');
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'tamper-source')));
    await fixture.db.batch([statement(fixture.db, `UPDATE account_mutation_protocols SET ${change} WHERE account_id=?`, a.account.accountId)]);
    const before = (await rows()).slice(0, 7);
    await assert.rejects(verifyMigration(fixture.db, a.identity, a.account));
    await assert.rejects(rollback(a));
    assert.deepEqual((await rows()).slice(0, 7), before);
    assert.notEqual((await readMigrationLedger(fixture.db, a.account.accountId))?.state, 'rolled_back');
  });

  test('AC7/8: missing mapping cannot be repaired silently by next shadow write', async () => {
    const a = await owner('missing-mapping'), first = saveBody(a, 0, 'first');
    await responseRevision(await v1(a, 'snapshot', 'PUT', first));
    await fixture.db.batch([statement(fixture.db, 'DELETE FROM account_mutation_protocols WHERE account_id=?', a.account.accountId)]);
    const before = await rows();
    assert.equal((await v1(a, 'snapshot', 'PUT', saveBody(a, 1, 'must-not-repair'))).status, 503);
    assert.deepEqual(await rows(), before);
    await assert.rejects(verifyMigration(fixture.db, a.identity, a.account));
  });

  test('AC7/8: a divergence only in retained legacy history aborts the next shadow effect', async () => {
    const a = await owner('history-only-divergence');
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'first')));
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 1, 'second')));
    await fixture.db.batch([statement(fixture.db, "UPDATE cloud_history SET snapshot=? WHERE user_id=? AND revision=1", JSON.stringify(syntheticState('different-old-history')), a.identity.subject)]);
    const before = await rows();
    assert.equal((await v1(a, 'snapshot', 'PUT', saveBody(a, 2, 'must-not-ignore-old-divergence'))).status, 503);
    assert.deepEqual(await rows(), before);
    await assert.rejects(verifyMigration(fixture.db, a.identity, a.account));
  });

  test('AC2/7: native D1 enforces mapping version, hash format and composite receipt foreign key', async () => {
    const a = await owner('mapping-constraints'), operation = saveBody(a, 0, 'known-receipt');
    await responseRevision(await v1(a, 'snapshot', 'PUT', operation));
    await assert.rejects(fixture.db.batch([statement(fixture.db, "UPDATE account_mutation_protocols SET mapping_version='forged' WHERE account_id=?", a.account.accountId)]));
    await assert.rejects(fixture.db.batch([statement(fixture.db, "UPDATE account_mutation_protocols SET legacy_request_hash=? WHERE account_id=?", 'g'.repeat(64), a.account.accountId)]));
    await assert.rejects(fixture.db.batch([statement(fixture.db, `INSERT INTO account_mutation_protocols
      (account_id,mutation_id,legacy_key,mapping_version,account_request_hash,legacy_request_hash,revision,updated_at)
      VALUES (?,?,?,'account-legacy-v1',?,?,1,?)`, a.account.accountId, randomUUID(), JSON.stringify(['chatgpt-sites', a.identity.subject]), 'a'.repeat(64), 'b'.repeat(64), NOW)]));
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM account_mutation_protocols').first<Row>())?.n, 1);
    assert.deepEqual((await fixture.db.prepare('PRAGMA foreign_key_check').all()).results, []);
  });

  for (const interruption of ['suspend', 'rollback-fence'] as const) test(`AC7/8: ${interruption} winning before batch blocks both projections`, async () => {
    const a = await owner(`before-batch-${interruption}`), before = (await rows()).slice(0, 7);
    let injected = false;
    const wrapped: CloudDatabase = { prepare: fixture.db.prepare.bind(fixture.db), batch: async statements => {
      if (!injected) {
        injected = true;
        await fixture.db.batch([interruption === 'suspend'
          ? statement(fixture.db, "UPDATE accounts SET status='suspended' WHERE id=?", a.account.accountId)
          : statement(fixture.db, "UPDATE migration_ledger SET state='rolling_back',run_id=? WHERE account_id=?", randomUUID(), a.account.accountId)]);
      }
      return fixture.db.batch(statements);
    } };
    a.context.db = wrapped;
    const response = await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'blocked-admission'));
    assert.ok(response.status >= 400, await response.text());
    assert.deepEqual((await rows()).slice(0, 7), before);
  });

  test('AC7/8: newer financial generation prevents publishing a stale verification', async () => {
    const a = await owner('generation-race');
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'generation-one')));
    let inserted = false;
    const wrapped = interceptDatabase(fixture.db, { beforeBatch: async sql => {
      if (!inserted && sql.some(query => /UPDATE\s+migration_ledger/i.test(query) && /manifest/i.test(query))) {
        inserted = true;
        assert.equal(await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 1, 'generation-two'))), 2);
      }
    } });
    await assert.rejects(verifyMigration(wrapped, a.identity, a.account), expectedSaasError(409));
    assert.equal(inserted, true, 'test must interrupt final proof publication, not just an earlier read');
    const ledger = await readMigrationLedger(fixture.db, a.account.accountId);
    assert.equal(ledger?.shadow_state, 'unverified');
    assert.equal(ledger?.manifest, null); assert.equal(ledger?.source_hash, null); assert.equal(ledger?.target_hash, null);
    await verifyMigration(fixture.db, a.identity, a.account);
    const verified = await readMigrationLedger(fixture.db, a.account.accountId);
    assert.equal(verified?.shadow_state, 'consistent');
    const manifest = JSON.parse(String(verified?.manifest)) as Row;
    assert.equal(manifest.algorithm, 'canonical-shadow-v1');
    assert.equal(manifest.generation, verified?.data_generation);
    assert.equal(verified?.source_hash, verified?.target_hash);
  });

  for (const interruption of ['suspend', 'migration-fence'] as const) test(`AC8/9: legacy restore replay rechecks ${interruption} after reading an accepted receipt`, async () => {
    const a = await owner(`legacy-restore-${interruption}`);
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'restorable')));
    const restore = { expectedAccountId: a.account.accountId, baseRevision: 1, restoreRevision: 1, mutationId: randomUUID() };
    await responseRevision(await v1(a, 'restore', 'POST', restore));
    await rollback(a); a.context.flags = OFF;
    const before = (await rows()).slice(0, 7);
    let interrupted = false;
    a.context.db = interceptDatabase(fixture.db, { afterFirst: async sql => {
      if (!interrupted && /SELECT\s+\*\s+FROM\s+cloud_mutations/i.test(sql)) {
        interrupted = true;
        await fixture.db.batch([interruption === 'suspend'
          ? statement(fixture.db, "UPDATE accounts SET status='suspended' WHERE id=?", a.account.accountId)
          : statement(fixture.db, "UPDATE migration_ledger SET state='preparing',run_id=? WHERE account_id=?", randomUUID(), a.account.accountId)]);
      }
    } });
    const response = await cloud(a, 'restore', 'POST', legacyBody(a, restore));
    assert.equal(interrupted, true, 'test must observe the legacy receipt read');
    assert.ok(response.status >= 400, await response.text());
    assert.deepEqual((await rows()).slice(0, 7), before);
  });

  for (const route of ['snapshot', 'history'] as const) for (const interruption of ['suspend', 'preparing', 'rolling_back'] as const) {
    test(`AC8/9: unmigrated legacy ${route} rejects ${interruption} acquired after adapter and before native read`, async () => {
      const identity: VerifiedIdentity = { provider: 'chatgpt-sites', subject: `unmigrated-${route}-${interruption}` };
      const account = await resolveAccount(fixture.db, identity, { allowProvision: true });
      const a: Owner = { account, identity, context: { db: fixture.db, flags: OFF, identityProvider: { verify: async () => identity },
        limiter: { consume: async () => ({ allowed: true }) }, now: () => NOW } };
      const operation = { expectedUserId: identity.subject, baseRevision: 0, mutationId: randomUUID(), reason: 'save', snapshot: syntheticState('LEGACY_READ_PRIVATE_SENTINEL') };
      assert.equal(await responseRevision(await cloud(a, 'snapshot', 'PUT', operation)), 1);
      assert.equal(await readMigrationLedger(fixture.db, account.accountId), null);
      const before = (await rows()).slice(0, 7);
      let interrupted = false;
      a.context.db = interceptDatabase(fixture.db, { beforeRead: async sql => {
        if (!interrupted && new RegExp(`FROM\\s+cloud_${route === 'snapshot' ? 'current' : 'history'}\\b`, 'i').test(sql)) {
          interrupted = true;
          await fixture.db.batch([interruption === 'suspend'
            ? statement(fixture.db, "UPDATE accounts SET status='suspended' WHERE id=?", account.accountId)
            : statement(fixture.db, `INSERT INTO migration_ledger(migration_name,legacy_key,account_id,state,run_id,updated_at)
              VALUES ('saas-account-identity-v1',?,?,?,?,?)`, JSON.stringify(['chatgpt-sites', identity.subject]), account.accountId, interruption, randomUUID(), NOW)]);
        }
      } });
      const response = await cloud(a, route);
      assert.equal(interrupted, true, 'must change authority at the actual financial read boundary');
      assert.ok(response.status >= 400, await response.clone().text());
      assert.equal((await response.text()).includes('LEGACY_READ_PRIVATE_SENTINEL'), false);
      assert.deepEqual((await rows()).slice(0, 7), before);
    });
  }

  test('AC7/8: flags changing after admission cannot produce a partial shadow or stale next read', async () => {
    const a = await owner('flags-after-admission'), before = (await rows()).slice(0, 7);
    let changed = false;
    a.context.db = interceptDatabase(fixture.db, { beforeBatch: async () => {
      if (!changed) { changed = true; a.context.flags = OFF; }
    } });
    const result = await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'admitted-before-config-change'));
    assert.equal(changed, true);
    if (result.status === 200) await assertProjection(a, 1);
    else { assert.equal(result.status, 503); assert.deepEqual((await rows()).slice(0, 7), before); }
    assert.equal((await v1(a, 'snapshot')).status, 503);
    assert.equal((await cloud(a, 'snapshot')).status, 503);
  });

  test('AC7/8: exclusive v2 still blocks rollback and flags off never fall back to stale legacy', async () => {
    const a = await owner('exclusive-v2');
    a.context.flags = { ...FLAGS, shadowWriteEnabled: false };
    await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 0, 'exclusive')));
    a.context.flags = FLAGS;
    assert.equal((await v1(a, 'snapshot', 'PUT', saveBody(a, 1, 'must-not-manufacture-preimage'))).status, 503);
    await assert.rejects(rollback(a));
    a.context.flags = OFF;
    assert.equal((await cloud(a, 'snapshot')).status, 503);
    assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM cloud_current').first<Row>())?.n, 0);
  });

  test('AC11: identity observations pseudonymize IDs, redact payloads and tolerate sink rejection', async () => {
    const lines: string[] = [], observer = createSaasObservability(line => { lines.push(line); });
    const identity: VerifiedIdentity = { provider: 'chatgpt-sites', subject: 'PRIVATE_SUBJECT_SENTINEL', email: 'PRIVATE_EMAIL@example.invalid' };
    const account = await resolveAccount(fixture.db, identity, { allowProvision: true,
      observability: { observer, correlationId: randomUUID() } });
    await observer.record({ event: 'shadow', stage: 'reconcile', outcome: 'failed', status: 503,
      code: 'PRIVATE_CODE_COOKIE_TOKEN_SENTINEL', durationMs: 2 }, { accountId: account.accountId, identityId: account.identityId });
    assert.ok(lines.length >= 2);
    const output = lines.join('\n');
    for (const secret of [identity.subject, identity.email!, account.accountId, account.identityId, 'PRIVATE_CODE_COOKIE_TOKEN_SENTINEL']) assert.equal(output.includes(secret), false, secret);
    assert.ok(observer.metrics().some(metric => metric.event === 'identity' && metric.count >= 1));
    const parsed = lines.map(line => JSON.parse(line) as Row);
    assert.ok(parsed.some(event => typeof event.accountRef === 'string'));
    assert.ok(parsed.some(event => event.code === 'UNEXPECTED_ERROR'));
    const bad = createSaasObservability(async () => { throw new Error('PRIVATE_SINK_SENTINEL'); });
    assert.equal((await resolveAccount(fixture.db, identity, { allowProvision: false, observability: { observer: bad } })).accountId, account.accountId);
  });

  test('AC11: real shadow, verify and rollback wiring emits correlated sanitized events and sink failure preserves commit', async () => {
    const lines: string[] = [], inner = createSaasObservability(line => { lines.push(line); }), pending = new Set<Promise<void>>();
    const observer = {
      record(...args: Parameters<typeof inner.record>) {
        const task = inner.record(...args); pending.add(task); void task.finally(() => { pending.delete(task); }); return task;
      },
      metrics: inner.metrics,
    };
    const a = await owner('PRIVATE_SHADOW_SUBJECT'), operation = saveBody(a, 0, 'PRIVATE_SHADOW_DESCRIPTION');
    a.context.observability = { observer };
    const response = await v1(a, 'snapshot', 'PUT', operation), correlation = response.headers.get('X-Correlation-Id');
    assert.equal(await responseRevision(response), 1);
    const technicalCorrelation = randomUUID();
    await verifyMigration(fixture.db, a.identity, a.account, { observer, correlationId: technicalCorrelation });
    const failedSink = createSaasObservability(async () => { throw new Error('PRIVATE_REJECTING_SINK'); });
    a.context.observability = { observer: failedSink };
    assert.equal(await responseRevision(await v1(a, 'snapshot', 'PUT', saveBody(a, 1, 'PRIVATE_SECOND_DESCRIPTION'))), 2);
    await rollbackMigration(fixture.db, a.identity, a.account, { operator: 'synthetic-qa', reason: 'INDEPENDENT_LOG_TEST', correlationId: technicalCorrelation }, {
      observability: { observer, correlationId: technicalCorrelation },
    });
    await Promise.all([...pending]);
    const events = lines.map(line => JSON.parse(line) as Row), encoded = lines.join('\n');
    assert.ok(events.some(event => event.event === 'http' && event.route === 'snapshot' && event.status === 200 && event.correlationId === correlation));
    assert.ok(events.some(event => event.event === 'shadow' && event.stage === 'reconcile' && event.outcome === 'completed' && event.correlationId === correlation));
    assert.ok(events.some(event => event.event === 'migration' && event.stage === 'verify' && event.correlationId === technicalCorrelation));
    assert.ok(events.some(event => event.event === 'migration' && event.stage === 'rollback' && event.outcome === 'completed'));
    assert.ok(events.some(event => event.event === 'migration' && event.stage === 'rollback-fenced'));
    for (const secret of [a.identity.subject, a.identity.email!, a.account.accountId, a.account.identityId, 'PRIVATE_SHADOW_DESCRIPTION', 'PRIVATE_SECOND_DESCRIPTION']) {
      assert.equal(encoded.includes(secret), false, secret);
    }
    assert.ok(observer.metrics().some(metric => metric.event === 'shadow' && metric.count >= 1));
    assert.equal((await readMigrationLedger(fixture.db, a.account.accountId))?.state, 'rolled_back');
    await assertProjection(a, 2);
  });
});
