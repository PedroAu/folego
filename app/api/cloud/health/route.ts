import { getCloudDatabase } from '../../../../db/index';
import { handleCloudRequest } from '../../../../server/cloud';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return handleCloudRequest(request, { db: getCloudDatabase() });
}
