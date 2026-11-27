import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { RequestContext } from '@/server/auth/context';
import { connectDb } from '@/server/db/connect';
import { Enrollment } from '@/server/models/enrollment';
import { Guardian } from '@/server/models/guardian';
import { Notification } from '@/server/models/notification';
import { PtmEvent, PtmSlot } from '@/server/models/ptm';
import { School } from '@/server/models/school';
import { Section } from '@/server/models/section';
import { Staff } from '@/server/models/staff';
import { Student } from '@/server/models/student';
import { TimetableSlot } from '@/server/models/timetableSlot';
import { User } from '@/server/models/user';
import { bookSlot, cancelBooking, closePtm, createPtm, getPtm, listPtms, PtmInput, remindPtm } from './ptm';

const stamp = Date.now().toString(36);
let schoolId: Types.ObjectId;
let principal: RequestContext;
let parent: RequestContext;
let otherParent: RequestContext;
let teacher: RequestContext;
let sevenB: string;
const [asha, ria, kabir] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];

const ctx = (role: RequestContext['role'], extra: Partial<RequestContext> = {}): RequestContext => ({
  userId: new Types.ObjectId(),
  name: role,
  role,
  scope: role === 'teacher' ? 'assigned' : role === 'parent' ? 'ward' : 'school',
  schoolId,
  ...extra,
});

beforeAll(async () => {
  await connectDb();
  await Promise.all([PtmEvent.init(), PtmSlot.init(), Notification.init()]);
  const code = `T${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const school = await School.create({
    organizationId: new Types.ObjectId(),
    name: code,
    code,
    board: 'CBSE',
    address: { line1: '1 Road', city: 'Bhopal', state: 'MP', pincode: '462001', country: 'IN' },
  });
  schoolId = school._id;
  const branchId = new Types.ObjectId();
  const staff = (name: string, index: number) =>
    Staff.create({ schoolId, branchId, employeeNo: `P-${stamp}-${index}`, name, phone: `+9198200000${index}${index}`, designation: 'TGT', type: 'teaching', joinedOn: '2024-04-01' });
  const [nair, rao, das] = [await staff('Ms. Nair', 1), await staff('Mr. Rao', 2), await staff('Ms. Das', 3)];
  const common = { schoolId, branchId, academicYearId: new Types.ObjectId(), classId: new Types.ObjectId() };
  const b = await Section.create({ ...common, name: 'B', displayName: '7-B', classTeacherId: nair._id });
  const a = await Section.create({ ...common, name: 'A', displayName: '8-A', classTeacherId: das._id });
  sevenB = String(b._id);
  await TimetableSlot.create({ ...common, sectionId: b._id, day: 1, period: 1, subjectId: new Types.ObjectId(), teacherId: rao._id });
  for (const [rollNo, studentId, section, name] of [[1, asha, b, 'Asha'], [2, ria, b, 'Ria'], [1, kabir, a, 'Kabir']] as const) {
    await Student.collection.insertOne({ _id: studentId, schoolId, firstName: name, lastName: 'S', admissionNo: `P-${name}`, status: 'active', deletedAt: null });
    await Enrollment.collection.insertOne({ schoolId, studentId, sectionId: section._id, classId: common.classId, academicYearId: common.academicYearId, rollNo, status: 'active', deletedAt: null });
  }
  const [g1, g2] = [new Types.ObjectId(), new Types.ObjectId()];
  await Guardian.collection.insertMany([
    { _id: g1, schoolId, name: 'Meera', relation: 'mother', phone: '+919800000011', studentIds: [asha], deletedAt: null },
    { _id: g2, schoolId, name: 'Anil', relation: 'father', phone: '+919800000012', studentIds: [ria, kabir], deletedAt: null },
  ]);
  principal = ctx('principal');
  parent = ctx('parent', { guardianId: g1 });
  otherParent = ctx('parent', { guardianId: g2 });
  teacher = ctx('teacher', { staffId: nair._id });
  const user = await User.create({ name: 'Ms. Nair', email: `nair-${stamp}@example.test`, roles: [{ role: 'teacher', schoolId, scope: 'assigned' }], staffId: nair._id, status: 'active' });
  teacher.userId = user._id;
});

afterAll(() => mongoose.disconnect());

const input = (extra: Partial<Record<string, unknown>> = {}) =>
  PtmInput.parse({ title: 'Term 1 PTM', date: '2099-01-10', sectionIds: [sevenB], slotMinutes: 10, start: '10:00', end: '11:00', venue: 'Room 204', ...extra });

it('makes each teacher of the sections a slot for every interval in the window', async () => {
  await expect(createPtm(principal, input({ date: '2020-01-01' }))).rejects.toMatchObject({ code: 'VALIDATION' });
  expect(PtmInput.safeParse({ ...input(), start: '11:00', end: '10:00' }).success).toBe(false);
  const event = await createPtm(principal, input());
  expect(event).toMatchObject({ teachers: 2, slots: 12 });
  expect(await listPtms(principal)).toMatchObject([{ title: 'Term 1 PTM', time: '10:00–11:00', sections: '7-B', booked: 0, slots: 12, open: true }]);
  expect(await listPtms(otherParent)).toHaveLength(1);
  expect(await listPtms(teacher)).toHaveLength(1);
});

it('lets a parent book one slot per teacher for their child, and never a taken one', async () => {
  const [event] = await listPtms(principal);
  const id = event?.id ?? '';
  const view = await getPtm(parent, id);
  expect(view?.student?.name).toBe('Asha S');
  expect(view?.teachers.map((one) => one.name)).toEqual(['Mr. Rao', 'Ms. Nair']);
  const nairSlots = view?.teachers.find((one) => one.name === 'Ms. Nair')?.slots ?? [];
  const [first, second] = nairSlots;

  const booked = await bookSlot(parent, { slotId: first?.id ?? '', studentId: String(asha) });
  expect(booked).toMatchObject({ teacher: 'Ms. Nair', venue: 'Room 204' });
  await expect(bookSlot(parent, { slotId: second?.id ?? '', studentId: String(asha) })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(bookSlot(otherParent, { slotId: first?.id ?? '', studentId: String(ria) })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(bookSlot(otherParent, { slotId: second?.id ?? '', studentId: String(asha) })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(bookSlot(otherParent, { slotId: second?.id ?? '', studentId: String(kabir) })).rejects.toMatchObject({ code: 'NOT_FOUND' });

  const others = await getPtm(otherParent, id);
  expect(others?.teachers.find((one) => one.name === 'Ms. Nair')?.slots.some((slot) => slot.id === first?.id)).toBe(false);
  const staffView = await getPtm(teacher, id);
  expect(staffView?.teachers).toHaveLength(1);
  expect(staffView?.teachers[0]?.slots.find((slot) => slot.id === first?.id)).toMatchObject({ booked: true, student: 'Asha S' });

  await expect(cancelBooking(otherParent, first?.id ?? '')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await cancelBooking(parent, first?.id ?? '');
  await bookSlot(parent, { slotId: second?.id ?? '', studentId: String(asha) });
});

it('reminds the parent and teacher once, an hour before, and refuses bookings after closing', async () => {
  const [event] = await listPtms(principal);
  const booked = await PtmSlot.findOne({ schoolId, studentId: asha }).lean();
  const before = new Date((booked?.start.getTime() ?? 0) - 30 * 60_000);
  const text = (name: string, time: Date, venue: string) => `PTM with ${name} at ${time.toISOString()} in ${venue}`;
  expect(await remindPtm(schoolId, text, new Date((booked?.start.getTime() ?? 0) - 3 * 3_600_000))).toBe(0);
  expect(await remindPtm(schoolId, text, before)).toBe(2);
  expect(await remindPtm(schoolId, text, before)).toBe(0);
  expect(await Notification.countDocuments({ schoolId, link: `/ptm/${event?.id}` })).toBe(2);

  await closePtm(principal, event?.id ?? '');
  const free = await PtmSlot.findOne({ schoolId, studentId: null }).lean();
  await expect(bookSlot(otherParent, { slotId: String(free?._id), studentId: String(ria) })).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(await listPtms(otherParent)).toEqual([]);
});
