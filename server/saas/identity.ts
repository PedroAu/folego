import type { AccountContext, CloudDatabase, IdentityProvider, Row, VerifiedIdentity } from './types.ts';
import { SaasError } from './types.ts';
import { statement } from './storage.ts';
import { observeOperation } from './observability.ts';
import type { InternalIds, ObservationContext } from './observability.ts';

export function validateIdentity(identity: VerifiedIdentity | null): VerifiedIdentity {
  if (!identity || typeof identity.provider !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(identity.provider)
    || typeof identity.subject !== 'string' || !identity.subject.trim() || identity.subject.length > 256) {
    throw new SaasError(401, 'AUTH_REQUIRED', 'Entre na sua conta para continuar.');
  }
  return identity;
}

/** The callback must use the trusted server runtime session, never browser identity headers. */
export function sitesIdentityProvider(getVerifiedUser: (request: Request) => Promise<{ id: string; emailVerified?: boolean } | null>): IdentityProvider {
  return { async verify(request) {
    try {
      const user = await getVerifiedUser(request);
      return user ? validateIdentity({ provider: 'chatgpt-sites', subject: user.id, emailVerified: user.emailVerified }) : null;
    } catch (error) {
      if (error instanceof SaasError && error.status === 401) return null;
      throw new SaasError(503, 'IDENTITY_UNAVAILABLE', 'A identidade está indisponível. Preserve sua cópia local.');
    }
  } };
}

async function lookupAccount(db: CloudDatabase, identity: VerifiedIdentity): Promise<AccountContext | null> {
  validateIdentity(identity);
  const row = await statement(db, `SELECT a.*, i.id AS identity_id, i.provider, i.email_verified
    FROM auth_identities i JOIN accounts a ON a.id = i.account_id WHERE i.provider = ? AND i.subject = ?`, identity.provider, identity.subject).first<Row>();
  if (!row) return null;
  if (row.status !== 'active') throw new SaasError(403, 'ACCOUNT_FORBIDDEN', 'Esta conta não permite operações financeiras.');
  return { accountId: String(row.id), status: 'active', identityId: String(row.identity_id), provider: String(row.provider),
    ...(identity.authenticatedAt ? { authenticatedAt: identity.authenticatedAt } : {}), locale: String(row.locale), currency: String(row.currency), timezone: String(row.timezone), emailVerified: row.email_verified === 1 };
}

/** Optional instrumentation preserves existing repository callers. */
export async function findAccount(db: CloudDatabase, identity: VerifiedIdentity, observability?: ObservationContext): Promise<AccountContext | null> {
  const ids: InternalIds = {};
  return observeOperation(observability, { event: 'identity', stage: 'resolve' }, ids, async () => {
    const account = await lookupAccount(db, identity);
    if (account) { ids.accountId = account.accountId; ids.identityId = account.identityId; }
    return account;
  });
}

/** Conditional account creation and unique identity insertion share the same D1 batch transaction. */
export async function resolveAccount(db: CloudDatabase, identity: VerifiedIdentity | null,
  options: { allowProvision: boolean; now?: string; observability?: ObservationContext }): Promise<AccountContext> {
  const ids: InternalIds = {};
  return observeOperation(options.observability, { event: 'identity', stage: 'resolve' }, ids, async () => {
    const verified = validateIdentity(identity);
    const existing = await lookupAccount(db, verified);
    if (existing) { ids.accountId = existing.accountId; ids.identityId = existing.identityId; return existing; }
    if (!options.allowProvision) throw new SaasError(403, 'PROVISION_FORBIDDEN', 'O provisionamento desta identidade não está autorizado.');
    return observeOperation(options.observability, { event: 'identity', stage: 'provision' }, ids, async () => {
      const accountId = crypto.randomUUID(), identityId = crypto.randomUUID(), now = options.now ?? new Date().toISOString();
      const result = await db.batch([
        statement(db, `INSERT INTO accounts (id, status, locale, currency, timezone, created_at, updated_at)
          SELECT ?, 'active', 'pt-BR', 'BRL', 'America/Sao_Paulo', ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM auth_identities WHERE provider = ? AND subject = ?)`, accountId, now, now, verified.provider, verified.subject),
        statement(db, `INSERT INTO auth_identities (id, account_id, provider, subject, email_verified, created_at, updated_at)
          SELECT ?, id, ?, ?, ?, ?, ? FROM accounts WHERE id = ?`, identityId, verified.provider, verified.subject, verified.emailVerified ? 1 : 0, now, now, accountId),
      ]);
      if (result.some(item => !item.success)) throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'Não foi possível resolver a conta.');
      const resolved = await lookupAccount(db, verified);
      if (!resolved) throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'Não foi possível resolver a conta.');
      ids.accountId = resolved.accountId; ids.identityId = resolved.identityId;
      return resolved;
    });
  });
}
