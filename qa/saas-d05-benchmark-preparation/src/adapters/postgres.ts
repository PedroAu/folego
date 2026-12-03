import {
  type AdapterResult,
  authorityMatches,
  mutationContainsAuthority,
  type CurrentRecord,
  type DigestPort,
  type FaultSchedule,
  HISTORY_RETENTION,
  type HistoryRecord,
  type MutationInput,
  type PersistenceAdapter,
  type PostgresClient,
  type PostgresTransport,
  type ReceiptRecord,
  type SanitizedAccountContext,
  type SidecarRecord,
  type SnapshotInput,
  type ShadowMode,
  assertOpaqueRef,
  assertSafeCount,
  captureWriteInput,
  assertWriteInput,
  type CleanupIssue, sqlRow, sqlRows, sqlInteger, mapAccountRow, mapAuthorityRow, mapCurrentRow, mapHistoryRow, mapReceiptRow, mapSidecarRow, mapAcceptedResultRow,
} from '../contracts';
import { POSTGRES_SQL } from '../sql/postgres';

const MIGRATION_NAME = 'saas-account-identity-v1';

class TransactionAbort extends Error {
  constructor(readonly code: AdapterResult<never>['code']) {
    super(code);
    this.name = 'TransactionAbort';
  }
}

class ReceiptRace extends Error {
  constructor() { super('receipt-race'); this.name = 'ReceiptRace'; }
}

class IntegrityAbort extends Error {
  constructor(readonly code: 'SHADOW_DIVERGED') {
    super(code);
    this.name = 'IntegrityAbort';
  }
}

function confirmed<T>(value: T, effectCount = 0): AdapterResult<T> {
  return { state: 'CONFIRMED', code: 'OK', value, effectCount };
}

function unsupported<T>(): AdapterResult<T> {
  return { state: 'UNSUPPORTED', code: 'CAPABILITY_UNSUPPORTED', value: null, effectCount: 0 };
}

function transportFailure<T>(): AdapterResult<T> {
  return { state: 'UNEXPECTED_FAILURE', code: 'TRANSPORT_FAILURE', value: null, effectCount: 0 };
}


interface TransactionResult<T> {
  readonly value: T | null;
  readonly failed: boolean;
  readonly commitResponseLost: boolean;
  readonly error: unknown;
  readonly cleanupIssues: readonly CleanupIssue[];
}

function withCleanup<T>(result: AdapterResult<T>, issues: readonly CleanupIssue[]): AdapterResult<T> {
  const combined = [...new Set([...(result.cleanupIssues ?? []), ...issues])];
  return combined.length === 0 ? result : { ...result, cleanupIssues: Object.freeze(combined) };
}

async function releaseOnce(client: PostgresClient, issues: CleanupIssue[]): Promise<void> {
  try { await client.release(); } catch { issues.push('RELEASE_FAILURE'); }
}

async function inTransaction<T>(
  transport: PostgresTransport,
  operationRef: string,
  faultSchedule: FaultSchedule,
  operation: (client: PostgresClient) => Promise<T>,
): Promise<TransactionResult<T>> {
  const client = await transport.lease();
  const cleanupIssues: CleanupIssue[] = [];
  let committed = false, commitAttempted = false, commitResponseLost = false, failed = false;
  let value: T | null = null, error: unknown = undefined;
  try {
    await client.query(POSTGRES_SQL.begin);
    value = await operation(client);
    if (await faultSchedule.checkpoint('BEFORE_COMMIT', operationRef) === 'THROW') throw new Error('fault-before-commit');
    commitAttempted = true;
    await client.query(POSTGRES_SQL.commit);
    committed = true;
    commitResponseLost = await faultSchedule.checkpoint('AFTER_COMMIT_RESPONSE_LOST', operationRef) === 'DROP_RESPONSE_AFTER_COMMIT';
  } catch (caught) {
    if (committed || commitAttempted) {
      // COMMIT was sent: a transport exception cannot establish zero effects.
      commitResponseLost = true;
    } else {
      failed = true;
      error = caught;
      try { await client.query(POSTGRES_SQL.rollback); } catch {
        cleanupIssues.push('ROLLBACK_FAILURE');
        try { await client.cancel(); } catch { cleanupIssues.push('CANCEL_FAILURE'); }
      }
    }
  } finally {
    // Exactly one release attempt per lease; cleanup never overwrites transaction truth.
    await releaseOnce(client, cleanupIssues);
  }
  return { value: commitResponseLost || failed ? null : value, failed, commitResponseLost, error, cleanupIssues: Object.freeze(cleanupIssues) };
}

async function queryRows(client: PostgresClient, sql: string, values: readonly (string | number | boolean | null)[], maximum: number): Promise<readonly unknown[]> {
  const result = await client.query<unknown>(sql, values);
  if (typeof result.rowCount !== 'number') throw new Error('SQL_ROW_COUNT');
  return sqlRows(result.rows, maximum, result.rowCount);
}
async function one(client: PostgresClient, sql: string, values: readonly (string | number | boolean | null)[], required = false): Promise<unknown | undefined> {
  const row = (await queryRows(client, sql, values, 1))[0];
  if (required && row === undefined) throw new Error('SQL_REQUIRED_ROW_MISSING');
  return row;
}
async function returnedRevision(client: PostgresClient, sql: string, values: readonly (string | number | boolean | null)[], expected: number): Promise<boolean> {
  const row = await one(client, sql, values);
  if (row === undefined) return false;
  if (sqlInteger(sqlRow(row, ['revision']).revision, 'POSTGRESQL', 1) !== expected) throw new Error('SQL_REVISION_MISMATCH');
  return true;
}
async function readWithCleanup<T>(transport: PostgresTransport, operation: (client: PostgresClient) => Promise<AdapterResult<T>>): Promise<AdapterResult<T>> {
  let client: PostgresClient;
  try { client = await transport.lease(); } catch { return transportFailure(); }
  const issues: CleanupIssue[] = [];
  let result: AdapterResult<T>;
  try { result = await operation(client); } catch { result = transportFailure(); }
  finally { await releaseOnce(client, issues); }
  return withCleanup(result, issues);
}

export function createPostgresAdapter(transport: PostgresTransport, faultSchedule: FaultSchedule, digest: DigestPort, shadow: ShadowMode): PersistenceAdapter {
  const recoverReceipt = (account: SanitizedAccountContext, mutation: MutationInput): Promise<AdapterResult<CurrentRecord>> =>
    readWithCleanup(transport, async client => {
      const row = await one(client, POSTGRES_SQL.lookupReceipt, [account.accountRef, mutation.mutationId]);
      if (row === undefined) return transportFailure();
      const receipt = mapReceiptRow(row, 'POSTGRESQL', account.accountRef, mutation.mutationId);
      if (receipt.requestHash !== mutation.requestHash) return { state: 'EXPECTED_REJECTION', code: 'IDEMPOTENCY_CONFLICT', value: null, effectCount: 0 };
      const accepted = await one(client, POSTGRES_SQL.readAcceptedResult, [account.accountRef, mutation.mutationId], true);
      const record = await mapAcceptedResultRow(accepted, 'POSTGRESQL', digest, receipt);
      return record ? confirmed(record, 0) : { state: 'EXPECTED_REJECTION', code: 'MUTATION_RESULT_PRUNED', value: null, effectCount: 0 };
    });
  return Object.freeze({
    engine: 'POSTGRESQL' as const,
    capabilities: {
      PROVISION: 'NOT_MEASURED', RESOLVE: 'SUPPORTED_BY_SOURCE', READ_CURRENT: 'SUPPORTED_BY_SOURCE',
      LIST_HISTORY: 'SUPPORTED_BY_SOURCE', SAVE: 'SUPPORTED_BY_SOURCE', RESTORE: 'NOT_MEASURED',
      LOOKUP_RECEIPT: 'SUPPORTED_BY_SOURCE', VERIFY_SHADOW: 'SUPPORTED_BY_SOURCE', FENCE: 'SUPPORTED_BY_SOURCE',
      MIGRATE: 'NOT_MEASURED', ROLLBACK: 'NOT_MEASURED', EXPORT: 'NOT_MEASURED', IMPORT: 'NOT_MEASURED',
    },
    async provision(): Promise<AdapterResult<SanitizedAccountContext>> { return unsupported(); },
    async resolve(identityRef: string): Promise<AdapterResult<SanitizedAccountContext>> {
      assertOpaqueRef(identityRef, 'identityRef');
      return readWithCleanup(transport, async client => {
        const row = await one(client, POSTGRES_SQL.resolveIdentity, [MIGRATION_NAME, 'synthetic', identityRef]);
        return row === undefined ? { state: 'EXPECTED_REJECTION', code: 'ACCOUNT_FORBIDDEN', value: null, effectCount: 0 } : confirmed(mapAccountRow(row, 'POSTGRESQL'));
      });
    },
    async readCurrent(account: SanitizedAccountContext): Promise<AdapterResult<CurrentRecord | null>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      return readWithCleanup(transport, async client => {
        const row = await one(client, POSTGRES_SQL.readCurrent, [account.accountRef]);
        return confirmed(row === undefined ? null : await mapCurrentRow(row, 'POSTGRESQL', digest, account.accountRef));
      });
    },
    async listHistory(account: SanitizedAccountContext, limit: number, beforeRevision = Number.MAX_SAFE_INTEGER): Promise<AdapterResult<readonly HistoryRecord[]>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertSafeCount(limit, 'history.limit');
      assertSafeCount(beforeRevision, 'history.beforeRevision');
      if (limit < 1 || limit > HISTORY_RETENTION) throw new Error('history.limit is outside 1..50');
      return readWithCleanup(transport, async client => {
        const raw = await queryRows(client, POSTGRES_SQL.listHistory, [account.accountRef, beforeRevision, limit], limit);
        const rows = await Promise.all(raw.map(row => mapHistoryRow(row, 'POSTGRESQL', digest, account.accountRef)));
        if (rows.some((row, index) => row.revision >= (index === 0 ? beforeRevision : rows[index - 1]!.revision))) throw new Error('SQL_HISTORY_ORDER');
        return confirmed(rows);
      });
    },
    async save(account: SanitizedAccountContext, mutation: MutationInput, snapshot: SnapshotInput): Promise<AdapterResult<CurrentRecord>> {
      if (mutationContainsAuthority(mutation)) return { state: 'EXPECTED_REJECTION', code: 'ACCOUNT_FORBIDDEN', value: null, effectCount: 0 };
      // Replace every caller reference synchronously before the first await.
      ({ account, mutation, snapshot } = captureWriteInput(account, mutation, snapshot));
      ({ account, mutation, snapshot } = await assertWriteInput({ account, mutation, snapshot }, digest));
      const operationRef = `${account.accountRef}:${mutation.mutationId}`;
      const legacyHash = mutation.hashVersion === 'account-v1' ? mutation.legacyRequestHash : mutation.requestHash;
      let transaction: TransactionResult<{ readonly kind: 'saved' | 'replay'; readonly value: CurrentRecord }>;
      try {
        transaction = await inTransaction(transport, operationRef, faultSchedule, async client => {
        if (await faultSchedule.checkpoint('BEFORE_CURRENT', operationRef) === 'THROW') throw new Error('fault-before-current');
        const authorityResult = await client.query<unknown>(POSTGRES_SQL.lockAuthority, [account.accountRef, MIGRATION_NAME]);
        if (typeof authorityResult.rowCount !== 'number') throw new Error('SQL_ROW_COUNT');
        if (!Array.isArray(authorityResult.rows) || authorityResult.rows.length !== 1) throw new TransactionAbort('ACCOUNT_FORBIDDEN');
        const authority = mapAuthorityRow(sqlRows(authorityResult.rows, 1, authorityResult.rowCount)[0], 'POSTGRESQL');
        if (!authorityMatches(account, authority)) throw new TransactionAbort('ACCOUNT_FORBIDDEN');
        const receiptRow = await one(client, POSTGRES_SQL.lookupReceipt, [account.accountRef, mutation.mutationId]);
        const receiptAfterLock = receiptRow === undefined ? null : mapReceiptRow(receiptRow, 'POSTGRESQL', account.accountRef, mutation.mutationId);
        if (receiptAfterLock) {
          if (receiptAfterLock.requestHash !== mutation.requestHash) throw new TransactionAbort('IDEMPOTENCY_CONFLICT');
          const accepted = await one(client, POSTGRES_SQL.readAcceptedResult, [account.accountRef, mutation.mutationId], true);
          const acceptedRecord = await mapAcceptedResultRow(accepted, 'POSTGRESQL', digest, receiptAfterLock);
          if (!acceptedRecord) throw new TransactionAbort('MUTATION_RESULT_PRUNED');
          return { kind: 'replay' as const, value: acceptedRecord };
        }
        if (await faultSchedule.checkpoint('AFTER_GENERATION_CHECK', operationRef) === 'THROW') throw new Error('fault-after-generation');
        const revision = mutation.baseRevision + 1;
        const now = 'INJECTED_BY_FUTURE_RUN';
        await client.query(POSTGRES_SQL.insertHistory, [account.accountRef, revision, snapshot.canonicalBytes, now, mutation.reason]);
        if (await faultSchedule.checkpoint('AFTER_HISTORY', operationRef) === 'THROW') throw new Error('fault-after-history');
        const updated = await returnedRevision(client, POSTGRES_SQL.updateCurrent, [revision, snapshot.canonicalBytes, now, mutation.mutationId, mutation.requestHash, account.accountRef, mutation.baseRevision], revision);
        if (!updated) throw new TransactionAbort('REVISION_CONFLICT');
        if (await faultSchedule.checkpoint('AFTER_CURRENT', operationRef) === 'THROW') throw new Error('fault-after-current');
        const receipt = await returnedRevision(client, POSTGRES_SQL.insertReceipt, [account.accountRef, mutation.mutationId, mutation.requestHash, revision, now, mutation.hashVersion], revision);
        if (!receipt) throw new ReceiptRace();
        if (await faultSchedule.checkpoint('AFTER_RECEIPT', operationRef) === 'THROW') throw new Error('fault-after-receipt');
        if (shadow === 'ON' && mutation.hashVersion === 'account-v1') {
          const inserted = await one(client, POSTGRES_SQL.insertSidecar, [account.accountRef, mutation.mutationId, authority.legacyKey, mutation.requestHash, mutation.legacyRequestHash, revision, now]);
          const sidecarRow = inserted === undefined ? await one(client, POSTGRES_SQL.lookupSidecar, [account.accountRef, mutation.mutationId]) : inserted;
          const sidecar = sidecarRow === undefined ? null : mapSidecarRow(sidecarRow, 'POSTGRESQL', account.accountRef, mutation.mutationId);
          if (!sidecar || sidecar.legacyKey !== authority.legacyKey || sidecar.mappingVersion !== 'account-legacy-v1' || sidecar.accountRequestHash !== mutation.requestHash || sidecar.legacyRequestHash !== mutation.legacyRequestHash || sidecar.revision !== revision || sidecar.updatedAt !== now) {
            throw new IntegrityAbort('SHADOW_DIVERGED');
          }
          if (await faultSchedule.checkpoint('AFTER_SIDECAR', operationRef) === 'THROW') throw new Error('fault-after-sidecar');
        }
        if (shadow === 'ON') {
          const legacyHistory = await client.query(POSTGRES_SQL.insertLegacyHistory, [authority.legacyUserRef, revision, snapshot.canonicalBytes, now, mutation.reason, mutation.baseRevision]);
          const legacyCurrent = await returnedRevision(client, POSTGRES_SQL.updateLegacyCurrent, [revision, snapshot.canonicalBytes, now, mutation.mutationId, legacyHash, authority.legacyUserRef, mutation.baseRevision], revision);
          const legacyReceipt = await returnedRevision(client, POSTGRES_SQL.insertLegacyReceipt, [authority.legacyUserRef, mutation.mutationId, legacyHash, revision, now], revision);
          await client.query(POSTGRES_SQL.pruneLegacyHistory, [authority.legacyUserRef]);
          if (legacyHistory.rowCount !== 1 || !legacyCurrent || !legacyReceipt) throw new IntegrityAbort('SHADOW_DIVERGED');
          if (await faultSchedule.checkpoint('AFTER_SHADOW', operationRef) === 'THROW') throw new Error('fault-after-shadow');
          const verified = sqlRow(await one(client, POSTGRES_SQL.verifyShadowWrite, [account.accountRef, revision, snapshot.canonicalBytes, mutation.mutationId, mutation.requestHash, authority.legacyUserRef, legacyHash, now, mutation.reason, mutation.hashVersion, mutation.hashVersion === 'account-v1' ? authority.legacyKey : null]), ['v2_current', 'sidecar', 'legacy_current', 'legacy_history', 'legacy_receipt']);
          if (Object.values(verified).some(value => value !== true)) throw new IntegrityAbort('SHADOW_DIVERGED');
        } else {
          const exclusive = sqlRow(await one(client, POSTGRES_SQL.verifyExclusiveWrite, [account.accountRef, mutation.mutationId, authority.legacyUserRef]), ['no_sidecar', 'no_legacy_receipt']);
          if (Object.values(exclusive).some(value => value !== true)) throw new IntegrityAbort('SHADOW_DIVERGED');
        }
        await client.query(POSTGRES_SQL.pruneHistory, [account.accountRef]);
        if (await faultSchedule.checkpoint('AFTER_PRUNE', operationRef) === 'THROW') throw new Error('fault-after-prune');
        return { kind: 'saved' as const, value: { accountRef: account.accountRef, revision, snapshotDigest: snapshot.digest, updatedAt: now, mutationId: mutation.mutationId, requestHash: mutation.requestHash } satisfies CurrentRecord };
        });
      } catch { return transportFailure(); } // Lease failed; no client to release.
      const issues = transaction.cleanupIssues, error = transaction.error;
      if (transaction.failed) {
        // Failed rollback/cancel cannot be reported as an ordinary business rejection.
        if (issues.includes('ROLLBACK_FAILURE') || issues.includes('CANCEL_FAILURE')) return withCleanup(transportFailure(), issues);
        if (error instanceof TransactionAbort) return withCleanup({ state: 'EXPECTED_REJECTION', code: error.code, value: null, effectCount: 0 }, issues);
        if (error instanceof IntegrityAbort) return withCleanup({ state: 'UNEXPECTED_FAILURE', code: error.code, value: null, effectCount: 0 }, issues);
        if (error instanceof ReceiptRace) return withCleanup(await recoverReceipt(account, mutation), issues);
        return withCleanup(transportFailure(), issues);
      }
      if (transaction.commitResponseLost) return withCleanup({ state: 'COMMIT_UNCERTAIN', code: 'COMMIT_RESPONSE_LOST', value: null, effectCount: 0 }, issues);
      const value = transaction.value;
      return withCleanup(value ? confirmed(value.value, value.kind === 'saved' ? 1 : 0) : transportFailure(), issues);
    },
    async restore(): Promise<AdapterResult<CurrentRecord>> { return unsupported(); },
    async lookupReceipt(account: SanitizedAccountContext, mutationId: string): Promise<AdapterResult<ReceiptRecord | null>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertOpaqueRef(mutationId, 'mutationId');
      return readWithCleanup(transport, async client => {
        const row = await one(client, POSTGRES_SQL.lookupReceipt, [account.accountRef, mutationId]);
        return confirmed(row === undefined ? null : mapReceiptRow(row, 'POSTGRESQL', account.accountRef, mutationId));
      });
    },
    async verifyShadow(account: SanitizedAccountContext, mutationId: string): Promise<AdapterResult<SidecarRecord | null>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertOpaqueRef(mutationId, 'mutationId');
      return readWithCleanup(transport, async client => {
        const row = await one(client, POSTGRES_SQL.lookupSidecar, [account.accountRef, mutationId]);
        return confirmed(row === undefined ? null : mapSidecarRow(row, 'POSTGRESQL', account.accountRef, mutationId));
      });
    },
    async fence(account: SanitizedAccountContext, expectedGeneration: number): Promise<AdapterResult<{ readonly generation: number }>> {
      assertOpaqueRef(account.accountRef, 'accountRef');
      assertSafeCount(expectedGeneration, 'expectedGeneration');
      if (!Number.isSafeInteger(expectedGeneration + 1)) throw new Error('SQL_GENERATION_OVERFLOW');
      const transaction = await inTransaction(transport, `${account.accountRef}:fence`, faultSchedule, async client => {
        const row = await one(client, POSTGRES_SQL.fenceGeneration, ['INJECTED_BY_FUTURE_RUN', account.accountRef, MIGRATION_NAME, expectedGeneration]);
        if (row === undefined) return null;
        const generation = sqlInteger(sqlRow(row, ['data_generation']).data_generation, 'POSTGRESQL');
        if (generation !== expectedGeneration + 1) throw new Error('SQL_GENERATION_MISMATCH');
        return { generation };
      });
      if (transaction.failed) return withCleanup(transportFailure(), transaction.cleanupIssues);
      if (transaction.commitResponseLost) return withCleanup({ state: 'COMMIT_UNCERTAIN', code: 'COMMIT_RESPONSE_LOST', value: null, effectCount: 0 }, transaction.cleanupIssues);
      return withCleanup(transaction.value === null ? { state: 'EXPECTED_REJECTION', code: 'FENCE_STALE', value: null, effectCount: 0 } : confirmed(transaction.value, 1), transaction.cleanupIssues);
    },
    async migrate(): Promise<AdapterResult<{ readonly manifestDigest: string }>> { return unsupported(); },
    async rollback(): Promise<AdapterResult<{ readonly originPreserved: boolean }>> { return unsupported(); },
  });
}
