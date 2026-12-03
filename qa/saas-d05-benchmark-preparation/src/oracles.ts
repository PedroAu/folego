import {
  BenchmarkContractError,
  MAX_ORACLE_OBSERVATIONS,
  assertOpaqueRef,
  type AdapterResult,
  type DigestPort,
  type InspectionSnapshot,
  type OperationName,
  type OracleObservation,
  type AttemptObservation,
  type AttemptOutcome,
  type AttemptPopulation,
  type InspectionPort,
  type ResultSchemaValidator,
  type BenchmarkPlan,
  type FaultPoint,
  type CleanupIssue,
} from './contracts';
import { SCENARIO_CATALOGUE, expectedAttemptId, type Participant, type ScenarioDefinition, type ScenarioStep } from './scenarios';

export type { AttemptObservation, AttemptOutcome, AttemptPopulation } from './contracts';

export interface ScenarioEvidence {
  readonly scenarioId: string;
  readonly beforeA: InspectionSnapshot;
  readonly afterA: InspectionSnapshot;
  readonly beforeB: InspectionSnapshot;
  readonly afterB: InspectionSnapshot;
  readonly attempts: readonly AttemptObservation[];
  readonly receiptCountDelta: number;
  readonly sidecarCountDelta: number;
  readonly legacyReceiptCountDelta: number;
  readonly historyCountDelta: number;
  readonly currentRevisionDelta: number;
  readonly canonicalLedgerRows: number;
  readonly foreignLedgerRows: number;
  readonly sidecarExact: boolean;
  readonly v2SnapshotDigest: string | null;
  readonly legacyCurrentSnapshotDigest: string | null;
  readonly legacyHistorySnapshotDigest: string | null;
  readonly legacyReceiptRequestHash: string | null;
  readonly expectedLegacyRequestHash: string | null;
  readonly originPreserved: boolean | null;
  readonly allFaultBoundariesUnchanged: boolean;
  readonly boundaryInspections: readonly NonNullable<Awaited<ReturnType<InspectionPort['readAttemptEvidence']>>>[];
  readonly evidenceRefs: readonly string[];
}

export interface DeclaredCounts {
  readonly planned: number; readonly attempted: number; readonly completed: number;
  readonly confirmedSuccess: number; readonly expectedRejection: number;
  readonly unexpectedFailure: number; readonly incomplete: number; readonly notStarted: number;
}

export interface ResultCellCandidate {
  readonly outcome: 'NOT_RUN' | 'BLOCKED' | 'PASS' | 'FAIL' | 'ABORTED' | 'INCONCLUSIVE';
  readonly workloadClass: 'AUTHORITY_FINANCIAL_BASE' | 'VARIANT';
  readonly cache: 'DISABLED' | 'ENABLED_VARIANT' | 'NOT_APPLICABLE';
  readonly passConditionsMet: boolean;
  readonly planned: number;
  readonly declaredCounts: DeclaredCounts;
  readonly attempts: readonly AttemptObservation[];
  readonly oracles: readonly OracleObservation[];
  readonly percentiles: readonly { readonly p: 0.5 | 0.95 | 0.99; readonly population: AttemptPopulation; readonly n: number; readonly value: number | null }[];
}

export interface SerializedAttemptObservation {
  readonly cleanup_issues: readonly CleanupIssue[];
  readonly mutation_ref: string | null;
  readonly fault_point: FaultPoint | null;
  readonly fault_applied: boolean;
  readonly attempt_id: string; readonly scenario_id: string; readonly step: number;
  readonly participant: Participant; readonly operation: OperationName; readonly operation_ref: string;
  readonly outcome: AttemptOutcome; readonly adapter_state: AdapterResult<unknown>['state'];
  readonly code: AdapterResult<unknown>['code']; readonly effect_count: number;
  readonly correlation_id: string | null; readonly oracle_refs: readonly string[];
  readonly evidence_refs: readonly string[]; readonly population: AttemptPopulation;
  readonly duration_milliseconds: number | null;
}

export interface SerializedResultCell {
  readonly scenario_results: readonly ScenarioResult[];
  readonly operational_health: 'HEALTHY' | 'EXPECTED_FAULTS_OBSERVED' | 'UNHEALTHY' | 'NOT_MEASURED';
  readonly cell_id: string;
  readonly engine: 'D1' | 'POSTGRESQL';
  readonly shadow: 'ON' | 'OFF';
  readonly outcome: ResultCellCandidate['outcome'];
  readonly workload_class: ResultCellCandidate['workloadClass'];
  readonly cache: ResultCellCandidate['cache'];
  readonly counts: {
    readonly planned: number; readonly attempted: number; readonly completed: number;
    readonly confirmed_success: number; readonly expected_rejection: number;
    readonly unexpected_failure: number; readonly incomplete: number; readonly not_started: number;
  };
  readonly attempts: readonly SerializedAttemptObservation[];
  readonly oracles: readonly {
    readonly oracle_id: string; readonly outcome: OracleObservation['outcome'];
    readonly expected_digest: string; readonly observed_digest: string | null; readonly evidence_refs: readonly string[];
  }[];
  readonly percentiles: readonly {
    readonly p: 0.5 | 0.95 | 0.99; readonly n: number; readonly population: AttemptPopulation;
    readonly unit: 'ms';
    readonly value: { readonly value: number | null; readonly unit: 'ms'; readonly null_reason: 'MEASURED' | 'NOT_SUPPORTED' | 'NOT_OBSERVABLE' | 'NOT_AUTHORIZED' | 'NOT_APPLICABLE' };
  }[];
  readonly pass_conditions_met: boolean;
  readonly duration?: SerializedMeasurement;
  readonly cost?: SerializedMeasurement;
}

export interface ScenarioResult {
  readonly scenario_id: string;
  readonly requirement: 'REQUIRED' | 'DEFERRED';
  readonly outcome: 'PASS' | 'FAIL' | 'NOT_MEASURED';
  readonly planned: number;
  readonly matched: number;
  readonly mismatched: number;
  readonly not_measured: number;
}

export interface SerializedMeasurement {
  readonly value: number | null;
  readonly unit: 'ms' | 'bytes' | 'operations' | 'brl';
  readonly null_reason: 'MEASURED' | 'NOT_SUPPORTED' | 'NOT_OBSERVABLE' | 'NOT_AUTHORIZED' | 'NOT_APPLICABLE';
}

function projection(snapshot: InspectionSnapshot): string {
  const { evidenceRef: _reference, ...state } = snapshot;
  return canonical(state);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

function sameRows(left: readonly unknown[], right: readonly unknown[]): boolean {
  return canonical(left.map(canonical).sort()) === canonical(right.map(canonical).sort());
}

function nativeConsistent(snapshot: InspectionSnapshot): boolean {
  const current = snapshot.current;
  if (snapshot.history.some(row => row.accountRef !== snapshot.accountRef)
    || snapshot.receipts.some(row => row.accountRef !== snapshot.accountRef)) return false;
  if (!current) return snapshot.revision === 0 && snapshot.currentDigest === null && snapshot.history.length === 0 && snapshot.receipts.length === 0;
  return current.accountRef === snapshot.accountRef && current.revision === snapshot.revision
    && current.snapshotDigest === snapshot.currentDigest
    && snapshot.history.some(row => row.revision === current.revision && row.snapshotDigest === current.snapshotDigest && row.updatedAt === current.updatedAt)
    && snapshot.receipts.some(row => row.mutationId === current.mutationId && row.revision === current.revision && row.requestHash === current.requestHash && row.updatedAt === current.updatedAt)
    && snapshot.history.every(row => row.revision <= current.revision)
    && snapshot.receipts.every(row => row.revision <= current.revision);
}

/** Full bidirectional sanitized projection, including every immutable receipt and sidecar. */
export function shadowEquivalent(snapshot: InspectionSnapshot): boolean {
  if (!nativeConsistent(snapshot)) return false;
  const a = snapshot.accountRef, u = snapshot.legacyUserRef;
  if (snapshot.receipts.some(row => row.accountRef !== a) || snapshot.history.some(row => row.accountRef !== a)
    || snapshot.sidecars.some(row => row.accountRef !== a)
    || snapshot.legacyReceipts.some(row => row.userRef !== u) || snapshot.legacyHistory.some(row => row.userRef !== u)) return false;
  const projected = [];
  for (const receipt of snapshot.receipts) {
    const mappings = snapshot.sidecars.filter(row => row.mutationId === receipt.mutationId);
    const mapping = mappings[0];
    if (receipt.hashVersion === 'account-v1') {
      if (mappings.length !== 1 || !mapping || mapping.legacyKey !== snapshot.legacyKey
        || mapping.mappingVersion !== 'account-legacy-v1' || mapping.accountRequestHash !== receipt.requestHash
        || mapping.revision !== receipt.revision || mapping.updatedAt !== receipt.updatedAt) return false;
    } else if (mappings.length !== 0) return false;
    projected.push({ userRef: u, mutationId: receipt.mutationId, requestHash: mapping?.legacyRequestHash ?? receipt.requestHash, revision: receipt.revision, updatedAt: receipt.updatedAt });
  }
  if (snapshot.sidecars.some(row => !snapshot.receipts.some(receipt => receipt.mutationId === row.mutationId))) return false;
  if (!sameRows(projected, snapshot.legacyReceipts)) return false;
  if (!sameRows(snapshot.history.map(({ accountRef: _owner, ...row }) => ({ ...row, userRef: u })), snapshot.legacyHistory)) return false;
  const current = snapshot.current;
  if (!current) return snapshot.legacyCurrent === null && snapshot.history.length === 0 && snapshot.receipts.length === 0;
  const receipt = projected.find(row => row.mutationId === current.mutationId);
  const nativeReceipt = snapshot.receipts.find(row => row.mutationId === current.mutationId);
  if (current.accountRef !== a || !receipt || !nativeReceipt || nativeReceipt.requestHash !== current.requestHash
    || receipt.revision !== current.revision || receipt.updatedAt !== current.updatedAt
    || snapshot.receipts.some(row => row.revision > current.revision)
    || snapshot.history.some(row => row.revision > current.revision)
    || !snapshot.history.some(row => row.revision === current.revision && row.snapshotDigest === current.snapshotDigest && row.updatedAt === current.updatedAt)) return false;
  const { accountRef: _owner, ...row } = current;
  return canonical({ ...row, userRef: u, requestHash: receipt.requestHash }) === canonical(snapshot.legacyCurrent);
}

export async function inspectScenarioEvidence(scenarioId: string, inspection: InspectionPort): Promise<ScenarioEvidence> {
  const observed = await inspection.readScenario(scenarioId);
  const { beforeA, afterA, beforeB, afterB, attempts } = observed;
  if (beforeA.accountRef !== afterA.accountRef || beforeB.accountRef !== afterB.accountRef || beforeA.accountRef === beforeB.accountRef
    || beforeA.legacyUserRef !== afterA.legacyUserRef || beforeB.legacyUserRef !== afterB.legacyUserRef
    || beforeA.legacyUserRef === beforeB.legacyUserRef) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'inspection ownership changed');
  const snapshots = [beforeA, afterA, beforeB, afterB];
  const refs = snapshots.map(snapshot => snapshot.evidenceRef);
  let allFaultBoundariesUnchanged = true;
  const boundaryInspections: NonNullable<Awaited<ReturnType<InspectionPort['readAttemptEvidence']>>>[] = [];
  if (new Set(refs).size !== refs.length) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'inspection evidence refs must be unique');
  for (const ref of refs) assertOpaqueRef(ref, 'inspectionRef');
  for (const attempt of attempts) {
    if (attempt.scenarioId !== scenarioId || attempt.evidenceRefs.length === 0) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'missing independent attempt evidence');
    for (const ref of attempt.evidenceRefs) {
      assertOpaqueRef(ref, 'attemptEvidenceRef');
      const record = await inspection.readAttemptEvidence(ref);
      if (!record || canonical(record.attempt) !== canonical(attempt)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt evidence does not resolve to this attempt');
      if (record.beforeA.accountRef !== beforeA.accountRef || record.afterA.accountRef !== afterA.accountRef
        || record.beforeB.accountRef !== beforeB.accountRef || record.afterB.accountRef !== afterB.accountRef) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt inspection ownership differs');
      for (const [actual, expected] of [[record.beforeA, beforeA], [record.afterA, afterA], [record.beforeB, beforeB], [record.afterB, afterB]] as const) {
        if (actual.legacyUserRef !== expected.legacyUserRef || actual.legacyKey !== expected.legacyKey) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt legacy identity differs');
      }
      allFaultBoundariesUnchanged = allFaultBoundariesUnchanged && unchanged(record.beforeA, record.afterA) && unchanged(record.beforeB, record.afterB);
      boundaryInspections.push(record);
      refs.push(ref);
    }
  }
  const last = afterA.current;
  const receipt = last ? afterA.receipts.find(row => row.mutationId === last.mutationId) : undefined;
  const mapping = receipt ? afterA.sidecars.find(row => row.mutationId === receipt.mutationId) : undefined;
  return {
    scenarioId, ...observed,
    receiptCountDelta: afterA.receipts.length - beforeA.receipts.length,
    sidecarCountDelta: afterA.sidecars.length - beforeA.sidecars.length,
    legacyReceiptCountDelta: afterA.legacyReceipts.length - beforeA.legacyReceipts.length,
    historyCountDelta: afterA.history.length - beforeA.history.length,
    currentRevisionDelta: afterA.revision - beforeA.revision,
    canonicalLedgerRows: afterA.canonicalLedgerRows, foreignLedgerRows: afterA.foreignLedgerRows,
    sidecarExact: shadowEquivalent(afterA), v2SnapshotDigest: last?.snapshotDigest ?? null,
    legacyCurrentSnapshotDigest: afterA.legacyCurrent?.snapshotDigest ?? null,
    legacyHistorySnapshotDigest: afterA.legacyHistory.find(row => row.revision === last?.revision)?.snapshotDigest ?? null,
    legacyReceiptRequestHash: afterA.legacyReceipts.find(row => row.mutationId === last?.mutationId)?.requestHash ?? null,
    expectedLegacyRequestHash: receipt?.hashVersion === 'account-v1' ? mapping?.legacyRequestHash ?? null : receipt?.requestHash ?? null,
    originPreserved: null, allFaultBoundariesUnchanged, boundaryInspections, evidenceRefs: [...new Set(refs)],
  };
}

function unchanged(before: InspectionSnapshot, after: InspectionSnapshot): boolean {
  return projection(before) === projection(after);
}

function key(step: Pick<ScenarioStep, 'step' | 'participant' | 'operation'>): string {
  return `${step.step}:${step.participant}:${step.operation}`;
}

function expectedOutcome(state: ScenarioStep['expectation']): AttemptOutcome {
  if (state === 'NOT_MEASURED' || state === 'UNSUPPORTED') return 'NOT_STARTED';
  if (state === 'CONFIRMED') return 'CONFIRMED_SUCCESS';
  if (state === 'EXPECTED_REJECTION') return 'EXPECTED_REJECTION';
  if (state === 'UNEXPECTED_FAILURE') return 'UNEXPECTED_FAILURE';
  return 'INCOMPLETE';
}

function agendaMatches(scenario: ScenarioDefinition, attempts: readonly AttemptObservation[]): boolean {
  const expectedSteps = scenario.steps;
  if (attempts.length !== expectedSteps.length) return false;
  const byKey = new Map<string, AttemptObservation>();
  for (const attempt of attempts) {
    if (attempt.scenarioId !== scenario.id || byKey.has(key(attempt))) return false;
    byKey.set(key(attempt), attempt);
  }
  return expectedSteps.every(step => {
    const attempt = byKey.get(key(step));
    if (!attempt) return false;
    return attempt.attemptRef === expectedAttemptId(scenario.id, step)
      && attempt.operation === step.operation
      && attempt.adapterState === (step.expectation === 'NOT_MEASURED' ? 'UNSUPPORTED' : step.expectation)
      && attempt.outcome === expectedOutcome(step.expectation)
      && attempt.code === (step.expectation === 'NOT_MEASURED' ? 'CAPABILITY_UNSUPPORTED' : step.expectedCode)
      && (step.expectation !== 'NOT_MEASURED' || attempt.durationMilliseconds === null)
      && attempt.effectCount === step.expectedEffectDelta
      && attempt.mutationRef === step.mutationRef
      && attempt.faultPoint === (step.faultPoint ?? null)
      && attempt.faultApplied === (step.faultPoint !== undefined)
      && attempt.population === expectedPopulation(attempt)
      && step.oracleIds.every(oracleId => attempt.oracleRefs.includes(oracleId));
  });
}

function expectedPopulation(attempt: AttemptObservation): AttemptPopulation {
  if (attempt.adapterState === 'UNSUPPORTED') return 'NOT_STARTED';
  if (attempt.adapterState === 'UNEXPECTED_FAILURE') return attempt.faultApplied ? 'INJECTED_FAILURE' : 'UNEXPECTED_FAILURE';
  if (attempt.adapterState === 'CONFIRMED') return attempt.effectCount === 1 ? 'NEW_SUCCESS' : 'REPLAY_SUCCESS';
  if (attempt.adapterState === 'EXPECTED_REJECTION') return 'EXPECTED_CONFLICT';
  return attempt.adapterState === 'COMMIT_UNCERTAIN' ? 'TIMEOUT' : 'CANCELLED';
}

function findAttempt(evidence: ScenarioEvidence, step: number, participant: Participant, operation: OperationName): AttemptObservation | undefined {
  return evidence.attempts.find(attempt => attempt.step === step && attempt.participant === participant && attempt.operation === operation);
}

function expectedOraclePass(oracleId: string, scenario: ScenarioDefinition, evidence: ScenarioEvidence): boolean {
  if (!agendaMatches(scenario, evidence.attempts)) return false;
  const successfulEffects = evidence.attempts.reduce((sum, attempt) => sum + attempt.effectCount, 0);
  switch (oracleId) {
    case 'provision-one-account': return successfulEffects === 1 && evidence.afterA.accountRef === evidence.beforeA.accountRef;
    case 'tenant-b-unchanged': return unchanged(evidence.beforeB, evidence.afterB) && successfulEffects === 0;
    case 'cas-one-winner': return successfulEffects === 1 && evidence.currentRevisionDelta === 1;
    case 'cross-account-independent': return successfulEffects === 2 && evidence.afterA.revision === evidence.beforeA.revision + 1 && evidence.afterB.revision === evidence.beforeB.revision + 1;
    case 'replay-converges': {
      const winner = findAttempt(evidence, 1, 'A1', 'SAVE');
      const replay = findAttempt(evidence, 1, 'A2', 'SAVE');
      const divergent = findAttempt(evidence, 2, 'A', 'SAVE');
      return winner?.code === 'OK' && winner.effectCount === 1
        && replay?.code === 'OK' && replay.effectCount === 0
        && divergent?.code === 'IDEMPOTENCY_CONFLICT' && divergent.effectCount === 0
        && evidence.receiptCountDelta === 1;
    }
    case 'pruned-no-effect': return findAttempt(evidence, 3, 'A', 'SAVE')?.code === 'MUTATION_RESULT_PRUNED' && evidence.receiptCountDelta === 1 && evidence.currentRevisionDelta === 1;
    case 'sidecar-exact': return successfulEffects === 1
      && evidence.receiptCountDelta === 1 && evidence.sidecarCountDelta === 1 && evidence.legacyReceiptCountDelta === 1
      && evidence.sidecarExact && evidence.v2SnapshotDigest !== null
      && evidence.v2SnapshotDigest === evidence.legacyCurrentSnapshotDigest
      && evidence.v2SnapshotDigest === evidence.legacyHistorySnapshotDigest
      && evidence.expectedLegacyRequestHash !== null
      && evidence.legacyReceiptRequestHash === evidence.expectedLegacyRequestHash;
    case 'shadow-off-no-sidecar': return successfulEffects === 1 && evidence.sidecarCountDelta === 0 && evidence.legacyReceiptCountDelta === 0
      && sameRows(evidence.beforeA.sidecars, evidence.afterA.sidecars)
      && canonical(evidence.beforeA.legacyCurrent) === canonical(evidence.afterA.legacyCurrent)
      && sameRows(evidence.beforeA.legacyHistory, evidence.afterA.legacyHistory)
      && sameRows(evidence.beforeA.legacyReceipts, evidence.afterA.legacyReceipts);
    case 'legacy-shadow-exact': return successfulEffects === 1 && evidence.receiptCountDelta === 1
      && evidence.sidecarCountDelta === 0 && evidence.legacyReceiptCountDelta === 1
      && evidence.afterA.receipts.find(row => row.mutationId === evidence.afterA.current?.mutationId)?.hashVersion === 'legacy-user-v1'
      && shadowEquivalent(evidence.afterA);
    case 'canonical-ledger-only': return evidence.canonicalLedgerRows === 1 && evidence.foreignLedgerRows >= 1 && successfulEffects === 0;
    case 'fence-no-stale-write': return evidence.afterA.generation === evidence.beforeA.generation + 1 && evidence.currentRevisionDelta === 0;
    case 'atomic-no-partial-effect': return successfulEffects === 0 && evidence.allFaultBoundariesUnchanged && unchanged(evidence.beforeA, evidence.afterA) && evidence.receiptCountDelta === 0 && evidence.sidecarCountDelta === 0 && evidence.legacyReceiptCountDelta === 0 && evidence.historyCountDelta === 0;
    case 'commit-uncertain-one-effect': return findAttempt(evidence, 1, 'A', 'SAVE')?.code === 'COMMIT_RESPONSE_LOST'
      && findAttempt(evidence, 2, 'A', 'LOOKUP_RECEIPT')?.mutationRef === findAttempt(evidence, 1, 'A', 'SAVE')?.mutationRef
      && evidence.receiptCountDelta === 1 && evidence.currentRevisionDelta === 1;
    case 'restore-own-only': return successfulEffects === 1 && unchanged(evidence.beforeB, evidence.afterB);
    case 'migration-origin-preserved': return evidence.originPreserved === true;
    case 'dr-not-measured': return false;
    default: throw new BenchmarkContractError('INTEGRITY_FAILURE', 'oracle ID is not in the frozen evaluator catalogue');
  }
}

export async function evaluateScenarioOracles(evidence: ScenarioEvidence, digest: DigestPort): Promise<readonly OracleObservation[]> {
  const scenario = SCENARIO_CATALOGUE.find(candidate => candidate.id === evidence.scenarioId);
  if (!scenario) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'scenario is not in the frozen catalogue');
  if (scenario.requiredOracleIds.length < 1 || scenario.requiredOracleIds.length > MAX_ORACLE_OBSERVATIONS) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'oracle cardinality is invalid');
  return Promise.all(scenario.requiredOracleIds.map(async oracleId => {
    const expectedDigest = await digest.sha256Utf8(canonical({ oracleId, scenario, expectedOutcome: 'PASS' }));
    if (oracleId === 'dr-not-measured' || (oracleId === 'migration-origin-preserved' && evidence.originPreserved === null)) return { oracleId, expectedDigest, observedDigest: null, outcome: 'NOT_MEASURED' as const, evidenceRefs: evidence.evidenceRefs };
    const passed = expectedOraclePass(oracleId, scenario, evidence);
    const observedDigest = await digest.sha256Utf8(canonical({ oracleId, evidence }));
    return { oracleId, expectedDigest, observedDigest, outcome: passed ? 'PASS' as const : 'FAIL' as const, evidenceRefs: evidence.evidenceRefs };
  }));
}

export function assertTenantUnchanged(before: InspectionSnapshot, after: InspectionSnapshot, protectedAccountRef: string): void {
  assertOpaqueRef(protectedAccountRef, 'protectedAccountRef');
  if (before.accountRef !== protectedAccountRef || after.accountRef !== protectedAccountRef || !unchanged(before, after)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'protected account changed or wrong account was inspected');
}

export function assertCountEquations(counts: DeclaredCounts): void {
  if (counts.attempted !== counts.completed + counts.incomplete) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempted equation failed');
  if (counts.completed !== counts.confirmedSuccess + counts.expectedRejection + counts.unexpectedFailure) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'completed equation failed');
  if (counts.planned !== counts.attempted + counts.notStarted) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'planned equation failed');
}

function validateResultCell(cell: ResultCellCandidate): void {
  if (cell.attempts.length > 100_000 || cell.oracles.length < 1 || cell.oracles.length > MAX_ORACLE_OBSERVATIONS) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'cell cardinality is invalid');
  const attempted = cell.attempts.filter(attempt => attempt.outcome !== 'NOT_STARTED').length;
  const incomplete = cell.attempts.filter(attempt => attempt.outcome === 'INCOMPLETE').length;
  const counts: DeclaredCounts = {
    planned: cell.planned, attempted, completed: attempted - incomplete,
    confirmedSuccess: cell.attempts.filter(attempt => attempt.outcome === 'CONFIRMED_SUCCESS').length,
    expectedRejection: cell.attempts.filter(attempt => attempt.outcome === 'EXPECTED_REJECTION').length,
    unexpectedFailure: cell.attempts.filter(attempt => attempt.outcome === 'UNEXPECTED_FAILURE').length,
    incomplete, notStarted: cell.attempts.filter(attempt => attempt.outcome === 'NOT_STARTED').length,
  };
  assertCountEquations(counts);
  for (const field of Object.keys(counts) as readonly (keyof DeclaredCounts)[]) if (cell.declaredCounts[field] !== counts[field]) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'declared counts differ from independently recomputed attempts');
  const oracleIds = new Set(cell.oracles.map(oracle => oracle.oracleId));
  const attemptIds = new Set<string>();
  for (const attempt of cell.attempts) {
    if (!Array.isArray(attempt.cleanupIssues) || attempt.cleanupIssues.length > 3
      || new Set(attempt.cleanupIssues).size !== attempt.cleanupIssues.length
      || attempt.cleanupIssues.some(issue => !['RELEASE_FAILURE', 'ROLLBACK_FAILURE', 'CANCEL_FAILURE'].includes(issue))) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'cleanup issues are outside the closed contract');
    assertOpaqueRef(attempt.attemptRef, 'attemptRef'); assertOpaqueRef(attempt.operationRef, 'operationRef');
    assertOpaqueRef(attempt.scenarioId, 'scenarioId');
    if (!Number.isSafeInteger(attempt.step) || attempt.step < 1 || !Number.isSafeInteger(attempt.effectCount) || attempt.effectCount < 0 || attempt.effectCount > 1) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt step or effect is invalid');
    if (attempt.durationMilliseconds !== null && (!Number.isFinite(attempt.durationMilliseconds) || attempt.durationMilliseconds < 0)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt duration is invalid');
    const coherentOutcome = attempt.adapterState === 'CONFIRMED' ? 'CONFIRMED_SUCCESS'
      : attempt.adapterState === 'EXPECTED_REJECTION' ? 'EXPECTED_REJECTION'
      : attempt.adapterState === 'UNEXPECTED_FAILURE' ? 'UNEXPECTED_FAILURE'
      : attempt.adapterState === 'UNSUPPORTED' ? 'NOT_STARTED' : 'INCOMPLETE';
    if (attempt.outcome !== coherentOutcome) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt outcome does not match adapter state');
    if (attemptIds.has(attempt.attemptRef)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt ID is duplicated');
    attemptIds.add(attempt.attemptRef);
    if (attempt.oracleRefs.some(reference => !oracleIds.has(reference))) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'attempt references an unknown oracle');
  }
  const percentileKeys = new Set<string>();
  for (const percentile of cell.percentiles) {
    const percentileKey = `${percentile.p}:${percentile.population}`;
    if (percentileKeys.has(percentileKey)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'percentile population is duplicated');
    percentileKeys.add(percentileKey);
    const durations = cell.attempts.filter(attempt => attempt.population === percentile.population && attempt.durationMilliseconds !== null).map(attempt => attempt.durationMilliseconds as number);
    const recomputed = nearestRank(durations, percentile.p);
    if (percentile.n !== durations.length || percentile.value !== recomputed) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'percentile differs from independently recomputed population');
  }
  if (cell.workloadClass === 'AUTHORITY_FINANCIAL_BASE' && cell.cache !== 'DISABLED') throw new BenchmarkContractError('INTEGRITY_FAILURE', 'base authority/financial cell requires cache disabled');
  if (cell.outcome === 'PASS') {
    if (!cell.passConditionsMet) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'PASS requires pass conditions marker after independent validation');
    if (attempted < 1) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'PASS requires measured attempts');
    // Fault outcomes stay in their operational partitions. Scenario qualification is recomputed below the schema boundary.
  }
}

export function qualifyScenario(scenario: ScenarioDefinition, evidence: ScenarioEvidence, oracles: readonly OracleObservation[], shadow: 'ON' | 'OFF'): ScenarioResult {
  const agendaValid = agendaMatches(scenario, evidence.attempts);
  const snapshots = [evidence.beforeA, evidence.afterA, evidence.beforeB, evidence.afterB];
  const integrity = snapshots.every(nativeConsistent) && (shadow === 'OFF' || snapshots.every(shadowEquivalent));
  const unmeasured = scenario.steps.filter(step => step.expectation === 'NOT_MEASURED').length;
  const matchedSteps = scenario.steps.filter(step => {
    const attempt = evidence.attempts.find(item => key(item) === key(step));
    return attempt !== undefined && agendaMatches({ ...scenario, steps: [step] }, [attempt]);
  });
  const notMeasured = matchedSteps.filter(step => step.expectation === 'NOT_MEASURED').length;
  const deferredUnchanged = unchanged(evidence.beforeA, evidence.afterA) && unchanged(evidence.beforeB, evidence.afterB) && evidence.allFaultBoundariesUnchanged;
  const outcome = !agendaValid || !integrity || evidence.attempts.some(attempt => attempt.cleanupIssues.length > 0) || oracles.some(oracle => oracle.outcome === 'FAIL') ? 'FAIL'
    : oracles.every(oracle => oracle.outcome === 'PASS') ? 'PASS'
    : unmeasured === scenario.steps.length && deferredUnchanged && oracles.every(oracle => oracle.outcome === 'NOT_MEASURED') ? 'NOT_MEASURED' : 'FAIL';
  return { scenario_id: scenario.id, requirement: scenario.measurementRequirement ?? 'REQUIRED', outcome,
    planned: scenario.steps.length, matched: matchedSteps.length - notMeasured,
    mismatched: scenario.steps.length - matchedSteps.length, not_measured: notMeasured };
}

export function convertSerializedResultCell(cell: SerializedResultCell): ResultCellCandidate {
  return {
    outcome: cell.outcome, workloadClass: cell.workload_class, cache: cell.cache, passConditionsMet: cell.pass_conditions_met, planned: cell.counts.planned,
    declaredCounts: {
      planned: cell.counts.planned, attempted: cell.counts.attempted, completed: cell.counts.completed,
      confirmedSuccess: cell.counts.confirmed_success, expectedRejection: cell.counts.expected_rejection,
      unexpectedFailure: cell.counts.unexpected_failure, incomplete: cell.counts.incomplete, notStarted: cell.counts.not_started,
    },
    attempts: cell.attempts.map(attempt => ({
      cleanupIssues: attempt.cleanup_issues,
      mutationRef: attempt.mutation_ref, faultPoint: attempt.fault_point, faultApplied: attempt.fault_applied,
      attemptRef: attempt.attempt_id, scenarioId: attempt.scenario_id, step: attempt.step,
      participant: attempt.participant, operation: attempt.operation, operationRef: attempt.operation_ref,
      correlationRef: attempt.correlation_id,
      outcome: attempt.outcome, adapterState: attempt.adapter_state, code: attempt.code,
      effectCount: attempt.effect_count, oracleRefs: attempt.oracle_refs, evidenceRefs: attempt.evidence_refs,
      population: attempt.population, durationMilliseconds: attempt.duration_milliseconds,
    })),
    oracles: cell.oracles.map(oracle => ({ oracleId: oracle.oracle_id, outcome: oracle.outcome, expectedDigest: oracle.expected_digest, observedDigest: oracle.observed_digest, evidenceRefs: oracle.evidence_refs })),
    percentiles: cell.percentiles.map(percentile => ({ p: percentile.p, n: percentile.n, population: percentile.population, value: percentile.value.value })),
  };
}

export interface ResultValidationContext {
  readonly plan: BenchmarkPlan;
  readonly inspection: InspectionPort;
  readonly digest: DigestPort;
  readonly schema: ResultSchemaValidator;
}

export async function validateSerializedResultCell(value: unknown, context: ResultValidationContext): Promise<SerializedResultCell> {
  const schemaHash = context.plan.sourceHashes['result.schema.json'];
  if (!schemaHash) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'result schema hash is missing');
  // Mandatory injected runtime JSON Schema boundary; TypeScript is not validation.
  context.schema.assertCell(value, schemaHash);
  const cell = value as SerializedResultCell;
  if (cell.engine !== context.plan.engine || cell.shadow !== context.plan.shadow) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'cell differs from frozen plan');
  const candidate = convertSerializedResultCell(cell);
  const observedAttempts: AttemptObservation[] = [];
  const recomputedOracles: OracleObservation[] = [];
  const scenarioResults: ScenarioResult[] = [];
  for (const scenarioId of context.plan.scenarioIds) {
    const scenario = SCENARIO_CATALOGUE.find(item => item.id === scenarioId);
    if (!scenario) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'unknown frozen scenario');
    const evidence = await inspectScenarioEvidence(scenarioId, context.inspection);
    if ((scenarioId === 'sidecar-shadow-on' || scenarioId === 'legacy-shadow-on') && cell.shadow !== 'ON'
      || (scenarioId === 'shadow-off' || scenarioId === 'legacy-shadow-off') && cell.shadow !== 'OFF') throw new BenchmarkContractError('INTEGRITY_FAILURE', 'scenario shadow mode differs from cell');
    observedAttempts.push(...evidence.attempts);
    const oracles = await evaluateScenarioOracles(evidence, context.digest);
    recomputedOracles.push(...oracles);
    scenarioResults.push(qualifyScenario(scenario, evidence, oracles, cell.shadow));
  }
  if (!sameRows(candidate.attempts, observedAttempts)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'result attempts differ from independent observation');
  if (!sameRows(candidate.oracles, recomputedOracles)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'result oracles differ from recalculated evidence');
  if (!sameRows(cell.scenario_results, scenarioResults)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'scenario results differ from independent qualification');
  const expectedPlanned = context.plan.scenarioIds.reduce((sum, id) => sum + (SCENARIO_CATALOGUE.find(item => item.id === id)?.steps.length ?? 0), 0);
  if (cell.counts.planned !== expectedPlanned) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'planned count differs from frozen agenda');
  const required = scenarioResults.filter(result => result.requirement === 'REQUIRED');
  const failed = scenarioResults.some(result => result.outcome === 'FAIL');
  const pass = !failed && required.length > 0 && required.every(result => result.outcome === 'PASS')
    && observedAttempts.some(attempt => attempt.outcome !== 'NOT_STARTED');
  const health = failed ? 'UNHEALTHY' : observedAttempts.every(attempt => attempt.outcome === 'NOT_STARTED') ? 'NOT_MEASURED'
    : observedAttempts.some(attempt => attempt.outcome === 'UNEXPECTED_FAILURE' || attempt.outcome === 'INCOMPLETE') ? 'EXPECTED_FAULTS_OBSERVED' : 'HEALTHY';
  if (cell.operational_health !== health || (failed && cell.outcome !== 'FAIL')) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'operational health or failure outcome is inconsistent');
  if (cell.pass_conditions_met !== pass || (cell.outcome === 'PASS' && !pass)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'PASS marker differs from independently derived conditions');
  for (const percentile of cell.percentiles) {
    if (percentile.unit !== 'ms' || percentile.value.unit !== 'ms') throw new BenchmarkContractError('INTEGRITY_FAILURE', 'percentile unit must be ms');
    const measured = percentile.value.null_reason === 'MEASURED';
    if (measured !== (typeof percentile.value.value === 'number')) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'serialized percentile null reason is inconsistent');
  }
  validateResultCell(candidate);
  return cell;
}

export function nearestRank(values: readonly number[], percentile: 0.5 | 0.95 | 0.99): number | null {
  if (values.length === 0) return null;
  if (values.some(value => !Number.isFinite(value) || value < 0)) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'invalid percentile sample');
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.ceil(percentile * ordered.length) - 1] ?? null;
}
