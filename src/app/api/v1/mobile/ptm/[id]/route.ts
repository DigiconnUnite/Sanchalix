import { AppError } from '@/lib/appError';
import { requirePermission } from '@/server/auth/context';
import { getPtm } from '@/server/modules/comms/ptm';
import { jsonRoute } from '@/server/route';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute('mobile.ptm.event', async () => {
    const ctx = await requirePermission('comms.ptm.read');
    const ptm = await getPtm(ctx, (await params).id, new URL(request.url).searchParams.get('student') ?? undefined);
    if (!ptm) throw new AppError('NOT_FOUND', 'comms.ptm.errors.notFound');
    return ptm;
  });
}
