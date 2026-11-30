import 'server-only';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { todayIn, weekdayOf } from '@/lib/dates';
import type { RequestContext } from '@/server/auth/context';
import { quietUntil } from '@/server/messaging/quietHours';
import { Enrollment } from '@/server/models/enrollment';
import { Guardian } from '@/server/models/guardian';
import { Notification } from '@/server/models/notification';
import { School } from '@/server/models/school';
import { Section } from '@/server/models/section';
import { Staff } from '@/server/models/staff';
import { Student } from '@/server/models/student';
import { Subject } from '@/server/models/subject';
import { Message, Thread } from '@/server/models/thread';
import { TimetableSlot } from '@/server/models/timetableSlot';
import { User } from '@/server/models/user';
import { ownStudentIds } from '@/server/modules/portal/own';
import { listTaughtSectionIds } from '@/server/modules/timetable/service';

const E = 'comms.messages.errors';
const Id = (key: string) => z.string().regex(/^[0-9a-f]{24}$/, `${E}.${key}`);
const Body = z.string().trim().min(1, `${E}.body`).max(2000, `${E}.body`);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const StartThread = z.object({
  studentId: Id('student'),
  recipientId: Id('recipient'),
  subject: z.string().trim().min(1, `${E}.subject`).max(120, `${E}.subject`),
  body: Body,
  idempotencyKey: z.uuid(),
});
export type StartThread = z.infer<typeof StartThread>;
export const SendMessage = z.object({ threadId: Id('notFound'), body: Body, idempotencyKey: z.uuid() });
export type SendMessage = z.infer<typeof SendMessage>;
export const OfficeHoursInput = z.union([
  z.null(),
  z
    .object({
      days: z.array(z.number().int().min(0).max(6)).min(1, `${E}.days`).max(7),
      start: z.string().regex(HHMM, `${E}.time`),
      end: z.string().regex(HHMM, `${E}.time`),
    })
    .refine(({ start, end }) => start < end, { path: ['end'], message: `${E}.timeOrder` }),
]);
export type OfficeHours = { days: number[]; start: string; end: string };

export type Contact = { userId: string; name: string; detail: string };
export type ThreadRow = {
  id: string;
  subject: string;
  with: string;
  student: string;
  lastMessage: string;
  lastMessageAt: string;
  unread: number;
};
export type ThreadDetail = {
  id: string;
  subject: string;
  with: { name: string; detail: string };
  student: string;
  messages: { id: string; mine: boolean; sender: string; body: string; sentAt: string; auto: boolean }[];
};

const fullName = (student: { firstName: string; lastName?: string | null }) => `${student.firstName} ${student.lastName ?? ''}`.trim();
const isFamily = (ctx: RequestContext) => ctx.role === 'parent' || ctx.role === 'student';

/** The section a student is in now. */
async function sectionOf(ctx: RequestContext, studentId: Types.ObjectId | string) {
  const enrollment = await Enrollment.findOne({ schoolId: ctx.schoolId, studentId, status: 'active' }).select('sectionId').lean();
  return enrollment?.sectionId ?? null;
}

/** A child's teachers who have an account: the class teacher first, then the subject teachers on the timetable. */
async function teachersOf(ctx: RequestContext, studentId: Types.ObjectId | string): Promise<Contact[]> {
  const { schoolId } = ctx;
  const sectionId = await sectionOf(ctx, studentId);
  if (!sectionId) return [];
  const [section, slots] = await Promise.all([
    Section.findOne({ schoolId, _id: sectionId }).select('classTeacherId displayName').lean(),
    TimetableSlot.find({ schoolId, sectionId }).select('teacherId subjectId').lean(),
  ]);
  const subjects = await Subject.find({ schoolId, _id: { $in: slots.map((slot) => slot.subjectId) } })
    .setOptions({ withDeleted: true })
    .select('name')
    .lean();
  const subjectName = new Map(subjects.map((subject) => [String(subject._id), subject.name]));
  const taught = new Map<string, Set<string>>();
  for (const slot of slots) {
    const set = taught.get(String(slot.teacherId)) ?? new Set<string>();
    set.add(subjectName.get(String(slot.subjectId)) ?? '');
    taught.set(String(slot.teacherId), set);
  }
  const classTeacher = section?.classTeacherId ? String(section.classTeacherId) : null;
  const staffIds = [...new Set([...(classTeacher ? [classTeacher] : []), ...taught.keys()])];
  const users = await User.find({
    status: 'active',
    staffId: { $in: staffIds.map((id) => new Types.ObjectId(id)) },
    roles: { $elemMatch: { schoolId, role: 'teacher' } },
  })
    .select('name staffId')
    .lean();
  return staffIds.flatMap((staffId) => {
    const user = users.find((candidate) => String(candidate.staffId) === staffId);
    if (!user) return [];
    const roles = [...(staffId === classTeacher ? [`class:${section?.displayName ?? ''}`] : []), ...[...(taught.get(staffId) ?? [])].filter(Boolean)];
    return [{ userId: String(user._id), name: user.name, detail: roles.join(', ') }];
  });
}

/** A child's guardians who have an account. */
async function guardiansOf(ctx: RequestContext, studentId: Types.ObjectId | string): Promise<Contact[]> {
  const guardians = await Guardian.find({ schoolId: ctx.schoolId, studentIds: studentId, userId: { $ne: null } })
    .select('name relation userId')
    .lean();
  const active = await User.find({ _id: { $in: guardians.map((guardian) => guardian.userId) }, status: 'active' }).select('_id').lean();
  const live = new Set(active.map((user) => String(user._id)));
  return guardians
    .filter((guardian) => live.has(String(guardian.userId)))
    .map((guardian) => ({ userId: String(guardian.userId), name: guardian.name, detail: `relation:${guardian.relation}` }));
}

/** Students a staff member may write about: a teacher's own sections, or any for the office. */
async function staffSees(ctx: RequestContext, studentId: Types.ObjectId | string) {
  if (ctx.scope !== 'assigned') return Boolean(await Enrollment.exists({ schoolId: ctx.schoolId, studentId, status: 'active' }));
  const sectionId = await sectionOf(ctx, studentId);
  if (!sectionId || !ctx.staffId) return false;
  const [own, taught] = await Promise.all([
    Section.exists({ schoolId: ctx.schoolId, _id: sectionId, classTeacherId: ctx.staffId }),
    listTaughtSectionIds(ctx),
  ]);
  return Boolean(own) || taught.some((id) => String(id) === String(sectionId));
}

/**
 * Who this person may start a conversation with about a child (Docs/02): a parent with the child's teachers; a teacher
 * with the guardians of children they teach; the office with any child's guardians. Anyone else gets an empty list.
 */
export async function recipientsFor(ctx: RequestContext, studentId: string): Promise<Contact[]> {
  if (!Types.ObjectId.isValid(studentId)) return [];
  if (ctx.role === 'parent') {
    const own = await ownStudentIds(ctx);
    return own.some((id) => String(id) === studentId) ? teachersOf(ctx, studentId) : [];
  }
  if (isFamily(ctx)) return [];
  return (await staffSees(ctx, studentId)) ? guardiansOf(ctx, studentId) : [];
}

/** Children to pick from when writing: a parent's own, a teacher's sections (filtered by `q`), or the office's search. */
export async function messageStudents(ctx: RequestContext, q = '') {
  const { schoolId } = ctx;
  let ids: Types.ObjectId[];
  if (ctx.role === 'parent') ids = await ownStudentIds(ctx);
  else if (isFamily(ctx)) return [];
  else if (ctx.scope === 'assigned') {
    if (!ctx.staffId) return [];
    const [own, taught] = await Promise.all([
      Section.distinct('_id', { schoolId, classTeacherId: ctx.staffId }),
      listTaughtSectionIds(ctx),
    ]);
    const sectionIds = [...own, ...taught].map((id) => new Types.ObjectId(String(id)));
    ids = (await Enrollment.distinct('studentId', { schoolId, status: 'active', sectionId: { $in: sectionIds } })).map(
      (id) => new Types.ObjectId(String(id)),
    );
  } else {
    if (q.trim().length < 2) return [];
    ids = [];
  }
  const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 3).map((word) => new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  const students = await Student.find({
    schoolId,
    status: 'active',
    ...(ids.length || ctx.role === 'parent' || ctx.scope === 'assigned' ? { _id: { $in: ids } } : {}),
    ...(words.length && { $and: words.map((word) => ({ $or: [{ firstName: word }, { lastName: word }, { admissionNo: word }] })) }),
  })
    .sort({ firstName: 1 })
    .limit(30)
    .select('firstName lastName admissionNo currentEnrollmentId')
    .lean();
  const enrollments = await Enrollment.find({ schoolId, _id: { $in: students.map((student) => student.currentEnrollmentId) } })
    .select('sectionId')
    .lean();
  const sections = await Section.find({ schoolId, _id: { $in: enrollments.map((enrollment) => enrollment.sectionId) } })
    .select('displayName')
    .lean();
  const sectionOfEnrollment = new Map(
    enrollments.map((enrollment) => [String(enrollment._id), sections.find((section) => section._id.equals(enrollment.sectionId))?.displayName ?? '']),
  );
  return students.map((student) => ({
    id: String(student._id),
    name: fullName(student),
    detail: `${sectionOfEnrollment.get(String(student.currentEnrollmentId)) ?? ''} · ${student.admissionNo}`,
  }));
}

type AutoReply = (teacher: string, hours: OfficeHours) => string;

/** When the recipient's phone will be told: now, or the end of the school's quiet hours. */
async function notifyAt(ctx: RequestContext, now: Date) {
  const school = await School.findById(ctx.schoolId).select('timezone settings.quietHours').lean();
  const quiet = school?.settings?.quietHours;
  return quiet ? quietUntil(school.timezone ?? 'Asia/Kolkata', quiet, now) : null;
}

const insideHours = (hours: OfficeHours, timezone: string, now: Date) => {
  const day = weekdayOf(todayIn(timezone, now));
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return hours.days.includes(day) && time >= hours.start && time < hours.end;
};

async function post(
  ctx: RequestContext,
  thread: { _id: Types.ObjectId; participantIds: Types.ObjectId[]; subject: string; autoReplyOn?: string | null },
  body: string,
  idempotencyKey: string,
  autoReply: AutoReply,
  now = new Date(),
) {
  const { schoolId } = ctx;
  const existing = await Message.findOne({ schoolId, idempotencyKey }).lean();
  if (existing) return { messageId: existing._id, threadId: thread._id, notifyAt: null, autoReplied: false };
  const message = await Message.create({ schoolId, threadId: thread._id, senderId: ctx.userId, body, sentAt: now, idempotencyKey });
  const others = thread.participantIds.filter((id) => !id.equals(ctx.userId));
  await Thread.updateOne(
    { schoolId, _id: thread._id },
    { lastMessageAt: now, lastMessage: body.slice(0, 140), $inc: { 'unreadBy.$[other].count': 1 } },
    { arrayFilters: [{ 'other.userId': { $in: others } }] },
  );
  await Notification.insertMany(
    others.map((userId) => ({
      schoolId,
      userId,
      category: 'messages' as const,
      title: `${ctx.name}: ${thread.subject}`,
      body: body.slice(0, 140),
      link: `/messages/${String(thread._id)}`,
      deliveries: [{ channel: 'in_app' as const, status: 'sent' as const, at: now }],
      dedupeKey: `message:${String(message._id)}:${String(userId)}`,
    })),
  );

  // A family writing to a teacher outside the teacher's office hours hears when to expect a reply, once a day.
  let autoReplied = false;
  if (isFamily(ctx)) {
    const school = await School.findById(schoolId).select('timezone').lean();
    const timezone = school?.timezone ?? 'Asia/Kolkata';
    const today = todayIn(timezone, now);
    const teachers = await User.find({ _id: { $in: others } }).select('name staffId').lean();
    for (const teacher of teachers) {
      if (!teacher.staffId || thread.autoReplyOn === today) continue;
      const staff = await Staff.findOne({ schoolId, _id: teacher.staffId }).select('officeHours').lean();
      const hours = staff?.officeHours?.days?.length && staff.officeHours.start && staff.officeHours.end ? (staff.officeHours as OfficeHours) : null;
      if (!hours || insideHours(hours, timezone, now)) continue;
      await Message.create({ schoolId, threadId: thread._id, senderId: teacher._id, body: autoReply(teacher.name, hours), sentAt: new Date(now.getTime() + 1), auto: true });
      await Thread.updateOne({ schoolId, _id: thread._id }, { autoReplyOn: today, lastMessageAt: new Date(now.getTime() + 1) });
      autoReplied = true;
    }
  }
  return { messageId: message._id, threadId: thread._id, notifyAt: await notifyAt(ctx, now), autoReplied };
}

/** Starts a conversation about a child, or adds to the one these two people already have about that child. */
export async function startThread(ctx: RequestContext, input: StartThread, autoReply: AutoReply, now = new Date()) {
  const { schoolId } = ctx;
  const allowed = await recipientsFor(ctx, input.studentId);
  const recipient = allowed.find((contact) => contact.userId === input.recipientId);
  if (!recipient) throw new AppError('FORBIDDEN', `${E}.notAllowed`);
  const pair = [ctx.userId, new Types.ObjectId(input.recipientId)];
  const thread =
    (await Thread.findOne({ schoolId, studentId: input.studentId, participantIds: { $all: pair, $size: 2 } }).lean()) ??
    (
      await Thread.create({
        schoolId,
        participantIds: pair,
        studentId: input.studentId,
        subject: input.subject,
        lastMessageAt: now,
        unreadBy: pair.map((userId) => ({ userId, count: 0 })),
      })
    ).toObject();
  const sent = await post(ctx, thread, input.body, input.idempotencyKey, autoReply, now);
  return { ...sent, recipient: recipient.name };
}

export async function sendMessage(ctx: RequestContext, input: SendMessage, autoReply: AutoReply, now = new Date()) {
  const thread = await Thread.findOne({ schoolId: ctx.schoolId, _id: input.threadId, participantIds: ctx.userId }).lean();
  if (!thread) throw new AppError('NOT_FOUND', `${E}.notFound`);
  return post(ctx, thread, input.body, input.idempotencyKey, autoReply, now);
}

export async function listThreads(ctx: RequestContext): Promise<ThreadRow[]> {
  const { schoolId } = ctx;
  const threads = await Thread.find({ schoolId, participantIds: ctx.userId }).sort({ lastMessageAt: -1 }).limit(100).lean();
  const [users, students] = await Promise.all([
    User.find({ _id: { $in: threads.flatMap((thread) => thread.participantIds) } }).select('name').lean(),
    Student.find({ schoolId, _id: { $in: threads.map((thread) => thread.studentId) } }).select('firstName lastName').lean(),
  ]);
  const nameOf = new Map(users.map((user) => [String(user._id), user.name]));
  const studentName = new Map(students.map((student) => [String(student._id), fullName(student)]));
  return threads.map((thread) => ({
    id: String(thread._id),
    subject: thread.subject,
    with: thread.participantIds.filter((id) => !id.equals(ctx.userId)).map((id) => nameOf.get(String(id)) ?? '').join(', '),
    student: studentName.get(String(thread.studentId)) ?? '',
    lastMessage: thread.lastMessage ?? '',
    lastMessageAt: thread.lastMessageAt.toISOString(),
    unread: thread.unreadBy.find((entry) => entry.userId?.equals(ctx.userId))?.count ?? 0,
  }));
}

/** A conversation for one of its participants, which also marks it read for them. */
export async function getThread(ctx: RequestContext, id: string): Promise<ThreadDetail | null> {
  const { schoolId } = ctx;
  if (!Types.ObjectId.isValid(id)) return null;
  const thread = await Thread.findOne({ schoolId, _id: id, participantIds: ctx.userId }).lean();
  if (!thread) return null;
  const [messages, users, student] = await Promise.all([
    Message.find({ schoolId, threadId: thread._id }).sort({ sentAt: 1 }).limit(500).lean(),
    User.find({ _id: { $in: thread.participantIds } }).select('name').lean(),
    Student.findOne({ schoolId, _id: thread.studentId }).select('firstName lastName').lean(),
    Thread.updateOne({ schoolId, _id: thread._id }, { $set: { 'unreadBy.$[me].count': 0 } }, { arrayFilters: [{ 'me.userId': ctx.userId }] }),
    Notification.updateMany({ schoolId, userId: ctx.userId, link: `/messages/${id}`, readAt: null }, { readAt: new Date() }),
  ]);
  const nameOf = new Map(users.map((user) => [String(user._id), user.name]));
  const other = thread.participantIds.find((participant) => !participant.equals(ctx.userId));
  const studentName = student ? fullName(student) : '';
  const detail = other
    ? ((isFamily(ctx) ? await teachersOf(ctx, thread.studentId) : await guardiansOf(ctx, thread.studentId)).find(
        (contact) => contact.userId === String(other),
      )?.detail ?? '')
    : '';
  return {
    id: String(thread._id),
    subject: thread.subject,
    with: { name: nameOf.get(String(other)) ?? '', detail },
    student: studentName,
    messages: messages.map((message) => ({
      id: String(message._id),
      mine: message.senderId.equals(ctx.userId),
      sender: nameOf.get(String(message.senderId)) ?? '',
      body: message.body,
      sentAt: message.sentAt.toISOString(),
      auto: message.auto,
    })),
  };
}

export async function getOfficeHours(ctx: RequestContext): Promise<OfficeHours | null> {
  if (!ctx.staffId) return null;
  const staff = await Staff.findOne({ schoolId: ctx.schoolId, _id: ctx.staffId }).select('officeHours').lean();
  return staff?.officeHours?.days?.length ? (staff.officeHours as OfficeHours) : null;
}

export async function setOfficeHours(ctx: RequestContext, hours: OfficeHours | null) {
  if (!ctx.staffId) throw new AppError('FORBIDDEN', `${E}.notStaff`);
  await Staff.updateOne({ schoolId: ctx.schoolId, _id: ctx.staffId }, { officeHours: hours, updatedBy: ctx.userId });
  return { id: ctx.staffId };
}
