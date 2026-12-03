import { handleLegacySaasRequest } from './saas/api.ts';
import type { SaasApiContext } from './saas/api.ts';
import { validateState } from '../src/core.ts';
import type { State } from '../src/core.ts';

export const CLOUD_MAX_BYTES = 1024 * 1024;
type SqlValue = string | number | null;
type Row = Record<string, unknown>;
export type CloudResult = { results?: Row[]; success: boolean; meta?: Record<string, unknown> };
export interface CloudStatement {
  bind(...values: SqlValue[]): CloudStatement;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[]; success: boolean }>;
}
export interface CloudDatabase {
  prepare(sql: string): CloudStatement;
  batch(statements: CloudStatement[]): Promise<CloudResult[]>;
}
export type CloudContext = {
  /** Only the server's Sites getChatGPTUser result may populate this field. */
  userId?: string | null;
  db?: CloudDatabase | null;
  now?: () => string;
  /** Server runtime configuration for the temporary v2 compatibility adapter. */
  saas?: SaasApiContext;
};
export type CloudSnapshot = { userId: string; revision: number; snapshot: State | null; updatedAt: string | null };
type Reason = 'save' | 'migration' | 'import' | 'restore';
const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

class CloudError extends Error {
  status: number;
  revision?: number;
  constructor(status: number, message: string, revision?: number) { super(message); this.status = status; this.revision = revision; }
}
function response(status: number, data: unknown): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Cookie' } });
}
function revision(value: unknown, positive = false): number {
  if (!Number.isSafeInteger(value) || (value as number) < (positive ? 1 : 0) || (value as number) >= Number.MAX_SAFE_INTEGER) {
    throw new CloudError(400, 'Informe uma revisão válida.');
  }
  return value as number;
}
function requireUser(context: CloudContext): string {
  if (typeof context.userId !== 'string' || !context.userId.trim() || context.userId.length > 256) {
    throw new CloudError(401, 'Entre com sua conta ChatGPT para acessar a nuvem pessoal.');
  }
  return context.userId;
}
function requireDb(context: CloudContext): CloudDatabase {
  if (!context.db) throw new CloudError(503, 'A nuvem está indisponível. Seus dados locais foram preservados.');
  return context.db;
}
function parseStored(value: unknown): State {
  try {
    if (typeof value !== 'string' || new TextEncoder().encode(value).length > CLOUD_MAX_BYTES) throw new Error('Invalid size');
    return validateState(JSON.parse(value));
  } catch { throw new CloudError(503, 'A versão na nuvem não pôde ser validada. Preserve sua cópia local.'); }
}
function snapshotResult(userId: string, row: Row | null): CloudSnapshot {
  if (!row) return { userId, revision: 0, snapshot: null, updatedAt: null };
  return { userId, revision: revision(row.revision, true), snapshot: parseStored(row.snapshot), updatedAt: String(row.updated_at) };
}
function validateMutationBody(body: Row, allowed: string[]) {
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new CloudError(400, 'A requisição contém campos não permitidos.');
  if (typeof body.mutationId !== 'string' || !UUID.test(body.mutationId)) throw new CloudError(400, 'Informe um identificador de operação UUID válido.');
  return { baseRevision: revision(body.baseRevision), mutationId: body.mutationId };
}
async function requireExpectedUser(body: Row, userId: string, db: CloudDatabase) {
  if (typeof body.expectedUserId !== 'string' || !body.expectedUserId.trim() || body.expectedUserId.length > 256) {
    throw new CloudError(400, 'Confirme a conta associada à versão carregada antes de salvar.');
  }
  // This is a precondition, never an authentication source. The owner still
  // comes exclusively from the server's Sites identity.
  if (body.expectedUserId !== userId) {
    const current = await db.prepare('SELECT revision FROM cloud_current WHERE user_id = ?').bind(userId).first<Row>();
    throw new CloudError(409, 'A conta autenticada mudou. Preserve os dados locais e recarregue a conta correta.', current ? revision(current.revision, true) : 0);
  }
}
async function readBody(request: Request): Promise<Row> {
  if (request.headers.get('X-Finance-App') !== '1') throw new CloudError(403, 'A requisição precisa ser enviada pelo Fôlego.');
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) throw new CloudError(415, 'Envie a operação em formato JSON.');
  const origin = request.headers.get('Origin');
  if ((origin !== null && origin !== new URL(request.url).origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    throw new CloudError(403, 'A origem da requisição não é autorizada.');
  }
  const length = request.headers.get('Content-Length');
  if (length && Number(length) > CLOUD_MAX_BYTES) throw new CloudError(413, 'O backup excede o limite de 1 MiB por operação.');
  if (!request.body) throw new CloudError(400, 'A operação está vazia.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > CLOUD_MAX_BYTES) {
        await reader.cancel();
        throw new CloudError(413, 'O backup excede o limite de 1 MiB por operação.');
      }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try {
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid body');
    return body as Row;
  } catch { throw new CloudError(400, 'Os dados enviados são inválidos.'); }
}
async function sha256(data: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Each statement is conditional; D1 batch runs all statements in one transaction. */
async function writeSnapshot(db: CloudDatabase, userId: string, baseRevision: number, mutationId: string,
  requestHash: string, state: State, reason: Reason, updatedAt: string, guarded = false): Promise<CloudSnapshot> {
  const json = JSON.stringify(state);
  const nextRevision = baseRevision + 1;
  const statement = (sql: string, ...values: SqlValue[]) => {
    if (guarded && /^(INSERT|UPDATE|DELETE)/.test(sql)) {
      // All legacy writers honor the migration fence inside their CAS transaction.
      const fence = ` AND NOT EXISTS (SELECT 1 FROM migration_ledger l WHERE l.migration_name = ? AND l.legacy_key = ? AND (l.state <> 'rolled_back'
        OR NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id=l.account_id AND a.status='active')
        OR NOT EXISTS (SELECT 1 FROM auth_identities i WHERE i.account_id=l.account_id AND i.provider='chatgpt-sites' AND i.subject=?)))
        AND NOT EXISTS (SELECT 1 FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider='chatgpt-sites' AND i.subject=? AND a.status<>'active')`;
      sql = sql.includes('ON CONFLICT') ? sql.replace(/\s+ON CONFLICT/, `${fence} ON CONFLICT`) : sql + fence;
      values.push('saas-account-identity-v1', JSON.stringify(['chatgpt-sites', userId]),userId,userId);
    }
    return db.prepare(sql).bind(...values);
  };
  const result = await db.batch([
    statement(`INSERT INTO cloud_current (user_id, revision, snapshot, updated_at, mutation_id, request_hash)
      SELECT ?,1,?,?,?,? WHERE ?=0 AND NOT EXISTS(SELECT 1 FROM cloud_current WHERE user_id=?)
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`,userId,json,updatedAt,mutationId,requestHash,baseRevision,userId,userId,mutationId),
    statement(`UPDATE cloud_current SET revision=revision+1,snapshot=?,updated_at=?,mutation_id=?,request_hash=? WHERE user_id=? AND revision=?
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`,json,updatedAt,mutationId,requestHash,userId,baseRevision,userId,mutationId),
    ...(guarded ? [statement(`UPDATE migration_ledger SET data_generation=data_generation+1,shadow_state='unverified',manifest=NULL,source_hash=NULL,target_hash=NULL,updated_at=?
      WHERE migration_name='saas-account-identity-v1' AND legacy_key=? AND state='rolled_back'
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)
      AND EXISTS(SELECT 1 FROM cloud_current WHERE user_id=? AND revision=? AND mutation_id=? AND request_hash=? AND updated_at=?)`,
      updatedAt,JSON.stringify(['chatgpt-sites',userId]),userId,mutationId,userId,nextRevision,mutationId,requestHash,updatedAt)] : []),
    statement(`INSERT INTO cloud_history(user_id,revision,snapshot,updated_at,reason)
      SELECT user_id,revision,snapshot,updated_at,? FROM cloud_current WHERE user_id=? AND mutation_id=? AND request_hash=? AND revision=? AND updated_at=?
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`,reason,userId,mutationId,requestHash,nextRevision,updatedAt,userId,mutationId),
    statement(`DELETE FROM cloud_history WHERE user_id=? AND revision NOT IN(SELECT revision FROM cloud_history WHERE user_id=? ORDER BY revision DESC LIMIT 50)
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)
      AND EXISTS(SELECT 1 FROM cloud_current WHERE user_id=? AND mutation_id=? AND request_hash=? AND revision=? AND updated_at=?)`,userId,userId,userId,mutationId,userId,mutationId,requestHash,nextRevision,updatedAt),
    statement(`INSERT INTO cloud_mutations(user_id,mutation_id,request_hash,revision,updated_at)
      SELECT user_id,mutation_id,request_hash,revision,updated_at FROM cloud_current WHERE user_id=? AND mutation_id=? AND request_hash=? AND revision=? AND updated_at=?
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`,userId,mutationId,requestHash,nextRevision,updatedAt,userId,mutationId),
    ...(guarded?[legacyAuthorityStatement(db,userId)]:[]),
    statement('SELECT * FROM cloud_mutations WHERE user_id=? AND mutation_id=?',userId,mutationId),
    statement('SELECT * FROM cloud_current WHERE user_id=?',userId),
    statement('SELECT * FROM cloud_history WHERE user_id=? AND revision=(SELECT revision FROM cloud_mutations WHERE user_id=? AND mutation_id=?)',userId,userId,mutationId),
  ]);
  if (result.some(row => row.success === false)) throw new CloudError(503, 'A nuvem não confirmou a gravação. Preserve sua cópia local e tente novamente.');
  const offset=guarded?7:5;
  const receipt=result[offset]?.results?.[0];
  const current=result[offset+1]?.results?.[0];
  const accepted=result[offset+2]?.results?.[0];
  const currentRevision = current ? revision(current.revision, true) : 0;
  if(guarded)await requireLegacyAuthority(db,userId);
  if (!receipt) throw new CloudError(409, 'A nuvem mudou em outro dispositivo. Revise as duas versões antes de salvar.', currentRevision);
  if (receipt.request_hash !== requestHash) throw new CloudError(409, 'Este identificador de operação já foi usado com outros dados.', currentRevision);
  if (!accepted) throw new CloudError(409, 'A operação já foi aceita, mas sua versão saiu do histórico. Atualize os dados da nuvem.', currentRevision);
  return snapshotResult(userId, accepted);
}

function legacyAuthorityStatement(db:CloudDatabase,userId:string){
  return db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM migration_ledger l WHERE l.migration_name='saas-account-identity-v1' AND l.legacy_key=?
      AND (l.state<>'rolled_back' OR NOT EXISTS(SELECT 1 FROM accounts a WHERE a.id=l.account_id AND a.status='active')
      OR NOT EXISTS(SELECT 1 FROM auth_identities i WHERE i.account_id=l.account_id AND i.provider='chatgpt-sites' AND i.subject=?)))
      AND NOT EXISTS(SELECT 1 FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider='chatgpt-sites' AND i.subject=? AND a.status<>'active')
      THEN 1 ELSE json('saas-legacy-authority-lost') END AS valid`).bind(JSON.stringify(['chatgpt-sites',userId]),userId,userId);
}
async function legacyRead(db:CloudDatabase,userId:string,query:CloudStatement):Promise<Row[]>{
  const result=await db.batch([legacyAuthorityStatement(db,userId),query]);
  if(result.some(row=>!row.success))throw new CloudError(503,'A leitura não foi confirmada.');
  return result[1]?.results??[];
}
async function requireLegacyAuthority(db:CloudDatabase,userId:string){
  const blocked=await db.prepare(`SELECT 1 AS blocked WHERE EXISTS(SELECT 1 FROM migration_ledger l
    WHERE l.migration_name='saas-account-identity-v1' AND l.legacy_key=? AND (l.state<>'rolled_back'
      OR NOT EXISTS(SELECT 1 FROM accounts a WHERE a.id=l.account_id AND a.status='active')
      OR NOT EXISTS(SELECT 1 FROM auth_identities i WHERE i.account_id=l.account_id AND i.provider='chatgpt-sites' AND i.subject=?)))
    OR EXISTS(SELECT 1 FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider='chatgpt-sites' AND i.subject=? AND a.status<>'active')`)
    .bind(JSON.stringify(['chatgpt-sites',userId]),userId,userId).first();
  if(blocked)throw new CloudError(503,'A autoridade da conta mudou. Preserve sua cópia local.');
}

export async function handleCloudRequest(request: Request, context: CloudContext): Promise<Response> {
  try {
    const path = new URL(request.url).pathname;
    if (path === '/api/cloud/health' && request.method === 'GET') {
      const db = requireDb(context);
      const found = await db.prepare("SELECT COUNT(*) AS tables FROM sqlite_master WHERE type = 'table' AND name IN ('cloud_current','cloud_history','cloud_mutations')").first<{ tables: number }>();
      if (found?.tables !== 3) throw new CloudError(503, 'O armazenamento da nuvem ainda não foi preparado.');
      return response(200, { ready: true, storage: 'd1', tables: 3, schemaVersion: 1 });
    }
    const userId = requireUser(context);
    const db = requireDb(context);
    const hasSaas = await db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'migration_ledger'").first();
    if (hasSaas) {
      const adapted = await handleLegacySaasRequest(request, context.saas ?? { db }, userId);
      if (adapted) return adapted;
    }
    if (path === '/api/cloud/snapshot' && request.method === 'GET') {
      const query=db.prepare('SELECT * FROM cloud_current WHERE user_id = ?').bind(userId);
      const stored=hasSaas?(await legacyRead(db,userId,query))[0]??null:await query.first<Row>();
      return response(200, snapshotResult(userId, stored));
    }
    if (path === '/api/cloud/history' && request.method === 'GET') {
      // Keep snapshots in SQLite here: fetching 50 * 1 MiB into a 128 MiB Worker
      // could exceed its memory budget. Snapshot reads/restores still validate
      // the entire domain; this endpoint exposes only recovery metadata.
      const fields = ['transactions', 'debts', 'goals', 'connections'] as const;
      const arrayTypes = fields.map(field => `json_type(snapshot, '$.${field}') = 'array'`).join(' AND ');
      const arrayCounts = fields.map(field => `CASE WHEN json_valid(snapshot) THEN json_array_length(snapshot, '$.${field}') END AS ${field}`).join(', ');
      const query = db.prepare(`SELECT revision, updated_at, reason,
        CASE WHEN json_valid(snapshot) THEN (json_extract(snapshot, '$.version') = 1 AND ${arrayTypes}) ELSE 0 END AS valid,
        ${arrayCounts} FROM cloud_history WHERE user_id = ? ORDER BY revision DESC LIMIT 50`).bind(userId);
      const rows=hasSaas?await legacyRead(db,userId,query):(await query.all<Row>()).results;
      return response(200, { history: rows.map(row => {
        if (row.valid !== 1 || !['save', 'migration', 'import', 'restore'].includes(String(row.reason))
          || fields.some(field => !Number.isSafeInteger(row[field]) || (row[field] as number) < 0 || (row[field] as number) > 100_000)) {
          throw new CloudError(503, 'O histórico na nuvem não pôde ser validado. Preserve sua cópia local.');
        }
        return { revision: revision(row.revision, true), updatedAt: String(row.updated_at), reason: String(row.reason),
          counts: { transactions: row.transactions, debts: row.debts, goals: row.goals, connections: row.connections } };
      }) });
    }
    if (path === '/api/cloud/snapshot' && request.method === 'PUT') {
      const body = await readBody(request);
      const { baseRevision, mutationId } = validateMutationBody(body, ['baseRevision', 'mutationId', 'snapshot', 'reason', 'expectedUserId']);
      await requireExpectedUser(body, userId, db);
      const reason = body.reason ?? 'save';
      if (reason !== 'save' && reason !== 'migration' && reason !== 'import') throw new CloudError(400, 'O motivo de salvamento é inválido.');
      let state: State;
      try { state = validateState(body.snapshot); } catch { throw new CloudError(400, 'O backup financeiro é inválido. Nenhum dado foi alterado.'); }
      const hash = await sha256({ kind: 'save', expectedUserId: body.expectedUserId, baseRevision, snapshot: body.snapshot, reason });
      return response(200, await writeSnapshot(db, userId, baseRevision, mutationId, hash, state, reason, context.now?.() ?? new Date().toISOString(), Boolean(hasSaas)));
    }
    if (path === '/api/cloud/restore' && request.method === 'POST') {
      const body = await readBody(request);
      const { baseRevision, mutationId } = validateMutationBody(body, ['baseRevision', 'mutationId', 'restoreRevision', 'expectedUserId']);
      await requireExpectedUser(body, userId, db);
      const restoreRevision = revision(body.restoreRevision, true);
      const hash = await sha256({ kind: 'restore', expectedUserId: body.expectedUserId, baseRevision, restoreRevision });
      const receipt = await db.prepare('SELECT * FROM cloud_mutations WHERE user_id = ? AND mutation_id = ?').bind(userId, mutationId).first<Row>();
      if (receipt) {
        const current = await db.prepare('SELECT revision FROM cloud_current WHERE user_id = ?').bind(userId).first<Row>();
        const currentRevision = current ? revision(current.revision, true) : 0;
        if (receipt.request_hash !== hash) throw new CloudError(409, 'Este identificador de operação já foi usado com outros dados.', currentRevision);
        const accepted = await db.prepare('SELECT * FROM cloud_history WHERE user_id = ? AND revision = ?').bind(userId, revision(receipt.revision, true)).first<Row>();
        if (!accepted) throw new CloudError(409, 'A operação já foi aceita, mas sua versão saiu do histórico. Atualize os dados da nuvem.', currentRevision);
        if(hasSaas)await requireLegacyAuthority(db,userId);
        return response(200, snapshotResult(userId, accepted));
      }
      const historical = await db.prepare('SELECT * FROM cloud_history WHERE user_id = ? AND revision = ?').bind(userId, restoreRevision).first<Row>();
      if (!historical) throw new CloudError(404, 'Esta versão não está disponível no histórico de 50 revisões.');
      return response(200, await writeSnapshot(db, userId, baseRevision, mutationId, hash, parseStored(historical.snapshot), 'restore', context.now?.() ?? new Date().toISOString(), Boolean(hasSaas)));
    }
    throw new CloudError(405, 'Operação não permitida.');
  } catch (error) {
    if (error instanceof CloudError) return response(error.status, { message: error.message, ...(error.revision !== undefined ? { revision: error.revision } : {}) });
    return response(503, { message: 'A nuvem não concluiu a operação. Seus dados locais foram preservados.' });
  }
}
