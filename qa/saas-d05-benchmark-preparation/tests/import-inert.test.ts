import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareHarness, executionIsAuthorized, validatePlan, validateRelativeSourcePath } from '../src/harness';
import { SOURCE_STATE, type BenchmarkPlan, type EvidenceSink, type InspectionPort, type PersistenceAdapter } from '../src/contracts';
import type { SerializedResultCell } from '../src/oracles';

test('preparing a harness is inert and invalid PASS cannot reach evidence sink', async () => {
  let calls = 0;
  const unsupported = async () => { calls += 1; return { state: 'UNSUPPORTED' as const, code: 'CAPABILITY_UNSUPPORTED' as const, value: null, effectCount: 0 }; };
  const adapter: PersistenceAdapter = {
    engine: 'D1',
    capabilities: { PROVISION: 'UNSUPPORTED', RESOLVE: 'UNSUPPORTED', READ_CURRENT: 'UNSUPPORTED', LIST_HISTORY: 'UNSUPPORTED', SAVE: 'UNSUPPORTED', RESTORE: 'UNSUPPORTED', LOOKUP_RECEIPT: 'UNSUPPORTED', VERIFY_SHADOW: 'UNSUPPORTED', FENCE: 'UNSUPPORTED', MIGRATE: 'UNSUPPORTED', ROLLBACK: 'UNSUPPORTED', EXPORT: 'UNSUPPORTED', IMPORT: 'UNSUPPORTED' },
    provision: unsupported, resolve: unsupported, readCurrent: unsupported, listHistory: unsupported,
    save: unsupported, restore: unsupported, lookupReceipt: unsupported, verifyShadow: unsupported,
    fence: unsupported, migrate: unsupported, rollback: unsupported,
  };
  const forbiddenInspection = async (): Promise<never> => { calls += 1; throw new Error('must not run'); };
  const inspection: InspectionPort = { inspect: forbiddenInspection, readScenario: forbiddenInspection, readAttemptEvidence: forbiddenInspection };
  const evidence: EvidenceSink = { async record() { calls += 1; } };
  const plan: BenchmarkPlan = {
    schemaVersion: 'saas-d05-plan/v1', sourceState: SOURCE_STATE, story: 'SAAS-D05-BENCHMARK',
    seed: 'static-source', engine: 'D1', shadow: 'OFF', scenarioIds: ['tenant-a-b'],
    sourceHashes: { 'src/contracts.ts': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'result.schema.json': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    executable: false, authorization: 'PENDING_B3',
    pathPolicy: { root: 'FROZEN_REALPATH_REQUIRED', symlinks: 'REJECT', containment: 'REALPATH_MUST_REMAIN_UNDER_ROOT' },
  };
  const prepared = prepareHarness({ plan, adapter, inspection, evidence,
    digest: { async sha256Utf8() { throw new Error('must not run'); } },
    schema: { assertCell() { throw new Error('schema rejects invalid input'); } },
  });
  assert.equal(prepared.execution, 'BLOCKED_PENDING_B3');
  assert.equal(executionIsAuthorized(), false);
  assert.equal(calls, 0);
  const invalid: SerializedResultCell = {
    scenario_results: [], operational_health: 'HEALTHY',
    cell_id: 'cell-invalid', engine: 'D1', shadow: 'OFF', workload_class: 'AUTHORITY_FINANCIAL_BASE', cache: 'DISABLED', outcome: 'PASS', pass_conditions_met: true,
    counts: { planned: 0, attempted: 0, completed: 0, confirmed_success: 0, expected_rejection: 0, unexpected_failure: 0, incomplete: 0, not_started: 0 },
    attempts: [], oracles: [{ oracle_id: 'oracle-1', outcome: 'PASS', expected_digest: 'a'.repeat(64), observed_digest: 'b'.repeat(64), evidence_refs: [] }], percentiles: [],
  };
  await assert.rejects(prepared.recordValidatedEvidence(invalid));
  assert.equal(calls, 0);
});

test('source paths reject absolute, traversal, ambiguous separators and symlink-permissive policy', () => {
  for (const unsafe of ['/absolute.ts', '../escape.ts', 'src/../escape.ts', './dot.ts', 'src//empty.ts', 'src\\windows.ts', 'src/trailing/']) {
    assert.throws(() => validateRelativeSourcePath(unsafe), undefined, unsafe);
  }
  const unsafePlan: BenchmarkPlan = {
    schemaVersion: 'saas-d05-plan/v1', sourceState: SOURCE_STATE, story: 'SAAS-D05-BENCHMARK',
    seed: 'static-source', engine: 'D1', shadow: 'OFF', scenarioIds: ['tenant-a-b'],
    sourceHashes: { 'src/contracts.ts': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    executable: false, authorization: 'PENDING_B3',
    pathPolicy: { root: 'FROZEN_REALPATH_REQUIRED', symlinks: 'REJECT', containment: 'REALPATH_MUST_REMAIN_UNDER_ROOT' },
  };
  assert.doesNotThrow(() => validatePlan(unsafePlan));
  assert.throws(() => validatePlan({ ...unsafePlan, pathPolicy: { ...unsafePlan.pathPolicy, symlinks: 'FOLLOW' as never } }));
});

test('scenario identifiers and cardinality are bounded before catalogue lookup', () => {
  const base: BenchmarkPlan = {
    schemaVersion: 'saas-d05-plan/v1', sourceState: SOURCE_STATE, story: 'SAAS-D05-BENCHMARK',
    seed: 'static-source', engine: 'D1', shadow: 'OFF', scenarioIds: ['tenant-a-b'],
    sourceHashes: { 'src/contracts.ts': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    executable: false, authorization: 'PENDING_B3',
    pathPolicy: { root: 'FROZEN_REALPATH_REQUIRED', symlinks: 'REJECT', containment: 'REALPATH_MUST_REMAIN_UNDER_ROOT' },
  };
  assert.throws(() => validatePlan({ ...base, scenarioIds: [] }));
  assert.throws(() => validatePlan({ ...base, scenarioIds: ['X'.repeat(65)] }));
  assert.throws(() => validatePlan({ ...base, scenarioIds: ['tenant-a-b', 'tenant-a-b'] }));
});
