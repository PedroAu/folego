import test from 'node:test';
import { CONTENT_SECURITY_POLICY } from '../app/content-security-policy.ts';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { BankError, createBankService } from '../server/bank.ts';
import { createAppServer } from '../server/server.ts';

const ITEM = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const OWNER = '33333333-3333-4333-8333-333333333333';
const connector = { id: 601, name: 'Banco de teste', country: 'BR', isOpenFinance: true, isSandbox: false };
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status }); }
async function fixture() {
  const folder = await mkdtemp(join(tmpdir(), 'finance-bank-'));
  const ownerFile = join(folder, 'bank-owner.json');
  await writeFile(ownerFile, JSON.stringify({ clientUserId: OWNER }));
  return { folder, ownerFile };
}
function mock(handler: (url: URL, init: RequestInit) => Promise<Response> | Response): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.pluggy.ai');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal);
    return handler(url, init);
  }) as typeof fetch;
}

test('configuração ausente não consulta o provedor nem revela chaves', async () => {
  const bank = createBankService({ ownerFile: '/unused', fetch: mock(() => { throw new Error('Must not call'); }) });
  assert.deepEqual(bank.status(), { configured: false });
  await assert.rejects(bank.connectToken(), (error: unknown) => error instanceof BankError && error.status === 503);
});

test('token temporário usa dono persistido, filtra bancos e reaproveita apiKey somente no servidor', async () => {
  const { folder } = await fixture();
  const ownerFile = join(folder, 'new-owner.json');
  let authCount = 0;
  let firstOwner = '';
  const bank = createBankService({ clientId: 'test-id', clientSecret: 'test-secret', ownerFile, fetch: mock((url, init) => {
    if (url.pathname === '/auth') {
      authCount++;
      assert.deepEqual(JSON.parse(String(init.body)), { clientId: 'test-id', clientSecret: 'test-secret' });
      return json({ apiKey: 'server-only-key' });
    }
    assert.equal((init.headers as Record<string, string>)['X-API-KEY'], 'server-only-key');
    if (url.pathname === '/connectors') {
      assert.equal(url.searchParams.get('isOpenFinance'), 'true');
      assert.equal(url.searchParams.get('sandbox'), 'false');
      return json({ totalPages: 1, results: [connector, { ...connector, id: 2, isOpenFinance: false }, { ...connector, id: 3, isSandbox: true }] });
    }
    assert.equal(url.pathname, '/connect_token');
    const body = JSON.parse(String(init.body));
    assert.equal(body.options.avoidDuplicates, true);
    assert.match(body.options.clientUserId, /^[a-f\d-]{36}$/);
    assert.deepEqual(Object.keys(body), ['options']);
    if (!firstOwner) firstOwner = body.options.clientUserId;
    assert.equal(body.options.clientUserId, firstOwner);
    return json({ accessToken: 'temporary-' + 'client-token' });
  }) });
  try {
    assert.deepEqual(await bank.connectToken(), { accessToken: 'temporary-' + 'client-token', connectorIds: [601], expiresInSeconds: 1800 });
    await bank.connectToken();
    assert.equal(authCount, 1);
    assert.equal(JSON.parse(await readFile(ownerFile, 'utf8')).clientUserId, firstOwner);
    assert.equal((await stat(ownerFile)).mode & 0o777, 0o600);
    assert.equal(JSON.stringify(bank.status()).includes('secret'), false);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('sync pagina contas/cursor, preserva origem, ignora pendentes/moeda/cartão e deduplica IDs', async () => {
  const { folder, ownerFile } = await fixture();
  const paths: string[] = [];
  const row = { id: 'external-1', accountId: ACCOUNT, description: 'Mercado', amount: -123.45, currencyCode: 'BRL', status: 'POSTED', type: 'DEBIT', date: '2026-10-05T00:00:00.000Z' };
  const bank = createBankService({ clientId: 'id', clientSecret: 'secret', ownerFile, now: () => Date.parse('2026-10-11T12:00:00Z'), fetch: mock(url => {
    paths.push(`${url.pathname}${url.search}`);
    if (url.pathname === '/auth') return json({ apiKey: 'key' });
    if (url.pathname === `/items/${ITEM}`) return json({ id: ITEM, clientUserId: OWNER, connector, status: 'UPDATED', executionStatus: 'SUCCESS' });
    if (url.pathname === '/accounts') {
      return json({ totalPages: 2, results: url.searchParams.get('page') === '1'
        ? [{ id: ACCOUNT, itemId: ITEM, name: 'Conta', type: 'BANK', currencyCode: 'BRL' }]
        : [{ id: 'card', itemId: ITEM, name: 'Cartão', type: 'CREDIT', currencyCode: 'BRL' }, { id: 'usd', itemId: ITEM, name: 'Dólar', type: 'BANK', currencyCode: 'USD' }] });
    }
    assert.equal(url.pathname, '/v2/transactions');
    assert.equal(url.searchParams.get('accountId'), ACCOUNT);
    return url.searchParams.has('after')
      ? json({ results: [row, { ...row, id: 'external-2', description: 'Salário', amount: 6000.01, type: 'CREDIT' }], next: null })
      : json({ results: [row, { ...row, id: 'pending', status: 'PENDING' }, { ...row, id: 'usd', currencyCode: 'USD' }, { ...row, id: 'invalid', date: '2026-02-30' }], next: `?accountId=${ACCOUNT}&after=a%2Bb%3D` });
  }) });
  try {
    const data = await bank.sync(ITEM);
    assert.equal(data.transactions.length, 2);
    assert.deepEqual(data.transactions[0], { id: 'pluggy:external-1', description: 'Mercado', amountCents: 12345, type: 'expense', date: '2026-10-05', category: 'Importado', source: 'bank', accountId: ACCOUNT });
    assert.equal(data.transactions[1].amountCents, 600001);
    assert.equal(data.transactions[1].type, 'income');
    assert.equal(data.skippedTransactions, 3);
    assert.equal(data.skippedAccounts, 2);
    assert.equal(data.lastSyncedAt, '2026-10-11T12:00:00.000Z');
    assert.ok(paths.includes(`/v2/transactions?accountId=${ACCOUNT}&after=a%2Bb%3D`));
    assert.deepEqual((await bank.sync(ITEM)).transactions, data.transactions);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('sync e desconexão rejeitam item pertencente a outra instalação antes dos dados/deleção', async () => {
  const { folder, ownerFile } = await fixture();
  const calls: string[] = [];
  const bank = createBankService({ clientId: 'id', clientSecret: 'secret', ownerFile, fetch: mock((url, init) => {
    calls.push(`${init.method} ${url.pathname}`);
    if (url.pathname === '/auth') return json({ apiKey: 'key' });
    return json({ id: ITEM, clientUserId: 'another-owner', connector, status: 'UPDATED', executionStatus: 'SUCCESS' });
  }) });
  try {
    await assert.rejects(bank.sync(ITEM), (error: unknown) => error instanceof BankError && error.status === 403);
    await assert.rejects(bank.disconnect(ITEM), (error: unknown) => error instanceof BankError && error.status === 403);
    assert.equal(calls.some(path => path.includes('/accounts') || path.startsWith('DELETE')), false);
    await assert.rejects(bank.sync('../auth'), (error: unknown) => error instanceof BankError && error.status === 400);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('desconectar remove item próprio; consentimento removido e provedor offline recebem erro compreensível', async () => {
  const { folder, ownerFile } = await fixture();
  let deleted = false;
  const bank = createBankService({ clientId: 'id', clientSecret: 'secret', ownerFile, fetch: mock((url, init) => {
    if (url.pathname === '/auth') return json({ apiKey: 'key' });
    if (init.method === 'DELETE') { deleted = true; return new Response(null, { status: 204 }); }
    if (deleted) return json({ message: 'Sensitive provider payload' }, 404);
    return json({ id: ITEM, clientUserId: OWNER, connector });
  }) });
  try {
    assert.deepEqual(await bank.disconnect(ITEM), { disconnected: true, itemId: ITEM });
    await assert.rejects(bank.sync(ITEM), (error: unknown) => error instanceof BankError && error.status === 404 && !error.message.includes('Sensitive'));
    const offline = createBankService({ clientId: 'id', clientSecret: 'secret', ownerFile, fetch: mock(() => { throw new Error('secret in error'); }) });
    await assert.rejects(offline.connectToken(), (error: unknown) => error instanceof BankError && error.status === 502 && !error.message.includes('secret'));
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('cursor estrangeiro/repetido e item ainda atualizando não importam resultados parciais', async () => {
  const { folder, ownerFile } = await fixture();
  let itemStatus = 'UPDATING';
  const bank = createBankService({ clientId: 'id', clientSecret: 'secret', ownerFile, fetch: mock(url => {
    if (url.pathname === '/auth') return json({ apiKey: 'key' });
    if (url.pathname.startsWith('/items')) return json({ id: ITEM, clientUserId: OWNER, connector, status: itemStatus, executionStatus: 'SUCCESS' });
    if (url.pathname === '/accounts') return json({ totalPages: 1, results: [{ id: ACCOUNT, itemId: ITEM, type: 'BANK', currencyCode: 'BRL' }] });
    return json({ results: [], next: 'https://evil.example/collect-key' });
  }) });
  try {
    await assert.rejects(bank.sync(ITEM), (error: unknown) => error instanceof BankError && error.status === 409);
    itemStatus = 'UPDATED';
    await assert.rejects(bank.sync(ITEM), (error: unknown) => error instanceof BankError && error.status === 502);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('servidor aplica Host/Origin/header local, valida corpo e não expõe arquivos privados', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'finance-static-'));
  await writeFile(join(folder, 'index.html'), '<h1>Finanças</h1>');
  await writeFile(join(folder, '.env'), 'PRIVATE_KEY=test');
  const bank = createBankService({ ownerFile: join(folder, 'owner.json') });
  const server = createAppServer({ bank, dist: folder });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  function call(path: string, method = 'GET', extra: Record<string, string> = {}, body = ''): Promise<{ status: number; body: string; headers: Record<string, unknown> }> {
    return new Promise((resolve, reject) => {
      const request = httpRequest({ hostname: '127.0.0.1', port: typeof address === 'object' && address ? address.port : 0, path, method,
        headers: { Host: '127.0.0.1:4318', ...extra } }, response => {
        let data = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { data += chunk; });
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body: data, headers: response.headers }));
      });
      request.on('error', reject); request.end(body);
    });
  }
  try {
    const status = await call('/api/bank/status');
    assert.equal(status.status, 200);
    assert.deepEqual(JSON.parse(status.body), { configured: false });
    assert.equal(status.headers['cache-control'], 'no-store');
    assert.equal((await call('/api/bank/status', 'GET', { Host: 'evil.example:4318' })).status, 403);
    assert.equal((await call('/api/bank/status', 'GET', { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await call('/api/bank/status', 'GET', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await call('/api/bank/connect-token', 'POST', { 'Content-Type': 'application/json' }, '{}')).status, 403);
    const local = { 'Content-Type': 'application/json', 'X-Finance-App': '1', Origin: 'http://localhost:5178' };
    assert.equal((await call('/api/bank/connect-token', 'POST', local, '{}')).status, 503);
    assert.equal((await call('/api/bank/sync', 'POST', local, '{invalid')).status, 400);
    assert.equal((await call('/api/bank/sync', 'POST', local, JSON.stringify({ itemId: 'invalid' }))).status, 400);
    assert.equal((await call('/api/bank/sync', 'POST', local, JSON.stringify({ itemId: 'a'.repeat(5000) }))).status, 413);
    assert.equal((await call('/.env')).status, 404);
    assert.equal((await call('/%2e%2e%2f.env')).status, 404);
    const document = await call('/');
    assert.equal(document.body, '<h1>Finanças</h1>');
    assert.equal(document.headers['content-security-policy'], CONTENT_SECURITY_POLICY.replace("frame-src 'none'", "frame-src 'self' https://connect.pluggy.ai") + "; frame-ancestors 'none'");
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); await rm(folder, { recursive: true, force: true }); }
});
