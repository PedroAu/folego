import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { connect } from 'node:net';
import { lstat, readFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, before, after } from 'node:test';
import { emptyState } from '../src/core.ts';
import { hostedControl } from './helpers/saas-hosted-control.ts';
import type { HostedHello, HostedCounts } from './helpers/saas-hosted-control.ts';

interface Fixture {
  info: HostedHello & { runDir: string; socketPath: string; files: Record<string, string> };
  env: Record<string, string>;
  close(): Promise<void>;
  internalIngress(headers: Record<string, string>): Promise<{ status: number; body: string }>;
  internalRawIngress(path: string, headers?: Record<string, string>): Promise<{ status: number; body: string }>;
  probeWrongRpc(): Promise<{ invalidTokensRejected: number; invalidOriginRejected: boolean }>;
  holdHealthRequest(): { entered: Promise<void>; release(): void };
  probeUnknownOutbound(): Promise<{ status: number; body: string }>;
}
interface ProbeCounts extends HostedCounts {
  counters: HostedCounts['counters'] & { outboundCanaryHits: number };
}
interface IngressFixture extends Fixture {
  issueSession(label: 'A'): { cookie: string };
  observe(): Promise<{
    tables: Record<string, { count: number | null; hash: string | null }>;
    financial: { hash: string };
    authority: { hash: string };
    counters: { requests: number; outboundDenied: number; realNetwork: number; provider: { total: number } };
  }>;
}
type Factory = {
  (options: { port: number; phase: 'legacy' }): Promise<Fixture>;
  (options: { port: number; phase: 'v1'; flags: { read: boolean; write: boolean; shadow: boolean }; bank: 'none'; policy: Record<string, { limit: number; windowMs: number }> }): Promise<IngressFixture>;
};
const PACKAGE = fileURLToPath(new URL('../', import.meta.url));
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// Dedicated mandatory runtime gate outside npm test's *.test.ts glob; explicit invocation runs every case.
  let fixture: Fixture, createFixture: Factory;
  const count = () => hostedControl<ProbeCounts>('counts', fixture.env);
  const base = () => fixture.info.origin;
  const login = async () => {
    const response = await fetch(base() + '/signin-with-chatgpt?return_to=/', { redirect: 'manual' });
    assert.equal(response.status, 302);
    const raw = response.headers.get('set-cookie'); assert.ok(raw);
    assert.match(raw, /HttpOnly/); assert.match(raw, /SameSite=Lax/);
    return raw.split(';')[0];
  };
  const snapshot = async (cookie: string) => {
    const response = await fetch(base() + '/api/cloud/snapshot', { headers: { cookie } });
    assert.equal(response.status, 200); return response.json();
  };
  function rawHttp(path: string, headers: string[]) {
    return new Promise<{ status: number; body: string }>((yes, no) => {
      const req = request({ hostname: '127.0.0.1', port: fixture.info.port, method: 'GET', path, headers }, response => {
        let body = ''; response.setEncoding('utf8'); response.on('data', value => { body += value; });
        response.on('end', () => yes({ status: response.statusCode!, body }));
      });
      req.setTimeout(5000, () => req.destroy(new Error('Independent raw HTTP timeout')));
      req.on('error', no); req.end();
    });
  }
  function rawControl(message: Record<string, unknown>) {
    return new Promise<{ ok: boolean; error?: string }>((yes, no) => {
      const client = connect(fixture.info.socketPath); let data = '';
      client.setTimeout(3000, () => client.destroy(new Error('Independent UDS timeout')));
      client.on('error', no); client.on('connect', () => client.write(JSON.stringify(message) + '\n'));
      client.on('data', chunk => { data += chunk; if (data.length > 32768) client.destroy(new Error('Oversized UDS reply')); });
      client.on('end', () => { try { yes(JSON.parse(data)); } catch (error) { no(error); } });
    });
  }
  before(async () => {
    const helper = new URL('./helpers/saas-hosted-runtime.mjs', import.meta.url).href;
    ({ createHostedFixture: createFixture } = await import(helper) as { createHostedFixture: Factory });
    fixture = await createFixture({ port: 5230, phase: 'legacy' });
  });
  after(async () => {
    if (!fixture) return;
    const info = fixture.info;
    await fixture.close();
    await assert.rejects(access(info.runDir), { code: 'ENOENT' });
    for (const [name, expected] of Object.entries(info.files)) {
      const source = name.startsWith('drizzle/') ? join(PACKAGE, name) : join(PACKAGE, 'dist', name);
      assert.equal(sha(await readFile(source)), expected, `Production artifact changed: ${name}`);
    }
    await assert.rejects(new Promise<void>((yes, no) => {
      const socket = connect(info.port, '127.0.0.1');
      socket.on('connect', () => { socket.destroy(); yes(); }); socket.on('error', no);
    }), { code: 'ECONNREFUSED' });
  });

  test('H0 independent: copied production shell and asset bytes execute via private Worker; official D1 journal is stable', async t => {
    const hello = await hostedControl('hello', fixture.env);
    assert.equal(hello.kind, 'folego-hosted-qa'); assert.equal(hello.ephemeral, true);
    assert.deepEqual(hello.migrations, { count: 3, reapplied: false });
    assert.equal(hello.port, 5230); assert.equal(hello.phase, 'legacy');
    assert.equal((await lstat(fixture.info.runDir)).mode & 0o777, 0o700);
    assert.equal((await lstat(fixture.info.socketPath)).mode & 0o777, 0o600);
    const root = await fetch(base()); assert.equal(root.status, 200);
    assert.match(root.headers.get('content-type') ?? '', /text\/html/);
    assert.match(root.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(sha(new Uint8Array(await root.arrayBuffer())), hello.releaseHashes['/']);
    const asset = Object.keys(hello.releaseHashes).find(name => name.startsWith('/assets/')); assert.ok(asset);
    const response = await fetch(base() + asset); assert.equal(response.status, 200);
    assert.equal(sha(new Uint8Array(await response.arrayBuffer())), hello.releaseHashes[asset]);
    for (const name of ['cloud_current', 'cloud_history', 'cloud_mutations', 'accounts', 'auth_identities', 'account_mutation_protocols', 'migration_ledger', 'rate_limit_buckets']) assert.ok(hello.schema.includes(name));
    t.diagnostic(JSON.stringify({ environment: 'local production Worker + native D1 + synthetic server session', manifestHash: hello.manifestHash, rootHash: hello.releaseHashes['/'], port: hello.port }));
  });

  test('H0 independent: occupied port cannot reuse the existing fixture or replace its control identity', async () => {
    const beforeHello = await hostedControl('hello', fixture.env);
    await assert.rejects(createFixture({ port: 5230, phase: 'legacy' }), { code: 'EADDRINUSE' });
    assert.deepEqual(await hostedControl('hello', fixture.env), beforeHello);
    const health = await fetch(base() + '/api/cloud/health'); assert.equal(health.status, 200); await health.text();
  });

  test('H0 independent: wrong run/hash, unknown command and extra payload cannot control or reset fixture', async () => {
    const beforeRows = (await count()).tables;
    await assert.rejects(hostedControl('resetLegacy', { ...fixture.env, FOLEGO_QA_RUN_ID: randomUUID() }), /mismatch/);
    await assert.rejects(hostedControl('resetLegacy', { ...fixture.env, FOLEGO_QA_MANIFEST_HASH: '0'.repeat(64) }), /mismatch/);
    const envelope = { runId: fixture.info.runId, manifestHash: fixture.info.manifestHash, phase: 'legacy' };
    const unknown = await rawControl({ ...envelope, command: 'executeSQL' });
    assert.equal(unknown.ok, false); assert.match(unknown.error ?? '', /Unknown control command/);
    const arbitraryPath = await rawControl({ ...envelope, command: 'resetLegacy', path: '/not-a-fixture.sqlite' });
    assert.equal(arbitraryPath.ok, false); assert.match(arbitraryPath.error ?? '', /mismatch/);
    assert.deepEqual((await count()).tables, beforeRows);
    const response = await fetch(base() + '/__qa_control/reset', { method: 'POST' });
    assert.equal(response.status, 404); await response.text();
    assert.deepEqual((await count()).tables, beforeRows);
  });

  test('H0 independent: spoofed Host and absolute target are denied; internal ingress cannot bypass stripping', async () => {
    const beforeRows = (await count()).tables;
    assert.equal((await rawHttp('/api/cloud/snapshot', ['Host', 'outside.example.invalid', 'Connection', 'close'])).status, 403);
    assert.equal((await rawHttp('http://outside.example.invalid/api/cloud/snapshot', ['Host', `127.0.0.1:${fixture.info.port}`, 'Connection', 'close'])).status, 403);
    assert.equal((await rawHttp('/api/cloud/snapshot', ['Host', `127.0.0.1:${fixture.info.port}`, 'hOsT', 'outside.example.invalid', 'Connection', 'close'])).status, 403);
    const internal = await fixture.internalIngress({ 'oai-authenticated-user-id': 'forged-victim', 'oai-authenticated-user-email': 'fake@example.invalid' });
    assert.deepEqual(internal, { status: 403, body: 'Private QA runtime' });
    assert.deepEqual((await count()).tables, beforeRows);
  });

  test('H0 independent: principal headers never choose session owner; false, duplicate and revoked cookies fail', async () => {
    const beforeRows = (await count()).tables;
    for (const cookie of ['', 'folego_qa_session=made-up', 'folego_qa_session=x; folego_qa_session=y']) {
      const response = await fetch(base() + '/api/cloud/snapshot', { headers: { cookie, 'OAI-Authenticated-User-ID': 'victim', 'OAI-Authenticated-User-Email': 'victim@example.invalid' } });
      assert.equal(response.status, 401); assert.match(response.headers.get('cache-control') ?? '', /no-store/); await response.text();
    }
    const cookie = await login();
    const raw = await rawHttp('/api/cloud/snapshot', ['Host', `127.0.0.1:${fixture.info.port}`, 'Cookie', cookie, 'OAI-Authenticated-User-ID', 'victim', 'oai-authenticated-user-id', 'second-victim', 'OAI-Authenticated-User-Email', 'victim@example.invalid', 'MF-Route-Override', 'qa-app', 'mF-rOuTe-OvErRiDe', 'qa-ingress-denied', 'MF-Original-URL', 'http://outside.example.invalid/api/v1/account', 'X-Folego-QA-Token', 'forged', 'x-folego-qa-token', 'second-forged', 'Connection', 'close']);
    assert.equal(raw.status, 200); assert.equal(JSON.parse(raw.body).userId, 'local_seedy');
    const duplicate = await fetch(base() + '/api/cloud/snapshot', { headers: { cookie: `${cookie}; ${cookie}` } });
    assert.equal(duplicate.status, 401); await duplicate.text();
    const outboundRedirect = await fetch(base() + '/signin-with-chatgpt?return_to=%2F%2Foutside.example.invalid', { redirect: 'manual' });
    assert.equal(outboundRedirect.status, 302); assert.equal(outboundRedirect.headers.get('location'), '/');
    const forgedLogin = await fetch(base() + '/signin-with-chatgpt', { headers: { Origin: 'https://outside.example.invalid' }, redirect: 'manual' });
    assert.equal(forgedLogin.status, 403); assert.equal(forgedLogin.headers.get('set-cookie'), null);
    const signout = await fetch(base() + '/signout-with-chatgpt', { headers: { cookie }, redirect: 'manual' });
    assert.equal(signout.status, 302);
    const revoked = await fetch(base() + '/api/cloud/snapshot', { headers: { cookie } }); assert.equal(revoked.status, 401); await revoked.text();
    assert.deepEqual((await count()).tables, beforeRows);
  });

  test('H0 independent: active real HTTP request deterministically blocks reset without database effects', async () => {
    const beforeRows = (await count()).tables;
    const barrier = fixture.holdHealthRequest();
    const response = fetch(base() + '/api/cloud/health');
    try {
      await barrier.entered; assert.equal((await count()).active, 1);
      await assert.rejects(hostedControl('resetLegacy', fixture.env), /Active request prevents reset/);
      assert.deepEqual((await count()).tables, beforeRows);
    } finally { barrier.release(); }
    const health = await response; assert.equal(health.status, 200); await health.text();
  });

  test('H0 independent: unknown outbound attempt is actually denied before reaching local canary', async () => {
    const beforeCounters = (await count()).counters;
    const response = await fixture.probeUnknownOutbound();
    assert.deepEqual(response, { status: 403, body: 'QA outbound denied' });
    const afterCounters = (await count()).counters;
    assert.equal(afterCounters.outboundDenied, beforeCounters.outboundDenied + 1);
    assert.equal(afterCounters.outboundCanaryHits, 0); assert.equal(afterCounters.realNetwork, 0);
    assert.equal(afterCounters.requests, beforeCounters.requests);
  });

  test('H0 independent: raw wrapper and invalid RPC reject before touching initialized financial or authority state', async t => {
    const isolated = await createFixture({ port: 5232, phase: 'v1', flags: { read: true, write: true, shadow: true }, bank: 'none', policy: Object.fromEntries(['admission', 'health', 'auth', 'read', 'mutation', 'restore'].map(key => [key, { limit: 10000, windowMs: 4_000_000_000_000 }])) });
    t.after(async () => { await isolated.close(); await assert.rejects(access(isolated.info.runDir), { code: 'ENOENT' }); });
    const session = isolated.issueSession('A');
    const account = await fetch(isolated.info.origin + '/api/v1/account', { headers: { Cookie: session.cookie } });
    assert.equal(account.status, 200);
    const { accountId } = await account.json() as { accountId: string };
    const saved = await fetch(isolated.info.origin + '/api/v1/finance/snapshot', { method: 'PUT', headers: { Cookie: session.cookie, Origin: isolated.info.origin, 'X-Finance-App': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedAccountId: accountId, baseRevision: 0, mutationId: randomUUID(), snapshot: emptyState(), reason: 'save' }) });
    assert.equal(saved.status, 200); await saved.text();
    const beforeState = await isolated.observe();
    assert.equal(beforeState.tables.accounts.count, 1); assert.equal(beforeState.tables.account_current.count, 1);
    const unchanged = async () => {
      const observed = await isolated.observe();
      assert.deepEqual(observed.tables, beforeState.tables);
      assert.deepEqual(observed.financial, beforeState.financial); assert.deepEqual(observed.authority, beforeState.authority);
      assert.equal(observed.counters.requests, beforeState.counters.requests);
      assert.equal(observed.counters.outboundDenied, 0); assert.equal(observed.counters.realNetwork, 0); assert.equal(observed.counters.provider.total, 0);
    };
    const variants: Record<string, string>[] = [
      {},
      { 'MF-Route-Override': 'qa-app' },
      { 'MF-Original-URL': isolated.info.origin + '/api/v1/account' },
      { 'mF-rOuTe-OvErRiDe': 'qa-app', 'mF-oRiGiNaL-uRl': isolated.info.origin + '/api/v1/account', 'OAI-Authenticated-User-ID': 'forged-victim', 'OAI-Authenticated-User-Email': 'victim@example.invalid', 'X-Forwarded-For': '198.51.100.1', 'X-Folego-QA-Token': 'forged' },
    ];
    let rejected = 0;
    for (const path of ['/', '/api/v1/account', '/api/v1/finance/snapshot']) for (const headers of variants) {
      // Defensive assertion only: never parse or extract raw success bodies.
      assert.deepEqual(await isolated.internalRawIngress(path, headers), { status: 403, body: 'Private QA runtime' });
      await unchanged(); rejected++;
    }
    assert.deepEqual(await isolated.probeWrongRpc(), { invalidTokensRejected: 2, invalidOriginRejected: true });
    await unchanged();
    t.diagnostic(JSON.stringify({ rawRejected: rejected, invalidTokensRejected: 2, invalidOriginRejected: true, financialHash: beforeState.financial.hash, authorityHash: beforeState.authority.hash, realNetwork: 0, providerCalls: 0 }));
  });

  test('H1 minimal independent: authenticated legacy adapter writes native D1; v1 off and unconfigured bank are honest; private reset revokes session', async () => {
    const cookie = await login();
    const before = await snapshot(cookie); assert.equal(before.revision, 0); assert.equal(before.userId, 'local_seedy');
    const state = emptyState();
    const save = await fetch(base() + '/api/cloud/snapshot', { method: 'PUT', headers: { cookie, Origin: base(), 'X-Finance-App': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedUserId: 'local_seedy', baseRevision: 0, mutationId: randomUUID(), snapshot: state, reason: 'save' }) });
    assert.equal(save.status, 200); const accepted = await save.json(); assert.equal(accepted.revision, 1); assert.deepEqual(accepted.snapshot, state);
    assert.deepEqual(await snapshot(cookie), accepted);
    const rows = (await count()).tables;
    assert.equal(rows.cloud_current, 1); assert.equal(rows.cloud_history, 1); assert.equal(rows.cloud_mutations, 1);
    assert.equal(rows.accounts, 0); assert.equal(rows.auth_identities, 0); assert.equal(rows.account_current, 0);
    const capabilities = await fetch(base() + '/api/capabilities', { headers: { cookie } });
    assert.equal(capabilities.status, 200); assert.deepEqual(await capabilities.json(), { version: 1, financeApi: 'legacy' });
    const v1 = await fetch(base() + '/api/v1/finance/snapshot', { headers: { cookie } });
    assert.equal(v1.status, 503); assert.equal((await v1.json()).error.code, 'SAAS_DISABLED');
    const bank = await fetch(base() + '/api/bank/status', { headers: { cookie } });
    assert.equal(bank.status, 200); const status = await bank.json(); assert.equal(status.configured, false); assert.deepEqual(status.connections, []);
    const afterReads = (await count()).tables;
    for (const [table, value] of Object.entries(rows)) if (table !== 'rate_limit_buckets') assert.equal(afterReads[table], value, table);
    // The real v1 adapter records global admission before returning SAAS_DISABLED.
    assert.equal(afterReads.rate_limit_buckets, rows.rate_limit_buckets + 1);
    const reset = await hostedControl<{ tables: Record<string, number>; migrations: HostedHello['migrations'] }>('resetLegacy', fixture.env);
    assert.ok(Object.values(reset.tables).every(value => value === 0)); assert.deepEqual(reset.migrations, { count: 3, reapplied: false });
    const revoked = await fetch(base() + '/api/cloud/snapshot', { headers: { cookie } }); assert.equal(revoked.status, 401); await revoked.text();
    assert.equal((await count()).counters.realNetwork, 0);
  });
