import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { LocalSaasDatabase, applyLocalSaasMigrations } from '../src/saas-cli.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { handleCapabilitiesRequest } from '../server/saas/capabilities.ts';
import type { CapabilitiesContext } from '../server/saas/capabilities.ts';
import { createSaasObservability } from '../server/saas/observability.ts';
import { migrationPreflight, migrateLegacy, rollbackMigration } from '../server/saas/migration.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { emptyState } from '../src/core.ts';
import type { CloudDatabase, Row } from '../server/saas/types.ts';
import { UUID } from '../server/saas/types.ts';

const identity = { provider: 'chatgpt-sites', subject: 'CAPABILITIES_SUBJECT_PRIVATE', email: 'PRIVATE@fixture.invalid' };
const rules = Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key => [key, { limit: 10000, windowMs: 60000 }]));
const enabled = { FOLEGO_SAAS_V2_READ_ENABLED: true, FOLEGO_SAAS_RATE_LIMITS: rules };
function request(path = '/api/capabilities', method = 'GET', headers: Record<string, string> = {}) { return new Request(`https://cap.fixture${path}`, { method, headers }); }
async function fixture(legacyOnly = false) {
  const db = new LocalSaasDatabase();
  if (legacyOnly) db.sqlite.exec(await readFile(new URL('../drizzle/0000_brainy_falcon.sql', import.meta.url), 'utf8'));
  else await applyLocalSaasMigrations(db);
  const context: CapabilitiesContext = { db, identityProvider: { verify: async () => identity } };
  const call = (settings: Record<string,unknown> = {}, overrides: Partial<CapabilitiesContext> = {}, req = request()) => handleCapabilitiesRequest(req, { ...context, settings, ...overrides });
  return { db, context, call };
}
async function json(response: Response): Promise<Row> { return await response.json() as Row; }
async function migrated(f: Awaited<ReturnType<typeof fixture>>) {
  const account = await resolveAccount(f.db, identity, { allowProvision: true });
  const manifest = await migrationPreflight(f.db, identity, account);
  await migrateLegacy(f.db, identity, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true });
  return account;
}
function financialRows(db: LocalSaasDatabase) {
  return ['accounts','auth_identities','migration_ledger','account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations']
    .map(table => db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all());
}

test('flags off preserve legacy without SaaS rate config, including entirely absent v2 schema', async () => {
  for (const legacyOnly of [true,false]) {
    const f = await fixture(legacyOnly);
    try {
      const response = await f.call({ FOLEGO_SAAS_RATE_LIMITS: { invalid: 'unused' } });
      assert.equal(response.status, 200); assert.deepEqual(await json(response), { version: 1, financeApi: 'legacy' });
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store'); assert.equal(response.headers.get('Vary'), 'Cookie');
      assert.match(response.headers.get('X-Correlation-Id')!, UUID);
      if (!legacyOnly) { assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 0); assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM rate_limit_buckets').get()?.n, 0); }
    } finally { f.db.close(); }
  }
});

test('enabled empty identity selects v1 without provisioning; existing legacy data selects legacy until migration', async () => {
  const f = await fixture();
  try {
    const original = financialRows(f.db);
    assert.deepEqual(await json(await f.call(enabled)), { version: 1, financeApi: 'v1' });
    assert.deepEqual(financialRows(f.db), original);
    const save = new Request('https://cap.fixture/api/cloud/snapshot', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' },
      body: JSON.stringify({ expectedUserId: identity.subject, mutationId: randomUUID(), baseRevision: 0, reason: 'save', snapshot: emptyState() }) });
    assert.equal((await handleCloudRequest(save, { db: f.db, userId: identity.subject })).status, 200);
    const before = financialRows(f.db);
    assert.deepEqual(await json(await f.call(enabled)), { version: 1, financeApi: 'legacy' });
    assert.deepEqual(financialRows(f.db), before);
  } finally { f.db.close(); }
});

test('verified authority selects v1 only with read on; flags off never resurrect legacy; rolled_back preserves legacy', async () => {
  const f = await fixture();
  try {
    const account = await migrated(f), before = financialRows(f.db);
    assert.deepEqual(await json(await f.call(enabled)), { version: 1, financeApi: 'v1' });
    assert.deepEqual(await json(await f.call()), { version: 1, financeApi: 'unavailable' });
    assert.deepEqual(financialRows(f.db), before);
    await rollbackMigration(f.db, identity, account, { operator: 'fixture', reason: 'LOCAL_TEST', correlationId: randomUUID() });
    for (const settings of [{}, enabled]) assert.deepEqual(await json(await f.call(settings)), { version: 1, financeApi: 'legacy' });
  } finally { f.db.close(); }
});

test('preparing/rolling_back block capability and suspended account returns 403', async () => {
  const f = await fixture();
  try {
    const account = await migrated(f);
    for (const state of ['preparing','rolling_back']) {
      f.db.sqlite.prepare('UPDATE migration_ledger SET state=?').run(state);
      assert.deepEqual(await json(await f.call(enabled)), { version: 1, financeApi: 'unavailable' });
      assert.deepEqual(await json(await f.call()), { version: 1, financeApi: 'unavailable' });
    }
    f.db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(account.accountId);
    assert.equal((await f.call()).status, 403);
  } finally { f.db.close(); }
});

test('partial schema, absent v2 with read on, invalid flags/rate and storage failure cannot become legacy', async () => {
  const partial = new LocalSaasDatabase(); partial.sqlite.exec('CREATE TABLE accounts(id TEXT)');
  try { assert.equal((await handleCapabilitiesRequest(request(), { db: partial, identityProvider: { verify: async () => identity } })).status, 503); }
  finally { partial.close(); }
  const f = await fixture(true);
  try {
    assert.equal((await f.call(enabled)).status, 503);
    for (const settings of [{ FOLEGO_SAAS_V2_READ_ENABLED: 'invalid' }, { FOLEGO_SAAS_V2_READ_ENABLED: true }, { FOLEGO_SAAS_V2_WRITE_ENABLED: true },
      { ...enabled, FOLEGO_SAAS_RATE_LIMITS: { auth: { limit: 1, windowMs: 1 } } }]) assert.equal((await f.call(settings)).status, 503);
    const broken: CloudDatabase = { prepare: () => { throw Error('SQL_PRIVATE_SENTINEL'); }, batch: async () => { throw Error('unused'); } };
    const failed = await f.call({}, { db: broken });
    assert.equal(failed.status, 503); assert.equal((await failed.text()).includes('PRIVATE_SENTINEL'), false);
    assert.equal((await f.call({}, { db: null })).status, 503);
  } finally { f.db.close(); }
});

test('identity/ledger incoherence and orphan identity fail closed even when flags are off', async () => {
  const f = await fixture();
  try {
    const account = await migrated(f);
    f.db.sqlite.prepare('UPDATE migration_ledger SET legacy_key=?').run(JSON.stringify(['chatgpt-sites','foreign-subject']));
    assert.equal((await f.call()).status, 503);
    f.db.sqlite.prepare('UPDATE migration_ledger SET legacy_key=?').run(JSON.stringify([identity.provider,identity.subject]));
    f.db.sqlite.exec('PRAGMA foreign_keys=OFF');
    f.db.sqlite.prepare('DELETE FROM accounts WHERE id=?').run(account.accountId);
    assert.equal((await f.call()).status, 503);
    f.db.sqlite.prepare('DELETE FROM auth_identities').run();
    assert.equal((await f.call()).status, 503); // Ledger still references this identity but there is no binding.
  } finally { f.db.close(); }
});

test('authentication, same-origin, method and ownership controls preserve sanitized no-store envelopes', async () => {
  const f = await fixture();
  try {
    for (const [req, overrides, status] of [
      [request('/api/capabilities', 'GET', { 'oai-authenticated-user-id': identity.subject }), { identityProvider: { verify: async () => null } }, 401],
      [request(), { identityProvider: { verify: async () => { throw Error('PROVIDER_PRIVATE_SENTINEL'); } } }, 503],
      [request('/api/capabilities', 'POST'), {}, 405],
      [request('/api/capabilities?accountId=forged'), {}, 400],
      [request('/api/capabilities', 'GET', { 'X-Account-Id': randomUUID() }), {}, 400],
      [request('/api/capabilities', 'GET', { Origin: 'https://evil.fixture' }), {}, 403],
      [request('/api/capabilities', 'GET', { 'Sec-Fetch-Site': 'cross-site' }), {}, 403],
    ] as [Request, Partial<CapabilitiesContext>, number][]) {
      const response = await f.call({}, overrides, req);
      assert.equal(response.status, status); assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      const body = await json(response), error = body.error as Row;
      assert.equal(error.correlationId, response.headers.get('X-Correlation-Id')); assert.equal(JSON.stringify(body).includes('PRIVATE_SENTINEL'), false);
    }
  } finally { f.db.close(); }
});

test('bootstrap consumes explicit admission/auth/read quotas and logs no identity/account content', async () => {
  const f = await fixture(), lines: string[] = [];
  try {
    const account = await migrated(f), observer = createSaasObservability(line => { lines.push(line); });
    const limited = { ...enabled, FOLEGO_SAAS_RATE_LIMITS: { ...rules, read: { limit: 1, windowMs: 60000 } } };
    const context = { clock: () => Date.parse('2026-10-20T12:00:00Z'), observability: { observer } };
    assert.equal((await f.call(limited, context)).status, 200);
    const denied = await f.call(limited, context);
    assert.equal(denied.status, 429); assert.equal(denied.headers.get('Retry-After'), '60');
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM rate_limit_buckets').get()?.n, 4); // admission, auth identity, read identity, read account.
    const log = lines.join('');
    for (const privateValue of [identity.subject, identity.email, account.accountId, account.identityId]) assert.equal(log.includes(privateValue), false);
    assert.equal(JSON.stringify(await json(denied)).includes(account.accountId), false);
  } finally { f.db.close(); }
});
