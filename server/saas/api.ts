import { ensureEmptyAuthority } from './migration.ts';
import { resolveAccount, validateIdentity } from './identity.ts';
import { readSaasFlags } from './flags.ts';
import type { SaasFlags } from './flags.ts';
import { readFinanceHistory, readFinanceSnapshot, restoreFinanceSnapshot, saveFinanceSnapshot, validateFinanceMutation, SNAPSHOT_MAX_BYTES } from './finance.ts';
import { enforceRateLimit, RateLimitError } from './rate-limit.ts';
import type { RateCategory, RateLimiter } from './rate-limit.ts';
import { correlationId, emitApiEvent, emitObservation } from './observability.ts';
import type { ApiEvent, ApiTelemetry, ObservationContext } from './observability.ts';
import { SaasError } from './types.ts';
import type { CloudDatabase, IdentityProvider, Row } from './types.ts';

export type SaasApiContext = {
  db?: CloudDatabase | null;
  identityProvider?: IdentityProvider;
  flags?: SaasFlags;
  /** Optional factory defers runtime config errors into the sanitized API envelope. */
  configuration?: () => { flags: SaasFlags; limiter: RateLimiter };
  limiter?: RateLimiter;
  trustedIp?: string;
  allowProvision?: boolean;
  now?: () => string;
  clock?: () => number;
  telemetry?: ApiTelemetry;
  observability?: ObservationContext;
  /** Server-selected compatibility protocol; never accepted from request fields. */
  protocol?: 'account-v1' | 'legacy-user-v1';
};
const ROUTES: Record<string, { name: ApiEvent['route']; methods: string[]; category: RateCategory }> = {
  '/api/v1/account': { name: 'account', methods: ['GET'], category: 'read' },
  '/api/v1/finance/snapshot': { name: 'snapshot', methods: ['GET', 'PUT'], category: 'read' },
  '/api/v1/finance/history': { name: 'history', methods: ['GET'], category: 'read' },
  '/api/v1/finance/restore': { name: 'restore', methods: ['POST'], category: 'restore' },
  '/api/v1/health': { name: 'health', methods: ['GET'], category: 'health' },
};
const OWNERSHIP_HEADER = /^(?:x-)?(?:account[-_]?id|expected[-_]?account[-_]?id|user[-_]?id)$/i;

/** Stream accumulation is bounded even when Content-Length is absent or dishonest. */
export async function readSaasBody(request: Request): Promise<Row> {
  if (request.headers.get('X-Finance-App') !== '1') throw new SaasError(403, 'CSRF_INVALID', 'A requisição precisa ser enviada pelo Fôlego.');
  const origin = request.headers.get('Origin');
  if (origin !== new URL(request.url).origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new SaasError(403, 'ORIGIN_FORBIDDEN', 'A origem da requisição não é autorizada.');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) throw new SaasError(415, 'CONTENT_TYPE_INVALID', 'Envie a operação em formato JSON.');
  const length = request.headers.get('Content-Length');
  if (length !== null && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)))) throw new SaasError(400, 'INVALID_LENGTH', 'O tamanho informado é inválido.');
  if (length !== null && Number(length) > SNAPSHOT_MAX_BYTES) throw new SaasError(413, 'PAYLOAD_TOO_LARGE', 'O backup excede o limite de 1 MiB.');
  if (!request.body) throw new SaasError(400, 'INVALID_BODY', 'A operação está vazia.');
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > SNAPSHOT_MAX_BYTES) { await reader.cancel(); throw new SaasError(413, 'PAYLOAD_TOO_LARGE', 'O backup excede o limite de 1 MiB.'); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('body');
    return body as Row;
  } catch { throw new SaasError(400, 'INVALID_BODY', 'Os dados enviados são inválidos.'); }
}

/** Caller supplies only server capabilities. No principal is inferred from browser headers. */
export async function handleSaasRequest(request: Request, context: SaasApiContext): Promise<Response> {
  const started = context.clock?.() ?? Date.now(), id = correlationId(request), route = ROUTES[new URL(request.url).pathname];
  let code: string | undefined;
  const observation={...context.observability,correlationId:id};
  let ids: {accountId?:string;identityId?:string}={};
  const respond = async (status: number, data: unknown, extra: Record<string, string> = {}) => {
    emitApiEvent(context.telemetry, { correlationId: id, route: route?.name ?? 'unknown', status,
      durationMs: (context.clock?.() ?? Date.now()) - started, ...(code ? { code } : {}), version: 'saas-01' });
    await emitObservation(observation,{event:'http',stage:'http',outcome:status>=400?'failed':'completed',route:route?.name??'unknown',status,durationMs:(context.clock?.()??Date.now())-started,...(code?{code}:{})},ids);
    return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', 'Vary': 'Cookie',
      'X-Correlation-Id': id, 'X-Content-Type-Options': 'nosniff', ...extra } });
  };
  try {
    if (!route) throw new SaasError(404, 'RESOURCE_NOT_FOUND', 'O recurso não está disponível.');
    if (!route.methods.includes(request.method)) {
      code = 'METHOD_NOT_ALLOWED'; return respond(405, { error: { code, message: 'Operação não permitida.', correlationId: id } }, { Allow: route.methods.join(', ') });
    }
    if (new URL(request.url).search || [...request.headers.keys()].some(key => OWNERSHIP_HEADER.test(key))) throw new SaasError(400, 'OWNERSHIP_SELECTOR_FORBIDDEN', 'A requisição contém campos não permitidos.');
    const configuration = context.configuration?.();
    const supplied = configuration?.flags ?? context.flags;
    const flags = readSaasFlags(supplied ? { FOLEGO_SAAS_V2_READ_ENABLED: supplied.readEnabled, FOLEGO_SAAS_V2_WRITE_ENABLED: supplied.writeEnabled, FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED: supplied.shadowWriteEnabled } : {});
    const limiter = configuration?.limiter ?? context.limiter;
    await enforceRateLimit(limiter, { category: route.name === 'health' ? 'health' : 'admission', nowMs: context.clock?.() ?? Date.now() });
    if (route.name !== 'health' && context.trustedIp) {
      await enforceRateLimit(limiter, { category: 'auth', trustedIp: context.trustedIp, nowMs: context.clock?.() ?? Date.now() });
    }
    if (!flags.readEnabled) throw new SaasError(503, 'SAAS_DISABLED', 'A fundação está indisponível. Preserve sua cópia local.');
    if (!context.db) throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'A nuvem está indisponível. Preserve sua cópia local.');
    if (route.name === 'health') {
      const found = await context.db.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN
        ('accounts','auth_identities','account_current','account_history','account_mutations','migration_ledger','rate_limit_buckets','account_mutation_protocols')`).first<{ n: number }>();
      if (found?.n !== 8) throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'A fundação está indisponível.');
      return respond(200, { ready: true });
    }
    if (!context.identityProvider) throw new SaasError(503, 'IDENTITY_UNAVAILABLE', 'A identidade está indisponível.');
    let identity;
    try { identity = await context.identityProvider.verify(request); }
    catch { throw new SaasError(503, 'IDENTITY_UNAVAILABLE', 'A identidade está indisponível. Preserve sua cópia local.'); }
    const verified = validateIdentity(identity);
    // Resolve/provision only after the verified identity has passed its own authentication quota.
    await enforceRateLimit(limiter, { category: 'auth', provider: verified.provider, subject: verified.subject,
      nowMs: context.clock?.() ?? Date.now() });
    const account = await resolveAccount(context.db, verified, { allowProvision: context.allowProvision === true, now: context.now?.(), observability: observation });
    ids={accountId:account.accountId,identityId:account.identityId};
    const category = route.name === 'restore' ? 'restore' : request.method === 'PUT' ? 'mutation' : 'read';
    await enforceRateLimit(limiter, { category, trustedIp: context.trustedIp, provider: verified.provider, subject: verified.subject,
      accountId: account.accountId, nowMs: context.clock?.() ?? Date.now() });
    if (route.name === 'account') return respond(200, { accountId: account.accountId, status: account.status, locale: account.locale, currency: account.currency,
      timezone: account.timezone, identity: { provider: account.provider, emailVerified: account.emailVerified } });
    if (request.method !== 'GET' && !flags.writeEnabled) throw new SaasError(503, 'SAAS_WRITE_DISABLED', 'A escrita está indisponível. Preserve sua cópia local.');
    const scope = { db: context.db, identity: verified, account, now: context.now?.(), protocol: context.protocol, shadowWriteEnabled:flags.shadowWriteEnabled, observability:observation };
    const body = request.method === 'GET' ? undefined : await readSaasBody(request);
    if (body) validateFinanceMutation(scope, body, route.name === 'restore' ? 'restore' : 'save');
    await ensureEmptyAuthority(context.db, verified, account);
    if (!body) return respond(200, route.name === 'history' ? await readFinanceHistory(scope) : await readFinanceSnapshot(scope));
    return respond(200, route.name === 'restore' ? await restoreFinanceSnapshot(scope, body) : await saveFinanceSnapshot(scope, body));
  } catch (error) {
    const known = error instanceof SaasError ? error : new SaasError(503, 'STORAGE_UNAVAILABLE', 'A nuvem não concluiu a operação. Preserve sua cópia local.');
    code = known.code;
    return respond(known.status, { error: { code, message: known.message, correlationId: id } }, error instanceof RateLimitError ? { 'Retry-After': String(error.retryAfterSeconds) } : {});
  }
}

/** Compatibility boundary preserves the legacy response while sharing the account repository. */
export async function handleLegacySaasRequest(request: Request, context: SaasApiContext, userId: string): Promise<Response | null> {
  const { findAccount } = await import('./identity.ts');
  const { migrationAuthority } = await import('./migration.ts');
  const id = correlationId(request);
  const legacyResponse = (status: number, data: unknown, extra: Record<string, string> = {}) => Response.json(data, { status, headers: {
    'Cache-Control': 'no-store', 'Vary': 'Cookie', 'X-Correlation-Id': id, 'X-Content-Type-Options': 'nosniff', ...extra,
  } });
  try {
    if (!context.db) return null;
    const account = await findAccount(context.db, { provider: 'chatgpt-sites', subject: userId });
    if (!account) return null;
    const ownRevision = async () => {
      // Ownership was resolved above from the session, never the expected identity.
      const row = await context.db!.prepare('SELECT revision FROM account_current WHERE account_id = ?').bind(account.accountId).first<{ revision: number }>();
      return row && Number.isSafeInteger(row.revision) && row.revision > 0 ? row.revision : 0;
    };
    const authority = await migrationAuthority(context.db, account.accountId, userId);
    if (authority === 'legacy') return null;
    if (authority === 'blocked') throw new SaasError(503, 'MIGRATION_BUSY', 'A transição da conta está em andamento. Preserve sua cópia local.');
    const configuration = context.configuration?.();
    const flags = configuration?.flags ?? context.flags;
    if (!flags?.readEnabled) throw new SaasError(503, 'SAAS_DISABLED', 'A conta precisa de reconciliação antes de retornar ao legado.');
    const original = new URL(request.url), url = new URL(request.url);
    url.pathname = original.pathname.replace('/api/cloud/', '/api/v1/finance/');
    let body: Row | undefined;
    if (request.method === 'PUT' || request.method === 'POST') {
      body = await readSaasBody(request);
      const allowed = request.method === 'PUT' ? ['expectedUserId', 'baseRevision', 'mutationId', 'snapshot', 'reason'] : ['expectedUserId', 'baseRevision', 'mutationId', 'restoreRevision'];
      if (Object.keys(body).some(key => !allowed.includes(key))) throw new SaasError(400, 'INVALID_FIELDS', 'A requisição contém campos não permitidos.');
      if (typeof body.expectedUserId !== 'string' || !body.expectedUserId.trim() || body.expectedUserId.length > 256) throw new SaasError(400, 'INVALID_IDENTITY_PRECONDITION', 'Confirme a conta associada à versão carregada.');
      if (body.expectedUserId !== userId) return legacyResponse(409, { message: 'A conta autenticada mudou. Preserve sua cópia local.', revision: await ownRevision() });
      delete body.expectedUserId;
      body = { ...body, expectedAccountId: account.accountId };
    }
    const forwarded = new Request(url, { method: request.method, headers: request.headers,
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await handleSaasRequest(forwarded, { ...context, configuration: configuration ? () => configuration : undefined, identityProvider: { verify: async () => ({ provider: 'chatgpt-sites', subject: userId }) }, protocol: 'legacy-user-v1' });
    const data = await result.json() as Row;
    if (result.status !== 200) {
      const error = data.error as Row;
      return legacyResponse(result.status, { message: String(error.message), ...(result.status === 409 ? { revision: await ownRevision() } : {}) }, Object.fromEntries(['Retry-After', 'Allow'].flatMap(key => { const value = result.headers.get(key); return value ? [[key, value]] : []; })));
    }
    if ('accountId' in data) { delete data.accountId; return legacyResponse(200, { userId, ...data }); }
    return legacyResponse(200, data);
  } catch (error) {
    return legacyResponse(error instanceof SaasError ? error.status : 503, { message: error instanceof SaasError ? error.message : 'A nuvem não concluiu a operação. Preserve sua cópia local.' });
  }
}
