import 'server-only';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { AcademicYear } from '@/server/models/academicYear';
import type { RequestContext } from '@/server/auth/context';
import { can } from '@/server/auth/permissions';
import { Class } from '@/server/models/class';
import { Enrollment } from '@/server/models/enrollment';
import { Exam, EXAM_TYPES, ExamSchedule, Mark } from '@/server/models/exam';
import { Section } from '@/server/models/section';
import { Student } from '@/server/models/student';
import { Subject } from '@/server/models/subject';
import { TimetableSlot } from '@/server/models/timetableSlot';
import { getCurrentYearId } from '@/server/modules/academics/queries';
import { activeBands, gradeFor } from './grading';

const E = 'exams.errors';
const Id = (key: string) => z.string().regex(/^[0-9a-f]{24}$/, `${E}.${key}`);
const isDuplicateKey = (error: unknown) => error instanceof Error && 'code' in error && error.code === 11000;

export const ExamInput = z.object({
  name: z.string().trim().min(1, `${E}.name`).max(80, `${E}.name`),
  type: z.enum(EXAM_TYPES, `${E}.type`),
  classIds: z.array(Id('classes')).min(1, `${E}.classes`).max(30, `${E}.classes`),
  termId: z.union([z.literal('').transform(() => undefined), Id('term')]).optional(),
});
export type ExamInput = z.infer<typeof ExamInput>;

export const ScheduleInput = z
  .object({
    examId: Id('notFound'),
    classId: Id('class'),
    subjectId: Id('subject'),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, `${E}.date`)
      .refine((date) => !Number.isNaN(Date.parse(date)), `${E}.date`),
    maxMarks: z.coerce.number(`${E}.maxMarks`).int(`${E}.maxMarks`).min(1, `${E}.maxMarks`).max(1000, `${E}.maxMarks`),
    passMarks: z.coerce.number(`${E}.passMarks`).int(`${E}.passMarks`).min(0, `${E}.passMarks`),
  })
  .refine(({ maxMarks, passMarks }) => passMarks <= maxMarks, { path: ['passMarks'], message: `${E}.passMarks` });
export type ScheduleInput = z.infer<typeof ScheduleInput>;

export const SaveMarks = z.object({
  examScheduleId: Id('notFound'),
  sectionId: Id('section'),
  entries: z
    .array(z.object({ studentId: Id('roster'), marks: z.number().min(0).nullable(), isAbsent: z.boolean() }))
    .min(1, `${E}.roster`)
    .max(200),
});
export type SaveMarks = z.infer<typeof SaveMarks>;

export const SubmitInput = z.object({ examScheduleId: Id('notFound'), sectionId: Id('section') });
export type SubmitInput = z.infer<typeof SubmitInput>;

export const LockInput = z
  .object({ examScheduleId: Id('notFound'), locked: z.boolean(), reason: z.string().trim().max(200).default('') })
  .refine(({ locked, reason }) => locked || reason.length > 0, { path: ['reason'], message: `${E}.reason` });
export type LockInput = z.infer<typeof LockInput>;
export const ExamId = Id('notFound');

type Option = { id: string; name: string };
export type ExamRow = {
  id: string;
  name: string;
  type: (typeof EXAM_TYPES)[number];
  classes: string;
  /** The term the exam counts towards, if the school uses terms. */
  term: string | null;
  papers: number;
  published: boolean;
};
export type ExamDetail = ExamRow & {
  timetablePublishedAt: string | null;
  classOptions: Option[];
  subjectOptions: Option[];
  schedules: {
    id: string;
    className: string;
    subject: string;
    date: string;
    maxMarks: number;
    passMarks: number;
    locked: boolean;
    entered: number;
    submittedSections: number;
    sectionCount: number;
  }[];
};
export type MarksSheet = {
  exam: Option & { published: boolean };
  paper: { id: string; className: string; subject: string; date: string; maxMarks: number; passMarks: number; locked: boolean };
  sections: Option[];
  section: Option | null;
  /** The section's marks were sent for review, so its teacher can no longer change them. */
  submitted: boolean;
  canEdit: boolean;
  canSubmit: boolean;
  students: { id: string; name: string; rollNo: number; marks: number | null; isAbsent: boolean; grade: string | null }[];
};

const namesOf = async (ctx: RequestContext, classIds: unknown[]) => {
  const classes = await Class.find({ schoolId: ctx.schoolId, _id: { $in: classIds } })
    .sort({ order: 1 })
    .select('name')
    .lean();
  return classes.map((schoolClass) => ({ id: String(schoolClass._id), name: schoolClass.name }));
};

/** The names of the current year's terms by id, for labelling exams. */
export async function termNames(ctx: RequestContext) {
  const year = await AcademicYear.findOne({ schoolId: ctx.schoolId, status: 'current' }).select('terms').lean();
  return new Map((year?.terms ?? []).map((term) => [String(term._id), term.name]));
}

export const listTerms = async (ctx: RequestContext) =>
  [...(await termNames(ctx))].map(([id, name]) => ({ id, name }));

export async function listExams(ctx: RequestContext): Promise<ExamRow[]> {
  const { schoolId } = ctx;
  const academicYearId = await getCurrentYearId(ctx);
  if (!academicYearId) return [];
  const exams = await Exam.find({ schoolId, academicYearId }).sort({ createdAt: -1 }).limit(100).lean();
  const [terms, classes, papers] = await Promise.all([
    termNames(ctx),
    namesOf(
      ctx,
      exams.flatMap((exam) => exam.classIds),
    ),
    ExamSchedule.aggregate<{ _id: unknown; papers: number }>([
      { $match: { schoolId, deletedAt: null, examId: { $in: exams.map((exam) => exam._id) } } },
      { $group: { _id: '$examId', papers: { $sum: 1 } } },
    ]),
  ]);
  const nameOf = new Map(classes.map(({ id, name }) => [id, name]));
  const papersOf = new Map(papers.map((row) => [String(row._id), row.papers]));
  return exams.map((exam) => ({
    id: String(exam._id),
    name: exam.name,
    type: exam.type,
    classes: classes
      .filter(({ id }) => exam.classIds.some((classId) => String(classId) === id))
      .map(({ id }) => nameOf.get(id))
      .join(', '),
    term: terms.get(String(exam.termId)) ?? null,
    papers: papersOf.get(String(exam._id)) ?? 0,
    published: exam.status === 'results_published',
  }));
}

export async function createExam(ctx: RequestContext, input: ExamInput) {
  const { schoolId } = ctx;
  const academicYearId = await getCurrentYearId(ctx);
  const valid = academicYearId
    ? await Class.countDocuments({ schoolId, academicYearId, _id: { $in: input.classIds } })
    : 0;
  if (!academicYearId || valid !== new Set(input.classIds).size) throw new AppError('NOT_FOUND', `${E}.classes`);
  if (input.termId && !(await termNames(ctx)).has(input.termId)) throw new AppError('NOT_FOUND', `${E}.term`);
  const { termId, ...details } = input;
  const exam = await Exam.create({
    schoolId,
    academicYearId,
    ...details,
    ...(termId && { termId }),
    createdBy: ctx.userId,
    updatedBy: ctx.userId,
  });
  return { id: exam._id, name: exam.name };
}

export async function getExam(ctx: RequestContext, id: string): Promise<ExamDetail | null> {
  const { schoolId } = ctx;
  const exam = Types.ObjectId.isValid(id) ? await Exam.findOne({ schoolId, _id: id }).lean() : null;
  if (!exam) return null;
  const schedules = await ExamSchedule.find({ schoolId, examId: exam._id }).sort({ date: 1 }).lean();
  const [classOptions, subjects, entered, sectionCounts] = await Promise.all([
    namesOf(ctx, exam.classIds),
    Subject.find({ schoolId }).sort({ name: 1 }).select('name').lean(),
    Mark.aggregate<{ _id: unknown; entered: number }>([
      { $match: { schoolId, deletedAt: null, examScheduleId: { $in: schedules.map((schedule) => schedule._id) } } },
      { $group: { _id: '$examScheduleId', entered: { $sum: 1 } } },
    ]),
    // Only sections with students sit a paper, so only they need to submit.
    Enrollment.aggregate<{ _id: unknown; count: number }>([
      { $match: { schoolId, deletedAt: null, status: 'active', classId: { $in: exam.classIds } } },
      { $group: { _id: { classId: '$classId', sectionId: '$sectionId' } } },
      { $group: { _id: '$_id.classId', count: { $sum: 1 } } },
    ]),
  ]);
  const sectionsOf = new Map(sectionCounts.map((row) => [String(row._id), row.count]));
  const className = new Map(classOptions.map(({ id: classId, name }) => [classId, name]));
  const subjectName = new Map(subjects.map((subject) => [String(subject._id), subject.name]));
  const enteredOf = new Map(entered.map((row) => [String(row._id), row.entered]));
  return {
    id: String(exam._id),
    name: exam.name,
    type: exam.type,
    classes: classOptions.map(({ name }) => name).join(', '),
    term: (await termNames(ctx)).get(String(exam.termId)) ?? null,
    papers: schedules.length,
    published: exam.status === 'results_published',
    timetablePublishedAt: exam.timetablePublishedAt ? exam.timetablePublishedAt.toISOString() : null,
    classOptions,
    subjectOptions: subjects.map((subject) => ({ id: String(subject._id), name: subject.name })),
    schedules: schedules.map((schedule) => ({
      id: String(schedule._id),
      className: className.get(String(schedule.classId)) ?? '',
      subject: subjectName.get(String(schedule.subjectId)) ?? '',
      date: schedule.date,
      maxMarks: schedule.maxMarks,
      passMarks: schedule.passMarks,
      locked: schedule.status === 'locked',
      entered: enteredOf.get(String(schedule._id)) ?? 0,
      submittedSections: schedule.submittedSectionIds.length,
      sectionCount: sectionsOf.get(String(schedule.classId)) ?? 0,
    })),
  };
}

export async function addSchedule(ctx: RequestContext, { examId, ...input }: ScheduleInput) {
  const { schoolId } = ctx;
  const [exam, subject] = await Promise.all([
    Exam.findOne({ schoolId, _id: examId }).select('classIds status').lean(),
    Subject.exists({ schoolId, _id: input.subjectId }),
  ]);
  if (!exam) throw new AppError('NOT_FOUND', `${E}.notFound`);
  if (exam.status === 'results_published') throw new AppError('BUSINESS_RULE', `${E}.published`);
  if (!exam.classIds.some((classId) => String(classId) === input.classId)) throw new AppError('NOT_FOUND', `${E}.class`);
  if (!subject) throw new AppError('NOT_FOUND', `${E}.subject`);
  try {
    const schedule = await ExamSchedule.create({
      schoolId,
      examId: exam._id,
      ...input,
      status: 'marks_open',
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    });
    return { id: schedule._id };
  } catch (error) {
    if (isDuplicateKey(error)) throw new AppError('CONFLICT', `${E}.paperExists`);
    throw error;
  }
}

/** Sections of the paper's class whose marks this user may enter or see: a teacher only where they teach the subject. */
async function paperAccess(ctx: RequestContext, scheduleId: string) {
  const { schoolId } = ctx;
  const schedule = Types.ObjectId.isValid(scheduleId)
    ? await ExamSchedule.findOne({ schoolId, _id: scheduleId }).lean()
    : null;
  if (!schedule) throw new AppError('NOT_FOUND', `${E}.notFound`);
  const [exam, all] = await Promise.all([
    Exam.findOne({ schoolId, _id: schedule.examId }).select('name status').lean(),
    Section.find({ schoolId, classId: schedule.classId }).sort({ displayName: 1 }).select('displayName').lean(),
  ]);
  if (!exam) throw new AppError('NOT_FOUND', `${E}.notFound`);
  let sections = all;
  if (ctx.scope === 'assigned') {
    const taught = ctx.staffId
      ? await TimetableSlot.distinct('sectionId', {
          schoolId,
          teacherId: ctx.staffId,
          subjectId: schedule.subjectId,
          sectionId: { $in: all.map((section) => section._id) },
        })
      : [];
    sections = all.filter((section) => taught.some((id) => id.equals(section._id)));
  }
  return { schedule, exam, sections };
}

export async function getMarksSheet(ctx: RequestContext, scheduleId: string, sectionId?: string): Promise<MarksSheet> {
  const { schoolId } = ctx;
  const { schedule, exam, sections } = await paperAccess(ctx, scheduleId);
  const section = sections.find((candidate) => String(candidate._id) === sectionId) ?? sections[0] ?? null;
  const [paperClass, subject, enrollments] = await Promise.all([
    Class.findOne({ schoolId, _id: schedule.classId }).select('name').lean(),
    Subject.findOne({ schoolId, _id: schedule.subjectId }).setOptions({ withDeleted: true }).select('name isOptional').lean(),
    section ? Enrollment.find({ schoolId, sectionId: section._id, status: 'active' }).sort({ rollNo: 1 }).select('studentId rollNo optionalSubjectIds').lean() : [],
  ]);
  // An optional subject is sat only by the students who were given it.
  const takers = subject?.isOptional
    ? enrollments.filter((enrollment) => enrollment.optionalSubjectIds.some((id) => id.equals(schedule.subjectId)))
    : enrollments;
  const ids = takers.map((enrollment) => enrollment.studentId);
  const [students, marks] = await Promise.all([
    Student.find({ schoolId, _id: { $in: ids } }).select('firstName lastName').lean(),
    Mark.find({ schoolId, examScheduleId: schedule._id, studentId: { $in: ids } }).select('studentId total isAbsent grade').lean(),
  ]);
  const nameOf = new Map(students.map((student) => [String(student._id), `${student.firstName} ${student.lastName ?? ''}`.trim()]));
  const markOf = new Map(marks.map((mark) => [String(mark.studentId), mark]));
  const locked = schedule.status === 'locked';
  const published = exam.status === 'results_published';
  const submitted = Boolean(section && schedule.submittedSectionIds.some((id) => id.equals(section._id)));
  const open = can(ctx.role, 'exams.mark.update') && Boolean(section) && !locked && !published;
  const option = (target: { _id: unknown; displayName: string }) => ({ id: String(target._id), name: target.displayName });
  return {
    exam: { id: String(exam._id), name: exam.name, published },
    paper: {
      id: String(schedule._id),
      className: paperClass?.name ?? '',
      subject: subject?.name ?? '',
      date: schedule.date,
      maxMarks: schedule.maxMarks,
      passMarks: schedule.passMarks,
      locked,
    },
    sections: sections.map(option),
    section: section && option(section),
    submitted,
    // The principal moderates submitted marks; the teacher who sent them can't change them any more.
    canEdit: open && (!submitted || can(ctx.role, 'exams.mark.approve')),
    canSubmit: open && !submitted,
    students: takers.map((enrollment) => {
      const id = String(enrollment.studentId);
      const mark = markOf.get(id);
      return {
        id,
        name: nameOf.get(id) ?? '',
        rollNo: enrollment.rollNo,
        marks: mark?.total ?? null,
        isAbsent: mark?.isAbsent ?? false,
        grade: mark?.grade ?? null,
      };
    }),
  };
}

export async function saveMarks(ctx: RequestContext, { examScheduleId, sectionId, entries }: SaveMarks) {
  const { schoolId } = ctx;
  const { schedule, exam, sections } = await paperAccess(ctx, examScheduleId);
  const section = sections.find((candidate) => String(candidate._id) === sectionId);
  if (!section) throw new AppError('NOT_FOUND', `${E}.section`);
  if (schedule.status === 'locked' || exam.status === 'results_published') {
    throw new AppError('BUSINESS_RULE', `${E}.locked`);
  }
  if (schedule.submittedSectionIds.some((id) => id.equals(section._id)) && !can(ctx.role, 'exams.mark.approve')) {
    throw new AppError('BUSINESS_RULE', `${E}.submitted`);
  }
  const optional = (await Subject.findOne({ schoolId, _id: schedule.subjectId }).select('isOptional').lean())?.isOptional;
  const enrolled = await Enrollment.distinct('studentId', {
    schoolId,
    sectionId: section._id,
    status: 'active',
    ...(optional && { optionalSubjectIds: schedule.subjectId }),
  });
  const roster = new Set(enrolled.map(String));
  const seen = new Set(entries.map((entry) => entry.studentId));
  if (seen.size !== entries.length || entries.some((entry) => !roster.has(entry.studentId))) {
    throw new AppError('VALIDATION', `${E}.roster`);
  }
  // Marks are whole or half numbers up to the paper's maximum. An absent student has no marks.
  const invalid = entries.find(
    ({ marks, isAbsent }) =>
      marks !== null && (isAbsent || marks > schedule.maxMarks || !Number.isInteger(marks * 2)),
  );
  if (invalid) throw new AppError('VALIDATION', `${E}.marks`, { max: schedule.maxMarks });

  const bands = await activeBands(ctx);
  const filled = entries.filter((entry) => entry.isAbsent || entry.marks !== null);
  const cleared = entries.filter((entry) => !entry.isAbsent && entry.marks === null);
  // bulkWrite skips the tenant plugin's query hooks, so every filter names the school itself.
  await Mark.bulkWrite([
    ...filled.map(({ studentId, marks, isAbsent }) => ({
      updateOne: {
        filter: { schoolId, examScheduleId: schedule._id, studentId: new Types.ObjectId(studentId) },
        update: {
          $set: {
            sectionId: section._id,
            total: marks,
            isAbsent,
            grade: marks === null ? null : gradeFor(marks, schedule.maxMarks, bands),
            enteredBy: ctx.userId,
            updatedBy: ctx.userId,
          },
          $setOnInsert: { createdBy: ctx.userId, deletedAt: null },
        },
        upsert: true,
      },
    })),
    ...cleared.map(({ studentId }) => ({
      deleteOne: { filter: { schoolId, examScheduleId: schedule._id, studentId: new Types.ObjectId(studentId) } },
    })),
  ]);
  return { id: schedule._id, section: section.displayName, saved: filled.length, cleared: cleared.length };
}

/** Sends a section's marks for review. Every student needs marks or an absent flag first. */
export async function submitMarks(ctx: RequestContext, { examScheduleId, sectionId }: SubmitInput) {
  const { schoolId } = ctx;
  const { schedule, exam, sections } = await paperAccess(ctx, examScheduleId);
  const section = sections.find((candidate) => String(candidate._id) === sectionId);
  if (!section) throw new AppError('NOT_FOUND', `${E}.section`);
  if (schedule.status === 'locked' || exam.status === 'results_published') throw new AppError('BUSINESS_RULE', `${E}.locked`);
  const optional = (await Subject.findOne({ schoolId, _id: schedule.subjectId }).select('isOptional').lean())?.isOptional;
  const takers = await Enrollment.find({
    schoolId,
    sectionId: section._id,
    status: 'active',
    ...(optional && { optionalSubjectIds: schedule.subjectId }),
  })
    .sort({ rollNo: 1 })
    .select('studentId rollNo')
    .lean();
  const done = new Set(
    (await Mark.distinct('studentId', { schoolId, examScheduleId: schedule._id, sectionId: section._id })).map(String),
  );
  const missing = takers.filter((taker) => !done.has(String(taker.studentId))).map((taker) => taker.rollNo);
  if (takers.length === 0) throw new AppError('BUSINESS_RULE', `${E}.roster`);
  if (missing.length > 0) {
    throw new AppError('BUSINESS_RULE', `${E}.incomplete`, { count: missing.length, rolls: missing.slice(0, 15).join(', ') });
  }
  const updated = await ExamSchedule.findOneAndUpdate(
    { schoolId, _id: schedule._id, status: { $ne: 'locked' }, submittedSectionIds: { $ne: section._id } },
    { $addToSet: { submittedSectionIds: section._id }, updatedBy: ctx.userId },
    { new: true },
  )
    .select('classId submittedSectionIds')
    .lean();
  if (!updated) throw new AppError('BUSINESS_RULE', `${E}.alreadySubmitted`);
  const sitting = await Enrollment.distinct('sectionId', { schoolId, classId: updated.classId, status: 'active' });
  const complete = sitting.every((id) => updated.submittedSectionIds.some((done) => done.equals(id)));
  if (complete) await ExamSchedule.updateOne({ schoolId, _id: schedule._id, status: 'marks_open' }, { status: 'submitted' });
  const [paperClass, subject] = await Promise.all([
    Class.findOne({ schoolId, _id: schedule.classId }).select('name').lean(),
    Subject.findOne({ schoolId, _id: schedule.subjectId }).setOptions({ withDeleted: true }).select('name').lean(),
  ]);
  return {
    id: schedule._id,
    examId: String(exam._id),
    section: section.displayName,
    className: paperClass?.name ?? '',
    subject: subject?.name ?? '',
    complete,
  };
}

export async function setLock(ctx: RequestContext, { examScheduleId, locked }: LockInput) {
  const paper = await ExamSchedule.findOne({ schoolId: ctx.schoolId, _id: examScheduleId }).select('examId').lean();
  if (!paper) throw new AppError('NOT_FOUND', `${E}.notFound`);
  // Published results are what families were shown, so their papers stay locked.
  if (!locked && (await Exam.exists({ schoolId: ctx.schoolId, _id: paper.examId, status: 'results_published' }))) {
    throw new AppError('BUSINESS_RULE', `${E}.published`);
  }
  const schedule = await ExamSchedule.findOneAndUpdate(
    { schoolId: ctx.schoolId, _id: examScheduleId, status: locked ? { $ne: 'locked' } : 'locked' },
    locked
      ? { status: 'locked', lockedBy: ctx.userId, lockedAt: new Date(), updatedBy: ctx.userId }
      : { status: 'marks_open', submittedSectionIds: [], lockedBy: null, lockedAt: null, updatedBy: ctx.userId },
  )
    .select('examId')
    .lean();
  if (!schedule) throw new AppError('BUSINESS_RULE', `${E}.lockState`);
  return { id: schedule._id };
}

/** Shows the papers to families. Pressing it again after a change tells them again. */
export async function publishTimetable(ctx: RequestContext, examId: string) {
  const { schoolId } = ctx;
  const exam = await Exam.findOne({ schoolId, _id: examId }).select('name status classIds').lean();
  if (!exam) throw new AppError('NOT_FOUND', `${E}.notFound`);
  if (exam.status === 'results_published') throw new AppError('BUSINESS_RULE', `${E}.published`);
  const papers = await ExamSchedule.countDocuments({ schoolId, examId: exam._id });
  if (papers === 0) throw new AppError('BUSINESS_RULE', `${E}.noPapers`);
  const publishedAt = new Date();
  await Exam.updateOne(
    { schoolId, _id: exam._id },
    { timetablePublishedAt: publishedAt, ...(exam.status === 'draft' && { status: 'scheduled' }), updatedBy: ctx.userId },
  );
  const sectionIds = await Section.distinct('_id', { schoolId, classId: { $in: exam.classIds } });
  return { id: exam._id, name: exam.name, papers, sectionIds: sectionIds.map(String), publishedAt };
}

export type UpcomingPaper = { exam: string; subject: string; date: string; maxMarks: number };

/** A class's papers from today on, in exams whose timetable is published. */
export async function upcomingPapers(ctx: RequestContext, classId: Types.ObjectId | undefined, today: string): Promise<UpcomingPaper[]> {
  const { schoolId } = ctx;
  if (!classId) return [];
  const exams = await Exam.find({ schoolId, classIds: classId, timetablePublishedAt: { $ne: null }, status: { $ne: 'results_published' } })
    .select('name')
    .lean();
  if (exams.length === 0) return [];
  const papers = await ExamSchedule.find({ schoolId, classId, examId: { $in: exams.map((exam) => exam._id) }, date: { $gte: today } })
    .sort({ date: 1 })
    .limit(30)
    .select('examId subjectId date maxMarks')
    .lean();
  const subjects = await Subject.find({ schoolId, _id: { $in: papers.map((paper) => paper.subjectId) } })
    .setOptions({ withDeleted: true })
    .select('name')
    .lean();
  const examName = new Map(exams.map((exam) => [String(exam._id), exam.name]));
  const subjectName = new Map(subjects.map((subject) => [String(subject._id), subject.name]));
  return papers.map((paper) => ({
    exam: examName.get(String(paper.examId)) ?? '',
    subject: subjectName.get(String(paper.subjectId)) ?? '',
    date: paper.date,
    maxMarks: paper.maxMarks,
  }));
}

/** Results go out only when every paper is locked, so nothing a family sees can still change. */
export async function publishResults(ctx: RequestContext, examId: string) {
  const { schoolId } = ctx;
  const [papers, open] = await Promise.all([
    ExamSchedule.countDocuments({ schoolId, examId }),
    ExamSchedule.countDocuments({ schoolId, examId, status: { $ne: 'locked' } }),
  ]);
  if (papers === 0) throw new AppError('BUSINESS_RULE', `${E}.noPapers`);
  if (open > 0) throw new AppError('BUSINESS_RULE', `${E}.notLocked`, { count: open });
  const exam = await Exam.findOneAndUpdate(
    { schoolId, _id: examId, status: { $ne: 'results_published' } },
    { status: 'results_published', updatedBy: ctx.userId },
  )
    .select('name classIds')
    .lean();
  if (!exam) throw new AppError('BUSINESS_RULE', `${E}.published`);
  const sectionIds = await Section.distinct('_id', { schoolId, classId: { $in: exam.classIds } });
  return { id: exam._id, name: exam.name, papers, sectionIds: sectionIds.map(String) };
}

export type StudentResult = {
  examId: string;
  exam: string;
  term?: string | null;
  papers: { subject: string; marks: number | null; maxMarks: number; isAbsent: boolean; grade: string | null; passed: boolean }[];
  total: number;
  maxTotal: number;
  percent: number | null;
};

/** A student's marks, exam by exam. Families pass `publishedOnly`; staff see marks as they are entered. */
export async function getStudentResults(
  ctx: RequestContext,
  studentId: string,
  publishedOnly: boolean,
  academicYearId?: Types.ObjectId,
) {
  const { schoolId } = ctx;
  const marks = await Mark.find({ schoolId, studentId }).select('examScheduleId total isAbsent grade').lean();
  const schedules = await ExamSchedule.find({ schoolId, _id: { $in: marks.map((mark) => mark.examScheduleId) } })
    .select('examId subjectId maxMarks passMarks date')
    .lean();
  const [exams, subjects] = await Promise.all([
    Exam.find({
      schoolId,
      _id: { $in: schedules.map((schedule) => schedule.examId) },
      ...(publishedOnly && { status: 'results_published' as const }),
      ...(academicYearId && { academicYearId }),
    })
      .sort({ createdAt: -1 })
      .select('name termId')
      .lean(),
    Subject.find({ schoolId, _id: { $in: schedules.map((schedule) => schedule.subjectId) } })
      .setOptions({ withDeleted: true })
      .select('name')
      .lean(),
  ]);
  const subjectName = new Map(subjects.map((subject) => [String(subject._id), subject.name]));
  const terms = await termNames(ctx);
  const markOf = new Map(marks.map((mark) => [String(mark.examScheduleId), mark]));
  return exams.map((exam): StudentResult => {
    const papers = schedules
      .filter((schedule) => schedule.examId.equals(exam._id))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((schedule) => {
        const mark = markOf.get(String(schedule._id));
        return {
          subject: subjectName.get(String(schedule.subjectId)) ?? '',
          marks: mark?.total ?? null,
          maxMarks: schedule.maxMarks,
          isAbsent: mark?.isAbsent ?? false,
          grade: mark?.grade ?? null,
          passed: (mark?.total ?? -1) >= schedule.passMarks,
        };
      });
    const total = papers.reduce((sum, paper) => sum + (paper.marks ?? 0), 0);
    const maxTotal = papers.reduce((sum, paper) => sum + paper.maxMarks, 0);
    return {
      examId: String(exam._id),
      exam: exam.name,
      term: terms.get(String(exam.termId)) ?? null,
      papers,
      total,
      maxTotal,
      percent: maxTotal ? Math.round((total / maxTotal) * 1000) / 10 : null,
    };
  });
}
