import { getChatGPTUser } from '../../../chatgpt-auth';
import { getCloudDatabase } from '../../../../db/index';
import { handleCloudRequest } from '../../../../server/cloud';
import { sitesApiContext } from '../../v1/service';

export const dynamic = 'force-dynamic';
async function handle(request: Request) {
  try {
    const user = await getChatGPTUser();
    return handleCloudRequest(request, { userId: user?.userId, db: getCloudDatabase(), saas: sitesApiContext() });
  } catch {
    return Response.json({ message: 'A identidade está indisponível. Preserve sua cópia local.' }, { status: 503,
      headers: { 'Cache-Control': 'no-store', 'Vary': 'Cookie', 'X-Correlation-Id': crypto.randomUUID() } });
  }
}
export const GET = handle;
export const PUT = handle;
