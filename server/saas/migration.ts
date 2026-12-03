import { shadowManifest, shadowLegacyKey, SHADOW_SCOPE, receiptCoverageSql } from './shadow.ts';
import type { ShadowManifest } from './shadow.ts';
import { emitObservation, observeOperation } from './observability.ts';
import type { ObservationContext } from './observability.ts';
import { createHash } from 'node:crypto';
import { validateState } from '../../src/core.ts';
import { findAccount, validateIdentity } from './identity.ts';
import type { AccountContext, CloudDatabase, Row, VerifiedIdentity } from './types.ts';
import { MIGRATION_NAME, SaasError, UUID } from './types.ts';
import { canonicalHash, canonicalJson, statement } from './storage.ts';

const MAX_BYTES = 1024 * 1024;
const HASH = /^[a-f\d]{64}$/;
const REASONS = ['save', 'migration', 'import', 'restore'];
export type MigrationManifest = { algorithm: 'canonical-json-v1'; counts: { current: number; history: number; mutations: number }; hash: string };
type DatasetKind = 'current' | 'history' | 'mutations';
type Hooks = { onStage?: (stage: 'fenced' | 'copied' | 'verified' | 'rollback-fenced') => void | Promise<void> };
export type MigrationConfirmation = { accountId: string; manifestHash: string; backupVerified: boolean };

export function legacyKey(identity: VerifiedIdentity): string { return canonicalJson([identity.provider, identity.subject]); }
function revision(value: unknown) {
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) >= Number.MAX_SAFE_INTEGER) throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'Uma revisão não pôde ser validada.');
}
function validateRow(row: Row, kind: DatasetKind) {
  revision(row.revision);
  if (typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at))) throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'Uma data não pôde ser validada.');
  if (kind !== 'history' && (typeof row.request_hash !== 'string' || !HASH.test(row.request_hash) || typeof row.mutation_id !== 'string' || !UUID.test(row.mutation_id))) {
    throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'Um recibo não pôde ser validado.');
  }
  if (kind === 'history' && !REASONS.includes(String(row.reason))) throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'O motivo de uma versão não pôde ser validado.');
  if (kind !== 'mutations') {
    try {
      if (typeof row.snapshot !== 'string' || new TextEncoder().encode(row.snapshot).byteLength > MAX_BYTES) throw new Error('Invalid size');
      const parsed: unknown = JSON.parse(row.snapshot);
      validateState(parsed);
      return parsed;
    } catch { throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'Um snapshot não pôde ser validado. Preserve a origem.'); }
  }
}
/** Stream canonical-json-v1 in key order, retaining at most one financial snapshot.
 * node:crypto hashing is supported by the existing Workers nodejs_compat runtime.
 * The byte sequence is identical to canonicalJson({current,history,mutations}).
 */
async function dataManifest(db: CloudDatabase, side: 'legacy' | 'account', owner: string): Promise<MigrationManifest> {
  const prefix = side === 'legacy' ? 'cloud' : 'account', key = side === 'legacy' ? 'user_id' : 'account_id';
  const counts = { current: 0, history: 0, mutations: 0 };
  for (const kind of ['current', 'history', 'mutations'] as const) {
    const count = await statement(db, `SELECT count(*) AS n FROM ${prefix}_${kind} WHERE ${key}=?`, owner).first<Row>();
    if (!Number.isSafeInteger(count?.n) || Number(count?.n) < 0) throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'A contagem de versões não pôde ser validada.');
    counts[kind] = Number(count?.n);
  }
  if (!counts.current && (counts.history || counts.mutations)) throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'A origem não possui uma versão atual consistente.');
  if (counts.current) {
    // Compare snapshot strings inside SQLite instead of materializing both versions in JS.
    const consistency = await statement(db, `SELECT c.revision AS revision,
      CASE WHEN h.revision=c.revision AND h.snapshot=c.snapshot AND h.updated_at=c.updated_at
        AND m.revision=c.revision AND m.request_hash=c.request_hash THEN 1 ELSE 0 END AS valid
      FROM ${prefix}_current c LEFT JOIN ${prefix}_history h ON h.${key}=c.${key} AND h.revision=c.revision
      LEFT JOIN ${prefix}_mutations m ON m.${key}=c.${key} AND m.mutation_id=c.mutation_id
      WHERE c.${key}=?`, owner).first<Row>();
    if (consistency?.valid !== 1) throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'As versões e os recibos não são consistentes. Preserve a origem.');
    revision(consistency.revision);
    for (const kind of ['history', 'mutations'] as const) {
      const future = await statement(db, `SELECT revision FROM ${prefix}_${kind} WHERE ${key}=? AND revision>? LIMIT 1`, owner, Number(consistency.revision)).first<Row>();
      if (future) throw new SaasError(503, 'MIGRATION_DATA_INVALID', 'A sequência de revisões não pôde ser validada.');
    }
  }
  const hash = createHash('sha256');
  hash.update('{');
  let firstKind = true;
  for (const kind of ['current', 'history', 'mutations'] as const) {
    if (!firstKind) hash.update(',');
    firstKind = false;
    hash.update(`${JSON.stringify(kind)}:[`);
    let seen = 0, cursor: string | number = kind === 'mutations' ? '' : 0;
    const ordering = kind === 'mutations' ? 'mutation_id' : 'revision';
    const snapshotField = `CASE WHEN length(CAST(snapshot AS BLOB))<=${MAX_BYTES} THEN snapshot ELSE NULL END AS snapshot`;
    const fields = kind === 'current' ? `revision,${snapshotField},updated_at,mutation_id,request_hash` : kind === 'history' ? `revision,${snapshotField},updated_at,reason` : 'mutation_id,request_hash,revision,updated_at';
    // One snapshot per query; small permanent receipts are paged in groups of 128.
    const pageSize = kind === 'mutations' ? 128 : 1;
    while (true) {
      const rows = await statement(db, `SELECT ${fields} FROM ${prefix}_${kind} WHERE ${key}=? AND ${ordering}>? ORDER BY ${ordering} LIMIT ?`, owner, cursor, pageSize).all<Row>();
      if (!rows.success) throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'O armazenamento não confirmou a leitura.');
      if (!rows.results.length) break;
      for (const row of rows.results) {
        const snapshot = validateRow(row, kind);
        if (seen++) hash.update(',');
        // Parse/canonicalize only this row; no array of all snapshots is retained.
        hash.update(canonicalJson(kind === 'mutations' ? row : { ...row, snapshot }));
        cursor = kind === 'mutations' ? String(row.mutation_id) : Number(row.revision);
      }
      if (rows.results.length < pageSize) break;
    }
    if (seen !== counts[kind]) throw new SaasError(409, 'MIGRATION_MANIFEST_CHANGED', 'A origem mudou durante a verificação. Execute o preflight novamente.');
    hash.update(']');
  }
  hash.update('}');
  return { algorithm: 'canonical-json-v1', counts, hash: hash.digest('hex') };
}
async function emptyManifest(): Promise<MigrationManifest> {
  return { algorithm: 'canonical-json-v1', counts: { current: 0, history: 0, mutations: 0 }, hash: await canonicalHash({ current: [], history: [], mutations: [] }) };
}
function persistedManifest(ledger: Row, actual: MigrationManifest) {
  try {
    if (typeof ledger.manifest !== 'string' || ledger.manifest.length > 2048) throw new Error('Invalid manifest');
    const stored: unknown = JSON.parse(ledger.manifest);
    if (canonicalJson(stored) !== canonicalJson(actual) || ledger.source_hash !== actual.hash || ledger.target_hash !== actual.hash) throw new Error('Invalid integrity');
  } catch { throw new SaasError(409, 'MIGRATION_LEDGER_INVALID', 'O manifesto persistido não passou na verificação de integridade. Preserve os dois estados.'); }
}
async function boundAccount(db: CloudDatabase, identity: VerifiedIdentity, account: AccountContext) {
  validateIdentity(identity);
  if (identity.provider !== 'chatgpt-sites') throw new SaasError(403, 'MIGRATION_PROVIDER_INVALID', 'Esta origem não participa da migração do piloto.');
  const resolved = await findAccount(db, identity);
  if (!resolved || resolved.accountId !== account.accountId) throw new SaasError(403, 'MIGRATION_ACCOUNT_INVALID', 'A migração não pertence à conta autenticada.');
}
export async function migrationPreflight(db: CloudDatabase, identity: VerifiedIdentity, account: AccountContext, observability: ObservationContext = {}): Promise<MigrationManifest> {
  return observeOperation(observability,{event:'migration',stage:'preflight'},accountIds(account),async()=>{
    await boundAccount(db,identity,account);
    const names=['cloud_current','cloud_history','cloud_mutations','accounts','auth_identities','account_current','account_history','account_mutations','migration_ledger','rate_limit_buckets','account_mutation_protocols'];
    const tables=await statement(db,`SELECT name FROM sqlite_master WHERE type='table' AND name IN (${names.map(()=>'?').join(',')})`,...names).all<Row>();
    if(tables.results.length!==names.length)throw new SaasError(503,'SCHEMA_UNAVAILABLE','As migrations esperadas não estão disponíveis.');
    if((await db.prepare('PRAGMA foreign_key_check').all<Row>()).results.length)throw new SaasError(503,'INTEGRITY_INVALID','O armazenamento não passou na verificação de integridade.');
    return dataManifest(db,'legacy',identity.subject);
  });
}
export async function readMigrationLedger(db: CloudDatabase, accountId: string): Promise<Row|null> {
  return statement(db,'SELECT * FROM migration_ledger WHERE migration_name=? AND account_id=?',MIGRATION_NAME,accountId).first<Row>();
}
export async function migrationAuthority(db: CloudDatabase, accountId: string, legacySubject: string): Promise<'legacy'|'blocked'|'v2'> {
  const ledger=await readMigrationLedger(db,accountId);
  if(!ledger)return 'legacy';
  if(ledger.legacy_key!==legacyKey({provider:'chatgpt-sites',subject:legacySubject}))throw new SaasError(503,'MIGRATION_BINDING_INVALID','A autoridade da conta não pôde ser validada.');
  return ledger.state==='verified'?'v2':ledger.state==='rolled_back'?'legacy':'blocked';
}
function activeAccountGuard(){return `EXISTS (SELECT 1 FROM accounts WHERE accounts.id=migration_ledger.account_id AND status='active')
  AND EXISTS (SELECT 1 FROM auth_identities i WHERE i.account_id=migration_ledger.account_id AND i.provider=json_extract(migration_ledger.legacy_key,'$[0]') AND i.subject=json_extract(migration_ledger.legacy_key,'$[1]'))`;}
function accountIds(account: AccountContext){return{accountId:account.accountId,identityId:account.identityId};}
function generation(ledger:Row){if(!Number.isSafeInteger(ledger.data_generation)||Number(ledger.data_generation)<0)throw new SaasError(409,'MIGRATION_LEDGER_INVALID','A geração não passou na verificação.');return Number(ledger.data_generation);}
function transitionGuard(){return `EXISTS(SELECT 1 FROM migration_ledger WHERE migration_name=? AND account_id=? AND state='preparing' AND run_id=? AND data_generation=? AND ${activeAccountGuard()})`;}
type TransitionOptions = Hooks & { resume?: boolean; now?: string; observability?: ObservationContext };
async function stage(options:TransitionOptions,value:'fenced'|'copied'|'verified'|'rollback-fenced',account:AccountContext){
  await emitObservation(options.observability,{event:'migration',stage:value,outcome:'progress',status:200,durationMs:0},accountIds(account));await options.onStage?.(value);
}
async function migrationProof(db:CloudDatabase,identity:VerifiedIdentity,account:AccountContext,value:number){
  try{return await shadowManifest(db,identity,account,value);}catch(error){
    if(error instanceof SaasError&&error.code==='SHADOW_DIVERGED')throw new SaasError(409,'MIGRATION_DIVERGED','A origem e o destino precisam de reconciliação.');
    throw error;
  }
}
async function validatePersisted(db:CloudDatabase,identity:VerifiedIdentity,account:AccountContext,ledger:Row,actual:ShadowManifest){
  if(ledger.shadow_state==='unverified'){
    if(ledger.manifest!==null||ledger.source_hash!==null||ledger.target_hash!==null)throw new SaasError(409,'MIGRATION_LEDGER_INVALID','Uma prova invalidada não pode conservar um manifesto.');
    return;
  }
  try{
    if(typeof ledger.manifest!=='string'||ledger.manifest.length>4096)throw Error('manifest');
    const stored=JSON.parse(ledger.manifest) as Row;
    if(stored.algorithm==='canonical-shadow-v1'){
      if(canonicalJson(stored)!==canonicalJson(actual)||ledger.source_hash!==actual.legacyHash||ledger.target_hash!==actual.projectedHash)throw Error('proof');
    }else{
      if(stored.algorithm!=='canonical-json-v1'||actual.counts.protocols!==0)throw Error('algorithm');
      const incompatible=await statement(db,"SELECT 1 FROM account_mutations WHERE account_id=? AND hash_version<>'legacy-user-v1' LIMIT 1",account.accountId).first();
      if(incompatible)throw Error('protocol');
      const legacy=await dataManifest(db,'legacy',identity.subject),native=await dataManifest(db,'account',account.accountId);
      if(legacy.hash!==native.hash)throw Error('hash');persistedManifest(ledger,native);
    }
  }catch(error){if(error instanceof SaasError)throw error;throw new SaasError(409,'MIGRATION_LEDGER_INVALID','O manifesto persistido não passou na verificação de integridade.');}
}
async function publishProof(db:CloudDatabase,identity:VerifiedIdentity,account:AccountContext,ledger:Row,manifest:ShadowManifest,state:string,nextState:string,now:string){
  const result=await db.batch([statement(db,`UPDATE migration_ledger SET manifest=?,source_hash=?,target_hash=?,shadow_state='consistent',state=?,updated_at=?
    WHERE migration_name=? AND account_id=? AND legacy_key=? AND run_id=? AND data_generation=? AND state=? AND ${activeAccountGuard()} RETURNING data_generation`,
    canonicalJson(manifest),manifest.legacyHash,manifest.projectedHash,nextState,now,MIGRATION_NAME,account.accountId,shadowLegacyKey(identity),String(ledger.run_id),generation(ledger),state)]);
  if(result.some(row=>!row.success)||result[0]?.results?.length!==1)throw new SaasError(409,'MIGRATION_BUSY','A geração ou autoridade mudou durante a verificação.');
}
export async function migrateLegacy(db:CloudDatabase,identity:VerifiedIdentity,account:AccountContext,confirmation:MigrationConfirmation,options:TransitionOptions={}){
  return observeOperation(options.observability,{event:'migration',stage:'migrate'},accountIds(account),async()=>{
    await boundAccount(db,identity,account);
    if(!confirmation||confirmation.accountId!==account.accountId||!HASH.test(confirmation.manifestHash)||confirmation.backupVerified!==true)throw new SaasError(409,'MIGRATION_CONFIRMATION_REQUIRED','Confirme a conta, o manifesto e o backup restaurado antes de copiar.');
    const before=await readMigrationLedger(db,account.accountId);
    if(before?.state==='verified')return verifyMigration(db,identity,account,options.observability);
    if(before?.state==='rolling_back'||(before?.state==='preparing'&&!options.resume))throw new SaasError(409,'MIGRATION_BUSY','A transição exige retomada explícita.');
    const now=options.now??new Date().toISOString(),runId=crypto.randomUUID(),key=legacyKey(identity);
    await db.batch([
      statement(db,`INSERT INTO migration_ledger(migration_name,legacy_key,account_id,state,run_id,updated_at,shadow_state)
        SELECT ?,?,?,'preparing',?,?,'consistent' WHERE EXISTS(SELECT 1 FROM accounts WHERE id=? AND status='active') ON CONFLICT DO NOTHING`,MIGRATION_NAME,key,account.accountId,runId,now,account.accountId),
      ...(before?[statement(db,`UPDATE migration_ledger SET state='preparing',run_id=?,updated_at=? WHERE migration_name=? AND account_id=? AND legacy_key=? AND run_id=? AND state=? AND ${activeAccountGuard()}`,runId,now,MIGRATION_NAME,account.accountId,key,String(before.run_id),String(before.state))]:[]),
    ]);
    await boundAccount(db,identity,account);
    const acquired=await readMigrationLedger(db,account.accountId);
    if(!acquired||acquired.run_id!==runId||acquired.state!=='preparing'||acquired.legacy_key!==key)throw new SaasError(409,'MIGRATION_BUSY','Outra migração controla a conta.');
    await stage(options,'fenced',account);await boundAccount(db,identity,account);
    const source=await dataManifest(db,'legacy',identity.subject);
    if(source.hash!==confirmation.manifestHash)throw new SaasError(409,'MIGRATION_MANIFEST_CHANGED','A origem mudou desde a confirmação. Execute o preflight novamente.');
    // Prior primary receipts and sidecars are immutable, including after rollback.
    const coverage=await statement(db,`${SHADOW_SCOPE} SELECT CASE WHEN ${receiptCoverageSql(true)} THEN 1 ELSE 0 END AS valid`,account.accountId,identity.subject,key).first<Row>();
    if(coverage?.valid!==1)throw new SaasError(409,'MIGRATION_DIVERGED','Os recibos anteriores não correspondem à origem.');
    if(!before){const occupied=await statement(db,'SELECT 1 FROM account_current WHERE account_id=?',account.accountId).first();if(occupied)throw new SaasError(409,'MIGRATION_TARGET_OCCUPIED','O destino já possui dados.');}
    const condition=transitionGuard(),guards=[MIGRATION_NAME,account.accountId,runId,generation(acquired)];
    const copied=await db.batch([
      ...(['current','history'] as const).map(kind=>statement(db,`DELETE FROM account_${kind} WHERE account_id=? AND ${condition}`,account.accountId,...guards)),
      statement(db,`INSERT INTO account_mutations(account_id,mutation_id,request_hash,revision,updated_at,hash_version)
        SELECT ?,c.mutation_id,c.request_hash,c.revision,c.updated_at,'legacy-user-v1' FROM cloud_mutations c WHERE c.user_id=? AND ${condition}
        AND NOT EXISTS(SELECT 1 FROM account_mutations m WHERE m.account_id=? AND m.mutation_id=c.mutation_id)`,account.accountId,identity.subject,...guards,account.accountId),
      statement(db,`INSERT INTO account_current(account_id,revision,snapshot,updated_at,mutation_id,request_hash)
        SELECT ?,c.revision,c.snapshot,c.updated_at,c.mutation_id,m.request_hash FROM cloud_current c JOIN account_mutations m ON m.account_id=? AND m.mutation_id=c.mutation_id WHERE c.user_id=? AND ${condition}`,account.accountId,account.accountId,identity.subject,...guards),
      statement(db,`INSERT INTO account_history(account_id,revision,snapshot,updated_at,reason)
        SELECT ?,revision,snapshot,updated_at,reason FROM cloud_history WHERE user_id=? AND ${condition}`,account.accountId,identity.subject,...guards),
      statement(db,`UPDATE migration_ledger SET manifest=NULL,source_hash=NULL,target_hash=NULL,shadow_state='unverified',updated_at=? WHERE migration_name=? AND account_id=? AND run_id=? AND data_generation=? AND state='preparing' AND ${activeAccountGuard()}`,now,...guards),
    ]);
    if(copied.some(row=>!row.success))throw new SaasError(503,'MIGRATION_COPY_FAILED','A cópia não foi confirmada.');
    await stage(options,'copied',account);await boundAccount(db,identity,account);
    const sourceAgain=await dataManifest(db,'legacy',identity.subject);
    if(sourceAgain.hash!==source.hash)throw new SaasError(409,'MIGRATION_DIVERGED','A origem mudou durante a cópia.');
    const proof=await migrationProof(db,identity,account,generation(acquired));
    await publishProof(db,identity,account,acquired,proof,'preparing','verified',now);
    await stage(options,'verified',account);
    return{verified:true,accountId:account.accountId,manifest:proof};
  });
}
export async function verifyMigration(db:CloudDatabase,identity:VerifiedIdentity,account:AccountContext,observability:ObservationContext={}){
  return observeOperation(observability,{event:'migration',stage:'verify'},accountIds(account),async()=>{
    await boundAccount(db,identity,account);const ledger=await readMigrationLedger(db,account.accountId);
    if(!ledger||ledger.state!=='verified'||ledger.legacy_key!==legacyKey(identity))throw new SaasError(409,'MIGRATION_NOT_VERIFIED','A transição ainda não foi concluída.');
    const proof=await migrationProof(db,identity,account,generation(ledger));await validatePersisted(db,identity,account,ledger,proof);
    await publishProof(db,identity,account,ledger,proof,'verified','verified',new Date().toISOString());
    return{verified:true,accountId:account.accountId,manifest:proof};
  });
}
export async function rollbackMigration(db:CloudDatabase,identity:VerifiedIdentity,account:AccountContext,
  audit:{operator:string;reason:string;correlationId:string},options:TransitionOptions={}){
  return observeOperation(options.observability,{event:'migration',stage:'rollback'},accountIds(account),async()=>{
    await boundAccount(db,identity,account);
    if(!audit||!/^[a-zA-Z0-9_.:-]{1,80}$/.test(audit.operator)||!/^[A-Z0-9_]{1,80}$/.test(audit.reason)||!UUID.test(audit.correlationId))throw new SaasError(400,'ROLLBACK_AUDIT_REQUIRED','Informe operador técnico, motivo codificado e correlation ID.');
    const before=await readMigrationLedger(db,account.accountId);
    if(before&&before.legacy_key!==legacyKey(identity))throw new SaasError(503,'MIGRATION_BINDING_INVALID','A autoridade da conta não pôde ser validada.');
    if(before?.state==='rolled_back'){
      const proof=await migrationProof(db,identity,account,generation(before));await validatePersisted(db,identity,account,before,proof);
      return{rolledBack:true,accountId:account.accountId};
    }
    if(!before||(before.state!=='verified'&&!(before.state==='rolling_back'&&options.resume)))throw new SaasError(409,'ROLLBACK_BLOCKED','A conta não permite rollback neste estado.');
    const beforeGeneration=generation(before);
    // An unsupported rollback must not replace valid v2 authority. This preflight publishes nothing.
    if(before.state==='verified'){
      const preflight=await migrationProof(db,identity,account,beforeGeneration);
      await validatePersisted(db,identity,account,before,preflight);
    }
    const runId=crypto.randomUUID(),now=options.now??new Date().toISOString();
    const fenced=await db.batch([statement(db,`UPDATE migration_ledger SET state='rolling_back',run_id=?,updated_at=?,rollback_audit=?
      WHERE migration_name=? AND account_id=? AND legacy_key=? AND run_id=? AND data_generation=? AND state=? AND ${activeAccountGuard()}
      AND EXISTS(SELECT 1 FROM auth_identities i WHERE i.id=? AND i.account_id=migration_ledger.account_id AND i.provider=? AND i.subject=?) RETURNING run_id`,
      runId,now,canonicalJson(audit),MIGRATION_NAME,account.accountId,legacyKey(identity),String(before.run_id),beforeGeneration,String(before.state),account.identityId,identity.provider,identity.subject)]);
    if(fenced.some(row=>!row.success))throw new SaasError(503,'STORAGE_UNAVAILABLE','O armazenamento não confirmou a transição.');
    if(fenced[0]?.results?.length!==1||fenced[0].results[0].run_id!==runId)throw new SaasError(409,'MIGRATION_BUSY','Outra transição controla a conta.');
    await boundAccount(db,identity,account);const acquired=await readMigrationLedger(db,account.accountId);
    if(!acquired||acquired.run_id!==runId||acquired.state!=='rolling_back'||acquired.legacy_key!==legacyKey(identity)||generation(acquired)!==beforeGeneration)throw new SaasError(409,'MIGRATION_BUSY','Outra transição controla a conta.');
    await stage(options,'rollback-fenced',account);await boundAccount(db,identity,account);
    const proof=await migrationProof(db,identity,account,generation(acquired));await validatePersisted(db,identity,account,acquired,proof);
    await publishProof(db,identity,account,acquired,proof,'rolling_back','rolled_back',now);
    return{rolledBack:true,accountId:account.accountId};
  });
}

/** Bootstrap only a provably empty account. Existing legacy data always requires explicit confirmation. */
export async function ensureEmptyAuthority(db: CloudDatabase, identity: VerifiedIdentity, account: AccountContext) {
  await boundAccount(db, identity, account);
  const before = await readMigrationLedger(db, account.accountId);
  if (before) {
    if (before.legacy_key !== legacyKey(identity)) throw new SaasError(503, 'MIGRATION_BINDING_INVALID', 'A autoridade da conta não pôde ser validada.');
    if (before.state === 'verified') return;
    if (before.state === 'preparing' || before.state === 'rolling_back') throw new SaasError(503, 'MIGRATION_BUSY', 'A transição da conta está em andamento. Preserve sua cópia local.');
    throw new SaasError(409, 'MIGRATION_CONFIRMATION_REQUIRED', 'Confirme a migração ou a retomada da conta antes de continuar.');
  }
  const manifest = await emptyManifest();
  const runId = crypto.randomUUID(), now = new Date().toISOString();
  const emptyGuard = `NOT EXISTS (SELECT 1 FROM cloud_current WHERE user_id=?)
    AND NOT EXISTS (SELECT 1 FROM cloud_history WHERE user_id=?)
    AND NOT EXISTS (SELECT 1 FROM cloud_mutations WHERE user_id=?)
    AND NOT EXISTS (SELECT 1 FROM account_current WHERE account_id=?)
    AND NOT EXISTS (SELECT 1 FROM account_history WHERE account_id=?)
    AND NOT EXISTS (SELECT 1 FROM account_mutations WHERE account_id=?)`;
  const guards = [identity.subject, identity.subject, identity.subject, account.accountId, account.accountId, account.accountId];
  await db.batch([
    statement(db, `INSERT INTO migration_ledger (migration_name,legacy_key,account_id,state,run_id,manifest,source_hash,target_hash,updated_at,shadow_state)
      SELECT ?,?,?,'preparing',?,?,?,?,?,'consistent' WHERE ${emptyGuard} AND EXISTS (SELECT 1 FROM accounts WHERE id=? AND status='active') ON CONFLICT DO NOTHING`,
    MIGRATION_NAME, legacyKey(identity), account.accountId, runId, canonicalJson(manifest), manifest.hash, manifest.hash, now, ...guards, account.accountId),
    statement(db, `UPDATE migration_ledger SET state='verified' WHERE migration_name=? AND account_id=? AND run_id=? AND state='preparing' AND ${emptyGuard} AND ${activeAccountGuard()}`,
      MIGRATION_NAME, account.accountId, runId, ...guards),
  ]);
  await boundAccount(db, identity, account);
  const completed = await readMigrationLedger(db, account.accountId);
  if (!completed || completed.state !== 'verified' || completed.legacy_key !== legacyKey(identity)) throw new SaasError(409, 'MIGRATION_CONFIRMATION_REQUIRED', 'A conta possui dados ou uma transição pendente. Confirme a migração antes de continuar.');
}
