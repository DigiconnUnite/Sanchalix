import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { can } from '@/server/auth/permissions';
import { submitAttendance } from '@/server/modules/attendance/actions';
import { listAttendanceSections } from '@/server/modules/attendance/queries';
import { jsonRoute, toResponse } from '@/server/route';

/** The sections this teacher takes attendance for: their own class, and the sections they teach (by period). */
export async function GET() {
  return jsonRoute('mobile.attendance.sections', async () => {
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    if (!can(ctx.role, 'attendance.record.create')) throw new AppError('FORBIDDEN', 'errors.forbidden');
    return listAttendanceSections(ctx, 'any');
  });
}

/**
 * The web's action. The idempotency key in the body makes a sheet saved offline and sent again later count once.
 */
export async function POST(request: Request) {
  return toResponse(await submitAttendance(await request.json().catch(() => null)));
}
