import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { LocalSaasDatabase, runSaasCli } from '../src/saas-cli.ts';
import { emptyState } from '../src/core.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import { createSaasObservability } from '../server/saas/observability.ts';

/** Reuse the real shadow API to create the receipt+sidecar; avoid hand-written protocol fixtures. */
async function fixture() {
  const name = `backup-${randomUUID()}.sqlite`, identityName = `fixture-backup-${randomUUID()}`;
  const filename = fileURLToPath(new URL(`../.tmp/saas-01-fixtures/${name}`, import.meta.url));
  const backupFilename = `${filename}.backup.sqlite`;
  const argv = ['--synthetic', '--fixture', name, '--identity', identityName];
  const observer = createSaasObservability(() => {});
  const provision = await runSaasCli(['provision', ...argv], { observer });
  assert.equal(provision.exitCode, 0, JSON.stringify(provision.output));
  const db = new LocalSaasDatabase(filename);
  try {
    const identity = { provider: 'chatgpt-sites', subject: `synthetic:${identityName}` };
    const account = await resolveAccount(db, identity, { allowProvision: false });
    const request = new Request('https://backup.fixture/api/v1/finance/snapshot', { method: 'PUT', headers: {
      Origin: 'https://backup.fixture', 'X-Finance-App': '1', 'Content-Type': 'application/json',
    }, body: JSON.stringify({ expectedAccountId: account.accountId, baseRevision: 0, mutationId: randomUUID(), reason: 'save', snapshot: emptyState() }) });
    const accepted = await handleSaasRequest(request, { db, flags: { readEnabled: true, writeEnabled: true, shadowWriteEnabled: true },
      identityProvider: { verify: async () => identity }, limiter: { consume: async () => ({ allowed: true }) } });
    assert.equal(accepted.status, 200, await accepted.text());
    const sidecars = db.sqlite.prepare('SELECT * FROM account_mutation_protocols ORDER BY account_id,mutation_id').all();
    const receipts = db.sqlite.prepare('SELECT * FROM account_mutations ORDER BY account_id,mutation_id').all();
    assert.equal(sidecars.length, 1); assert.equal(receipts.length, 1);
    assert.equal(sidecars[0].account_request_hash, receipts[0].request_hash);
    assert.equal(sidecars[0].mutation_id, receipts[0].mutation_id);
    return { filename, backupFilename, argv, observer, sidecars, receipts,
      cleanup: () => Promise.all([filename, backupFilename].map(path => rm(path, { force: true }))) };
  } finally { db.close(); }
}

test('CLI preflight verifies restored populated sidecar and preserves its primary receipt exactly', async () => {
  const f = await fixture();
  try {
    const result = await runSaasCli(['preflight', ...f.argv], { observer: f.observer });
    assert.equal(result.exitCode, 0, JSON.stringify(result.output));
    assert.equal(result.output.backupVerified, true);
    const restored = new DatabaseSync(f.backupFilename);
    try {
      assert.deepEqual(restored.prepare('SELECT * FROM account_mutation_protocols ORDER BY account_id,mutation_id').all(), f.sidecars);
      assert.deepEqual(restored.prepare('SELECT * FROM account_mutations ORDER BY account_id,mutation_id').all(), f.receipts);
      assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length, 0);
    } finally { restored.close(); }
  } finally { await f.cleanup(); }
});

test('CLI refuses backupVerified when only the restored sidecar differs despite SQLite/FK integrity', async t => {
  const f = await fixture();
  const prepare = DatabaseSync.prototype.prepare;
  let injected = false;
  // Corrupt the backup after VACUUM, before the verifier opens it. All other tables remain equivalent.
  t.mock.method(DatabaseSync.prototype, 'prepare', function(this: DatabaseSync, sql: string) {
    const statement = prepare.call(this, sql);
    if (sql === 'VACUUM INTO ?') {
      const run = statement.run.bind(statement);
      t.mock.method(statement, 'run', (...values: Parameters<typeof statement.run>) => {
        const result = run(...values);
        const restored = new DatabaseSync(String(values[0]));
        try {
          const replacement = f.sidecars[0].legacy_request_hash === 'a'.repeat(64) ? 'b'.repeat(64) : 'a'.repeat(64);
          restored.prepare('UPDATE account_mutation_protocols SET legacy_request_hash=?').run(replacement);
          assert.equal(restored.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
          assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length, 0);
          assert.deepEqual(restored.prepare('SELECT * FROM account_mutations ORDER BY account_id,mutation_id').all(), f.receipts);
          injected = true;
        } finally { restored.close(); }
        return result;
      });
    }
    return statement;
  });
  try {
    const result = await runSaasCli(['preflight', ...f.argv], { observer: f.observer });
    assert.equal(injected, true);
    assert.equal(result.exitCode, 4);
    assert.equal(result.output.backupVerified, undefined);
    assert.equal((result.output.error as { code: string }).code, 'CLI_UNAVAILABLE');
    const original = new DatabaseSync(f.filename);
    try { assert.deepEqual(original.prepare('SELECT * FROM account_mutation_protocols ORDER BY account_id,mutation_id').all(), f.sidecars); }
    finally { original.close(); }
  } finally { t.mock.restoreAll(); await f.cleanup(); }
});
