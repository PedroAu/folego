import { validateIdentity } from './identity.ts';
import { readSaasFlags } from './flags.ts';
import type { SaasFlags } from './flags.ts';
import { D1RateLimiter, enforceRateLimit, RateLimitError, readRatePolicy } from './rate-limit.ts';
import type { RateLimiter } from './rate-limit.ts';
import { canonicalJson, statement } from './storage.ts';
import { correlationId, emitObservation, observationCode } from './observability.ts';
import type { InternalIds, ObservationContext } from './observability.ts';
import { MIGRATION_NAME, SaasError, UUID } from './types.ts';
import type { AccountContext, CloudDatabase, IdentityProvider, Row, VerifiedIdentity } from './types.ts';

export type FinanceApi = 'legacy' | 'v1' | 'unavailable';
export type FinanceSelection = {
  financeApi: FinanceApi;
  account?: AccountContext;
  /** Internal authority fence; ordinary financial writes may change data_generation without replacing this fence. */
  authority: { schema: 'absent' | 'complete'; state: 'absent' | 'preparing' | 'verified' | 'rolling_back' | 'rolled_back'; runId: string | null };
};
const TABLES = ['accounts', 'auth_identities', 'account_current', 'account_history', 'account_mutations', 'migration_ledger', 'rate_limit_buckets', 'account_mutation_protocols'];
function unavailable(): never { throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'A seleção da conta está indisponível. Preserve sua cópia local.'); }
function bindingInvalid(): never { throw new SaasError(503, 'MIGRATION_BINDING_INVALID', 'O vínculo da conta não pôde ser validado.'); }

/** New SaaS rate configuration is unnecessary for a pilot with valid flags off. Never supply invented policies. */
export function capabilitiesConfiguration(db: CloudDatabase | null | undefined, settings: Record<string, unknown> = {}) {
  const flags = readSaasFlags(settings);
  if (!flags.readEnabled) return { flags, limiter: undefined };
  if (!db) unavailable();
  return { flags, limiter: new D1RateLimiter(db, readRatePolicy(settings.FOLEGO_SAAS_RATE_LIMITS)) };
}

/** Read-only selection. Does not provision accounts, confirm migration, bootstrap ledger or copy any data. */
export async function resolveFinanceSelection(db: CloudDatabase | null | undefined, identity: VerifiedIdentity, flags: SaasFlags): Promise<FinanceSelection> {
  try {
    const verified = validateIdentity(identity);
    if (verified.provider !== 'chatgpt-sites') bindingInvalid();
    if (!db) unavailable();
    const tables = await statement(db, `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${TABLES.map(() => '?').join(',')})`, ...TABLES).all<Row>();
    if (!tables.success || !Array.isArray(tables.results)) unavailable();
    if (tables.results.length === 0 && !flags.readEnabled) return { financeApi: 'legacy', authority: { schema: 'absent', state: 'absent', runId: null } };
    if (tables.results.length !== TABLES.length || new Set(tables.results.map(row => row.name)).size !== TABLES.length) unavailable();
    // LEFT JOIN retains an orphan identity, rather than accidentally classifying it as a fresh user.
    const row = await statement(db, `SELECT i.id AS identity_id,i.account_id,a.id,a.status,a.locale,a.currency,a.timezone,i.email_verified
      FROM auth_identities i LEFT JOIN accounts a ON a.id=i.account_id WHERE i.provider=? AND i.subject=?`, verified.provider, verified.subject).first<Row>();
    let account: AccountContext | undefined;
    if (row) {
      if (typeof row.id !== 'string' || !UUID.test(row.id) || row.id !== row.account_id || typeof row.identity_id !== 'string' || !UUID.test(row.identity_id)) bindingInvalid();
      if (row.status !== 'active') throw new SaasError(403, 'ACCOUNT_FORBIDDEN', 'Esta conta não permite operações financeiras.');
      account = { accountId: row.id, identityId: row.identity_id, provider: verified.provider, status: 'active', locale: String(row.locale), currency: String(row.currency),
        timezone: String(row.timezone), emailVerified: row.email_verified === 1 };
    }
    const key = canonicalJson([verified.provider, verified.subject]);
    const ledgers = await statement(db, `SELECT account_id,legacy_key,state,run_id FROM migration_ledger WHERE migration_name=? AND (legacy_key=? OR account_id=?)`,
      MIGRATION_NAME, key, account?.accountId ?? null).all<Row>();
    if (!ledgers.success || !Array.isArray(ledgers.results) || ledgers.results.length > 1) bindingInvalid();
    const ledger = ledgers.results[0];
    if (ledger && (!account || ledger.account_id !== account.accountId || ledger.legacy_key !== key || typeof ledger.run_id !== 'string' || !UUID.test(ledger.run_id))) bindingInvalid();
    if (ledger && !['verified', 'rolled_back', 'preparing', 'rolling_back'].includes(String(ledger.state))) bindingInvalid();
    const authority: FinanceSelection['authority'] = { schema: 'complete', state: ledger ? ledger.state as FinanceSelection['authority']['state'] : 'absent', runId: ledger ? String(ledger.run_id) : null };
    if (authority.state === 'preparing' || authority.state === 'rolling_back') return { financeApi: 'unavailable', account, authority };
    if (authority.state === 'verified') return { financeApi: flags.readEnabled ? 'v1' : 'unavailable', account, authority };
    if (!flags.readEnabled || authority.state === 'rolled_back') return { financeApi: 'legacy', account, authority };
    const cloud = await statement(db, `SELECT CASE WHEN EXISTS(SELECT 1 FROM cloud_current WHERE user_id=?)
      OR EXISTS(SELECT 1 FROM cloud_history WHERE user_id=?) OR EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=?) THEN 1 ELSE 0 END AS occupied`,
      verified.subject, verified.subject, verified.subject).first<Row>();
    if (cloud?.occupied !== 0 && cloud?.occupied !== 1) unavailable();
    return { financeApi: cloud.occupied === 1 ? 'legacy' : 'v1', account, authority };
  } catch (error) {
    if (error instanceof SaasError) throw error;
    return unavailable();
  }
}

export type CapabilitiesContext = {
  db?: CloudDatabase | null;
  settings?: Record<string, unknown>;
  identityProvider?: IdentityProvider;
  observability?: ObservationContext;
  /** Trusted adapter capabilities; never derived from browser headers. */
  trustedIp?: string;
  clock?: () => number;
};
const OWNERSHIP_HEADER = /^(?:x-)?(?:account[-_]?id|expected[-_]?account[-_]?id|user[-_]?id)$/i;

/** Authenticated, same-origin fresh bootstrap. Capability is advisory; finance endpoints revalidate authority. */
export async function handleCapabilitiesRequest(request: Request, context: CapabilitiesContext): Promise<Response> {
  const id = correlationId(request), started = performance.now(), observation = { ...context.observability, correlationId: id };
  let ids: InternalIds = {};
  const respond = async (status: number, data: unknown, code?: string, extra: Record<string, string> = {}) => {
    await emitObservation(observation, { event: 'http', stage: 'http', route: 'unknown', outcome: status >= 400 ? 'failed' : 'completed', status,
      durationMs: performance.now() - started, ...(code ? { code } : {}) }, ids);
    return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Correlation-Id': id, 'X-Content-Type-Options': 'nosniff', ...extra } });
  };
  try {
    const url = new URL(request.url);
    if (url.pathname !== '/api/capabilities') throw new SaasError(404, 'RESOURCE_NOT_FOUND', 'Recurso indisponível.');
    if (request.method !== 'GET') return respond(405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Operação não permitida.', correlationId: id } }, 'METHOD_NOT_ALLOWED', { Allow: 'GET' });
    if (url.search || [...request.headers.keys()].some(key => OWNERSHIP_HEADER.test(key))) throw new SaasError(400, 'OWNERSHIP_SELECTOR_FORBIDDEN', 'Seletores não permitidos.');
    if ((request.headers.has('Origin') && request.headers.get('Origin') !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new SaasError(403, 'ORIGIN_FORBIDDEN', 'Origem não autorizada.');
    const { flags, limiter } = capabilitiesConfiguration(context.db, context.settings);
    const nowMs = () => context.clock?.() ?? Date.now();
    if (limiter) {
      await enforceRateLimit(limiter, { category: 'admission', nowMs: nowMs() });
      if (context.trustedIp) await enforceRateLimit(limiter, { category: 'auth', trustedIp: context.trustedIp, nowMs: nowMs() });
    }
    if (!context.identityProvider) throw new SaasError(503, 'IDENTITY_UNAVAILABLE', 'Identidade indisponível.');
    let identity: VerifiedIdentity | null;
    try { identity = await context.identityProvider.verify(request); }
    catch { throw new SaasError(503, 'IDENTITY_UNAVAILABLE', 'Identidade indisponível.'); }
    const verified = validateIdentity(identity);
    await identityQuota(limiter, verified, nowMs());
    const selected = await resolveFinanceSelection(context.db, verified, flags);
    ids = { accountId: selected.account?.accountId, identityId: selected.account?.identityId };
    if (limiter) await enforceRateLimit(limiter, { category: 'read', provider: verified.provider, subject: verified.subject, accountId: selected.account?.accountId,
      trustedIp: context.trustedIp, nowMs: nowMs() });
    return respond(200, { version: 1, financeApi: selected.financeApi });
  } catch (error) {
    const status = error instanceof SaasError ? error.status : 503, code = error instanceof SaasError ? observationCode(error.code) : 'STORAGE_UNAVAILABLE';
    const message = status === 401 ? 'Entre na sua conta para continuar.' : status === 403 ? 'A conta ou origem não permite esta operação.' : 'Não foi possível verificar a conta. Preserve sua cópia local.';
    return respond(status, { error: { code, message, correlationId: id } }, code, error instanceof RateLimitError ? { 'Retry-After': String(error.retryAfterSeconds) } : {});
  }
}

export async function identityQuota(limiter: RateLimiter | undefined, identity: VerifiedIdentity, nowMs: number): Promise<void> {
  if (limiter) await enforceRateLimit(limiter, { category: 'auth', provider: identity.provider, subject: identity.subject, nowMs });
}
