import assert from 'node:assert/strict';
import test from 'node:test';
import { MeasurementCollector } from '../scripts/saas06-measurement/collector.ts';
import {
  bodyLimiterOracle,
  createSyntheticSnapshot,
  crossAccountOracle,
  crossAccountUnchanged,
  evidenceContainsSentinel,
  identityDoubleOracle,
  observationLossOracle,
  readSaveHistoryOracle,
  replayCasOracle,
  snapshotMatchesExpected,
  REDACTION_SENTINELS,
  type SyntheticHistoryEntry,
} from '../scripts/saas06-measurement/fixtures.ts';
import { createInjectedLocalAdapter, createUnavailableLocalAdapter, type InjectedLocalOperations } from '../scripts/saas06-measurement/local-adapter.ts';

function deterministicClock() {
  let tick = 0;
  return { nowMs: () => tick++, nowIso: () => `2026-01-01T00:00:0${Math.min(tick, 9)}.000Z` };
}

test('fixtures are deterministic, separate A/B and preserve B under an A-only operation', () => {
  const a = createSyntheticSnapshot('V1', 'A');
  const beforeB = createSyntheticSnapshot('V1', 'B');
  const afterB = createSyntheticSnapshot('V1', 'B');
  assert.equal(snapshotMatchesExpected(a, 'V1', 'A'), true);
  assert.equal(snapshotMatchesExpected(a, 'V1', 'B'), false);
  assert.equal(crossAccountUnchanged(beforeB, afterB), true);
  assert.notDeepEqual(a.movements, beforeB.movements);
  assert.deepEqual(createSyntheticSnapshot('V0', 'A').movements, []);
});

test('collector counts attempts before dispatch and reconciles losses explicitly', () => {
  const collector = new MeasurementCollector({ clock: deterministicClock(), planned: 2 });
  collector.start({ attemptId: 'a-read-1', group: 'functional', journey: 'read-current', variant: 'V0', account: 'A' });
  collector.finish('a-read-1', 'confirmed_success', true);
  collector.start({ attemptId: 'b-read-1', group: 'functional', journey: 'read-current', variant: 'V0', account: 'B' });
  collector.finish('b-read-1', 'incomplete', false);
  assert.deepEqual(collector.counts(), { planned: 2, attempted: 2, completed: 1, confirmed_success: 1, expected_rejection: 0, unexpected_failure: 0, incomplete: 1, not_started: 0 });
  assert.deepEqual(collector.reconcileTelemetry({ expected: 2, received_unique: 1, duplicates: 1, orphans: 1, restarts: 1, overflow: 1, redaction_pass: true }), {
    expected: 2, received_unique: 1, missing: 1, duplicates: 1, orphans: 1, restarts: 1, overflow: 1, redaction_pass: true,
  });
});

test('sentinels remain detectable and cannot be mistaken for clean evidence', () => {
  for (const sentinel of REDACTION_SENTINELS) assert.equal(evidenceContainsSentinel({ value: sentinel }), true);
  assert.equal(evidenceContainsSentinel({ kind: 'observation', account: 'A', outcome: 'confirmed_success' }), false);
  assert.equal(evidenceContainsSentinel(undefined), true);
  assert.equal(evidenceContainsSentinel(() => 'synthetic'), true);
  assert.equal(evidenceContainsSentinel(Symbol('synthetic')), true);
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.equal(evidenceContainsSentinel(cyclic), true);
});

test('independent oracles cover identity, read-save-history, A/B, replay/CAS and safe limits', () => {
  const a = createSyntheticSnapshot('V1', 'A');
  const b = createSyntheticSnapshot('V1', 'B');
  assert.deepEqual(identityDoubleOracle({ verified: true, forged: false, resolved: true }), { pass: true, code: 'IDENTITY_EXPECTATION_MET' });
  assert.equal(identityDoubleOracle({ verified: false, forged: false, resolved: true }).pass, false);
  assert.equal(readSaveHistoryOracle({ expected: a, current: a, history: [{ revision: 1, snapshot: a }], expectedHistoryIndex: 0, expectedRevision: 1 }).pass, true);
  const edited = { ...a, movements: a.movements.map(movement => ({ ...movement, amount_cents: movement.amount_cents + 1 })) };
  const editedHistory = { expected: edited, history: [{ revision: 2, snapshot: edited }], expectedHistoryIndex: 0, expectedRevision: 2 };
  assert.equal(readSaveHistoryOracle({ ...editedHistory, current: a }).pass, false);
  assert.equal(readSaveHistoryOracle({ ...editedHistory, current: edited }).pass, true);
  assert.equal(readSaveHistoryOracle({ expected: a, current: a, history: [{ revision: 1, snapshot: b }], expectedHistoryIndex: 0, expectedRevision: 1 }).pass, false);
  assert.equal(readSaveHistoryOracle({ expected: a, current: a, history: [{ revision: 1, snapshot: createSyntheticSnapshot('V0', 'A') }], expectedHistoryIndex: 0, expectedRevision: 1 }).pass, false);
  assert.equal(readSaveHistoryOracle({ expected: a, current: a, history: [{ revision: 2, snapshot: a }], expectedHistoryIndex: 0, expectedRevision: 1 }).pass, false);
  assert.equal(readSaveHistoryOracle({ expected: a, current: a, history: [{ revision: 1, snapshot: a }], expectedHistoryIndex: 1, expectedRevision: 1 }).pass, false);
  assert.equal(crossAccountOracle({ beforeB: b, afterB: b, crossReadObserved: false, crossWriteObserved: false }).pass, true);
  assert.equal(crossAccountOracle({ beforeB: b, afterB: b, crossReadObserved: true, crossWriteObserved: false }).pass, false);
  assert.equal(replayCasOracle({ baseRevision: 4, acceptedRevision: 5, replayRevision: 5, effectsAfterAccepted: 1, effectsAfterReplay: 1, staleWriteRejected: true, divergentReuseRejected: true }).pass, true);
  assert.equal(replayCasOracle({ baseRevision: 4, acceptedRevision: 5, replayRevision: 6, effectsAfterAccepted: 1, effectsAfterReplay: 2, staleWriteRejected: true, divergentReuseRejected: true }).pass, false);
  assert.equal(bodyLimiterOracle({ oversizedBodyRejected: true, quotaExceededRejected: true, originUnchanged: true }).pass, true);
  assert.equal(bodyLimiterOracle({ oversizedBodyRejected: true, quotaExceededRejected: false, originUnchanged: true }).pass, false);
});

test('observation oracle requires visible loss accounting and redaction', () => {
  const reconciled = {
    evidence: { account: 'A' }, expected: 3, receivedUnique: 2, missingReported: 1,
    duplicatesExpected: 1, duplicatesReported: 1, orphansExpected: 1, orphansReported: 1,
    restartsExpected: 1, restartsReported: 1, overflowExpected: 1, overflowReported: 1,
  };
  assert.equal(observationLossOracle(reconciled).pass, true);
  assert.equal(observationLossOracle({ ...reconciled, evidence: { value: REDACTION_SENTINELS[0] } }).pass, false);
  assert.equal(observationLossOracle({ ...reconciled, missingReported: 0 }).pass, false);
  assert.equal(observationLossOracle({ ...reconciled, duplicatesReported: 0 }).pass, false);
  assert.equal(observationLossOracle({ ...reconciled, orphansReported: 0 }).pass, false);
  assert.equal(observationLossOracle({ ...reconciled, restartsReported: 0 }).pass, false);
  assert.equal(observationLossOracle({ ...reconciled, overflowReported: 0 }).pass, false);
  assert.equal(observationLossOracle({ ...reconciled, evidence: undefined }).pass, false);
});

test('unavailable adapter refuses to manufacture M1 measurements', async () => {
  const adapter = createUnavailableLocalAdapter();
  const context = { identity: { fixtureAccount: 'A' as const, verified: true, forged: false }, attemptId: 'not-authorized-1' };
  assert.equal(adapter.capability, 'NOT_MEASURED');
  assert.deepEqual(await adapter.readCurrent(context), { state: 'NOT_MEASURED', reason: 'M1_NOT_AUTHORIZED' });
  assert.deepEqual(await adapter.resolveIdentity(context), { state: 'NOT_MEASURED', reason: 'M1_NOT_AUTHORIZED' });
});

test('telemetry reconstructs only allowlisted data and rejects extras or non-boolean redaction without mutation', () => {
  const collector = new MeasurementCollector({ planned: 1, clock: deterministicClock() });
  const input = { expected: 2, received_unique: 2, duplicates: 0, orphans: 0, restarts: 0, overflow: 0, redaction_pass: true };
  const clean = collector.reconcileTelemetry(input);
  for (const key of ['payload', 'token', 'email', 'subject', 'snapshot', 'balance', 'media', 'transcript', 'card', 'stack', 'path']) {
    assert.throws(() => collector.reconcileTelemetry({ ...input, [key]: REDACTION_SENTINELS[0] }), /TELEMETRY_KEYS_INVALID/);
    assert.deepEqual(collector.telemetry(), clean);
    assert.equal(evidenceContainsSentinel(collector.telemetry()), false);
  }
  for (const redaction_pass of ['true', 1, null, undefined]) {
    assert.throws(() => collector.reconcileTelemetry({ ...input, redaction_pass } as unknown as typeof input), /TELEMETRY_COUNTS_INVALID/);
    assert.deepEqual(collector.telemetry(), clean);
  }
  const hidden = Object.defineProperty({ ...input }, 'payload', { value: REDACTION_SENTINELS[2], enumerable: false });
  const symbolExtra = { ...input, [Symbol('payload')]: REDACTION_SENTINELS[2] };
  const accessor = Object.defineProperty({ ...input }, 'expected', { get() { throw new Error('must not evaluate'); } });
  for (const value of [hidden, symbolExtra, accessor]) assert.throws(() => collector.reconcileTelemetry(value), /TELEMETRY_KEYS_INVALID/);
  assert.equal(Object.isFrozen(clean), true);
  assert.deepEqual(Object.keys(clean).sort(), ['expected', 'received_unique', 'missing', 'duplicates', 'orphans', 'restarts', 'overflow', 'redaction_pass'].sort());
});

test('history adapter passes observed revisions to the independent oracle without manufacturing the expectation', async () => {
  const a = createSyntheticSnapshot('V1', 'A');
  const context = { identity: { fixtureAccount: 'A' as const, verified: true, forged: false }, attemptId: 'history-observed' };
  let observedHistory: readonly SyntheticHistoryEntry[] = [{ revision: 1, snapshot: a }];
  const operations: InjectedLocalOperations = {
    resolveIdentity: async () => ({ state: 'SUPPORTED', value: { account: 'A' }, serverCorrelationPresent: true }),
    readCurrent: async () => ({ state: 'SUPPORTED', value: a, serverCorrelationPresent: true }),
    save: async () => ({ state: 'SUPPORTED', value: { revision: 1 }, serverCorrelationPresent: true }),
    listHistory: async () => ({ state: 'SUPPORTED', value: observedHistory, serverCorrelationPresent: true }),
  };
  const adapter = createInjectedLocalAdapter(operations);
  const current = await adapter.readCurrent(context);
  if (current.state !== 'SUPPORTED') assert.fail('injected synthetic current required');
  for (const revision of [1, 2]) {
    observedHistory = [{ revision, snapshot: a }];
    const history = await adapter.listHistory(context);
    if (history.state !== 'SUPPORTED') assert.fail('injected synthetic history required');
    assert.equal(history.value, observedHistory);
    assert.equal(history.value[0].revision, revision);
    assert.equal(readSaveHistoryOracle({ expected: a, current: current.value, history: history.value, expectedRevision: 1, expectedHistoryIndex: 0 }).pass, revision === 1);
  }
  for (const revision of [0, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    observedHistory = [{ revision, snapshot: a }];
    await assert.rejects(adapter.listHistory(context), /HISTORY_OBSERVATION_INVALID/);
  }
  observedHistory = [{ snapshot: a } as unknown as SyntheticHistoryEntry];
  await assert.rejects(adapter.listHistory(context), /HISTORY_OBSERVATION_INVALID/);
});

test('CAS oracle validates base, accepted and replay revision domains including first and last legal increments', () => {
  const valid = { baseRevision: 0, acceptedRevision: 1, replayRevision: 1, effectsAfterAccepted: 1, effectsAfterReplay: 1,
    staleWriteRejected: true, divergentReuseRejected: true };
  assert.equal(replayCasOracle(valid).pass, true);
  assert.equal(replayCasOracle({ ...valid, baseRevision: Number.MAX_SAFE_INTEGER - 1, acceptedRevision: Number.MAX_SAFE_INTEGER,
    replayRevision: Number.MAX_SAFE_INTEGER }).pass, true);
  for (const candidate of [
    { ...valid, baseRevision: -1, acceptedRevision: 0, replayRevision: 0 },
    { ...valid, baseRevision: Number.MAX_SAFE_INTEGER, acceptedRevision: Number.MAX_SAFE_INTEGER + 1, replayRevision: Number.MAX_SAFE_INTEGER + 1 },
    { ...valid, acceptedRevision: NaN }, { ...valid, replayRevision: Infinity },
    { ...valid, baseRevision: 0.5, acceptedRevision: 1.5, replayRevision: 1.5 },
    { ...valid, acceptedRevision: 0, replayRevision: 0 },
  ]) assert.equal(replayCasOracle(candidate).pass, false);
});

test('adapter rejects out-of-domain save bases before invoking the injected operation', async () => {
  const a = createSyntheticSnapshot('V1', 'A');
  const context = { identity: { fixtureAccount: 'A' as const, verified: true, forged: false }, attemptId: 'cas-domain' };
  let calls = 0;
  const unsupported = async () => ({ state: 'NOT_MEASURED' as const, reason: 'M1_NOT_AUTHORIZED' as const });
  const adapter = createInjectedLocalAdapter({ resolveIdentity: unsupported, readCurrent: unsupported, listHistory: unsupported,
    save: async () => { calls++; return { state: 'SUPPORTED', value: { revision: 1 }, serverCorrelationPresent: true }; } });
  for (const revision of [-1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(adapter.save(context, a, revision, 'mutation-1'), /SAVE_INPUT_INVALID/);
  }
  assert.equal(calls, 0);
  await adapter.save(context, a, 0, 'mutation-1');
  assert.equal(calls, 1);
});

test('clock exceptions and invalid monotonic or calendar values are atomic and sticky at start and finish', () => {
  const failures = [
    { nowMs() { throw new Error(REDACTION_SENTINELS[2]); }, nowIso: () => '2026-01-01T00:00:00.000Z' },
    ...[NaN, -1, Infinity].map(value => ({ nowMs: () => value, nowIso: () => '2026-01-01T00:00:00.000Z' })),
    { nowMs: () => 10, nowIso() { throw new Error(REDACTION_SENTINELS[0]); } },
    ...['invalid', '2026-02-30T00:00:00.000Z', '2026-13-01T00:00:00.000Z', '2026-01-01T24:00:00.000Z', '2026-01-01T00:00:00+01:00'].map(value => ({ nowMs: () => 10, nowIso: () => value })),
  ];
  const attempt = { attemptId: 'clock-atomic', group: 'functional' as const, journey: 'save' as const, variant: 'V1' as const, account: 'A' as const };
  for (const failure of failures) for (const phase of ['start', 'finish']) {
    let fail = phase === 'start';
    const collector = new MeasurementCollector({ planned: 1, clock: {
      nowMs: () => fail ? failure.nowMs() : 1,
      nowIso: () => fail ? failure.nowIso() : '2026-01-01T00:00:00.000Z',
    } });
    if (phase === 'finish') collector.start(attempt);
    fail = true;
    assert.throws(() => phase === 'start' ? collector.start(attempt) : collector.finish(attempt.attemptId, 'confirmed_success', true),
      error => error instanceof TypeError && error.message === 'COLLECTOR_OBSERVATION_FAILED');
    assert.deepEqual(collector.counts(), { planned: 1, attempted: phase === 'start' ? 0 : 1, completed: 0, confirmed_success: 0,
      expected_rejection: 0, unexpected_failure: 0, incomplete: phase === 'start' ? 0 : 1, not_started: phase === 'start' ? 1 : 0 });
    assert.equal(collector.events().length, phase === 'start' ? 0 : 1);
    assert.equal(collector.observationState(), 'inconclusive');
    assert.equal(collector.telemetry().redaction_pass, false);
    fail = false;
    assert.throws(() => collector.start({ ...attempt, attemptId: 'cannot-resume' }), /COLLECTOR_OBSERVATION_FAILED/);
    assert.throws(() => collector.finish(attempt.attemptId, 'confirmed_success', true), /COLLECTOR_OBSERVATION_FAILED/);
    assert.throws(() => collector.reconcileTelemetry({ expected: 0, received_unique: 0, duplicates: 0, orphans: 0, restarts: 0, overflow: 0, redaction_pass: true }), /COLLECTOR_OBSERVATION_FAILED/);
    assert.equal(evidenceContainsSentinel(collector.events()), false);
  }
});

test('monotonic and UTC regressions stop observation, while equal ticks and valid leap days remain representable', () => {
  const attempt = { attemptId: 'clock-order', group: 'functional' as const, journey: 'read-current' as const, variant: 'V0' as const, account: 'B' as const };
  for (const regression of ['monotonic', 'utc']) {
    let ending = false;
    const collector = new MeasurementCollector({ planned: 1, clock: {
      nowMs: () => ending && regression === 'monotonic' ? 5 : 10,
      nowIso: () => ending && regression === 'utc' ? '2026-01-01T00:00:00.000Z' : '2026-01-01T00:00:01.000Z',
    } });
    collector.start(attempt);
    ending = true;
    assert.throws(() => collector.finish(attempt.attemptId, 'confirmed_success', true), /COLLECTOR_OBSERVATION_FAILED/);
    assert.equal(collector.counts().incomplete, 1);
    assert.equal(collector.counts().confirmed_success, 0);
    assert.equal(collector.observations().length, 1);
  }
  const collector = new MeasurementCollector({ planned: 1, clock: { nowMs: () => 0, nowIso: () => '2024-02-29T00:00:00Z' } });
  collector.start(attempt);
  collector.finish(attempt.attemptId, 'confirmed_success', true);
  assert.equal(collector.counts().confirmed_success, 1);
  assert.equal(collector.observationState(), 'collecting');
  assert.deepEqual(collector.observations().map(event => event.event_id), ['clock-order-start', 'clock-order-end']);
});

test('invalid finish correlation and clock reentrancy cannot mutate an open attempt', () => {
  const attempt = { attemptId: 'clock-reentrancy', group: 'functional' as const, journey: 'read-current' as const, variant: 'V0' as const, account: 'A' as const };
  const collector = new MeasurementCollector({ planned: 1, clock: {
    nowMs: () => { assert.throws(() => collector.start(attempt), /COLLECTOR_OBSERVATION_FAILED/); return 1; },
    nowIso: () => '2026-01-01T00:00:00.000Z',
  } });
  collector.start(attempt);
  assert.throws(() => collector.finish(attempt.attemptId, 'confirmed_success', 'true' as unknown as boolean), /CORRELATION_INVALID/);
  assert.equal(collector.counts().incomplete, 1);
  assert.equal(collector.events().length, 1);
  collector.finish(attempt.attemptId, 'confirmed_success', true);
  assert.equal(collector.counts().confirmed_success, 1);
});

