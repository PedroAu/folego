import type { AdapterResult, FaultPoint, OperationName } from './contracts';

export type Participant = 'A' | 'B' | 'A1' | 'A2' | 'CONTROL';
export type AccountLabel = 'ACCOUNT_A' | 'ACCOUNT_B' | 'NONE';

export interface ScenarioStep {
  readonly step: number;
  readonly participant: Participant;
  readonly operation: OperationName;
  readonly targetAccount: AccountLabel;
  readonly baseRevision: number | null;
  readonly mutationRef: string | null;
  readonly contentRef: string | null;
  readonly barrier: string | null;
  readonly expectation: AdapterResult<unknown>['state'] | 'NOT_MEASURED';
  readonly expectedCode: AdapterResult<unknown>['code'] | null;
  readonly expectedEffectDelta: 0 | 1;
  readonly oracleIds: readonly string[];
  readonly faultPoint?: FaultPoint;
}

export interface ScenarioDefinition {
  /** Omitted means REQUIRED. Only explicitly future capabilities are DEFERRED. */
  readonly measurementRequirement?: 'DEFERRED';
  readonly id: string;
  readonly purpose: string;
  readonly hardFailure: boolean;
  readonly requiredOracleIds: readonly string[];
  readonly steps: readonly ScenarioStep[];
}

export function expectedAttemptId(scenarioId: string, step: Pick<ScenarioStep, 'step' | 'participant' | 'operation'>): string {
  return `attempt:${scenarioId}:${step.step}:${step.participant.toLowerCase()}:${step.operation.toLowerCase()}`;
}

const PARTIAL_FAILURE_POINTS: readonly FaultPoint[] = [
  'BEFORE_CURRENT', 'AFTER_GENERATION_CHECK', 'AFTER_HISTORY', 'AFTER_CURRENT',
  'AFTER_RECEIPT', 'AFTER_SIDECAR', 'AFTER_SHADOW', 'AFTER_PRUNE', 'BEFORE_COMMIT',
];

const partialFailureSteps: readonly ScenarioStep[] = PARTIAL_FAILURE_POINTS.map((faultPoint, index) => ({
  step: index + 1, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A',
  baseRevision: 1, mutationRef: `partial-${index + 1}`, contentRef: `content-${index + 1}`,
  barrier: `fresh-cell-${faultPoint.toLowerCase()}`, expectation: 'UNEXPECTED_FAILURE',
  expectedCode: 'TRANSPORT_FAILURE', expectedEffectDelta: 0,
  oracleIds: ['atomic-no-partial-effect'], faultPoint,
}));

export const SCENARIO_CATALOGUE: readonly ScenarioDefinition[] = Object.freeze([
  { id: 'provision-convergence', purpose: 'same provider/subject converges; different subjects never merge by email', hardFailure: true, requiredOracleIds: ['provision-one-account'], steps: [
    { step: 1, participant: 'A1', operation: 'PROVISION', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: null, contentRef: 'identity-a', barrier: 'provision-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['provision-one-account'] },
    { step: 1, participant: 'A2', operation: 'PROVISION', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: null, contentRef: 'identity-a', barrier: 'provision-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 0, oracleIds: ['provision-one-account'] },
  ] },
  { id: 'tenant-a-b', purpose: 'A attempts to select B; every B projection stays byte-identical', hardFailure: true, requiredOracleIds: ['tenant-b-unchanged'], steps: [
    { step: 1, participant: 'CONTROL', operation: 'READ_CURRENT', targetAccount: 'ACCOUNT_B', baseRevision: null, mutationRef: null, contentRef: 'before-b', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 0, oracleIds: ['tenant-b-unchanged'] },
    { step: 2, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_B', baseRevision: 1, mutationRef: 'forged-a-to-b', contentRef: 'a-content', barrier: null, expectation: 'EXPECTED_REJECTION', expectedCode: 'ACCOUNT_FORBIDDEN', expectedEffectDelta: 0, oracleIds: ['tenant-b-unchanged'] },
    { step: 3, participant: 'CONTROL', operation: 'READ_CURRENT', targetAccount: 'ACCOUNT_B', baseRevision: null, mutationRef: null, contentRef: 'after-b', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 0, oracleIds: ['tenant-b-unchanged'] },
  ] },
  { id: 'cas-same-account', purpose: 'two writes to the same base produce exactly one effect and one conflict', hardFailure: true, requiredOracleIds: ['cas-one-winner'], steps: [
    { step: 1, participant: 'A1', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'cas-a1', contentRef: 'cas-content-1', barrier: 'cas-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['cas-one-winner'] },
    { step: 1, participant: 'A2', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'cas-a2', contentRef: 'cas-content-2', barrier: 'cas-race', expectation: 'EXPECTED_REJECTION', expectedCode: 'REVISION_CONFLICT', expectedEffectDelta: 0, oracleIds: ['cas-one-winner'] },
  ] },
  { id: 'cas-cross-account', purpose: 'A and B CAS are independent and both persist once', hardFailure: true, requiredOracleIds: ['cross-account-independent'], steps: [
    { step: 1, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'cas-a', contentRef: 'a-content', barrier: 'cross-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['cross-account-independent'] },
    { step: 1, participant: 'B', operation: 'SAVE', targetAccount: 'ACCOUNT_B', baseRevision: 1, mutationRef: 'cas-b', contentRef: 'b-content', barrier: 'cross-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['cross-account-independent'] },
  ] },
  { id: 'replay-equal-divergent-pruned', purpose: 'equal concurrent replay converges; divergent conflicts; pruned result never recreates effect', hardFailure: true, requiredOracleIds: ['replay-converges', 'pruned-no-effect'], steps: [
    { step: 1, participant: 'A1', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'replay-1', contentRef: 'content-same', barrier: 'receipt-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['replay-converges'] },
    { step: 1, participant: 'A2', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'replay-1', contentRef: 'content-same', barrier: 'receipt-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 0, oracleIds: ['replay-converges'] },
    { step: 2, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'replay-1', contentRef: 'content-different', barrier: null, expectation: 'EXPECTED_REJECTION', expectedCode: 'IDEMPOTENCY_CONFLICT', expectedEffectDelta: 0, oracleIds: ['replay-converges'] },
    { step: 3, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'replay-pruned', contentRef: 'content-pruned', barrier: null, expectation: 'EXPECTED_REJECTION', expectedCode: 'MUTATION_RESULT_PRUNED', expectedEffectDelta: 0, oracleIds: ['pruned-no-effect'] },
  ] },
  { id: 'sidecar-shadow-on', purpose: 'new account-v1 receipt has exactly one matching immutable sidecar', hardFailure: true, requiredOracleIds: ['sidecar-exact'], steps: [
    { step: 1, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'sidecar-1', contentRef: 'account-v1-with-provenance', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['sidecar-exact'] },
    { step: 2, participant: 'A', operation: 'VERIFY_SHADOW', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: 'sidecar-1', contentRef: null, barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 0, oracleIds: ['sidecar-exact'] },
  ] },
  { id: 'legacy-shadow-on', purpose: 'legacy-user-v1 projects all legacy tables without a sidecar', hardFailure: true, requiredOracleIds: ['legacy-shadow-exact'], steps: [
    { step: 1, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'legacy-on-1', contentRef: 'legacy-user-v1', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['legacy-shadow-exact'] },
  ] },
  { id: 'legacy-shadow-off', purpose: 'legacy-user-v1 OFF preserves all cloud rows under identity.subject', hardFailure: true, requiredOracleIds: ['shadow-off-no-sidecar'], steps: [
    { step: 1, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'legacy-off-1', contentRef: 'legacy-user-v1', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['shadow-off-no-sidecar'] },
  ] },
  { id: 'shadow-off', purpose: 'exclusive v2 writes have no sidecar and supply no rollback proof', hardFailure: false, requiredOracleIds: ['shadow-off-no-sidecar'], steps: [
    { step: 1, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'shadow-off-1', contentRef: 'account-v1', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['shadow-off-no-sidecar'] },
    { step: 2, participant: 'A', operation: 'VERIFY_SHADOW', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: 'shadow-off-1', contentRef: null, barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 0, oracleIds: ['shadow-off-no-sidecar'] },
  ] },
  { id: 'ledger-canonical-selection', purpose: 'foreign migration ledger row cannot authorize the canonical writer', hardFailure: true, requiredOracleIds: ['canonical-ledger-only'], steps: [
    { step: 1, participant: 'CONTROL', operation: 'FENCE', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: null, contentRef: 'foreign-migration-row', barrier: null, expectation: 'EXPECTED_REJECTION', expectedCode: 'FENCE_STALE', expectedEffectDelta: 0, oracleIds: ['canonical-ledger-only'] },
  ] },
  { id: 'fence-generation', purpose: 'stale generation cannot publish proof or write after authority transition', hardFailure: true, requiredOracleIds: ['fence-no-stale-write'], steps: [
    { step: 1, participant: 'CONTROL', operation: 'FENCE', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: null, contentRef: 'canonical-generation', barrier: 'fence-write-race', expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['fence-no-stale-write'] },
    { step: 2, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'stale-generation', contentRef: 'stale-content', barrier: 'fence-write-race', expectation: 'EXPECTED_REJECTION', expectedCode: 'FENCE_STALE', expectedEffectDelta: 0, oracleIds: ['fence-no-stale-write'] },
  ] },
  { id: 'partial-failure', purpose: 'every named write boundary remains all-or-nothing in a fresh cell', hardFailure: true, requiredOracleIds: ['atomic-no-partial-effect'], steps: partialFailureSteps },
  { id: 'commit-response-lost', purpose: 'commit uncertainty resolves by original receipt without a new mutation ID', hardFailure: true, requiredOracleIds: ['commit-uncertain-one-effect'], steps: [
    { step: 1, participant: 'A', operation: 'SAVE', targetAccount: 'ACCOUNT_A', baseRevision: 1, mutationRef: 'commit-lost-1', contentRef: 'commit-content', barrier: null, expectation: 'COMMIT_UNCERTAIN', expectedCode: 'COMMIT_RESPONSE_LOST', expectedEffectDelta: 0, oracleIds: ['commit-uncertain-one-effect'], faultPoint: 'AFTER_COMMIT_RESPONSE_LOST' },
    { step: 2, participant: 'A', operation: 'LOOKUP_RECEIPT', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: 'commit-lost-1', contentRef: 'commit-content', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 0, oracleIds: ['commit-uncertain-one-effect'] },
  ] },
  { id: 'restore-own-account', purpose: 'restore reads own history and creates one CAS revision; B cannot restore A', hardFailure: true, requiredOracleIds: ['restore-own-only'], steps: [
    { step: 1, participant: 'A', operation: 'RESTORE', targetAccount: 'ACCOUNT_A', baseRevision: 2, mutationRef: 'restore-a', contentRef: 'revision-1', barrier: null, expectation: 'CONFIRMED', expectedCode: 'OK', expectedEffectDelta: 1, oracleIds: ['restore-own-only'] },
    { step: 2, participant: 'B', operation: 'RESTORE', targetAccount: 'ACCOUNT_A', baseRevision: 2, mutationRef: 'restore-b-to-a', contentRef: 'revision-1', barrier: null, expectation: 'EXPECTED_REJECTION', expectedCode: 'ACCOUNT_FORBIDDEN', expectedEffectDelta: 0, oracleIds: ['restore-own-only'] },
  ] },
  { id: 'logical-migration-rollback', measurementRequirement: 'DEFERRED', purpose: 'mapping, hashes, manifest, authority and origin remain verifiable', hardFailure: true, requiredOracleIds: ['migration-origin-preserved'], steps: [
    { step: 1, participant: 'A', operation: 'MIGRATE', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: null, contentRef: 'manifest-v1', barrier: null, expectation: 'NOT_MEASURED', expectedCode: null, expectedEffectDelta: 0, oracleIds: ['migration-origin-preserved'] },
    { step: 2, participant: 'A', operation: 'ROLLBACK', targetAccount: 'ACCOUNT_A', baseRevision: null, mutationRef: null, contentRef: 'manifest-v1', barrier: null, expectation: 'NOT_MEASURED', expectedCode: null, expectedEffectDelta: 0, oracleIds: ['migration-origin-preserved'] },
  ] },
  { id: 'export-import-dr', measurementRequirement: 'DEFERRED', purpose: 'future independent export/import/DR remains explicitly unmeasured', hardFailure: false, requiredOracleIds: ['dr-not-measured'], steps: [
    { step: 1, participant: 'CONTROL', operation: 'EXPORT', targetAccount: 'NONE', baseRevision: null, mutationRef: null, contentRef: null, barrier: null, expectation: 'NOT_MEASURED', expectedCode: null, expectedEffectDelta: 0, oracleIds: ['dr-not-measured'] },
    { step: 2, participant: 'CONTROL', operation: 'IMPORT', targetAccount: 'NONE', baseRevision: null, mutationRef: null, contentRef: null, barrier: null, expectation: 'NOT_MEASURED', expectedCode: null, expectedEffectDelta: 0, oracleIds: ['dr-not-measured'] },
  ] },
]);
