import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { listHomework } from '@/server/modules/homework/service';
import { countToCheck } from '@/server/modules/mobile/service';
import { getPortalHome } from '@/server/modules/portal/service';
import { getTeacherDay } from '@/server/modules/timetable/service';
import { jsonRoute } from '@/server/route';

/** The first screen: a family's child at a glance, or a teacher's day and the work waiting to be checked. */
export async function GET(request: Request) {
  return jsonRoute('mobile.home', async () => {
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    if (ctx.role === 'teacher') {
      const [periods, toCheck, homework] = await Promise.all([getTeacherDay(ctx), countToCheck(ctx), listHomework(ctx, { pageSize: 20 })]);
      return { kind: 'teacher' as const, periods, toCheck, homework: homework.rows };
    }
    if (ctx.role !== 'parent' && ctx.role !== 'student') throw new AppError('FORBIDDEN', 'mobile.errors.webOnly');
    const student = new URL(request.url).searchParams.get('student') ?? undefined;
    const home = await getPortalHome(ctx, student);
    if (!home) throw new AppError('NOT_FOUND', 'mobile.errors.noStudent');
    return { kind: 'family' as const, ...home };
  });
}
