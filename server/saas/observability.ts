import { SaasError, UUID } from './types.ts';

const EVENTS = ['http', 'identity', 'migration', 'shadow', 'cli'] as const;
const STAGES = ['http', 'resolve', 'provision', 'preflight', 'migrate', 'verify', 'rollback', 'fenced', 'copied', 'verified', 'rollback-fenced', 'reconcile', 'run'] as const;
const ROUTES = ['account', 'snapshot', 'history', 'restore', 'health', 'unknown'] as const;
const OUTCOMES = ['completed', 'failed', 'progress'] as const;
const STATUSES = [200, 400, 401, 403, 404, 405, 409, 413, 415, 429, 503] as const;
/** Closed vocabulary: a provider/SQL/user supplied error code must never become a log field. */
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
const MAX_METRIC_SERIES = 512;
type EventName = typeof EVENTS[number];
type Stage = typeof STAGES[number];
type Outcome = typeof OUTCOMES[number];
export type Observation = {
  event: EventName;
  stage: Stage;
  outcome: Outcome;
  status: number;
  durationMs: number;
  correlationId?: string;
  route?: typeof ROUTES[number];
  code?: string;
};
export type InternalIds = { accountId?: string; identityId?: string };
export type MetricSeries = {
  event: EventName | 'overflow'; stage: Stage | 'overflow'; route: typeof ROUTES[number];
  outcome: Outcome; status: number; code?: string;
  count: number; durationTotalMs: number; durationMaxMs: number;
};
export type SaasObservability = {
  record: (event: Observation, ids?: InternalIds) => Promise<void>;
  metrics: () => MetricSeries[];
};
export type ObservationContext = { observer?: SaasObservability; correlationId?: string };
export type StructuredObservation = Observation & {
  version: 'saas-01'; accountRef?: string; identityRef?: string;
  metrics: Pick<MetricSeries, 'count' | 'durationTotalMs' | 'durationMaxMs'> & { overflow?: true };
};

/** Incoming headers are untrusted data, including strings that happen to look like UUIDs. */
export function correlationId(_request?: Request): string { return crypto.randomUUID(); }
export function observationCode(value: unknown): string {
  return typeof value === 'string' && CODES.has(value) ? value : 'UNEXPECTED_ERROR';
}
function finite(value: number) { return Number.isFinite(value) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value)) : 0; }
function add(a: number, b: number) { return Math.min(Number.MAX_SAFE_INTEGER, a + b); }
function sanitized(event: Observation): Observation {
  return {
    event: EVENTS.includes(event.event) ? event.event : 'cli', stage: STAGES.includes(event.stage) ? event.stage : 'run',
    outcome: OUTCOMES.includes(event.outcome) ? event.outcome : 'failed',
    status: STATUSES.includes(event.status as typeof STATUSES[number]) ? event.status : 503,
    durationMs: finite(event.durationMs), correlationId: typeof event.correlationId === 'string' && UUID.test(event.correlationId) ? event.correlationId : correlationId(),
    route: event.route && ROUTES.includes(event.route) ? event.route : 'unknown',
    ...(event.code !== undefined ? { code: observationCode(event.code) } : {}),
  };
}

/** No external exporter or retained identity map. Pseudonyms rotate with this observer/runtime. */
export function createSaasObservability(writeLine: (line: string) => void | Promise<void>): SaasObservability {
  const counters = new Map<string, MetricSeries>();
  let key: Promise<CryptoKey> | undefined;
  async function pseudonym(kind: 'account' | 'identity', id: string | undefined): Promise<string | undefined> {
    if (typeof id !== 'string' || !UUID.test(id)) return undefined;
    key ??= crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const bytes = await crypto.subtle.sign('HMAC', await key, new TextEncoder().encode(`${kind}:${id}`));
    return `${kind}:${Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')}`;
  }
  return {
    async record(event, ids = {}) {
      // Includes sanitization, crypto, sync sinks and rejected async sinks. Never throw to business code.
      try {
        const safe = sanitized(event);
        const { event: name, stage, route = 'unknown', outcome, status, code } = safe;
        let dimensions: Omit<MetricSeries, 'count' | 'durationTotalMs' | 'durationMaxMs'> = { event: name, stage, route, outcome, status, ...(code ? { code } : {}) };
        let metricKey = JSON.stringify(dimensions);
        if (!counters.has(metricKey) && counters.size >= MAX_METRIC_SERIES) {
          metricKey = 'overflow';
          dimensions = { event: 'overflow', stage: 'overflow', route: 'unknown', outcome: 'progress', status: 200 };
        }
        const prior = counters.get(metricKey);
        const metric = { ...dimensions, count: add(prior?.count ?? 0, 1), durationTotalMs: add(prior?.durationTotalMs ?? 0, safe.durationMs), durationMaxMs: Math.max(prior?.durationMaxMs ?? 0, safe.durationMs) };
        counters.set(metricKey, metric);
        const [accountRef, identityRef] = await Promise.all([pseudonym('account', ids.accountId), pseudonym('identity', ids.identityId)]);
        const output: StructuredObservation = { ...safe, version: 'saas-01', ...(accountRef ? { accountRef } : {}), ...(identityRef ? { identityRef } : {}),
          metrics: { count: metric.count, durationTotalMs: metric.durationTotalMs, durationMaxMs: metric.durationMaxMs, ...(metricKey === 'overflow' ? { overflow: true as const } : {}) } };
        // Do not wait on the destination: a hanging logger cannot stall an accepted mutation.
        void Promise.resolve(writeLine(JSON.stringify(output))).catch(() => {});
      } catch { /* Technical telemetry is best effort; never retry an accepted operation because of it. */ }
    },
    metrics: () => Array.from(counters.values(), metric => ({ ...metric })),
  };
}

/** Operational runtime sink; the CLI uses its own stderr sink to preserve stdout's JSON contract. */
export const operationalObservability = createSaasObservability(line => console.info(line));

/** Protect callers even when a custom observer violates the no-throw contract. */
export async function emitObservation(context: ObservationContext | undefined, event: Omit<Observation, 'correlationId'>, ids?: InternalIds): Promise<void> {
  try { await context?.observer?.record({ ...event, correlationId: context.correlationId }, ids); } catch { /* best effort */ }
}

/** Instrument a business operation while retaining its result and original error unchanged. */
export async function observeOperation<T>(context: ObservationContext | undefined, operation: Pick<Observation, 'event' | 'stage'>,
  ids: InternalIds | undefined, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    const result = await run();
    await emitObservation(context, { ...operation, outcome: 'completed', status: 200, durationMs: performance.now() - started }, ids);
    return result;
  } catch (error) {
    await emitObservation(context, { ...operation, outcome: 'failed', status: error instanceof SaasError ? error.status : 503,
      code: error instanceof SaasError ? observationCode(error.code) : 'UNEXPECTED_ERROR', durationMs: performance.now() - started }, ids);
    throw error;
  }
}

/** Backward-compatible injectable API callback with the same strict boundary. */
export type ApiEvent = { correlationId: string; route: typeof ROUTES[number]; status: number; durationMs: number; code?: string; version: 'saas-01' };
export type ApiTelemetry = (event: ApiEvent) => void | Promise<void>;
export function emitApiEvent(sink: ApiTelemetry | undefined, event: ApiEvent): void {
  try {
    const safe = sanitized({ ...event, event: 'http', stage: 'http', outcome: event.status >= 400 ? 'failed' : 'completed' });
    void Promise.resolve(sink?.({ correlationId: safe.correlationId!, route: safe.route!, status: safe.status, durationMs: safe.durationMs,
      ...(safe.code ? { code: safe.code } : {}), version: 'saas-01' })).catch(() => {});
  } catch { /* best effort sink */ }
}
