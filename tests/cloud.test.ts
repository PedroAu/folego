import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { emptyState } from '../src/core.ts';
import type { State } from '../src/core.ts';
import { CLOUD_MAX_BYTES, handleCloudRequest } from '../server/cloud.ts';
import type { CloudContext, CloudSnapshot } from '../server/cloud.ts';
import { applyLocalCloudMigrations, LocalCloudDatabase } from '../src/cloud-cli.ts';

async function fixture() {
  const db = new LocalCloudDatabase();
  await applyLocalCloudMigrations(db);
  return db;
}
function state(name = 'Sintético'): State {
  return { ...emptyState(), transactions: [{ id: 'synthetic-income', description: name, amountCents: 12345, type: 'income', date: '2026-10-12', category: 'Renda', source: 'manual' }] };
}
function req(path: string, method = 'GET', body?: unknown, extra: Record<string, string> = {}): Request {
  return new Request(`https://cloud.fixture/api/cloud/${path}`, { method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json', 'X-Finance-App': '1' } : {}), ...extra },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function read(context: CloudContext): Promise<CloudSnapshot> {
  return await (await handleCloudRequest(req('snapshot'), context)).json() as CloudSnapshot;
}
function put(baseRevision: number, snapshot = state(), mutationId = randomUUID(), reason = 'save', expectedUserId = 'owner') {
  return { expectedUserId, baseRevision, snapshot, mutationId, reason };
}

test('identidade ausente/forjada/bypass não acessa dados; binding ausente não cria estado', async () => {
  const db = await fixture();
  try {
    assert.equal((await handleCloudRequest(req('snapshot'), { db })).status, 401);
    assert.equal((await handleCloudRequest(req('snapshot', 'GET', undefined, { 'oai-authenticated-user-id': 'victim', 'OAI-Sites-Authorization': 'Bearer fixture' }), { db })).status, 401);
    assert.equal((await handleCloudRequest(req('history'), { db, userId: null })).status, 401);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', { ...put(0), userId: 'victim' }), { db, userId: 'owner' })).status, 400);
    assert.equal((await handleCloudRequest(req('snapshot'), { userId: 'owner' })).status, 503);
    assert.deepEqual(await read({ db, userId: 'owner' }), { userId: 'owner', revision: 0, snapshot: null, updatedAt: null });
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_current').get()?.n, 0);
    const health = await handleCloudRequest(req('health'), { db });
    assert.deepEqual(await health.json(), { ready: true, storage: 'd1', tables: 3, schemaVersion: 1 });
    assert.equal(health.headers.get('Cache-Control'), 'no-store');
  } finally { db.close(); }
});

test('cada identidade consulta e restaura apenas suas versões; State v1 preserva metadados bancários', async () => {
  const db = await fixture();
  const owner = { db, userId: 'owner-a' }, other = { db, userId: 'owner-b' };
  const personal = state();
  personal.connections.push({ itemId: 'known-item', institution: 'Banco sintético', status: 'UPDATED', lastSyncedAt: '2026-10-12T12:00:00Z' });
  try {
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(0, personal, randomUUID(), 'migration', 'owner-a')), owner)).status, 200);
    assert.deepEqual((await read(owner)).snapshot, personal);
    assert.equal((await read(other)).snapshot, null);
    assert.deepEqual(await (await handleCloudRequest(req('history'), other)).json(), { history: [] });
    assert.equal((await handleCloudRequest(req('restore', 'POST', { expectedUserId: 'owner-b', baseRevision: 0, restoreRevision: 1, mutationId: randomUUID() }), other)).status, 404);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(0, state('Outro'), randomUUID(), 'save', 'owner-b')), other)).status, 200);
    assert.equal((await read(owner)).snapshot?.transactions[0].description, 'Sintético');
    assert.equal((await read(other)).snapshot?.transactions[0].description, 'Outro');
  } finally { db.close(); }
});

test('CAS concorrente aceita um cliente e retorna 409 para o outro sem histórico ou receipt espúrio', async () => {
  const db = await fixture();
  const owner = { db, userId: 'owner' };
  try {
    const results = await Promise.all([
      handleCloudRequest(req('snapshot', 'PUT', put(0, state('Computador'))), owner),
      handleCloudRequest(req('snapshot', 'PUT', put(0, state('iPhone'))), owner),
    ]);
    assert.deepEqual(results.map(value => value.status).sort(), [200, 409]);
    const conflict = await results.find(value => value.status === 409)!.json() as { revision: number; message: string };
    assert.equal(conflict.revision, 1);
    assert.match(conflict.message, /outro dispositivo/);
    assert.equal((await read(owner)).revision, 1);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n, 1);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_mutations').get()?.n, 1);
  } finally { db.close(); }
});

test('troca de sessão A para B rejeita save/restore de A antes de alterar dados de B', async () => {
  const db = await fixture();
  const a = { db, userId: 'owner-a' }, b = { db, userId: 'owner-b' };
  try {
    await handleCloudRequest(req('snapshot', 'PUT', put(0, state('Dados A'), randomUUID(), 'save', 'owner-a')), a);
    await handleCloudRequest(req('snapshot', 'PUT', put(0, state('Dados B'), randomUUID(), 'save', 'owner-b')), b);
    const loadedA = await read(a);
    const switched = await handleCloudRequest(req('snapshot', 'PUT', put(loadedA.revision, loadedA.snapshot!, randomUUID(), 'save', loadedA.userId)), b);
    assert.equal(switched.status, 409);
    assert.match((await switched.json() as { message: string }).message, /conta autenticada mudou/);
    assert.equal((await read(b)).snapshot?.transactions[0].description, 'Dados B');
    assert.equal((await read(b)).revision, 1);
    assert.equal((await handleCloudRequest(req('restore', 'POST', { expectedUserId: loadedA.userId, baseRevision: 1, restoreRevision: 1, mutationId: randomUUID() }), b)).status, 409);
    const missingExpected = { baseRevision: 1, mutationId: randomUUID(), snapshot: state() };
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', missingExpected), b)).status, 400);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_mutations').get()?.n, 2);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n, 2);
  } finally { db.close(); }
});

test('retry mantém a revisão aceita; mutationId com outros dados ou operação é rejeitado', async () => {
  const db = await fixture();
  const owner = { db, userId: 'owner' };
  const body = put(0);
  try {
    const both = await Promise.all([handleCloudRequest(req('snapshot', 'PUT', body), owner), handleCloudRequest(req('snapshot', 'PUT', body), owner)]);
    assert.deepEqual(both.map(value => value.status), [200, 200]);
    assert.equal((await read(owner)).revision, 1);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', { ...body, snapshot: state('Diferente') }), owner)).status, 409);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', { ...body, baseRevision: 1 }), owner)).status, 409);
    assert.equal((await handleCloudRequest(req('restore', 'POST', { expectedUserId: 'owner', baseRevision: 1, restoreRevision: 1, mutationId: body.mutationId }), owner)).status, 409);
    assert.equal(db.sqlite.prepare('SELECT length(request_hash) AS n FROM cloud_mutations').get()?.n, 64);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n, 1);
  } finally { db.close(); }
});

test('histórico retém 50, restore cria revisão e retry antigo não recria versão removida', async () => {
  const db = await fixture();
  const owner = { db, userId: 'owner' };
  const first = put(0, state('Versão 1'));
  try {
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', first), owner)).status, 200);
    for (let index = 2; index <= 55; index++) {
      assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(index - 1, state(`Versão ${index}`))), owner)).status, 200);
    }
    const history = await (await handleCloudRequest(req('history'), owner)).json() as { history: { revision: number; reason: string; counts: Record<string, number> }[] };
    assert.equal(history.history.length, 50);
    assert.equal(history.history[0].revision, 55);
    assert.equal(history.history.at(-1)?.revision, 6);
    assert.equal(history.history[0].counts.transactions, 1);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', first), owner)).status, 409);
    assert.equal((await read(owner)).revision, 55);
    assert.equal((await handleCloudRequest(req('restore', 'POST', { expectedUserId: 'owner', baseRevision: 55, restoreRevision: 1, mutationId: randomUUID() }), owner)).status, 404);
    assert.equal((await handleCloudRequest(req('restore', 'POST', { expectedUserId: 'owner', baseRevision: 54, restoreRevision: 10, mutationId: randomUUID() }), owner)).status, 409);
    const restore = { expectedUserId: 'owner', baseRevision: 55, restoreRevision: 10, mutationId: randomUUID() };
    const accepted = await handleCloudRequest(req('restore', 'POST', restore), owner);
    assert.equal(accepted.status, 200);
    const snapshot = await accepted.json() as CloudSnapshot;
    assert.equal(snapshot.revision, 56);
    assert.equal(snapshot.snapshot?.transactions[0].description, 'Versão 10');
    assert.equal((await handleCloudRequest(req('restore', 'POST', restore), owner)).status, 200);
    assert.equal((await read(owner)).revision, 56);
    assert.equal(db.sqlite.prepare('SELECT reason FROM cloud_history WHERE revision = 56').get()?.reason, 'restore');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n, 50);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_mutations').get()?.n, 56);
    assert.equal(parseInt(String(db.sqlite.prepare('SELECT revision FROM cloud_history WHERE revision = 55').get()?.revision)), 55);
  } finally { db.close(); }
});

test('validação, limite UTF-8 e proteção CSRF falham sem alterar estado', async () => {
  const db = await fixture();
  const owner = { db, userId: 'owner' };
  try {
    const invalid: unknown[] = [null, { version: 2 }, { ...state(), transactions: [...state().transactions, ...state().transactions] }, { ...state(), transactions: [{ ...state().transactions[0], amountCents: -5 }] }, { ...state(), transactions: [{ ...state().transactions[0], debtId: 'orphan', type: 'expense' }] }];
    for (const snapshot of invalid) assert.equal((await handleCloudRequest(req('snapshot', 'PUT', { ...put(0), snapshot }), owner)).status, 400);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(0), { Origin: 'https://evil.example' }), owner)).status, 403);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(0), { 'X-Finance-App': '' }), owner)).status, 403);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(0), { 'Content-Type': 'text/plain' }), owner)).status, 415);
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(0), { 'Sec-Fetch-Site': 'cross-site' }), owner)).status, 403);
    const huge = { ...put(0), padding: 'á'.repeat(CLOUD_MAX_BYTES / 2) };
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', huge), owner)).status, 413);
    assert.equal((await handleCloudRequest(new Request('https://cloud.fixture/api/cloud/snapshot', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body: '{invalid' }), owner)).status, 400);
    assert.equal((await read(owner)).revision, 0);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n, 0);
  } finally { db.close(); }
});

test('falha SQL no meio do batch faz rollback de snapshot, receipt e histórico', async () => {
  const db = await fixture();
  const owner = { db, userId: 'owner' };
  try {
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(0)), owner)).status, 200);
    db.sqlite.exec("CREATE TRIGGER fail_history BEFORE INSERT ON cloud_history BEGIN SELECT RAISE(ABORT, 'synthetic SQL secret'); END");
    const failed = await handleCloudRequest(req('snapshot', 'PUT', put(1, state('Não salvar'))), owner);
    assert.equal(failed.status, 503);
    assert.equal(JSON.stringify(await failed.json()).includes('secret'), false);
    assert.equal((await read(owner)).revision, 1);
    assert.equal((await read(owner)).snapshot?.transactions[0].description, 'Sintético');
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n, 1);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM cloud_mutations').get()?.n, 1);
    db.sqlite.exec('DROP TRIGGER fail_history');
    assert.equal((await handleCloudRequest(req('snapshot', 'PUT', put(1)), owner)).status, 200);
  } finally { db.close(); }
});

test('health exige schema preparado; snapshot/histórico inválidos nunca são servidos ou restaurados', async () => {
  const unprepared = new LocalCloudDatabase();
  try {
    assert.equal((await handleCloudRequest(req('health'), { db: unprepared })).status, 503);
    assert.equal(unprepared.sqlite.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get()?.n, 0);
  } finally { unprepared.close(); }
  const db = await fixture();
  const owner = { db, userId: 'owner' };
  try {
    await handleCloudRequest(req('snapshot', 'PUT', put(0)), owner);
    db.sqlite.exec("UPDATE cloud_history SET snapshot = '{invalid' WHERE revision = 1");
    assert.equal((await handleCloudRequest(req('history'), owner)).status, 503);
    assert.equal((await handleCloudRequest(req('restore', 'POST', { expectedUserId: 'owner', baseRevision: 1, restoreRevision: 1, mutationId: randomUUID() }), owner)).status, 503);
    assert.equal((await read(owner)).revision, 1);
    db.sqlite.exec("UPDATE cloud_current SET snapshot = '{invalid'");
    assert.equal((await handleCloudRequest(req('snapshot'), owner)).status, 503);
  } finally { db.close(); }
});
