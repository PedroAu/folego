export const MEASUREMENT_SCHEMA_VERSION = 'saas06-local-result-v1' as const;
export const PROTOCOL_SCHEMA_VERSION = 'saas06-m1-protocol-v1' as const;

export const AUTHORIZATION_STATES = ['pending', 'blocked'] as const;
export const MEASUREMENT_STATES = ['not_measured', 'inconclusive', 'confirmed_success'] as const;
export const RESULT_VERDICTS = ['PASS_LOCAL_SCOPE_ONLY', 'FAIL', 'INCONCLUSIVE', 'ABORTED'] as const;
export const OUTCOMES = ['confirmed_success', 'expected_rejection', 'unexpected_failure', 'incomplete'] as const;

export type AuthorizationState = (typeof AUTHORIZATION_STATES)[number];
export type MeasurementState = (typeof MEASUREMENT_STATES)[number];
export type ResultVerdict = (typeof RESULT_VERDICTS)[number];
export type AttemptOutcome = (typeof OUTCOMES)[number];

export type MeasurementLimits = Readonly<{
  functionalAttempts: 16;
  negativeCasesMaximum: 8;
  adapterCallsMaximum: 32;
  concurrencyMaximum: 1;
  operationWatchdogMs: 10_000;
  runWatchdogMs: 120_000;
  artifactBytesMaximum: 16_777_216;
}>;

export type ProposedProtocol = Readonly<{
  schema_version: typeof PROTOCOL_SCHEMA_VERSION;
  story: 'SAAS-06-D08-M0';
  gate: 'M1';
  authorization: 'pending';
  executable: false;
  mode: 'local-synthetic-in-process';
  fixture_seed: 'saas06-m1-fixture-v1';
  variants: readonly ['V0', 'V1'];
  accounts: readonly ['A', 'B'];
  cases: readonly string[];
  limits: MeasurementLimits;
  browser_matrix: Readonly<{
    state: 'not_measured';
    engines: readonly ['chromium', 'webkit'];
    widths: readonly [320, 390, 1440];
    height: 900;
  }>;
  excluded: readonly string[];
}>;

export type CountSet = Readonly<{
  planned: number;
  attempted: number;
  completed: number;
  confirmed_success: number;
  expected_rejection: number;
  unexpected_failure: number;
  incomplete: number;
  not_started: number;
}>;

export type TelemetrySet = Readonly<{
  expected: number;
  received_unique: number;
  missing: number;
  duplicates: number;
  orphans: number;
  restarts: number;
  overflow: number;
  redaction_pass: boolean;
}>;

export type MeasurementResultContract = Readonly<{
  verdict: ResultVerdict;
  counts: CountSet;
  telemetry: TelemetrySet;
  samples: readonly MeasurementSample[];
  observations: readonly MeasurementObservation[];
  partitions: readonly MeasurementPartition[];
  not_measured: readonly string[];
}>;

export const RESULT_EXCLUSIONS = Object.freeze([
  'public_identity', 'worker_runtime', 'browser_matrix', 'backup', 'restore', 'rto', 'rpo', 'alerts',
  'staging_capacity', 'provider_cost', 'billed_cpu', 'absolute_peak_memory',
] as const);
export const RESULT_JOURNEYS = ['identity-double', 'read-current', 'save', 'history', 'negative-control'] as const;
export const RESULT_GROUPS = ['setup', 'functional', 'negative-control'] as const;
export const ORACLE_CODES = ['IDENTITY_EXPECTATION_MET', 'SNAPSHOT_CONFIRMED', 'READ_SAVE_HISTORY_CONFIRMED',
  'CROSS_ACCOUNT_REFUSED', 'REPLAY_CAS_CONFIRMED', 'BODY_LIMITER_REFUSED_SAFELY', 'OBSERVATION_LOSS_VISIBLE_AND_REDACTED'] as const;
const SAMPLE_ORACLE_CODES = [...ORACLE_CODES, 'IDENTITY_EXPECTATION_FAILED'] as const;
type AttemptScope = Readonly<{
  attempt_id: string;
  group: (typeof RESULT_GROUPS)[number];
  journey: (typeof RESULT_JOURNEYS)[number];
  variant: 'V0' | 'V1';
  account: 'A' | 'B';
}>;
export type MeasurementSample = AttemptScope & Readonly<{
  outcome: AttemptOutcome;
  duration_ms: number | null;
  correlation_present: boolean;
  oracle_pass: boolean | null;
  oracle_code: (typeof SAMPLE_ORACLE_CODES)[number] | null;
}>;
export type MeasurementObservation = Readonly<{
  event_id: string;
  attempt_id: string;
  kind: 'attempt' | 'observation' | 'telemetry-gap';
  phase: 'started' | AttemptOutcome;
  correlation_present: boolean;
}>;
export type MeasurementPartition = Readonly<{
  group: AttemptScope['group']; journey: AttemptScope['journey']; variant: AttemptScope['variant'];
  account: AttemptScope['account']; counts: CountSet;
}>;
// The future authorized caller supplies a separately frozen agenda, never one inferred from samples.
// This is an evidence contract, not an executable plan or an authorization receipt.
export type MeasurementAgenda = Readonly<{
  attempts: readonly (AttemptScope & Readonly<{
    expected_outcome: 'confirmed_success' | 'expected_rejection';
    oracle_code: (typeof ORACLE_CODES)[number];
    adapter_calls: number;
  }>)[];
  expected_events: readonly Readonly<{
    event_id: string; attempt_id: string; kind: MeasurementObservation['kind'];
  }>[];
}>;

export type ResultSemanticValidation = Readonly<{
  valid: boolean;
  state: MeasurementState;
  issues: readonly string[];
}>;

export type ContractRefusal = Readonly<{
  kind: 'refusal';
  code:
    | 'M0_SOURCE_ONLY'
    | 'AUTHORIZATION_EXTERNAL_REQUIRED'
    | 'COMMAND_INVALID'
    | 'PROTOCOL_INVALID'
    | 'REMOTE_INPUT_REJECTED';
  state: 'blocked';
  message: string;
}>;

export type ContractDescription = Readonly<{
  kind: 'description';
  schema_version: typeof PROTOCOL_SCHEMA_VERSION;
  story: 'SAAS-06-D08-M0';
  prepared_gate: 'M0';
  future_gate: 'M1';
  state: 'not_measured';
  executable: false;
}>;

export type ProtocolValidation =
  | Readonly<{ kind: 'validation'; valid: true; state: 'blocked'; protocol: ProposedProtocol }>
  | Readonly<{ kind: 'validation'; valid: false; state: 'blocked'; issues: readonly string[] }>;

export type ParsedCommand =
  | Readonly<{ name: 'describe'; json: true }>
  | Readonly<{ name: 'validate-protocol'; json: true; protocolPath: string }>
  | Readonly<{ name: 'run-local'; json: true; synthetic: true; protocolPath: string; runDir: string }>
  | Readonly<{ name: 'summarize'; json: true; runDir: string }>;

const EXACT_LIMITS: MeasurementLimits = Object.freeze({
  functionalAttempts: 16,
  negativeCasesMaximum: 8,
  adapterCallsMaximum: 32,
  concurrencyMaximum: 1,
  operationWatchdogMs: 10_000,
  runWatchdogMs: 120_000,
  artifactBytesMaximum: 16_777_216,
});

const REQUIRED_CASES = Object.freeze([
  'empty-state',
  'small-filled-state',
  'local-auth-double',
  'read-save-history',
  'cross-account',
  'replay-cas',
  'body-limiter',
  'telemetry-loss',
] as const);
const REQUIRED_EXCLUSIONS = Object.freeze([
  'public-identity', 'worker-runtime', 'browser-execution', 'backup', 'restore', 'alerts', 'staging',
  'provider', 'credentials', 'real-data', 'slo', 'rto', 'rpo', 'capacity', 'cost',
] as const);

const FORBIDDEN_PATH_FRAGMENT = /(?:^|[/\\])(?:\.env|\.\.|~)(?:[/\\]|$)|^[a-z][a-z0-9+.-]*:\/\//i;
const SAFE_RELATIVE_PATH = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,239}$/;

export function isSafeLocalRelativePath(value: string): boolean {
  return SAFE_RELATIVE_PATH.test(value) && !value.startsWith('/') && !value.includes('\\') && !FORBIDDEN_PATH_FRAGMENT.test(value);
}

export function refuse(code: ContractRefusal['code'], message: string): ContractRefusal {
  return Object.freeze({ kind: 'refusal', code, state: 'blocked', message });
}

export function reconcileCounts(input: Omit<CountSet, 'completed' | 'not_started'>): CountSet {
  const keys = ['planned', 'attempted', 'confirmed_success', 'expected_rejection', 'unexpected_failure', 'incomplete'] as const;
  let captured: unknown[];
  try {
    // Closed own data properties only: getters are never invoked, including on rejected extras.
    // Reflect once per boundary and once per field; proxy failures never echo their exception.
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new TypeError('COUNT_INPUT_INVALID');
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length || ownKeys.some(key => !(keys as readonly PropertyKey[]).includes(key))) throw new TypeError('COUNT_INPUT_INVALID');
    captured = keys.map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('COUNT_INPUT_INVALID');
      return descriptor.value as unknown;
    });
  } catch {
    throw new TypeError('COUNT_INPUT_INVALID');
  }
  const values = captured as number[];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0)) throw new TypeError('COUNT_INVALID');
  const [planned, attempted, confirmedSuccess, expectedRejection, unexpectedFailure, incomplete] = values;
  const completed = confirmedSuccess + expectedRejection + unexpectedFailure;
  if (attempted !== completed + incomplete) throw new TypeError('ATTEMPT_DENOMINATOR_INVALID');
  if (planned < attempted) throw new TypeError('PLANNED_DENOMINATOR_INVALID');
  if (!Number.isSafeInteger(completed)) throw new TypeError('COUNT_INVALID');
  return Object.freeze({ planned, attempted, completed, confirmed_success: confirmedSuccess, expected_rejection: expectedRejection,
    unexpected_failure: unexpectedFailure, incomplete, not_started: planned - attempted });
}

const COUNT_KEYS = ['planned', 'attempted', 'completed', 'confirmed_success', 'expected_rejection', 'unexpected_failure', 'incomplete', 'not_started'] as const;
const TELEMETRY_KEYS = ['expected', 'received_unique', 'missing', 'duplicates', 'orphans', 'restarts', 'overflow', 'redaction_pass'] as const;
const SCOPE_KEYS = ['attempt_id', 'group', 'journey', 'variant', 'account'] as const;
const TECHNICAL_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const EVENT_ID = /^[a-z0-9][a-z0-9-]{0,95}$/;

function isCount(value: unknown): value is number { return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000; }
function validCounts(value: unknown): value is CountSet {
  return isRecord(value) && hasExactKeys(value, COUNT_KEYS) && COUNT_KEYS.every(key => isCount(value[key]));
}
function validScope(value: Record<string, unknown>): boolean {
  return typeof value.attempt_id === 'string' && TECHNICAL_ID.test(value.attempt_id)
    && RESULT_GROUPS.some(group => group === value.group) && RESULT_JOURNEYS.some(journey => journey === value.journey)
    && (value.variant === 'V0' || value.variant === 'V1') && (value.account === 'A' || value.account === 'B');
}
function partitionKey(value: Pick<AttemptScope, 'group' | 'journey' | 'variant' | 'account'>): string {
  return `${value.group}/${value.journey}/${value.variant}/${value.account}`;
}
function validAgenda(value: unknown): value is MeasurementAgenda {
  if (!isRecord(value) || !hasExactKeys(value, ['attempts', 'expected_events'])
    || !Array.isArray(value.attempts) || value.attempts.length < 20 || value.attempts.length > 32
    || !Array.isArray(value.expected_events) || value.expected_events.length > 256) return false;
  const ids = new Set<string>();
  let calls = 0;
  for (const attempt of value.attempts) {
    if (!isRecord(attempt) || !hasExactKeys(attempt, [...SCOPE_KEYS, 'expected_outcome', 'oracle_code', 'adapter_calls'])
      || !validScope(attempt) || ids.has(attempt.attempt_id as string)
      || !['confirmed_success', 'expected_rejection'].includes(attempt.expected_outcome as string)
      || !ORACLE_CODES.some(code => code === attempt.oracle_code)
      || !isCount(attempt.adapter_calls) || attempt.adapter_calls < 1) return false;
    ids.add(attempt.attempt_id as string);
    calls += attempt.adapter_calls;
  }
  if (calls > EXACT_LIMITS.adapterCallsMaximum) return false;
  const attempts = value.attempts as MeasurementAgenda['attempts'];
  const functional = attempts.filter(attempt => attempt.group === 'functional');
  if (functional.length !== EXACT_LIMITS.functionalAttempts) return false;
  // One of each functional journey per account/variant; a repeated operation cannot replace missing coverage.
  const journeyOracles = { 'identity-double': 'IDENTITY_EXPECTATION_MET', 'read-current': 'SNAPSHOT_CONFIRMED',
    save: 'READ_SAVE_HISTORY_CONFIRMED', history: 'READ_SAVE_HISTORY_CONFIRMED' } as const;
  for (const variant of ['V0', 'V1']) for (const account of ['A', 'B']) {
    for (const [journey, oracle] of Object.entries(journeyOracles)) {
      const matches = functional.filter(attempt => attempt.variant === variant && attempt.account === account && attempt.journey === journey);
      if (matches.length !== 1 || matches[0].expected_outcome !== 'confirmed_success' || matches[0].oracle_code !== oracle) return false;
    }
  }
  const negatives = attempts.filter(attempt => attempt.group === 'negative-control');
  if (negatives.length < 4 || negatives.length > EXACT_LIMITS.negativeCasesMaximum || negatives.some(attempt => attempt.journey !== 'negative-control')) return false;
  if (['CROSS_ACCOUNT_REFUSED', 'REPLAY_CAS_CONFIRMED', 'BODY_LIMITER_REFUSED_SAFELY', 'OBSERVATION_LOSS_VISIBLE_AND_REDACTED']
    .some(code => !negatives.some(attempt => attempt.oracle_code === code))) return false;
  const eventIds = new Set<string>();
  const expectedEvents = value.expected_events;
  for (const event of expectedEvents) {
    if (!isRecord(event) || !hasExactKeys(event, ['event_id', 'attempt_id', 'kind'])
      || typeof event.event_id !== 'string' || !EVENT_ID.test(event.event_id) || eventIds.has(event.event_id)
      || !ids.has(event.attempt_id as string) || !['attempt', 'observation', 'telemetry-gap'].includes(event.kind as string)) return false;
    eventIds.add(event.event_id);
  }
  return attempts.every(attempt => ['attempt', 'observation'].every(kind => expectedEvents.some(
    (event: MeasurementAgenda['expected_events'][number]) => event.attempt_id === attempt.attempt_id && event.kind === kind)));
}

/** Structural schema validation still precedes this check; missing agenda always prevents confirmation. */
export function validateResultSemantics(result: unknown, independentAgenda?: unknown): ResultSemanticValidation {
  const issues: string[] = [];
  const invalid = (issue: string): ResultSemanticValidation => Object.freeze({ valid: false, state: 'inconclusive', issues: Object.freeze([issue]) });
  if (!isRecord(result) || !validCounts(result.counts) || !isRecord(result.telemetry)) return invalid('RESULT_STRUCTURE_INVALID');
  const rawTelemetry = result.telemetry;
  if (!hasExactKeys(rawTelemetry, TELEMETRY_KEYS) || !TELEMETRY_KEYS.filter(key => key !== 'redaction_pass').every(key => isCount(rawTelemetry[key]))
    || typeof rawTelemetry.redaction_pass !== 'boolean' || !RESULT_VERDICTS.some(verdict => verdict === result.verdict)) return invalid('RESULT_STRUCTURE_INVALID');
  const counts = result.counts;
  const telemetry = result.telemetry as TelemetrySet;
  if (counts.attempted !== counts.confirmed_success + counts.expected_rejection + counts.unexpected_failure + counts.incomplete) issues.push('ATTEMPT_DENOMINATOR_INVALID');
  if (counts.completed !== counts.attempted - counts.incomplete) issues.push('COMPLETED_DENOMINATOR_INVALID');
  if (counts.not_started !== counts.planned - counts.attempted || counts.planned < counts.attempted) issues.push('PLANNED_DENOMINATOR_INVALID');
  if (telemetry.missing !== telemetry.expected - telemetry.received_unique || telemetry.received_unique > telemetry.expected) issues.push('TELEMETRY_DENOMINATOR_INVALID');
  const exclusions = result.not_measured;
  if (!Array.isArray(exclusions) || exclusions.length !== RESULT_EXCLUSIONS.length
    || new Set(exclusions).size !== RESULT_EXCLUSIONS.length || RESULT_EXCLUSIONS.some(item => !exclusions.includes(item))) issues.push('NOT_MEASURED_INVENTORY_REQUIRED');
  const samplesValid = Array.isArray(result.samples) && result.samples.length === counts.attempted && result.samples.length <= 32
    && result.samples.every(sample => isRecord(sample)
      && hasExactKeys(sample, [...SCOPE_KEYS, 'outcome', 'duration_ms', 'correlation_present', 'oracle_pass', 'oracle_code']) && validScope(sample)
      && OUTCOMES.some(outcome => outcome === sample.outcome) && typeof sample.correlation_present === 'boolean'
      && (sample.oracle_pass === null || typeof sample.oracle_pass === 'boolean')
      && (sample.oracle_code === null || SAMPLE_ORACLE_CODES.some(code => code === sample.oracle_code))
      && (sample.oracle_code !== 'IDENTITY_EXPECTATION_FAILED'
        || (sample.journey === 'identity-double' && sample.oracle_pass === false && sample.outcome === 'unexpected_failure'))
      && (sample.outcome === 'incomplete' ? sample.duration_ms === null && sample.oracle_pass === null && sample.oracle_code === null
        : typeof sample.duration_ms === 'number' && Number.isFinite(sample.duration_ms) && sample.duration_ms >= 0 && sample.duration_ms <= EXACT_LIMITS.operationWatchdogMs && typeof sample.oracle_pass === 'boolean' && sample.oracle_code !== null));
  if (!samplesValid) issues.push('SAMPLES_INVALID');
  const samples = samplesValid ? result.samples as MeasurementSample[] : [];
  if (new Set(samples.map(sample => sample.attempt_id)).size !== samples.length) issues.push('SAMPLE_IDS_NOT_UNIQUE');
  for (const outcome of OUTCOMES) if (samples.filter(sample => sample.outcome === outcome).length !== counts[outcome]) issues.push('SAMPLE_OUTCOMES_INCOHERENT');
  const agendaValid = validAgenda(independentAgenda);
  if (!agendaValid) issues.push('INDEPENDENT_AGENDA_REQUIRED');
  else {
    const agenda = independentAgenda;
    if (counts.planned !== agenda.attempts.length) issues.push('AGENDA_PLANNED_INCOHERENT');
    for (const sample of samples) {
      const planned = agenda.attempts.find(attempt => attempt.attempt_id === sample.attempt_id);
      if (!planned || partitionKey(planned) !== partitionKey(sample)) issues.push('SAMPLE_AGENDA_MISMATCH');
      if (result.verdict === 'PASS_LOCAL_SCOPE_ONLY' && planned
        && (sample.outcome !== planned.expected_outcome || sample.oracle_pass !== true || sample.oracle_code !== planned.oracle_code || sample.correlation_present !== true)) issues.push('PASS_ORACLE_OR_CORRELATION_MISSING');
    }
    const partitionsValid = Array.isArray(result.partitions) && result.partitions.length <= 32 && result.partitions.every(partition => isRecord(partition)
      && hasExactKeys(partition, ['group', 'journey', 'variant', 'account', 'counts']) && validScope({ ...partition, attempt_id: 'partition' }) && validCounts(partition.counts));
    const partitions = partitionsValid ? result.partitions as MeasurementPartition[] : [];
    const keys = new Set(agenda.attempts.map(partitionKey));
    if (!partitionsValid || partitions.length !== keys.size || new Set(partitions.map(partitionKey)).size !== keys.size) issues.push('PARTITIONS_INVALID');
    for (const key of keys) {
      const segment = samples.filter(sample => partitionKey(sample) === key);
      const planned = agenda.attempts.filter(attempt => partitionKey(attempt) === key).length;
      if (segment.length > planned) { issues.push('PARTITION_COUNTS_INCOHERENT'); continue; }
      const expected = reconcileCounts({ planned, attempted: segment.length,
        confirmed_success: segment.filter(sample => sample.outcome === 'confirmed_success').length,
        expected_rejection: segment.filter(sample => sample.outcome === 'expected_rejection').length,
        unexpected_failure: segment.filter(sample => sample.outcome === 'unexpected_failure').length,
        incomplete: segment.filter(sample => sample.outcome === 'incomplete').length });
      const partition = partitions.find(candidate => partitionKey(candidate) === key);
      if (!partition || COUNT_KEYS.some(count => partition.counts[count] !== expected[count])) issues.push('PARTITION_COUNTS_INCOHERENT');
    }
    const observationsValid = Array.isArray(result.observations) && result.observations.length <= 256 && result.observations.every(event => isRecord(event)
      && hasExactKeys(event, ['event_id', 'attempt_id', 'kind', 'phase', 'correlation_present'])
      && typeof event.event_id === 'string' && EVENT_ID.test(event.event_id) && typeof event.attempt_id === 'string' && TECHNICAL_ID.test(event.attempt_id)
      && ['attempt', 'observation', 'telemetry-gap'].includes(event.kind as string)
      && ['started', ...OUTCOMES].includes(event.phase as string) && typeof event.correlation_present === 'boolean');
    if (!observationsValid) issues.push('OBSERVATIONS_INVALID');
    const observations = observationsValid ? result.observations as MeasurementObservation[] : [];
    const seen = new Set<string>();
    let duplicates = 0;
    let orphans = 0;
    for (const event of observations) {
      const expected = agenda.expected_events.find(candidate => candidate.event_id === event.event_id && candidate.kind === event.kind && candidate.attempt_id === event.attempt_id);
      if (!expected) { orphans++; continue; }
      if (seen.has(event.event_id)) { duplicates++; continue; }
      seen.add(event.event_id);
      const sample = samples.find(candidate => candidate.attempt_id === event.attempt_id);
      if (!sample || (event.kind === 'attempt' ? event.phase !== 'started' || event.correlation_present
        : event.phase !== sample.outcome || event.correlation_present !== sample.correlation_present)) issues.push('OBSERVATION_SAMPLE_MISMATCH');
    }
    if (telemetry.expected !== agenda.expected_events.length || telemetry.received_unique !== seen.size
      || telemetry.missing !== agenda.expected_events.length - seen.size || telemetry.duplicates !== duplicates || telemetry.orphans !== orphans) issues.push('TELEMETRY_AGENDA_INCOHERENT');
    if (result.verdict === 'PASS_LOCAL_SCOPE_ONLY' && samples.some(sample => !observations.some(event => event.attempt_id === sample.attempt_id && event.kind === 'observation' && event.phase === sample.outcome && event.correlation_present))) issues.push('PASS_OBSERVATION_MISSING');
  }
  if (result.verdict === 'PASS_LOCAL_SCOPE_ONLY') {
    if (counts.attempted === 0 || counts.confirmed_success === 0 || counts.unexpected_failure !== 0 || counts.incomplete !== 0 || counts.not_started !== 0) issues.push('PASS_COUNTS_INCOHERENT');
    if (!telemetry.redaction_pass || telemetry.missing !== 0 || telemetry.duplicates !== 0 || telemetry.orphans !== 0 || telemetry.restarts !== 0 || telemetry.overflow !== 0) issues.push('PASS_TELEMETRY_INCOHERENT');
  }
  const state: MeasurementState = result.verdict === 'PASS_LOCAL_SCOPE_ONLY' && issues.length === 0
    ? 'confirmed_success'
    : counts.attempted === 0 ? 'not_measured' : 'inconclusive';
  return Object.freeze({ valid: issues.length === 0, state, issues: Object.freeze(issues) });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Reflect.ownKeys(value);
  return actual.length === expected.length && expected.every(key => Object.hasOwn(value, key)
    && Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'));
}

export function validateProposedProtocol(value: unknown): ProtocolValidation {
  const issues: string[] = [];
  const topKeys = ['schema_version', 'story', 'gate', 'authorization', 'executable', 'mode', 'fixture_seed', 'variants', 'accounts', 'cases', 'limits', 'browser_matrix', 'excluded'];
  if (!isRecord(value)) return { kind: 'validation', valid: false, state: 'blocked', issues: ['PROTOCOL_OBJECT_REQUIRED'] };
  if (!hasExactKeys(value, topKeys)) issues.push('PROTOCOL_KEYS_INVALID');
  if (value.schema_version !== PROTOCOL_SCHEMA_VERSION) issues.push('SCHEMA_VERSION_INVALID');
  if (value.story !== 'SAAS-06-D08-M0' || value.gate !== 'M1') issues.push('SCOPE_INVALID');
  if (value.authorization !== 'pending' || value.executable !== false) issues.push('EXTERNAL_AUTHORIZATION_REQUIRED');
  if (value.mode !== 'local-synthetic-in-process' || value.fixture_seed !== 'saas06-m1-fixture-v1') issues.push('MODE_INVALID');
  if (JSON.stringify(value.variants) !== JSON.stringify(['V0', 'V1'])) issues.push('VARIANTS_INVALID');
  if (JSON.stringify(value.accounts) !== JSON.stringify(['A', 'B'])) issues.push('ACCOUNTS_INVALID');
  const cases = value.cases;
  if (!Array.isArray(cases) || JSON.stringify(cases) !== JSON.stringify(REQUIRED_CASES)) issues.push('CASES_INCOMPLETE');
  const limits = value.limits;
  if (!isRecord(limits) || !hasExactKeys(limits, Object.keys(EXACT_LIMITS)) || Object.entries(EXACT_LIMITS).some(([key, expected]) => limits[key] !== expected)) issues.push('LIMITS_INVALID');
  const browserMatrix = value.browser_matrix;
  if (!isRecord(browserMatrix)
    || !hasExactKeys(browserMatrix, ['state', 'engines', 'widths', 'height'])
    || browserMatrix.state !== 'not_measured'
    || JSON.stringify(browserMatrix.engines) !== JSON.stringify(['chromium', 'webkit'])
    || JSON.stringify(browserMatrix.widths) !== JSON.stringify([320, 390, 1440])
    || browserMatrix.height !== 900) issues.push('BROWSER_NOT_MEASURED_REQUIRED');
  if (!Array.isArray(value.excluded) || JSON.stringify(value.excluded) !== JSON.stringify(REQUIRED_EXCLUSIONS)) issues.push('EXCLUSIONS_REQUIRED');
  return issues.length
    ? { kind: 'validation', valid: false, state: 'blocked', issues: Object.freeze(issues) }
    : { kind: 'validation', valid: true, state: 'blocked', protocol: value as ProposedProtocol };
}

