import {
  type AdapterResult,
  authorityMatches,
  mutationContainsAuthority,
  type CurrentRecord,
  type D1BoundStatement,
  type D1Transport,
  type DigestPort,
  type FaultPoint,
  type FaultSchedule,
  HISTORY_RETENTION,
  type HistoryRecord,
  type MutationInput,
  type PersistenceAdapter,
  type ReceiptRecord,
  type SanitizedAccountContext,
  type SidecarRecord,
  type SnapshotInput,
  type ShadowMode,
  assertOpaqueRef,
  assertSafeCount,
  captureWriteInput,
  assertWriteInput,
  sqlRow, sqlRows, sqlInteger, mapAccountRow, mapAuthorityRow, mapCurrentRow, mapHistoryRow, mapReceiptRow, mapSidecarRow, mapAcceptedResultRow,
} from '../contracts';
import { D1_SQL } from '../sql/d1';

const MIGRATION_NAME = 'saas-account-identity-v1';

function confirmed<T>(value: T, effectCount = 0): AdapterResult<T> {
  return { state: 'CONFIRMED', code: 'OK', value, effectCount };
}

function unsupported<T>(): AdapterResult<T> {
  return { state: 'UNSUPPORTED', code: 'CAPABILITY_UNSUPPORTED', value: null, effectCount: 0 };
}

function transportFailure<T>(): AdapterResult<T> {
  return { state: 'UNEXPECTED_FAILURE', code: 'TRANSPORT_FAILURE', value: null, effectCount: 0 };
}


function bind(transport: D1Transport, sql: string, values: readonly (string | number | boolean | null)[]): D1BoundStatement {
  return transport.prepare(sql).bind(...values);
}

async function one(transport: D1Transport, sql: string, values: readonly (string | number | boolean | null)[], required = false): Promise<unknown | undefined> {
  // first<T>() would hide duplicate rows; inspect the full cardinality instead.
  const result = await bind(transport, sql, values).all<unknown>();
  if (result.success !== true) throw new Error('SQL_READ_FAILED');
  const row = sqlRows(result.results, 1)[0];
  if (required && row === undefined) throw new Error('SQL_REQUIRED_ROW_MISSING');
  return row;
}

export function createD1Adapter(transport: D1Transport, digest: DigestPort, shadow: ShadowMode, faultSchedule: FaultSchedule): PersistenceAdapter {
  return Object.freeze({
    engine: 'D1' as const,
    capabilities: {
      PROVISION: 'NOT_MEASURED', RESOLVE: 'SUPPORTED_BY_SOURCE', READ_CURRENT: 'SUPPORTED_BY_SOURCE',
      LIST_HISTORY: 'SUPPORTED_BY_SOURCE', SAVE: 'SUPPORTED_BY_SOURCE', RESTORE: 'NOT_MEASURED',
      LOOKUP_RECEIPT: 'SUPPORTED_BY_SOURCE', VERIFY_SHADOW: 'SUPPORTED_BY_SOURCE', FENCE: 'SUPPORTED_BY_SOURCE',
      MIGRATE: 'NOT_MEASURED', ROLLBACK: 'NOT_MEASURED', EXPORT: 'NOT_MEASURED', IMPORT: 'NOT_MEASURED',
    },
    async provision(): Promise<AdapterResult<SanitizedAccountContext>> { return unsupported(); },
    async resolve(identityRef: string): Promise<AdapterResult<SanitizedAccountContext>> {
      assertOpaqueRef(identityRef, 'identityRef');
      const row = await one(transport, D1_SQL.resolveIdentity, [MIGRATION_NAME, 'synthetic', identityRef]);
      return row !== undefined ? confirmed(mapAccountRow(row, 'D1')) : { state: 'EXPECTED_REJECTION', code: 'ACCOUNT_FORBIDDEN', value: null, effectCount: 0 };
    },
    async readCurrent(account: SanitizedAccountContext): Promise<AdapterResult<CurrentRecord | null>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      const row = await one(transport, D1_SQL.readCurrent, [account.accountRef]);
      return confirmed(row !== undefined ? await mapCurrentRow(row, 'D1', digest, account.accountRef) : null);
    },
    async listHistory(account: SanitizedAccountContext, limit: number, beforeRevision = Number.MAX_SAFE_INTEGER): Promise<AdapterResult<readonly HistoryRecord[]>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertSafeCount(limit, 'history.limit');
      assertSafeCount(beforeRevision, 'history.beforeRevision');
      if (limit < 1 || limit > HISTORY_RETENTION) throw new Error('history.limit is outside 1..50');
      const result = await bind(transport, D1_SQL.listHistory, [account.accountRef, beforeRevision, limit]).all<unknown>();
      if (result.success !== true) return transportFailure();
      const rows = await Promise.all(sqlRows(result.results, limit).map(row => mapHistoryRow(row, 'D1', digest, account.accountRef)));
      if (rows.some((row, index) => row.revision >= (index === 0 ? beforeRevision : rows[index - 1]!.revision))) throw new Error('SQL_HISTORY_ORDER');
      return confirmed(rows);
    },
    async save(account: SanitizedAccountContext, mutation: MutationInput, snapshot: SnapshotInput): Promise<AdapterResult<CurrentRecord>> {
      if (mutationContainsAuthority(mutation)) return { state: 'EXPECTED_REJECTION', code: 'ACCOUNT_FORBIDDEN', value: null, effectCount: 0 };
      // Replace every caller reference synchronously before the first await.
      ({ account, mutation, snapshot } = captureWriteInput(account, mutation, snapshot));
      ({ account, mutation, snapshot } = await assertWriteInput({ account, mutation, snapshot }, digest));
      const authorityResult = await bind(transport, D1_SQL.readWriteAuthority, [account.accountRef, MIGRATION_NAME]).all<unknown>();
      if (authorityResult.success !== true) return transportFailure();
      if (!Array.isArray(authorityResult.results) || authorityResult.results.length !== 1) return { state: 'EXPECTED_REJECTION', code: 'ACCOUNT_FORBIDDEN', value: null, effectCount: 0 };
      const authority = mapAuthorityRow(authorityResult.results[0], 'D1');
      if (!authorityMatches(account, authority)) return { state: 'EXPECTED_REJECTION', code: 'ACCOUNT_FORBIDDEN', value: null, effectCount: 0 };
      const existingRow = await one(transport, D1_SQL.lookupReceipt, [account.accountRef, mutation.mutationId]);
      const existing = existingRow === undefined ? null : mapReceiptRow(existingRow, 'D1', account.accountRef, mutation.mutationId);
      if (existing) {
        if (existing.requestHash !== mutation.requestHash) return { state: 'EXPECTED_REJECTION', code: 'IDEMPOTENCY_CONFLICT', value: null, effectCount: 0 };
        const accepted = await one(transport, D1_SQL.readAcceptedResult, [account.accountRef, mutation.mutationId], true);
        const record = await mapAcceptedResultRow(accepted, 'D1', digest, existing);
        return record ? confirmed(record) : { state: 'EXPECTED_REJECTION', code: 'MUTATION_RESULT_PRUNED', value: null, effectCount: 0 };
      }
      const revision = mutation.baseRevision + 1;
      const now = 'INJECTED_BY_FUTURE_RUN';
      const operationRef = `${account.accountRef}:${mutation.mutationId}`;
      const legacyHash = mutation.hashVersion === 'account-v1' ? mutation.legacyRequestHash : mutation.requestHash;
      const fault = async (point: FaultPoint): Promise<D1BoundStatement[]> =>
        await faultSchedule.checkpoint(point, operationRef) === 'THROW'
          ? [bind(transport, D1_SQL.failInjected, [])]
          : [];
      const statements = [
        ...await fault('BEFORE_CURRENT'),
        bind(transport, D1_SQL.assertAuthority, [account.accountRef, MIGRATION_NAME, account.generation, authority.identityRef, authority.provider, authority.legacyUserRef, authority.legacyKey]),
        ...await fault('AFTER_GENERATION_CHECK'),
        bind(transport, D1_SQL.insertHistory, [account.accountRef, revision, snapshot.canonicalBytes, now, mutation.reason, account.accountRef, mutation.baseRevision]),
        ...await fault('AFTER_HISTORY'),
        bind(transport, D1_SQL.updateCurrent, [revision, snapshot.canonicalBytes, now, mutation.mutationId, mutation.requestHash, account.accountRef, mutation.baseRevision]),
        ...await fault('AFTER_CURRENT'),
        bind(transport, D1_SQL.insertReceipt, [account.accountRef, mutation.mutationId, mutation.requestHash, revision, now, mutation.hashVersion]),
        ...await fault('AFTER_RECEIPT'),
        ...(shadow === 'ON' && mutation.hashVersion === 'account-v1' ? [bind(transport, D1_SQL.insertSidecar, [account.accountRef, mutation.mutationId, authority.legacyKey, mutation.requestHash, mutation.legacyRequestHash, revision, now])] : []),
        ...await fault('AFTER_SIDECAR'),
        ...(shadow === 'ON' ? [
          bind(transport, D1_SQL.insertLegacyHistory, [authority.legacyUserRef, revision, snapshot.canonicalBytes, now, mutation.reason, authority.legacyUserRef, mutation.baseRevision]),
          bind(transport, D1_SQL.updateLegacyCurrent, [revision, snapshot.canonicalBytes, now, mutation.mutationId, legacyHash, authority.legacyUserRef, mutation.baseRevision]),
          bind(transport, D1_SQL.insertLegacyReceipt, [authority.legacyUserRef, mutation.mutationId, legacyHash, revision, now]),
          bind(transport, D1_SQL.assertLegacyReceiptInserted, []),
          bind(transport, D1_SQL.pruneLegacyHistory, [authority.legacyUserRef, authority.legacyUserRef]),
          ...await fault('AFTER_SHADOW'),
        ] : []),
        bind(transport, D1_SQL.pruneHistory, [account.accountRef, account.accountRef]),
        ...await fault('AFTER_PRUNE'),
        ...(shadow === 'ON'
          ? [bind(transport, D1_SQL.assertWriteShadowOn, [account.accountRef, revision, mutation.mutationId, mutation.requestHash, account.accountRef, revision, account.accountRef, mutation.mutationId, mutation.requestHash, revision, mutation.hashVersion, mutation.hashVersion, account.accountRef, mutation.mutationId, mutation.hashVersion === 'account-v1' ? authority.legacyKey : null, mutation.requestHash, legacyHash, revision, now, mutation.hashVersion, account.accountRef, mutation.mutationId, authority.legacyUserRef, revision, snapshot.canonicalBytes, mutation.mutationId, legacyHash, authority.legacyUserRef, revision, snapshot.canonicalBytes, mutation.reason, authority.legacyUserRef, mutation.mutationId, legacyHash, revision])]
          : [bind(transport, D1_SQL.assertWriteShadowOff, [account.accountRef, revision, mutation.mutationId, mutation.requestHash, account.accountRef, revision, account.accountRef, mutation.mutationId, mutation.requestHash, revision, account.accountRef, mutation.mutationId, authority.legacyUserRef, mutation.mutationId])]),
        ...await fault('BEFORE_COMMIT'),
      ];
      const results = await transport.batch(statements);
      if (results.length !== statements.length || results.some(result => !result.success)) {
        const racedRow = await one(transport, D1_SQL.lookupReceipt, [account.accountRef, mutation.mutationId]);
        const raced = racedRow === undefined ? null : mapReceiptRow(racedRow, 'D1', account.accountRef, mutation.mutationId);
        if (!raced) return transportFailure();
        if (raced.requestHash !== mutation.requestHash) return { state: 'EXPECTED_REJECTION', code: 'IDEMPOTENCY_CONFLICT', value: null, effectCount: 0 };
        const accepted = await one(transport, D1_SQL.readAcceptedResult, [account.accountRef, mutation.mutationId], true);
        const record = await mapAcceptedResultRow(accepted, 'D1', digest, raced);
        return record ? confirmed(record, 0) : { state: 'EXPECTED_REJECTION', code: 'MUTATION_RESULT_PRUNED', value: null, effectCount: 0 };
      }
      if (await faultSchedule.checkpoint('AFTER_COMMIT_RESPONSE_LOST', operationRef) === 'DROP_RESPONSE_AFTER_COMMIT') {
        return { state: 'COMMIT_UNCERTAIN', code: 'COMMIT_RESPONSE_LOST', value: null, effectCount: 0 };
      }
      return confirmed({ accountRef: account.accountRef, revision, snapshotDigest: snapshot.digest, updatedAt: now, mutationId: mutation.mutationId, requestHash: mutation.requestHash }, 1);
    },
    async restore(): Promise<AdapterResult<CurrentRecord>> { return unsupported(); },
    async lookupReceipt(account: SanitizedAccountContext, mutationId: string): Promise<AdapterResult<ReceiptRecord | null>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertOpaqueRef(mutationId, 'mutationId');
      const row = await one(transport, D1_SQL.lookupReceipt, [account.accountRef, mutationId]);
      return confirmed(row === undefined ? null : mapReceiptRow(row, 'D1', account.accountRef, mutationId));
    },
    async verifyShadow(account: SanitizedAccountContext, mutationId: string): Promise<AdapterResult<SidecarRecord | null>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertOpaqueRef(mutationId, 'mutationId');
      const row = await one(transport, D1_SQL.lookupSidecar, [account.accountRef, mutationId]);
      return confirmed(row === undefined ? null : mapSidecarRow(row, 'D1', account.accountRef, mutationId));
    },
    async fence(account: SanitizedAccountContext, expectedGeneration: number): Promise<AdapterResult<{ readonly generation: number }>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertSafeCount(expectedGeneration, 'expectedGeneration');
      const nextGeneration = expectedGeneration + 1;
      if (!Number.isSafeInteger(nextGeneration)) throw new Error('SQL_GENERATION_OVERFLOW');
      const results = await transport.batch<unknown>([bind(transport, D1_SQL.fenceGeneration, ['INJECTED_BY_FUTURE_RUN', account.accountRef, MIGRATION_NAME, expectedGeneration])]);
      if (!Array.isArray(results) || results.length !== 1) return transportFailure();
      const result = results[0];
      if (!result || result.success !== true) return transportFailure();
      const rows = sqlRows(result.results, 1);
      if (rows.length === 0) return { state: 'EXPECTED_REJECTION', code: 'FENCE_STALE', value: null, effectCount: 0 };
      const generation = sqlInteger(sqlRow(rows[0], ['data_generation']).data_generation, 'D1');
      if (generation !== nextGeneration) throw new Error('SQL_GENERATION_MISMATCH');
      return confirmed({ generation }, 1);
    },
    async migrate(): Promise<AdapterResult<{ readonly manifestDigest: string }>> { return unsupported(); },
    async rollback(): Promise<AdapterResult<{ readonly originPreserved: boolean }>> { return unsupported(); },
  });
}
