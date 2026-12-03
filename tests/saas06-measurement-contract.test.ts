import assert from 'node:assert/strict';
import test from 'node:test';
import protocol from '../scripts/saas06-measurement/protocol-m1.proposed.json' with { type: 'json' };
import { dispatchPreparedCommand, parseMeasurementCommand, validateMeasurementProtocol } from '../scripts/saas06-measurement.ts';
import { reconcileCounts, RESULT_EXCLUSIONS, validateResultSemantics, type MeasurementAgenda, type MeasurementResultContract,
  type MeasurementSample, type MeasurementPartition } from '../scripts/saas06-measurement/contracts.ts';
import { MeasurementCollector } from '../scripts/saas06-measurement/collector.ts';

// Synthetic future test inputs, not a run, receipt, approved M1 agenda, or observed baseline.
function independentAgenda(): MeasurementAgenda {
  const attempts: MeasurementAgenda['attempts'][number][] = [];
  const journeys = ['identity-double', 'read-current', 'save', 'history'] as const;
  for (const variant of ['V0', 'V1'] as const) for (const account of ['A', 'B'] as const) for (const journey of journeys) {
    attempts.push({ attempt_id: `${variant.toLowerCase()}-${account.toLowerCase()}-${journey}`, group: 'functional', journey, variant, account,
      expected_outcome: 'confirmed_success', adapter_calls: 1,
      oracle_code: journey === 'identity-double' ? 'IDENTITY_EXPECTATION_MET' : journey === 'read-current' ? 'SNAPSHOT_CONFIRMED' : 'READ_SAVE_HISTORY_CONFIRMED' });
  }
  const controls = ['CROSS_ACCOUNT_REFUSED', 'REPLAY_CAS_CONFIRMED', 'BODY_LIMITER_REFUSED_SAFELY', 'OBSERVATION_LOSS_VISIBLE_AND_REDACTED'] as const;
  controls.forEach((oracle_code, index) => attempts.push({ attempt_id: `control-${index}`, group: 'negative-control', journey: 'negative-control',
    variant: 'V1', account: 'A', expected_outcome: 'expected_rejection', oracle_code, adapter_calls: 2 }));
  return { attempts, expected_events: attempts.flatMap(attempt => [
    { event_id: `${attempt.attempt_id}-start`, attempt_id: attempt.attempt_id, kind: 'attempt' as const },
    { event_id: `${attempt.attempt_id}-end`, attempt_id: attempt.attempt_id, kind: 'observation' as const },
  ]) };
}

function sourceOnlyResult(agenda: MeasurementAgenda): MeasurementResultContract {
  let tick = 0;
  const collector = new MeasurementCollector({ planned: agenda.attempts.length, clock: { nowMs: () => tick++, nowIso: () => '2026-01-01T00:00:00.000Z' } });
  const samples: MeasurementSample[] = agenda.attempts.map(attempt => {
    collector.start({ attemptId: attempt.attempt_id, group: attempt.group, journey: attempt.journey, variant: attempt.variant, account: attempt.account });
    collector.finish(attempt.attempt_id, attempt.expected_outcome, true);
    return { attempt_id: attempt.attempt_id, group: attempt.group, journey: attempt.journey, variant: attempt.variant, account: attempt.account,
      outcome: attempt.expected_outcome, duration_ms: 1, correlation_present: true, oracle_pass: true, oracle_code: attempt.oracle_code };
  });
  const partitions: MeasurementPartition[] = [];
  for (const sample of samples) {
    if (partitions.some(partition => partition.group === sample.group && partition.journey === sample.journey && partition.variant === sample.variant && partition.account === sample.account)) continue;
    const segment = samples.filter(candidate => candidate.group === sample.group && candidate.journey === sample.journey && candidate.variant === sample.variant && candidate.account === sample.account);
    partitions.push({ group: sample.group, journey: sample.journey, variant: sample.variant, account: sample.account,
      counts: reconcileCounts({ planned: segment.length, attempted: segment.length,
        confirmed_success: segment.filter(candidate => candidate.outcome === 'confirmed_success').length,
        expected_rejection: segment.filter(candidate => candidate.outcome === 'expected_rejection').length, unexpected_failure: 0, incomplete: 0 }) });
  }
  return { verdict: 'PASS_LOCAL_SCOPE_ONLY', counts: collector.counts(), samples, observations: collector.observations(), partitions,
    telemetry: collector.reconcileTelemetry({ expected: agenda.expected_events.length, received_unique: agenda.expected_events.length,
      duplicates: 0, orphans: 0, restarts: 0, overflow: 0, redaction_pass: true }), not_measured: RESULT_EXCLUSIONS };
}

test('M0 describes a non-executable contract without manufacturing run timestamps', () => {
  const parsed = parseMeasurementCommand(['describe', '--json']);
  assert.deepEqual(parsed, { name: 'describe', json: true });
  if ('kind' in parsed) assert.fail('describe must parse');
  const output = dispatchPreparedCommand(parsed);
  assert.deepEqual(output, {
    kind: 'description', schema_version: 'saas06-m1-protocol-v1', story: 'SAAS-06-D08-M0',
    prepared_gate: 'M0', future_gate: 'M1', state: 'not_measured', executable: false,
  });
  assert.equal('started_at' in output, false);
  assert.equal('samples' in output, false);
});

test('protocol remains pending, closed and non-executable', () => {
  assert.deepEqual(validateMeasurementProtocol(protocol), { kind: 'validation', valid: true, state: 'blocked', protocol });
  const selfApproved = { ...protocol, authorization: 'approved', executable: true };
  const result = validateMeasurementProtocol(selfApproved);
  assert.equal(result.valid, false);
  if (result.valid) assert.fail('self-approved protocol must fail');
  assert.ok(result.issues.includes('EXTERNAL_AUTHORIZATION_REQUIRED'));
  assert.equal(validateMeasurementProtocol({ ...protocol, unknown: true }).valid, false);
});

test('parser rejects remote, env, traversal, duplicate and unknown input', () => {
  for (const argv of [
    ['validate-protocol', '--json', '--protocol', 'https://example.invalid/p.json'],
    ['validate-protocol', '--json', '--protocol', '../p.json'],
    ['validate-protocol', '--json', '--protocol', '.env'],
    ['describe', '--json', '--json'],
    ['describe', '--unknown'],
  ]) {
    const parsed = parseMeasurementCommand(argv);
    assert.equal('kind' in parsed && parsed.kind === 'refusal', true);
  }
});

test('count equations reject false green and preserve zero attempts as not measured by caller', () => {
  assert.deepEqual(reconcileCounts({ planned: 16, attempted: 4, confirmed_success: 2, expected_rejection: 1, unexpected_failure: 0, incomplete: 1 }), {
    planned: 16, attempted: 4, completed: 3, confirmed_success: 2, expected_rejection: 1, unexpected_failure: 0, incomplete: 1, not_started: 12,
  });
  assert.throws(() => reconcileCounts({ planned: 1, attempted: 1, confirmed_success: 1, expected_rejection: 1, unexpected_failure: 0, incomplete: 0 }), /ATTEMPT_DENOMINATOR_INVALID/);
  assert.deepEqual(reconcileCounts({ planned: 16, attempted: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 }), {
    planned: 16, attempted: 0, completed: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0, not_started: 16,
  });
});

test('semantic validation refuses PASS with zero work, loss, overflow or redaction failure', () => {
  const zero = {
    verdict: 'PASS_LOCAL_SCOPE_ONLY' as const,
    counts: { planned: 16, attempted: 0, completed: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0, not_started: 16 },
    telemetry: { expected: 0, received_unique: 0, missing: 0, duplicates: 0, orphans: 0, restarts: 0, overflow: 0, redaction_pass: true },
    samples: [],
    not_measured: ['browser_matrix'],
  };
  assert.equal(validateResultSemantics(zero).valid, false);
  assert.equal(validateResultSemantics(zero).state, 'not_measured');
  assert.ok(validateResultSemantics(zero).issues.includes('PASS_COUNTS_INCOHERENT'));
  const lossy = {
    ...zero,
    counts: { planned: 1, attempted: 1, completed: 1, confirmed_success: 1, expected_rejection: 0, unexpected_failure: 0, incomplete: 0, not_started: 0 },
    telemetry: { expected: 1, received_unique: 0, missing: 1, duplicates: 0, orphans: 0, restarts: 0, overflow: 1, redaction_pass: false },
  };
  const result = validateResultSemantics(lossy);
  assert.equal(result.valid, false);
  assert.ok(result.issues.includes('PASS_TELEMETRY_INCOHERENT'));
});

test('run and summarize stay blocked even after syntactically valid parsing', () => {
  for (const argv of [
    ['run-local', '--json', '--synthetic', '--protocol', 'protocol.json', '--run-dir', 'runs/new'],
    ['summarize', '--json', '--run-dir', 'runs/new'],
  ]) {
    const parsed = parseMeasurementCommand(argv);
    if ('kind' in parsed) assert.fail('command should parse before authorization refusal');
    assert.equal(dispatchPreparedCommand(parsed).kind, 'refusal');
  }
});

test('future semantic source fixture binds plan, samples, observed event IDs, partitions and oracle results', () => {
  const agenda = independentAgenda();
  const result = sourceOnlyResult(agenda);
  assert.deepEqual(validateResultSemantics(result, agenda), { valid: true, state: 'confirmed_success', issues: [] });
  assert.equal(validateResultSemantics(result).valid, false);
  assert.ok(validateResultSemantics(result).issues.includes('INDEPENDENT_AGENDA_REQUIRED'));
});

test('aggregate-only specialist counterexample cannot certify success', () => {
  const result = sourceOnlyResult(independentAgenda());
  const counterexample = { ...result, counts: { planned: 16, attempted: 16, completed: 16, confirmed_success: 16, expected_rejection: 0,
    unexpected_failure: 0, incomplete: 0, not_started: 0 }, samples: [], observations: [], partitions: [], not_measured: ['browser_matrix'],
    telemetry: { expected: 0, received_unique: 0, missing: 0, duplicates: 0, orphans: 0, restarts: 0, overflow: 0, redaction_pass: true } };
  assert.equal(validateResultSemantics(counterexample, independentAgenda()).valid, false);
  assert.notEqual(validateResultSemantics(counterexample).state, 'confirmed_success');
});

test('missing and duplicate samples, partitions, outcome substitutions and uncorrelated or failed oracles prevent PASS', () => {
  const agenda = independentAgenda();
  const result = sourceOnlyResult(agenda);
  const first = result.samples[0];
  const invalidSamples = [
    [], result.samples.slice(1), [first, ...result.samples.slice(0, -1)],
    [{ ...first, outcome: 'expected_rejection' as const }, ...result.samples.slice(1)],
    [{ ...first, account: 'B' as const }, ...result.samples.slice(1)],
    [{ ...first, variant: 'V1' as const }, ...result.samples.slice(1)],
    [{ ...first, journey: 'history' as const }, ...result.samples.slice(1)],
    [{ ...first, correlation_present: false }, ...result.samples.slice(1)],
    [{ ...first, oracle_pass: false }, ...result.samples.slice(1)],
    [{ ...first, oracle_code: 'SNAPSHOT_CONFIRMED' as const }, ...result.samples.slice(1)],
  ];
  for (const samples of invalidSamples) assert.equal(validateResultSemantics({ ...result, samples }, agenda).valid, false);
  for (const partitions of [[], result.partitions.slice(1), [result.partitions[0], ...result.partitions.slice(0, -1)],
    [{ ...result.partitions[0], counts: { ...result.partitions[0].counts, confirmed_success: 0 } }, ...result.partitions.slice(1)]]) {
    assert.equal(validateResultSemantics({ ...result, partitions }, agenda).valid, false);
  }
});

test('agenda cannot replace missing functional combinations or omit controls, event classes or bounded call accounting', () => {
  const agenda = independentAgenda();
  const result = sourceOnlyResult(agenda);
  const first = agenda.attempts[0];
  for (const candidate of [
    { ...agenda, attempts: agenda.attempts.slice(1) },
    { ...agenda, attempts: [{ ...first, journey: 'history' }, ...agenda.attempts.slice(1)] },
    { ...agenda, attempts: [{ ...first, variant: 'V1' }, ...agenda.attempts.slice(1)] },
    { ...agenda, attempts: [{ ...first, account: 'B' }, ...agenda.attempts.slice(1)] },
    { ...agenda, attempts: agenda.attempts.slice(0, 16) },
    { ...agenda, attempts: agenda.attempts.map(attempt => ({ ...attempt, adapter_calls: 2 })) },
    { ...agenda, expected_events: [] },
    { ...agenda, expected_events: agenda.expected_events.filter(event => event.kind === 'attempt') },
    { ...agenda, expected_events: [agenda.expected_events[0], ...agenda.expected_events] },
  ]) {
    assert.ok(validateResultSemantics(result, candidate).issues.includes('INDEPENDENT_AGENDA_REQUIRED'));
  }
});

test('expected telemetry is reconciled by event ID, kind and attempt, not self-reported totals', () => {
  const agenda = independentAgenda();
  const result = sourceOnlyResult(agenda);
  for (const observations of [[], result.observations.slice(1), [...result.observations, result.observations[0]],
    [{ ...result.observations[0], event_id: 'orphan-event' }, ...result.observations.slice(1)],
    [{ ...result.observations[0], kind: 'observation' }, ...result.observations.slice(1)],
    [{ ...result.observations[1], phase: 'unexpected_failure' }, ...result.observations.slice(1)],
    [{ ...result.observations[1], correlation_present: false }, ...result.observations.slice(1)]]) {
    assert.equal(validateResultSemantics({ ...result, observations }, agenda).valid, false);
  }
  assert.equal(validateResultSemantics({ ...result, telemetry: { ...result.telemetry, expected: 0, received_unique: 0 } }, agenda).valid, false);
  for (const field of ['duplicates', 'orphans', 'restarts', 'overflow'] as const) {
    assert.equal(validateResultSemantics({ ...result, telemetry: { ...result.telemetry, [field]: 1 } }, agenda).valid, false);
  }
});

test('agenda may schedule multiple observations per attempt without a universal telemetry ratio', () => {
  const original = independentAgenda();
  const result = sourceOnlyResult(original);
  const agenda = { ...original, expected_events: [...original.expected_events, { event_id: 'independent-save-verification',
    attempt_id: 'v0-a-save', kind: 'observation' as const }] };
  const observations = [...result.observations, { event_id: 'independent-save-verification', attempt_id: 'v0-a-save', kind: 'observation' as const,
    phase: 'confirmed_success' as const, correlation_present: true }];
  assert.equal(validateResultSemantics({ ...result, observations, telemetry: { ...result.telemetry, expected: 41, received_unique: 41 } }, agenda).valid, true);
});

test('every mode exclusion is required once, and incomplete data uses null rather than manufactured zero', () => {
  const agenda = independentAgenda();
  const result = sourceOnlyResult(agenda);
  for (const item of RESULT_EXCLUSIONS) assert.equal(validateResultSemantics({ ...result, not_measured: RESULT_EXCLUSIONS.filter(value => value !== item) }, agenda).valid, false);
  assert.equal(validateResultSemantics({ ...result, not_measured: [...RESULT_EXCLUSIONS, RESULT_EXCLUSIONS[0]] }, agenda).valid, false);
  assert.equal(validateResultSemantics({ ...result, samples: [{ ...result.samples[0], duration_ms: null }, ...result.samples.slice(1)] }, agenda).valid, false);
  const partitions = result.partitions.map(partition => ({ ...partition, counts: reconcileCounts({ planned: partition.counts.planned, attempted: 0,
    confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 }) }));
  const empty = { ...result, verdict: 'INCONCLUSIVE' as const, samples: [], observations: [], partitions,
    counts: reconcileCounts({ planned: 20, attempted: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 }),
    telemetry: { ...result.telemetry, received_unique: 0, missing: 40 } };
  assert.deepEqual(validateResultSemantics(empty, agenda), { valid: true, state: 'not_measured', issues: [] });
  const sample = { ...result.samples[0], outcome: 'incomplete' as const, duration_ms: null, oracle_pass: null, oracle_code: null, correlation_present: false };
  const partial = { ...empty, samples: [sample], observations: [result.observations[0]],
    counts: reconcileCounts({ planned: 20, attempted: 1, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 1 }),
    partitions: partitions.map((partition, index) => index === 0 ? { ...partition, counts: reconcileCounts({ planned: 1, attempted: 1,
      confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 1 }) } : partition),
    telemetry: { ...empty.telemetry, received_unique: 1, missing: 39 } };
  assert.deepEqual(validateResultSemantics(partial, agenda), { valid: true, state: 'inconclusive', issues: [] });
  assert.equal(validateResultSemantics({ ...partial, samples: [{ ...sample, duration_ms: 0 }] }, agenda).valid, false);
  const failedIdentity = { ...sample, journey: 'identity-double' as const, outcome: 'unexpected_failure' as const, duration_ms: 1,
    oracle_pass: false, oracle_code: 'IDENTITY_EXPECTATION_FAILED' as const };
  const failure = validateResultSemantics({ ...partial, samples: [failedIdentity] }, agenda);
  assert.equal(failure.issues.includes('SAMPLES_INVALID'), false);
  assert.equal(validateResultSemantics({ ...partial, samples: [{ ...failedIdentity, oracle_pass: true }] }, agenda).issues.includes('SAMPLES_INVALID'), true);
});

test('invalid runtime types and non-finite durations fail closed without replacing an outcome', () => {
  const agenda = independentAgenda();
  const result = sourceOnlyResult(agenda);
  for (const duration_ms of [NaN, Infinity, -1, 10001]) assert.equal(validateResultSemantics({ ...result,
    samples: [{ ...result.samples[0], duration_ms }, ...result.samples.slice(1)] }, agenda).valid, false);
  for (const value of [null, undefined, {}, { ...result, counts: { ...result.counts, attempted: undefined } },
    { ...result, telemetry: { ...result.telemetry, redaction_pass: 'true' } }, { ...result, telemetry: { ...result.telemetry, payload: 'synthetic' } }]) {
    assert.equal(validateResultSemantics(value, agenda).valid, false);
  }
  assert.throws(() => reconcileCounts({ planned: 0, attempted: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0,
    payload: 'synthetic' } as Parameters<typeof reconcileCounts>[0]), /COUNT_INPUT_INVALID/);
});

test('count reconciliation refuses the specialist changing-getter counterexample without invoking any accessor', () => {
  const clean = { planned: 1, attempted: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 };
  let reads = 0;
  const changing = Object.defineProperty({ ...clean }, 'confirmed_success', {
    enumerable: true, get() { return [0, 0, 1][Math.min(reads++, 2)]; },
  });
  assert.throws(() => reconcileCounts(changing), /COUNT_INPUT_INVALID/);
  assert.equal(reads, 0);
  for (const key of Object.keys(clean)) {
    const own = Object.defineProperty({ ...clean }, key, { enumerable: true, get() { reads++; throw new Error('synthetic-accessor-must-not-run'); } });
    assert.throws(() => reconcileCounts(own), /COUNT_INPUT_INVALID/);
    const inherited = Object.create({ get [key]() { reads++; return 0; } }, Object.getOwnPropertyDescriptors(clean));
    delete inherited[key];
    assert.throws(() => reconcileCounts(inherited), /COUNT_INPUT_INVALID/);
  }
  assert.equal(reads, 0);
  assert.deepEqual(reconcileCounts(Object.freeze(clean)), { ...clean, completed: 0, not_started: 1 });
});

test('count input is closed against extras, hidden properties, symbols, missing fields and non-data descriptors', () => {
  const clean = { planned: 1, attempted: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 };
  let extraReads = 0;
  const extraGetter = Object.defineProperty({ ...clean }, 'payload', { enumerable: true, get() { extraReads++; throw new Error('do-not-read'); } });
  for (const value of [
    { ...clean, payload: 'synthetic' }, Object.defineProperty({ ...clean }, 'payload', { value: 'synthetic', enumerable: false }),
    { ...clean, [Symbol('payload')]: 'synthetic' }, extraGetter, Object.create(clean),
    Object.defineProperty({ ...clean }, 'attempted', { set(_value: number) { extraReads++; }, get: undefined }),
    null, undefined, [],
  ]) assert.throws(() => reconcileCounts(value as Parameters<typeof reconcileCounts>[0]), /COUNT_INPUT_INVALID/);
  assert.equal(extraReads, 0);
});

test('count proxy boundaries capture each data descriptor once and never read through a get trap', () => {
  const clean = { planned: 1, attempted: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 };
  const descriptorReads = new Map<PropertyKey, number>();
  let ownKeyReads = 0;
  let getReads = 0;
  const active = new Proxy(clean, {
    ownKeys(target) { ownKeyReads++; return Reflect.ownKeys(target); },
    get() { getReads++; throw new Error('synthetic-get-must-not-run'); },
    getOwnPropertyDescriptor(target, key) {
      const count = (descriptorReads.get(key) ?? 0) + 1;
      descriptorReads.set(key, count);
      if (key === 'confirmed_success') return { configurable: true, enumerable: true, writable: true, value: count < 3 ? 0 : 1 };
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const result = reconcileCounts(active);
  assert.deepEqual(result, { ...clean, completed: 0, not_started: 1 });
  assert.equal(Object.isFrozen(result), true);
  assert.equal(ownKeyReads, 1);
  assert.equal(getReads, 0);
  assert.deepEqual([...descriptorReads.values()], [1, 1, 1, 1, 1, 1]);
  assert.equal(result.attempted, result.confirmed_success + result.expected_rejection + result.unexpected_failure + result.incomplete);
});

test('throwing, accessor-descriptor and revoked count proxies fail closed with a sanitized error', () => {
  const clean = { planned: 1, attempted: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0 };
  let accessorReads = 0;
  const ownKeysFailure = new Proxy(clean, { ownKeys() { throw new Error('token_synthetic_sentinel'); } });
  const descriptorFailure = new Proxy(clean, { getOwnPropertyDescriptor() { throw new Error('payload_synthetic_sentinel'); } });
  const accessorDescriptor = new Proxy(clean, { getOwnPropertyDescriptor(target, key) {
    return key === 'confirmed_success' ? { configurable: true, enumerable: true, get() { accessorReads++; return 0; } } : Reflect.getOwnPropertyDescriptor(target, key);
  } });
  const revoked = Proxy.revocable(clean, {});
  revoked.revoke();
  for (const value of [ownKeysFailure, descriptorFailure, accessorDescriptor, revoked.proxy]) {
    assert.throws(() => reconcileCounts(value), error => error instanceof TypeError && error.message === 'COUNT_INPUT_INVALID');
  }
  assert.equal(accessorReads, 0);
});

