import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
import { handlePersonalBankRequest } from '../../../server/personal-bank';
import { getCloudDatabase } from '../../../db/index';

export async function handle(request: Request): Promise<Response> {
  let authenticated;
  try { authenticated = await getChatGPTUser(); }
  catch { return Response.json({ message: 'A identidade está indisponível. Seus dados foram preservados.' }, { status: 503,
    headers: { 'Cache-Control': 'no-store', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff' } }); }
  return handlePersonalBankRequest(request, { userId: authenticated?.userId,
    saas: { db: getCloudDatabase(), identity: authenticated ? { provider: 'chatgpt-sites', subject: authenticated.userId } : null,
      settings: env as unknown as Record<string, unknown> }, secrets: {
    PLUGGY_CLIENT_ID: env.PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET: env.PLUGGY_CLIENT_SECRET,
    PLUGGY_PERSONAL_ITEM_IDS: env.PLUGGY_PERSONAL_ITEM_IDS, PLUGGY_OWNER_USER_ID: env.PLUGGY_OWNER_USER_ID,
  } });
}
