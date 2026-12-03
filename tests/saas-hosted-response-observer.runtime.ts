import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access } from 'node:fs/promises';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

type Label = 'A' | 'B';
type Entry = { sequence: number; accountLabel: Label | null; status: number; bytes: number; sha256: string };
type BankResponses = { total: number; responses: Entry[] };
type Observation = { financial: { hash: string; tables: Record<string, { count: number; hash: string }> }; counters: { realNetwork: number; outboundDenied: number } };
interface Runtime {
  info: { origin: string; runDir: string; manifestHash: string };
  close(): Promise<void>;
  issueSession(label: Label): { cookie: string; handle: string };
  revokeSession(handle: string): boolean;
  account(label: Label): Promise<{ accountId: string } | null>;
  observe(): Promise<Observation>;
  observeBankResponses(): BankResponses;
  setAccountStatus(label: Label, status: 'suspended'): Promise<void>;
  holdProvider(stage: 'transactions:final'): { entered: Promise<void>; release(): void };
}
const helperUrl = new URL('./helpers/saas-hosted-runtime.mjs', import.meta.url).href;
const { createHostedFixture } = await import(helperUrl) as { createHostedFixture(options: unknown): Promise<Runtime> };
const flags = { read: true, write: true, shadow: true };
const policy = Object.fromEntries(['admission', 'health', 'auth', 'read', 'mutation', 'restore'].map(key => [key, { limit: 10000, windowMs: 4_000_000_000_000 }]));
const bankPath = '/api/bank/sync', itemId = '11111111-1111-4111-8111-111111111111';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function fixture(t: TestContext) {
  const runtime = await createHostedFixture({ phase: 'v1', port: 5242, flags, policy, bank: 'fixture-a' });
  assert.equal(runtime.info.manifestHash, 'b43c80cc735d67ce1bdc7a806b450d8db36b0e8fc935152eb7f9b20633e2a338');
  t.after(async () => { await runtime.close(); await assert.rejects(access(runtime.info.runDir), { code: 'ENOENT' }); });
  return runtime;
}
async function http(runtime: Runtime, cookie: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  return fetch(runtime.info.origin + path, { method: body === undefined ? 'GET' : 'POST', headers: { Cookie: cookie, Origin: runtime.info.origin, 'X-Finance-App': '1', 'Content-Type': 'application/json', ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'manual' });
}
async function initialized(runtime: Runtime, label: Label) {
  const session = runtime.issueSession(label), response = await http(runtime, session.cookie, '/api/v1/account'); assert.equal(response.status, 200);
  const { accountId } = await response.json() as { accountId: string }; assert.equal((await runtime.account(label))?.accountId, accountId);
  const snapshot = await http(runtime, session.cookie, '/api/v1/finance/snapshot'); assert.equal(snapshot.status, 200); await snapshot.text();
  return { ...session, accountId };
}
const body = (accountId: string) => ({ itemId, expectedAccountId: accountId, expectedUserId: 'local_seedy' });
function exactRecord(record: Entry, expected: Entry) {
  assert.deepEqual(Object.keys(record).sort(), ['accountLabel', 'bytes', 'sequence', 'sha256', 'status']); assert.deepEqual(record, expected);
}

test('bank response observer: hashes identical real successful bytes, stays read-only and ignores GET endpoints', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A');
  assert.deepEqual(runtime.observeBankResponses(), { total: 0, responses: [] });
  const status = await http(runtime, a.cookie, '/api/bank/status'); assert.equal(status.status, 200); await status.text();
  assert.deepEqual(runtime.observeBankResponses(), { total: 0, responses: [] });
  const before = await runtime.observe(), response = await http(runtime, a.cookie, bankPath, body(a.accountId)); assert.equal(response.status, 200);
  const bytes = new Uint8Array(await response.arrayBuffer()), payload = JSON.parse(Buffer.from(bytes).toString('utf8')) as { accountId: string; transactions: unknown[] };
  assert.equal(payload.accountId, a.accountId); assert.equal(payload.transactions.length, 1);
  const records = runtime.observeBankResponses(); assert.equal(records.total, 1); assert.equal(records.responses.length, 1);
  exactRecord(records.responses[0], { sequence: 1, accountLabel: 'A', status: 200, bytes: bytes.byteLength, sha256: sha(bytes) });
  assert.deepEqual(runtime.observeBankResponses(), records);
  assert.deepEqual((await runtime.observe()).financial, before.financial); assert.equal((await runtime.observe()).counters.realNetwork, 0);
});

test('bank response observer: B cannot forge captured A label; anonymous requests remain anonymous', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), b = await initialized(runtime, 'B');
  const response = await http(runtime, b.cookie, bankPath, body(a.accountId), { 'OAI-Authenticated-User-ID': 'local_seedy', 'X-Folego-QA-User': 'A' });
  assert.equal(response.status, 403); const bytes = new Uint8Array(await response.arrayBuffer());
  exactRecord(runtime.observeBankResponses().responses[0], { sequence: 1, accountLabel: 'B', status: 403, bytes: bytes.byteLength, sha256: sha(bytes) });
  const anonymous = await http(runtime, '', bankPath, body(a.accountId), { 'OAI-Authenticated-User-ID': 'local_seedy' });
  assert.equal(anonymous.status, 401); const anonBytes = new Uint8Array(await anonymous.arrayBuffer());
  const observed = runtime.observeBankResponses(); assert.equal(observed.total, 2);
  exactRecord(observed.responses[1], { sequence: 2, accountLabel: null, status: 401, bytes: anonBytes.byteLength, sha256: sha(anonBytes) });
});

test('bank response observer: final-page suspension hashes exact sanitized 403 from same request, retaining captured session label', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), before = await runtime.observe();
  const barrier = runtime.holdProvider('transactions:final'), pending = http(runtime, a.cookie, bankPath, body(a.accountId));
  try {
    await barrier.entered; assert.equal(runtime.revokeSession(a.handle), true); await runtime.setAccountStatus('A', 'suspended'); barrier.release();
    const response = await pending; assert.equal(response.status, 403); const actual = new Uint8Array(await response.arrayBuffer());
    // Independent literal from the frozen personal-bank error contract; no response bytes/status supplied by the observer.
    const expected = Buffer.from('{"message":"Esta conta não permite a consulta bancária."}', 'utf8'); assert.equal(expected.byteLength, 59); assert.deepEqual(Buffer.from(actual), expected);
    const observed = runtime.observeBankResponses(); assert.equal(observed.total, 1); assert.equal(observed.responses.length, 1);
    exactRecord(observed.responses[0], { sequence: 1, accountLabel: 'A', status: 403, bytes: 59, sha256: sha(expected) });
    assert.deepEqual((await runtime.observe()).financial, before.financial);
  } finally { barrier.release(); }
});

test('bank response observer: ring16 clones cannot mutate retained evidence; total/sequence expose overflow', async t => {
  const runtime = await fixture(t), a = await initialized(runtime, 'A'), before = await runtime.observe();
  for (let sequence = 1; sequence <= 18; sequence++) {
    const response = await http(runtime, a.cookie, bankPath, { ...body(a.accountId), expectedUserId: 'not-the-owner' }); assert.equal(response.status, 409);
    const bytes = new Uint8Array(await response.arrayBuffer()), observed = runtime.observeBankResponses();
    assert.equal(observed.total, sequence); assert.equal(observed.responses.length, Math.min(sequence, 16));
    exactRecord(observed.responses.at(-1)!, { sequence, accountLabel: 'A', status: 409, bytes: bytes.byteLength, sha256: sha(bytes) });
  }
  const expected = runtime.observeBankResponses(); assert.deepEqual(expected.responses.map(value => value.sequence), Array.from({ length: 16 }, (_, i) => i + 3));
  const copy = runtime.observeBankResponses(); copy.total = -1; copy.responses[0].accountLabel = 'B'; copy.responses[0].sha256 = 'mutated'; copy.responses.pop();
  assert.deepEqual(runtime.observeBankResponses(), expected);
  assert.deepEqual((await runtime.observe()).financial, before.financial); assert.equal((await runtime.observe()).counters.realNetwork, 0);
});
