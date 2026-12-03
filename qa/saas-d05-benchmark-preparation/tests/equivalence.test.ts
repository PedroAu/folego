import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createFixtureSet } from '../src/fixtures';
import { SCENARIO_CATALOGUE, expectedAttemptId } from '../src/scenarios';
import { assertCountEquations, assertTenantUnchanged, evaluateScenarioOracles, inspectScenarioEvidence, qualifyScenario, shadowEquivalent, nearestRank, validateSerializedResultCell, type SerializedResultCell, type ResultValidationContext } from '../src/oracles';
import { SOURCE_STATE, type AttemptObservation, type DigestPort, type InspectionSnapshot, type InspectionPort } from '../src/contracts';

const digest: DigestPort = { async sha256Utf8(value) { return createHash('sha256').update(value).digest('hex'); } };
function snapshot(accountRef: string, evidenceRef: string): InspectionSnapshot {
  return { accountRef, evidenceRef, legacyUserRef: accountRef + '-subject', legacyKey: JSON.stringify(['synthetic', accountRef + '-subject']),
    current: null, history: [], receipts: [], sidecars: [], legacyCurrent: null, legacyHistory: [], legacyReceipts: [],
    canonicalLedgerRows: 1, foreignLedgerRows: 0,
    currentDigest: null, historyDigest: 'a'.repeat(64), receiptDigest: 'b'.repeat(64), sidecarDigest: 'c'.repeat(64),
    ledgerDigest: 'd'.repeat(64), revision: 0, generation: 1 };
}
function attemptSet(scenarioId: string): AttemptObservation[] {
  const scenario = SCENARIO_CATALOGUE.find(item => item.id === scenarioId)!;
  return scenario.steps.map(step => ({
    cleanupIssues: [],
    mutationRef: step.mutationRef, faultPoint: step.faultPoint ?? null, faultApplied: step.faultPoint !== undefined,
    attemptRef: expectedAttemptId(scenarioId, step), scenarioId, step: step.step, participant: step.participant,
    operation: step.operation, operationRef: scenarioId + '-operation-' + step.step + '-' + step.participant.toLowerCase(), correlationRef: null,
    adapterState: step.expectation === 'NOT_MEASURED' ? 'UNSUPPORTED' : step.expectation, code: step.expectedCode ?? 'CAPABILITY_UNSUPPORTED',
    outcome: step.expectation === 'NOT_MEASURED' ? 'NOT_STARTED' : step.expectation === 'CONFIRMED' ? 'CONFIRMED_SUCCESS' : step.expectation === 'EXPECTED_REJECTION' ? 'EXPECTED_REJECTION' : step.expectation === 'UNEXPECTED_FAILURE' ? 'UNEXPECTED_FAILURE' : 'INCOMPLETE',
    effectCount: step.expectedEffectDelta, oracleRefs: step.oracleIds, evidenceRefs: [scenarioId + '-evidence-' + step.step + '-' + step.participant.toLowerCase()],
    population: step.expectation === 'CONFIRMED' ? step.expectedEffectDelta === 1 ? 'NEW_SUCCESS' : 'REPLAY_SUCCESS'
      : step.expectation === 'EXPECTED_REJECTION' ? 'EXPECTED_CONFLICT' : step.expectation === 'COMMIT_UNCERTAIN' ? 'TIMEOUT'
      : step.expectation === 'NOT_MEASURED' ? 'NOT_STARTED' : step.expectation === 'UNEXPECTED_FAILURE' ? 'INJECTED_FAILURE' : 'CANCELLED',
    durationMilliseconds: step.expectation === 'NOT_MEASURED' ? null : 7,
  }));
}
function observer(scenarioId = 'tenant-a-b') {
  const beforeA = snapshot('account-a', 'before-a'), afterA = snapshot('account-a', 'after-a');
  const beforeB = snapshot('account-b', 'before-b'), afterB = snapshot('account-b', 'after-b');
  const data = { beforeA, afterA, beforeB, afterB, attempts: attemptSet(scenarioId) };
  const inspection: InspectionPort = {
    async inspect(accountRef) { return accountRef === 'account-a' ? afterA : afterB; },
    async readScenario(id) { assert.equal(id, scenarioId); return data; },
    async readAttemptEvidence(ref) {
      const attempt = data.attempts.find(item => item.evidenceRefs.includes(ref));
      return attempt ? { attempt, beforeA: data.beforeA, afterA: data.afterA, beforeB: data.beforeB, afterB: data.afterB } : null;
    },
  };
  return { data, inspection };
}
async function validCandidate(cleanupFailure = false) {
  const { inspection, data } = observer();
  if (cleanupFailure) data.attempts[0] = { ...data.attempts[0]!, cleanupIssues: ['RELEASE_FAILURE'] };
  const evidence = await inspectScenarioEvidence('tenant-a-b', inspection);
  const oracles = await evaluateScenarioOracles(evidence, digest);
  const context: ResultValidationContext = {
    plan: { schemaVersion: 'saas-d05-plan/v1', sourceState: SOURCE_STATE, story: 'SAAS-D05-BENCHMARK', seed: 'source-test', engine: 'D1', shadow: 'OFF',
      scenarioIds: ['tenant-a-b'], sourceHashes: { 'result.schema.json': 'e'.repeat(64) }, executable: false, authorization: 'PENDING_B3',
      pathPolicy: { root: 'FROZEN_REALPATH_REQUIRED', symlinks: 'REJECT', containment: 'REALPATH_MUST_REMAIN_UNDER_ROOT' } },
    inspection, digest,
    // Test double for delegation only, not a JSON Schema implementation or proof.
    schema: { assertCell(value, hash) {
      assert.equal(hash, 'e'.repeat(64));
      const cell = value as SerializedResultCell;
      for (const percentile of cell.percentiles) assert.equal(percentile.unit, 'ms');
    } },
  };
  const cell: SerializedResultCell = {
    scenario_results: [qualifyScenario(SCENARIO_CATALOGUE.find(s => s.id === 'tenant-a-b')!, evidence, oracles, 'OFF')], operational_health: cleanupFailure ? 'UNHEALTHY' : 'HEALTHY',
    cell_id: 'cell-d1-off', engine: 'D1', shadow: 'OFF', outcome: cleanupFailure ? 'FAIL' : 'PASS', workload_class: 'AUTHORITY_FINANCIAL_BASE', cache: 'DISABLED', pass_conditions_met: !cleanupFailure,
    counts: { planned: 3, attempted: 3, completed: 3, confirmed_success: 2, expected_rejection: 1, unexpected_failure: 0, incomplete: 0, not_started: 0 },
    attempts: evidence.attempts.map(a => ({ mutation_ref: a.mutationRef, fault_point: a.faultPoint, fault_applied: a.faultApplied, attempt_id: a.attemptRef, scenario_id: a.scenarioId, step: a.step, participant: a.participant,
      operation: a.operation, operation_ref: a.operationRef, correlation_id: a.correlationRef, outcome: a.outcome, adapter_state: a.adapterState, code: a.code,
      cleanup_issues: a.cleanupIssues, effect_count: a.effectCount, oracle_refs: a.oracleRefs, evidence_refs: a.evidenceRefs, population: a.population, duration_milliseconds: a.durationMilliseconds })),
    oracles: oracles.map(o => ({ oracle_id: o.oracleId, outcome: o.outcome, expected_digest: o.expectedDigest, observed_digest: o.observedDigest, evidence_refs: o.evidenceRefs })),
    percentiles: [{ p: 0.95, n: 2, unit: 'ms', population: 'REPLAY_SUCCESS', value: { value: 7, unit: 'ms', null_reason: 'MEASURED' } }],
  };
  return { cell, context };
}

test('fixture legacy subject is distinct from account ID and JSON compatibility key', async () => {
  const fixture = await createFixtureSet('ON', digest);
  assert.equal(fixture.retentionCohort.length, 51);
  for (const item of fixture.retentionCohort) {
    assert.equal('legacyUserRef' in item.mutation, false);
    assert.equal('legacyKey' in item.mutation, false);
    assert.notEqual(fixture.identities[0].identityRef, item.accountRef);
    assert.equal(new TextEncoder().encode(item.snapshot.canonicalBytes).length, item.snapshot.utf8Bytes);
    assert.equal(item.snapshot.digest, await digest.sha256Utf8(item.snapshot.canonicalBytes));
  }
  assert.equal(fixture.boundarySnapshots.atLimit.utf8Bytes, 1_048_576);
  assert.equal(fixture.boundarySnapshots.overLimit.utf8Bytes, 1_048_577);
});

test('schema validator is mandatory and fails before observer or sink can run', async () => {
  const { cell, context } = await validCandidate();
  let inspected = false;
  const rejecting: ResultValidationContext = { ...context, schema: { assertCell() { throw new Error('schema-invalid'); } },
    inspection: { ...context.inspection, async readScenario() { inspected = true; throw new Error('unexpected'); } } };
  await assert.rejects(validateSerializedResultCell(cell, rejecting), /schema-invalid/);
  assert.equal(inspected, false);
  const { unit: _unit, ...withoutUnit } = cell.percentiles[0]!;
  await assert.rejects(validateSerializedResultCell({ ...cell, percentiles: [withoutUnit] }, context));
});

test('PASS is recomputed from full frozen agenda and independent archive', async () => {
  const { cell, context } = await validCandidate();
  await assert.doesNotReject(validateSerializedResultCell(cell, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, attempts: [cell.attempts[0]], counts: { ...cell.counts, planned: 1 } }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, oracles: [{ ...cell.oracles[0], observed_digest: 'f'.repeat(64) }] }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, oracles: [] }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, pass_conditions_met: false }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, cache: 'ENABLED_VARIANT' }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, attempts: [] }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, percentiles: [{ ...cell.percentiles[0], value: { value: 99, unit: 'ms', null_reason: 'MEASURED' } }] }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, attempts: cell.attempts.map(a => ({ ...a, population: 'NEW_SUCCESS' })) }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, attempts: cell.attempts.map(a => ({ ...a, evidence_refs: ['missing'] })) }, context));
});

test('unresolved evidence and swapped step outcomes cannot certify PASS', async () => {
  const { cell, context } = await validCandidate();
  await assert.rejects(validateSerializedResultCell(cell, { ...context, inspection: { ...context.inspection, async readAttemptEvidence() { return null; } } }));
  const { data, inspection } = observer('replay-equal-divergent-pruned');
  data.afterA = { ...data.afterA, revision: 1, receipts: [{ accountRef: 'account-a', mutationId: 'replay-1', requestHash: 'a'.repeat(64), hashVersion: 'legacy-user-v1', revision: 1, updatedAt: 'synthetic-time' }] };
  const baseline = await evaluateScenarioOracles(await inspectScenarioEvidence('replay-equal-divergent-pruned', inspection), digest);
  assert.equal(baseline.every(o => o.outcome === 'PASS'), true);
  const first = data.attempts[1]!, second = data.attempts[2]!;
  data.attempts[1] = { ...first, adapterState: second.adapterState, outcome: second.outcome, code: second.code };
  data.attempts[2] = { ...second, adapterState: first.adapterState, outcome: first.outcome, code: first.code };
  const oracles = await evaluateScenarioOracles(await inspectScenarioEvidence('replay-equal-divergent-pruned', inspection), digest);
  assert.equal(oracles.every(o => o.outcome === 'FAIL'), true);
});

test('partial failure inspects legacy current, history and mutations at each boundary', async () => {
  for (const table of ['legacyCurrent', 'legacyHistory', 'legacyReceipts'] as const) {
    const { data, inspection } = observer('partial-failure');
    const base = data.afterA;
    const common = { userRef: base.legacyUserRef, revision: 1, snapshotDigest: 'f'.repeat(64), updatedAt: 'synthetic-time', mutationId: 'mutation-1', requestHash: 'a'.repeat(64) };
    const dirty = { ...base, [table]: table === 'legacyCurrent' ? common : table === 'legacyHistory' ? [{ userRef: base.legacyUserRef, revision: 1, snapshotDigest: common.snapshotDigest, updatedAt: common.updatedAt, reason: 'save' }] : [{ userRef: base.legacyUserRef, revision: 1, updatedAt: common.updatedAt, mutationId: common.mutationId, requestHash: common.requestHash }] } as InspectionSnapshot;
    // Aggregate state can be clean after reset: the archived AFTER_SHADOW boundary must still fail.
    const independent: InspectionPort = { ...inspection, async readAttemptEvidence(ref) {
      const record = await inspection.readAttemptEvidence(ref);
      return record ? { ...record, afterA: dirty } : null;
    } };
    const result = await evaluateScenarioOracles(await inspectScenarioEvidence('partial-failure', independent), digest);
    assert.equal(result[0]?.outcome, 'FAIL', table);
    assert.throws(() => assertTenantUnchanged(base, dirty, base.accountRef));
  }
});

test('bidirectional shadow rejects extra legacy history and receipt rows', () => {
  const base = snapshot('account-a', 'inspection-a');
  assert.equal(shadowEquivalent(base), true);
  assert.equal(shadowEquivalent({ ...base, legacyReceipts: [{ userRef: base.legacyUserRef, mutationId: 'orphan', requestHash: 'f'.repeat(64), revision: 1, updatedAt: 'synthetic' }] }), false);
  assert.equal(shadowEquivalent({ ...base, legacyHistory: [{ userRef: base.legacyUserRef, snapshotDigest: 'f'.repeat(64), revision: 1, updatedAt: 'synthetic', reason: 'save' }] }), false);
});

test('counts and percentiles retain independent arithmetic', () => {
  assert.equal(nearestRank([1, 2, 3, 4], 0.95), 4);
  assert.equal(nearestRank([], 0.99), null);
  assert.throws(() => assertCountEquations({ planned: 1, attempted: 1, completed: 1, confirmedSuccess: 0, expectedRejection: 0, unexpectedFailure: 0, incomplete: 0, notStarted: 0 }));
});

function fundedSnapshot(base: InspectionSnapshot, revision: number): InspectionSnapshot {
  const rows = Array.from({ length: revision }, (_, index) => ({ accountRef: base.accountRef, revision: index + 1,
    snapshotDigest: String(index + 1).repeat(64), updatedAt: 'synthetic-' + (index + 1),
    mutationId: index === 0 ? 'initial-mutation' : 'commit-lost-1', requestHash: 'a'.repeat(64) }));
  const current = rows[rows.length - 1]!;
  return { ...base, revision, current, currentDigest: current.snapshotDigest,
    history: rows.map(row => ({ accountRef: row.accountRef, revision: row.revision, snapshotDigest: row.snapshotDigest, updatedAt: row.updatedAt, reason: 'save' as const })),
    receipts: rows.map(row => ({ accountRef: row.accountRef, mutationId: row.mutationId, requestHash: row.requestHash, hashVersion: 'legacy-user-v1' as const, revision: row.revision, updatedAt: row.updatedAt })),
    legacyCurrent: { userRef: base.legacyUserRef, revision: current.revision, snapshotDigest: current.snapshotDigest, updatedAt: current.updatedAt, mutationId: current.mutationId, requestHash: current.requestHash },
    legacyHistory: rows.map(row => ({ userRef: base.legacyUserRef, revision: row.revision, snapshotDigest: row.snapshotDigest, updatedAt: row.updatedAt, reason: 'save' as const })),
    legacyReceipts: rows.map(row => ({ userRef: base.legacyUserRef, mutationId: row.mutationId, requestHash: row.requestHash, revision: row.revision, updatedAt: row.updatedAt })),
  };
}

async function compositeCandidate(realFailure = false) {
  const ids = ['partial-failure', 'commit-response-lost', 'export-import-dr'];
  const records = ids.map(id => ({ id, ...observer(id) }));
  for (const entry of records) {
    entry.data.beforeA = fundedSnapshot(entry.data.beforeA, 1);
    entry.data.afterA = fundedSnapshot(entry.data.afterA, entry.id === 'commit-response-lost' ? 2 : 1);
  }
  if (realFailure) records[0]!.data.attempts[0] = { ...records[0]!.data.attempts[0]!, faultApplied: false, population: 'UNEXPECTED_FAILURE' };
  const inspection: InspectionPort = {
    async inspect() { throw new Error('archive only'); },
    async readScenario(id) { const entry = records.find(record => record.id === id); if (!entry) throw new Error('unknown scenario'); return entry.data; },
    async readAttemptEvidence(ref) {
      for (const entry of records) { const record = await entry.inspection.readAttemptEvidence(ref); if (record) return record; }
      return null;
    },
  };
  const { context: baseline } = await validCandidate();
  const context = { ...baseline, inspection, plan: { ...baseline.plan, shadow: 'ON' as const, scenarioIds: ids } };
  const evidence = await Promise.all(ids.map(id => inspectScenarioEvidence(id, inspection)));
  const oracleSets = await Promise.all(evidence.map(item => evaluateScenarioOracles(item, digest)));
  const results = evidence.map((item, index) => qualifyScenario(SCENARIO_CATALOGUE.find(s => s.id === item.scenarioId)!, item, oracleSets[index]!, 'ON'));
  const attempts = evidence.flatMap(item => item.attempts);
  const cell: SerializedResultCell = {
    cell_id: 'cell-faults-and-deferred', engine: 'D1', shadow: 'ON', workload_class: 'AUTHORITY_FINANCIAL_BASE', cache: 'DISABLED',
    outcome: realFailure ? 'FAIL' : 'PASS', pass_conditions_met: !realFailure, operational_health: realFailure ? 'UNHEALTHY' : 'EXPECTED_FAULTS_OBSERVED', scenario_results: results,
    counts: { planned: 13, attempted: 11, completed: 10, confirmed_success: 1, expected_rejection: 0, unexpected_failure: 9, incomplete: 1, not_started: 2 },
    attempts: attempts.map(a => ({ mutation_ref: a.mutationRef, fault_point: a.faultPoint, fault_applied: a.faultApplied,
      attempt_id: a.attemptRef, scenario_id: a.scenarioId, step: a.step, participant: a.participant, operation: a.operation,
      operation_ref: a.operationRef, correlation_id: a.correlationRef, outcome: a.outcome, adapter_state: a.adapterState, code: a.code,
      cleanup_issues: a.cleanupIssues, effect_count: a.effectCount, oracle_refs: a.oracleRefs, evidence_refs: a.evidenceRefs, population: a.population, duration_milliseconds: a.durationMilliseconds })),
    oracles: oracleSets.flat().map(o => ({ oracle_id: o.oracleId, outcome: o.outcome, expected_digest: o.expectedDigest, observed_digest: o.observedDigest, evidence_refs: o.evidenceRefs })),
    percentiles: [],
  };
  return { cell, context };
}

test('partial rollback, resolved commit uncertainty and deferred NOT_MEASURED coexist without hiding outcomes', async () => {
  const { cell, context } = await compositeCandidate();
  assert.deepEqual(cell.scenario_results.map(result => result.outcome), ['PASS', 'PASS', 'NOT_MEASURED']);
  await assert.doesNotReject(validateSerializedResultCell(cell, context));
  assert.equal(cell.counts.unexpected_failure, 9);
  assert.equal(cell.counts.incomplete, 1);
  assert.equal(cell.counts.not_started, 2);
  await assert.rejects(validateSerializedResultCell({ ...cell, counts: { ...cell.counts, unexpected_failure: 0, confirmed_success: 10 } }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, scenario_results: cell.scenario_results.map(result => ({ ...result, outcome: 'PASS' })) }, context));
});

test('a real transport failure without observed injection remains FAIL even in a fault scenario', async () => {
  const { cell, context } = await compositeCandidate(true);
  await assert.doesNotReject(validateSerializedResultCell(cell, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, outcome: 'PASS', pass_conditions_met: true }, context));
});

test('cleanup is independently archived and prevents a green cell without rewriting confirmed outcomes', async () => {
  const { cell, context } = await validCandidate(true);
  assert.equal(cell.attempts[0]?.adapter_state, 'CONFIRMED');
  assert.equal(cell.counts.confirmed_success, 2);
  assert.equal(cell.scenario_results[0]?.outcome, 'FAIL');
  await assert.doesNotReject(validateSerializedResultCell(cell, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, outcome: 'PASS', pass_conditions_met: true, operational_health: 'HEALTHY' }, context));
  await assert.rejects(validateSerializedResultCell({ ...cell, attempts: cell.attempts.map(a => ({ ...a, cleanup_issues: [] })) }, context));
});
