import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersonalBankService, handlePersonalBankRequest, PERSONAL_BANK_LIMITS } from '../server/personal-bank.ts';
import type { PersonalBankContext, PersonalBankSync } from '../server/personal-bank.ts';
import { BANK_FIXTURE_ITEM, BANK_FIXTURE_OWNER, bankFixtureFetch, bankFixtureSecrets, personalBankSmoke } from '../src/bank-cli.ts';

const otherItem = '22222222-2222-4222-8222-222222222222';
function request(body: unknown = { itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER }, headers: Record<string, string> = {}): Request {
  return new Request('https://folego.fixture/api/bank/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1', ...headers }, body: JSON.stringify(body) });
}
function status(): Request { return new Request('https://folego.fixture/api/bank/status'); }
function fixture(fetch = bankFixtureFetch()): PersonalBankContext {
  return { userId: BANK_FIXTURE_OWNER, secrets: bankFixtureSecrets(), fetch, now: () => Date.parse('2026-10-13T12:00:00Z') };
}
function transformProvider(transform: (path: string, body: Record<string, unknown>, url: URL) => unknown): typeof globalThis.fetch {
  const base = bankFixtureFetch();
  return async (input, init) => {
    const upstream = await base(input, init), url = new URL(String(input));
    return Response.json(transform(url.pathname, await upstream.json() as Record<string, unknown>, url));
  };
}

test('status exige identidade do servidor e não enumera itens para outro proprietário', async () => {
  let calls = 0;
  const noNetwork = async () => { calls++; throw new Error('Network forbidden'); };
  assert.equal((await handlePersonalBankRequest(status(), { secrets: bankFixtureSecrets(), fetch: noNetwork })).status, 401);
  const forged = new Request('https://folego.fixture/api/bank/status', { headers: { 'oai-authenticated-user-id': BANK_FIXTURE_OWNER } });
  assert.equal((await handlePersonalBankRequest(forged, { secrets: bankFixtureSecrets(), fetch: noNetwork })).status, 401);
  const denied = await handlePersonalBankRequest(status(), { ...fixture(noNetwork), userId: 'other' });
  assert.equal(denied.status, 403);
  assert.equal(JSON.stringify(await denied.json()).includes(BANK_FIXTURE_ITEM), false);
  const ready = await handlePersonalBankRequest(status(), fixture(noNetwork));
  assert.deepEqual(await ready.json(), { userId: BANK_FIXTURE_OWNER, mode: 'personal', configured: true, missingKeys: [], configurationError: false,
    connections: [{ itemId: BANK_FIXTURE_ITEM, institution: 'Conexão 1', status: 'READY' }] });
  assert.equal(ready.headers.get('Cache-Control'), 'no-store');
  assert.equal(ready.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(calls, 0);
});

test('configuração ausente ou inválida falha fechada sem rede ou credenciais na resposta', async () => {
  const absent = await handlePersonalBankRequest(status(), { userId: BANK_FIXTURE_OWNER });
  assert.deepEqual(await absent.json(), { userId: BANK_FIXTURE_OWNER, mode: 'personal', configured: false,
    missingKeys: ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_PERSONAL_ITEM_IDS', 'PLUGGY_OWNER_USER_ID'], configurationError: false, connections: [] });
  for (const csv of [BANK_FIXTURE_ITEM + ',' + BANK_FIXTURE_ITEM.toUpperCase(), otherItem + ',not-a-uuid', '', Array.from({ length: 6 }, (_, index) => `${index}1111111-1111-4111-8111-111111111111`).join(',')]) {
    const context = { ...fixture(async () => { throw new Error('No network'); }), secrets: { ...bankFixtureSecrets(), PLUGGY_PERSONAL_ITEM_IDS: csv } };
    const reply = await handlePersonalBankRequest(status(), context), json = JSON.stringify(await reply.json());
    assert.equal(reply.status, 200);
    assert.match(json, /"configured":false/);
    assert.equal(json.includes('synthetic-secret'), false);
    assert.equal((await handlePersonalBankRequest(request(), context)).status, 503);
  }
});

test('CSRF, campo extra, troca de identidade e item fora da lista são rejeitados antes da rede', async () => {
  let calls = 0;
  const context = fixture(async () => { calls++; throw new Error('No network'); });
  const badRequests: [Request, number][] = [
    [request(undefined, { 'X-Finance-App': '0' }), 403], [request(undefined, { 'Content-Type': 'text/plain' }), 415],
    [request(undefined, { Origin: 'https://other.fixture' }), 403], [request(undefined, { 'Sec-Fetch-Site': 'cross-site' }), 403],
    [request({ itemId: BANK_FIXTURE_ITEM }), 400], [request({ itemId: BANK_FIXTURE_ITEM, expectedUserId: 'changed' }), 409],
    [request({ itemId: otherItem, expectedUserId: BANK_FIXTURE_OWNER }), 403],
    [request({ itemId: BANK_FIXTURE_ITEM, expectedUserId: BANK_FIXTURE_OWNER, ownerId: BANK_FIXTURE_OWNER }), 400],
    [request([]), 400], [request({ itemId: 'bad', expectedUserId: BANK_FIXTURE_OWNER }), 400],
  ];
  for (const [req, expected] of badRequests) assert.equal((await handlePersonalBankRequest(req, context)).status, expected);
  assert.equal((await handlePersonalBankRequest(request(), { ...context, userId: 'other' })).status, 403);
  assert.equal(calls, 0);
});

test('corpo é limitado durante streaming sem depender do Content-Length', async () => {
  const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(PERSONAL_BANK_LIMITS.requestBytes + 1)); controller.close(); } });
  const req = new Request('https://folego.fixture/api/bank/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body, duplex: 'half' } as RequestInit);
  assert.equal((await handlePersonalBankRequest(req, fixture())).status, 413);
  const malformed = new Request('https://folego.fixture/api/bank/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Finance-App': '1' }, body: '{invalid' });
  assert.equal((await handlePersonalBankRequest(malformed, fixture())).status, 400);
});

test('Meu Pluggy espelhado importa BANK BRL POSTED, centavos, paginação e deduplicação; CAS no smoke', async () => {
  const result = await handlePersonalBankRequest(request(), fixture());
  assert.equal(result.status, 200);
  const data = await result.json() as PersonalBankSync;
  assert.equal(data.userId, BANK_FIXTURE_OWNER);
  assert.equal(data.transactions.length, 1);
  assert.deepEqual(data.transactions[0], { id: 'pluggy:movement-1', description: 'Despesa sintética', amountCents: 1234, type: 'expense', date: '2026-10-13', category: 'Importado', source: 'bank', accountId: 'account-1' });
  assert.equal(data.skippedAccounts, 1);
  assert.equal(data.skippedTransactions, 2);
  assert.equal(data.providerUpdatedAt, '2026-10-13T00:00:00Z');
  assert.equal((await personalBankSmoke()).cloudCAS, 'pass');
});

test('item exato, país real, consentimento atualizado e escopos conta/movimento são obrigatórios', async () => {
  const cases: [(path: string, body: Record<string, unknown>) => unknown, number][] = [
    [(path, body) => path.startsWith('/items/') ? { ...body, id: otherItem } : body, 502],
    [(path, body) => path.startsWith('/items/') ? { ...body, connector: { country: 'BR', isSandbox: true } } : body, 403],
    [(path, body) => path.startsWith('/items/') ? { ...body, connector: { country: 'US', isSandbox: false } } : body, 403],
    [(path, body) => path.startsWith('/items/') ? { ...body, status: 'LOGIN_ERROR' } : body, 409],
    [(path, body) => path.startsWith('/items/') ? { ...body, executionStatus: 'ERROR' } : body, 409],
    [(path, body) => path === '/accounts' ? { ...body, results: [{ id: 'x', itemId: otherItem }] } : body, 502],
    [(path, body) => path === '/v2/transactions' ? { ...body, results: [{ accountId: 'foreign' }] } : body, 502],
  ];
  for (const [transform, expected] of cases) assert.equal((await handlePersonalBankRequest(request(), fixture(transformProvider(transform)))).status, expected);
});

test('movimentos BRL confirmados inválidos recusam o lote inteiro; só pendentes e moedas estrangeiras são ignorados', async () => {
  for (const patch of [{ amount: 0 }, { amount: Number.MAX_SAFE_INTEGER }, { date: '2026-02-30' }, { type: 'UNKNOWN' }, { description: '' }, { id: '../../bad' }]) {
    const fetch = transformProvider((path, body) => path === '/v2/transactions'
      ? { ...body, results: [{ ...(body.results as Record<string, unknown>[])[0], ...patch }] } : body);
    assert.equal((await handlePersonalBankRequest(request(), fixture(fetch))).status, 502);
  }
});

test('cursores estrangeiros, escopo duplicado, paginação repetida ou ausente não importam parcialmente', async () => {
  for (const next of ['https://evil.fixture/data', '?accountId=foreign&after=x', '?accountId=account-1&accountId=foreign&after=x', '?accountId=account-1', '?accountId=account-1&after=x#fragment', undefined]) {
    const fetch = transformProvider((path, body) => path === '/v2/transactions' ? { ...body, next } : body);
    assert.equal((await handlePersonalBankRequest(request(), fixture(fetch))).status, 502);
  }
  const repeated = transformProvider((path, body) => path === '/v2/transactions' ? { ...body, next: '?accountId=account-1&after=repeat' } : body);
  assert.equal((await handlePersonalBankRequest(request(), fixture(repeated))).status, 502);
  const malformedAccounts = transformProvider((path, body) => path === '/accounts' ? { ...body, totalPages: -1 } : body);
  assert.equal((await handlePersonalBankRequest(request(), fixture(malformedAccounts))).status, 502);
});

test('limite global de páginas interrompe consultas sem retornar lote parcial', async () => {
  let pages = 0;
  const fetch = transformProvider((path, body, url) => {
    if (path === '/accounts') { pages++; return body; }
    if (path === '/v2/transactions') { pages++; return { results: [], next: `?accountId=account-1&after=${url.searchParams.get('after') ?? ''}x` }; }
    return body;
  });
  assert.equal((await handlePersonalBankRequest(request(), fixture(fetch))).status, 502);
  assert.equal(pages, PERSONAL_BANK_LIMITS.pages);
});

test('upstream com bytes excessivos, HTTP falho, JSON inválido ou redirect não vaza conteúdo sensível', async () => {
  const sensitive = 'synthetic-client-secret-leak';
  const cases: [typeof globalThis.fetch, number][] = [
    [async () => new Response(sensitive, { status: 429 }), 429],
    [async () => new Response(sensitive, { status: 401 }), 502],
    [async () => new Response(sensitive, { status: 404 }), 404],
    [async () => new Response(sensitive, { status: 500 }), 502],
    [async () => new Response(sensitive), 502],
    [async () => { throw new Error(sensitive); }, 502],
    [async () => new Response('x'.repeat(PERSONAL_BANK_LIMITS.pageBytes + 1)), 502],
  ];
  for (const [fetch, code] of cases) {
    const reply = await handlePersonalBankRequest(request(), fixture(fetch));
    assert.equal(reply.status, code);
    assert.equal((await reply.text()).includes(sensitive), false);
  }
  const unknown = await handlePersonalBankRequest(new Request('https://folego.fixture/api/bank/connect-token', { method: 'POST' }), fixture());
  assert.equal(unknown.status, 405);
  assert.equal((await handlePersonalBankRequest(new Request('https://folego.fixture/api/bank/sync', { method: 'DELETE' }), fixture())).status, 405);
  assert.equal(createPersonalBankService(fixture()).status().configured, true);
});
