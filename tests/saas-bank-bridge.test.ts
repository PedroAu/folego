import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { LocalSaasDatabase, applyLocalSaasMigrations } from '../src/saas-cli.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { migrationPreflight, migrateLegacy, rollbackMigration } from '../server/saas/migration.ts';
import { handlePersonalBankRequest } from '../server/personal-bank.ts';
import type { PersonalBankContext } from '../server/personal-bank.ts';
import type { CloudDatabase, Row } from '../server/saas/types.ts';
import { BANK_FIXTURE_ITEM, BANK_FIXTURE_OWNER, bankFixtureFetch, bankFixtureSecrets } from '../src/bank-cli.ts';

const rules = Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key => [key, { limit: 10000, windowMs: 60000 }]));
const settings = { FOLEGO_SAAS_V2_READ_ENABLED: true, FOLEGO_SAAS_RATE_LIMITS: rules };
const identity = { provider: 'chatgpt-sites', subject: BANK_FIXTURE_OWNER };
function sync(body: Row, headers: Record<string,string> = {}) {
  return new Request('https://bank-bridge.fixture/api/bank/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1', ...headers }, body: JSON.stringify(body) });
}
function status() { return new Request('https://bank-bridge.fixture/api/bank/status'); }
async function fixture(verified = true) {
  const db = new LocalSaasDatabase(); await applyLocalSaasMigrations(db);
  const account = await resolveAccount(db, identity, { allowProvision: true });
  if (verified) {
    const manifest = await migrationPreflight(db, identity, account);
    await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true });
  }
  let calls = 0;
  const provider = bankFixtureFetch();
  const context: PersonalBankContext = { userId: BANK_FIXTURE_OWNER, secrets: bankFixtureSecrets(), saas: { db, identity, settings },
    fetch: async (input, init) => { calls++; return provider(input, init); }, now: () => Date.parse('2026-10-20T12:00:00Z') };
  const body = { itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER, expectedAccountId: account.accountId };
  return { db, account, context, body, calls: () => calls };
}
async function data(response: Response): Promise<Row> { return await response.json() as Row; }
function readOnlySnapshot(db: LocalSaasDatabase) {
  return ['cloud_current','cloud_history','cloud_mutations','account_current','account_history','account_mutations','account_mutation_protocols']
    .map(table => db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all());
}

test('v1 bank status and sync bridge a distinct internal UUID without changing user/item ownership or saving finances', async () => {
  const f = await fixture();
  try {
    assert.notEqual(f.account.accountId, BANK_FIXTURE_OWNER);
    const before = readOnlySnapshot(f.db);
    const profile = await handlePersonalBankRequest(status(), f.context);
    assert.equal(profile.status, 200); assert.equal((await data(profile)).accountId, f.account.accountId); assert.equal(f.calls(), 0);
    const response = await handlePersonalBankRequest(sync(f.body), f.context);
    assert.equal(response.status, 200);
    const synced = await data(response);
    assert.equal(synced.accountId, f.account.accountId); assert.equal(synced.userId, BANK_FIXTURE_OWNER); assert.equal(synced.itemId, BANK_FIXTURE_ITEM);
    assert.equal((synced.transactions as Row[]).length, 1); assert.equal(f.calls(), 6);
    assert.deepEqual(readOnlySnapshot(f.db), before);
  } finally { f.db.close(); }
});

test('v1 rejects missing/forged preconditions, unknown fields, changed user and non-allowlisted item before /auth', async () => {
  const f = await fixture();
  try {
    const legacy = { itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER };
    for (const [body, expected] of [
      [legacy, 400], [{ ...f.body, expectedAccountId: 'not-uuid' }, 400], [{ ...f.body, expectedAccountId: randomUUID() }, 409],
      [{ ...f.body, expectedUserId: 'other-user' }, 409], [{ ...f.body, itemId: randomUUID() }, 403],
      [{ ...f.body, accountId: f.account.accountId }, 400], [{ ...f.body, protocol: 'legacy' }, 400],
    ] as [Row,number][]) assert.equal((await handlePersonalBankRequest(sync(body), f.context)).status, expected);
    const forgedHeader = sync(legacy, { 'X-Account-Id': f.account.accountId, 'oai-authenticated-user-id': BANK_FIXTURE_OWNER });
    assert.equal((await handlePersonalBankRequest(forgedHeader, f.context)).status, 400);
    assert.equal(f.calls(), 0);
    assert.equal((await handlePersonalBankRequest(sync(f.body), { ...f.context, userId: 'another-owner' })).status, 403);
    assert.equal((await handlePersonalBankRequest(sync(f.body), { ...f.context, saas: { ...f.context.saas!, identity: { ...identity, subject: 'other-verified-user' } } })).status, 409);
    assert.equal(f.calls(), 0);
  } finally { f.db.close(); }
});

test('legacy authority preserves the historical body, while an account precondition still requires a real matching binding', async () => {
  const f = await fixture(false);
  try {
    f.context.saas!.settings = {};
    const body = { itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER };
    const legacy = await handlePersonalBankRequest(sync(body), f.context);
    assert.equal(legacy.status, 200); assert.equal((await data(legacy)).accountId, f.account.accountId);
    const before = f.calls();
    assert.equal((await handlePersonalBankRequest(sync({ ...body, expectedAccountId: randomUUID() }), f.context)).status, 409);
    assert.equal(f.calls(), before);
    assert.equal((await handlePersonalBankRequest(sync(f.body), f.context)).status, 200);
    f.db.sqlite.prepare('DELETE FROM auth_identities').run(); f.db.sqlite.prepare('DELETE FROM accounts').run();
    assert.equal((await handlePersonalBankRequest(sync(f.body), f.context)).status, 409);
    const withoutBinding = await handlePersonalBankRequest(sync(body), f.context);
    assert.equal(withoutBinding.status, 200); assert.equal('accountId' in await data(withoutBinding), false);
  } finally { f.db.close(); }
});

test('entirely absent v2 schema works in the old pilot without rate config or fabricated accountId', async () => {
  const db = new LocalSaasDatabase(); db.sqlite.exec(await readFile(new URL('../drizzle/0000_brainy_falcon.sql', import.meta.url), 'utf8'));
  try {
    const context: PersonalBankContext = { userId: BANK_FIXTURE_OWNER, secrets: bankFixtureSecrets(), saas: { db, identity, settings: {} }, fetch: bankFixtureFetch() };
    const profile = await handlePersonalBankRequest(status(), context);
    assert.equal(profile.status, 200); assert.equal('accountId' in await data(profile), false);
    const response = await handlePersonalBankRequest(sync({ itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER }), context);
    assert.equal(response.status, 200); assert.equal('accountId' in await data(response), false);
    assert.equal((await handlePersonalBankRequest(sync({ itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER, expectedAccountId: randomUUID() }), context)).status, 409);
  } finally { db.close(); }
});

test('fresh v1 with no persisted bank binding never provisions or accepts a browser account UUID', async () => {
  const f = await fixture(false);
  try {
    f.db.sqlite.prepare('DELETE FROM auth_identities').run(); f.db.sqlite.prepare('DELETE FROM accounts').run();
    const profile = await handlePersonalBankRequest(status(), f.context);
    assert.equal(profile.status, 200); assert.equal('accountId' in await data(profile), false);
    assert.equal((await handlePersonalBankRequest(sync(f.body), f.context)).status, 409);
    assert.equal(f.calls(), 0); assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 0);
  } finally { f.db.close(); }
});

test('suspended, unavailable authority, invalid settings and SQL failure are sanitized before external calls', async () => {
  const f = await fixture();
  try {
    f.db.sqlite.prepare("UPDATE accounts SET status='suspended'").run();
    assert.equal((await handlePersonalBankRequest(sync(f.body), f.context)).status, 403);
    f.db.sqlite.prepare("UPDATE accounts SET status='active'").run();
    f.context.saas!.settings = {};
    assert.equal((await handlePersonalBankRequest(sync(f.body), f.context)).status, 503); // verified with read off
    f.context.saas!.settings = { FOLEGO_SAAS_V2_READ_ENABLED: true };
    assert.equal((await handlePersonalBankRequest(sync(f.body), f.context)).status, 503);
    f.context.saas!.settings = settings;
    const broken: CloudDatabase = { prepare: () => { throw Error('BRIDGE_SQL_PRIVATE_SENTINEL'); }, batch: f.db.batch.bind(f.db) };
    const response = await handlePersonalBankRequest(sync(f.body), { ...f.context, saas: { ...f.context.saas!, db: broken } });
    assert.equal(response.status, 503); assert.equal((await response.text()).includes('PRIVATE_SENTINEL'), false);
    assert.equal(f.calls(), 0);
  } finally { f.db.close(); }
});

for (const operation of ['status','sync'] as const) test(`suspension between initial resolution and ${operation === 'sync' ? '/auth' : 'status response'} is rechecked`, async () => {
  const f = await fixture();
  try {
    let lookups = 0;
    const db: CloudDatabase = { prepare: sql => {
      if (sql.includes('FROM auth_identities i LEFT JOIN') && ++lookups === 2) f.db.sqlite.prepare("UPDATE accounts SET status='suspended'").run();
      return f.db.prepare(sql);
    }, batch: f.db.batch.bind(f.db) };
    const result = await handlePersonalBankRequest(operation === 'status' ? status() : sync(f.body), { ...f.context, saas: { ...f.context.saas!, db } });
    assert.equal(result.status, 403); assert.equal(f.calls(), 0); assert.equal('transactions' in await data(result), false);
  } finally { f.db.close(); }
});

for (const boundary of ['between-pages','before-return'] as const) test(`suspension ${boundary} stops provider calls or discards the completed result`, async () => {
  const f = await fixture();
  try {
    const provider = f.context.fetch!;
    f.context.fetch = async (input, init) => {
      const response = await provider(input, init), url = new URL(String(input));
      if ((boundary === 'between-pages' && url.pathname === '/accounts' && url.searchParams.get('page') === '1')
        || (boundary === 'before-return' && url.pathname === '/v2/transactions' && url.searchParams.has('after'))) f.db.sqlite.prepare("UPDATE accounts SET status='suspended'").run();
      return response;
    };
    const result = await handlePersonalBankRequest(sync(f.body), f.context);
    assert.equal(result.status, 403); assert.equal(f.calls(), boundary === 'between-pages' ? 3 : 6);
    assert.equal('transactions' in await data(result), false); assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 0);
  } finally { f.db.close(); }
});

for (const change of ['binding','new-run','preparing'] as const) test(`a ${change} change after /auth cannot silently recapture bank ownership`, async () => {
  const f = await fixture();
  try {
    const other = await resolveAccount(f.db, { ...identity, subject: 'fixture-other-account' }, { allowProvision: true });
    const provider = f.context.fetch!;
    f.context.fetch = async (input, init) => {
      const response = await provider(input, init);
      if (new URL(String(input)).pathname === '/auth') {
        if (change === 'binding') f.db.sqlite.prepare('UPDATE auth_identities SET account_id=? WHERE subject=?').run(other.accountId, identity.subject);
        else if (change === 'new-run') f.db.sqlite.prepare('UPDATE migration_ledger SET run_id=?').run(randomUUID());
        else f.db.sqlite.prepare("UPDATE migration_ledger SET state='preparing'").run();
      }
      return response;
    };
    const result = await handlePersonalBankRequest(sync(f.body), f.context);
    assert.equal(result.status, change === 'new-run' ? 409 : 503); assert.equal(f.calls(), 1);
    assert.equal('transactions' in await data(result), false);
  } finally { f.db.close(); }
});

test('ordinary data_generation changes do not masquerade as authority changes; rolled_back authority remains legacy', async () => {
  const f = await fixture();
  try {
    const provider = f.context.fetch!;
    f.context.fetch = async (input, init) => {
      const response = await provider(input, init);
      if (new URL(String(input)).pathname === '/auth') f.db.sqlite.prepare('UPDATE migration_ledger SET data_generation=data_generation+1').run();
      return response;
    };
    assert.equal((await handlePersonalBankRequest(sync(f.body), f.context)).status, 200);
    // Use a separate verified fixture: the injected generation-only fixture intentionally lacks a new manifest proof.
    const other = await fixture();
    try {
      await rollbackMigration(other.db, identity, other.account, { operator: 'fixture', reason: 'LOCAL_TEST', correlationId: randomUUID() });
      assert.equal((await handlePersonalBankRequest(sync({ itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER }), other.context)).status, 200);
    } finally { other.db.close(); }
  } finally { f.db.close(); }
});
