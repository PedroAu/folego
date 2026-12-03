import type { BankAccount, BankTransaction } from './bank.ts';
import { capabilitiesConfiguration, identityQuota, resolveFinanceSelection } from './saas/capabilities.ts';
import type { FinanceSelection } from './saas/capabilities.ts';
import { validateIdentity } from './saas/identity.ts';
import { enforceRateLimit, RateLimitError } from './saas/rate-limit.ts';
import { SaasError, UUID as ACCOUNT_UUID } from './saas/types.ts';
import type { CloudDatabase, VerifiedIdentity } from './saas/types.ts';
import { canonicalJson, statement } from './saas/storage.ts';
import { MIGRATION_NAME } from './saas/types.ts';

type Row = Record<string, unknown>;
export type PersonalBankSecrets = {
  PLUGGY_CLIENT_ID?: string;
  PLUGGY_CLIENT_SECRET?: string;
  PLUGGY_PERSONAL_ITEM_IDS?: string;
  PLUGGY_OWNER_USER_ID?: string;
};
export type PersonalBankContext = {
  userId?: string | null; secrets?: PersonalBankSecrets; fetch?: typeof globalThis.fetch; now?: () => number;
  /** Server-only verified Sites capability. Hosted callers always supply it; never read from browser fields. */
  saas?: { db?: CloudDatabase | null; identity: VerifiedIdentity | null; settings?: Record<string, unknown> };
};
export type PersonalBankSync = {
  userId: string; accountId?: string; itemId: string; institution: string; status: string; lastSyncedAt: string;
  providerUpdatedAt: string | null; transactions: BankTransaction[]; accounts: BankAccount[];
  skippedTransactions: number; skippedAccounts: number;
};
export const PERSONAL_BANK_LIMITS = { requestBytes: 4096, pageBytes: 1024 * 1024, totalBytes: 8 * 1024 * 1024,
  responseBytes: 1024 * 1024, pages: 40, accounts: 50, transactions: 5000, deadlineMs: 45_000 } as const;
const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const PROVIDER = 'https://api.pluggy.ai';
class PersonalBankError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
function fail(status: number, message: string): never { throw new PersonalBankError(status, message); }
function object(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(502, 'O provedor retornou dados inválidos. Nenhuma importação foi concluída.');
  return value as Row;
}
function results(value: Row): Row[] {
  if (!Array.isArray(value.results) || value.results.length > 1000) fail(502, 'A lista bancária retornada é inválida.');
  return value.results.map(object);
}
function safeId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z\d_-]{1,128}$/i.test(value)) fail(502, 'O identificador bancário retornado é inválido.');
  return value;
}
function user(context: PersonalBankContext): string {
  if (typeof context.userId !== 'string' || !context.userId.trim() || context.userId.length > 256) fail(401, 'Entre com sua conta ChatGPT para consultar seus bancos.');
  return context.userId;
}
function configuration(secrets: PersonalBankSecrets = {}) {
  const keys = ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_PERSONAL_ITEM_IDS', 'PLUGGY_OWNER_USER_ID'] as const;
  const missingKeys = keys.filter(key => typeof secrets[key] !== 'string' || !secrets[key]?.trim());
  const ids = secrets.PLUGGY_PERSONAL_ITEM_IDS?.split(',').map(id => id.trim().toLowerCase()) ?? [];
  const valid = ids.length >= 1 && ids.length <= 5 && ids.every(id => UUID.test(id)) && new Set(ids).size === ids.length
    && Boolean(secrets.PLUGGY_OWNER_USER_ID && secrets.PLUGGY_OWNER_USER_ID.length <= 256 && secrets.PLUGGY_OWNER_USER_ID === secrets.PLUGGY_OWNER_USER_ID.trim())
    && keys.every(key => (secrets[key]?.length ?? 0) <= 4096);
  return { configured: missingKeys.length === 0 && valid, missingKeys, ids, owner: secrets.PLUGGY_OWNER_USER_ID };
}
async function boundedJson(stream: ReadableStream<Uint8Array> | null, max: number, status: number): Promise<{ value: unknown; bytes: number }> {
  if (!stream) fail(status, 'A resposta está vazia. Tente novamente.');
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > max) { await reader.cancel(); fail(status === 400 ? 413 : 502, 'O volume excede o limite desta versão. Nenhuma importação foi concluída.'); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return { value: JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)), bytes: size }; }
  catch { return fail(status, 'Os dados retornados ou enviados são inválidos.'); }
}
function response(status: number, data: unknown, extra: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie', ...extra } });
}
async function syncBody(request: Request): Promise<Row> {
  if (request.headers.get('X-Finance-App') !== '1') fail(403, 'Envie a consulta pelo Fôlego.');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) fail(415, 'Envie a consulta em formato JSON.');
  const origin = request.headers.get('Origin');
  if ((origin !== null && origin !== new URL(request.url).origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') fail(403, 'A origem da consulta não é autorizada.');
  if (Number(request.headers.get('Content-Length')) > PERSONAL_BANK_LIMITS.requestBytes) fail(413, 'A consulta excede o limite desta versão.');
  const parsed = (await boundedJson(request.body, PERSONAL_BANK_LIMITS.requestBytes, 400)).value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(400, 'Envie uma consulta bancária válida.');
  const body = parsed as Row;
  if (Object.keys(body).some(key => !['itemId', 'expectedUserId', 'expectedAccountId'].includes(key))) fail(400, 'A consulta contém campos não permitidos.');
  return body;
}

type BankScope = FinanceSelection & { provider: string; subject: string };

/** Resolve only persisted authority. No creation or migration happens in the bank reader. */
async function bankScope(context: PersonalBankContext, consumeQuota = false): Promise<BankScope | null> {
  if (!context.saas) return null; // Backward-compatible local callers; the hosted adapter always supplies saas.
  const identity = validateIdentity(context.saas.identity);
  if (identity.provider !== 'chatgpt-sites' || identity.subject !== user(context)) throw new SaasError(409, 'ACCOUNT_CHANGED', 'O vínculo da conta mudou. Recarregue a conta antes de importar.');
  const { flags, limiter } = capabilitiesConfiguration(context.saas.db, context.saas.settings);
  const nowMs = context.now?.() ?? Date.now();
  if (consumeQuota && limiter) {
    await enforceRateLimit(limiter, { category: 'admission', nowMs });
    await identityQuota(limiter, identity, nowMs);
  }
  const selected = await resolveFinanceSelection(context.saas.db, identity, flags);
  if (selected.financeApi === 'unavailable') throw new SaasError(503, 'MIGRATION_BUSY', 'A conta está indisponível para consulta bancária.');
  if (consumeQuota && limiter) await enforceRateLimit(limiter, { category: 'read', provider: identity.provider, subject: identity.subject, accountId: selected.account?.accountId, nowMs });
  return { ...selected, provider: identity.provider, subject: identity.subject };
}
function scopeSignature(scope: BankScope | null): string {
  return JSON.stringify(scope ? [scope.financeApi, scope.provider, scope.subject, scope.account?.accountId, scope.account?.identityId,
    scope.authority.schema, scope.authority.state, scope.authority.runId] : null);
}
async function revalidateBankScope(context: PersonalBankContext, captured: BankScope | null): Promise<void> {
  if (scopeSignature(await bankScope(context)) !== scopeSignature(captured)) throw new SaasError(409, 'ACCOUNT_CHANGED', 'O vínculo da conta mudou. Nenhuma importação foi concluída.');
  if (!captured || captured.authority.schema === 'absent') return;
  try {
    const db = context.saas?.db;
    if (!db) throw new Error('Missing bridge database');
    const key = canonicalJson([captured.provider, captured.subject]);
    // Keep the final active binding and transition fence in one SQL predicate, after capability reads.
    const guard = captured.account
      ? await statement(db, `SELECT 1 AS valid FROM accounts a JOIN auth_identities i ON i.account_id=a.id
          LEFT JOIN migration_ledger l ON l.account_id=a.id AND l.migration_name=?
          WHERE a.id=? AND a.status='active' AND i.id=? AND i.provider=? AND i.subject=?
          AND NOT EXISTS(SELECT 1 FROM migration_ledger other WHERE other.migration_name=? AND other.legacy_key=? AND other.account_id<>a.id)
          AND ${captured.authority.state === 'absent' ? 'l.account_id IS NULL' : 'l.state=? AND l.run_id=? AND l.legacy_key=?'}`,
        MIGRATION_NAME, captured.account.accountId, captured.account.identityId, captured.provider, captured.subject, MIGRATION_NAME, key,
        ...(captured.authority.state === 'absent' ? [] : [captured.authority.state, captured.authority.runId, key])).first<Row>()
      : await statement(db, `SELECT 1 AS valid WHERE NOT EXISTS(SELECT 1 FROM auth_identities WHERE provider=? AND subject=?)
          AND NOT EXISTS(SELECT 1 FROM migration_ledger WHERE migration_name=? AND legacy_key=?)`, captured.provider, captured.subject, MIGRATION_NAME, key).first<Row>();
    if (guard?.valid !== 1) throw new SaasError(409, 'ACCOUNT_CHANGED', 'O vínculo da conta mudou. Nenhuma importação foi concluída.');
  } catch (error) {
    if (error instanceof SaasError) throw error;
    throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'O vínculo bancário não pôde ser validado.');
  }
}
function accountPrecondition(scope: BankScope | null, expected: unknown) {
  if (expected !== undefined || scope?.financeApi === 'v1') {
    if (typeof expected !== 'string' || !ACCOUNT_UUID.test(expected)) fail(400, 'Confirme a conta carregada antes de consultar o banco.');
    if (!scope?.account || expected !== scope.account.accountId) fail(409, 'A conta autenticada mudou. Recarregue a conta correta antes de importar.');
  }
}

/** Server-only personal reader. No provider mutations, connect token or bank credentials in the browser. */
export function createPersonalBankService(context: PersonalBankContext) {
  const config = configuration(context.secrets), request = context.fetch ?? globalThis.fetch, now = context.now ?? Date.now;
  function requireOwner(): string {
    const id = user(context);
    if (config.owner && config.owner !== id) fail(403, 'As conexões bancárias pertencem ao proprietário deste Fôlego.');
    return id;
  }
  return {
    status() {
      const userId = requireOwner();
      return { userId, mode: 'personal' as const, configured: config.configured, missingKeys: config.missingKeys,
        configurationError: config.missingKeys.length === 0 && !config.configured,
        ...(config.missingKeys.length === 0 && !config.configured ? { message: 'A configuração bancária precisa ser revisada no servidor.' } : {}),
        connections: config.configured ? config.ids.map((itemId, index) => ({ itemId, institution: `Conexão ${index + 1}`, status: 'READY' })) : [] };
    },
    async sync(value: unknown, expectedUserId: unknown, expectedAccountId?: unknown): Promise<PersonalBankSync> {
      const userId = requireOwner();
      if (typeof expectedUserId !== 'string' || !expectedUserId.trim() || expectedUserId.length > 256) fail(400, 'Confirme a conta carregada antes de consultar o banco.');
      if (expectedUserId !== userId) fail(409, 'A conta autenticada mudou. Recarregue a conta correta antes de importar.');
      if (!config.configured) fail(503, 'Conclua a configuração bancária no servidor antes de importar.');
      if (typeof value !== 'string' || !UUID.test(value)) fail(400, 'Informe uma conexão bancária válida.');
      const itemId = value.toLowerCase();
      if (!config.ids.includes(itemId)) fail(403, 'Esta conexão não foi autorizada para este Fôlego.');
      const captured = await bankScope(context, true);
      accountPrecondition(captured, expectedAccountId);
      let totalBytes = 0;
      let totalPages = 0;
      const deadline = AbortSignal.timeout(PERSONAL_BANK_LIMITS.deadlineMs);
      async function transport(path: string, init: RequestInit = {}): Promise<Row> {
        await revalidateBankScope(context, captured);
        try {
          if (deadline.aborted) fail(502, 'A consulta bancária excedeu o prazo desta versão. Tente novamente.');
          const upstream = await request(`${PROVIDER}${path}`, { ...init, redirect: 'manual', signal: AbortSignal.any([deadline, AbortSignal.timeout(15_000)]) });
          // Workers support manual/follow; never follow a provider redirect or inspect its target.
          if (upstream.status >= 300 && upstream.status < 400) {
            await upstream.body?.cancel();
            fail(502, 'O provedor recusou ou não concluiu a consulta. Revise a configuração e o consentimento.');
          }
          if (!upstream.ok) {
            await upstream.body?.cancel();
            if (upstream.status === 404) fail(404, 'Conexão não encontrada. Revise a autorização no Meu Pluggy.');
            if (upstream.status === 429) fail(429, 'O provedor atingiu o limite de consultas. Tente mais tarde.');
            fail(502, 'O provedor recusou ou não concluiu a consulta. Revise a configuração e o consentimento.');
          }
          const contentLength = Number(upstream.headers.get('Content-Length'));
          if (contentLength > PERSONAL_BANK_LIMITS.pageBytes || contentLength + totalBytes > PERSONAL_BANK_LIMITS.totalBytes) {
            await upstream.body?.cancel(); fail(502, 'O histórico excede o limite desta versão. Nenhuma importação foi concluída.');
          }
          const parsed = await boundedJson(upstream.body, Math.min(PERSONAL_BANK_LIMITS.pageBytes, PERSONAL_BANK_LIMITS.totalBytes - totalBytes), 502);
          totalBytes += parsed.bytes;
          return object(parsed.value);
        } catch (error) {
          if (error instanceof PersonalBankError) throw error;
          return fail(502, 'Não foi possível acessar o provedor bancário. Tente novamente.');
        }
      }
      const auth = await transport('/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: context.secrets?.PLUGGY_CLIENT_ID?.trim(), clientSecret: context.secrets?.PLUGGY_CLIENT_SECRET?.trim() }) });
      if (typeof auth.apiKey !== 'string' || !auth.apiKey || auth.apiKey.length > 8192) fail(502, 'O provedor não emitiu a autorização do servidor.');
      const api = (path: string) => {
        if (path.startsWith('/accounts?') || path.startsWith('/v2/transactions?')) {
          totalPages++;
          if (totalPages > PERSONAL_BANK_LIMITS.pages) fail(502, 'O histórico excede o limite total de páginas desta versão.');
        }
        return transport(path, { headers: { 'X-API-KEY': auth.apiKey as string, Accept: 'application/json' } });
      };
      const item = await api(`/items/${itemId}`);
      if (item.id !== itemId) fail(502, 'O provedor retornou outra conexão. Nenhuma importação foi concluída.');
      const connector = object(item.connector);
      if (connector.country !== 'BR' || connector.isSandbox !== false) fail(403, 'Esta versão aceita somente conexões brasileiras reais.');
      // Meu Pluggy mirror items may retain the original bank connector and null clientUserId.
      // Authorization comes from the runtime owner + item allowlist, never from connector 200 or clientUserId.
      if (item.status !== 'UPDATED' || item.executionStatus !== 'SUCCESS') fail(409, 'A conexão ainda não está atualizada. Revise o consentimento no Meu Pluggy e tente mais tarde.');
      const accounts = new Map<string, BankAccount>();
      for (let page = 1; page <= PERSONAL_BANK_LIMITS.pages; page++) {
        const data = await api(`/accounts?itemId=${itemId}&page=${page}&pageSize=500`);
        for (const account of results(data)) {
          if (account.itemId !== itemId) fail(502, 'O provedor retornou uma conta de outra conexão.');
          const id = safeId(account.id);
          accounts.set(id, { id, name: typeof account.name === 'string' && account.name.trim() ? account.name.slice(0, 160) : 'Conta bancária',
            type: typeof account.type === 'string' ? account.type.slice(0, 80) : 'UNKNOWN', currencyCode: typeof account.currencyCode === 'string' ? account.currencyCode.slice(0, 10) : 'UNKNOWN' });
          if (accounts.size > PERSONAL_BANK_LIMITS.accounts) fail(502, 'O número de contas excede o limite desta versão.');
        }
        if (data.totalPages === 0 && accounts.size === 0) break;
        if (!Number.isInteger(data.totalPages) || (data.totalPages as number) < page) fail(502, 'A paginação das contas é inválida.');
        if (page === data.totalPages) break;
        if (page === PERSONAL_BANK_LIMITS.pages) fail(502, 'O histórico excede o limite de páginas desta versão.');
      }
      const transactions = new Map<string, BankTransaction>();
      const importable = [...accounts.values()].filter(account => account.type === 'BANK' && account.currencyCode === 'BRL');
      let skippedTransactions = 0;
      for (const account of importable) {
        let path = `/v2/transactions?accountId=${encodeURIComponent(account.id)}`;
        const seenPaths = new Set<string>();
        for (let page = 1; page <= PERSONAL_BANK_LIMITS.pages; page++) {
          if (seenPaths.has(path)) fail(502, 'O provedor repetiu uma página. Nenhuma importação foi concluída.');
          seenPaths.add(path);
          const data = await api(path);
          for (const row of results(data)) {
            if (row.accountId !== account.id) fail(502, 'O provedor retornou uma movimentação de outra conta.');
            if (row.currencyCode !== 'BRL' || row.status !== 'POSTED') { skippedTransactions++; continue; }
            const amountCents = typeof row.amount === 'number' ? Math.round((Math.abs(row.amount) + Number.EPSILON) * 100) : NaN;
            const date = typeof row.date === 'string' ? row.date.slice(0, 10) : '';
            if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 100_000_000_000
              || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
              || (row.type !== 'CREDIT' && row.type !== 'DEBIT') || typeof row.description !== 'string' || !row.description.trim()) {
              fail(502, 'O provedor retornou uma movimentação confirmada inválida. Nenhuma importação foi concluída.');
            }
            const id = `pluggy:${safeId(row.id)}`;
            if (transactions.has(id) && transactions.get(id)?.accountId !== account.id) fail(502, 'O provedor repetiu um identificador em contas diferentes.');
            transactions.set(id, { id, description: row.description.trim().slice(0, 160), amountCents,
              type: row.type === 'CREDIT' ? 'income' : 'expense', date, category: 'Importado', source: 'bank', accountId: account.id });
            if (transactions.size > PERSONAL_BANK_LIMITS.transactions) fail(502, 'O histórico excede o limite de movimentos desta versão.');
          }
          if (data.next === null) break;
          if (typeof data.next !== 'string' || !data.next.startsWith('?') || data.next.length > 8192) fail(502, 'O cursor bancário retornado é inválido.');
          const next = new URL(`/v2/transactions${data.next}`, PROVIDER);
          if (next.searchParams.getAll('accountId').length !== 1 || next.searchParams.get('accountId') !== account.id || !next.searchParams.get('after') || next.hash) fail(502, 'O cursor bancário possui um escopo inválido.');
          path = `/v2/transactions${data.next}`;
          if (page === PERSONAL_BANK_LIMITS.pages) fail(502, 'O histórico excede o limite de páginas desta versão.');
        }
      }
      const synced: PersonalBankSync = { userId, ...(captured?.account ? { accountId: captured.account.accountId } : {}), itemId, institution: typeof connector.name === 'string' && connector.name.trim() ? connector.name.slice(0, 160) : 'Banco',
        status: 'UPDATED', lastSyncedAt: new Date(now()).toISOString(),
        providerUpdatedAt: typeof item.lastUpdatedAt === 'string' && item.lastUpdatedAt.length <= 40 && Number.isFinite(Date.parse(item.lastUpdatedAt)) ? item.lastUpdatedAt : null,
        transactions: [...transactions.values()], accounts: [...accounts.values()], skippedTransactions, skippedAccounts: accounts.size - importable.length };
      if (new TextEncoder().encode(JSON.stringify(synced)).length > PERSONAL_BANK_LIMITS.responseBytes) fail(502, 'O histórico excede o limite de 1 MiB. Nenhuma importação foi concluída.');
      await revalidateBankScope(context, captured);
      return synced;
    },
  };
}

export async function handlePersonalBankRequest(request: Request, context: PersonalBankContext): Promise<Response> {
  try {
    const service = createPersonalBankService(context), path = new URL(request.url).pathname;
    user(context);
    if (path === '/api/bank/status' && request.method === 'GET') {
      const status = service.status(), captured = await bankScope(context, true);
      await revalidateBankScope(context, captured);
      return response(200, { ...status, ...(captured?.account ? { accountId: captured.account.accountId } : {}) });
    }
    if (path === '/api/bank/sync' && request.method === 'POST') {
      const body = await syncBody(request);
      return response(200, await service.sync(body.itemId, body.expectedUserId, body.expectedAccountId));
    }
    return response(405, { message: 'Operação bancária não permitida.' });
  } catch (error) {
    return response(error instanceof PersonalBankError || error instanceof SaasError ? error.status : 503,
      { message: error instanceof PersonalBankError ? error.message : error instanceof SaasError && error.status === 401 ? 'Entre com sua conta ChatGPT para consultar seus bancos.'
        : error instanceof SaasError && error.status === 403 ? 'Esta conta não permite a consulta bancária.' : 'A consulta bancária não foi concluída. Seus dados foram preservados.' },
      error instanceof RateLimitError ? { 'Retry-After': String(error.retryAfterSeconds) } : {});
  }
}
