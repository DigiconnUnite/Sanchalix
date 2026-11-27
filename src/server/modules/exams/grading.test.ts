import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { RequestContext } from '@/server/auth/context';
import { connectDb } from '@/server/db/connect';
import { Exam, ExamSchedule, Mark } from '@/server/models/exam';
import { GradingScheme } from '@/server/models/gradingScheme';
import { School } from '@/server/models/school';
import {
  activeBands,
  bandsAreContiguous,
  CBSE_BANDS,
  gradeFor,
  GradingInput,
  listGradingSchemes,
  saveGradingScheme,
  setDefaultGradingScheme,
} from './grading';

let admin: RequestContext;
const passFail = [
  { min: 40, max: 100, grade: 'P' },
  { min: 0, max: 39, grade: 'F' },
];

beforeAll(async () => {
  await connectDb();
  await GradingScheme.init();
  const code = `G${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const school = await School.create({
    organizationId: new Types.ObjectId(),
    name: `School ${code}`,
    code,
    board: 'CBSE',
    address: { line1: '1 Road', city: 'Bhopal', state: 'MP', pincode: '462001', country: 'IN' },
  });
  admin = { userId: new Types.ObjectId(), name: 'Admin', role: 'school_admin', scope: 'school', schoolId: school._id };
});

afterAll(() => mongoose.disconnect());

it('grades on the CBSE scale by default', () => {
  expect([95, 81, 50, 33, 32, 0].map((marks) => gradeFor(marks, 100))).toEqual(['A1', 'A2', 'C2', 'D', 'E', 'E']);
  expect(gradeFor(18.5, 20)).toBe('A1');
  expect(bandsAreContiguous(CBSE_BANDS)).toBe(true);
});

it('refuses bands with a gap, an overlap or a repeated grade', () => {
  const parse = (bands: unknown[]) => GradingInput.safeParse({ name: 'X', passPercent: 33, bands }).success;
  expect(parse(passFail)).toBe(true);
  expect(parse([{ min: 41, max: 100, grade: 'P' }, { min: 0, max: 39, grade: 'F' }])).toBe(false);
  expect(parse([{ min: 30, max: 100, grade: 'P' }, { min: 0, max: 39, grade: 'F' }])).toBe(false);
  expect(parse([{ min: 40, max: 99, grade: 'P' }, { min: 0, max: 39, grade: 'F' }])).toBe(false);
  expect(parse([{ min: 40, max: 100, grade: 'P' }, { min: 0, max: 39, grade: 'p' }])).toBe(false);
});

it('makes the first scheme the default and re-grades open marks, not locked ones', async () => {
  const exam = await Exam.create({
    schoolId: admin.schoolId,
    academicYearId: new Types.ObjectId(),
    name: 'Unit Test 1',
    type: 'unit_test',
    classIds: [new Types.ObjectId()],
  });
  const paper = (status: 'marks_open' | 'locked') =>
    ExamSchedule.create({
      schoolId: admin.schoolId,
      examId: exam._id,
      classId: new Types.ObjectId(),
      subjectId: new Types.ObjectId(),
      date: '2026-11-20',
      maxMarks: 50,
      passMarks: 17,
      status,
    });
  const [open, locked] = await Promise.all([paper('marks_open'), paper('locked')]);
  const mark = (examScheduleId: Types.ObjectId) =>
    Mark.create({ schoolId: admin.schoolId, examScheduleId, studentId: new Types.ObjectId(), sectionId: new Types.ObjectId(), total: 30, grade: 'B2' });
  const [openMark, lockedMark] = await Promise.all([mark(open._id), mark(locked._id)]);

  const saved = await saveGradingScheme(admin, GradingInput.parse({ name: 'Pass/Fail', passPercent: 40, bands: passFail }));
  expect(saved.isDefault).toBe(true);
  expect(saved.regraded).toBe(1);
  expect((await Mark.findOne({ schoolId: admin.schoolId, _id: openMark._id }).lean())?.grade).toBe('P');
  expect((await Mark.findOne({ schoolId: admin.schoolId, _id: lockedMark._id }).lean())?.grade).toBe('B2');
  expect((await activeBands(admin)).map((band) => band.grade)).toEqual(['P', 'F']);

  const second = await saveGradingScheme(admin, GradingInput.parse({ name: 'CBSE 9-point', passPercent: 33, bands: CBSE_BANDS }));
  expect(second.isDefault).toBe(false);
  await setDefaultGradingScheme(admin, String(second.id));
  expect((await Mark.findOne({ schoolId: admin.schoolId, _id: openMark._id }).lean())?.grade).toBe('C1');
  const rows = await listGradingSchemes(admin);
  expect(rows.find((row) => row.isDefault)?.name).toBe('CBSE 9-point');
});

it('rejects a duplicate name and another school’s scheme', async () => {
  await expect(
    saveGradingScheme(admin, GradingInput.parse({ name: 'Pass/Fail', passPercent: 40, bands: passFail })),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  const other = { ...admin, schoolId: new Types.ObjectId() };
  const [mine] = await listGradingSchemes(admin);
  await expect(setDefaultGradingScheme(other, String(mine?.id))).rejects.toMatchObject({ code: 'NOT_FOUND' });
});
