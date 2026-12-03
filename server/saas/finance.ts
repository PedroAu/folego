import { shadowAssertion, shadowLegacyKey } from './shadow.ts';
import { observeOperation } from './observability.ts';
import type { ObservationContext } from './observability.ts';
import { validateState } from '../../src/core.ts';
import type { State } from '../../src/core.ts';
import { canonicalHash, statement } from './storage.ts';
import { MIGRATION_NAME, SaasError, UUID } from './types.ts';
import type { AccountContext, CloudDatabase, Row, SqlValue, CloudStatement, VerifiedIdentity } from './types.ts';

export const SNAPSHOT_MAX_BYTES = 1024 * 1024;
export const HISTORY_LIMIT = 50;
export type FinanceSnapshot = { accountId: string; revision: number; snapshot: State | null; updatedAt: string | null };
export type FinanceScope = { db: CloudDatabase; account: AccountContext; identity: VerifiedIdentity; now?: string; protocol?: 'account-v1' | 'legacy-user-v1'; shadowWriteEnabled?: boolean; observability?: ObservationContext };
type Reason = 'save' | 'migration' | 'import' | 'restore';
const AUTHORITY = `EXISTS (SELECT 1 FROM migration_ledger l JOIN accounts a ON a.id = l.account_id
  WHERE l.migration_name = ? AND l.account_id = ? AND l.state = 'verified' AND a.status = 'active')`;
const unavailable = () => new SaasError(503, 'STORAGE_UNAVAILABLE', 'A operação está indisponível. Preserve sua cópia local.');

export function parseRevision(value: unknown, positive = false): number {
  if (!Number.isSafeInteger(value) || (value as number) < (positive ? 1 : 0) || (value as number) >= Number.MAX_SAFE_INTEGER) throw new SaasError(400, 'INVALID_REVISION', 'Informe uma revisão válida.');
  return value as number;
}
function scopeId(scope: FinanceScope): string {
  if (!scope.account || scope.account.status !== 'active' || !UUID.test(scope.account.accountId)) throw unavailable();
  return scope.account.accountId;
}
export function parseStoredSnapshot(value: unknown): State {
  try {
    if (typeof value !== 'string' || new TextEncoder().encode(value).byteLength > SNAPSHOT_MAX_BYTES) throw new Error('size');
    return validateState(JSON.parse(value));
  } catch { throw unavailable(); }
}
function snapshotResult(accountId: string, row: Row | null): FinanceSnapshot {
  if (!row || row.revision === null) return { accountId, revision: 0, snapshot: null, updatedAt: null };
  try {
    return { accountId, revision: parseRevision(row.revision, true), snapshot: parseStoredSnapshot(row.snapshot), updatedAt: String(row.updated_at) };
  } catch { throw unavailable(); }
}
async function requireAuthority(scope: FinanceScope) {
  const accountId = scopeId(scope);
  if (!(await statement(scope.db, `SELECT 1 AS valid WHERE ${AUTHORITY}`, MIGRATION_NAME, accountId).first())) throw unavailable();
}
export async function readFinanceSnapshot(scope: FinanceScope): Promise<FinanceSnapshot> {
  const accountId = scopeId(scope);
  const row = await statement(scope.db, `SELECT c.revision, c.snapshot, c.updated_at FROM accounts a
    JOIN migration_ledger l ON l.account_id = a.id AND l.migration_name = ? AND l.state = 'verified'
    LEFT JOIN account_current c ON c.account_id = a.id WHERE a.id = ? AND a.status = 'active'`, MIGRATION_NAME, accountId).first<Row>();
  if (!row) throw unavailable();
  return snapshotResult(accountId, row);
}
export async function readFinanceHistory(scope: FinanceScope) {
  const accountId = scopeId(scope), fields = ['transactions', 'debts', 'goals', 'connections'] as const;
  // Validate summaries in SQLite rather than loading up to 50 MiB into a Worker.
  const arrayTypes = fields.map(field => `json_type(snapshot, '$.${field}') = 'array'`).join(' AND ');
  const counts = fields.map(field => `CASE WHEN json_valid(snapshot) THEN json_array_length(snapshot, '$.${field}') END AS ${field}`).join(', ');
  const result = await scope.db.batch([
    statement(scope.db, `SELECT 1 AS valid WHERE ${AUTHORITY}`, MIGRATION_NAME, accountId),
    statement(scope.db, `SELECT revision, updated_at, reason,
      CASE WHEN json_valid(snapshot) THEN (json_extract(snapshot, '$.version') = 1 AND ${arrayTypes}) ELSE 0 END AS valid,
      ${counts} FROM account_history WHERE account_id = ? AND ${AUTHORITY} ORDER BY revision DESC LIMIT ${HISTORY_LIMIT}`, accountId, MIGRATION_NAME, accountId),
  ]);
  if (result.some(item => !item.success) || !result[0]?.results?.length) throw unavailable();
  return { history: (result[1]?.results ?? []).map(row => {
    if (row.valid !== 1 || !['save', 'migration', 'import', 'restore'].includes(String(row.reason))
      || fields.some(field => !Number.isSafeInteger(row[field]) || (row[field] as number) < 0 || (row[field] as number) > 100_000)) throw unavailable();
    return { revision: parseRevision(row.revision, true), updatedAt: String(row.updated_at), reason: String(row.reason),
      counts: { transactions: row.transactions, debts: row.debts, goals: row.goals, connections: row.connections } };
  }) };
}
function mutationFields(scope: FinanceScope, body: Row, allowed: string[]) {
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new SaasError(400, 'INVALID_FIELDS', 'A requisição contém campos não permitidos.');
  if (typeof body.mutationId !== 'string' || !UUID.test(body.mutationId) || typeof body.expectedAccountId !== 'string' || !UUID.test(body.expectedAccountId)) throw new SaasError(400, 'INVALID_UUID', 'Informe identificadores UUID válidos.');
  if (body.expectedAccountId !== scopeId(scope)) throw new SaasError(409, 'ACCOUNT_CHANGED', 'A conta autenticada mudou. Preserve sua cópia local.');
  return { baseRevision: parseRevision(body.baseRevision), mutationId: body.mutationId };
}
async function legacyHash(data: unknown) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
async function operationHash(scope: FinanceScope, receipt: Row | null, operation: Row) {
  const version = receipt?.hash_version ?? scope.protocol ?? 'account-v1';
  const legacy = () => legacyHash({ kind: operation.kind, expectedUserId: scope.identity.subject, baseRevision: operation.baseRevision,
    ...(operation.kind === 'save' ? { snapshot: operation.snapshot, reason: operation.reason } : { restoreRevision: operation.restoreRevision }) });
  if (version === 'account-v1' && scope.protocol === 'legacy-user-v1' && receipt) {
    const sidecar = await statement(scope.db, `SELECT p.* FROM account_mutation_protocols p JOIN account_mutations m
      ON m.account_id=p.account_id AND m.mutation_id=p.mutation_id WHERE p.account_id=? AND p.mutation_id=?
      AND p.mapping_version='account-legacy-v1' AND p.legacy_key=? AND p.account_request_hash=m.request_hash
      AND p.revision=m.revision AND p.updated_at=m.updated_at AND m.hash_version='account-v1'`, scopeId(scope), String(receipt.mutation_id), shadowLegacyKey(scope.identity)).first<Row>();
    if (!sidecar) throw new SaasError(409,'IDEMPOTENCY_CONFLICT','O replay deste protocolo não foi comprovado.');
    return { version, hash: await legacy(), expectedHash: String(sidecar.legacy_request_hash), legacyProjection: String(sidecar.legacy_request_hash) };
  }
  if (version === 'account-v1') return { version, hash: await canonicalHash({ namespace: 'account-v1', expectedAccountId: scopeId(scope), ...operation }), expectedHash: receipt?.request_hash, legacyProjection: scope.shadowWriteEnabled ? await legacy() : '' };
  if (version !== 'legacy-user-v1' || scope.identity.provider !== 'chatgpt-sites') throw unavailable();
  const hash=await legacy(); return { version, hash, expectedHash: receipt?.request_hash, legacyProjection: hash };
}
async function findReceipt(scope: FinanceScope, mutationId: string): Promise<Row | null> {
  return statement(scope.db, `SELECT * FROM account_mutations WHERE account_id = ? AND mutation_id = ? AND ${AUTHORITY}`, scopeId(scope), mutationId, MIGRATION_NAME, scopeId(scope)).first<Row>();
}
async function acceptedResult(scope: FinanceScope, receipt: Row, hash: string, expectedHash: unknown = receipt.request_hash): Promise<FinanceSnapshot> {
  if (expectedHash !== hash) throw new SaasError(409, 'IDEMPOTENCY_CONFLICT', 'Este identificador de operação já foi usado com outros dados.');
  const accepted = await statement(scope.db, `SELECT * FROM account_history WHERE account_id = ? AND revision = ? AND ${AUTHORITY}`, scopeId(scope), parseRevision(receipt.revision, true), MIGRATION_NAME, scopeId(scope)).first<Row>();
  await requireAuthority(scope);
  if (!accepted) throw new SaasError(409, 'MUTATION_RESULT_PRUNED', 'A operação foi aceita, mas sua versão saiu do histórico. Atualize os dados da nuvem.');
  return snapshotResult(scopeId(scope), accepted);
}

/** Receipt insertion is last among effects; SQLite changes() gates its immediate FK sidecar. */
async function writeSnapshot(scope: FinanceScope, baseRevision: number, mutationId: string, hash: string, hashVersion: string,
  legacyProjection: string, state: State, reason: Reason, operation: Row): Promise<FinanceSnapshot> {
  const accountId=scopeId(scope),now=scope.now??new Date().toISOString(),json=JSON.stringify(state),nextRevision=baseRevision+1;
  const values: SqlValue[]=[accountId,scope.identity.subject,shadowLegacyKey(scope.identity),mutationId,hash,nextRevision,now,baseRevision,hashVersion,legacyProjection,scope.account.identityId,scope.identity.provider,json,reason];
  const v=(key:string)=>`(SELECT ${key} FROM v)`;
  const q=(sql:string)=>statement(scope.db,`WITH v AS (SELECT ? AS account_id,? AS user_id,? AS legacy_key,? AS mutation_id,? AS hash,? AS revision,? AS updated_at,? AS base,? AS hash_version,? AS legacy_hash,? AS identity_id,? AS provider,? AS snapshot,? AS reason) ${sql}`,...values);
  const guard=`EXISTS (SELECT 1 FROM migration_ledger l JOIN accounts a ON a.id=l.account_id AND a.status='active'
    JOIN auth_identities i ON i.account_id=a.id WHERE l.migration_name='${MIGRATION_NAME}' AND l.account_id=${v('account_id')}
    AND l.state='verified' AND l.legacy_key=${v('legacy_key')} AND i.id=${v('identity_id')} AND i.provider=${v('provider')} AND i.subject=${v('user_id')})`;
  const noReceipt=`NOT EXISTS (SELECT 1 FROM account_mutations WHERE account_id=${v('account_id')} AND mutation_id=${v('mutation_id')})`;
  const accepted=`${guard} AND ${noReceipt} AND EXISTS (SELECT 1 FROM account_current c WHERE c.account_id=${v('account_id')} AND c.revision=${v('revision')} AND c.mutation_id=${v('mutation_id')} AND c.request_hash=${v('hash')} AND c.updated_at=${v('updated_at')})`;
  const batch:CloudStatement[]=[];
  if(scope.shadowWriteEnabled)batch.push(shadowAssertion(scope.db,accountId,scope.identity,'NOT EXISTS (SELECT 1 FROM account_mutations WHERE account_id=? AND mutation_id=?)',[accountId,mutationId]));
  batch.push(
    q(`INSERT INTO account_current(account_id,revision,snapshot,updated_at,mutation_id,request_hash)
      SELECT ${v('account_id')},1,${v('snapshot')},${v('updated_at')},${v('mutation_id')},${v('hash')}
      WHERE ${v('base')}=0 AND ${guard} AND ${noReceipt} AND NOT EXISTS(SELECT 1 FROM account_current WHERE account_id=${v('account_id')})`),
    q(`UPDATE account_current SET revision=revision+1,snapshot=${v('snapshot')},updated_at=${v('updated_at')},mutation_id=${v('mutation_id')},request_hash=${v('hash')}
      WHERE account_id=${v('account_id')} AND revision=${v('base')} AND ${guard} AND ${noReceipt}`),
    q(`UPDATE migration_ledger SET data_generation=data_generation+1,shadow_state='unverified',manifest=NULL,source_hash=NULL,target_hash=NULL,updated_at=${v('updated_at')}
      WHERE migration_name='${MIGRATION_NAME}' AND account_id=${v('account_id')} AND ${accepted}`),
    q(`INSERT INTO account_history(account_id,revision,snapshot,updated_at,reason) SELECT account_id,revision,snapshot,updated_at,${v('reason')} FROM account_current WHERE account_id=${v('account_id')} AND ${accepted}`));
  if(scope.shadowWriteEnabled)batch.push(
    q(`INSERT INTO cloud_current(user_id,revision,snapshot,updated_at,mutation_id,request_hash)
      SELECT ${v('user_id')},c.revision,c.snapshot,c.updated_at,c.mutation_id,${v('legacy_hash')} FROM account_current c
      WHERE c.account_id=${v('account_id')} AND ${v('base')}=0 AND ${accepted} AND NOT EXISTS(SELECT 1 FROM cloud_current WHERE user_id=${v('user_id')})`),
    q(`UPDATE cloud_current SET revision=${v('revision')},snapshot=(SELECT snapshot FROM account_current WHERE account_id=${v('account_id')}),updated_at=${v('updated_at')},mutation_id=${v('mutation_id')},request_hash=${v('legacy_hash')}
      WHERE user_id=${v('user_id')} AND revision=${v('base')} AND ${accepted}`),
    q(`INSERT INTO cloud_history(user_id,revision,snapshot,updated_at,reason) SELECT ${v('user_id')},h.revision,h.snapshot,h.updated_at,h.reason FROM account_history h
      JOIN account_current c ON c.account_id=h.account_id AND c.revision=h.revision WHERE c.account_id=${v('account_id')} AND ${accepted}`),
    q(`INSERT INTO cloud_mutations(user_id,mutation_id,request_hash,revision,updated_at) SELECT ${v('user_id')},${v('mutation_id')},${v('legacy_hash')},${v('revision')},${v('updated_at')} WHERE ${accepted}`),
    q(`DELETE FROM cloud_history WHERE user_id=${v('user_id')} AND revision NOT IN(SELECT revision FROM cloud_history WHERE user_id=${v('user_id')} ORDER BY revision DESC LIMIT 50) AND ${accepted}`));
  batch.push(
    q(`DELETE FROM account_history WHERE account_id=${v('account_id')} AND revision NOT IN(SELECT revision FROM account_history WHERE account_id=${v('account_id')} ORDER BY revision DESC LIMIT 50) AND ${accepted}`),
    q(`SELECT CASE WHEN NOT(${accepted}) OR ((SELECT count(*) FROM account_history WHERE account_id=${v('account_id')})<=50 AND ${scope.shadowWriteEnabled?`(SELECT count(*) FROM cloud_history WHERE user_id=${v('user_id')})<=50`:'1'}) THEN 1 ELSE json('saas-retention-failed') END AS valid`),
    q(`INSERT INTO account_mutations(account_id,mutation_id,request_hash,revision,updated_at,hash_version)
      SELECT ${v('account_id')},${v('mutation_id')},${v('hash')},${v('revision')},${v('updated_at')},${v('hash_version')} WHERE ${accepted}`));
  if(scope.shadowWriteEnabled)batch.push(
    q(`INSERT INTO account_mutation_protocols(account_id,mutation_id,legacy_key,mapping_version,account_request_hash,legacy_request_hash,revision,updated_at)
      SELECT ${v('account_id')},${v('mutation_id')},${v('legacy_key')},'account-legacy-v1',${v('hash')},${v('legacy_hash')},${v('revision')},${v('updated_at')}
      WHERE changes()=1 AND ${v('hash_version')}='account-v1' AND ${guard}
      AND EXISTS(SELECT 1 FROM account_mutations WHERE account_id=${v('account_id')} AND mutation_id=${v('mutation_id')} AND request_hash=${v('hash')} AND revision=${v('revision')})`),
    shadowAssertion(scope.db,accountId,scope.identity));
  batch.push(q(`SELECT CASE WHEN ${guard} THEN 1 ELSE json('saas-authority-lost') END AS valid`),q(`SELECT * FROM account_mutations WHERE account_id=${v('account_id')} AND mutation_id=${v('mutation_id')} AND ${guard}`),
    q(`SELECT * FROM account_history WHERE account_id=${v('account_id')} AND revision=(SELECT revision FROM account_mutations WHERE account_id=${v('account_id')} AND mutation_id=${v('mutation_id')}) AND ${guard}`),
    q(`SELECT 1 AS valid WHERE ${guard}`));
  const run=async()=>{
    let result;
    try{result=await scope.db.batch(batch);}catch{throw new SaasError(503,scope.shadowWriteEnabled?'SHADOW_WRITE_FAILED':'STORAGE_UNAVAILABLE','A gravação não foi confirmada. Preserve sua cópia local.');}
    if(result.some(row=>!row.success)||!result.at(-1)?.results?.length)throw unavailable();
    const receipt=result.at(-3)?.results?.[0],historical=result.at(-2)?.results?.[0];
    if(!receipt)throw new SaasError(409,'REVISION_CONFLICT','Existe uma versão mais recente.');
    const replay=await operationHash(scope,receipt,operation);
    if(replay.hash!==(replay.expectedHash??receipt.request_hash))throw new SaasError(409,'IDEMPOTENCY_CONFLICT','Este identificador de operação já foi usado com outros dados.');
    if(!historical)throw new SaasError(409,'MUTATION_RESULT_PRUNED','A operação foi aceita, mas sua versão saiu do histórico.');
    return snapshotResult(accountId,historical);
  };
  return scope.shadowWriteEnabled?observeOperation(scope.observability,{event:'shadow',stage:'reconcile'},{accountId,identityId:scope.account.identityId},run):run();
}
function saveFields(scope: FinanceScope, body: Row): { baseRevision: number; mutationId: string; reason: Reason; state: State } {
  const { baseRevision, mutationId } = mutationFields(scope, body, ['expectedAccountId', 'baseRevision', 'mutationId', 'snapshot', 'reason']);
  const reason = body.reason ?? 'save';
  if (reason !== 'save' && reason !== 'migration' && reason !== 'import') throw new SaasError(400, 'INVALID_REASON', 'O motivo de salvamento é inválido.');
  let state: State;
  try {
    if (new TextEncoder().encode(JSON.stringify(body.snapshot)).byteLength > SNAPSHOT_MAX_BYTES) throw new SaasError(413, 'PAYLOAD_TOO_LARGE', 'O backup excede 1 MiB.');
    state = validateState(body.snapshot);
  } catch (error) { if (error instanceof SaasError) throw error; throw new SaasError(400, 'INVALID_SNAPSHOT', 'O backup financeiro é inválido. Nenhum dado foi alterado.'); }
  return { baseRevision, mutationId, reason, state };
}
function restoreFields(scope: FinanceScope, body: Row) {
  const { baseRevision, mutationId } = mutationFields(scope, body, ['expectedAccountId', 'baseRevision', 'mutationId', 'restoreRevision']);
  return { baseRevision, mutationId, restoreRevision: parseRevision(body.restoreRevision, true) };
}
/** Validate before creating even an empty migration ledger for a first mutation. */
export function validateFinanceMutation(scope: FinanceScope, body: Row, kind: 'save' | 'restore'): void {
  if (kind === 'restore') restoreFields(scope, body); else saveFields(scope, body);
}
export async function saveFinanceSnapshot(scope: FinanceScope, body: Row): Promise<FinanceSnapshot> {
  const { baseRevision, mutationId, reason, state } = saveFields(scope, body);
  await requireAuthority(scope);
  const receipt = await findReceipt(scope, mutationId);
  const operation={kind:'save',baseRevision,snapshot:body.snapshot,reason};
  const {hash,version,expectedHash,legacyProjection}=await operationHash(scope,receipt,operation);
  if(receipt)return acceptedResult(scope,receipt,hash,expectedHash);
  return writeSnapshot(scope,baseRevision,mutationId,hash,version,legacyProjection,state,reason,operation);
}
export async function restoreFinanceSnapshot(scope: FinanceScope, body: Row): Promise<FinanceSnapshot> {
  const { baseRevision, mutationId, restoreRevision } = restoreFields(scope, body);
  await requireAuthority(scope);
  const receipt = await findReceipt(scope, mutationId);
  const operation={kind:'restore',baseRevision,restoreRevision};
  const {hash,version,expectedHash,legacyProjection}=await operationHash(scope,receipt,operation);
  if(receipt)return acceptedResult(scope,receipt,hash,expectedHash);
  const historical = await statement(scope.db, `SELECT * FROM account_history WHERE account_id = ? AND revision = ? AND ${AUTHORITY}`, scopeId(scope), restoreRevision, MIGRATION_NAME, scopeId(scope)).first<Row>();
  if (!historical) { await requireAuthority(scope); throw new SaasError(404, 'HISTORY_NOT_FOUND', 'Esta versão não está disponível no histórico.'); }
  return writeSnapshot(scope,baseRevision,mutationId,hash,version,legacyProjection,parseStoredSnapshot(historical.snapshot),'restore',operation);
}
