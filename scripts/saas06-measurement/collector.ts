import { reconcileCounts, RESULT_GROUPS, type AttemptOutcome, type CountSet, type MeasurementObservation } from './contracts.ts';

export const EVIDENCE_EVENT_KINDS = ['attempt', 'observation', 'telemetry-gap'] as const;
export const JOURNEYS = ['identity-double', 'read-current', 'save', 'history', 'negative-control'] as const;
export const VARIANTS = ['V0', 'V1'] as const;
export const SYNTHETIC_ACCOUNTS = ['A', 'B'] as const;

type EvidenceEventKind = (typeof EVIDENCE_EVENT_KINDS)[number];
type Journey = (typeof JOURNEYS)[number];
type Variant = (typeof VARIANTS)[number];
type SyntheticAccount = (typeof SYNTHETIC_ACCOUNTS)[number];

export type MonotonicClock = Readonly<{ nowMs(): number; nowIso(): string }>;
export type AttemptInput = Readonly<{
  attemptId: string;
  group: (typeof RESULT_GROUPS)[number];
  journey: Journey;
  variant: Variant;
  account: SyntheticAccount;
}>;
export type EvidenceEvent = Readonly<{
  event_id: string;
  kind: EvidenceEventKind;
  attempt_id: string;
  group: string;
  journey: Journey;
  variant: Variant;
  account: SyntheticAccount;
  phase: 'started' | AttemptOutcome;
  monotonic_ms: number;
  observed_at: string;
  correlation_present: boolean;
  observation_code?: 'EXPECTED' | 'REJECTED' | 'MISSING' | 'DUPLICATE' | 'ORPHAN' | 'OVERFLOW' | 'RESTARTED';
}>;

export type TelemetryCounts = Readonly<{
  expected: number;
  received_unique: number;
  missing: number;
  duplicates: number;
  orphans: number;
  restarts: number;
  overflow: number;
  redaction_pass: boolean;
}>;

const IDENTIFIER = /^[a-z0-9][a-z0-9-]{0,63}$/;

function validClockValue(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new TypeError('MONOTONIC_CLOCK_INVALID');
  return value;
}

function validIso(value: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) throw new TypeError('UTC_CLOCK_INVALID');
  const normalized = value.includes('.') ? value.replace(/\.(\d{1,3})Z$/, (_, fraction: string) => `.${fraction.padEnd(3, '0')}Z`) : value.replace('Z', '.000Z');
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== normalized) throw new TypeError('UTC_CLOCK_INVALID');
  return value;
}

function closedAttempt(input: AttemptInput): AttemptInput {
  const { attemptId, group, journey, variant, account } = input;
  if (typeof attemptId !== 'string' || !IDENTIFIER.test(attemptId)) throw new TypeError('ATTEMPT_ID_INVALID');
  if (!RESULT_GROUPS.includes(group)) throw new TypeError('ATTEMPT_SCOPE_INVALID');
  if (!JOURNEYS.includes(journey) || !VARIANTS.includes(variant) || !SYNTHETIC_ACCOUNTS.includes(account)) throw new TypeError('ATTEMPT_SCOPE_INVALID');
  return Object.freeze({ attemptId, group, journey, variant, account });
}

export class MeasurementCollector {
  readonly #clock: MonotonicClock;
  readonly #planned: number;
  readonly #events: EvidenceEvent[] = [];
  readonly #open = new Map<string, AttemptInput>();
  readonly #outcomes: Record<AttemptOutcome, number> = { confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 };
  #telemetry: TelemetryCounts = Object.freeze({ expected: 0, received_unique: 0, missing: 0, duplicates: 0, orphans: 0, restarts: 0, overflow: 0, redaction_pass: true });
  #lastMonotonicMs = -1;
  #lastUtcMs = Number.NEGATIVE_INFINITY;
  #faulted = false;
  #transitioning = false;

  constructor(options: Readonly<{ clock: MonotonicClock; planned: number }>) {
    if (!Number.isSafeInteger(options.planned) || options.planned < 0 || options.planned > 32) throw new TypeError('PLANNED_INVALID');
    this.#clock = options.clock;
    this.#planned = options.planned;
  }

  start(raw: AttemptInput): EvidenceEvent {
    this.#assertWritable();
    const input = closedAttempt(raw);
    if (this.#open.has(input.attemptId) || this.#events.some(event => event.attempt_id === input.attemptId)) throw new TypeError('ATTEMPT_DUPLICATE');
    if (this.#events.filter(event => event.phase === 'started').length >= this.#planned) throw new TypeError('PLANNED_EXCEEDED');
    const event = this.#prepareEvent(input, 'started', false);
    this.#open.set(input.attemptId, input);
    this.#commitEvent(event);
    return event;
  }

  finish(attemptId: string, outcome: AttemptOutcome, correlationPresent: boolean): EvidenceEvent {
    this.#assertWritable();
    const input = this.#open.get(attemptId);
    if (!input) throw new TypeError('ATTEMPT_NOT_OPEN');
    if (!['confirmed_success', 'expected_rejection', 'unexpected_failure', 'incomplete'].includes(outcome)) throw new TypeError('OUTCOME_INVALID');
    if (typeof correlationPresent !== 'boolean') throw new TypeError('CORRELATION_INVALID');
    const event = this.#prepareEvent(input, outcome, correlationPresent);
    this.#open.delete(attemptId);
    this.#outcomes[outcome] += 1;
    this.#commitEvent(event);
    return event;
  }

  reconcileTelemetry(input: Omit<TelemetryCounts, 'missing'>): TelemetryCounts {
    this.#assertWritable();
    // Reject extras rather than echoing caller-owned data through a typed object spread.
    const keys = ['expected', 'received_unique', 'duplicates', 'orphans', 'restarts', 'overflow', 'redaction_pass'];
    if (!input || Reflect.ownKeys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(input, key) ?? {}, 'value'))) throw new TypeError('TELEMETRY_KEYS_INVALID');
    const numeric = [input.expected, input.received_unique, input.duplicates, input.orphans, input.restarts, input.overflow];
    if (numeric.some(value => !Number.isSafeInteger(value) || value < 0) || input.received_unique > input.expected || typeof input.redaction_pass !== 'boolean') throw new TypeError('TELEMETRY_COUNTS_INVALID');
    this.#telemetry = Object.freeze({ expected: input.expected, received_unique: input.received_unique,
      missing: input.expected - input.received_unique, duplicates: input.duplicates, orphans: input.orphans,
      restarts: input.restarts, overflow: input.overflow, redaction_pass: input.redaction_pass });
    return this.#telemetry;
  }

  counts(): CountSet {
    const attempted = this.#events.filter(event => event.phase === 'started').length;
    return reconcileCounts({
      planned: this.#planned,
      attempted,
      confirmed_success: this.#outcomes.confirmed_success,
      expected_rejection: this.#outcomes.expected_rejection,
      unexpected_failure: this.#outcomes.unexpected_failure,
      incomplete: this.#outcomes.incomplete + this.#open.size,
    });
  }

  telemetry(): TelemetryCounts { return this.#telemetry; }
  events(): readonly EvidenceEvent[] { return Object.freeze(this.#events.slice()); }
  observations(): readonly MeasurementObservation[] {
    return Object.freeze(this.#events.map(event => Object.freeze({ event_id: event.event_id, attempt_id: event.attempt_id,
      kind: event.kind, phase: event.phase, correlation_present: event.correlation_present })));
  }
  observationState(): 'collecting' | 'inconclusive' { return this.#faulted ? 'inconclusive' : 'collecting'; }

  #assertWritable(): void {
    if (this.#faulted || this.#transitioning) throw new TypeError('COLLECTOR_OBSERVATION_FAILED');
  }

  #prepareEvent(input: AttemptInput, phase: EvidenceEvent['phase'], correlationPresent: boolean): EvidenceEvent {
    this.#transitioning = true;
    try {
      const monotonicMs = validClockValue(this.#clock.nowMs());
      const observedAt = validIso(this.#clock.nowIso());
      // UTC is timeline-only. Either clock moving backwards is an explicit discontinuity.
      if (monotonicMs < this.#lastMonotonicMs || Date.parse(observedAt) < this.#lastUtcMs) throw new TypeError('CLOCK_DISCONTINUITY');
      return Object.freeze({
        event_id: `${input.attemptId}-${phase === 'started' ? 'start' : 'end'}`,
        kind: phase === 'started' ? 'attempt' : 'observation',
        attempt_id: input.attemptId,
        group: input.group,
        journey: input.journey,
        variant: input.variant,
        account: input.account,
        phase,
        monotonic_ms: monotonicMs,
        observed_at: observedAt,
        correlation_present: correlationPresent,
      });
    } catch {
      this.#faulted = true;
      // A fault is sticky: prior completed outcomes remain evidence, open work stays incomplete.
      this.#telemetry = Object.freeze({ expected: this.#telemetry.expected, received_unique: this.#telemetry.received_unique,
        missing: this.#telemetry.missing, duplicates: this.#telemetry.duplicates, orphans: this.#telemetry.orphans,
        restarts: this.#telemetry.restarts, overflow: this.#telemetry.overflow, redaction_pass: false });
      throw new TypeError('COLLECTOR_OBSERVATION_FAILED');
    } finally {
      this.#transitioning = false;
    }
  }

  #commitEvent(event: EvidenceEvent): void {
    this.#events.push(event);
    this.#lastMonotonicMs = event.monotonic_ms;
    this.#lastUtcMs = Date.parse(event.observed_at);
  }
}

