import 'server-only';
import type { Types } from 'mongoose';
import type { RequestContext } from '@/server/auth/context';
import { can, type Permission, ROLE_KEYS } from '@/server/auth/permissions';
import { NOTIFICATION_CATEGORIES, Notification } from '@/server/models/notification';
import { User } from '@/server/models/user';

/** The active staff of this school whose role holds the permission. */
export async function staffWith(ctx: Pick<RequestContext, 'schoolId'>, permission: Permission) {
  const roles = ROLE_KEYS.filter((role) => can(role, permission));
  const users = await User.find({ status: 'active', roles: { $elemMatch: { schoolId: ctx.schoolId, role: { $in: roles } } } })
    .select('_id')
    .lean();
  return users.map((user) => user._id);
}

/** In-app notices. The dedupe key makes a repeated press tell each person only once. */
export async function tell(
  ctx: Pick<RequestContext, 'schoolId' | 'userId'>,
  userIds: Types.ObjectId[],
  {
    title,
    body,
    link,
    dedupeKey,
    category = 'exams',
  }: { title: string; body?: string; link: string; dedupeKey: string; category?: (typeof NOTIFICATION_CATEGORIES)[number] },
) {
  const people = userIds.filter((id) => !id.equals(ctx.userId));
  if (people.length === 0) return 0;
  const sent = await Notification.insertMany(
    people.map((userId) => ({
      schoolId: ctx.schoolId,
      userId,
      category,
      title,
      ...(body && { body }),
      link,
      deliveries: [{ channel: 'in_app' as const, status: 'sent' as const, at: new Date() }],
      dedupeKey: `${dedupeKey}:${String(userId)}`,
    })),
    { ordered: false, throwOnValidationError: false },
  ).catch((error: unknown) => {
    // Someone already told is skipped; the rest of the batch is still written.
    if (error instanceof Error && 'code' in error && error.code === 11000) return [];
    throw error;
  });
  return Array.isArray(sent) ? sent.length : 0;
}
