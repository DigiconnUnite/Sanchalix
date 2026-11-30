'use server';

import 'server-only';
import { Types } from 'mongoose';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { withAction } from '@/server/action';
import { audit } from '@/server/audit';
import { requirePlatform } from '@/server/auth/context';
import { readSession } from '@/server/auth/session';
import { School } from '@/server/models/school';
import { Session } from '@/server/models/session';
import { staffWith, tell } from '@/server/notify';
import { platformAudit } from './audit';

const MINUTE = 60_000;
// Roles support can look through. Each needs no personal link (a teacher or parent account is tied to one person).
const VIEW_AS_ROLES = ['school_admin', 'principal', 'accountant'] as const;

const ViewAsInput = z.object({
  schoolId: z.string().regex(/^[0-9a-f]{24}$/, 'platform.viewAs.errors.school'),
  role: z.enum(VIEW_AS_ROLES, 'platform.viewAs.errors.role'),
  breakGlass: z.boolean(),
  reason: z.string().trim().min(10, 'platform.viewAs.errors.reason').max(300, 'platform.viewAs.errors.reason'),
});

/**
 * Lets platform support see a school as one of its roles: read-only, for 30 minutes. Emergency access (break-glass)
 * also shows personal data, lasts 60 minutes, and tells the school's admins at once (Docs/16).
 */
export async function startViewAs(input: unknown) {
  return withAction('platform.viewAs.start', async () => {
    const ctx = await requirePlatform('platform.school.viewAs');
    const data = ViewAsInput.parse(input);
    const schoolId = new Types.ObjectId(data.schoolId);
    const school = await School.findOne({ _id: schoolId, status: { $ne: 'suspended' } }).select('name').lean();
    if (!school) throw new AppError('BUSINESS_RULE', 'platform.viewAs.errors.school');
    const session = await readSession();
    if (!session) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    const until = new Date(Date.now() + (data.breakGlass ? 60 : 30) * MINUTE);
    await Session.updateOne(
      { _id: session._id },
      { viewAs: { schoolId, role: data.role, until, breakGlass: data.breakGlass, reason: data.reason } },
    );

    const action = data.breakGlass ? 'platform.breakGlass.start' : 'platform.viewAs.start';
    const change = { after: { role: data.role, until: until.toISOString() }, reason: data.reason };
    await platformAudit(ctx.userId, action, { type: 'school', id: schoolId }, { targetSchoolId: schoolId, ...change });
    // It also goes in the school's own audit log, so the school can see who looked and why.
    await audit({ userId: ctx.userId, role: 'super_admin', schoolId }, action, { type: 'school', id: schoolId }, change);
    if (data.breakGlass) {
      const t = await getTranslations('platform.viewAs.notice');
      await tell({ schoolId, userId: ctx.userId }, await staffWith({ schoolId }, 'settings.school.update'), {
        title: t('title'),
        body: t('body', { name: ctx.name, reason: data.reason }),
        link: '/',
        dedupeKey: `breakGlass:${until.getTime()}`,
        category: 'system',
      });
    }
    return { name: school.name };
  });
}

export async function endViewAs() {
  return withAction('platform.viewAs.end', async () => {
    const session = await readSession();
    const viewAs = session?.viewAs;
    if (!session || session.activeRole !== 'super_admin' || !viewAs?.schoolId) return { ended: false };
    await Session.updateOne({ _id: session._id }, { viewAs: null });
    const action = viewAs.breakGlass ? 'platform.breakGlass.end' : 'platform.viewAs.end';
    await platformAudit(session.userId, action, { type: 'school', id: viewAs.schoolId }, { targetSchoolId: viewAs.schoolId });
    await audit({ userId: session.userId, role: 'super_admin', schoolId: viewAs.schoolId }, action, {
      type: 'school',
      id: viewAs.schoolId,
    });
    return { ended: true };
  });
}
