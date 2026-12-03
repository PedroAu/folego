import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// This QA boundary supplies the complete finite contract for the plain-ESM fixture.
// @ts-expect-error The checkpoint deliberately owns no declaration file outside its scope.
import { createWorkerSinkFixture as createUntypedFixture } from './helpers/saas-worker-sink-attempt3-fixture.mjs';

const ATTEMPT_ID = 'attempt-3';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REF = /^(account|identity):[0-9a-f]{64}$/;
const OBSERVATION_KEYS = new Set(['event', 'stage', 'outcome', 'status', 'durationMs', 'correlationId', 'route', 'code', 'version', 'accountRef', 'identityRef', 'metrics']);
const REQUIRED_OBSERVATION_KEYS = ['event', 'stage', 'outcome', 'status', 'durationMs', 'correlationId', 'route', 'version', 'metrics'];
const METRIC_KEYS = new Set(['count', 'durationTotalMs', 'durationMaxMs', 'overflow']);
const REQUIRED_METRIC_KEYS = ['count', 'durationTotalMs', 'durationMaxMs'];
const EVENTS = new Set(['http', 'identity', 'migration', 'shadow', 'cli']);
const STAGES = new Set(['http', 'resolve', 'provision', 'preflight', 'migrate', 'verify', 'rollback', 'fenced', 'copied', 'verified', 'rollback-fenced', 'reconcile', 'run']);
const ROUTES = new Set(['account', 'snapshot', 'history', 'restore', 'health', 'unknown']);
const OUTCOMES = new Set(['completed', 'failed', 'progress']);
const STATUSES = new Set([200, 400, 401, 403, 404, 405, 409, 413, 415, 429, 503]);
const CODES = new Set([
  'AUTH_REQUIRED', 'ACCOUNT_FORBIDDEN', 'PROVISION_FORBIDDEN', 'IDENTITY_UNAVAILABLE', 'STORAGE_UNAVAILABLE',
  'METHOD_NOT_ALLOWED', 'RESOURCE_NOT_FOUND', 'OWNERSHIP_SELECTOR_FORBIDDEN', 'CSRF_INVALID', 'ORIGIN_FORBIDDEN',
  'CONTENT_TYPE_INVALID', 'INVALID_LENGTH', 'INVALID_BODY', 'PAYLOAD_TOO_LARGE', 'INVALID_FIELDS', 'INVALID_REASON',
  'INVALID_REVISION', 'INVALID_SNAPSHOT', 'INVALID_UUID', 'INVALID_IDENTITY_PRECONDITION', 'HISTORY_NOT_FOUND',
  'ACCOUNT_CHANGED', 'IDEMPOTENCY_CONFLICT', 'MUTATION_RESULT_PRUNED', 'REVISION_CONFLICT', 'FLAGS_INVALID',
  'SAAS_DISABLED', 'SAAS_WRITE_DISABLED', 'SHADOW_UNAVAILABLE', 'SHADOW_DIVERGED', 'SHADOW_WRITE_FAILED',
  'RATE_LIMITED', 'RATE_LIMIT_UNAVAILABLE', 'MIGRATION_ACCOUNT_INVALID', 'MIGRATION_PROVIDER_INVALID',
  'MIGRATION_BUSY', 'MIGRATION_CONFIRMATION_REQUIRED', 'MIGRATION_DIVERGED', 'MIGRATION_LEDGER_INVALID',
  'MIGRATION_MANIFEST_CHANGED', 'MIGRATION_NOT_VERIFIED', 'MIGRATION_TARGET_OCCUPIED', 'ROLLBACK_BLOCKED',
  'ROLLBACK_REPLAY_UNPROVEN', 'ROLLBACK_AUDIT_REQUIRED', 'INTEGRITY_INVALID', 'MIGRATION_BINDING_INVALID',
  'MIGRATION_COPY_FAILED', 'MIGRATION_DATA_INVALID', 'SCHEMA_UNAVAILABLE', 'CLI_ARGUMENT_INVALID',
  'CLI_IDENTITY_INVALID', 'CLI_SYNTHETIC_REQUIRED', 'CLI_ACCOUNT_MISSING', 'CLI_PATH_INVALID', 'CLI_UNAVAILABLE',
  'UNEXPECTED_ERROR',
]);
const CHANNEL_STDOUT = JSON.stringify({ qa: 'sink-channel', channel: 'stdout', version: 1 });
const CHANNEL_STDERR = JSON.stringify({ qa: 'sink-channel', channel: 'stderr', version: 1 });
const PREFLIGHT_DEADLINE_MS = 20_000;
const WORKLOAD_DEADLINE_MS = 90_000;
const CLEANUP_RESERVE_MS = 15_000;
const RESULT_WRITE_RESERVE_MS = 5_000;
const CHILD_CUTOFF_MS = 110_000;
const EXTERNAL_FINALIZATION_MS = 20_000;
const RUNNER_MAXIMUM_MS = 150_000;
const PHASE_MAX_MESSAGES = 16;
const PHASE_MAX_BYTES = 64 * 1024;

type Observation = Record<string, unknown> & { metrics: Record<string, unknown> };
type Reply = { status: number; headers: Record<string, string>; body: Record<string, unknown>; responseBytes: number };
type DispatchOptions = { method?: string; path?: string; headers?: string[][]; body?: unknown };
type Capture = { timestamp: unknown; level: string; message: string; messageBytes: number };
type Budgets = {
  global: { messages: number; bytes: number; maximumMessages: number; maximumBytes: number };
  message: { maximumBytes: number; maximumObservedBytes: number };
  response: { maximumBytes: number };
  overflow: { globalMessages: boolean; globalBytes: boolean; messageBytes: boolean };
};
type Cleanup = { closed: boolean; disposed: boolean; removed: boolean };
type Fixture = {
  dispatch(options: DispatchOptions): Promise<Reply>;
  drain(): Promise<string>;
  channelCanaries(): Promise<void>;
  egressCanary(): Promise<void>;
  suspendAccount(accountId: string): Promise<void>;
  setRateLimited(): Promise<void>;
  removeStorage(): Promise<void>;
  captures(): Capture[];
  budgets(): Budgets;
  egress(): { attempts: number; denied: number; canary: number };
  runtimeDescriptor(): Record<string, unknown>;
  close(): Promise<Cleanup>;
};
type RequestEvidence = { reply: Reply; observations: Observation[]; http: Observation; epoch: number };
type RetainedResponse = { status: number; headers: Record<string, string>; body: Record<string, unknown> };
type RuntimeResult = Record<string, unknown> & { status: string; oracles: Record<string, unknown>[]; cleanup: Cleanup };
type IpcStage = 'PREFLIGHT_HASH' | 'BOOT_COPY' | 'BOOT_CONFIG' | 'BOOT_MINIFLARE' | 'BOOT_DB' | 'BOOT_MIGRATE'
  | 'SINK_01_CANARY' | 'EGRESS_CANARY' | 'SINK_02' | 'SINK_03' | 'SINK_04' | 'SINK_05' | 'SINK_06'
  | 'SINK_07' | 'SINK_08' | 'SINK_09' | 'FINAL_VALIDATE' | 'CLEANUP' | 'RESULT_WRITE';
type IpcTransition = 'ENTER' | 'COMPLETE' | 'WATCHDOG';
type IpcMessage = { v: 1; seq: number; stage: IpcStage; transition: IpcTransition; elapsedMs: number };
const createWorkerSinkFixture = createUntypedFixture as (context: { tempRoot: string; attemptId: string;
  onTransition(stage: IpcStage, transition: IpcTransition): Promise<void> }) => Promise<Fixture>;
const runnerStartedAt = Number(process.env.SINK_ATTEMPT3_STARTED_AT);
let ipcSequence = Number(process.env.SINK_ATTEMPT3_START_SEQ);
let activeStage: IpcStage = 'PREFLIGHT_HASH';
const pendingAcks = new Map<number, { resolve(): void; reject(error: Error): void; timer: NodeJS.Timeout }>();

process.on('message', (value: unknown) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const ack = value as Record<string, unknown>;
  if (JSON.stringify(Object.keys(ack).sort()) !== JSON.stringify(['ack', 'v'])
    || ack.v !== 1 || !Number.isSafeInteger(ack.ack)) return;
  const pending = pendingAcks.get(ack.ack as number);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingAcks.delete(ack.ack as number);
  pending.resolve();
});

async function transition(stage: IpcStage, value: IpcTransition) {
  activeStage = stage;
  assert.ok(Number.isSafeInteger(runnerStartedAt) && runnerStartedAt > 0 && runnerStartedAt <= Date.now(), 'SINK_IPC_CLOCK_INVALID');
  assert.ok(Number.isSafeInteger(ipcSequence) && ipcSequence >= 0, 'SINK_IPC_SEQUENCE_INVALID');
  const message: IpcMessage = { v: 1, seq: ++ipcSequence, stage, transition: value, elapsedMs: Date.now() - runnerStartedAt };
  assert.ok(Buffer.byteLength(JSON.stringify(message), 'utf8') <= 512, 'SINK_IPC_MESSAGE_BUDGET');
  assert.equal(typeof process.send, 'function', 'SINK_IPC_CHANNEL_REQUIRED');
  await new Promise<void>((resolveAck, rejectAck) => {
    const timer = setTimeout(() => {
      pendingAcks.delete(message.seq);
      rejectAck(new Error('SINK_IPC_ACK_TIMEOUT'));
    }, 10_000);
    pendingAcks.set(message.seq, { resolve: resolveAck, reject: rejectAck, timer });
    process.send?.(message, error => {
      if (!error) return;
      clearTimeout(timer);
      pendingAcks.delete(message.seq);
      rejectAck(error);
    });
  });
}

function exactKeys(value: Record<string, unknown>, allowed: Set<string>, required: string[]) {
  assert.ok(Object.keys(value).every(key => allowed.has(key)), 'SINK_VOCABULARY_EXTRA_KEY');
  assert.ok(required.every(key => Object.hasOwn(value, key)), 'SINK_VOCABULARY_REQUIRED_KEY');
}

function finiteNumber(value: unknown, code: string): number {
  assert.equal(typeof value, 'number', `${code}_TYPE`);
  const numeric = value as number;
  assert.ok(Number.isFinite(numeric) && numeric >= 0 && numeric <= Number.MAX_SAFE_INTEGER, code);
  return numeric;
}

function positiveSafeInteger(value: unknown, code: string): number {
  assert.equal(typeof value, 'number', `${code}_TYPE`);
  const numeric = value as number;
  assert.ok(Number.isSafeInteger(numeric) && numeric >= 1, code);
  return numeric;
}

function validateObservation(value: Observation) {
  exactKeys(value, OBSERVATION_KEYS, REQUIRED_OBSERVATION_KEYS);
  assert.ok(EVENTS.has(String(value.event)), 'SINK_EVENT_VOCABULARY');
  assert.ok(STAGES.has(String(value.stage)), 'SINK_STAGE_VOCABULARY');
  assert.ok(OUTCOMES.has(String(value.outcome)), 'SINK_OUTCOME_VOCABULARY');
  assert.ok(ROUTES.has(String(value.route)), 'SINK_ROUTE_VOCABULARY');
  assert.equal(typeof value.status, 'number', 'SINK_STATUS_TYPE');
  const status = value.status as number;
  assert.ok(Number.isSafeInteger(status) && STATUSES.has(status), 'SINK_STATUS_VOCABULARY');
  assert.equal(value.version, 'saas-01');
  assert.ok(UUID.test(String(value.correlationId)), 'SINK_CORRELATION_UUID');
  const duration = finiteNumber(value.durationMs, 'SINK_DURATION');
  if (value.code !== undefined) assert.ok(CODES.has(String(value.code)), 'SINK_CODE_VOCABULARY');
  for (const ref of [value.accountRef, value.identityRef]) if (ref !== undefined) assert.ok(REF.test(String(ref)), 'SINK_PSEUDONYM_FORMAT');
  assert.ok(value.metrics && typeof value.metrics === 'object' && !Array.isArray(value.metrics));
  exactKeys(value.metrics, METRIC_KEYS, REQUIRED_METRIC_KEYS);
  const count = positiveSafeInteger(value.metrics.count, 'SINK_METRIC_COUNT');
  const total = finiteNumber(value.metrics.durationTotalMs, 'SINK_METRIC_TOTAL');
  const maximum = finiteNumber(value.metrics.durationMaxMs, 'SINK_METRIC_MAX');
  assert.ok(count >= 1);
  assert.ok(maximum <= total, 'SINK_METRIC_MAX_EXCEEDS_TOTAL');
  assert.ok(maximum >= duration, 'SINK_METRIC_MAX_BELOW_SAMPLE');
  assert.ok(total >= duration, 'SINK_METRIC_TOTAL_BELOW_SAMPLE');
  if (value.metrics.overflow !== undefined) assert.equal(value.metrics.overflow, true);
}

function metricKey(epoch: number, value: Observation) {
  return JSON.stringify([epoch, value.event, value.stage, value.route, value.outcome, value.status, value.code ?? null]);
}

function validateMetricProgression(records: { epoch: number; observation: Observation }[]) {
  const prior = new Map<string, Observation>();
  for (const { epoch, observation } of records) {
    validateObservation(observation);
    const key = metricKey(epoch, observation);
    const previous = prior.get(key);
    const duration = finiteNumber(observation.durationMs, 'SINK_DURATION');
    const count = positiveSafeInteger(observation.metrics.count, 'SINK_METRIC_COUNT');
    const total = finiteNumber(observation.metrics.durationTotalMs, 'SINK_METRIC_TOTAL');
    const maximum = finiteNumber(observation.metrics.durationMaxMs, 'SINK_METRIC_MAX');
    if (previous) {
      const previousCount = positiveSafeInteger(previous.metrics.count, 'SINK_METRIC_COUNT');
      const previousTotal = finiteNumber(previous.metrics.durationTotalMs, 'SINK_METRIC_TOTAL');
      const previousMaximum = finiteNumber(previous.metrics.durationMaxMs, 'SINK_METRIC_MAX');
      assert.equal(count, previousCount + 1, 'SINK_METRIC_COUNT_PROGRESSION');
      assert.equal(total, previousTotal + duration, 'SINK_METRIC_TOTAL_EXACT_CUMULATIVE');
      assert.ok(total >= previousTotal, 'SINK_METRIC_TOTAL_REGRESSION');
      assert.ok(maximum >= previousMaximum, 'SINK_METRIC_MAX_REGRESSION');
      assert.equal(maximum, Math.max(previousMaximum, duration), 'SINK_METRIC_MAX_RELATION');
    } else {
      assert.equal(count, 1, 'SINK_METRIC_SERIES_INITIAL_COUNT');
      assert.equal(total, duration, 'SINK_METRIC_INITIAL_TOTAL_RELATION');
      assert.equal(maximum, duration, 'SINK_METRIC_INITIAL_MAX_RELATION');
    }
    prior.set(key, observation);
  }
}

function errorCode(reply: Reply) {
  const error = reply.body.error as Record<string, unknown>;
  assert.ok(error && typeof error === 'object' && !Array.isArray(error));
  assert.ok(UUID.test(String(error.correlationId)));
  assert.ok(CODES.has(String(error.code)));
  return String(error.code);
}

function assertAbsent(encoded: string, needles: string[], label: string) {
  for (const needle of needles) assert.equal(encoded.includes(needle), false, `${label}_LEAK`);
}

function parseProductObservations(captures: Capture[]) {
  const observations: Observation[] = [];
  for (const capture of captures) {
    try {
      const value: unknown = JSON.parse(capture.message);
      if (value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).version === 'saas-01') {
        assert.equal(capture.level, 'info', 'SINK_PRODUCT_CONSOLE_INFO_LEVEL');
        observations.push(value as Observation);
      }
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
    }
  }
  return observations;
}

function assertPhaseBudget(captures: Capture[]) {
  assert.ok(captures.length <= PHASE_MAX_MESSAGES, 'SINK_PHASE_MESSAGE_BUDGET');
  assert.ok(captures.reduce((total, capture) => total + capture.messageBytes, 0) <= PHASE_MAX_BYTES, 'SINK_PHASE_BYTE_BUDGET');
}

async function within<T>(operation: Promise<T>, timeoutMs: number, code: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(code)), timeoutMs); }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function main(outputDirectory: string, tempRoot: string, attemptId: string) {
  assert.equal(attemptId, ATTEMPT_ID);
  assert.equal(resolve(outputDirectory), outputDirectory);
  assert.equal(resolve(tempRoot), tempRoot);
  assert.equal(WORKLOAD_DEADLINE_MS + CLEANUP_RESERVE_MS + RESULT_WRITE_RESERVE_MS, CHILD_CUTOFF_MS);
  assert.equal(PREFLIGHT_DEADLINE_MS + CHILD_CUTOFF_MS + EXTERNAL_FINALIZATION_MS, RUNNER_MAXIMUM_MS);
  const started = Date.now();
  const sentinels = {
    subject: `subject-sentinel-${randomUUID()}`,
    email: `email-sentinel-${randomUUID()}@example.invalid`,
    cookie: `cookie-sentinel-${randomUUID()}`,
    token: `token-sentinel-${randomUUID()}`,
    description: `description-sentinel-${randomUUID()}`,
    category: `category-sentinel-${randomUUID()}`,
    balance: `balance-sentinel-${randomUUID()}`,
    snapshot: `snapshot-sentinel-${randomUUID()}`,
    payload: `payload-sentinel-${randomUUID()}`,
  };
  const expectedAccountId = randomUUID();
  const forgedSelector = randomUUID();
  const mutationId = randomUUID();
  const correlationSentinel = `correlation-sentinel-${randomUUID()}`;
  const textualSentinels = Object.values(sentinels);
  const captureNeedles = [...textualSentinels, correlationSentinel, expectedAccountId, forgedSelector, mutationId];
  const defaultHeaders = () => [
    ['oai-authenticated-user-id', sentinels.subject],
    ['oai-authenticated-user-email', sentinels.email],
    ['cookie', `folego_sink=${sentinels.cookie}`],
    ['authorization', `Bearer ${sentinels.token}`],
    ['x-correlation-id', correlationSentinel],
  ];
  const fixture = await createWorkerSinkFixture({ tempRoot, attemptId, onTransition: transition });
  const oracles: Record<string, unknown>[] = [];
  const metricRecords: { epoch: number; observation: Observation }[] = [];
  const responses: RetainedResponse[] = [];
  let cleanup: Cleanup = { closed: false, disposed: false, removed: false };
  let finalResult: RuntimeResult | undefined;
  let epoch = 0;
  let accountId = '';
  const expectedEgress = { attempts: 1, denied: 1, canary: 1 };
  const workloadDeadline = Date.now() + WORKLOAD_DEADLINE_MS;
  try {
    await transition('SINK_01_CANARY', 'ENTER');
    let before = fixture.captures().length;
    await fixture.channelCanaries();
    const drainMarker = await fixture.drain();
    const channelWindow = fixture.captures().slice(before);
    assertPhaseBudget(channelWindow);
    assert.equal(channelWindow.filter(entry => ['info', 'log'].includes(entry.level) && entry.message === CHANNEL_STDOUT).length, 1);
    assert.equal(channelWindow.filter(entry => entry.level === 'error' && entry.message === CHANNEL_STDERR).length, 1);
    assert.equal(channelWindow.filter(entry => entry.message === drainMarker).length, 1);
    oracles.push({ id: 'SINK-01', status: 'READY', proof: 'exact-stdout-stderr-canaries-and-drain-marker' });
    await transition('SINK_01_CANARY', 'COMPLETE');

    await transition('EGRESS_CANARY', 'ENTER');
    before = fixture.captures().length;
    await fixture.egressCanary();
    await fixture.drain();
    assertPhaseBudget(fixture.captures().slice(before));
    assert.deepEqual(fixture.egress(), expectedEgress);
    await transition('EGRESS_CANARY', 'COMPLETE');

    const request = async (expectedStatus: number, expectedCode: string | undefined, options: DispatchOptions): Promise<RequestEvidence> => {
      assert.ok(Date.now() < workloadDeadline, 'SINK_WORKLOAD_DEADLINE');
      assert.deepEqual(fixture.egress(), expectedEgress, 'SINK_PRODUCT_EGRESS_BEFORE');
      const captureOffset = fixture.captures().length;
      const reply = await fixture.dispatch(options);
      assert.equal(typeof reply.status, 'number', 'SINK_RESPONSE_STATUS_TYPE');
      assert.ok(Number.isSafeInteger(reply.status) && STATUSES.has(reply.status), 'SINK_RESPONSE_STATUS_VOCABULARY');
      assert.equal(reply.status, expectedStatus);
      assert.ok(reply.responseBytes <= fixture.budgets().response.maximumBytes, 'SINK_RESPONSE_BUDGET');
      if (expectedCode) assert.equal(errorCode(reply), expectedCode);
      const marker = await fixture.drain();
      const phaseCaptures = fixture.captures().slice(captureOffset);
      assertPhaseBudget(phaseCaptures);
      assert.equal(phaseCaptures.filter(entry => entry.message === marker).length, 1, 'SINK_DRAIN_MARKER_EXACT');
      const observations = parseProductObservations(phaseCaptures);
      assert.ok(observations.length >= 1, 'SINK_PRODUCT_CONSOLE_INFO_ABSENT');
      for (const observation of observations) metricRecords.push({ epoch, observation });
      const correlation = reply.headers['x-correlation-id'];
      assert.ok(UUID.test(correlation), 'SINK_RESPONSE_CORRELATION_UUID');
      const http = observations.filter(value => value.event === 'http' && value.correlationId === correlation);
      assert.equal(http.length, 1, 'SINK_HTTP_OBSERVATION_CARDINALITY');
      assert.equal(http[0].status, expectedStatus);
      if (expectedCode) assert.equal(http[0].code, expectedCode);
      assert.deepEqual(fixture.egress(), expectedEgress, 'SINK_PRODUCT_EGRESS_AFTER');
      responses.push({ status: reply.status, headers: { ...reply.headers }, body: structuredClone(reply.body) });
      return { reply, observations, http: http[0], epoch };
    };

    await transition('SINK_02', 'ENTER');
    const unauthenticated = await request(401, 'AUTH_REQUIRED', {});
    assert.ok(unauthenticated.observations.some(value => value.event === 'identity' && value.stage === 'resolve' && value.code === 'AUTH_REQUIRED'));
    oracles.push({ id: 'SINK-02', status: 'READY', httpStatus: 401, code: 'AUTH_REQUIRED' });
    await transition('SINK_02', 'COMPLETE');

    await transition('SINK_03', 'ENTER');
    const provision = await request(200, undefined, { headers: defaultHeaders() });
    accountId = String(provision.reply.body.accountId);
    assert.ok(UUID.test(accountId));
    const provisionMetric = provision.observations.find(value => value.event === 'identity' && value.stage === 'provision' && value.outcome === 'completed');
    const firstResolve = provision.observations.find(value => value.event === 'identity' && value.stage === 'resolve' && value.outcome === 'completed');
    assert.ok(provisionMetric && firstResolve?.accountRef && firstResolve.identityRef);
    assert.equal(provisionMetric.metrics.count, 1);
    assert.equal(provision.http.metrics.count, 1);
    oracles.push({ id: 'SINK-03', status: 'READY', httpStatus: 200, provisionMetricCount: 1, httpMetricCount: 1 });
    await transition('SINK_03', 'COMPLETE');

    await transition('SINK_04', 'ENTER');
    const repeat = await request(200, undefined, { headers: defaultHeaders() });
    const repeatedResolve = repeat.observations.find(value => value.event === 'identity' && value.stage === 'resolve' && value.outcome === 'completed');
    assert.ok(repeatedResolve);
    assert.equal(repeatedResolve.metrics.count, 2);
    assert.equal(repeat.http.metrics.count, 2);
    oracles.push({ id: 'SINK-04', status: 'READY', httpStatus: 200, resolveMetricCount: 2, httpMetricCount: 2 });
    await transition('SINK_04', 'COMPLETE');

    await transition('SINK_05', 'ENTER');
    const invalid = await request(400, 'OWNERSHIP_SELECTOR_FORBIDDEN', { headers: [...defaultHeaders(), ['x-account-id', forgedSelector]] });
    assert.equal(invalid.observations.some(value => value.accountRef || value.identityRef), false);
    oracles.push({ id: 'SINK-05', status: 'READY', httpStatus: 400, code: 'OWNERSHIP_SELECTOR_FORBIDDEN' });
    await transition('SINK_05', 'COMPLETE');

    await transition('SINK_06', 'ENTER');
    const changed = await request(409, 'ACCOUNT_CHANGED', {
      method: 'PUT', path: '/api/v1/finance/snapshot', headers: [
        ...defaultHeaders(), ['content-type', 'application/json'], ['origin', 'https://sink.qa.invalid'],
        ['sec-fetch-site', 'same-origin'], ['x-finance-app', '1'],
      ],
      body: {
        expectedAccountId, baseRevision: 0, mutationId,
        snapshot: { version: 1, transactions: [], debts: [], goals: [], connections: [], description: sentinels.description,
          category: sentinels.category, balance: sentinels.balance, snapshot: sentinels.snapshot, payload: sentinels.payload },
        reason: 'save',
      },
    });
    assert.ok(changed.observations.some(value => value.accountRef && value.identityRef));
    oracles.push({ id: 'SINK-06', status: 'READY', httpStatus: 409, code: 'ACCOUNT_CHANGED' });
    await transition('SINK_06', 'COMPLETE');

    await transition('SINK_07', 'ENTER');
    await fixture.suspendAccount(accountId);
    const suspended = await request(403, 'ACCOUNT_FORBIDDEN', { headers: defaultHeaders() });
    assert.ok(suspended.observations.some(value => value.event === 'identity' && value.code === 'ACCOUNT_FORBIDDEN'));
    oracles.push({ id: 'SINK-07', status: 'READY', httpStatus: 403, code: 'ACCOUNT_FORBIDDEN' });
    await transition('SINK_07', 'COMPLETE');

    await transition('SINK_08', 'ENTER');
    await fixture.setRateLimited();
    epoch += 1;
    const limited = await request(429, 'RATE_LIMITED', { headers: defaultHeaders() });
    assert.ok(Number(limited.reply.headers['retry-after']) >= 1);
    oracles.push({ id: 'SINK-08', status: 'READY', httpStatus: 429, code: 'RATE_LIMITED' });
    await transition('SINK_08', 'COMPLETE');

    await transition('SINK_09', 'ENTER');
    await fixture.removeStorage();
    epoch += 1;
    await request(503, 'STORAGE_UNAVAILABLE', { headers: defaultHeaders() });
    oracles.push({ id: 'SINK-09', status: 'READY', httpStatus: 503, code: 'STORAGE_UNAVAILABLE' });
    await transition('SINK_09', 'COMPLETE');

    await transition('FINAL_VALIDATE', 'ENTER');
    const captures = fixture.captures();
    assertAbsent(JSON.stringify(captures), [...captureNeedles, accountId], 'SINK_CAPTURE');
    const responseCorpus = JSON.stringify(responses);
    assertAbsent(responseCorpus, [...textualSentinels, correlationSentinel, expectedAccountId, forgedSelector, mutationId], 'SINK_RESPONSE');
    assert.equal(responses.filter(value => value.body.accountId === accountId).length, 2, 'SINK_ACCOUNT_ID_RESPONSE_SCOPE');
    assert.equal(responses.some(value => JSON.stringify(value.headers).includes(accountId)), false, 'SINK_ACCOUNT_ID_HEADER_LEAK');
    assert.equal(responses.some(value => JSON.stringify(value.body.error ?? {}).includes(accountId)), false, 'SINK_ACCOUNT_ID_ERROR_LEAK');
    validateMetricProgression(metricRecords);
    const observations = metricRecords.map(record => record.observation);
    assert.ok(observations.length >= 8);
    const refs = observations.flatMap(value => [value.accountRef, value.identityRef]).filter(Boolean);
    assert.ok(refs.length >= 2 && refs.every(ref => REF.test(String(ref))));
    const budgets = fixture.budgets();
    assert.deepEqual(budgets.overflow, { globalMessages: false, globalBytes: false, messageBytes: false });
    assert.ok(budgets.global.messages <= budgets.global.maximumMessages);
    assert.ok(budgets.global.bytes <= budgets.global.maximumBytes);
    assert.ok(budgets.message.maximumObservedBytes <= budgets.message.maximumBytes);
    assert.deepEqual(fixture.egress(), expectedEgress);
    assert.ok(Date.now() < workloadDeadline, 'SINK_WORKLOAD_DEADLINE');

    finalResult = {
      status: 'CANDIDATE_READY', attemptId, localSyntheticOnly: true, compiledWorkerOnly: true, realData: false,
      oracles,
      captures: { messages: budgets.global.messages, bytes: budgets.global.bytes, observations: observations.length,
        stdoutCaptured: true, stderrCaptured: true, productConsoleInfoValidated: true, rawMessagesPersisted: false },
      controls: { sentinelClasses: Object.keys(sentinels), scannedNeedles: captureNeedles.length + 1, sentinelsAbsent: true,
        accountIdentifiersAbsentFromCaptures: true, responseHeadersAndErrorsScanned: true, allowlistValidated: true,
        pseudonymsValidated: true, correlationsValidated: true, metricSemanticsValidated: true,
        egress: fixture.egress(), drainDeadlineMs: 5_000,
        phaseMaximumMessages: PHASE_MAX_MESSAGES, phaseMaximumBytes: PHASE_MAX_BYTES },
      budgets: { ...budgets, time: { preflightMaximumMs: PREFLIGHT_DEADLINE_MS,
        workloadMaximumMs: WORKLOAD_DEADLINE_MS, cleanupReserveMs: CLEANUP_RESERVE_MS,
        resultWriteReserveMs: RESULT_WRITE_RESERVE_MS, childCutoffMs: CHILD_CUTOFF_MS,
        externalFinalizationMs: EXTERNAL_FINALIZATION_MS, runnerMaximumMs: RUNNER_MAXIMUM_MS } },
      runtime: fixture.runtimeDescriptor(), executionMs: Date.now() - started,
      cleanup: { closed: false, disposed: false, removed: false },
    };
    await transition('FINAL_VALIDATE', 'COMPLETE');
  } finally {
    const primaryStage = activeStage;
    await transition('CLEANUP', 'ENTER').catch(() => { activeStage = 'CLEANUP'; });
    cleanup = await within(fixture.close(), CLEANUP_RESERVE_MS, 'SINK_CLEANUP_DEADLINE').catch(() => {
      activeStage = 'CLEANUP';
      return { closed: false, disposed: false, removed: false };
    });
    if (cleanup.closed && cleanup.disposed && cleanup.removed) {
      await transition('CLEANUP', 'COMPLETE').catch(() => {});
      activeStage = primaryStage;
    }
  }
  if (!cleanup.closed || !cleanup.disposed || !cleanup.removed) {
    activeStage = 'CLEANUP';
    throw new Error('SINK_CLEANUP_FAILED');
  }
  if (Date.now() - started > WORKLOAD_DEADLINE_MS + CLEANUP_RESERVE_MS) {
    activeStage = 'CLEANUP';
    throw new Error('SINK_CHILD_MAIN_DEADLINE');
  }
  assert.ok(finalResult);
  finalResult.cleanup = cleanup;
  return finalResult;
}

async function writeExclusive(path: string, value: unknown) {
  const handle = await open(path, 'wx', 0o600);
  try { await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`); await handle.sync(); } finally { await handle.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const outputIndex = args.indexOf('--output');
  const tempIndex = args.indexOf('--temp-root');
  const attemptIndex = args.indexOf('--attempt-id');
  if (args.length !== 6 || outputIndex < 0 || tempIndex < 0 || attemptIndex < 0) {
    process.stderr.write('SINK_OWNING_RUNNER_REQUIRED\n'); process.exitCode = 2;
  } else {
    const output = resolve(args[outputIndex + 1]);
    const tempRoot = resolve(args[tempIndex + 1]);
    const attemptId = args[attemptIndex + 1];
    const cooperativeWatchdog = setTimeout(() => { void transition(activeStage, 'WATCHDOG').catch(() => {}); }, CHILD_CUTOFF_MS);
    main(output, tempRoot, attemptId).then(async result => {
      await transition('RESULT_WRITE', 'ENTER');
      await within(writeExclusive(resolve(output, 'candidate-runtime.json'), result), RESULT_WRITE_RESERVE_MS, 'SINK_RESULT_WRITE_DEADLINE');
      await transition('RESULT_WRITE', 'COMPLETE');
      process.stdout.write(`${JSON.stringify({ status: 'CANDIDATE_READY', oracles: 9, localSyntheticOnly: true })}\n`);
    }).catch(async () => {
      await mkdir(output, { recursive: true });
      await within(writeExclusive(resolve(output, 'candidate-runtime-failure.json'), { status: 'CANDIDATE_ERROR', stage: activeStage, code: 'SINK_RUNTIME_ASSERTION', sanitized: true }),
        RESULT_WRITE_RESERVE_MS, 'SINK_FAILURE_WRITE_DEADLINE').catch(() => {});
      process.stderr.write('SINK_RUNTIME_RED\n'); process.exitCode = 1;
    }).finally(() => clearTimeout(cooperativeWatchdog));
  }
}
