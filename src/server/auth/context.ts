import 'server-only';
import type { Types } from 'mongoose';
import { cache } from 'react';
import { AppError } from '@/lib/appError';
import { User } from '@/server/models/user';
import { can, type Permission, type RoleKey, type Scope } from './permissions';
import { readSession } from './session';

export type RequestContext = {
  userId: Types.ObjectId;
  name: string;
  role: RoleKey;
  scope: Scope;
  schoolId: Types.ObjectId;
  branchId?: Types.ObjectId;
  staffId?: Types.ObjectId;
  studentId?: Types.ObjectId;
  guardianId?: Types.ObjectId;
  // Set while platform support views a school as one of its roles (ADR-032): read-only, until a time.
  viewAs?: { until: Date; breakGlass: boolean };
};

// Personal data of children, families and staff. Platform support sees it only through emergency access.
const PERSONAL: readonly Permission[] = [
  'sis.student.read',
  'sis.admission.read',
  'sis.document.read',
  'hr.staff.read',
  'hr.payroll.read',
  'users.user.read',
  'fees.invoice.read',
  'fees.payment.read',
];

/** What this request may do: the role's permissions, narrowed to reading while viewing as someone else. */
export function allowed(ctx: RequestContext, permission: Permission) {
  if (!can(ctx.role, permission)) return false;
  if (!ctx.viewAs) return true;
  if (!permission.endsWith('.read')) return false;
  return ctx.viewAs.breakGlass || !PERSONAL.includes(permission);
}

export const getContext = cache(async (): Promise<RequestContext | null> => {
  const session = await readSession();
  if (session && !session.totpPending && session.activeRole === 'super_admin') return viewAsContext(session);
  if (!session?.activeSchoolId || session.totpPending) return null;

  const user = await User.findById(session.userId).select('name roles staffId studentId guardianId status').lean();
  if (user?.status !== 'active') return null;

  const schoolId = session.activeSchoolId;
  const assignment = user.roles.find((r) => r.role === session.activeRole && r.schoolId?.equals(schoolId));
  if (!assignment) return null;

  return {
    userId: user._id,
    name: user.name,
    role: assignment.role,
    scope: assignment.scope,
    schoolId,
    ...(assignment.branchId && { branchId: assignment.branchId }),
    ...(user.staffId && { staffId: user.staffId }),
    ...(user.studentId && { studentId: user.studentId }),
    ...(user.guardianId && { guardianId: user.guardianId }),
  };
});

type SessionRecord = NonNullable<Awaited<ReturnType<typeof readSession>>>;

const activeViewAs = (session: SessionRecord) =>
  session.viewAs?.schoolId && session.viewAs.until && session.viewAs.until.getTime() > Date.now() ? session.viewAs : null;

async function viewAsContext(session: SessionRecord): Promise<RequestContext | null> {
  const viewAs = activeViewAs(session);
  if (!viewAs?.schoolId || !viewAs.role || !viewAs.until) return null;
  const user = await User.findById(session.userId).select('name roles status').lean();
  if (user?.status !== 'active' || !user.roles.some((r) => r.role === 'super_admin' && !r.schoolId)) return null;
  return {
    userId: user._id,
    name: user.name,
    role: viewAs.role,
    scope: 'school',
    schoolId: viewAs.schoolId,
    viewAs: { until: viewAs.until, breakGlass: Boolean(viewAs.breakGlass) },
  };
}

export type PlatformContext = { userId: Types.ObjectId; name: string; role: 'super_admin' };

/** The signed-in platform staff member. Platform staff work across schools, so they have no school in their session. */
export const getPlatformContext = cache(async (): Promise<PlatformContext | null> => {
  const session = await readSession();
  if (session?.activeRole !== 'super_admin' || session.activeSchoolId || session.totpPending) return null;
  // While viewing a school, the console is out of reach until the view ends.
  if (activeViewAs(session)) return null;
  const user = await User.findById(session.userId).select('name roles status').lean();
  if (user?.status !== 'active' || !user.roles.some((r) => r.role === 'super_admin' && !r.schoolId)) return null;
  return { userId: user._id, name: user.name, role: 'super_admin' };
});

export async function requirePlatform(permission: Permission) {
  const ctx = await getPlatformContext();
  if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
  if (!can(ctx.role, permission)) throw new AppError('FORBIDDEN', 'errors.forbidden');
  return ctx;
}

export async function requirePermission(permission: Permission) {
  const ctx = await getContext();
  if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
  if (!can(ctx.role, permission)) throw new AppError('FORBIDDEN', 'errors.forbidden');
  if (!allowed(ctx, permission)) throw new AppError('FORBIDDEN', 'errors.viewAsReadOnly');
  return ctx;
}

export async function getPendingSession() {
  const session = await readSession();
  return session?.totpPending ? session : null;
}