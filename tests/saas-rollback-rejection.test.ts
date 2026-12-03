import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LocalSaasDatabase, applyLocalSaasMigrations } from '../src/saas-cli.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { migrateLegacy, migrationPreflight, readMigrationLedger, rollbackMigration, verifyMigration } from '../server/saas/migration.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import { emptyState } from '../src/core.ts';
import { SaasError } from '../server/saas/types.ts';
import type { CloudDatabase, Row } from '../server/saas/types.ts';

const identity = { provider: 'chatgpt-sites', subject: 'synthetic-rollback-rejection' };
const audit = () => ({ operator: 'synthetic-rollback', reason: 'LOCAL_REJECTION_PROOF', correlationId: randomUUID() });
const expectedCode = (code: string) => (error: unknown) => error instanceof SaasError && error.code === code;
const tables = ['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
async function fixture() {
  const db = new LocalSaasDatabase(); await applyLocalSaasMigrations(db);
  const account = await resolveAccount(db, identity, { allowProvision: true });
  const manifest = await migrationPreflight(db, identity, account);
  await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true });
  const ledger = () => readMigrationLedger(db, account.accountId);
  const financial = () => tables.map(table => db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all());
  const api = (method = 'GET', body?: Row, shadow = false, flagsOn = true) => handleSaasRequest(new Request('https://rollback.fixture/api/v1/finance/snapshot', { method,
    headers: { Origin: 'https://rollback.fixture', 'Content-Type': 'application/json', 'X-Finance-App': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) }),
  { db, flags: { readEnabled: flagsOn, writeEnabled: flagsOn, shadowWriteEnabled: shadow }, identityProvider: { verify: async () => identity }, limiter: { consume: async () => ({ allowed: true }) } });
  const save = (baseRevision: number, shadow = true) => api('PUT', { expectedAccountId: account.accountId, baseRevision, mutationId: randomUUID(), reason: 'save', snapshot: emptyState() }, shadow);
  return { db, account, ledger, financial, api, save };
}

test('exclusive v2 rejection preserves the complete ledger, proofs, receipts and usable v2 authority', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.save(0, false)).status, 200);
    const before = await f.ledger(), financial = f.financial();
    await assert.rejects(rollbackMigration(f.db, identity, f.account, audit()), expectedCode('MIGRATION_DIVERGED'));
    assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.financial(), financial);
    assert.equal((await f.api()).status, 200); assert.equal((await f.save(1, false)).status, 200);
    assert.equal((await f.api('GET', undefined, false, false)).status, 503);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM cloud_current').get()?.n, 0);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_mutation_protocols').get()?.n, 0);
  } finally { f.db.close(); }
});

for (const field of ['manifest','source_hash','target_hash'] as const) test(`preexisting ${field} tamper is rejected without normalizing any ledger field`, async () => {
  const f = await fixture();
  try {
    f.db.sqlite.prepare(`UPDATE migration_ledger SET ${field}=?`).run(field === 'manifest' ? '{}' : 'e'.repeat(64));
    const before = await f.ledger(), financial = f.financial();
    await assert.rejects(rollbackMigration(f.db, identity, f.account, audit()), expectedCode('MIGRATION_LEDGER_INVALID'));
    assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.financial(), financial);
    await assert.rejects(verifyMigration(f.db, identity, f.account), expectedCode('MIGRATION_LEDGER_INVALID'));
    assert.deepEqual(await f.ledger(), before);
  } finally { f.db.close(); }
});

for (const defect of ['missing-sidecar','tampered-sidecar'] as const) test(`preexisting ${defect} rejects proof without acquiring a fence or permitting the next shadow write`, async () => {
  const f = await fixture();
  try {
    assert.equal((await f.save(0)).status, 200);
    if (defect === 'missing-sidecar') f.db.sqlite.prepare('DELETE FROM account_mutation_protocols').run();
    else f.db.sqlite.prepare('UPDATE account_mutation_protocols SET legacy_request_hash=?').run('f'.repeat(64));
    const before = await f.ledger(), financial = f.financial();
    await assert.rejects(rollbackMigration(f.db, identity, f.account, audit()), expectedCode('MIGRATION_DIVERGED'));
    assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.financial(), financial);
    assert.equal((await f.api()).status, 200); // Preserving authority is not certification of shadow integrity.
    assert.equal((await f.save(1)).status, 503); assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.financial(), financial);
  } finally { f.db.close(); }
});

test('legitimate shadow write in the actual preflight-to-CAS window wins without a rollback fence', async () => {
  const f = await fixture();
  try {
    const before = await f.ledger(); let injected = false; let acceptedLedger: Row | null = null;
    const db: CloudDatabase = { prepare: f.db.prepare.bind(f.db), batch: async statements => {
      if (!injected) { injected = true; assert.equal((await f.save(0)).status, 200); acceptedLedger = await f.ledger(); }
      return f.db.batch(statements);
    } };
    await assert.rejects(rollbackMigration(db, identity, f.account, audit()), expectedCode('MIGRATION_BUSY'));
    assert.equal(injected, true); assert.deepEqual(await f.ledger(), acceptedLedger);
    assert.equal((await f.ledger())?.run_id, before?.run_id); assert.equal((await f.ledger())?.state, 'verified');
    assert.equal((await f.ledger())?.data_generation, 1); assert.equal((await f.save(1)).status, 200);
  } finally { f.db.close(); }
});

for (const mutation of ['suspend','binding','legacy-key','run-id'] as const) test(`${mutation} winning just before CAS prevents acquisition and preserves the winner`, async () => {
  const f = await fixture();
  try {
    const other = await resolveAccount(f.db, { ...identity, subject: 'other-synthetic-rollback' }, { allowProvision: true });
    let injected = false; let winner: Row | null = null;
    const db: CloudDatabase = { prepare: f.db.prepare.bind(f.db), batch: async statements => {
      if (!injected) {
        injected = true;
        if (mutation === 'suspend') f.db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(f.account.accountId);
        else if (mutation === 'binding') f.db.sqlite.prepare('UPDATE auth_identities SET account_id=? WHERE id=?').run(other.accountId, f.account.identityId);
        else if (mutation === 'legacy-key') f.db.sqlite.prepare('UPDATE migration_ledger SET legacy_key=?').run(JSON.stringify([identity.provider, 'other-synthetic-rollback']));
        else f.db.sqlite.prepare('UPDATE migration_ledger SET run_id=?').run(randomUUID());
        winner = await f.ledger();
      }
      return f.db.batch(statements);
    } };
    await assert.rejects(rollbackMigration(db, identity, f.account, audit()), expectedCode('MIGRATION_BUSY'));
    assert.equal(injected, true); assert.deepEqual(await f.ledger(), winner); assert.equal((await f.ledger())?.state, 'verified');
  } finally { f.db.close(); }
});

for (const defect of ['sidecar','generation','suspend','binding','stolen-run'] as const) test(`post-fence ${defect} stays blocked and never restores verified`, async () => {
  const f = await fixture();
  try {
    assert.equal((await f.save(0)).status, 200);
    // A persisted generation proof makes a later generation-only tamper observable on explicit resume.
    if (defect === 'generation') await verifyMigration(f.db, identity, f.account);
    const financial = f.financial(); let winner: Row | null = null;
    const other = await resolveAccount(f.db, { ...identity, subject: 'other-post-fence' }, { allowProvision: true });
    await assert.rejects(rollbackMigration(f.db, identity, f.account, audit(), { onStage: async stage => {
      if (stage !== 'rollback-fenced') return;
      if (defect === 'sidecar') f.db.sqlite.prepare('UPDATE account_mutation_protocols SET legacy_request_hash=?').run('d'.repeat(64));
      else if (defect === 'generation') f.db.sqlite.prepare('UPDATE migration_ledger SET data_generation=data_generation+1').run();
      else if (defect === 'suspend') f.db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(f.account.accountId);
      else if (defect === 'binding') f.db.sqlite.prepare('UPDATE auth_identities SET account_id=? WHERE id=?').run(other.accountId, f.account.identityId);
      else { f.db.sqlite.prepare('UPDATE migration_ledger SET run_id=?,rollback_audit=?').run(randomUUID(), JSON.stringify(audit())); winner = await f.ledger(); }
    } }));
    assert.equal((await f.ledger())?.state, 'rolling_back');
    if (winner) assert.deepEqual(await f.ledger(), winner);
    else if (defect === 'binding') {
      // The authenticated identity now resolves B, whose occupied legacy source requires confirmation.
      const read = await f.api(); assert.equal(read.status, 409);
      const payload = await read.json() as Row;
      assert.equal((payload.error as Row).code, 'MIGRATION_CONFIRMATION_REQUIRED');
      assert.equal('snapshot' in payload, false); assert.equal('history' in payload, false);
    } else assert.equal((await f.api()).status, defect === 'suspend' ? 403 : 503);
    const after = f.financial();
    if (defect === 'sidecar') assert.deepEqual(after.filter((_, index) => tables[index] !== 'account_mutation_protocols'), financial.filter((_, index) => tables[index] !== 'account_mutation_protocols'));
    else assert.deepEqual(after, financial);
    if (defect === 'sidecar' || defect === 'generation') {
      await assert.rejects(rollbackMigration(f.db, identity, f.account, audit(), { resume: true }));
      assert.equal((await f.ledger())?.state, 'rolling_back');
    }
  } finally { f.db.close(); }
});

test('post-fence temporary storage failure keeps durable fence; explicit resume recomputes valid proof', async () => {
  const f = await fixture();
  try {
    const financial = f.financial(); let offline = false;
    const unavailable = new Error('SYNTHETIC_STORAGE_OFFLINE');
    const db: CloudDatabase = { prepare: sql => { if (offline) throw unavailable; return f.db.prepare(sql); }, batch: f.db.batch.bind(f.db) };
    await assert.rejects(rollbackMigration(db, identity, f.account, audit(), { onStage: stage => { if (stage === 'rollback-fenced') offline = true; } }), error => error === unavailable);
    assert.equal((await f.ledger())?.state, 'rolling_back');
    await assert.rejects(rollbackMigration(f.db, identity, f.account, audit()), expectedCode('ROLLBACK_BLOCKED'));
    await rollbackMigration(f.db, identity, f.account, audit(), { resume: true });
    assert.equal((await f.ledger())?.state, 'rolled_back'); assert.deepEqual(f.financial(), financial);
  } finally { f.db.close(); }
});

test('a resumed winner cannot be overwritten by the original rollback after its fence hook returns', async () => {
  const f = await fixture();
  try {
    const financial = f.financial(); let winner: Row | null = null;
    await assert.rejects(rollbackMigration(f.db, identity, f.account, audit(), { onStage: async stage => {
      if (stage !== 'rollback-fenced') return;
      await rollbackMigration(f.db, identity, f.account, audit(), { resume: true }); winner = await f.ledger();
    } }), expectedCode('MIGRATION_BUSY'));
    assert.ok(winner); assert.deepEqual(await f.ledger(), winner); assert.equal((await f.ledger())?.state, 'rolled_back'); assert.deepEqual(f.financial(), financial);
  } finally { f.db.close(); }
});

test('failed acquisition batch cannot claim a fence, publish proof or change the previous ledger', async () => {
  const f = await fixture();
  try {
    const before = await f.ledger(), financial = f.financial(); let hooked = false;
    const db: CloudDatabase = { prepare: f.db.prepare.bind(f.db), batch: async () => [{ success: false }] };
    await assert.rejects(rollbackMigration(db, identity, f.account, audit(), { onStage: () => { hooked = true; } }), expectedCode('STORAGE_UNAVAILABLE'));
    assert.equal(hooked, false); assert.deepEqual(await f.ledger(), before); assert.deepEqual(f.financial(), financial);
  } finally { f.db.close(); }
});

test('two preflight-complete rollbacks compete for one CAS owner; loser never changes the winner', async () => {
  const f = await fixture();
  try {
    let arrivals = 0; let release: () => void = () => {};
    const bothReady = new Promise<void>(resolve => { release = resolve; });
    const db: CloudDatabase = { prepare: f.db.prepare.bind(f.db), batch: async statements => {
      if (++arrivals <= 2) { if (arrivals === 2) release(); await bothReady; }
      return f.db.batch(statements);
    } };
    const attempts = await Promise.allSettled([rollbackMigration(db, identity, f.account, audit()), rollbackMigration(db, identity, f.account, audit())]);
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
    const failed = attempts.find(result => result.status === 'rejected') as PromiseRejectedResult;
    assert.equal(expectedCode('MIGRATION_BUSY')(failed.reason), true);
    const winner = await f.ledger(); assert.equal(winner?.state, 'rolled_back');
    await rollbackMigration(f.db, identity, f.account, audit());
    assert.deepEqual(await f.ledger(), winner);
  } finally { f.db.close(); }
});
