import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { RequestContext } from '@/server/auth/context';
import { connectDb } from '@/server/db/connect';
import { Enrollment } from '@/server/models/enrollment';
import { Guardian } from '@/server/models/guardian';
import { School } from '@/server/models/school';
import { Section } from '@/server/models/section';
import { Staff } from '@/server/models/staff';
import { Student } from '@/server/models/student';
import { Message, Thread } from '@/server/models/thread';
import { TimetableSlot } from '@/server/models/timetableSlot';
import { User } from '@/server/models/user';
import { getThread, listThreads, messageStudents, recipientsFor, sendMessage, setOfficeHours, startThread } from './messages';

const stamp = Date.now().toString(36);
const reply = (teacher: string) => `${teacher} replies in office hours.`;
let schoolId: Types.ObjectId;
let parent: RequestContext;
let otherParent: RequestContext;
let classTeacher: RequestContext;
let mathsTeacher: RequestContext;
let strangerTeacher: RequestContext;
let principal: RequestContext;
const [asha, kabir] = [new Types.ObjectId(), new Types.ObjectId()];
// 10:00 and 22:30 in India.
const morning = new Date('2026-12-01T04:30:00Z');
const night = new Date('2026-12-01T17:00:00Z');

async function account(name: string, role: RequestContext['role'], extra: Record<string, unknown> = {}): Promise<RequestContext> {
  const scope = role === 'teacher' ? 'assigned' : role === 'parent' ? 'ward' : 'school';
  const user = await User.create({ name, email: `${name.replace(/\W/g, '')}-${stamp}@example.test`, roles: [{ role, schoolId, scope }], status: 'active', ...extra });
  return { userId: user._id, name, role, scope, schoolId, ...(extra as Partial<RequestContext>) };
}

beforeAll(async () => {
  await connectDb();
  await Promise.all([Thread.init(), Message.init()]);
  const code = `C${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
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
    Staff.create({ schoolId, branchId, employeeNo: `M-${stamp}-${index}`, name, phone: `+9198100000${index}${index}`, designation: 'TGT', type: 'teaching', joinedOn: '2024-04-01' });
  const [nair, rao, das] = [await staff('Ms. Nair', 1), await staff('Mr. Rao', 2), await staff('Ms. Das', 3)];
  const common = { schoolId, branchId, academicYearId: new Types.ObjectId(), classId: new Types.ObjectId() };
  const sevenB = await Section.create({ ...common, name: 'B', displayName: '7-B', classTeacherId: nair._id });
  const eightA = await Section.create({ ...common, name: 'A', displayName: '8-A', classTeacherId: das._id });
  const maths = new Types.ObjectId();
  await TimetableSlot.create({ ...common, sectionId: sevenB._id, day: 1, period: 1, subjectId: maths, teacherId: rao._id });
  for (const [studentId, section, name] of [[asha, sevenB, 'Asha'], [kabir, eightA, 'Kabir']] as const) {
    await Student.collection.insertOne({ _id: studentId, schoolId, firstName: name, lastName: 'Rao', admissionNo: `A-${name}`, status: 'active', deletedAt: null });
    await Enrollment.collection.insertOne({ schoolId, studentId, sectionId: section._id, classId: common.classId, academicYearId: common.academicYearId, rollNo: 1, status: 'active', deletedAt: null });
  }
  const [ashaGuardian, kabirGuardian] = [new Types.ObjectId(), new Types.ObjectId()];
  parent = await account('Meera Rao', 'parent', { guardianId: ashaGuardian });
  otherParent = await account('Kabir parent', 'parent', { guardianId: kabirGuardian });
  await Guardian.collection.insertMany([
    { _id: ashaGuardian, schoolId, name: 'Meera Rao', relation: 'mother', phone: '+919800000001', studentIds: [asha], userId: parent.userId, deletedAt: null },
    { _id: kabirGuardian, schoolId, name: 'Kabir parent', relation: 'father', phone: '+919800000002', studentIds: [kabir], userId: otherParent.userId, deletedAt: null },
  ]);
  classTeacher = await account('Ms. Nair', 'teacher', { staffId: nair._id });
  mathsTeacher = await account('Mr. Rao', 'teacher', { staffId: rao._id });
  strangerTeacher = await account('Ms. Das', 'teacher', { staffId: das._id });
  principal = await account('Principal', 'principal');
});

afterAll(() => mongoose.disconnect());

it('lets a parent write only to their child’s teachers, and staff only to families they may see', async () => {
  expect(await recipientsFor(parent, String(asha))).toEqual([
    { userId: String(classTeacher.userId), name: 'Ms. Nair', detail: 'class:7-B' },
    expect.objectContaining({ userId: String(mathsTeacher.userId), name: 'Mr. Rao' }),
  ]);
  expect(await recipientsFor(parent, String(kabir))).toEqual([]);
  expect(await recipientsFor(classTeacher, String(asha))).toEqual([{ userId: String(parent.userId), name: 'Meera Rao', detail: 'relation:mother' }]);
  expect(await recipientsFor(mathsTeacher, String(asha))).toHaveLength(1);
  expect(await recipientsFor(strangerTeacher, String(asha))).toEqual([]);
  expect(await recipientsFor(principal, String(kabir))).toEqual([expect.objectContaining({ name: 'Kabir parent' })]);
  expect((await messageStudents(parent)).map((student) => student.name)).toEqual(['Asha Rao']);
  expect((await messageStudents(classTeacher)).map((student) => student.name)).toEqual(['Asha Rao']);
  expect(await messageStudents(principal, 'k')).toEqual([]);
  expect((await messageStudents(principal, 'kab')).map((student) => student.name)).toEqual(['Kabir Rao']);
});

it('keeps one conversation per pair and child, counts unread messages, and ignores a repeated send', async () => {
  const key = randomUUID();
  const first = await startThread(parent, { studentId: String(asha), recipientId: String(classTeacher.userId), subject: 'Homework', body: 'Asha was unwell.', idempotencyKey: key }, reply, morning);
  expect(first).toMatchObject({ recipient: 'Ms. Nair', notifyAt: null, autoReplied: false });
  const again = await startThread(parent, { studentId: String(asha), recipientId: String(classTeacher.userId), subject: 'Other', body: 'Also, sports day?', idempotencyKey: randomUUID() }, reply, morning);
  expect(String(again.threadId)).toBe(String(first.threadId));
  await sendMessage(parent, { threadId: String(first.threadId), body: 'Asha was unwell.', idempotencyKey: key }, reply, morning);
  expect(await Message.countDocuments({ schoolId, threadId: first.threadId })).toBe(2);

  await expect(
    startThread(parent, { studentId: String(asha), recipientId: String(strangerTeacher.userId), subject: 'x', body: 'y', idempotencyKey: randomUUID() }, reply),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(sendMessage(otherParent, { threadId: String(first.threadId), body: 'hi', idempotencyKey: randomUUID() }, reply)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });

  expect(await listThreads(classTeacher)).toMatchObject([{ subject: 'Homework', with: 'Meera Rao', student: 'Asha Rao', unread: 2 }]);
  const opened = await getThread(classTeacher, String(first.threadId));
  expect(opened?.messages.map((message) => message.body)).toEqual(['Asha was unwell.', 'Also, sports day?']);
  expect(opened?.with).toEqual({ name: 'Meera Rao', detail: 'relation:mother' });
  expect((await listThreads(classTeacher))[0]?.unread).toBe(0);
  expect(await getThread(otherParent, String(first.threadId))).toBeNull();
});

it('replies automatically, once a day, when a family writes outside the teacher’s office hours, and says when the phone is told', async () => {
  await setOfficeHours(mathsTeacher, { days: [1, 2, 3, 4, 5], start: '15:00', end: '17:00' });
  const ask = (when: Date) =>
    startThread(parent, { studentId: String(asha), recipientId: String(mathsTeacher.userId), subject: 'Test marks', body: 'When are marks out?', idempotencyKey: randomUUID() }, reply, when);
  const late = await ask(night);
  expect(late.autoReplied).toBe(true);
  expect(late.notifyAt?.toISOString()).toBe('2026-12-02T01:30:00.000Z');
  expect((await ask(night)).autoReplied).toBe(false);
  const thread = await getThread(mathsTeacher, String(late.threadId));
  expect(thread?.messages.filter((message) => message.auto)).toMatchObject([{ sender: 'Mr. Rao', body: 'Mr. Rao replies in office hours.' }]);
  const reply2 = await sendMessage(mathsTeacher, { threadId: String(late.threadId), body: 'Friday.', idempotencyKey: randomUUID() }, reply, night);
  expect(reply2.autoReplied).toBe(false);
});
