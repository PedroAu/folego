import {
  BenchmarkContractError,
  type BenchmarkPlan,
  type EvidenceSink,
  type InspectionPort,
  type DigestPort,
  type ResultSchemaValidator,
  type OracleObservation,
  type PersistenceAdapter,
  SOURCE_STATE,
  MAX_ORACLE_OBSERVATIONS,
  MAX_SCENARIO_ID_LENGTH,
  assertSha256,
} from './contracts';
import { SCENARIO_CATALOGUE, type ScenarioDefinition } from './scenarios';
import { validateSerializedResultCell, type SerializedResultCell } from './oracles';

export interface PreparedHarness {
  readonly state: typeof SOURCE_STATE;
  readonly plan: BenchmarkPlan;
  readonly scenarios: readonly ScenarioDefinition[];
  readonly adapter: PersistenceAdapter;
  readonly inspection: InspectionPort;
  validateResultCell(cell: unknown): Promise<SerializedResultCell>;
  recordValidatedEvidence(cell: unknown): Promise<void>;
  readonly execution: 'BLOCKED_PENDING_B3';
}

const SEED_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SOURCE_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function validateRelativeSourcePath(path: string): void {
  if (path.length < 1 || path.length > 240 || path.startsWith('/') || path.endsWith('/') || path.includes('\\')) {
    throw new BenchmarkContractError('INVALID_PLAN', 'source path is not a safe relative path');
  }
  const segments = path.split('/');
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..' || !SOURCE_SEGMENT_PATTERN.test(segment))) {
    throw new BenchmarkContractError('INVALID_PLAN', 'source path is not a safe relative path');
  }
}

export function validatePlan(plan: BenchmarkPlan): readonly ScenarioDefinition[] {
  if (plan.schemaVersion !== 'saas-d05-plan/v1' || plan.story !== 'SAAS-D05-BENCHMARK') {
    throw new BenchmarkContractError('INVALID_PLAN', 'unknown plan contract');
  }
  if (plan.sourceState !== SOURCE_STATE || plan.executable !== false || plan.authorization !== 'PENDING_B3') {
    throw new BenchmarkContractError('AUTHORIZATION_REQUIRED', 'B0+B1 plans must remain non-executable');
  }
  if (plan.pathPolicy.root !== 'FROZEN_REALPATH_REQUIRED' || plan.pathPolicy.symlinks !== 'REJECT' || plan.pathPolicy.containment !== 'REALPATH_MUST_REMAIN_UNDER_ROOT') {
    throw new BenchmarkContractError('INVALID_PLAN', 'source path policy must reject symlinks and require frozen-root containment');
  }
  if (!SEED_PATTERN.test(plan.seed)) {
    throw new BenchmarkContractError('INVALID_PLAN', 'seed is outside the closed allowlist');
  }
  const hashes = Object.entries(plan.sourceHashes);
  if (hashes.length === 0 || hashes.length > 64) {
    throw new BenchmarkContractError('INVALID_PLAN', 'source hash inventory must contain 1..64 entries');
  }
  for (const [path, digest] of hashes) {
    validateRelativeSourcePath(path);
    assertSha256(digest, path);
  }
  if (plan.scenarioIds.length < 1 || plan.scenarioIds.length > SCENARIO_CATALOGUE.length) {
    throw new BenchmarkContractError('INVALID_PLAN', 'scenario cardinality is outside the catalogue boundary');
  }
  if (plan.scenarioIds.some(id => id.length < 1 || id.length > MAX_SCENARIO_ID_LENGTH || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))) {
    throw new BenchmarkContractError('INVALID_PLAN', 'scenario ID is outside the allowlist');
  }
  const uniqueIds = new Set(plan.scenarioIds);
  if (uniqueIds.size !== plan.scenarioIds.length || uniqueIds.size === 0) {
    throw new BenchmarkContractError('INVALID_PLAN', 'scenario IDs must be non-empty and unique');
  }
  return plan.scenarioIds.map(id => {
    const scenario = SCENARIO_CATALOGUE.find(candidate => candidate.id === id);
    if (!scenario) throw new BenchmarkContractError('INVALID_PLAN', 'scenario ID is not in the frozen catalogue');
    return scenario;
  });
}

export function prepareHarness(dependencies: {
  readonly plan: BenchmarkPlan;
  readonly adapter: PersistenceAdapter;
  readonly inspection: InspectionPort;
  readonly evidence: EvidenceSink;
  readonly digest: DigestPort;
  readonly schema: ResultSchemaValidator;
}): PreparedHarness {
  const scenarios = validatePlan(dependencies.plan);
  if (dependencies.adapter.engine !== dependencies.plan.engine) {
    throw new BenchmarkContractError('INVALID_PLAN', 'adapter engine does not match plan engine');
  }
  return Object.freeze({
    state: SOURCE_STATE,
    plan: dependencies.plan,
    scenarios,
    adapter: dependencies.adapter,
    inspection: dependencies.inspection,
    async validateResultCell(cell: unknown): Promise<SerializedResultCell> { return validateSerializedResultCell(cell, dependencies); },
    async recordValidatedEvidence(value: unknown): Promise<void> {
      const cell = await validateSerializedResultCell(value, dependencies);
      // Only independently validated attempts can generate sink events; no producer event list.
      for (const attempt of cell.attempts) await dependencies.evidence.record({
        event: 'ATTEMPT', operation: attempt.operation, attemptRef: attempt.attempt_id,
        correlationRef: attempt.correlation_id, evidenceRefs: attempt.evidence_refs,
        durationMilliseconds: attempt.duration_milliseconds,
        outcome: attempt.outcome === 'CONFIRMED_SUCCESS' ? 'CONFIRMED'
          : attempt.outcome === 'EXPECTED_REJECTION' ? 'EXPECTED_REJECTION'
          : attempt.outcome === 'UNEXPECTED_FAILURE' ? 'FAILED'
          : attempt.outcome === 'NOT_STARTED' ? 'NOT_MEASURED' : 'INCOMPLETE',
      });
      for (const attempt of cell.attempts) if (attempt.cleanup_issues.length > 0) await dependencies.evidence.record({
        event: 'CLEANUP', outcome: 'FAILED', operation: attempt.operation,
        attemptRef: attempt.attempt_id, correlationRef: attempt.correlation_id,
        evidenceRefs: attempt.evidence_refs, durationMilliseconds: null,
      });
    },
    execution: 'BLOCKED_PENDING_B3' as const,
  });
}

export function assertOracleSetIsConclusive(observations: readonly OracleObservation[]): void {
  if (observations.length === 0) {
    throw new BenchmarkContractError('INTEGRITY_FAILURE', 'no oracle observations were provided');
  }
  if (observations.length > MAX_ORACLE_OBSERVATIONS) {
    throw new BenchmarkContractError('INTEGRITY_FAILURE', 'oracle observation cardinality exceeded');
  }
  const nonPass = observations.filter(observation => observation.outcome !== 'PASS');
  if (nonPass.length > 0) {
    throw new BenchmarkContractError(
      'INTEGRITY_FAILURE',
      `oracle set is not conclusive: non_pass_count=${nonPass.length}`,
    );
  }
}

export function executionIsAuthorized(): false {
  return false;
}
