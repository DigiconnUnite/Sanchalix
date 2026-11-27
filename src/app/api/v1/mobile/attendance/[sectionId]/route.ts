import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { can } from '@/server/auth/permissions';
import { getAttendanceSheet } from '@/server/modules/attendance/queries';
import { jsonRoute } from '@/server/route';

/** The sheet for a section on `?date=` (today when omitted) and, for period attendance, `?period=`. */
export async function GET(request: Request, { params }: { params: Promise<{ sectionId: string }> }) {
  return jsonRoute('mobile.attendance.sheet', async () => {
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    if (!can(ctx.role, 'attendance.record.create')) throw new AppError('FORBIDDEN', 'errors.forbidden');
    const query = new URL(request.url).searchParams;
    const period = Number(query.get('period')) || undefined;
    const sheet = await getAttendanceSheet(ctx, (await params).sectionId, query.get('date') ?? undefined, period);
    if (!sheet) throw new AppError('NOT_FOUND', 'attendance.errors.section');
    return sheet;
  });
}
