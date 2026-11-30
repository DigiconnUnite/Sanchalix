import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { RequestContext } from '@/server/auth/context';
import { connectDb } from '@/server/db/connect';
import { Enrollment } from '@/server/models/enrollment';
import { Guardian } from '@/server/models/guardian';
import { Homework } from '@/server/models/homework';
import { Notification } from '@/server/models/notification';
import { School } from '@/server/models/school';
import { Student } from '@/server/models/student';
import { Submission } from '@/server/models/submission';
import { User } from '@/server/models/user';
import {
  EvaluateInput,
  evaluateSubmission,
  getHomeworkDetail,
  readSubmissionFile,
  remindDueTomorrow,
  submissionCounts,
  submitHomework,
} from './submissions';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const exe = new Uint8Array([0x4d, 0x5a, 0, 0]);
let schoolId: Types.ObjectId;
let teacher: RequestContext;
let otherTeacher: RequestContext;
let office: RequestContext;
let asha: RequestContext;
let bela: RequestContext;
let ashaParent: RequestContext;
let belaParent: RequestContext;
const sectionId = new Types.ObjectId();
const [ashaId, belaId] = [new Types.ObjectId(), new Types.ObjectId()];

const homework = async (dueOn: string, extra: Record<string, unknown> = {}) =>
  String(
    (
      await Homework.collection.insertOne({
        schoolId,
        sectionIds: [sectionId],
        subjectId: new Types.ObjectId(),
        teacherId: teacher.staffId,
        title: `Fractions ${dueOn}`,
        instructions: '',
        attachments: [],
        assignedOn: '2026-11-01',
        dueOn,
        graded: false,
        allowLate: true,
        status: 'published',
        deletedAt: null,
        ...extra,
      })
    ).insertedId,
  );
const submit = (ctx: RequestContext, id: string, files: Uint8Array[] = [png], keep: string[] = [], text = 'My working') =>
  submitHomework(ctx, id, { text, keep, files: files.map((bytes, index) => ({ fileName: `page ${index + 1}.png`, bytes })) });

beforeAll(async () => {
  await connectDb();
  await Promise.all([Submission, Notification].map((model) => model.init()));
  const code = `H${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const school = await School.create({
    organizationId: new Types.ObjectId(),
    name: code,
    code,
    board: 'CBSE',
    address: { line1: '1 Road', city: 'Bhopal', state: 'MP', pincode: '462001', country: 'IN' },
  });
  schoolId = school._id;
  const person = (role: RequestContext['role'], extra: Partial<RequestContext> = {}): RequestContext => ({
    userId: new Types.ObjectId(),
    name: 'Test',
    role,
    scope: role === 'teacher' ? 'assigned' : role === 'student' ? 'self' : role === 'parent' ? 'ward' : 'school',
    schoolId,
    ...extra,
  });
  teacher = person('teacher', { staffId: new Types.ObjectId() });
  otherTeacher = person('teacher', { staffId: new Types.ObjectId() });
  office = person('school_admin');
  asha = person('student', { studentId: ashaId });
  bela = person('student', { studentId: belaId });
  const [ashaGuardian, belaGuardian] = [new Types.ObjectId(), new Types.ObjectId()];
  ashaParent = person('parent', { guardianId: ashaGuardian });
  belaParent = person('parent', { guardianId: belaGuardian });
  await Student.collection.insertMany(
    [ashaId, belaId].map((_id, index) => ({
      _id,
      schoolId,
      firstName: ['Asha', 'Bela'][index],
      lastName: 'Rao',
      admissionNo: `H-${index}`,
      status: 'active',
      deletedAt: null,
    })),
  );
  await Enrollment.collection.insertMany(
    [ashaId, belaId].map((studentId, index) => ({
      schoolId,
      studentId,
      sectionId,
      classId: new Types.ObjectId(),
      academicYearId: new Types.ObjectId(),
      rollNo: index + 1,
      status: 'active',
      deletedAt: null,
    })),
  );
  await Guardian.collection.insertMany([
    { _id: ashaGuardian, schoolId, name: 'Asha parent', studentIds: [ashaId], deletedAt: null },
    { _id: belaGuardian, schoolId, name: 'Bela parent', studentIds: [belaId], deletedAt: null },
  ]);
});

afterAll(() => mongoose.disconnect());

it('takes a student’s work before the due date, and shows each role only what it may see', async () => {
  const id = await homework('2099-01-10');
  expect(await submit(asha, id)).toMatchObject({ isLate: false, files: 1 });
  await expect(submit(ashaParent, id)).rejects.toMatchObject({ code: 'FORBIDDEN' });

  const staff = await getHomeworkDetail(teacher, id);
  expect(staff.view).toMatchObject({
    kind: 'staff',
    canEvaluate: true,
    roster: [
      { name: 'Asha Rao', status: 'submitted', submission: { text: 'My working' } },
      { name: 'Bela Rao', status: 'pending', submission: null },
    ],
  });
  expect((await getHomeworkDetail(office, id)).view).toMatchObject({ kind: 'staff', canEvaluate: false });
  await expect(getHomeworkDetail(otherTeacher, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });

  expect((await getHomeworkDetail(ashaParent, id)).view).toMatchObject({
    kind: 'family',
    canSubmit: false,
    student: { name: 'Asha Rao' },
    submission: { attachments: [{ fileName: 'page 1.png' }] },
  });
  expect((await getHomeworkDetail(bela, id)).view).toMatchObject({ kind: 'family', canSubmit: true, submission: null });
  expect(await submissionCounts(office, [{ _id: new Types.ObjectId(id), sectionIds: [sectionId] }])).toEqual(
    new Map([[id, { submitted: 1, students: 2 }]]),
  );
});

it('keeps chosen files on a resubmission, and refuses bad files, empty work and more than five files', async () => {
  const id = await homework('2099-01-11');
  await submit(asha, id, [png, png]);
  const [first] = (await Submission.findOne({ schoolId, homeworkId: id }).lean())?.attachments ?? [];
  expect(await submit(asha, id, [png], [String(first?._id)])).toMatchObject({ files: 2 });
  expect(await submit(asha, id, [], [])).toMatchObject({ files: 0 });

  await expect(submit(asha, id, [exe])).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(submit(asha, id, [], [], '  ')).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(submit(asha, id, [png, png, png, png, png, png])).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
});

it('marks work after the due date late, or refuses it when late work isn’t allowed', async () => {
  const late = await homework('2020-01-10', { allowLate: true });
  const closed = await homework('2020-01-11', { allowLate: false });
  expect(await submit(asha, late)).toMatchObject({ isLate: true });
  await expect(submit(asha, closed)).rejects.toMatchObject({ code: 'BUSINESS_RULE', details: { date: '2020-01-11' } });
  expect((await getHomeworkDetail(bela, closed)).view).toMatchObject({ canSubmit: false });
  expect((await getHomeworkDetail(teacher, late)).view).toMatchObject({
    roster: [{ status: 'late' }, { status: 'missing' }],
  });
});

it('lets only the teacher who set it evaluate, within the maximum, and then freezes the work', async () => {
  const id = await homework('2099-01-12', { graded: true, maxMarks: 10 });
  const ungraded = await homework('2099-01-13');
  await submit(asha, id);
  await submit(asha, ungraded);
  const [submission, plain] = await Promise.all([
    Submission.findOne({ schoolId, homeworkId: id }).lean(),
    Submission.findOne({ schoolId, homeworkId: ungraded }).lean(),
  ]);
  const evaluate = (ctx: RequestContext, input: Record<string, unknown>) => evaluateSubmission(ctx, EvaluateInput.parse(input));
  const submissionId = String(submission?._id);

  await expect(evaluate(otherTeacher, { submissionId, marks: 8 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(evaluate(teacher, { submissionId, marks: 11 })).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(evaluate(teacher, { submissionId })).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(evaluate(teacher, { submissionId: String(plain?._id), marks: 5 })).rejects.toMatchObject({ code: 'VALIDATION' });
  await evaluate(teacher, { submissionId, marks: 8.5, feedback: 'Neat work.' });
  await evaluate(teacher, { submissionId: String(plain?._id), feedback: 'Good.' });

  expect((await getHomeworkDetail(asha, id)).view).toMatchObject({
    canSubmit: false,
    submission: { status: 'evaluated', marks: 8.5, feedback: 'Neat work.' },
  });
  await expect(submit(asha, id)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
});

it('gives a submitted file to the student, their parent, the teacher and the office only', async () => {
  const id = await homework('2099-01-14');
  await submit(asha, id);
  const submission = await Submission.findOne({ schoolId, homeworkId: id }).lean();
  const read = (ctx: RequestContext) => readSubmissionFile(ctx, String(submission?._id), String(submission?.attachments[0]?._id));
  expect(new Uint8Array((await read(asha)).bytes)).toEqual(png);
  await expect(read(ashaParent)).resolves.toMatchObject({ mime: 'image/png' });
  await expect(read(teacher)).resolves.toMatchObject({ fileName: 'page 1.png' });
  await expect(read(office)).resolves.toMatchObject({ mime: 'image/png' });
  await expect(read(belaParent)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(read(bela)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(read(otherTeacher)).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('reminds students who haven’t handed in, once, in the evening before the due date', async () => {
  const id = await homework('2026-12-02');
  await submit(asha, id);
  const stamp = Date.now().toString(36);
  for (const [index, studentId] of [ashaId, belaId].entries()) {
    await User.create({
      name: `Student ${index}`,
      email: `student-${index}-${stamp}@example.test`,
      roles: [{ role: 'student', schoolId, scope: 'self' }],
      studentId,
      status: 'active',
    });
  }
  const evening = new Date('2026-12-01T13:00:00Z');
  const morning = new Date('2026-12-01T04:00:00Z');
  const title = (name: string) => `Due tomorrow: ${name}`;
  expect(await remindDueTomorrow(schoolId, title, morning)).toBe(0);
  expect(await remindDueTomorrow(schoolId, title, evening)).toBe(1);
  expect(await remindDueTomorrow(schoolId, title, evening)).toBe(0);
  const notices = await Notification.find({ schoolId, category: 'homework' }).lean();
  expect(notices).toMatchObject([{ title: 'Due tomorrow: Fractions 2026-12-02', link: `/homework/${id}` }]);
});
