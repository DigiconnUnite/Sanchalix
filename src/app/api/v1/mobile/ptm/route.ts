import { requirePermission } from '@/server/auth/context';
import { listPtms } from '@/server/modules/comms/ptm';
import { jsonRoute } from '@/server/route';

export async function GET() {
  return jsonRoute('mobile.ptm', async () => listPtms(await requirePermission('comms.ptm.read')));
}
