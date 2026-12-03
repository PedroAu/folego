import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
// @ts-expect-error Static-wiring ESM fixture owns no declaration artifact.
import { createWorkerSinkFixture as createUntypedFixture, createCleanupAdapter } from './helpers/saas-worker-sink-attempt5-fixture.mjs';
// @ts-expect-error Pure ESM protocol contracts have no separate declarations.
import { createProtocol, encodeFrame, persistAndAcknowledge } from '../qa/saas-01-worker-sink-checkpoint/attempt5-supervisor.mjs';
// @ts-expect-error Approved pure bootstrap contract.
import { makeBootFailureDiagnostic } from '../qa/saas-01-worker-sink-checkpoint/attempt5-bootstrap-contract.mjs';
// @ts-expect-error Pure closed-descriptor validator, no declaration artifact.
import { isClosedRecord } from '../qa/saas-01-worker-sink-checkpoint/attempt5-private-request.mjs';
export const RUNTIME_IDENTITY = Object.freeze({ v: 5, attemptId: 'attempt-5', envPrefix: 'SINK_ATTEMPT5_', route: '/__qa/worker-sink/attempt-5' });
export const ORACLE_IDS = Object.freeze(['SINK-01', 'SINK-02', 'SINK-03', 'SINK-04', 'SINK-05', 'SINK-06', 'SINK-07', 'SINK-08', 'SINK-09']);
// No main call, process listener, filesystem operation, watchdog or runtime is installed by import.

export type DeadlineFact = { v: 5; kind: 'SINK_DEADLINE'; origin: 'childCutoff' | 'globalDeadline' | 'phaseDeadline' | 'rpcDeadline';
  deadlineMs: number; action: 'TERMINATE_GROUP' | 'ABORT_REQUESTED';
  code: 'CHILD_TIMEOUT' | 'RUNNER_TIMEOUT' | 'WORKLOAD_TIMEOUT' | 'CLEANUP_FAILED' | 'RPC_DEADLINE' | 'DRAIN_DEADLINE' };
export function isDeadlineFact(value: unknown): value is DeadlineFact {
  try {
    if (!isClosedRecord(value, ['v', 'kind', 'origin', 'deadlineMs', 'action', 'code'])) return false;
    const fact = value as Record<string, unknown>;
    if (fact.v !== 5 || fact.kind !== 'SINK_DEADLINE' || typeof fact.origin !== 'string' || typeof fact.code !== 'string' || typeof fact.action !== 'string'
      || typeof fact.deadlineMs !== 'number' || !Number.isSafeInteger(fact.deadlineMs) || fact.deadlineMs <= 0) return false;
    if (fact.origin === 'childCutoff') return fact.code === 'CHILD_TIMEOUT' && fact.action === 'TERMINATE_GROUP';
    if (fact.origin === 'globalDeadline') return fact.code === 'RUNNER_TIMEOUT' && fact.action === 'TERMINATE_GROUP';
    if (fact.origin === 'phaseDeadline') return ['WORKLOAD_TIMEOUT', 'CLEANUP_FAILED'].includes(fact.code) && fact.action === 'TERMINATE_GROUP';
    return fact.origin === 'rpcDeadline' && ['RPC_DEADLINE', 'DRAIN_DEADLINE'].includes(fact.code) && fact.action === 'ABORT_REQUESTED';
  } catch { return false; }
}
export function createDeadlineFact(input: unknown): Readonly<DeadlineFact> {
  try {
    if (!isClosedRecord(input, ['origin', 'deadlineMs', 'action', 'code'])) throw Error('INVALID');
    const fields = input as Record<string, unknown>;
    const fact = { v: 5, kind: 'SINK_DEADLINE', origin: fields.origin, deadlineMs: fields.deadlineMs, action: fields.action, code: fields.code };
    if (!isDeadlineFact(fact)) throw Error('INVALID');
    return Object.freeze(fact);
  } catch { throw Error('SINK_DEADLINE_FACT_INVALID'); }
}

const ATTEMPT_ID = 'attempt-5';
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
type Cleanup = { failure: null | string; closed: boolean; disposed: boolean; removed: boolean; dispose: { attempted: boolean; outcome: string };
  remove: { attempted: boolean; outcome: string }; pendingOperations: number; lateResults: number };
type Fixture = {
  dispatch(options: DispatchOptions): Promise<Reply>;
  drain(trace?: boolean): Promise<string>;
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
type IpcTransition = 'ENTER' | 'COMPLETE';
type DiagnosticKind = 'ACK_CONSUMED' | 'EGRESS_REQUEST_ENTER' | 'EGRESS_CALLBACK_ENTER' | 'EGRESS_CALLBACK_RETURN'
  | 'FETCH_RETURN' | 'FETCH_REJECT' | 'DRAIN_ENTER' | 'DRAIN_RETURN' | 'ORACLE' | 'STAGE_FAILED'
  | 'CLEANUP_OPERATION' | 'DEADLINE' | 'TERMINAL';

type BridgePorts = { now(): number; write(raw: string): Promise<void>; fsync(): Promise<void>; sendAck(ack: unknown): Promise<void> };
type CleanupController = { close(): Promise<Cleanup>; snapshot(reason?: string): Promise<Cleanup> };
type FixtureFactory = (context: {tempRoot: string; attemptId: string;
    onTransition(stage: IpcStage, transition: IpcTransition): Promise<void>;
    onDiagnostic(kind: DiagnosticKind, code?: string, metadata?: Record<string, unknown>): Promise<void>;
    onBootFailure(state: unknown): Promise<boolean>;
    onPrimaryFailure(error: unknown): void; onCleanup(summary: Cleanup): Promise<void>;
    onCleanupController(controller: CleanupController): void;}) => Promise<Fixture>;
type RuntimePorts = BridgePorts & { preflight(): Promise<void>; childDeadlineMs: number;
  within<T>(operation: Promise<T>, maximumMs: number, code: string): Promise<T | DeadlineFact>;
  writeCandidate(result: RuntimeResult): Promise<void>;
  createFixture?: FixtureFactory;
};

export function createRuntimeBridge(ports: BridgePorts) {
  let protocol = createProtocol(), activeStage: IpcStage = 'PREFLIGHT_HASH';
  const origin = ports.now();
  let queue = Promise.resolve(), enteringCleanup: Promise<void> | undefined, publishingCleanup: Promise<void> | undefined, completingCleanup: Promise<void> | undefined;
  const send = (frame: Record<string, unknown>) => {
    const pending = queue.then(async () => {
      const next = { ...frame, seq: frame.channel === 'progress' ? protocol.progress.length + 1 : protocol.diagnostics.length + 1,
        elapsedMs: ports.now() - origin };
      protocol = await persistAndAcknowledge(protocol, encodeFrame(next), ports);
      if (protocol.failure) throw Error('SINK_IPC_FAILED');
    });
    queue = pending.catch(() => {}); return pending;
  };
  const diagnostic = (kind: DiagnosticKind, code = 'NONE', oracle = 0, metadata: Record<string, unknown> = {}) => send({
    v: 5, channel: 'diagnostic', seq: protocol.diagnostics.length + 1, kind, stage: activeStage,
    elapsedMs: ports.now() - origin, code, state: kind === 'STAGE_FAILED' || kind === 'FETCH_REJECT' ? 'REJECT' : 'OBSERVED', oracle,
    operation: kind === 'CLEANUP_OPERATION' ? 'DISPOSE_AND_REMOVE' : 'NONE',
    deadlineMs: kind === 'DEADLINE' ? metadata.deadlineMs : 0, origin: kind === 'DEADLINE' ? 'rpcDeadline' : 'NONE',
    action: kind === 'DEADLINE' ? 'ABORT_REQUESTED' : 'NONE',
    ...(kind === 'CLEANUP_OPERATION' ? { cleanup: metadata.cleanup } : {}),
  });
  const beginCleanup = () => {
    if (protocol.cleanupEntered) return Promise.resolve();
    activeStage = 'CLEANUP';
    return enteringCleanup ??= send({ v: 5, channel: 'progress', stage: 'CLEANUP', transition: 'ENTER' });
  };
  return { beginCleanup,
    async transition(stage: IpcStage, transition: IpcTransition) {
      activeStage = stage;
      await send({ v: 5, channel: 'progress', seq: protocol.progress.length + 1, stage, transition, elapsedMs: ports.now() - origin });
      if (stage === 'PREFLIGHT_HASH' && transition === 'ENTER') await diagnostic('ACK_CONSUMED');
    },
    diagnostic,
    async bootFailure(state: unknown) {
      if (!protocol.stageFailure) await send(makeBootFailureDiagnostic(state, protocol.diagnostics.length + 1, ports.now() - origin));
      return protocol.failure === null && protocol.acks.some((ack: {targetChannel: string; seq: number}) => ack.targetChannel === 'diagnostic' && ack.seq === protocol.stageFailure?.seq);
    },
    async failure() {
      if (protocol.stageFailure || protocol.failure || activeStage === 'BOOT_DB' || protocol.progress.at(-1)?.transition !== 'ENTER') return;
      await diagnostic('STAGE_FAILED', 'UNKNOWN');
    },
    async deadline(value: unknown) {
      if (!isDeadlineFact(value)) throw Error('SINK_DEADLINE_FACT_INVALID');
      if (protocol.stageFailure || protocol.failure) return;
      if (protocol.progress.at(-1)?.transition !== 'ENTER') throw Error('SINK_DEADLINE_STAGE_INVALID');
      await send({ v: 5, channel: 'diagnostic', kind: 'DEADLINE', stage: activeStage, code: value.code,
        state: 'OBSERVED', oracle: 0, operation: 'NONE', deadlineMs: value.deadlineMs, origin: value.origin, action: value.action });
    },
    cleanup(summary: Cleanup) { return publishingCleanup ??= (async () => { await beginCleanup(); await diagnostic('CLEANUP_OPERATION', summary.closed ? 'NONE' : 'CLEANUP_FAILED', 0, { cleanup: summary }); })(); },
    completeCleanup() { return completingCleanup ??= (async () => { await beginCleanup(); activeStage = 'CLEANUP'; await send({ v: 5, channel: 'progress', stage: 'CLEANUP', transition: 'COMPLETE' }); })(); },
    snapshot: () => structuredClone(protocol),
  };
}


export async function runRuntimeLifecycle(tempRoot: string, ports: RuntimePorts,
  workload: (fixture: Fixture, bridge: ReturnType<typeof createRuntimeBridge>) => Promise<RuntimeResult>) {
  const bridge = createRuntimeBridge(ports);
  let fixture: Fixture | undefined, controller: CleanupController | undefined, summary: Cleanup | undefined;
  let primaryObserved = false, primaryError: unknown, ioFailed = false, resultWriteFailed = false, result: RuntimeResult | undefined;
  const primary = (error: unknown) => { if (!primaryObserved) { primaryObserved = true; primaryError = error; } };
  const observe = async (value: Cleanup) => { summary ??= structuredClone(value); await bridge.cleanup(summary); };
  const bounded = async <T>(operation: Promise<T>, maximum: number, code: string): Promise<T> => {
    const value = await ports.within(operation, Math.max(0, Math.min(maximum, ports.childDeadlineMs - ports.now())), code);
    if (isDeadlineFact(value)) throw value;
    return value as T;
  };
  try {
    await bridge.transition('PREFLIGHT_HASH', 'ENTER'); await ports.preflight(); await bridge.transition('PREFLIGHT_HASH', 'COMPLETE');
    // Own this ENTER before loading/calling the fixture, including its dynamic imports.
    await bridge.transition('BOOT_COPY', 'ENTER');
    const create = ports.createFixture ?? createUntypedFixture as unknown as FixtureFactory;
    fixture = await bounded(create({ tempRoot, attemptId: ATTEMPT_ID, onTransition: bridge.transition,
      onDiagnostic: (kind, code, metadata) => bridge.diagnostic(kind, code, 0, metadata), onBootFailure: bridge.bootFailure,
      onPrimaryFailure: primary, onCleanupController: value => { controller = value; }, onCleanup: observe }),
      CHILD_CUTOFF_MS - CLEANUP_RESERVE_MS - RESULT_WRITE_RESERVE_MS, 'SINK_CREATE_DEADLINE');
    result = await workload(fixture, bridge);
  } catch (error) {
    primary(error);
    await (isDeadlineFact(error) ? bridge.deadline(error) : bridge.failure()).catch(() => { ioFailed = true; });
  }
  finally {
    await bridge.beginCleanup().catch(() => { ioFailed = true; });
    if (!controller && !fixture) controller = createCleanupAdapter({ dispose: async () => {}, remove: async () => {}, absent: async () => false },
      { runtime: false, directory: false }, { onSnapshot: observe }) as CleanupController;
    try {
      const closing = controller ? controller.close() : fixture!.close();
      void closing.catch(() => {});
      const value = await bounded(closing, Math.min(CLEANUP_RESERVE_MS, ports.childDeadlineMs - RESULT_WRITE_RESERVE_MS - ports.now()), 'SINK_CLEANUP_DEADLINE');
      await observe(value);
    } catch (error) {
      primary(error);
      if (isDeadlineFact(error)) await bridge.deadline(error).catch(() => { ioFailed = true; });
      if (!summary && controller) {
        try { await controller.snapshot('CLEANUP_TIMEOUT'); } catch { ioFailed = true; }
      }
    }
    if (!summary) {
      const fallback = createCleanupAdapter({ dispose: async () => {}, remove: async () => {}, absent: async () => false },
        { runtime: false, directory: false }, { onSnapshot: observe }) as CleanupController;
      try { await fallback.snapshot('CLEANUP_UNKNOWN'); } catch { ioFailed = true; }
    }
    await bridge.completeCleanup().catch(() => { ioFailed = true; });
  }
  if (!summary?.closed) primary(Error('SINK_CLEANUP_FAILED'));
  const negative = (): RuntimeResult => ({ v: 5, attemptId: ATTEMPT_ID, status: 'CANDIDATE_ERROR', oracles: [],
    cleanup: summary!, primaryStageFailure: bridge.snapshot().stageFailure, protocolFailure: bridge.snapshot().failure,
    resultWriteFailure: resultWriteFailed ? 'RESULT_WRITE_FAILED' : null });
  if (primaryObserved || ioFailed || !result) result = negative();
  else result.cleanup = summary!;
  try {
    await bridge.transition('RESULT_WRITE', 'ENTER');
    await bounded(ports.writeCandidate(result), RESULT_WRITE_RESERVE_MS, 'SINK_RESULT_WRITE_DEADLINE');
    await bridge.transition('RESULT_WRITE', 'COMPLETE');
  } catch (error) { primary(error); ioFailed = true; resultWriteFailed = true;
    await (isDeadlineFact(error) ? bridge.deadline(error) : bridge.failure()).catch(() => {}); result = negative(); }
  await bridge.diagnostic('TERMINAL', primaryObserved || ioFailed ? 'UNKNOWN' : 'NONE').catch(() => { ioFailed = true; });
  if (ioFailed || primaryObserved) result = negative();
  Object.defineProperty(result, 'primaryError', { value: primaryError, enumerable: false });
  return result;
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


export async function runWorkerSinkRuntime(tempRoot: string, ports: RuntimePorts) {
  const attemptId = ATTEMPT_ID, clock = ports.now;
  assert.ok(tempRoot.startsWith('/'));
  assert.equal(WORKLOAD_DEADLINE_MS + CLEANUP_RESERVE_MS + RESULT_WRITE_RESERVE_MS, CHILD_CUTOFF_MS);
  assert.equal(PREFLIGHT_DEADLINE_MS + CHILD_CUTOFF_MS + EXTERNAL_FINALIZATION_MS, RUNNER_MAXIMUM_MS);
  return runRuntimeLifecycle(tempRoot, ports, async (fixture, bridge) => {
  const transition = bridge.transition, diagnostic = bridge.diagnostic;
  const started = clock();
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

  const oracles: Record<string, unknown>[] = [];
  const metricRecords: { epoch: number; observation: Observation }[] = [];
  const responses: RetainedResponse[] = [];
  const cleanup: Cleanup = { closed: false, disposed: false, removed: false, failure: null, dispose: { attempted: false, outcome: 'unknown' },
    remove: { attempted: false, outcome: 'unknown' }, pendingOperations: 0, lateResults: 0 };
  let epoch = 0;
  let accountId = '';
  const expectedEgress = { attempts: 1, denied: 1, canary: 1 };
  const workloadDeadline = Math.min(clock() + WORKLOAD_DEADLINE_MS, ports.childDeadlineMs - CLEANUP_RESERVE_MS - RESULT_WRITE_RESERVE_MS);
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
    await diagnostic('ORACLE', 'NONE', 1);
    await transition('SINK_01_CANARY', 'COMPLETE');

    await transition('EGRESS_CANARY', 'ENTER');
    before = fixture.captures().length;
    await fixture.egressCanary();
    await fixture.drain(true);
    assertPhaseBudget(fixture.captures().slice(before));
    assert.deepEqual(fixture.egress(), expectedEgress);
    await transition('EGRESS_CANARY', 'COMPLETE');

    const request = async (expectedStatus: number, expectedCode: string | undefined, options: DispatchOptions): Promise<RequestEvidence> => {
      assert.ok(clock() < workloadDeadline, 'SINK_WORKLOAD_DEADLINE');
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
    await diagnostic('ORACLE', 'NONE', 2);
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
    await diagnostic('ORACLE', 'NONE', 3);
    await transition('SINK_03', 'COMPLETE');

    await transition('SINK_04', 'ENTER');
    const repeat = await request(200, undefined, { headers: defaultHeaders() });
    const repeatedResolve = repeat.observations.find(value => value.event === 'identity' && value.stage === 'resolve' && value.outcome === 'completed');
    assert.ok(repeatedResolve);
    assert.equal(repeatedResolve.metrics.count, 2);
    assert.equal(repeat.http.metrics.count, 2);
    oracles.push({ id: 'SINK-04', status: 'READY', httpStatus: 200, resolveMetricCount: 2, httpMetricCount: 2 });
    await diagnostic('ORACLE', 'NONE', 4);
    await transition('SINK_04', 'COMPLETE');

    await transition('SINK_05', 'ENTER');
    const invalid = await request(400, 'OWNERSHIP_SELECTOR_FORBIDDEN', { headers: [...defaultHeaders(), ['x-account-id', forgedSelector]] });
    assert.equal(invalid.observations.some(value => value.accountRef || value.identityRef), false);
    oracles.push({ id: 'SINK-05', status: 'READY', httpStatus: 400, code: 'OWNERSHIP_SELECTOR_FORBIDDEN' });
    await diagnostic('ORACLE', 'NONE', 5);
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
    await diagnostic('ORACLE', 'NONE', 6);
    await transition('SINK_06', 'COMPLETE');

    await transition('SINK_07', 'ENTER');
    await fixture.suspendAccount(accountId);
    const suspended = await request(403, 'ACCOUNT_FORBIDDEN', { headers: defaultHeaders() });
    assert.ok(suspended.observations.some(value => value.event === 'identity' && value.code === 'ACCOUNT_FORBIDDEN'));
    oracles.push({ id: 'SINK-07', status: 'READY', httpStatus: 403, code: 'ACCOUNT_FORBIDDEN' });
    await diagnostic('ORACLE', 'NONE', 7);
    await transition('SINK_07', 'COMPLETE');

    await transition('SINK_08', 'ENTER');
    await fixture.setRateLimited();
    epoch += 1;
    const limited = await request(429, 'RATE_LIMITED', { headers: defaultHeaders() });
    assert.ok(Number(limited.reply.headers['retry-after']) >= 1);
    oracles.push({ id: 'SINK-08', status: 'READY', httpStatus: 429, code: 'RATE_LIMITED' });
    await diagnostic('ORACLE', 'NONE', 8);
    await transition('SINK_08', 'COMPLETE');

    await transition('SINK_09', 'ENTER');
    await fixture.removeStorage();
    epoch += 1;
    await request(503, 'STORAGE_UNAVAILABLE', { headers: defaultHeaders() });
    oracles.push({ id: 'SINK-09', status: 'READY', httpStatus: 503, code: 'STORAGE_UNAVAILABLE' });
    await diagnostic('ORACLE', 'NONE', 9);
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
    const descriptor = fixture.runtimeDescriptor();
    assert.equal(descriptor.transport, 'EXPLICIT_ASYNC_WORKER_FETCH');
    assert.equal(descriptor.privateEntry403Validated, true);
    assert.equal(descriptor.pendingOperations, 0);
    assert.equal(descriptor.lateResults, 0);
    assert.ok(clock() < workloadDeadline, 'SINK_WORKLOAD_DEADLINE');

    const finalResult: RuntimeResult = {
      v: 5, status: 'CANDIDATE_READY', attemptId, localSyntheticOnly: true, compiledWorkerOnly: true, realData: false,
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
      runtime: fixture.runtimeDescriptor(), executionMs: clock() - started,
      cleanup: structuredClone(cleanup),
    };
    await transition('FINAL_VALIDATE', 'COMPLETE');
  assert.ok(finalResult);
  assert.deepEqual(oracles.map(value => value.id), ORACLE_IDS);
  return finalResult;
  });
}
