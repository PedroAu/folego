import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
import { getCloudDatabase } from '../../../db/index';
import { handleSaasRequest } from '../../../server/saas/api.ts';
import type { SaasApiContext } from '../../../server/saas/api.ts';
import { sitesIdentityProvider } from '../../../server/saas/identity.ts';
import { readSaasFlags } from '../../../server/saas/flags.ts';
import { D1RateLimiter, readRatePolicy } from '../../../server/saas/rate-limit.ts';
import { SaasError } from '../../../server/saas/types.ts';
import { operationalObservability } from '../../../server/saas/observability.ts';

/** Sites owns hosted sessions. The local plugin strips incoming principal headers. */
export function sitesApiContext(): SaasApiContext {
  const db = getCloudDatabase();
  const settings = env as unknown as Record<string, unknown>;
  return {
    // Sites exposes no trusted client-IP capability here; admission is global and quotas use verified identity/account.
    db, allowProvision: true, observability: { observer: operationalObservability },
    identityProvider: sitesIdentityProvider(async () => {
      const user = await getChatGPTUser();
      return user ? { id: user.userId } : null;
    }),
    configuration: () => {
      if (!db) throw new SaasError(503, 'STORAGE_UNAVAILABLE', 'O armazenamento está indisponível.');
      return { flags: readSaasFlags(settings), limiter: new D1RateLimiter(db, readRatePolicy(settings.FOLEGO_SAAS_RATE_LIMITS)) };
    },
  };
}
export function handleSitesApiRequest(request: Request) { return handleSaasRequest(request, sitesApiContext()); }
