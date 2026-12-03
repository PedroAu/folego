import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalSaasDatabase, applyLocalSaasMigrations, runSaasCli } from '../src/saas-cli.ts';
import { emptyState } from '../src/core.ts';
import { resolveAccount, findAccount, sitesIdentityProvider } from '../server/saas/identity.ts';
import { readSaasFlags } from '../server/saas/flags.ts';
import { canonicalHash } from '../server/saas/storage.ts';
import { ensureEmptyAuthority, legacyKey, migrateLegacy, migrationAuthority, migrationPreflight, readMigrationLedger, rollbackMigration, verifyMigration } from '../server/saas/migration.ts';
import { SaasError } from '../server/saas/types.ts';
import type { VerifiedIdentity } from '../server/saas/types.ts';

async function fixture(filename?: string) {
  const db = new LocalSaasDatabase(filename);
  await applyLocalSaasMigrations(db);
  return db;
}
const identity: VerifiedIdentity = { provider: 'chatgpt-sites', subject: 'fixture-legacy-owner', email: 'same@fixture.invalid', emailVerified: true };
function seed(db: LocalSaasDatabase, subject = identity.subject, versions = 1) {
  const now = '2026-10-20T12:00:00.000Z';
  for (let revision = 1; revision <= versions; revision++) {
    const mutation = randomUUID(), hash = revision.toString(16).padStart(64, '0'), snapshot = JSON.stringify(emptyState());
    db.sqlite.prepare('INSERT INTO cloud_history VALUES (?,?,?,?,?)').run(subject, revision, snapshot, now, 'save');
    db.sqlite.prepare('INSERT INTO cloud_mutations VALUES (?,?,?,?,?)').run(subject, mutation, hash, revision, now);
    if (revision === versions) db.sqlite.prepare('INSERT INTO cloud_current VALUES (?,?,?,?,?,?)').run(subject, revision, snapshot, now, mutation, hash);
  }
}
const audit = () => ({ operator: 'synthetic-operator', reason: 'LOCAL_REHEARSAL', correlationId: randomUUID() });
function code(expected: string) { return (error: unknown) => error instanceof SaasError && error.code === expected; }

test('official Drizzle migration is additive and repeatable with FK/reason/revision checks', async () => {
  const db = await fixture();
  try {
    await applyLocalSaasMigrations(db);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get()?.n, 3);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 0);
    assert.throws(() => db.sqlite.prepare('INSERT INTO account_history VALUES (?,?,?,?,?)').run(randomUUID(), 1, '{}', 'now', 'save'), /FOREIGN KEY/);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    assert.throws(() => db.sqlite.prepare('INSERT INTO account_history VALUES (?,?,?,?,?)').run(account.accountId, 0, '{}', 'now', 'save'), /CHECK/);
    assert.throws(() => db.sqlite.prepare('INSERT INTO account_history VALUES (?,?,?,?,?)').run(account.accountId, 1, '{}', 'now', 'invalid'), /CHECK/);
    assert.deepEqual(db.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='cloud_current'").get()?.n, 1);
  } finally { db.close(); }
});

test('concurrent provisioning on two connections converges without orphan accounts; repeated email stays separate', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'saas-foundation-'));
  const filename = join(directory, 'concurrency.sqlite');
  const a = await fixture(filename), b = new LocalSaasDatabase(filename);
  try {
    const results = await Promise.all([resolveAccount(a, identity, { allowProvision: true }), resolveAccount(b, identity, { allowProvision: true })]);
    assert.equal(results[0].accountId, results[1].accountId);
    assert.equal(a.sqlite.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 1);
    assert.equal(a.sqlite.prepare('SELECT count(*) AS n FROM auth_identities').get()?.n, 1);
    const other = await resolveAccount(a, { ...identity, subject: 'other-owner' }, { allowProvision: true });
    assert.notEqual(other.accountId, results[0].accountId);
    assert.equal(a.sqlite.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 2);
    assert.deepEqual(a.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { a.close(); b.close(); await rm(directory, { recursive: true, force: true }); }
});

test('identity absence, forbidden provision, suspended account and provider failure fail closed', async () => {
  const db = await fixture();
  try {
    await assert.rejects(resolveAccount(db, null, { allowProvision: true }), code('AUTH_REQUIRED'));
    await assert.rejects(resolveAccount(db, identity, { allowProvision: false }), code('PROVISION_FORBIDDEN'));
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 0);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(account.accountId);
    await assert.rejects(findAccount(db, identity), code('ACCOUNT_FORBIDDEN'));
    const provider = sitesIdentityProvider(async () => { throw new Error('secret upstream token'); });
    await assert.rejects(provider.verify(new Request('https://fixture.local', { headers: { 'oai-user-id': 'victim' } })), error => error instanceof SaasError && error.status === 503 && !error.message.includes('token'));
    const absent = sitesIdentityProvider(async () => null);
    assert.equal(await absent.verify(new Request('https://fixture.local', { headers: { 'oai-user-id': 'victim' } })), null);
  } finally { db.close(); }
});

test('flags default off, invalid values closed; M3 read-only permitted; write requires read and shadow requires write', () => {
  assert.deepEqual(readSaasFlags(), { readEnabled: false, writeEnabled: false, shadowWriteEnabled: false });
  assert.equal(readSaasFlags({ FOLEGO_SAAS_V2_READ_ENABLED: 'true' }).readEnabled, true);
  for (const value of ['', 'TRUE', '0', 1, null, {}, []]) assert.throws(() => readSaasFlags({ FOLEGO_SAAS_V2_READ_ENABLED: value }), code('FLAGS_INVALID'));
  assert.throws(() => readSaasFlags({ FOLEGO_SAAS_V2_WRITE_ENABLED: true }), code('FLAGS_INVALID'));
  assert.throws(() => readSaasFlags({ FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED: true }), code('FLAGS_INVALID'));
});

test('migration confirmation is bound to account and manifest; 51 versions copied faithfully with original receipt hashes', async () => {
  const db = await fixture();
  try {
    seed(db, identity.subject, 51);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM migration_ledger').get()?.n, 0);
    const preflight = await migrationPreflight(db, identity, account);
    await assert.rejects(migrateLegacy(db, identity, account, { accountId: randomUUID(), manifestHash: preflight.hash, backupVerified: true }), code('MIGRATION_CONFIRMATION_REQUIRED'));
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 0);
    const result = await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true });
    assert.equal(result.verified, true);
    assert.deepEqual(result.manifest.counts, { current: 1, history: 51, mutations: 51, protocols: 0 });
    assert.equal(await migrationAuthority(db, account.accountId, identity.subject), 'v2');
    assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM account_mutations WHERE hash_version='legacy-user-v1'").get()?.n, 51);
    assert.deepEqual(db.sqlite.prepare('SELECT request_hash FROM cloud_mutations ORDER BY mutation_id').all(), db.sqlite.prepare('SELECT request_hash FROM account_mutations ORDER BY mutation_id').all());
    assert.equal((await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true })).verified, true);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_history').get()?.n, 51);
    await rollbackMigration(db, identity, account, audit());
    assert.equal(await migrationAuthority(db, account.accountId, identity.subject), 'legacy');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_history').get()?.n, 51);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n, 51);
  } finally { db.close(); }
});

test('invalid legacy state, copy fault and manifest change never verify; explicit resume preserves origin', async () => {
  const db = await fixture();
  try {
    seed(db);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const preflight = await migrationPreflight(db, identity, account);
    db.sqlite.exec("CREATE TRIGGER fail_copy BEFORE INSERT ON account_history BEGIN SELECT RAISE(ABORT,'fixture secret'); END");
    const confirmation = { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true };
    await assert.rejects(migrateLegacy(db, identity, account, confirmation));
    assert.equal((await readMigrationLedger(db, account.accountId))?.state, 'preparing');
    assert.equal(await migrationAuthority(db, account.accountId, identity.subject), 'blocked');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 0);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_current').get()?.n, 1);
    db.sqlite.exec('DROP TRIGGER fail_copy');
    await assert.rejects(migrateLegacy(db, identity, account, confirmation), code('MIGRATION_BUSY'));
    assert.equal((await migrateLegacy(db, identity, account, confirmation, { resume: true })).verified, true);
    db.sqlite.exec("UPDATE cloud_history SET snapshot='{invalid'");
    await assert.rejects(verifyMigration(db, identity, account), code('MIGRATION_DIVERGED'));
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 1);
  } finally { db.close(); }
});

test('manifest mismatch leaves durable fence; fresh explicit confirmation can resume; rollback divergence blocks legacy', async () => {
  const db = await fixture();
  try {
    seed(db);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const preflight = await migrationPreflight(db, identity, account);
    await assert.rejects(migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: 'f'.repeat(64), backupVerified: true }), code('MIGRATION_MANIFEST_CHANGED'));
    assert.equal(await migrationAuthority(db, account.accountId, identity.subject), 'blocked');
    await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true }, { resume: true });
    db.sqlite.prepare('INSERT INTO account_mutations VALUES (?,?,?,?,?,?)').run(account.accountId, randomUUID(), 'a'.repeat(64), 1, '2026-10-20T12:00:00.000Z', 'account-v1');
    const rejectedLedger = await readMigrationLedger(db, account.accountId);
    await assert.rejects(rollbackMigration(db, identity, account, audit()), code('MIGRATION_DIVERGED'));
    assert.deepEqual(await readMigrationLedger(db, account.accountId), rejectedLedger);
    assert.equal((await readMigrationLedger(db, account.accountId))?.state, 'verified');
    assert.equal(await migrationAuthority(db, account.accountId, identity.subject), 'v2');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_mutations').get()?.n, 2);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_mutations').get()?.n, 1);
  } finally { db.close(); }
});

test('copy fault after copy remains invisible until explicit resumed comparison; empty identity never merges with populated one', async () => {
  const db = await fixture();
  try {
    seed(db);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const preflight = await migrationPreflight(db, identity, account);
    const confirmation = { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true };
    await assert.rejects(migrateLegacy(db, identity, account, confirmation, { onStage(stage) { if (stage === 'copied') throw new Error('Injected crash'); } }));
    assert.equal(await migrationAuthority(db, account.accountId, identity.subject), 'blocked');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 1);
    await migrateLegacy(db, identity, account, confirmation, { resume: true });
    const otherIdentity = { ...identity, subject: 'empty-owner' };
    const other = await resolveAccount(db, otherIdentity, { allowProvision: true });
    const empty = await migrationPreflight(db, otherIdentity, other);
    await migrateLegacy(db, otherIdentity, other, { accountId: other.accountId, manifestHash: empty.hash, backupVerified: true });
    assert.deepEqual((await verifyMigration(db, otherIdentity, other)).manifest.counts, { current: 0, history: 0, mutations: 0, protocols: 0 });
    assert.notEqual(legacyKey(identity), legacyKey(otherIdentity));
    assert.equal(await canonicalHash({ b: 2, a: 1 }), await canonicalHash({ a: 1, b: 2 }));
  } finally { db.close(); }
});

test('CLI runs synthetic provision/preflight/confirm/verify/rollback; errors and stdout never disclose subject or email', async () => {
  const name = `test-${randomUUID()}.sqlite`, common = ['--synthetic', '--fixture', name, '--identity', 'fixture-test'];
  try {
    const provision = await runSaasCli(['provision', ...common]);
    assert.equal(provision.exitCode, 0);
    const preflight = await runSaasCli(['preflight', ...common]);
    assert.equal(preflight.exitCode, 0);
    assert.equal(preflight.output.backupVerified, true);
    const copied = await runSaasCli(['migrate', ...common, '--confirm-account', String(provision.output.accountId), '--confirm-manifest', String((preflight.output.manifest as { hash: string }).hash)]);
    assert.equal(copied.exitCode, 0);
    assert.equal((await runSaasCli(['verify', ...common])).exitCode, 0);
    const rollback = await runSaasCli(['rollback', ...common, '--operator', 'fixture-operator', '--reason', 'LOCAL_TEST', '--correlation-id', randomUUID()]);
    assert.equal(rollback.exitCode, 0);
    assert.doesNotMatch(JSON.stringify([provision, preflight, copied, rollback]), /synthetic:fixture|same@fixture|snapshot|subject/);
    assert.equal((await runSaasCli(['provision'])).exitCode, 2);
    assert.equal((await runSaasCli(['inspect', ...common, '--unknown'])).exitCode, 2);
    assert.equal((await runSaasCli(['inspect', '--synthetic', '--fixture', '../personal.sqlite'])).exitCode, 2);
  } finally {
    const root = new URL('../.tmp/saas-01-fixtures/', import.meta.url);
    await rm(new URL(name, root), { force: true });
    await rm(new URL(`${name}.backup.sqlite`, root), { force: true });
  }
});


test('empty authority bootstrap is atomic, idempotent and never copies populated legacy data', async () => {
  const db = await fixture();
  try {
    const account = await resolveAccount(db, identity, { allowProvision: true });
    await Promise.all([ensureEmptyAuthority(db, identity, account), ensureEmptyAuthority(db, identity, account)]);
    assert.equal(await migrationAuthority(db, account.accountId, identity.subject), 'v2');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 0);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM migration_ledger').get()?.n, 1);
    const populatedIdentity = { ...identity, subject: 'populated-owner' };
    const populated = await resolveAccount(db, populatedIdentity, { allowProvision: true });
    seed(db, populatedIdentity.subject);
    await assert.rejects(ensureEmptyAuthority(db, populatedIdentity, populated), code('MIGRATION_CONFIRMATION_REQUIRED'));
    assert.equal(await readMigrationLedger(db, populated.accountId), null);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 0);
  } finally { db.close(); }
});


for (const stage of ['fenced', 'copied'] as const) test(`suspension at ${stage} prevents subsequent migration copy/finalization`, async () => {
  const db = await fixture();
  try {
    seed(db);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const preflight = await migrationPreflight(db, identity, account);
    await assert.rejects(migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true }, {
      onStage(current) { if (current === stage) db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(account.accountId); },
    }), code('ACCOUNT_FORBIDDEN'));
    assert.equal((await readMigrationLedger(db, account.accountId))?.state, 'preparing');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, stage === 'fenced' ? 0 : 1);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_current').get()?.n, 1);
  } finally { db.close(); }
});

test('suspension at rollback fence prevents return to legacy authority', async () => {
  const db = await fixture();
  try {
    seed(db);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const preflight = await migrationPreflight(db, identity, account);
    await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true });
    await assert.rejects(rollbackMigration(db, identity, account, audit(), {
      onStage(stage) { if (stage === 'rollback-fenced') db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(account.accountId); },
    }), code('ACCOUNT_FORBIDDEN'));
    assert.equal((await readMigrationLedger(db, account.accountId))?.state, 'rolling_back');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 1);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_current').get()?.n, 1);
  } finally { db.close(); }
});

for (const field of ['manifest', 'source_hash', 'target_hash'] as const) test(`verify rejects isolated persisted ledger tampering: ${field}`, async () => {
  const db = await fixture();
  try {
    seed(db);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const preflight = await migrationPreflight(db, identity, account);
    await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true });
    db.sqlite.prepare(`UPDATE migration_ledger SET ${field}=? WHERE account_id=?`).run(field === 'manifest' ? '{}' : 'a'.repeat(64), account.accountId);
    const rejectedLedger = await readMigrationLedger(db, account.accountId);
    await assert.rejects(verifyMigration(db, identity, account), code('MIGRATION_LEDGER_INVALID'));
    await assert.rejects(rollbackMigration(db, identity, account, audit()), code('MIGRATION_LEDGER_INVALID'));
    assert.deepEqual(await readMigrationLedger(db, account.accountId), rejectedLedger);
    assert.equal((await readMigrationLedger(db, account.accountId))?.state, 'verified');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n, 1);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_current').get()?.n, 1);
  } finally { db.close(); }
});

test('incremental manifest preserves exact canonical-json-v1 bytes with all table metadata', async () => {
  const db = await fixture();
  try {
    seed(db, identity.subject, 3);
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const expected = {
      current: db.sqlite.prepare('SELECT revision,snapshot,updated_at,mutation_id,request_hash FROM cloud_current WHERE user_id=? ORDER BY revision').all(identity.subject).map(row => ({ ...row, snapshot: JSON.parse(String(row.snapshot)) })),
      history: db.sqlite.prepare('SELECT revision,snapshot,updated_at,reason FROM cloud_history WHERE user_id=? ORDER BY revision').all(identity.subject).map(row => ({ ...row, snapshot: JSON.parse(String(row.snapshot)) })),
      mutations: db.sqlite.prepare('SELECT mutation_id,request_hash,revision,updated_at FROM cloud_mutations WHERE user_id=? ORDER BY mutation_id').all(identity.subject),
    };
    assert.equal((await migrationPreflight(db, identity, account)).hash, await canonicalHash(expected));
  } finally { db.close(); }
});

test('50 near-1-MiB versions migrate with snapshot reads bounded to one row; no reduction of snapshot/history limits', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'saas-manifest-volume-'));
  const db = await fixture(join(directory, 'volume.sqlite'));
  try {
    const transaction = { id: 'limit-000000', description: 's'.repeat(160), amountCents: 1, type: 'income' as const, date: '2026-10-20', category: 'Synthetic', source: 'manual' as const };
    const overhead = new TextEncoder().encode(JSON.stringify(emptyState())).byteLength;
    const rowBytes = new TextEncoder().encode(JSON.stringify(transaction)).byteLength + 1;
    const size = Math.floor((1024 * 1024 - overhead - 1024) / rowBytes);
    const state = { ...emptyState(), transactions: Array.from({ length: size }, (_, index) => ({ ...transaction, id: `limit-${String(index).padStart(6, '0')}` })) };
    const json = JSON.stringify(state), snapshotBytes = new TextEncoder().encode(json).byteLength;
    assert.ok(snapshotBytes > 1024 * 1024 * 0.99 && snapshotBytes <= 1024 * 1024);
    const now = '2026-10-20T12:00:00.000Z';
    for (let revision = 1; revision <= 50; revision++) {
      const mutationId = randomUUID(), hash = revision.toString(16).padStart(64, '0');
      db.sqlite.prepare('INSERT INTO cloud_history VALUES (?,?,?,?,?)').run(identity.subject, revision, json, now, 'save');
      db.sqlite.prepare('INSERT INTO cloud_mutations VALUES (?,?,?,?,?)').run(identity.subject, mutationId, hash, revision, now);
      if (revision === 50) db.sqlite.prepare('INSERT INTO cloud_current VALUES (?,?,?,?,?,?)').run(identity.subject, revision, json, now, mutationId, hash);
    }
    let snapshotQueries = 0;
    const prepare = db.prepare.bind(db);
    db.prepare = query => {
      if (/^SELECT (?:t\.)?revision,(?:(?:t\.)?snapshot|CASE WHEN length\(CAST\((?:t\.)?snapshot)/.test(query)) {
        snapshotQueries++;
        assert.match(query, /LIMIT \?/);
      }
      return prepare(query);
    };
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const preflight = await migrationPreflight(db, identity, account);
    const result = await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: preflight.hash, backupVerified: true });
    assert.deepEqual(result.manifest.counts, { current: 1, history: 50, mutations: 50, protocols: 0 });
    assert.equal(result.manifest.hash, preflight.hash);
    assert.ok(snapshotQueries >= 50 * 4);
    t.diagnostic(JSON.stringify({ environment: 'Node SQLite fixture', snapshotBytes, historyVersions: 50, boundedSnapshotQueries: snapshotQueries, workerMemoryVerified: false }));
  } finally { db.close(); await rm(directory, { recursive: true, force: true }); }
});
