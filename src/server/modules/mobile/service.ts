import 'server-only';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { env } from '@/lib/env';
import type { RequestContext } from '@/server/auth/context';
import type { RoleKey } from '@/server/auth/permissions';
import { VerifyOtp } from '@/server/auth/recovery';
import { SignIn } from '@/server/auth/schemas';
import { createSession } from '@/server/auth/session';
import { Homework } from '@/server/models/homework';
import { School } from '@/server/models/school';
import { Student } from '@/server/models/student';
import { Submission } from '@/server/models/submission';
import { User } from '@/server/models/user';
import { ownStudentIds } from '@/server/modules/portal/own';

/** Office roles work on the web; the app is for families and teachers (ADR-031). */
export const MOBILE_ROLES: readonly RoleKey[] = ['parent', 'student', 'teacher'];

export const MobileSignIn = z.union([SignIn, VerifyOtp]);

/**
 * Opens an app session for the person's first family or teacher role. The token is returned once and kept in the
 * phone's keystore; only its hash is stored.
 */
export async function openMobileSession(userId: Types.ObjectId, needsTotp = false) {
  const user = await User.findById(userId).select('name roles').lean();
  const assignment = user?.roles.find((role) => role.schoolId && MOBILE_ROLES.includes(role.role));
  if (!user || !assignment?.schoolId) throw new AppError('FORBIDDEN', 'mobile.errors.webOnly');
  // ponytail: the app has no two-step verification screen yet; anyone who needs it signs in on the web.
  if (needsTotp && env.TWO_FACTOR_ENABLED === 'true') throw new AppError('FORBIDDEN', 'mobile.errors.twoStep');
  const token = await createSession(user._id, assignment.role, assignment.schoolId, false, { cookie: false });
  return { token, userId: user._id, role: assignment.role, schoolId: assignment.schoolId };
}

export type MobileMe = {
  name: string;
  role: RoleKey;
  school: { name: string; logoUrl: string | null };
  children: { id: string; name: string }[];
};

export async function getMe(ctx: RequestContext): Promise<MobileMe> {
  const [school, students] = await Promise.all([
    School.findById(ctx.schoolId).select('name logoUrl').lean(),
    Student.find({ schoolId: ctx.schoolId, _id: { $in: await ownStudentIds(ctx) }, status: 'active' })
      .sort({ firstName: 1 })
      .select('firstName lastName')
      .lean(),
  ]);
  return {
    name: ctx.name,
    role: ctx.role,
    school: { name: school?.name ?? '', logoUrl: school?.logoUrl ?? null },
    children: students.map((student) => ({ id: String(student._id), name: `${student.firstName} ${student.lastName ?? ''}`.trim() })),
  };
}

/** Work the teacher has been handed and hasn't checked yet, across their homework. */
export async function countToCheck(ctx: RequestContext) {
  if (!ctx.staffId) return 0;
  const mine = (await Homework.find({ schoolId: ctx.schoolId, teacherId: ctx.staffId }).select('_id').lean()).map((item) => item._id);
  return Submission.countDocuments({ schoolId: ctx.schoolId, homeworkId: { $in: mine }, status: 'submitted' });
}
