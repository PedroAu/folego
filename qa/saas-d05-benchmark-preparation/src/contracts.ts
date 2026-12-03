export const SOURCE_STATE = 'SOURCE_PREPARED_NOT_EXECUTED' as const;
export const RESULT_SCHEMA_VERSION = 'saas-d05-result/v1' as const;
export const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER;
export const SNAPSHOT_LIMIT_BYTES = 1_048_576;
/** Baseline request-body cap: server/cloud.ts CLOUD_MAX_BYTES, separate from snapshot size. */
export const ENVELOPE_LIMIT_BYTES = 1_048_576;
export const HISTORY_RETENTION = 50;
export const MAX_OPAQUE_ID_LENGTH = 128;
export const MAX_SCENARIO_ID_LENGTH = 64;
export const MAX_ORACLE_OBSERVATIONS = 128;

export type Engine = 'D1' | 'POSTGRESQL';
export type ShadowMode = 'ON' | 'OFF';
export type CapabilityState = 'SUPPORTED_BY_SOURCE' | 'UNSUPPORTED' | 'NOT_MEASURED';
export type ScenarioOutcome = 'NOT_RUN' | 'BLOCKED' | 'PASS' | 'FAIL' | 'ABORTED' | 'INCONCLUSIVE';
export type OperationName =
  | 'PROVISION'
  | 'RESOLVE'
  | 'READ_CURRENT'
  | 'LIST_HISTORY'
  | 'SAVE'
  | 'RESTORE'
  | 'LOOKUP_RECEIPT'
  | 'VERIFY_SHADOW'
  | 'FENCE'
  | 'MIGRATE'
  | 'ROLLBACK'
  | 'EXPORT'
  | 'IMPORT';

export type JsonScalar = string | number | boolean | null;
export type JsonValue = JsonScalar | JsonValue[] | { readonly [key: string]: JsonValue };

export interface SanitizedAccountContext {
  readonly accountRef: string;
  readonly status: 'active' | 'suspended' | 'deletion_pending';
  readonly generation: number;
}

export interface SnapshotInput {
  readonly canonicalBytes: string;
  readonly utf8Bytes: number;
  readonly envelopeCanonicalBytes: string;
  readonly envelopeBytes: number;
  readonly digest: string;
}

interface BaseMutationInput {
  readonly mutationId: string;
  readonly requestHash: string;
  readonly baseRevision: number;
  readonly reason: 'save' | 'migration' | 'import' | 'restore';
}

export interface AccountMutationInput extends BaseMutationInput {
  readonly hashVersion: 'account-v1';
  readonly legacyRequestHash: string;
}

export interface LegacyMutationInput extends BaseMutationInput {
  readonly hashVersion: 'legacy-user-v1';
  readonly legacyRequestHash?: never;
}

export type MutationInput = AccountMutationInput | LegacyMutationInput;

export interface ValidatedWriteInput {
  readonly account: SanitizedAccountContext;
  readonly mutation: MutationInput;
  readonly snapshot: SnapshotInput;
}

function copySnapshotInput(snapshot: SnapshotInput): SnapshotInput {
  return Object.freeze({ canonicalBytes: snapshot.canonicalBytes, utf8Bytes: snapshot.utf8Bytes,
    envelopeCanonicalBytes: snapshot.envelopeCanonicalBytes, envelopeBytes: snapshot.envelopeBytes, digest: snapshot.digest });
}

/** Synchronous capture: no reference to caller-owned objects is retained. */
export function captureWriteInput(account: SanitizedAccountContext, mutation: MutationInput, snapshot: SnapshotInput): ValidatedWriteInput {
  if (mutationContainsAuthority(mutation)) throw new BenchmarkContractError('INVALID_PLAN', 'mutation contains forbidden authority fields');
  const accountCopy = Object.freeze({ accountRef: account.accountRef, status: account.status, generation: account.generation });
  const base = { mutationId: mutation.mutationId, requestHash: mutation.requestHash,
    baseRevision: mutation.baseRevision, reason: mutation.reason };
  const hashVersion = mutation.hashVersion;
  const legacyRequestHash = mutation.legacyRequestHash;
  if (hashVersion !== 'account-v1' && hashVersion !== 'legacy-user-v1') throw new BenchmarkContractError('INVALID_PLAN', 'unknown mutation protocol');
  const mutationCopy: MutationInput = hashVersion === 'account-v1'
    ? Object.freeze({ ...base, hashVersion, legacyRequestHash: legacyRequestHash as string })
    : Object.freeze({ ...base, hashVersion });
  const snapshotCopy = copySnapshotInput(snapshot);
  assertOpaqueRef(accountCopy.accountRef, 'accountRef');
  assertSafeCount(accountCopy.generation, 'generation');
  if (!['active', 'suspended', 'deletion_pending'].includes(accountCopy.status)) throw new BenchmarkContractError('INVALID_PLAN', 'unknown account status');
  assertOpaqueRef(mutationCopy.mutationId, 'mutationId');
  assertSafeCount(mutationCopy.baseRevision, 'baseRevision');
  if (mutationCopy.baseRevision >= MAX_SAFE_COUNT) throw new BenchmarkContractError('INVALID_PLAN', 'next revision exceeds safe integer boundary');
  if (!['save', 'migration', 'import', 'restore'].includes(mutationCopy.reason)) throw new BenchmarkContractError('INVALID_PLAN', 'unknown mutation reason');
  assertSha256(mutationCopy.requestHash, 'requestHash');
  if (mutationCopy.hashVersion === 'account-v1') assertSha256(mutationCopy.legacyRequestHash, 'legacyRequestHash');
  else if (legacyRequestHash !== undefined) throw new BenchmarkContractError('INVALID_PLAN', 'legacy mutation cannot carry a mapping hash');
  return Object.freeze({ account: accountCopy, mutation: mutationCopy, snapshot: snapshotCopy });
}

export async function assertWriteInput(input: ValidatedWriteInput, digest: DigestPort): Promise<ValidatedWriteInput> {
  // Recapture synchronously even for direct callers of this boundary.
  input = captureWriteInput(input.account, input.mutation, input.snapshot);
  const snapshot = await assertSnapshotInput(input.snapshot, digest);
  return Object.freeze({ account: input.account, mutation: input.mutation, snapshot });
}

/** Obtained from the canonical ledger + auth identity join, never from mutation fields. */
export interface WriteAuthority {
  readonly accountRef: string;
  readonly identityRef: string;
  readonly provider: string;
  readonly legacyUserRef: string;
  readonly legacyKey: string;
  readonly status: string;
  readonly state: string;
  readonly generation: number;
}

export function authorityMatches(account: SanitizedAccountContext, authority: WriteAuthority): boolean {
  return authority.accountRef === account.accountRef && authority.status === 'active'
    && authority.state === 'verified' && authority.generation === account.generation
    && typeof authority.identityRef === 'string' && authority.identityRef.length > 0
    && typeof authority.provider === 'string' && typeof authority.legacyUserRef === 'string'
    && authority.legacyKey === JSON.stringify([authority.provider, authority.legacyUserRef]);
}

export function mutationContainsAuthority(mutation: MutationInput): boolean {
  return ['legacyUserRef', 'legacyKey', 'provider', 'identityRef', 'accountRef'].some(key => key in mutation);
}

export interface CurrentRecord {
  readonly accountRef: string;
  readonly revision: number;
  readonly snapshotDigest: string;
  readonly updatedAt: string;
  readonly mutationId: string;
  readonly requestHash: string;
}

export interface HistoryRecord {
  readonly accountRef: string;
  readonly revision: number;
  readonly snapshotDigest: string;
  readonly updatedAt: string;
  readonly reason: MutationInput['reason'];
}

export interface ReceiptRecord {
  readonly accountRef: string;
  readonly mutationId: string;
  readonly requestHash: string;
  readonly hashVersion: MutationInput['hashVersion'];
  readonly revision: number;
  readonly updatedAt: string;
}

export interface SidecarRecord {
  readonly accountRef: string;
  readonly mutationId: string;
  readonly legacyKey: string;
  readonly mappingVersion: 'account-legacy-v1';
  readonly accountRequestHash: string;
  readonly legacyRequestHash: string;
  readonly revision: number;
  readonly updatedAt: string;
}

export interface AdapterResult<T> {
  /** Orthogonal to transaction truth; absent means no cleanup issue. Never contains error text. */
  readonly cleanupIssues?: readonly CleanupIssue[];
  readonly state: 'CONFIRMED' | 'EXPECTED_REJECTION' | 'COMMIT_UNCERTAIN' | 'UNEXPECTED_FAILURE' | 'INCONCLUSIVE' | 'UNSUPPORTED';
  readonly code:
    | 'OK'
    | 'REVISION_CONFLICT'
    | 'IDEMPOTENCY_CONFLICT'
    | 'MUTATION_RESULT_PRUNED'
    | 'ACCOUNT_FORBIDDEN'
    | 'ACCOUNT_SUSPENDED'
    | 'STORAGE_UNAVAILABLE'
    | 'SHADOW_DIVERGED'
    | 'FENCE_STALE'
    | 'COMMIT_RESPONSE_LOST'
    | 'TRANSPORT_FAILURE'
    | 'CLEANUP_FAILURE'
    | 'CAPABILITY_UNSUPPORTED';
  readonly value: T | null;
  readonly effectCount: number;
}

export type CleanupIssue = 'RELEASE_FAILURE' | 'ROLLBACK_FAILURE' | 'CANCEL_FAILURE';

/** Closed SQL boundaries consume unknown driver rows, never asserted domain models. */
export function sqlRow(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || Reflect.ownKeys(value).length !== keys.length || keys.some(key => !Object.prototype.hasOwnProperty.call(value, key))) {
    throw new Error('SQL_ROW_SHAPE');
  }
  return value as Record<string, unknown>;
}

export function sqlRows(value: unknown, maximum: number, rowCount?: number): readonly unknown[] {
  if (!Array.isArray(value) || value.length > maximum
    || (rowCount !== undefined && (!Number.isSafeInteger(rowCount) || rowCount !== value.length))) throw new Error('SQL_ROW_CARDINALITY');
  for (let index = 0; index < value.length; index += 1) {
    const row: unknown = value[index];
    if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new Error('SQL_ROW_SHAPE');
  }
  return value;
}

export function sqlInteger(value: unknown, engine: Engine, minimum = 0): number {
  // PostgreSQL bigint normally arrives as decimal text. No lossy coercion or driver parser assumed.
  const number = engine === 'POSTGRESQL' && typeof value === 'string' && /^(0|[1-9][0-9]{0,15})$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < minimum) throw new Error('SQL_INTEGER');
  return number;
}

function sqlText(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error('SQL_TEXT');
  return value;
}
function sqlRef(value: unknown): string { const text = sqlText(value); assertOpaqueRef(text, 'sql.ref'); return text; }
function sqlHash(value: unknown): string { const text = sqlText(value); assertSha256(text, 'sql.hash'); return text; }
function sqlStatus(value: unknown): SanitizedAccountContext['status'] {
  if (value !== 'active' && value !== 'suspended' && value !== 'deletion_pending') throw new Error('SQL_STATUS');
  return value;
}
function sqlReason(value: unknown): MutationInput['reason'] {
  if (value !== 'save' && value !== 'restore' && value !== 'migration' && value !== 'import') throw new Error('SQL_REASON');
  return value;
}
function sqlProtocol(value: unknown): MutationInput['hashVersion'] {
  if (value !== 'account-v1' && value !== 'legacy-user-v1') throw new Error('SQL_PROTOCOL');
  return value;
}
function sqlKey(value: unknown): string {
  const text = sqlText(value);
  let pair: unknown;
  try { pair = JSON.parse(text); } catch { throw new Error('SQL_LEGACY_KEY'); }
  if (!Array.isArray(pair) || pair.length !== 2 || pair.some(item => typeof item !== 'string' || item.length === 0)
    || JSON.stringify(pair) !== text) throw new Error('SQL_LEGACY_KEY');
  return text;
}

export function mapAccountRow(value: unknown, engine: Engine): SanitizedAccountContext {
  const row = sqlRow(value, ['account_ref', 'status', 'generation']);
  return Object.freeze({ accountRef: sqlRef(row.account_ref), status: sqlStatus(row.status), generation: sqlInteger(row.generation, engine) });
}
export function mapAuthorityRow(value: unknown, engine: Engine): WriteAuthority {
  const row = sqlRow(value, ['account_ref', 'status', 'state', 'generation', 'identity_ref', 'provider', 'legacy_user_ref', 'legacy_key']);
  if (!['preparing', 'verified', 'rolling_back', 'rolled_back'].includes(sqlText(row.state))) throw new Error('SQL_LEDGER_STATE');
  return Object.freeze({ accountRef: sqlRef(row.account_ref), status: sqlStatus(row.status), state: sqlText(row.state),
    generation: sqlInteger(row.generation, engine), identityRef: sqlRef(row.identity_ref), provider: sqlText(row.provider),
    legacyUserRef: sqlText(row.legacy_user_ref), legacyKey: sqlKey(row.legacy_key) });
}
export async function mapCurrentRow(value: unknown, engine: Engine, digest: DigestPort, expectedAccount: string, acceptedMutation?: string): Promise<CurrentRecord | null> {
  const row = sqlRow(value, ['account_ref', 'revision', 'updated_at', 'mutation_id', 'request_hash', 'snapshot']);
  const mutationId = sqlRef(row.mutation_id), requestHash = sqlHash(row.request_hash);
  if (acceptedMutation !== undefined && mutationId !== acceptedMutation) throw new Error('SQL_MUTATION_MISMATCH');
  // Only the LEFT JOIN accepted-result projection may represent a pruned history row.
  if (acceptedMutation !== undefined && row.account_ref === null && row.revision === null && row.updated_at === null && row.snapshot === null) return null;
  const accountRef = sqlRef(row.account_ref), revision = sqlInteger(row.revision, engine, 1), updatedAt = sqlText(row.updated_at), snapshot = sqlText(row.snapshot);
  if (accountRef !== expectedAccount) throw new Error('SQL_ACCOUNT_MISMATCH');
  const snapshotDigest = sqlHash(await digest.sha256Utf8(snapshot));
  return Object.freeze({ accountRef, revision, updatedAt, mutationId, requestHash, snapshotDigest });
}
export async function mapHistoryRow(value: unknown, engine: Engine, digest: DigestPort, expectedAccount: string): Promise<HistoryRecord> {
  const row = sqlRow(value, ['account_ref', 'revision', 'updated_at', 'reason', 'snapshot']);
  const accountRef = sqlRef(row.account_ref), revision = sqlInteger(row.revision, engine, 1), updatedAt = sqlText(row.updated_at), reason = sqlReason(row.reason), snapshot = sqlText(row.snapshot);
  if (accountRef !== expectedAccount) throw new Error('SQL_ACCOUNT_MISMATCH');
  return Object.freeze({ accountRef, revision, updatedAt, reason, snapshotDigest: sqlHash(await digest.sha256Utf8(snapshot)) });
}
export function mapReceiptRow(value: unknown, engine: Engine, expectedAccount: string, expectedMutation: string): ReceiptRecord {
  const row = sqlRow(value, ['account_ref', 'mutation_id', 'request_hash', 'hash_version', 'revision', 'updated_at']);
  const accountRef = sqlRef(row.account_ref), mutationId = sqlRef(row.mutation_id);
  if (accountRef !== expectedAccount || mutationId !== expectedMutation) throw new Error('SQL_RECEIPT_IDENTITY');
  return Object.freeze({ accountRef, mutationId, requestHash: sqlHash(row.request_hash), hashVersion: sqlProtocol(row.hash_version),
    revision: sqlInteger(row.revision, engine, 1), updatedAt: sqlText(row.updated_at) });
}
export function assertAcceptedReceipt(record: CurrentRecord | null, receipt: ReceiptRecord): void {
  if (record && (record.accountRef !== receipt.accountRef || record.mutationId !== receipt.mutationId
    || record.revision !== receipt.revision || record.requestHash !== receipt.requestHash)) throw new Error('SQL_ACCEPTED_RECEIPT_MISMATCH');
}
/** Requires one LEFT JOIN row; a pruned row still carries matching receipt provenance. */
export async function mapAcceptedResultRow(value: unknown, engine: Engine, digest: DigestPort, receipt: ReceiptRecord): Promise<CurrentRecord | null> {
  const row = sqlRow(value, ['account_ref', 'revision', 'updated_at', 'mutation_id', 'request_hash', 'snapshot']);
  if (sqlRef(row.mutation_id) !== receipt.mutationId || sqlHash(row.request_hash) !== receipt.requestHash) throw new Error('SQL_ACCEPTED_RECEIPT_MISMATCH');
  const record = await mapCurrentRow(row, engine, digest, receipt.accountRef, receipt.mutationId);
  assertAcceptedReceipt(record, receipt);
  return record;
}
export function mapSidecarRow(value: unknown, engine: Engine, expectedAccount: string, expectedMutation: string): SidecarRecord {
  const row = sqlRow(value, ['account_ref', 'mutation_id', 'legacy_key', 'mapping_version', 'account_request_hash', 'legacy_request_hash', 'revision', 'updated_at']);
  const accountRef = sqlRef(row.account_ref), mutationId = sqlRef(row.mutation_id);
  if (accountRef !== expectedAccount || mutationId !== expectedMutation || row.mapping_version !== 'account-legacy-v1') throw new Error('SQL_SIDECAR_IDENTITY');
  return Object.freeze({ accountRef, mutationId, mappingVersion: 'account-legacy-v1', legacyKey: sqlKey(row.legacy_key),
    accountRequestHash: sqlHash(row.account_request_hash), legacyRequestHash: sqlHash(row.legacy_request_hash),
    revision: sqlInteger(row.revision, engine, 1), updatedAt: sqlText(row.updated_at) });
}

export interface BenchmarkPlan {
  readonly schemaVersion: 'saas-d05-plan/v1';
  readonly sourceState: typeof SOURCE_STATE;
  readonly story: 'SAAS-D05-BENCHMARK';
  readonly seed: string;
  readonly engine: Engine;
  readonly shadow: ShadowMode;
  readonly scenarioIds: readonly string[];
  readonly sourceHashes: Readonly<Record<string, string>>;
  readonly executable: false;
  readonly authorization: 'PENDING_B3';
  readonly pathPolicy: {
    readonly root: 'FROZEN_REALPATH_REQUIRED';
    readonly symlinks: 'REJECT';
    readonly containment: 'REALPATH_MUST_REMAIN_UNDER_ROOT';
  };
}

export interface PersistenceAdapter {
  readonly engine: Engine;
  readonly capabilities: Readonly<Record<OperationName, CapabilityState>>;
  provision(identityRef: string): Promise<AdapterResult<SanitizedAccountContext>>;
  resolve(identityRef: string): Promise<AdapterResult<SanitizedAccountContext>>;
  readCurrent(account: SanitizedAccountContext): Promise<AdapterResult<CurrentRecord | null>>;
  listHistory(account: SanitizedAccountContext, limit: number, beforeRevision?: number): Promise<AdapterResult<readonly HistoryRecord[]>>;
  save(account: SanitizedAccountContext, mutation: MutationInput, snapshot: SnapshotInput): Promise<AdapterResult<CurrentRecord>>;
  restore(account: SanitizedAccountContext, mutation: MutationInput, restoreRevision: number): Promise<AdapterResult<CurrentRecord>>;
  lookupReceipt(account: SanitizedAccountContext, mutationId: string): Promise<AdapterResult<ReceiptRecord | null>>;
  verifyShadow(account: SanitizedAccountContext, mutationId: string): Promise<AdapterResult<SidecarRecord | null>>;
  fence(account: SanitizedAccountContext, expectedGeneration: number): Promise<AdapterResult<{ readonly generation: number }>>;
  migrate(account: SanitizedAccountContext, runRef: string): Promise<AdapterResult<{ readonly manifestDigest: string }>>;
  rollback(account: SanitizedAccountContext, runRef: string): Promise<AdapterResult<{ readonly originPreserved: boolean }>>;
}

export interface D1BoundStatement {
  bind(...values: readonly JsonScalar[]): D1BoundStatement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ readonly results: readonly T[]; readonly success: boolean }>;
}

export interface D1BatchResult<T = unknown> {
  readonly success: boolean;
  readonly results?: readonly T[];
  readonly meta?: Readonly<Record<string, JsonScalar>>;
}

export interface D1Transport {
  prepare(sql: string): D1BoundStatement;
  batch<T>(statements: readonly D1BoundStatement[]): Promise<readonly D1BatchResult<T>[]>;
}

export interface PostgresQueryResult<T = unknown> {
  readonly rows: readonly T[];
  readonly rowCount: number;
}

export interface PostgresClient {
  query<T>(sql: string, parameters?: readonly JsonScalar[]): Promise<PostgresQueryResult<T>>;
  cancel(): Promise<void>;
  release(): Promise<void>;
}

export interface PostgresTransport {
  lease(): Promise<PostgresClient>;
}

export interface InspectionSnapshot {
  readonly evidenceRef: string;
  readonly accountRef: string;
  readonly legacyUserRef: string;
  readonly legacyKey: string;
  readonly current: CurrentRecord | null;
  readonly history: readonly HistoryRecord[];
  readonly receipts: readonly ReceiptRecord[];
  readonly sidecars: readonly SidecarRecord[];
  readonly legacyCurrent: (Omit<CurrentRecord, 'accountRef'> & { readonly userRef: string }) | null;
  readonly legacyHistory: readonly (Omit<HistoryRecord, 'accountRef'> & { readonly userRef: string })[];
  readonly legacyReceipts: readonly (Omit<ReceiptRecord, 'accountRef' | 'hashVersion'> & { readonly userRef: string })[];
  readonly canonicalLedgerRows: number;
  readonly foreignLedgerRows: number;
  readonly currentDigest: string | null;
  readonly historyDigest: string;
  readonly receiptDigest: string;
  readonly sidecarDigest: string;
  readonly ledgerDigest: string;
  readonly revision: number;
  readonly generation: number;
}

export interface InspectionPort {
  inspect(accountRef: string): Promise<InspectionSnapshot>;
  /** Independent immutable observer archive, never reconstructed from the submitted result. */
  readScenario(scenarioId: string): Promise<{
    readonly beforeA: InspectionSnapshot; readonly afterA: InspectionSnapshot;
    readonly beforeB: InspectionSnapshot; readonly afterB: InspectionSnapshot;
    readonly attempts: readonly AttemptObservation[];
  }>;
  readAttemptEvidence(evidenceRef: string): Promise<{
    readonly attempt: AttemptObservation;
    readonly beforeA: InspectionSnapshot; readonly afterA: InspectionSnapshot;
    readonly beforeB: InspectionSnapshot; readonly afterB: InspectionSnapshot;
  } | null>;
}

export type AttemptOutcome = 'CONFIRMED_SUCCESS' | 'EXPECTED_REJECTION' | 'UNEXPECTED_FAILURE' | 'INCOMPLETE' | 'NOT_STARTED';
export type AttemptPopulation = 'NEW_SUCCESS' | 'REPLAY_SUCCESS' | 'EXPECTED_CONFLICT' | 'TIMEOUT' | 'CANCELLED' | 'INJECTED_FAILURE' | 'UNEXPECTED_FAILURE' | 'NOT_STARTED';
export interface AttemptObservation {
  readonly cleanupIssues: readonly CleanupIssue[];
  readonly mutationRef: string | null;
  readonly faultPoint: FaultPoint | null;
  readonly faultApplied: boolean;
  readonly attemptRef: string; readonly scenarioId: string; readonly step: number;
  readonly participant: 'A' | 'B' | 'A1' | 'A2' | 'CONTROL';
  readonly operation: OperationName; readonly operationRef: string;
  readonly correlationRef: string | null;
  readonly outcome: AttemptOutcome; readonly adapterState: AdapterResult<unknown>['state'];
  readonly code: AdapterResult<unknown>['code']; readonly effectCount: number;
  readonly oracleRefs: readonly string[]; readonly evidenceRefs: readonly string[];
  readonly population: AttemptPopulation; readonly durationMilliseconds: number | null;
}

export interface ResultSchemaValidator {
  /** Validate #/$defs/cell in hash-frozen result.schema.json (draft 2020-12), with all local $refs resolved.
   * Must throw on any violation or hash mismatch; no network schema resolution or permissive fallback.
   * A B3 integration must supply an independently reviewed implementation; no default validator exists here.
   */
  assertCell(value: unknown, schemaSha256: string): void;
}

export type FaultPoint =
  | 'BEFORE_CURRENT'
  | 'AFTER_CURRENT'
  | 'AFTER_GENERATION_CHECK'
  | 'AFTER_HISTORY'
  | 'AFTER_PRUNE'
  | 'AFTER_RECEIPT'
  | 'AFTER_SIDECAR'
  | 'AFTER_SHADOW'
  | 'BEFORE_COMMIT'
  | 'AFTER_COMMIT_RESPONSE_LOST';

export interface FaultSchedule {
  checkpoint(point: FaultPoint, operationRef: string): Promise<'CONTINUE' | 'THROW' | 'DROP_RESPONSE_AFTER_COMMIT'>;
}

export interface Clock {
  nowIso(): string;
  monotonicMilliseconds(): number;
}

export interface IdSource {
  next(namespace: 'attempt' | 'operation' | 'mutation' | 'run'): string;
}

export interface DigestPort {
  /** Mandatory local, deterministic, no-egress cryptographic SHA-256 over UTF-8; no identity/fallback digest. */
  sha256Utf8(value: string): Promise<string>;
}

export interface EvidenceEvent {
  readonly event: 'ATTEMPT' | 'ORACLE' | 'TRANSACTION' | 'CLEANUP';
  readonly outcome: 'STARTED' | 'CONFIRMED' | 'EXPECTED_REJECTION' | 'FAILED' | 'INCOMPLETE' | 'NOT_MEASURED';
  readonly operation: OperationName;
  readonly attemptRef: string;
  readonly correlationRef: string | null;
  readonly evidenceRefs: readonly string[];
  readonly durationMilliseconds: number | null;
}

export interface EvidenceSink {
  record(event: EvidenceEvent): Promise<void>;
}

export interface OracleObservation {
  readonly oracleId: string;
  readonly expectedDigest: string;
  readonly observedDigest: string | null;
  readonly outcome: 'PASS' | 'FAIL' | 'UNSUPPORTED' | 'NOT_MEASURED';
  readonly evidenceRefs: readonly string[];
}

export class BenchmarkContractError extends Error {
  constructor(
    readonly code: 'INVALID_PLAN' | 'UNSUPPORTED_CAPABILITY' | 'INTEGRITY_FAILURE' | 'AUTHORIZATION_REQUIRED',
    message: string,
  ) {
    super(message);
    this.name = 'BenchmarkContractError';
  }
}

export function assertSafeCount(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_SAFE_COUNT) {
    throw new BenchmarkContractError('INVALID_PLAN', `${field} must be a non-negative safe integer`);
  }
}

export function assertSha256(value: string, field: string): void {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) {
    throw new BenchmarkContractError('INVALID_PLAN', `${field} must be a lowercase SHA-256 digest`);
  }
}

export function assertOpaqueRef(value: string, field: string): void {
  if (typeof value !== 'string' || value.length < 1 || value.length > MAX_OPAQUE_ID_LENGTH || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)) {
    throw new BenchmarkContractError('INVALID_PLAN', `${field} is outside the opaque reference allowlist`);
  }
}

export async function assertSnapshotInput(snapshot: SnapshotInput, digest: DigestPort): Promise<SnapshotInput> {
  // Copy scalar inputs before awaiting the injected digest: caller mutation cannot change checked bytes later.
  const checked = copySnapshotInput(snapshot);
  assertSafeCount(checked.utf8Bytes, 'snapshot.utf8Bytes');
  assertSafeCount(checked.envelopeBytes, 'snapshot.envelopeBytes');
  if (typeof checked.canonicalBytes !== 'string' || typeof checked.envelopeCanonicalBytes !== 'string'
    || checked.canonicalBytes.length > SNAPSHOT_LIMIT_BYTES || checked.envelopeCanonicalBytes.length > ENVELOPE_LIMIT_BYTES
    || checked.utf8Bytes > SNAPSHOT_LIMIT_BYTES || checked.envelopeBytes > ENVELOPE_LIMIT_BYTES) {
    throw new BenchmarkContractError('INVALID_PLAN', 'snapshot or envelope exceeds its byte boundary');
  }
  // UTF-16 length precheck bounds allocation; TextEncoder supplies the actual UTF-8 measurement.
  const encoder = new TextEncoder();
  const actualSnapshotBytes = encoder.encode(checked.canonicalBytes).byteLength;
  const actualEnvelopeBytes = encoder.encode(checked.envelopeCanonicalBytes).byteLength;
  if (actualSnapshotBytes !== checked.utf8Bytes || actualEnvelopeBytes !== checked.envelopeBytes
    || actualSnapshotBytes > SNAPSHOT_LIMIT_BYTES || actualEnvelopeBytes > ENVELOPE_LIMIT_BYTES
    || actualEnvelopeBytes < actualSnapshotBytes) {
    throw new BenchmarkContractError('INVALID_PLAN', 'snapshot or envelope byte measurement differs');
  }
  if (!checked.envelopeCanonicalBytes.includes(checked.canonicalBytes)) throw new BenchmarkContractError('INVALID_PLAN', 'envelope must preserve the canonical snapshot bytes');
  assertSha256(checked.digest, 'snapshot.digest');
  const recomputed = await digest.sha256Utf8(checked.canonicalBytes);
  assertSha256(recomputed, 'recomputed snapshot digest');
  if (recomputed !== checked.digest) throw new BenchmarkContractError('INTEGRITY_FAILURE', 'snapshot digest differs from canonical bytes');
  return checked;
}
