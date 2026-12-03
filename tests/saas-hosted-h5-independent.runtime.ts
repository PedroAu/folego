import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { emptyState } from '../src/core.ts';

type Label = 'A' | 'B';
type Barrier = { entered: Promise<void>; release(): void; drop(): void };
type Observation = { financial: { hash: string; tables: Record<string, { count: number; hash: string }> }; counters: { realNetwork: number; outboundDenied: number } };
interface Runtime {
  info: { origin: string; runDir: string; manifestHash: string };
  close(): Promise<void>;
  issueSession(label: Label): { cookie: string; handle: string };
  revokeSession(handle: string): boolean;
  account(label: Label): Promise<{ accountId: string } | null>;
  observe(): Promise<Observation>;
  reconfigure(value: { flags: typeof flags }): Promise<void>;
  holdAppResponse(stage: string): Barrier;
  internalRawIngress(path: string, headers?: Record<string, string>): Promise<{ status: number; body: string }>;
}
const flags = { read: true, write: true, shadow: true };
const policy = Object.fromEntries(['admission', 'health', 'auth', 'read', 'mutation', 'restore'].map(key => [key, { limit: 10000, windowMs: 4_000_000_000_000 }]));
const helperUrl = new URL('./helpers/saas-hosted-runtime.mjs', import.meta.url).href;
const { createHostedFixture } = await import(helperUrl) as { createHostedFixture(options: unknown): Promise<Runtime> };
const path = '/api/v1/finance/snapshot';
async function fixture(t: TestContext) {
  const runtime = await createHostedFixture({ phase: 'v1', port: 5241, flags, policy, bank: 'none' });
  t.after(async () => { await runtime.close(); await assert.rejects(access(runtime.info.runDir), { code: 'ENOENT' }); });
  t.diagnostic(JSON.stringify({ manifestHash: runtime.info.manifestHash, phase: 'v1', localSyntheticOnly: true }));
  return runtime;
}
async function http(runtime: Runtime, cookie: string, target = path, body?: unknown, browser = false) {
  const headers: Record<string, string> = { Cookie: cookie };
  if (browser) Object.assign(headers, { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Site': 'same-origin' });
  if (body) Object.assign(headers, { Origin: runtime.info.origin, 'Content-Type': 'application/json', 'X-Finance-App': '1' });
  // Node fetch supplies mode=cors itself; the other two finite metadata headers identify the intended browser-shaped request.
  return fetch(runtime.info.origin + target, { method: body ? 'PUT' : 'GET', headers, ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'manual' });
}
async function initialized(runtime: Runtime, label: Label) {
  const { cookie, handle } = runtime.issueSession(label);
  const accountResponse = await http(runtime, cookie, '/api/v1/account'); assert.equal(accountResponse.status, 200);
  const account = await accountResponse.json() as { accountId: string };
  assert.equal((await runtime.account(label))?.accountId, account.accountId);
  const snapshot = await http(runtime, cookie); assert.equal(snapshot.status, 200); await snapshot.text();
  return { cookie, handle, accountId: account.accountId };
}
const save = (accountId: string, description: string) => ({ expectedAccountId: accountId, baseRevision: 0, mutationId: randomUUID(), reason: 'save', snapshot: { ...emptyState(), transactions: [{ id: randomUUID(), description, amountCents: 1234, type: 'income', date: '2026-10-20', category: 'QA', source: 'manual' }] } });

test('H5 independent: held GET preserves actual bytes/headers; setup A and browser B cannot consume it', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), b = await initialized(runtime, 'B');
  const body = save(a.accountId, 'Synthetic private A'); const committed = await http(runtime, a.cookie, path, body); assert.equal(committed.status, 200); await committed.text();
  const expected = await http(runtime, a.cookie), expectedText = await expected.text();
  const before = await runtime.observe(), barrier = runtime.holdAppResponse('snapshot-read');
  try {
    assert.throws(() => runtime.holdAppResponse('snapshot-read'), /duplicate|active/i);
    await assert.rejects(runtime.reconfigure({ flags }), /barrier|active/i);
    assert.equal(await (await http(runtime, a.cookie)).text(), expectedText);
    const other = await http(runtime, b.cookie, path, undefined, true); assert.equal(other.status, 200); assert.equal((await other.json() as { accountId: string }).accountId, b.accountId);
    const pending = http(runtime, a.cookie, path, undefined, true); await barrier.entered;
    await assert.rejects(runtime.reconfigure({ flags }), /barrier|active/i);
    assert.throws(() => barrier.drop(), /snapshot-write/i);
    assert.equal(runtime.revokeSession(a.handle), true); // Release must not replay/re-authenticate an already completed Worker result.
    barrier.release(); barrier.release(); const released = await pending;
    assert.equal(released.status, expected.status); assert.equal(await released.text(), expectedText);
    for (const name of ['content-type', 'cache-control', 'vary', 'x-content-type-options']) assert.equal(released.headers.get(name), expected.headers.get(name));
    assert.match(released.headers.get('x-correlation-id') ?? '', /^[0-9a-f-]{36}$/i);
    const unauthenticated = await http(runtime, a.cookie); assert.equal(unauthenticated.status, 401); await unauthenticated.text();
    const after = await runtime.observe(); assert.deepEqual(after.financial, before.financial); assert.equal(after.counters.realNetwork, 0);
  } finally { barrier.release(); }
});

test('H5 independent: entered PUT already committed, drop loses only ACK, retry has no second financial effect', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), b = await initialized(runtime, 'B');
  const bBefore = await (await http(runtime, b.cookie)).text(), body = save(a.accountId, 'Synthetic commit before drop');
  const barrier = runtime.holdAppResponse('snapshot-write'); const pending = http(runtime, a.cookie, path, body, true).then(response => ({ response }), error => ({ error }));
  try {
    await barrier.entered; const read = await http(runtime, a.cookie); assert.equal(read.status, 200);
    const actual = await read.json() as { revision: number; snapshot: unknown }; assert.equal(actual.revision, 1); assert.deepEqual(actual.snapshot, body.snapshot);
    const committed = await runtime.observe(); await assert.rejects(runtime.reconfigure({ flags }), /barrier|active/i);
    barrier.drop(); barrier.drop(); barrier.release(); assert.ok('error' in await pending);
    const retry = await http(runtime, a.cookie, path, body); assert.equal(retry.status, 200); assert.equal((await retry.json() as { revision: number }).revision, 1);
    assert.deepEqual((await runtime.observe()).financial, committed.financial);
    assert.equal(await (await http(runtime, b.cookie)).text(), bBefore);
  } finally { barrier.release(); }
});

test('H5 independent: invalid/drop-before-entry cannot gain control; cancel releases armed maintenance', async t => {
  const runtime = await fixture(t); assert.throws(() => runtime.holdAppResponse('arbitrary-route'), /Unknown/i);
  const before = await runtime.observe(), barrier = runtime.holdAppResponse('snapshot-write');
  assert.throws(() => barrier.drop(), /completed real app response/i);
  await assert.rejects(runtime.reconfigure({ flags }), /barrier|active/i);
  barrier.release(); await assert.rejects(barrier.entered, /before entry/i);
  await runtime.reconfigure({ flags }); assert.deepEqual((await runtime.observe()).financial, before.financial);
  assert.deepEqual(await runtime.internalRawIngress(path, { 'OAI-Authenticated-User-ID': 'local_seedy' }), { status: 403, body: 'Private QA runtime' });
});

test('H5 independent: finite armed timeout rejects entry and frees maintenance without financial effects', async t => {
  const runtime = await fixture(t), before = await runtime.observe(), barrier = runtime.holdAppResponse('snapshot-read');
  await assert.rejects(barrier.entered, /finite timeout/i);
  barrier.release(); await runtime.reconfigure({ flags });
  assert.deepEqual((await runtime.observe()).financial, before.financial);
});

test('H5 independent: close cancels armed and entered barriers and removes only its owned runtime', async t => {
  const armed = await fixture(t), gate = armed.holdAppResponse('snapshot-read'); await armed.close();
  await assert.rejects(gate.entered, /cancel/i); assert.throws(() => armed.holdAppResponse('snapshot-read'), /closed/i);
  const entered = await fixture(t), a = await initialized(entered, 'A'), barrier = entered.holdAppResponse('snapshot-read');
  const pending = http(entered, a.cookie, path, undefined, true).then(response => ({ response }), error => ({ error }));
  await barrier.entered; await entered.close(); assert.ok('error' in await pending);
  barrier.release(); assert.throws(() => entered.holdAppResponse('snapshot-write'), /closed/i);
});

// A timeout after app completion is an operational failure, never a fabricated successful financial response.
test('H5 independent: entered timeout returns boundary failure and frees request without a replay', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), before = await runtime.observe();
  const barrier = runtime.holdAppResponse('snapshot-read'), pending = http(runtime, a.cookie, path, undefined, true);
  await barrier.entered; const response = await pending;
  assert.equal(response.status, 500); assert.equal(await response.text(), 'QA boundary failure');
  barrier.release(); await runtime.reconfigure({ flags });
  assert.deepEqual((await runtime.observe()).financial, before.financial);
});
