import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
import { getCloudDatabase } from '../../../db/index';
import { handleCapabilitiesRequest } from '../../../server/saas/capabilities.ts';
import { sitesIdentityProvider } from '../../../server/saas/identity.ts';
import { operationalObservability } from '../../../server/saas/observability.ts';

export const dynamic = 'force-dynamic';
export function GET(request: Request): Promise<Response> {
  return handleCapabilitiesRequest(request, { db: getCloudDatabase(), settings: env as unknown as Record<string, unknown>,
    identityProvider: sitesIdentityProvider(async () => { const user = await getChatGPTUser(); return user ? { id: user.userId } : null; }),
    observability: { observer: operationalObservability } });
}
