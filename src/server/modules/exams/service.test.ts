import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { RequestContext } from '@/server/auth/context';
import { connectDb } from '@/server/db/connect';
import { AcademicYear } from '@/server/models/academicYear';
import { Class } from '@/server/models/class';
import { Enrollment } from '@/server/models/enrollment';
import { Exam, ExamSchedule, Mark } from '@/server/models/exam';
import { ReportCard } from '@/server/models/reportCard';
import { Section } from '@/server/models/section';
import { Student } from '@/server/models/student';
import { Subject } from '@/server/models/subject';
import { TimetableSlot } from '@/server/models/timetableSlot';
import {
  generateReportCards,
  getReportCard,
  listReportCards,
  listSectionCards,
  publishReportCards,
  rankAll,
  saveRemarks,
} from './reportCards';
import { type ReportCardLabels, renderReportCardsPdf } from './reportCardPdf';
import {
  addSchedule,
  createExam,
  getExam,
  getMarksSheet,
  getStudentResults,
  LockInput,
  publishResults,
  publishTimetable,
  saveMarks,
  ScheduleInput,
  setLock,
  submitMarks,
  upcomingPapers,
} from './service';

const schoolId = new Types.ObjectId();
const person = (role: RequestContext['role'], school = schoolId, staffId?: Types.ObjectId): RequestContext => ({
  userId: new Types.ObjectId(),
  name: 'Test User',
  role,
  scope: role === 'teacher' ? 'assigned' : 'school',
  schoolId: school,
  ...(staffId && { staffId }),
});
const admin = person('school_admin');
const principal = person('principal');
const mathsTeacher = person('teacher', schoolId, new Types.ObjectId());
const otherTeacher = person('teacher', schoolId, new Types.ObjectId());
const otherSchool = person('principal', new Types.ObjectId());
const students = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
let classId: string;
let sectionA: string;
let sectionB: string;
let maths: string;
let examId: string;
let paperId: string;

beforeAll(async () => {
  await connectDb();
  await Promise.all([Exam, ExamSchedule, Mark, Subject, TimetableSlot, Enrollment].map((model) => model.init()));
  const year = await AcademicYear.create({
    schoolId,
    label: '2026–27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    status: 'current',
  });
  const common = { schoolId, branchId: new Types.ObjectId(), academicYearId: year._id };
  const eight = await Class.create({ ...common, name: 'Class 8', order: 8 });
  const a = await Section.create({ ...common, classId: eight._id, name: 'A', displayName: '8-A' });
  const b = await Section.create({ ...common, classId: eight._id, name: 'B', displayName: '8-B' });
  const subject = await Subject.create({ schoolId, name: 'Mathematics', code: 'MATH', type: 'scholastic' });
  [classId, sectionA, sectionB, maths] = [String(eight._id), String(a._id), String(b._id), String(subject._id)];
  await TimetableSlot.create({
    ...common,
    sectionId: a._id,
    day: 1,
    period: 1,
    subjectId: subject._id,
    teacherId: mathsTeacher.staffId ?? new Types.ObjectId(),
  });
  await Enrollment.insertMany(
    students.map((studentId, index) => ({ ...common, studentId, classId: eight._id, sectionId: a._id, rollNo: index + 1 })),
  );
});

afterAll(() => mongoose.disconnect());

const entries = (marks: (number | null)[], absent: number[] = []) =>
  students.map((id, index) => ({ studentId: String(id), marks: marks[index] ?? null, isAbsent: absent.includes(index) }));

it('sets one paper per class and subject, inside the exam’s classes and school', async () => {
  const exam = await createExam(admin, { name: 'Unit test 1', type: 'unit_test', classIds: [classId] });
  examId = String(exam.id);
  await expect(createExam(otherSchool, { name: 'X', type: 'term', classIds: [classId] })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  const paper = ScheduleInput.parse({ examId, classId, subjectId: maths, date: '2026-11-20', maxMarks: '20', passMarks: '7' });
  expect(ScheduleInput.safeParse({ ...paper, passMarks: 25 }).success).toBe(false);

  await expect(addSchedule(otherSchool, paper)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await addSchedule(admin, paper);
  await expect(addSchedule(admin, paper)).rejects.toMatchObject({ code: 'CONFLICT' });
  const detail = await getExam(admin, examId);
  expect(detail?.schedules).toMatchObject([{ className: 'Class 8', subject: 'Mathematics', maxMarks: 20, locked: false }]);
  paperId = detail?.schedules[0]?.id ?? '';
  expect(await getExam(otherSchool, examId)).toBeNull();
});

it('publishes the timetable to the exam’s classes, and shows families papers still to come', async () => {
  const eight = new Types.ObjectId(classId);
  expect(await upcomingPapers(admin, eight, '2026-11-01')).toEqual([]);
  await expect(publishTimetable(otherSchool, examId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const published = await publishTimetable(principal, examId);
  expect(published).toMatchObject({ name: 'Unit test 1', papers: 1 });
  expect(published.sectionIds.sort()).toEqual([sectionA, sectionB].sort());
  expect((await Exam.findOne({ schoolId, _id: examId }).lean())?.status).toBe('scheduled');
  expect(await upcomingPapers(admin, eight, '2026-11-01')).toEqual([
    { exam: 'Unit test 1', subject: 'Mathematics', date: '2026-11-20', maxMarks: 20 },
  ]);
  expect(await upcomingPapers(admin, eight, '2026-11-21')).toEqual([]);
  expect(await upcomingPapers(otherSchool, eight, '2026-11-01')).toEqual([]);
});

it('lets only the teacher of that subject and section enter valid marks', async () => {
  const sheet = await getMarksSheet(mathsTeacher, paperId);
  expect(sheet).toMatchObject({ canEdit: true, section: { name: '8-A' }, sections: [{ name: '8-A' }] });
  expect((await getMarksSheet(otherTeacher, paperId)).section).toBeNull();
  await expect(getMarksSheet(otherSchool, paperId)).rejects.toMatchObject({ code: 'NOT_FOUND' });

  const save = (ctx: RequestContext, sectionId: string, list: ReturnType<typeof entries>) =>
    saveMarks(ctx, { examScheduleId: paperId, sectionId, entries: list });
  await expect(save(otherTeacher, sectionA, entries([10, 10, 10]))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(save(mathsTeacher, sectionB, entries([10, 10, 10]))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(save(mathsTeacher, sectionA, entries([21, 10, 10]))).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(save(mathsTeacher, sectionA, entries([10.3, 10, 10]))).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(save(mathsTeacher, sectionA, entries([10, 10, 10], [0]))).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(
    save(mathsTeacher, sectionA, [{ studentId: String(new Types.ObjectId()), marks: 5, isAbsent: false }]),
  ).rejects.toMatchObject({ code: 'VALIDATION' });

  expect(await save(mathsTeacher, sectionA, entries([18.5, 6, null], [2]))).toMatchObject({ saved: 3, cleared: 0 });
  expect(await save(mathsTeacher, sectionA, entries([18.5, null, null], [2]))).toMatchObject({ saved: 2, cleared: 1 });
  await save(mathsTeacher, sectionA, entries([18.5, 6, null], [2]));
  expect((await getMarksSheet(admin, paperId, sectionA)).students).toMatchObject([
    { marks: 18.5, grade: 'A1', isAbsent: false },
    { marks: 6, grade: 'E', isAbsent: false },
    { marks: null, grade: null, isAbsent: true },
  ]);
  expect(await Mark.countDocuments({ schoolId })).toBe(3);
});

it('sends a complete section for review, after which only the principal can change it', async () => {
  const save = (ctx: RequestContext, list: ReturnType<typeof entries>) =>
    saveMarks(ctx, { examScheduleId: paperId, sectionId: sectionA, entries: list });
  const submit = (ctx: RequestContext) => submitMarks(ctx, { examScheduleId: paperId, sectionId: sectionA });
  await save(mathsTeacher, entries([18.5, null, null], [2]));
  await expect(submit(mathsTeacher)).rejects.toMatchObject({ code: 'BUSINESS_RULE', details: { count: 1, rolls: '2' } });
  await expect(submit(otherTeacher)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await save(mathsTeacher, entries([18.5, 6, null], [2]));
  expect(await submit(mathsTeacher)).toMatchObject({ section: '8-A', subject: 'Mathematics', complete: true });
  await expect(submit(mathsTeacher)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

  expect(await getMarksSheet(mathsTeacher, paperId)).toMatchObject({ submitted: true, canEdit: false, canSubmit: false });
  await expect(save(mathsTeacher, entries([1, 1, null], [2]))).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(await save(principal, entries([18.5, 6, null], [2]))).toMatchObject({ saved: 3 });
  expect((await getExam(admin, examId))?.schedules).toMatchObject([{ submittedSections: 1, sectionCount: 1 }]);
  expect((await ExamSchedule.findOne({ schoolId, _id: paperId }).lean())?.status).toBe('submitted');
});

it('freezes marks once locked, and shows families only published results', async () => {
  const [first = new Types.ObjectId()] = students;
  expect(await getStudentResults(admin, String(first), true)).toEqual([]);
  expect(await getStudentResults(admin, String(first), false)).toMatchObject([
    { exam: 'Unit test 1', total: 18.5, maxTotal: 20, percent: 92.5, papers: [{ subject: 'Mathematics', passed: true }] },
  ]);

  await expect(publishResults(principal, examId)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(LockInput.safeParse({ examScheduleId: paperId, locked: false }).success).toBe(false);
  await expect(setLock(otherSchool, LockInput.parse({ examScheduleId: paperId, locked: true }))).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await setLock(principal, LockInput.parse({ examScheduleId: paperId, locked: true }));
  await expect(
    saveMarks(mathsTeacher, { examScheduleId: paperId, sectionId: sectionA, entries: entries([1, 1, 1]) }),
  ).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect((await getMarksSheet(mathsTeacher, paperId)).canEdit).toBe(false);

  await expect(publishResults(otherSchool, examId)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(await publishResults(principal, examId)).toMatchObject({ name: 'Unit test 1', papers: 1 });
  await expect(publishResults(principal, examId)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  await expect(
    setLock(principal, LockInput.parse({ examScheduleId: paperId, locked: false, reason: 'Typo' })),
  ).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(await getStudentResults(admin, String(first), true)).toHaveLength(1);
  expect(await getStudentResults(otherSchool, String(first), false)).toEqual([]);
});

it('builds draft cards from published results, lets the class teacher remark, and freezes them on publish', async () => {
  await ReportCard.init();
  // Raw inserts: only the fields a report card reads, not a full admission.
  await Student.collection.insertMany(
    students.map((_id, index) => ({
      _id,
      schoolId,
      firstName: ['Asha', 'Bela', 'Chitra'][index],
      lastName: 'Rao',
      admissionNo: `T-${index + 1}`,
      status: 'active',
      deletedAt: null,
    })),
  );
  await Section.updateOne({ schoolId, _id: sectionA }, { classTeacherId: mathsTeacher.staffId });
  const parentOf = (studentId: Types.ObjectId): RequestContext => ({ ...person('student'), scope: 'self', studentId });

  await expect(generateReportCards(otherSchool, sectionA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(generateReportCards(admin, sectionB)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(await generateReportCards(admin, sectionA)).toMatchObject({ generated: 3, withoutResults: 0, alreadyPublished: 0 });
  expect(await generateReportCards(admin, sectionA)).toMatchObject({ generated: 3 });
  expect(await ReportCard.countDocuments({ schoolId })).toBe(3);

  const list = await listReportCards(mathsTeacher, sectionA);
  expect(list).toMatchObject({ isClassTeacher: true, sections: [{ name: '8-A' }] });
  expect(list.rows).toMatchObject([
    { name: 'Asha Rao', percent: 92.5, status: 'draft' },
    { name: 'Bela Rao', percent: 30, status: 'draft' },
    { name: 'Chitra Rao', percent: 0, status: 'draft' },
  ]);
  expect((await listReportCards(otherTeacher, sectionA)).section).toBeNull();
  const id = list.rows[0]?.cardId ?? '';

  await expect(saveRemarks(otherTeacher, { id, classTeacherRemark: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(saveRemarks(mathsTeacher, { id, principalRemark: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await saveRemarks(mathsTeacher, { id, classTeacherRemark: 'Consistent and careful.' });
  await saveRemarks(principal, { id, principalRemark: 'Well done.' });

  const [first = new Types.ObjectId(), second = new Types.ObjectId()] = students;
  expect(await getReportCard(parentOf(first), id)).toBeNull();
  expect(await getReportCard(otherTeacher, id)).toBeNull();
  expect(await getReportCard(otherSchool, id)).toBeNull();
  await expect(publishReportCards(otherSchool, sectionA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await publishReportCards(principal, sectionA)).toMatchObject({ published: 3 });
  await expect(publishReportCards(principal, sectionA)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

  expect(await getReportCard(parentOf(first), id)).toMatchObject({
    studentName: 'Asha Rao',
    classSection: '8-A',
    percent: 92.5,
    status: 'published',
    classTeacherRemark: 'Consistent and careful.',
    principalRemark: 'Well done.',
  });
  expect(await getReportCard(parentOf(second), id)).toBeNull();
  await expect(saveRemarks(principal, { id, principalRemark: 'Changed' })).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(await generateReportCards(admin, sectionA)).toMatchObject({ generated: 0, alreadyPublished: 3 });

  const printed = await listSectionCards(mathsTeacher, sectionA);
  expect(printed.cards.map((card) => card.studentName)).toEqual(['Asha Rao', 'Bela Rao', 'Chitra Rao']);
  await expect(listSectionCards(otherTeacher, sectionA)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const label = new Proxy({}, { get: (_target, key) => (typeof key === 'string' && key.endsWith('Value') || key === 'classRoll' ? () => String(key) : String(key)) });
  const pdf = await renderReportCardsPdf(printed.cards, label as ReportCardLabels);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.toString('latin1')).toContain('/Count 3');
});

it('lists and accepts marks for an optional subject only from the students who take it', async () => {
  const sanskrit = await Subject.create({ schoolId, name: 'Sanskrit', code: 'SKT', type: 'scholastic', isOptional: true });
  const year = await AcademicYear.findOne({ schoolId, status: 'current' }).orFail().lean();
  await TimetableSlot.create({
    schoolId,
    branchId: new Types.ObjectId(),
    academicYearId: year._id,
    sectionId: sectionA,
    day: 2,
    period: 1,
    subjectId: sanskrit._id,
    teacherId: mathsTeacher.staffId ?? new Types.ObjectId(),
  });
  const exam = await createExam(admin, { name: 'Unit test 2', type: 'unit_test', classIds: [classId] });
  await addSchedule(admin, ScheduleInput.parse({ examId: String(exam.id), classId, subjectId: String(sanskrit._id), date: '2026-12-02', maxMarks: '20', passMarks: '7' }));
  const paper = (await getExam(admin, String(exam.id)))?.schedules[0]?.id ?? '';

  expect((await getMarksSheet(admin, paper, sectionA)).students).toEqual([]);
  await Enrollment.updateOne({ schoolId, studentId: students[1] ?? new Types.ObjectId() }, { optionalSubjectIds: [sanskrit._id] });
  const sheet = await getMarksSheet(admin, paper, sectionA);
  expect(sheet.students.map((student) => student.id)).toEqual([String(students[1])]);

  const save = (studentId: Types.ObjectId | undefined) =>
    saveMarks(mathsTeacher, { examScheduleId: paper, sectionId: sectionA, entries: [{ studentId: String(studentId), marks: 12, isAbsent: false }] });
  await expect(save(students[0])).rejects.toMatchObject({ code: 'VALIDATION' });
  expect(await save(students[1])).toMatchObject({ saved: 1 });
});

it('ranks equal percentages together and skips the next position', () => {
  const ranks = rankAll(new Map([['a', 92.5], ['b', 80], ['c', 80], ['d', 41]]));
  expect([...ranks.values()]).toEqual([
    { position: 1, of: 4, percentile: 75 },
    { position: 2, of: 4, percentile: 25 },
    { position: 2, of: 4, percentile: 25 },
    { position: 4, of: 4, percentile: 0 },
  ]);
});
