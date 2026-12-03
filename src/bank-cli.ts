import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPersonalBankService, handlePersonalBankRequest } from '../server/personal-bank.ts';
import type { PersonalBankSecrets, PersonalBankSync } from '../server/personal-bank.ts';
import { emptyState, reduceState } from './core.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { applyLocalCloudMigrations, LocalCloudDatabase } from './cloud-cli.ts';

export const BANK_FIXTURE_ITEM = '11111111-1111-4111-8111-111111111111';
export const BANK_FIXTURE_OWNER = 'synthetic-bank-owner';
export function bankFixtureSecrets(): PersonalBankSecrets {
  return { PLUGGY_CLIENT_ID: 'synthetic-client', PLUGGY_CLIENT_SECRET: 'synthetic-secret',
    PLUGGY_PERSONAL_ITEM_IDS: BANK_FIXTURE_ITEM, PLUGGY_OWNER_USER_ID: BANK_FIXTURE_OWNER };
}
export function bankFixtureFetch(): typeof globalThis.fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.pluggy.ai');
    assert.equal(init?.redirect, 'manual');
    if (url.pathname === '/auth') {
      assert.equal(init?.method, 'POST');
      return Response.json({ apiKey: 'synthetic-api-key' });
    }
    assert.equal(init?.method ?? 'GET', 'GET');
    assert.equal(new Headers(init?.headers).get('X-API-KEY'), 'synthetic-api-key');
    if (url.pathname === `/items/${BANK_FIXTURE_ITEM}`) return Response.json({ id: BANK_FIXTURE_ITEM, clientUserId: null,
      status: 'UPDATED', executionStatus: 'SUCCESS', lastUpdatedAt: '2026-10-13T00:00:00Z', connector: { id: 1, name: 'Banco sintético', country: 'BR', isSandbox: false, isOpenFinance: false } });
    if (url.pathname === '/accounts') return Response.json({ totalPages: 2, results: url.searchParams.get('page') === '1'
      ? [{ id: 'account-1', itemId: BANK_FIXTURE_ITEM, name: 'Conta sintética', type: 'BANK', currencyCode: 'BRL' }]
      : [{ id: 'card-1', itemId: BANK_FIXTURE_ITEM, name: 'Cartão sintético', type: 'CREDIT', currencyCode: 'BRL' }] });
    if (url.pathname === '/v2/transactions') {
      assert.equal(url.searchParams.get('accountId'), 'account-1');
      const row = { id: 'movement-1', accountId: 'account-1', description: 'Despesa sintética', amount: -12.34, currencyCode: 'BRL', type: 'DEBIT', status: 'POSTED', date: '2026-10-13T00:00:00Z' };
      return Response.json(url.searchParams.has('after') ? { results: [row], next: null }
        : { results: [row, { ...row, id: 'pending-1', status: 'PENDING' }, { ...row, id: 'foreign-1', currencyCode: 'USD' }], next: '?accountId=account-1&after=fixture-cursor' });
    }
    throw new Error('Unexpected fixture request');
  };
}
function bankRequest(expectedUserId = BANK_FIXTURE_OWNER, itemId = BANK_FIXTURE_ITEM): Request {
  return new Request('https://fixture.local/api/bank/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body: JSON.stringify({ expectedUserId, itemId }) });
}
export async function personalBankSmoke() {
  const context = { userId: BANK_FIXTURE_OWNER, secrets: bankFixtureSecrets(), fetch: bankFixtureFetch(), now: () => Date.parse('2026-10-13T12:00:00Z') };
  assert.equal((await handlePersonalBankRequest(bankRequest(), { ...context, userId: null })).status, 401);
  const noNetwork = async () => { throw new Error('Authorization must precede network'); };
  assert.equal((await handlePersonalBankRequest(bankRequest(), { ...context, userId: 'other', fetch: noNetwork })).status, 403);
  assert.equal((await handlePersonalBankRequest(bankRequest('changed'), { ...context, fetch: noNetwork })).status, 409);
  assert.equal((await handlePersonalBankRequest(bankRequest(BANK_FIXTURE_OWNER, '22222222-2222-4222-8222-222222222222'), { ...context, fetch: noNetwork })).status, 403);
  const result = await handlePersonalBankRequest(bankRequest(), context);
  assert.equal(result.status, 200);
  const synced = await result.json() as PersonalBankSync;
  assert.equal(synced.transactions.length, 1);
  assert.equal(synced.transactions[0].amountCents, 1234);
  assert.equal(synced.skippedTransactions, 2);
  assert.equal(synced.skippedAccounts, 1);
  const connection = { itemId: synced.itemId, institution: synced.institution, status: synced.status, lastSyncedAt: synced.lastSyncedAt };
  const state = reduceState(emptyState(), { type: 'bank-sync', transactions: synced.transactions, connection });
  assert.equal(reduceState(state, { type: 'bank-sync', transactions: synced.transactions, connection }).transactions.length, 1);
  const db = new LocalCloudDatabase();
  try {
    await applyLocalCloudMigrations(db);
    const operation = { expectedUserId: context.userId, baseRevision: 0, mutationId: randomUUID(), snapshot: state, reason: 'save' };
    const save = () => handleCloudRequest(new Request('https://fixture.local/api/cloud/snapshot', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body: JSON.stringify(operation) }), { userId: context.userId, db });
    assert.equal((await save()).status, 200);
    const retry = await (await save()).json() as { revision: number };
    assert.equal(retry.revision, 1);
    assert.equal((await handleCloudRequest(new Request('https://fixture.local/api/cloud/snapshot', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body: JSON.stringify({ ...operation, mutationId: randomUUID() }) }), { userId: context.userId, db })).status, 409);
  } finally { db.close(); }
  return { mode: 'synthetic-fixture', ready: true, authorization: 'pass', pagination: 'pass', filters: 'pass', deduplication: 'pass', cloudCAS: 'pass', realUserData: false };
}
function environmentSecrets(): PersonalBankSecrets {
  return { PLUGGY_CLIENT_ID: process.env.PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET: process.env.PLUGGY_CLIENT_SECRET,
    PLUGGY_PERSONAL_ITEM_IDS: process.env.PLUGGY_PERSONAL_ITEM_IDS, PLUGGY_OWNER_USER_ID: process.env.PLUGGY_OWNER_USER_ID };
}
async function main(command: string | undefined) {
  if (command === 'smoke') { console.log(JSON.stringify(await personalBankSmoke())); return; }
  if (command !== 'status' && command !== 'verify') {
    console.log('Uso: npm run cli:bank -- status|verify|smoke\nstatus: configuração sem segredos. verify: leitura real e resumo sem movimentos ou IDs. smoke: fixtures sintéticas e CAS local.'); return;
  }
  const secrets = environmentSecrets();
  const service = createPersonalBankService({ userId: secrets.PLUGGY_OWNER_USER_ID ?? 'local-configuration-check', secrets });
  const status = service.status();
  if (command === 'status') {
    console.log(JSON.stringify({ configured: status.configured, missingKeys: status.missingKeys, authorizedConnections: status.connections.length, ...(status.message ? { message: status.message } : {}) })); return;
  }
  if (!status.configured) throw new Error('Conclua os quatro campos de .env.bank antes da leitura real.');
  const summaries = [];
  for (const connection of status.connections) {
    const synced = await service.sync(connection.itemId, status.userId);
    summaries.push({ connection: summaries.length + 1, status: synced.status, accounts: synced.accounts.length,
      transactions: synced.transactions.length, skippedAccounts: synced.skippedAccounts, skippedTransactions: synced.skippedTransactions });
  }
  console.log(JSON.stringify({ mode: 'provider-read-only', configured: true, connections: summaries, savedFinancialData: false }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv[2]).catch(error => { console.error(error instanceof Error ? error.message : 'A operação bancária falhou.'); process.exitCode = 1; });
}
