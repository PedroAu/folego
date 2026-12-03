import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { LocalCloudDatabase, applyLocalCloudMigrations } from '../src/cloud-cli.ts';
import { runSaasCli } from '../src/saas-cli.ts';
import { emptyState } from '../src/core.ts';
import { resolveAccount, findAccount } from '../server/saas/identity.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import type { SaasApiContext } from '../server/saas/api.ts';
import { migrationPreflight, migrateLegacy, verifyMigration, rollbackMigration } from '../server/saas/migration.ts';
import { createSaasObservability, correlationId, emitApiEvent, emitObservation, observeOperation } from '../server/saas/observability.ts';
import type { ApiEvent, Observation, StructuredObservation } from '../server/saas/observability.ts';
import { SaasError, UUID } from '../server/saas/types.ts';

function capture() {
  const lines: string[] = [];
  const observer = createSaasObservability(line => { lines.push(line); });
  const context = { observer, correlationId: randomUUID() };
  return { observer, context, lines, events: () => lines.map(line => JSON.parse(line) as StructuredObservation) };
}
const sample: Observation = { event: 'http', stage: 'http', outcome: 'failed', route: 'snapshot', status: 409, code: 'REVISION_CONFLICT', durationMs: 5 };
const identity = { provider: 'chatgpt-sites', subject: 'SUBJECT_PRIVATE_SENTINEL', email: 'EMAIL_PRIVATE_SENTINEL@fixture.invalid' };
const flags = { readEnabled: true, writeEnabled: true, shadowWriteEnabled: false };
function request(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://observability.fixture/api/v1/${path}`, { method, headers: {
    ...(body ? { Origin: 'https://observability.fixture', 'X-Finance-App': '1', 'Content-Type': 'application/json' } : {}), ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
async function database() { const db = new LocalCloudDatabase(); await applyLocalCloudMigrations(db); return db; }

test('server correlation never trusts even UUID-looking client headers', () => {
  for (const supplied of ['HEADER_PRIVATE_SENTINEL', randomUUID()]) {
    const result = correlationId(request('account', 'GET', undefined, { 'X-Correlation-Id': supplied }));
    assert.match(result, UUID); assert.notEqual(result, supplied);
  }
});

test('allowlisted NDJSON redacts extra fields, arbitrary routes/stages/codes and invalid internal IDs', async () => {
  const f = capture();
  const unsafe = { ...sample, correlationId: 'CORRELATION_PRIVATE_SENTINEL', route: 'ROUTE_PRIVATE_SENTINEL',
    stage: 'STAGE_PRIVATE_SENTINEL', code: 'CODE_PRIVATE_SENTINEL', payload: { snapshot: 'PAYLOAD_PRIVATE_SENTINEL' },
    email: identity.email, subject: identity.subject, token: 'TOKEN_PRIVATE_SENTINEL', durationMs: NaN };
  await f.observer.record(unsafe as unknown as Observation, { accountId: 'ACCOUNT_PRIVATE_SENTINEL', identityId: identity.subject });
  const output = f.events()[0];
  assert.equal(f.lines.join('').includes('PRIVATE_SENTINEL'), false);
  assert.deepEqual(Object.keys(output).sort(), ['code', 'correlationId', 'durationMs', 'event', 'metrics', 'outcome', 'route', 'stage', 'status', 'version']);
  assert.equal(output.code, 'UNEXPECTED_ERROR'); assert.equal(output.route, 'unknown'); assert.equal(output.stage, 'run');
  assert.equal(output.durationMs, 0); assert.match(output.correlationId!, UUID);
  assert.equal(output.version, 'saas-01'); assert.equal(output.metrics.count, 1);
});

test('HMAC pseudonyms correlate within an observer, separate ID kinds and rotate between observers', async () => {
  const a = capture(), b = capture(), accountId = randomUUID(), identityId = randomUUID();
  await a.observer.record(sample, { accountId, identityId });
  await a.observer.record(sample, { accountId, identityId });
  await a.observer.record(sample, { accountId, identityId: accountId });
  await b.observer.record(sample, { accountId, identityId });
  const [first, second, separated] = a.events();
  assert.match(first.accountRef!, /^account:[a-f\d]{64}$/); assert.match(first.identityRef!, /^identity:[a-f\d]{64}$/);
  assert.equal(first.accountRef, second.accountRef); assert.equal(first.identityRef, second.identityRef);
  assert.notEqual(first.accountRef!.split(':')[1], separated.identityRef!.split(':')[1]);
  assert.notEqual(first.accountRef, b.events()[0].accountRef);
  for (const secret of [accountId, identityId]) assert.equal(a.lines.join('').includes(secret), false);
});

test('counter series aggregate durations without identity/correlation dimensions, reject mutation and stay bounded', async () => {
  const f = capture();
  for (const durationMs of [-1, 5, Infinity, 10]) await f.observer.record({ ...sample, durationMs, correlationId: randomUUID() }, { accountId: randomUUID() });
  assert.equal(f.observer.metrics().length, 1);
  assert.deepEqual(f.observer.metrics()[0], { event: 'http', stage: 'http', route: 'snapshot', outcome: 'failed', status: 409,
    code: 'REVISION_CONFLICT', count: 4, durationTotalMs: 15, durationMaxMs: 10 });
  f.observer.metrics()[0].count = 999;
  assert.equal(f.observer.metrics()[0].count, 4);
  assert.equal(f.events()[3].metrics.count, 4);
  const stages = ['http','resolve','provision','preflight','migrate','verify','rollback','fenced','copied','verified','rollback-fenced','reconcile','run'] as const;
  const routes = ['account','snapshot','history','restore','health','unknown'] as const;
  for (const stage of stages) for (const route of routes) for (const status of [200,400,401,403,404,405,409,413,415,429,503]) {
    await f.observer.record({ ...sample, stage, route, status });
  }
  assert.ok(f.observer.metrics().length <= 513);
  assert.equal(f.observer.metrics().reduce((total, value) => total + value.count, 0), 4 + stages.length * routes.length * 11);
  assert.ok(f.observer.metrics().some(value => value.event === 'overflow'));
  assert.equal(f.events().at(-1)?.metrics.overflow, true);
});

test('sync, rejected async and hanging sinks cannot reject or stall an accepted operation', { timeout: 2000 }, async () => {
  for (const sink of [() => { throw Error('SINK_PRIVATE_SENTINEL'); }, async () => { throw Error('SINK_PRIVATE_SENTINEL'); }, () => new Promise<void>(() => {})]) {
    const observer = createSaasObservability(sink);
    assert.equal(await observeOperation({ observer }, { event: 'migration', stage: 'migrate' }, undefined, async () => 'accepted'), 'accepted');
    assert.equal(observer.metrics()[0].count, 1);
  }
  const custom = { record: async () => { throw Error('BROKEN_OBSERVER'); }, metrics: () => [] };
  assert.equal(await observeOperation({ observer: custom }, { event: 'identity', stage: 'resolve' }, undefined, async () => 'accepted'), 'accepted');
  const original = new SaasError(409, 'CODE_PRIVATE_SENTINEL', 'ERROR_PRIVATE_SENTINEL');
  const f = capture();
  await assert.rejects(observeOperation(f.context, { event: 'migration', stage: 'verify' }, undefined, async () => { throw original; }), error => error === original);
  assert.equal(f.events()[0].status, 409); assert.equal(f.events()[0].code, 'UNEXPECTED_ERROR');
  assert.equal(f.lines.join('').includes('PRIVATE_SENTINEL'), false);
});

test('legacy API callback also rejects arbitrary code, drops fields and consumes async rejection', async () => {
  const received: ApiEvent[] = [];
  const input = { correlationId: randomUUID(), route: 'account' as const, status: 401, durationMs: -1,
    code: 'TOKEN_PRIVATE_SENTINEL', version: 'saas-01' as const, payload: 'PAYLOAD_PRIVATE_SENTINEL' };
  emitApiEvent(event => { received.push(event); }, input);
  emitApiEvent(async () => { throw Error('async sink'); }, input);
  await Promise.resolve();
  assert.equal(received[0].code, 'UNEXPECTED_ERROR'); assert.equal(received[0].durationMs, 0);
  assert.equal(JSON.stringify(received).includes('PRIVATE_SENTINEL'), false);
  await emitObservation({ observer: { record: () => { throw Error('sync trap'); }, metrics: () => [] } }, sample);
});

test('actual account provision/resolution and refusal emit scoped pseudonyms and closed codes', async () => {
  const db = await database(), f = capture();
  try {
    const account = await resolveAccount(db, identity, { allowProvision: true, observability: f.context });
    assert.equal((await findAccount(db, identity, f.context))?.accountId, account.accountId);
    assert.deepEqual(f.events().map(event => event.stage), ['provision', 'resolve', 'resolve']);
    assert.equal(f.observer.metrics().find(metric => metric.stage === 'resolve')?.count, 2);
    assert.equal(f.events()[0].accountRef, f.events()[2].accountRef);
    await assert.rejects(resolveAccount(db, null, { allowProvision: true, observability: f.context }));
    db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(account.accountId);
    await assert.rejects(findAccount(db, identity, f.context));
    assert.deepEqual(f.events().slice(-2).map(event => [event.status, event.code]), [[401, 'AUTH_REQUIRED'], [403, 'ACCOUNT_FORBIDDEN']]);
    assert.equal(f.lines.join('').includes('PRIVATE_SENTINEL'), false);
    for (const id of [account.accountId, account.identityId]) assert.equal(f.lines.join('').includes(id), false);
  } finally { db.close(); }
});

test('actual HTTP 401/403/409/429/503 and accepted write are counted and redacted', async () => {
  const db = await database(), f = capture();
  try {
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const context: SaasApiContext = { db, flags, limiter: { consume: async () => ({ allowed: true }) },
      identityProvider: { verify: async () => identity }, observability: f.context };
    const body = { expectedAccountId: account.accountId, baseRevision: 0, mutationId: randomUUID(), reason: 'save', snapshot: emptyState() };
    const cases: [Request, SaasApiContext, number][] = [
      [request('account', 'GET', undefined, { 'X-Correlation-Id': 'HEADER_PRIVATE_SENTINEL' }), { ...context, identityProvider: { verify: async () => null } }, 401],
      [request('finance/snapshot', 'PUT', body, { Origin: 'https://evil.fixture' }), context, 403],
      [request('finance/snapshot', 'PUT', { ...body, expectedAccountId: randomUUID() }), context, 409],
      [request('account'), { ...context, limiter: { consume: async () => ({ allowed: false, retryAfterSeconds: 1 }) } }, 429],
      [request('account'), { ...context, identityProvider: { verify: async () => { throw Error('PROVIDER_PRIVATE_SENTINEL'); } } }, 503],
    ];
    for (const [req, config, status] of cases) {
      const result = await handleSaasRequest(req, config);
      assert.equal(result.status, status); assert.match(result.headers.get('X-Correlation-Id')!, UUID);
      const http = f.events().filter(event => event.event === 'http').at(-1)!;
      assert.equal(http.correlationId, result.headers.get('X-Correlation-Id')); assert.equal(http.status, status);
    }
    assert.deepEqual(f.observer.metrics().filter(metric => metric.event === 'http').map(metric => metric.status).sort(), [401,403,409,429,503]);
    const broken = createSaasObservability(async () => { throw Error('SINK_PRIVATE_SENTINEL'); });
    assert.equal((await handleSaasRequest(request('finance/snapshot', 'PUT', body), { ...context, observability: { observer: broken } })).status, 200);
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM account_mutations').get()?.n, 1);
    assert.equal(f.lines.join('').includes('PRIVATE_SENTINEL'), false);
    for (const id of [account.accountId, account.identityId, body.mutationId]) assert.equal(f.lines.join('').includes(id), false);
  } finally { db.close(); }
});

test('actual migration stages, verify, rollback and refusal produce events without audit/payload', async () => {
  const db = await database(), f = capture();
  try {
    const account = await resolveAccount(db, identity, { allowProvision: true });
    const manifest = await migrationPreflight(db, identity, account, f.context);
    await migrateLegacy(db, identity, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true }, { observability: f.context });
    await verifyMigration(db, identity, account, f.context);
    await rollbackMigration(db, identity, account, { operator: 'OPERATOR_PRIVATE_SENTINEL', reason: 'REASON_PRIVATE_SENTINEL', correlationId: randomUUID() }, { observability: f.context });
    const stages = f.events().map(event => event.stage);
    for (const expected of ['preflight', 'migrate', 'verify', 'rollback', 'fenced', 'copied', 'verified', 'rollback-fenced']) assert.ok(stages.includes(expected as Observation['stage']), expected);
    // A separate identity has no matching ledger and emits the real verification refusal.
    const other = await resolveAccount(db, { ...identity, subject: 'SECOND_PRIVATE_SENTINEL' }, { allowProvision: true });
    await assert.rejects(verifyMigration(db, { ...identity, subject: 'SECOND_PRIVATE_SENTINEL' }, other, f.context));
    assert.equal(f.events().at(-1)?.code, 'MIGRATION_NOT_VERIFIED');
    assert.equal(f.lines.join('').includes('PRIVATE_SENTINEL'), false);
    assert.equal(f.lines.join('').includes(manifest.hash), false);
    assert.equal(f.lines.join('').includes(account.accountId), false);
  } finally { db.close(); }
});

test('CLI executable emits operational stderr NDJSON while stdout remains one JSON value', () => {
  const result = spawnSync(process.execPath, ['src/saas-cli.ts', 'help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim().split('\n').length, 1);
  assert.ok(JSON.parse(result.stdout).commands.includes('migrate'));
  const events = result.stderr.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line) as StructuredObservation);
  assert.equal(events.length, 1); assert.equal(events[0].event, 'cli'); assert.equal(events[0].status, 200);
  assert.equal(events[0].metrics.count, 1);
});

test('injected CLI observer failure preserves the successful machine-readable result', async () => {
  const result = await runSaasCli(['help'], { observer: { record: async () => { throw Error('LOGGER_FAILURE'); }, metrics: () => [] } });
  assert.equal(result.exitCode, 0); assert.ok(Array.isArray(result.output.commands));
});
