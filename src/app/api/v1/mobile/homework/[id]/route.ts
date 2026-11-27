import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { getHomeworkDetail } from '@/server/modules/homework/submissions';
import { jsonRoute } from '@/server/route';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute('mobile.homework', async () => {
    // Staff see homework by role and families by their child's section; the service decides.
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    const student = new URL(request.url).searchParams.get('student') ?? undefined;
    return getHomeworkDetail(ctx, (await params).id, student);
  });
}
