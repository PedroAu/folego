import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { emptyState } from '../src/core.ts';
import type { State } from '../src/core.ts';

type Label = 'A' | 'B';
type Category = 'admission' | 'health' | 'auth' | 'read' | 'mutation' | 'restore';
type Policy = Record<Category, { limit: number; windowMs: number }>;
type Flags = { read: unknown; write: unknown; shadow: unknown };
type Digest = { count: number | null; hash: string | null };
type Configuration = { flags: Flags; policy: unknown; bank: 'none' | 'fixture-a' };
type Account = { accountId: string; identityId: string; status: string };
type Observation = {
  tables: Record<string, Digest>;
  financial: { tables: Record<string, Digest>; hash: string };
  authority: { tables: Record<string, Digest>; hash: string; generations: Record<Label, number | null> };
  quotas: { key: string; hits: number; expiresAt: number }[];
  counters: { outboundDenied: number; realNetwork: number; provider: { total: number; followAttempts: number; stages: Record<string, number>; responses: { stage: string; status: number; bytes: number }[] } };
  schemaFault: string | null;
  configuration: Configuration;
};
interface Runtime {
  info: { origin: string; runDir: string; manifestHash: string };
  close(): Promise<void>;
  issueSession(label: Label, options?: { ttlMs?: number }): { cookie: string; handle: string };
  revokeSession(handle: string): boolean;
  account(label: Label): Promise<Account | null>;
  observe(): Promise<Observation>;
  reconfigure(value: Partial<Configuration>): Promise<void>;
  setAccountStatus(label: Label, value: 'suspended'): Promise<void>;
  setFence(label: 'A', value: 'preparing' | 'rolling_back' | 'replace-run'): Promise<void>;
  rebindIdentity(from: 'A', to: 'B'): Promise<void>;
  faultSchema(value: 'absent-v2' | 'missing-sidecar' | 'missing-rate-table'): Promise<void>;
  providerCase(value: 'success-pages' | 'upstream-502' | 'invalid-cursor' | 'wrong-account-data' | 'oversized-page' | 'invalid-json' | 'redirect-302'): void;
  holdProvider(stage: 'auth' | 'accounts:1' | 'transactions:1' | 'transactions:final'): { entered: Promise<void>; release(): void };
}
type Factory = (options: { phase: 'v1'; port: number; policy: Policy; flags: Flags; bank: 'none' | 'fixture-a' }) => Promise<Runtime>;
type Api = {
  accountId?: string; status?: string; identity?: { provider: string; emailVerified: boolean };
  revision?: number; snapshot?: State | null; updatedAt?: string | null;
  history?: { revision: number; reason: string }[];
  financeApi?: string; version?: number; ready?: boolean;
  error?: { code: string; message: string; correlationId: string };
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BOOT_WINDOW = 4_000_000_000_000; // Finite fixture window index0; not an operational default.
const FLAGS: Flags = { read: true, write: true, shadow: true };
const categories: Category[] = ['admission', 'health', 'auth', 'read', 'mutation', 'restore'];
const policy = (changes: Partial<Policy> = {}): Policy => ({
  admission: { limit: 10000, windowMs: BOOT_WINDOW }, health: { limit: 10000, windowMs: BOOT_WINDOW },
  auth: { limit: 10000, windowMs: BOOT_WINDOW }, read: { limit: 10000, windowMs: BOOT_WINDOW },
  mutation: { limit: 10000, windowMs: BOOT_WINDOW }, restore: { limit: 10000, windowMs: BOOT_WINDOW }, ...changes,
});
const helperUrl = new URL('./helpers/saas-hosted-runtime.mjs', import.meta.url).href;
const { createHostedFixture } = await import(helperUrl) as { createHostedFixture: Factory };

// Explicit runtime entrypoint, outside npm test's *.test.ts glob; no skip/zero-test switch.
async function fixture(t: TestContext, options: { policy?: Policy; flags?: Flags; bank?: 'none' | 'fixture-a' } = {}) {
  const runtime = await createHostedFixture({ phase: 'v1', port: 5231, policy: options.policy ?? policy(), flags: options.flags ?? FLAGS, bank: options.bank ?? 'none' });
  t.after(async () => { await runtime.close(); await assert.rejects(access(runtime.info.runDir), { code: 'ENOENT' }); });
  t.diagnostic(JSON.stringify({ manifestHash: runtime.info.manifestHash, phase: 'v1', flags: options.flags ?? FLAGS, bank: options.bank ?? 'none' }));
  return runtime;
}
async function http(runtime: Runtime, path: string, options: { cookie?: string; method?: string; body?: unknown; raw?: string; headers?: Record<string, string>; omit?: string[] } = {}) {
  const method = options.method ?? 'GET', headers = new Headers(options.headers);
  if (options.cookie) headers.set('Cookie', options.cookie);
  if (method !== 'GET' && method !== 'HEAD') {
    if (!headers.has('Origin')) headers.set('Origin', runtime.info.origin);
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (!headers.has('X-Finance-App')) headers.set('X-Finance-App', '1');
  }
  for (const key of options.omit ?? []) headers.delete(key);
  return fetch(runtime.info.origin + path, { method, headers, ...(method === 'GET' || method === 'HEAD' ? {} : { body: options.raw ?? JSON.stringify(options.body) }), redirect: 'manual' });
}
async function json(response: Response): Promise<Api> { return await response.json() as Api; }
function foreignLocalOrigin(runtime: Runtime) {
  const origin = new URL(runtime.info.origin); origin.port = String(Number(origin.port) + 1); return origin.origin;
}
async function ok(response: Response): Promise<Api> { assert.equal(response.status, 200, await response.clone().text()); return json(response); }
async function denied(response: Response, status: number, code: string) {
  assert.equal(response.status, status, await response.clone().text());
  const body = await json(response); assert.ok(body.error); assert.equal(body.error.code, code);
  assert.deepEqual(Object.keys(body).sort(), ['error']);
  assert.deepEqual(Object.keys(body.error).sort(), ['code', 'correlationId', 'message']);
  assert.match(body.error.correlationId, UUID); assert.equal(response.headers.get('x-correlation-id'), body.error.correlationId);
  assert.match(response.headers.get('cache-control') ?? '', /private/); assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  assert.match(response.headers.get('vary') ?? '', /Cookie/i); assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  if (status === 429) assert.match(response.headers.get('retry-after') ?? '', /^[1-9][0-9]*$/);
  assert.doesNotMatch(JSON.stringify(body), /SELECT |INSERT |sqlite|node_modules|Error:|Bearer |apiKey|clientSecret/i);
  return body;
}
const marker = (label: string): State => ({ ...emptyState(), transactions: [{ id: randomUUID(), description: `Synthetic ${label}`, amountCents: 1234, type: 'income', date: '2026-10-20', category: 'QA', source: 'manual' }] });
const financePath = '/api/v1/finance/snapshot';
async function bind(runtime: Runtime, cookie: string) {
  const value = await ok(await http(runtime, '/api/v1/account', { cookie }));
  assert.ok(value.accountId); assert.match(value.accountId, UUID); return value.accountId;
}
async function initialized(runtime: Runtime, label: Label) {
  const session = runtime.issueSession(label), accountId = await bind(runtime, session.cookie);
  const current = await ok(await http(runtime, financePath, { cookie: session.cookie }));
  assert.deepEqual(current, { accountId, revision: 0, snapshot: null, updatedAt: null });
  return { ...session, accountId };
}
const saveBody = (accountId: string, baseRevision: number, snapshot: State, mutationId = randomUUID()) => ({ expectedAccountId: accountId, baseRevision, mutationId, snapshot, reason: 'save' });
async function put(runtime: Runtime, cookie: string, body: ReturnType<typeof saveBody>) {
  return http(runtime, financePath, { cookie, method: 'PUT', body });
}
async function measuredPolicy(runtime: Runtime, small: Partial<Record<Category, number>>) {
  // Different window INDEX from bootstrap0, with >55h until its boundary; keep all old buckets.
  const windowMs = Math.floor(Date.now() / 2) + 100_000_000;
  assert.equal(Math.floor(Date.now() / windowMs), 1);
  const next = Object.fromEntries(categories.map(category => [category, { limit: small[category] ?? 10000, windowMs }])) as Policy;
  const before = await runtime.observe();
  await runtime.reconfigure({ policy: next });
  const after = await runtime.observe();
  assert.deepEqual(after.tables, before.tables); assert.deepEqual(after.quotas, before.quotas);
  assert.ok(after.quotas.every(row => row.expiresAt !== windowMs * 2));
  return { next, before };
}

test('H1 real Worker: read-only capabilities and concurrent account provisioning keep same-email identities separate', async t => {
  const runtime = await fixture(t), a = runtime.issueSession('A'), b = runtime.issueSession('B');
  const before = await runtime.observe();
  assert.deepEqual(await ok(await http(runtime, '/api/capabilities', { cookie: a.cookie })), { version: 1, financeApi: 'v1' });
  const selected = await runtime.observe(); assert.deepEqual(selected.financial, before.financial); assert.deepEqual(selected.authority, before.authority);
  assert.equal(await runtime.account('A'), null); assert.equal(await runtime.account('B'), null);
  const [one, retry] = await Promise.all([bind(runtime, a.cookie), bind(runtime, a.cookie)]);
  assert.equal(one, retry); const other = await bind(runtime, b.cookie); assert.notEqual(one, other);
  assert.equal((await runtime.account('A'))?.accountId, one); assert.equal((await runtime.account('B'))?.accountId, other);
  const observed = await runtime.observe(); assert.equal(observed.tables.accounts.count, 2); assert.equal(observed.tables.auth_identities.count, 2);
  assert.equal(observed.tables.migration_ledger.count, 0); assert.deepEqual(observed.financial, before.financial);
  const account = await ok(await http(runtime, '/api/v1/account', { cookie: a.cookie }));
  assert.equal(account.identity?.provider, 'chatgpt-sites'); assert.equal(typeof account.identity?.emailVerified, 'boolean');
  assert.deepEqual(Object.keys(account).sort(), ['accountId', 'currency', 'identity', 'locale', 'status', 'timezone']);
});

test('H1 real Worker: false, duplicate, expired and revoked sessions fail; headers cannot select another principal', async t => {
  const runtime = await fixture(t), a = runtime.issueSession('A'), b = runtime.issueSession('B');
  const aid = await bind(runtime, a.cookie), bid = await bind(runtime, b.cookie); assert.notEqual(aid, bid);
  for (const cookie of ['', 'folego_qa_session=forged', `${a.cookie}; ${a.cookie}`]) await denied(await http(runtime, financePath, { cookie }), 401, 'AUTH_REQUIRED');
  const forged = await ok(await http(runtime, '/api/v1/account', { cookie: a.cookie, headers: { 'OAI-Authenticated-User-ID': 'B', 'OAI-Authenticated-User-Email': 'fake@example.invalid', 'X-Forwarded-For': '198.51.100.1', 'CF-Connecting-IP': '198.51.100.2' } }));
  assert.equal(forged.accountId, aid);
  const short = runtime.issueSession('A', { ttlMs: 100 }); await pause(140);
  await denied(await http(runtime, financePath, { cookie: short.cookie }), 401, 'AUTH_REQUIRED');
  assert.equal(runtime.revokeSession(a.handle), true);
  await denied(await http(runtime, financePath, { cookie: a.cookie }), 401, 'AUTH_REQUIRED');
  assert.equal((await ok(await http(runtime, '/api/v1/account', { cookie: b.cookie }))).accountId, bid);
});

test('H1/H3 real Worker: external Origin reaches product guards and is rejected without effects or provider calls', async t => {
  const runtime = await fixture(t, { bank: 'fixture-a' }), a = await initialized(runtime, 'A');
  const before = await runtime.observe();
  // Product admission/auth/mutation quotas precede readSaasBody's Origin guard.
  // Assert precisely those four durable buckets; bank syncBody rejects before quotas.
  const expectedQuotas = new Map(before.quotas.map(row => [row.key, { ...row }]));
  const dimensions: [Category, unknown[]][] = [
    ['admission', ['global']], ['auth', ['identity', 'chatgpt-sites', 'local_seedy']],
    ['mutation', ['identity', 'chatgpt-sites', 'local_seedy']], ['mutation', ['account', a.accountId]],
  ];
  for (const [category, dimension] of dimensions) {
    const key = createHash('sha256').update(JSON.stringify(['rate-v2', category, dimension, 0])).digest('hex');
    const old = expectedQuotas.get(key);
    expectedQuotas.set(key, { key, hits: (old?.hits ?? 0) + 1, expiresAt: BOOT_WINDOW });
  }
  for (const path of [financePath, '/api/bank/sync']) {
    const response = await http(runtime, path, {
      cookie: a.cookie, method: path === financePath ? 'PUT' : 'POST',
      body: path === financePath ? saveBody(a.accountId, 0, marker('RPC Origin negative')) : bankBody(a.accountId),
      headers: { Origin: 'https://outside.example.invalid' },
    });
    // Structured QA RPC bypasses the former Miniflare Fetcher Origin interception;
    // the unchanged compiled product now owns this rejection (see PLAN Astra/Aria).
    if (path === financePath) await denied(response, 403, 'ORIGIN_FORBIDDEN');
    else {
      await bankDenied(response, 403);
      assert.match(response.headers.get('vary') ?? '', /Cookie/i);
      assert.equal(response.headers.get('x-correlation-id'), null);
    }
    assert.match(response.headers.get('content-type') ?? '', /^application\/json(?:;|$)/);
    for (const header of ['location', 'set-cookie', 'access-control-allow-origin', 'access-control-allow-credentials']) assert.equal(response.headers.get(header), null, header);
    const after = await runtime.observe();
    assert.deepEqual(after.financial, before.financial); assert.deepEqual(after.authority, before.authority);
    assert.deepEqual(after.quotas, [...expectedQuotas.values()].sort((left, right) => left.key.localeCompare(right.key)));
    assert.equal(after.counters.provider.total, 0); assert.equal(after.counters.outboundDenied, 0); assert.equal(after.counters.realNetwork, 0);
  }
});

test('H1/H2 real Worker: ownership selectors, CSRF, media, parse and malformed financial bodies preserve initialized data', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), b = await initialized(runtime, 'B');
  const body = saveBody(a.accountId, 0, marker('negative body')), before = await runtime.observe();
  const variants: { label: string; options: Parameters<typeof http>[2]; status: number; code: string; path?: string }[] = [
    { label: 'missing CSRF', options: { omit: ['X-Finance-App'] }, status: 403, code: 'CSRF_INVALID' },
    { label: 'missing origin', options: { omit: ['Origin'] }, status: 403, code: 'ORIGIN_FORBIDDEN' },
    { label: 'different local port reaches product origin guard', options: { headers: { Origin: foreignLocalOrigin(runtime) } }, status: 403, code: 'ORIGIN_FORBIDDEN' },
    { label: 'cross-site', options: { headers: { 'Sec-Fetch-Site': 'cross-site' } }, status: 403, code: 'ORIGIN_FORBIDDEN' },
    { label: 'wrong media', options: { headers: { 'Content-Type': 'text/plain' } }, status: 415, code: 'CONTENT_TYPE_INVALID' },
    { label: 'invalid JSON', options: { raw: '{' }, status: 400, code: 'INVALID_BODY' },
    { label: 'unknown field', options: { body: { ...body, protocol: 'legacy' } }, status: 400, code: 'INVALID_FIELDS' },
    { label: 'expected B', options: { body: { ...body, expectedAccountId: b.accountId } }, status: 409, code: 'ACCOUNT_CHANGED' },
    { label: 'bad UUID', options: { body: { ...body, expectedAccountId: 'not-a-uuid' } }, status: 400, code: 'INVALID_UUID' },
    { label: 'bad snapshot', options: { body: { ...body, snapshot: { transactions: [] } } }, status: 400, code: 'INVALID_SNAPSHOT' },
    { label: 'query selector', path: financePath + '?accountId=' + b.accountId, options: {}, status: 400, code: 'OWNERSHIP_SELECTOR_FORBIDDEN' },
    { label: 'header selector', options: { headers: { 'X-Account-Id': b.accountId } }, status: 400, code: 'OWNERSHIP_SELECTOR_FORBIDDEN' },
  ];
  for (const variant of variants) {
    t.diagnostic(variant.label);
    const rejected = await denied(await http(runtime, variant.path ?? financePath, { cookie: a.cookie, method: 'PUT', body, ...variant.options }), variant.status, variant.code);
    assert.equal(JSON.stringify(rejected).includes(b.accountId), false);
    assert.deepEqual((await runtime.observe()).financial, before.financial, variant.label);
  }
  const method = await http(runtime, financePath, { cookie: a.cookie, method: 'DELETE', body: {} });
  assert.equal(method.status, 405); const allow = method.headers.get('allow'); assert.ok(allow, 'real dispatcher must expose supported methods');
  const methods = new Set(allow.split(',').map(value => value.trim())); assert.ok(methods.has('GET') && methods.has('PUT')); assert.equal(methods.has('DELETE'), false);
  await method.text(); assert.deepEqual((await runtime.observe()).financial, before.financial);
});

test('H1/H2 real Worker: a valid near-1MiB financial request succeeds and Worker rejects >1MiB without effects', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A');
  const row = { id: 'large-000000', description: 'x'.repeat(160), amountCents: 1, type: 'income' as const, date: '2026-10-20', category: 'QA', source: 'manual' as const };
  const empty = saveBody(a.accountId, 0, emptyState()), rowBytes = Buffer.byteLength(JSON.stringify(row)) + 1;
  const count = Math.floor((1024 * 1024 - Buffer.byteLength(JSON.stringify(empty)) - 4096) / rowBytes);
  const state: State = { ...emptyState(), transactions: Array.from({ length: count }, (_, index) => ({ ...row, id: `large-${String(index).padStart(6, '0')}` })) };
  const body = JSON.stringify({ ...empty, snapshot: state });
  assert.ok(Buffer.byteLength(body) > 1024 * 1024 * 0.99, 'positive request must exercise near-limit size');
  assert.ok(Buffer.byteLength(body) <= 1024 * 1024);
  t.diagnostic(JSON.stringify({ requestBytes: Buffer.byteLength(body), rowBytes, rows: count, maximumBytes: 1024 * 1024 }));
  const accepted = await ok(await http(runtime, financePath, { cookie: a.cookie, method: 'PUT', raw: body })); assert.equal(accepted.revision, 1);
  const before = await runtime.observe();
  await denied(await http(runtime, financePath, { cookie: a.cookie, method: 'PUT', raw: ' '.repeat(1024 * 1024 + 1) }), 413, 'PAYLOAD_TOO_LARGE');
  assert.deepEqual((await runtime.observe()).financial, before.financial);
});

test('H1 real Worker: invalid flags and policy parsers fail closed after reconfigure without losing persisted state', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A');
  await ok(await put(runtime, a.cookie, saveBody(a.accountId, 0, marker('retained across bindings'))));
  const before = await runtime.observe();
  for (const flags of [{ read: 'bad', write: false, shadow: false }, { read: false, write: true, shadow: false }, { read: true, write: false, shadow: true }]) {
    await runtime.reconfigure({ flags }); await denied(await http(runtime, financePath, { cookie: a.cookie }), 503, 'FLAGS_INVALID');
    assert.deepEqual((await runtime.observe()).financial, before.financial);
  }
  const old = policy(); const four = { auth: old.auth, read: old.read, mutation: old.mutation, restore: old.restore };
  for (const value of [undefined, four, { ...old, auth: { limit: 0, windowMs: 1000 } }, { ...old, unknown: { limit: 1, windowMs: 1000 } }]) {
    await runtime.reconfigure({ flags: FLAGS, policy: value });
    await denied(await http(runtime, financePath, { cookie: a.cookie }), 503, 'RATE_LIMIT_UNAVAILABLE');
    assert.deepEqual((await runtime.observe()).financial, before.financial);
  }
  await runtime.reconfigure({ flags: FLAGS, policy: policy() });
  const current = await ok(await http(runtime, financePath, { cookie: a.cookie })); assert.equal(current.revision, 1); assert.equal(current.snapshot?.transactions[0].description, 'Synthetic retained across bindings');
});

for (const schemaFault of ['missing-sidecar', 'missing-rate-table'] as const) test(`H1 real Worker: ${schemaFault} returns sanitized503 and never fabricates empty account state`, async t => {
  const runtime = await fixture(t), a = runtime.issueSession('A'); await runtime.faultSchema(schemaFault);
  const before = await runtime.observe();
  await denied(await http(runtime, '/api/capabilities', { cookie: a.cookie }), 503, schemaFault === 'missing-sidecar' ? 'STORAGE_UNAVAILABLE' : 'RATE_LIMIT_UNAVAILABLE');
  assert.equal(await runtime.account('A'), null); assert.deepEqual((await runtime.observe()).financial, before.financial);
});

test('H1 real Worker: entirely absent v2 schema is a declared legacy window only when flags are off', async t => {
  const runtime = await fixture(t), a = runtime.issueSession('A'); await runtime.faultSchema('absent-v2');
  await runtime.reconfigure({ flags: { read: false, write: false, shadow: false } });
  assert.deepEqual(await ok(await http(runtime, '/api/capabilities', { cookie: a.cookie })), { version: 1, financeApi: 'legacy' });
  const current = await ok(await http(runtime, '/api/cloud/snapshot', { cookie: a.cookie })); assert.equal(current.revision, 0); assert.equal(current.snapshot, null);
  await runtime.reconfigure({ flags: FLAGS });
  await denied(await http(runtime, '/api/capabilities', { cookie: a.cookie }), 503, 'RATE_LIMIT_UNAVAILABLE');
});

for (const fence of ['preparing', 'rolling_back'] as const) test(`H1 real Worker: ${fence} selection is unavailable and both finance protocols remain fenced`, async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A');
  await ok(await put(runtime, a.cookie, saveBody(a.accountId, 0, marker('fenced'))));
  await runtime.setFence('A', fence); const before = await runtime.observe();
  assert.deepEqual(await ok(await http(runtime, '/api/capabilities', { cookie: a.cookie })), { version: 1, financeApi: 'unavailable' });
  await denied(await http(runtime, financePath, { cookie: a.cookie }), 503, 'MIGRATION_BUSY');
  const legacy = await http(runtime, '/api/cloud/snapshot', { cookie: a.cookie }); assert.equal(legacy.status, 503); await legacy.text();
  assert.deepEqual((await runtime.observe()).financial, before.financial);
});

test('H1 real Worker: suspended account403 and verified-read-off503 cannot fall back to stale legacy data', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A');
  await ok(await put(runtime, a.cookie, saveBody(a.accountId, 0, marker('v2 visible'))));
  await runtime.reconfigure({ flags: { read: true, write: true, shadow: false } });
  await ok(await put(runtime, a.cookie, saveBody(a.accountId, 1, marker('v2 exclusive'))));
  await runtime.reconfigure({ flags: { read: false, write: false, shadow: false } });
  const before = await runtime.observe();
  assert.deepEqual(await ok(await http(runtime, '/api/capabilities', { cookie: a.cookie })), { version: 1, financeApi: 'unavailable' });
  await denied(await http(runtime, financePath, { cookie: a.cookie }), 503, 'SAAS_DISABLED');
  const legacy = await http(runtime, '/api/cloud/snapshot', { cookie: a.cookie }); assert.equal(legacy.status, 503); assert.equal((await legacy.text()).includes('v2 visible'), false);
  assert.deepEqual((await runtime.observe()).financial, before.financial);
  await runtime.reconfigure({ flags: FLAGS }); await runtime.setAccountStatus('A', 'suspended');
  await denied(await http(runtime, '/api/capabilities', { cookie: a.cookie }), 403, 'ACCOUNT_FORBIDDEN');
  await denied(await http(runtime, financePath, { cookie: a.cookie }), 403, 'ACCOUNT_FORBIDDEN');
  assert.deepEqual((await runtime.observe()).financial, before.financial);
  const b = runtime.issueSession('B'); assert.notEqual(await bind(runtime, b.cookie), a.accountId);
});

test('H2 real Worker: CAS has one winner; exact replay and conflicting receipt preserve sidecar/history/generation', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A');
  assert.equal((await runtime.observe()).authority.generations.A, 0);
  const one = saveBody(a.accountId, 0, marker('winner one')), two = saveBody(a.accountId, 0, marker('winner two'));
  const results = await Promise.all([put(runtime, a.cookie, one), put(runtime, a.cookie, two)]);
  assert.deepEqual(results.map(response => response.status).sort(), [200, 409]);
  const acceptedIndex = results.findIndex(response => response.status === 200), body = acceptedIndex === 0 ? one : two;
  const accepted = await ok(results[acceptedIndex]); await denied(results[1 - acceptedIndex], 409, 'REVISION_CONFLICT');
  assert.equal(accepted.revision, 1);
  const before = await runtime.observe();
  assert.equal(before.authority.generations.A, 1);
  for (const table of ['account_current', 'account_history', 'account_mutations', 'account_mutation_protocols', 'cloud_current', 'cloud_history', 'cloud_mutations']) assert.equal(before.tables[table].count, 1, table);
  assert.deepEqual(await ok(await put(runtime, a.cookie, body)), accepted);
  assert.deepEqual((await runtime.observe()).financial, before.financial); assert.equal((await runtime.observe()).authority.hash, before.authority.hash);
  await denied(await put(runtime, a.cookie, { ...body, snapshot: marker('conflicting receipt') }), 409, 'IDEMPOTENCY_CONFLICT');
  assert.deepEqual((await runtime.observe()).financial, before.financial); assert.equal((await runtime.observe()).authority.hash, before.authority.hash);
});

test('H2 real Worker: same mutation UUID in A/B is scoped, own restore adds revision and unavailable B-only history never crosses accounts', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), b = await initialized(runtime, 'B'), id = randomUUID();
  await ok(await put(runtime, a.cookie, saveBody(a.accountId, 0, marker('A one'), id)));
  await ok(await put(runtime, b.cookie, saveBody(b.accountId, 0, marker('B one'), id)));
  await ok(await put(runtime, b.cookie, saveBody(b.accountId, 1, marker('B two'))));
  const before = await runtime.observe();
  await denied(await http(runtime, '/api/v1/finance/restore', { cookie: a.cookie, method: 'POST', body: { expectedAccountId: a.accountId, baseRevision: 1, restoreRevision: 2, mutationId: randomUUID() } }), 404, 'HISTORY_NOT_FOUND');
  assert.deepEqual((await runtime.observe()).financial, before.financial);
  const restored = await ok(await http(runtime, '/api/v1/finance/restore', { cookie: b.cookie, method: 'POST', body: { expectedAccountId: b.accountId, baseRevision: 2, restoreRevision: 1, mutationId: randomUUID() } }));
  assert.equal(restored.revision, 3); assert.equal(restored.snapshot?.transactions[0].description, 'Synthetic B one');
  const currentA = await ok(await http(runtime, financePath, { cookie: a.cookie })); assert.equal(currentA.revision, 1); assert.equal(currentA.snapshot?.transactions[0].description, 'Synthetic A one');
  const historyA = await ok(await http(runtime, '/api/v1/finance/history', { cookie: a.cookie })); assert.deepEqual(historyA.history?.map(row => row.revision), [1]);
});

test('H2 real Worker: two first-time identical mutations are accepted once with one native/legacy receipt and sidecar', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), body = saveBody(a.accountId, 0, marker('same operation race'));
  const responses = await Promise.all([put(runtime, a.cookie, body), put(runtime, a.cookie, body)]);
  const accepted = await Promise.all(responses.map(ok)); assert.deepEqual(accepted[0], accepted[1]); assert.equal(accepted[0].revision, 1);
  const observed = await runtime.observe();
  for (const table of ['account_current', 'account_history', 'account_mutations', 'account_mutation_protocols', 'cloud_current', 'cloud_history', 'cloud_mutations']) assert.equal(observed.tables[table].count, 1, table);
  assert.equal(observed.authority.generations.A, 1);
});

test('H2 real Worker: history retention50 keeps all51 receipts; pruned replay never creates a new effect', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'); let first: ReturnType<typeof saveBody> | undefined;
  for (let revision = 0; revision < 51; revision++) {
    const body = saveBody(a.accountId, revision, marker(`retention ${revision + 1}`)); if (revision === 0) first = body;
    assert.equal((await ok(await put(runtime, a.cookie, body))).revision, revision + 1);
  }
  const history = await ok(await http(runtime, '/api/v1/finance/history', { cookie: a.cookie }));
  assert.equal(history.history?.length, 50); assert.equal(history.history?.at(-1)?.revision, 2);
  const before = await runtime.observe(); assert.equal(before.authority.generations.A, 51);
  for (const table of ['account_history', 'cloud_history']) assert.equal(before.tables[table].count, 50);
  for (const table of ['account_mutations', 'cloud_mutations', 'account_mutation_protocols']) assert.equal(before.tables[table].count, 51);
  assert.ok(first); await denied(await put(runtime, a.cookie, first), 409, 'MUTATION_RESULT_PRUNED');
  const after = await runtime.observe(); assert.deepEqual(after.financial, before.financial); assert.equal(after.authority.hash, before.authority.hash);
});

test('H2 real Worker: read and auth quotas isolate A/B and auth denial precedes account provisioning', async t => {
  const runtime = await fixture(t, { policy: policy({ auth: { limit: 1, windowMs: BOOT_WINDOW } }) });
  const a = runtime.issueSession('A'), b = runtime.issueSession('B');
  await ok(await http(runtime, '/api/capabilities', { cookie: b.cookie })); assert.equal(await runtime.account('B'), null);
  await denied(await http(runtime, '/api/v1/account', { cookie: b.cookie }), 429, 'RATE_LIMITED'); assert.equal(await runtime.account('B'), null);
  await bind(runtime, a.cookie); assert.equal((await runtime.observe()).tables.accounts.count, 1);
});

for (const category of ['read', 'mutation', 'restore'] as const) test(`H2 real Worker: ${category} exhaustion in A never consumes B quota or changes rejected finances`, async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), b = await initialized(runtime, 'B');
  if (category === 'restore') for (const session of [a, b]) {
    await ok(await put(runtime, session.cookie, saveBody(session.accountId, 0, marker('restore one'))));
    await ok(await put(runtime, session.cookie, saveBody(session.accountId, 1, marker('restore two'))));
  }
  await measuredPolicy(runtime, { [category]: 1 });
  const operation = (session: typeof a, second = false) => category === 'read'
    ? http(runtime, financePath, { cookie: session.cookie, headers: { 'X-Forwarded-For': second ? '198.51.100.2' : '198.51.100.1' } })
    : category === 'mutation' ? put(runtime, session.cookie, saveBody(session.accountId, second ? 1 : 0, marker('limited write')))
      : http(runtime, '/api/v1/finance/restore', { cookie: session.cookie, method: 'POST', body: { expectedAccountId: session.accountId, baseRevision: second ? 3 : 2, restoreRevision: 1, mutationId: randomUUID() } });
  await ok(await operation(a)); const accepted = await runtime.observe();
  await denied(await operation(a, true), 429, 'RATE_LIMITED'); assert.deepEqual((await runtime.observe()).financial, accepted.financial);
  await ok(await operation(b));
});

test('H2 real Worker: health consumes only its separate global ceiling and leaves first admission/auth/read available', async t => {
  const runtime = await fixture(t, { policy: policy(Object.fromEntries(categories.map(category => [category, { limit: 1, windowMs: BOOT_WINDOW }]))) }), a = runtime.issueSession('A');
  assert.deepEqual(await ok(await http(runtime, '/api/v1/health', { cookie: a.cookie })), { ready: true });
  await denied(await http(runtime, '/api/v1/health', { cookie: a.cookie }), 429, 'RATE_LIMITED');
  const healthOnly = await runtime.observe(); assert.equal(healthOnly.quotas.length, 1); assert.equal(healthOnly.quotas[0].hits, 2); assert.equal(healthOnly.tables.accounts.count, 0);
  await bind(runtime, a.cookie);
  const b = runtime.issueSession('B'); await denied(await http(runtime, '/api/v1/account', { cookie: b.cookie }), 429, 'RATE_LIMITED');
  assert.equal(await runtime.account('B'), null); assert.equal((await runtime.observe()).tables.accounts.count, 1);
});

test('H2 real Worker: explicit global admission bounds anonymous attempts before any account/auth/read effect', async t => {
  const runtime = await fixture(t, { policy: policy({ admission: { limit: 1, windowMs: BOOT_WINDOW } }) });
  await denied(await http(runtime, '/api/v1/account'), 401, 'AUTH_REQUIRED');
  await denied(await http(runtime, '/api/v1/account'), 429, 'RATE_LIMITED');
  const b = runtime.issueSession('B'); await denied(await http(runtime, '/api/v1/account', { cookie: b.cookie }), 429, 'RATE_LIMITED');
  const observed = await runtime.observe(); assert.equal(observed.tables.accounts.count, 0); assert.equal(observed.quotas.length, 1); assert.equal(observed.quotas[0].hits, 3);
});

test('H2 real Worker: two requests competing for last read slot produce one200 and one429 in one real window', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'); await measuredPolicy(runtime, { read: 1 });
  const before = await runtime.observe();
  const responses = await Promise.all([http(runtime, financePath, { cookie: a.cookie }), http(runtime, financePath, { cookie: a.cookie })]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 429]);
  for (const response of responses) if (response.status === 200) await ok(response); else await denied(response, 429, 'RATE_LIMITED');
  assert.deepEqual((await runtime.observe()).financial, before.financial);
});

test('H2 real Worker: real short-window expiry permits new health request and retires expired durable bucket', async t => {
  const windowMs = 200, runtime = await fixture(t, { policy: policy({ health: { limit: 1, windowMs } }) });
  // Explicit cold-route warmup; expire its durable bucket naturally before measurement, never reset it.
  await ok(await http(runtime, '/api/v1/health'));
  const warmup = await runtime.observe(); assert.equal(warmup.quotas.length, 1);
  await pause(Math.max(0, warmup.quotas[0].expiresAt - Date.now()) + 20);
  t.diagnostic('Cold-route warmup completed; prior window expired naturally before the measured pair.');
  if (Date.now() % windowMs > 75) await pause(windowMs - (Date.now() % windowMs) + 10);
  const started = Date.now(); await ok(await http(runtime, '/api/v1/health'));
  await denied(await http(runtime, '/api/v1/health'), 429, 'RATE_LIMITED');
  const before = await runtime.observe(); assert.equal(before.quotas.length, 1);
  const old = before.quotas[0]; assert.equal(old.hits, 2); assert.ok(old.expiresAt > started);
  await pause(Math.max(0, old.expiresAt - Date.now()) + 30);
  assert.ok(Date.now() - started < 2000, 'expiry is a bounded fixture measurement, not an open load loop');
  await ok(await http(runtime, '/api/v1/health'));
  const after = await runtime.observe(); assert.equal(after.quotas.length, 1); assert.notEqual(after.quotas[0].key, old.key); assert.equal(after.quotas[0].hits, 1);
});

const BANK_ITEM = '11111111-1111-4111-8111-111111111111';
const bankBody = (accountId: string) => ({ itemId: BANK_ITEM, expectedUserId: 'local_seedy', expectedAccountId: accountId });
async function bankSync(runtime: Runtime, cookie: string, body: unknown) {
  return http(runtime, '/api/bank/sync', { cookie, method: 'POST', body });
}
async function bankDenied(response: Response, status: number) {
  assert.equal(response.status, status, await response.clone().text());
  const body = await response.json() as Record<string, unknown>;
  assert.deepEqual(Object.keys(body), ['message']); assert.equal(typeof body.message, 'string');
  assert.match(response.headers.get('cache-control') ?? '', /no-store/); assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.doesNotMatch(JSON.stringify(body), /qa-secret|qa-provider-token|qa-client|SELECT |INSERT |sqlite|node_modules|Error:|apiKey|clientSecret/i);
  if (status === 429) assert.match(response.headers.get('retry-after') ?? '', /^[1-9][0-9]*$/);
}

test('H3 real bank adapter: unconfigured transport is honest and every invalid ownership precondition emits zero provider calls', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), b = await initialized(runtime, 'B');
  const unconfigured = await http(runtime, '/api/bank/status', { cookie: a.cookie }); assert.equal(unconfigured.status, 200);
  const profile = await unconfigured.json() as { configured: boolean; connections: unknown[] }; assert.equal(profile.configured, false); assert.deepEqual(profile.connections, []);
  await bankDenied(await bankSync(runtime, a.cookie, bankBody(a.accountId)), 503);
  assert.equal((await runtime.observe()).counters.provider.total, 0);
  await runtime.reconfigure({ bank: 'fixture-a' }); const before = await runtime.observe();
  const body = bankBody(a.accountId), cases: { label: string; cookie: string; body: unknown; status: number }[] = [
    { label: 'no account precondition', cookie: a.cookie, body: { itemId: BANK_ITEM, expectedUserId: 'local_seedy' }, status: 400 },
    { label: 'invalid UUID', cookie: a.cookie, body: { ...body, expectedAccountId: 'invalid' }, status: 400 },
    { label: 'B precondition', cookie: a.cookie, body: { ...body, expectedAccountId: b.accountId }, status: 409 },
    { label: 'other user', cookie: a.cookie, body: { ...body, expectedUserId: 'other-owner' }, status: 409 },
    { label: 'unknown item', cookie: a.cookie, body: { ...body, itemId: randomUUID() }, status: 403 },
    { label: 'unknown field', cookie: a.cookie, body: { ...body, protocol: 'legacy' }, status: 400 },
    { label: 'B caller cannot select A', cookie: b.cookie, body, status: 403 },
  ];
  for (const item of cases) {
    t.diagnostic(item.label); await bankDenied(await bankSync(runtime, item.cookie, item.body), item.status);
    const observed = await runtime.observe(); assert.equal(observed.counters.provider.total, 0); assert.equal(observed.counters.outboundDenied, 0); assert.equal(observed.counters.realNetwork, 0); assert.deepEqual(observed.financial, before.financial);
  }
  const invalidInputs: { status: number; options: NonNullable<Parameters<typeof http>[2]> }[] = [
    { status: 403, options: { omit: ['X-Finance-App'] } },
    { status: 403, options: { headers: { Origin: foreignLocalOrigin(runtime) } } },
    { status: 415, options: { headers: { 'Content-Type': 'text/plain' } } },
    { status: 400, options: { raw: '{' } },
    { status: 413, options: { raw: ' '.repeat(4097) } },
  ];
  for (const invalid of invalidInputs) {
    await bankDenied(await http(runtime, '/api/bank/sync', { cookie: a.cookie, method: 'POST', body, ...invalid.options }), invalid.status);
    const observed = await runtime.observe(); assert.equal(observed.counters.provider.total, 0); assert.equal(observed.counters.outboundDenied, 0); assert.deepEqual(observed.financial, before.financial);
  }
});

test('H3 real bank adapter: six provider pages/stages charge read only once and never import finances automatically', async t => {
  const runtime = await fixture(t, { bank: 'fixture-a' }), a = await initialized(runtime, 'A');
  await measuredPolicy(runtime, { read: 1 }); const before = await runtime.observe();
  const response = await bankSync(runtime, a.cookie, bankBody(a.accountId)); assert.equal(response.status, 200);
  const result = await response.json() as { accountId: string; userId: string; itemId: string; transactions: { id: string; accountId: string; amountCents: number; source: string }[]; accounts: unknown[]; skippedAccounts: number; skippedTransactions: number };
  assert.equal(result.accountId, a.accountId); assert.equal(result.userId, 'local_seedy'); assert.equal(result.itemId, BANK_ITEM);
  assert.equal(result.transactions.length, 1); assert.deepEqual(result.transactions.map(row => ({ id: row.id, accountId: row.accountId, amountCents: row.amountCents, source: row.source })), [{ id: 'pluggy:movement-qa', accountId: 'account-qa', amountCents: 1234, source: 'bank' }]);
  assert.equal(result.accounts.length, 2); assert.equal(result.skippedAccounts, 1); assert.equal(result.skippedTransactions, 2);
  assert.equal(JSON.stringify(result).includes('qa-provider-token'), false);
  const completed = await runtime.observe(); assert.deepEqual(completed.financial, before.financial); assert.equal(completed.authority.hash, before.authority.hash);
  assert.equal(completed.counters.provider.total, 6);
  assert.deepEqual(completed.counters.provider.stages, { auth: 1, item: 1, 'accounts:1': 1, 'accounts:2': 1, 'transactions:1': 1, 'transactions:final': 1 });
  await bankDenied(await bankSync(runtime, a.cookie, bankBody(a.accountId)), 429);
  const deniedAgain = await runtime.observe(); assert.equal(deniedAgain.counters.provider.total, 6); assert.deepEqual(deniedAgain.financial, before.financial); assert.equal(deniedAgain.counters.realNetwork, 0);
});

test('H3 real bank adapter: finite upstream failures, foreign cursor/account and oversized page discard all partial data', async t => {
  const runtime = await fixture(t, { bank: 'fixture-a' }), a = await initialized(runtime, 'A');
  for (const providerCase of ['upstream-502', 'invalid-cursor', 'wrong-account-data', 'oversized-page', 'invalid-json'] as const) {
    runtime.providerCase(providerCase); const before = await runtime.observe(); t.diagnostic(providerCase);
    await bankDenied(await bankSync(runtime, a.cookie, bankBody(a.accountId)), 502);
    const after = await runtime.observe(); assert.deepEqual(after.financial, before.financial); assert.equal(after.authority.hash, before.authority.hash);
    assert.equal(after.counters.outboundDenied, before.counters.outboundDenied, 'app must reject invalid cursors before deny-all can mask a validation bug');
    assert.equal(after.counters.realNetwork, 0);
    const used = after.counters.provider.total - before.counters.provider.total;
    assert.equal(used, providerCase === 'upstream-502' ? 1 : 5);
  }
});

test('H3 real bank adapter: provider302 becomes sanitized502 without follow, Location or redirect-body disclosure', async t => {
  const runtime = await fixture(t, { bank: 'fixture-a' }), a = await initialized(runtime, 'A');
  runtime.providerCase('redirect-302'); const before = await runtime.observe();
  const response = await bankSync(runtime, a.cookie, bankBody(a.accountId)), raw = await response.clone().text();
  await bankDenied(response, 502); assert.equal(response.headers.get('location'), null);
  assert.doesNotMatch(raw, /redirect-canary|forbidden-follow|synthetic-must-not-leak|Synthetic redirect body never consumed/);
  const after = await runtime.observe(); assert.deepEqual(after.financial, before.financial); assert.equal(after.authority.hash, before.authority.hash);
  assert.equal(after.counters.provider.total - before.counters.provider.total, 1); assert.equal(after.counters.provider.followAttempts, 0);
  assert.equal(after.counters.outboundDenied, before.counters.outboundDenied); assert.equal(after.counters.realNetwork, 0);
});

const bankRaces = [
  { stage: 'auth', change: 'suspended', status: 403, calls: 1 },
  { stage: 'accounts:1', change: 'preparing', status: 503, calls: 3 },
  { stage: 'transactions:1', change: 'rebind', status: 503, calls: 5 },
  { stage: 'transactions:final', change: 'replace-run', status: 409, calls: 6 },
  { stage: 'transactions:final', change: 'suspended', status: 403, calls: 6 },
] as const;
for (const scenario of bankRaces) test(`H3 real bank adapter: ${scenario.change} at ${scenario.stage} rejects result and stops next call`, async t => {
  const runtime = await fixture(t, { bank: 'fixture-a' }), a = await initialized(runtime, 'A');
  if (scenario.change === 'rebind') await initialized(runtime, 'B');
  const before = await runtime.observe(), barrier = runtime.holdProvider(scenario.stage);
  const pending = bankSync(runtime, a.cookie, bankBody(a.accountId));
  try {
    await barrier.entered;
    await assert.rejects(runtime.reconfigure({ flags: FLAGS }), /Active request|barrier/);
    if (scenario.change === 'suspended') await runtime.setAccountStatus('A', 'suspended');
    else if (scenario.change === 'rebind') await runtime.rebindIdentity('A', 'B');
    else await runtime.setFence('A', scenario.change);
  } finally { barrier.release(); }
  await bankDenied(await pending, scenario.status);
  const after = await runtime.observe(); assert.deepEqual(after.financial, before.financial);
  assert.equal(after.counters.provider.total - before.counters.provider.total, scenario.calls);
  assert.equal(after.counters.outboundDenied, before.counters.outboundDenied); assert.equal(after.counters.realNetwork, 0);
});
