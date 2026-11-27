import 'server-only';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { todayIn } from '@/lib/dates';
import type { RequestContext } from '@/server/auth/context';
import { can } from '@/server/auth/permissions';
import { atTime } from '@/server/messaging/quietHours';
import { Enrollment } from '@/server/models/enrollment';
import { Notification } from '@/server/models/notification';
import { PtmEvent, PtmSlot } from '@/server/models/ptm';
import { School } from '@/server/models/school';
import { Section } from '@/server/models/section';
import { Staff } from '@/server/models/staff';
import { Student } from '@/server/models/student';
import { TimetableSlot } from '@/server/models/timetableSlot';
import { User } from '@/server/models/user';
import { ownStudentIds } from '@/server/modules/portal/own';

const E = 'comms.ptm.errors';
const Id = (key: string) => z.string().regex(/^[0-9a-f]{24}$/, `${E}.${key}`);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_SLOTS = 3000;

export const PtmInput = z
  .object({
    title: z.string().trim().min(1, `${E}.title`).max(120, `${E}.title`),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${E}.date`),
    sectionIds: z.array(Id('sections')).min(1, `${E}.sections`).max(60, `${E}.sections`),
    slotMinutes: z.coerce.number(`${E}.slotMinutes`).int(`${E}.slotMinutes`).min(5, `${E}.slotMinutes`).max(30, `${E}.slotMinutes`),
    start: z.string().regex(HHMM, `${E}.time`),
    end: z.string().regex(HHMM, `${E}.time`),
    mode: z.enum(['in_person', 'online']).default('in_person'),
    venue: z.string().trim().max(300, `${E}.venue`).default(''),
  })
  .refine(({ start, end }) => start < end, { path: ['end'], message: `${E}.timeOrder` });
export type PtmInput = z.infer<typeof PtmInput>;
export const BookInput = z.object({ slotId: Id('slot'), studentId: Id('student') });
export const SlotId = Id('slot');
export const PtmId = Id('notFound');

export type PtmRow = { id: string; title: string; date: string; time: string; sections: string; booked: number; slots: number; open: boolean };
type Slot = { id: string; start: string; end: string; booked: boolean; student: string | null; mine: boolean };
export type PtmDetail = {
  id: string;
  title: string;
  date: string;
  time: string;
  sections: string;
  mode: 'in_person' | 'online';
  venue: string;
  open: boolean;
  canManage: boolean;
  /** For staff: each teacher's slots. For a family: the child's teachers, their free slots and the child's bookings. */
  teachers: { id: string; name: string; slots: Slot[] }[];
  children: { id: string; name: string }[];
  student: { id: string; name: string } | null;
};

const fullName = (student: { firstName: string; lastName?: string | null }) => `${student.firstName} ${student.lastName ?? ''}`.trim();

/** The teachers of these sections: class teachers and everyone on their timetables. */
async function sectionTeachers(schoolId: Types.ObjectId, sectionIds: (Types.ObjectId | string)[]) {
  const [sections, taught] = await Promise.all([
    Section.find({ schoolId, _id: { $in: sectionIds } }).select('classTeacherId').lean(),
    TimetableSlot.distinct('teacherId', { schoolId, sectionId: { $in: sectionIds } }),
  ]);
  const ids = [...sections.flatMap((section) => (section.classTeacherId ? [String(section.classTeacherId)] : [])), ...taught.map(String)];
  return [...new Set(ids)].map((id) => new Types.ObjectId(id));
}

/** Creates the event and every teacher's slots across the time window, and tells the families of those sections. */
export async function createPtm(ctx: RequestContext, input: PtmInput) {
  const { schoolId } = ctx;
  const school = await School.findById(schoolId).select('timezone').lean();
  const timezone = school?.timezone ?? 'Asia/Kolkata';
  if (input.date < todayIn(timezone)) throw new AppError('VALIDATION', `${E}.datePast`);
  const sections = await Section.countDocuments({ schoolId, _id: { $in: input.sectionIds } });
  if (sections !== new Set(input.sectionIds).size) throw new AppError('NOT_FOUND', `${E}.sections`);
  const teachers = await sectionTeachers(schoolId, input.sectionIds);
  if (teachers.length === 0) throw new AppError('BUSINESS_RULE', `${E}.noTeachers`);

  const first = atTime(timezone, input.date, input.start).getTime();
  const last = atTime(timezone, input.date, input.end).getTime();
  const step = input.slotMinutes * 60_000;
  const times: number[] = [];
  for (let at = first; at + step <= last; at += step) times.push(at);
  if (times.length === 0) throw new AppError('VALIDATION', `${E}.window`);
  if (times.length * teachers.length > MAX_SLOTS) throw new AppError('VALIDATION', `${E}.tooMany`, { max: MAX_SLOTS });

  const event = await PtmEvent.create({ schoolId, ...input, createdBy: ctx.userId, updatedBy: ctx.userId });
  await PtmSlot.insertMany(
    teachers.flatMap((teacherId) =>
      times.map((at) => ({ schoolId, ptmEventId: event._id, teacherId, start: new Date(at), end: new Date(at + step) })),
    ),
  );
  return { id: event._id, title: event.title, teachers: teachers.length, slots: times.length * teachers.length, sectionIds: input.sectionIds };
}

/** Sections of the person's own children, for a family. */
async function familySections(ctx: RequestContext) {
  const own = await ownStudentIds(ctx);
  if (own.length === 0) return { own, sectionOf: new Map<string, Types.ObjectId>() };
  const enrollments = await Enrollment.find({ schoolId: ctx.schoolId, studentId: { $in: own }, status: 'active' }).select('studentId sectionId').lean();
  return { own, sectionOf: new Map(enrollments.map((enrollment) => [String(enrollment.studentId), enrollment.sectionId])) };
}

export async function listPtms(ctx: RequestContext): Promise<PtmRow[]> {
  const { schoolId } = ctx;
  let filter: Record<string, unknown> = { schoolId };
  if (can(ctx.role, 'comms.ptm.book')) {
    const { sectionOf } = await familySections(ctx);
    filter = { schoolId, sectionIds: { $in: [...sectionOf.values()] }, status: 'open' };
  } else if (!can(ctx.role, 'comms.ptm.manage')) {
    filter = { schoolId, _id: { $in: ctx.staffId ? await PtmSlot.distinct('ptmEventId', { schoolId, teacherId: ctx.staffId }) : [] } };
  }
  const events = await PtmEvent.find(filter).sort({ date: -1 }).limit(50).lean();
  const [sections, counts] = await Promise.all([
    Section.find({ schoolId, _id: { $in: events.flatMap((event) => event.sectionIds) } }).select('displayName').lean(),
    PtmSlot.aggregate<{ _id: Types.ObjectId; slots: number; booked: number }>([
      { $match: { schoolId, deletedAt: null, ptmEventId: { $in: events.map((event) => event._id) } } },
      { $group: { _id: '$ptmEventId', slots: { $sum: 1 }, booked: { $sum: { $cond: [{ $ifNull: ['$studentId', false] }, 1, 0] } } } },
    ]),
  ]);
  const sectionName = new Map(sections.map((section) => [String(section._id), section.displayName]));
  const countOf = new Map(counts.map((count) => [String(count._id), count]));
  return events.map((event) => ({
    id: String(event._id),
    title: event.title,
    date: event.date,
    time: `${event.start}–${event.end}`,
    sections: event.sectionIds.map((id) => sectionName.get(String(id)) ?? '').sort().join(', '),
    booked: countOf.get(String(event._id))?.booked ?? 0,
    slots: countOf.get(String(event._id))?.slots ?? 0,
    open: event.status === 'open',
  }));
}

export async function getPtm(ctx: RequestContext, id: string, requestedStudent?: string): Promise<PtmDetail | null> {
  const { schoolId } = ctx;
  if (!Types.ObjectId.isValid(id)) return null;
  const event = await PtmEvent.findOne({ schoolId, _id: id }).lean();
  if (!event) return null;
  const family = can(ctx.role, 'comms.ptm.book');
  const manage = can(ctx.role, 'comms.ptm.manage');

  let children: { id: string; name: string }[] = [];
  let student: { id: string; name: string } | null = null;
  let teacherIds: Types.ObjectId[] | null = null;
  if (family) {
    const { own, sectionOf } = await familySections(ctx);
    const eligible = own.filter((studentId) => event.sectionIds.some((sectionId) => sectionId.equals(sectionOf.get(String(studentId)))));
    if (eligible.length === 0) return null;
    const students = await Student.find({ schoolId, _id: { $in: eligible } }).sort({ firstName: 1 }).select('firstName lastName').lean();
    children = students.map((one) => ({ id: String(one._id), name: fullName(one) }));
    student = children.find((child) => child.id === requestedStudent) ?? children[0] ?? null;
    const sectionId = student && sectionOf.get(student.id);
    teacherIds = sectionId ? await sectionTeachers(schoolId, [sectionId]) : [];
  } else if (!manage) {
    if (!ctx.staffId || !(await PtmSlot.exists({ schoolId, ptmEventId: event._id, teacherId: ctx.staffId }))) return null;
    teacherIds = [ctx.staffId];
  }

  const slots = await PtmSlot.find({ schoolId, ptmEventId: event._id, ...(teacherIds && { teacherId: { $in: teacherIds } }) })
    .sort({ start: 1 })
    .lean();
  const [staff, students, sections] = await Promise.all([
    Staff.find({ schoolId, _id: { $in: [...new Set(slots.map((slot) => String(slot.teacherId)))] } })
      .setOptions({ withDeleted: true })
      .select('name')
      .lean(),
    Student.find({ schoolId, _id: { $in: slots.flatMap((slot) => (slot.studentId ? [slot.studentId] : [])) } }).select('firstName lastName').lean(),
    Section.find({ schoolId, _id: { $in: event.sectionIds } }).select('displayName').lean(),
  ]);
  const studentName = new Map(students.map((one) => [String(one._id), fullName(one)]));
  const now = Date.now();
  const teachers = staff
    .map((teacher) => ({
      id: String(teacher._id),
      name: teacher.name,
      slots: slots
        .filter((slot) => slot.teacherId.equals(teacher._id))
        // A family sees free slots still to come, and their own child's booking; nobody else's child.
        .filter((slot) => !family || (slot.studentId ? String(slot.studentId) === student?.id : slot.start.getTime() > now))
        .map((slot) => ({
          id: String(slot._id),
          start: slot.start.toISOString(),
          end: slot.end.toISOString(),
          booked: Boolean(slot.studentId),
          mine: Boolean(student && String(slot.studentId) === student.id),
          student: family ? null : slot.studentId ? (studentName.get(String(slot.studentId)) ?? '') : null,
        })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    id: String(event._id),
    title: event.title,
    date: event.date,
    time: `${event.start}–${event.end}`,
    sections: sections.map((section) => section.displayName).sort().join(', '),
    mode: event.mode,
    venue: event.venue,
    open: event.status === 'open',
    canManage: manage,
    teachers,
    children,
    student,
  };
}

/**
 * A parent books one of a teacher's free slots for their child. The slot is taken in one atomic update, and the
 * unique index refuses a second slot with the same teacher for the same child.
 */
export async function bookSlot(ctx: RequestContext, { slotId, studentId }: z.infer<typeof BookInput>) {
  const { schoolId } = ctx;
  const slot = await PtmSlot.findOne({ schoolId, _id: slotId }).lean();
  if (!slot) throw new AppError('NOT_FOUND', `${E}.slot`);
  const event = await PtmEvent.findOne({ schoolId, _id: slot.ptmEventId, status: 'open' }).lean();
  if (!event) throw new AppError('BUSINESS_RULE', `${E}.closed`);
  const { own, sectionOf } = await familySections(ctx);
  const sectionId = sectionOf.get(studentId);
  if (!own.some((id) => String(id) === studentId) || !sectionId || !event.sectionIds.some((id) => id.equals(sectionId))) {
    throw new AppError('NOT_FOUND', `${E}.student`);
  }
  if (!(await sectionTeachers(schoolId, [sectionId])).some((id) => id.equals(slot.teacherId))) throw new AppError('NOT_FOUND', `${E}.slot`);
  if (slot.start.getTime() <= Date.now()) throw new AppError('BUSINESS_RULE', `${E}.past`);
  try {
    const taken = await PtmSlot.findOneAndUpdate(
      { schoolId, _id: slot._id, studentId: null },
      { studentId: new Types.ObjectId(studentId), bookedBy: ctx.userId },
      { new: true },
    ).lean();
    if (!taken) throw new AppError('CONFLICT', `${E}.taken`);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 11000) throw new AppError('CONFLICT', `${E}.alreadyBooked`);
    throw error;
  }
  const teacher = await Staff.findOne({ schoolId, _id: slot.teacherId }).setOptions({ withDeleted: true }).select('name').lean();
  return { id: slot._id, eventId: event._id, teacherId: slot.teacherId, teacher: teacher?.name ?? '', start: slot.start, end: slot.end, venue: event.venue };
}

/** The parent who booked frees the slot, until it starts. */
export async function cancelBooking(ctx: RequestContext, slotId: string) {
  const slot = await PtmSlot.findOneAndUpdate(
    { schoolId: ctx.schoolId, _id: slotId, bookedBy: ctx.userId, start: { $gt: new Date() } },
    { studentId: null, bookedBy: null, reminded: false },
  ).lean();
  if (!slot) throw new AppError('NOT_FOUND', `${E}.slot`);
  return { id: slot._id, eventId: slot.ptmEventId };
}

export async function closePtm(ctx: RequestContext, id: string) {
  const event = await PtmEvent.findOneAndUpdate({ schoolId: ctx.schoolId, _id: id, status: 'open' }, { status: 'closed', updatedBy: ctx.userId }).lean();
  if (!event) throw new AppError('NOT_FOUND', `${E}.notFound`);
  return { id: event._id, title: event.title };
}

/**
 * An hour before a booked meeting, the parent who booked and the teacher get one reminder with the room or link.
 * Each slot is marked first, so repeated runs of the scheduler remind once.
 */
export async function remindPtm(schoolId: Types.ObjectId, text: (teacher: string, time: Date, venue: string) => string, now = new Date()) {
  let sent = 0;
  for (;;) {
    const slot = await PtmSlot.findOneAndUpdate(
      { schoolId, reminded: false, studentId: { $ne: null }, start: { $gt: now, $lte: new Date(now.getTime() + 3_600_000) } },
      { reminded: true },
    ).lean();
    if (!slot) return sent;
    const [event, teacher, teacherUser] = await Promise.all([
      PtmEvent.findOne({ schoolId, _id: slot.ptmEventId }).select('venue status').lean(),
      Staff.findOne({ schoolId, _id: slot.teacherId }).setOptions({ withDeleted: true }).select('name').lean(),
      User.findOne({ status: 'active', staffId: slot.teacherId, roles: { $elemMatch: { schoolId } } }).select('_id').lean(),
    ]);
    if (event?.status !== 'open') continue;
    const people = [slot.bookedBy, teacherUser?._id].filter((id): id is Types.ObjectId => Boolean(id));
    await Notification.insertMany(
      people.map((userId) => ({
        schoolId,
        userId,
        category: 'announcements' as const,
        title: text(teacher?.name ?? '', slot.start, event.venue),
        link: `/ptm/${String(slot.ptmEventId)}`,
        deliveries: [{ channel: 'in_app' as const, status: 'sent' as const, at: now }],
        dedupeKey: `ptm-reminder:${String(slot._id)}:${String(slot.studentId)}:${String(userId)}`,
      })),
      { ordered: false },
    ).catch(() => undefined);
    sent += people.length;
  }
}
