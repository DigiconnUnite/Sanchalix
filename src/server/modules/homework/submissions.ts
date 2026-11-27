import 'server-only';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { daysBefore, todayIn } from '@/lib/dates';
import type { RequestContext } from '@/server/auth/context';
import { can } from '@/server/auth/permissions';
import { Enrollment } from '@/server/models/enrollment';
import { Homework } from '@/server/models/homework';
import { Notification } from '@/server/models/notification';
import { School } from '@/server/models/school';
import { Section } from '@/server/models/section';
import { Staff } from '@/server/models/staff';
import { Student } from '@/server/models/student';
import { Submission } from '@/server/models/submission';
import { Subject } from '@/server/models/subject';
import { User } from '@/server/models/user';
import { ownStudentIds } from '@/server/modules/portal/own';
import { detectFileKind, getFile, MAX_FILE_BYTES, putFile, removeFile, safeFileName } from '@/server/storage/store';

const E = 'homework.errors';
const Id = (key: string) => z.string().regex(/^[0-9a-f]{24}$/, `${E}.${key}`);
export const MAX_SUBMISSION_FILES = 5;

export const EvaluateInput = z.object({
  submissionId: Id('notFound'),
  marks: z.union([z.literal('').transform(() => undefined), z.coerce.number(`${E}.marks`).min(0, `${E}.marks`)]).optional(),
  feedback: z.string().trim().max(1000, `${E}.feedback`).default(''),
});
export type EvaluateInput = z.infer<typeof EvaluateInput>;

export type RosterStatus = 'pending' | 'missing' | 'submitted' | 'late' | 'evaluated';
type FileRef = { id: string; fileName: string };
export type SubmissionView = {
  id: string;
  text: string;
  attachments: FileRef[];
  submittedAt: string;
  isLate: boolean;
  status: 'submitted' | 'returned' | 'evaluated';
  marks: number | null;
  feedback: string;
};
export type HomeworkDetail = {
  id: string;
  title: string;
  instructions: string;
  subject: string;
  sections: string;
  teacher: string;
  assignedOn: string;
  dueOn: string;
  graded: boolean;
  maxMarks: number | null;
  allowLate: boolean;
  attachments: FileRef[];
  /** Past the due date with late work refused. */
  closed: boolean;
  isPastDue: boolean;
  view:
    | {
        kind: 'staff';
        canEvaluate: boolean;
        roster: {
          studentId: string;
          name: string;
          rollNo: number;
          section: string;
          status: RosterStatus;
          submission: SubmissionView | null;
        }[];
      }
    | {
        kind: 'family';
        children: { id: string; name: string }[];
        student: { id: string; name: string };
        canSubmit: boolean;
        submission: SubmissionView | null;
      };
};

const schoolToday = async (ctx: Pick<RequestContext, 'schoolId'>) =>
  todayIn((await School.findById(ctx.schoolId).select('timezone').lean())?.timezone ?? 'Asia/Kolkata');

const fullName = (student: { firstName: string; lastName?: string | null }) =>
  `${student.firstName} ${student.lastName ?? ''}`.trim();

type StoredSubmission = {
  _id: Types.ObjectId;
  text: string;
  attachments: { _id: Types.ObjectId; fileName: string }[];
  submittedAt: Date;
  isLate: boolean;
  status: 'submitted' | 'returned' | 'evaluated';
  evaluation?: { marks?: number | null; feedback?: string | null } | null;
};
const viewOf = (submission: StoredSubmission): SubmissionView => ({
  id: String(submission._id),
  text: submission.text,
  attachments: submission.attachments.map((file) => ({ id: String(file._id), fileName: file.fileName })),
  submittedAt: submission.submittedAt.toISOString(),
  isLate: submission.isLate,
  status: submission.status,
  marks: submission.evaluation?.marks ?? null,
  feedback: submission.evaluation?.feedback ?? '',
});

/**
 * Who may open a homework: the teacher who set it, the office and principal, and a student or parent whose child is
 * in one of its sections. Anyone else gets NOT_FOUND, so a homework's existence isn't revealed.
 */
async function access(ctx: RequestContext, homeworkId: string) {
  const { schoolId } = ctx;
  const homework = Types.ObjectId.isValid(homeworkId) ? await Homework.findOne({ schoolId, _id: homeworkId }).lean() : null;
  if (!homework) throw new AppError('NOT_FOUND', `${E}.notFound`);
  if (can(ctx.role, 'homework.assignment.read')) {
    const allowed = ctx.scope !== 'assigned' || Boolean(ctx.staffId?.equals(homework.teacherId));
    if (!allowed) throw new AppError('NOT_FOUND', `${E}.notFound`);
    return { homework, family: null };
  }
  const own = await ownStudentIds(ctx);
  const enrolled = own.length
    ? await Enrollment.find({ schoolId, studentId: { $in: own }, sectionId: { $in: homework.sectionIds }, status: 'active' })
        .select('studentId sectionId')
        .lean()
    : [];
  if (enrolled.length === 0) throw new AppError('NOT_FOUND', `${E}.notFound`);
  return { homework, family: enrolled };
}

export async function getHomeworkDetail(ctx: RequestContext, homeworkId: string, requestedStudent?: string): Promise<HomeworkDetail> {
  const { schoolId } = ctx;
  const { homework, family } = await access(ctx, homeworkId);
  const [subject, sections, teacher, today] = await Promise.all([
    Subject.findOne({ schoolId, _id: homework.subjectId }).setOptions({ withDeleted: true }).select('name').lean(),
    Section.find({ schoolId, _id: { $in: homework.sectionIds } }).select('displayName').lean(),
    Staff.findOne({ schoolId, _id: homework.teacherId }).setOptions({ withDeleted: true }).select('name').lean(),
    schoolToday(ctx),
  ]);
  const sectionName = new Map(sections.map((section) => [String(section._id), section.displayName]));
  const isPastDue = homework.dueOn < today;
  const closed = isPastDue && !homework.allowLate;
  const base = {
    id: String(homework._id),
    title: homework.title,
    instructions: homework.instructions,
    subject: subject?.name ?? '',
    sections: sections.map((section) => section.displayName).sort().join(', '),
    teacher: teacher?.name ?? '',
    assignedOn: homework.assignedOn,
    dueOn: homework.dueOn,
    graded: homework.graded,
    maxMarks: homework.graded ? (homework.maxMarks ?? null) : null,
    allowLate: homework.allowLate,
    attachments: (homework.attachments ?? []).map((file) => ({ id: String(file._id), fileName: file.fileName })),
    closed,
    isPastDue,
  };

  if (family) {
    const ids = family.map((enrollment) => enrollment.studentId);
    const students = await Student.find({ schoolId, _id: { $in: ids } }).select('firstName lastName').sort({ firstName: 1 }).lean();
    const children = students.map((student) => ({ id: String(student._id), name: fullName(student) }));
    const student = children.find((child) => child.id === requestedStudent) ?? children[0];
    if (!student) throw new AppError('NOT_FOUND', `${E}.notFound`);
    const submission = await Submission.findOne({ schoolId, homeworkId: homework._id, studentId: student.id }).lean();
    return {
      ...base,
      view: {
        kind: 'family',
        children,
        student,
        // Students hand in their own work; parents follow along.
        canSubmit:
          can(ctx.role, 'homework.submission.create') && !closed && submission?.status !== 'evaluated',
        submission: submission ? viewOf(submission) : null,
      },
    };
  }

  const [enrollments, submissions] = await Promise.all([
    Enrollment.find({ schoolId, sectionId: { $in: homework.sectionIds }, status: 'active' })
      .select('studentId sectionId rollNo')
      .lean(),
    Submission.find({ schoolId, homeworkId: homework._id }).lean(),
  ]);
  const students = await Student.find({ schoolId, _id: { $in: enrollments.map((enrollment) => enrollment.studentId) } })
    .select('firstName lastName')
    .lean();
  const nameOf = new Map(students.map((student) => [String(student._id), fullName(student)]));
  const submissionOf = new Map(submissions.map((submission) => [String(submission.studentId), submission]));
  const roster = enrollments
    .map((enrollment) => {
      const id = String(enrollment.studentId);
      const submission = submissionOf.get(id);
      const status: RosterStatus = !submission
        ? isPastDue
          ? 'missing'
          : 'pending'
        : submission.status === 'evaluated'
          ? 'evaluated'
          : submission.isLate
            ? 'late'
            : 'submitted';
      return {
        studentId: id,
        name: nameOf.get(id) ?? '',
        rollNo: enrollment.rollNo,
        section: sectionName.get(String(enrollment.sectionId)) ?? '',
        status,
        submission: submission ? viewOf(submission) : null,
      };
    })
    .sort((a, b) => a.section.localeCompare(b.section, 'en', { numeric: true }) || a.rollNo - b.rollNo);
  return {
    ...base,
    view: {
      kind: 'staff',
      canEvaluate: can(ctx.role, 'homework.submission.update') && Boolean(ctx.staffId?.equals(homework.teacherId)),
      roster,
    },
  };
}

/** Submitted and roster counts per homework, for the teacher's list ("28/40"). */
export async function submissionCounts(ctx: RequestContext, homework: { _id: Types.ObjectId; sectionIds: Types.ObjectId[] }[]) {
  const { schoolId } = ctx;
  const sectionIds = [...new Set(homework.flatMap((item) => item.sectionIds.map(String)))];
  const [submitted, sizes] = await Promise.all([
    Submission.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { schoolId, deletedAt: null, homeworkId: { $in: homework.map((item) => item._id) } } },
      { $group: { _id: '$homeworkId', count: { $sum: 1 } } },
    ]),
    Enrollment.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { schoolId, deletedAt: null, status: 'active', sectionId: { $in: sectionIds.map((id) => new Types.ObjectId(id)) } } },
      { $group: { _id: '$sectionId', count: { $sum: 1 } } },
    ]),
  ]);
  const submittedOf = new Map(submitted.map((row) => [String(row._id), row.count]));
  const sizeOf = new Map(sizes.map((row) => [String(row._id), row.count]));
  return new Map(
    homework.map((item) => [
      String(item._id),
      {
        submitted: submittedOf.get(String(item._id)) ?? 0,
        students: item.sectionIds.reduce((sum, id) => sum + (sizeOf.get(String(id)) ?? 0), 0),
      },
    ]),
  );
}

export type SubmitFiles = { fileName: string; bytes: Uint8Array }[];

/**
 * A student hands in text and up to five files, or changes what they handed in until it is evaluated. Files they
 * keep are listed in `keep`; the rest are removed. After the due date the work is marked late, or refused when the
 * teacher didn't allow late work.
 */
export async function submitHomework(
  ctx: RequestContext,
  homeworkId: string,
  { text, keep, files }: { text: string; keep: string[]; files: SubmitFiles },
) {
  const { schoolId } = ctx;
  if (ctx.role !== 'student' || !ctx.studentId) throw new AppError('FORBIDDEN', 'errors.forbidden');
  const { homework, family } = await access(ctx, homeworkId);
  const enrollment = family?.find((candidate) => candidate.studentId.equals(ctx.studentId));
  if (!enrollment) throw new AppError('NOT_FOUND', `${E}.notFound`);
  const today = await schoolToday(ctx);
  const isLate = homework.dueOn < today;
  if (isLate && !homework.allowLate) throw new AppError('BUSINESS_RULE', `${E}.closed`, { date: homework.dueOn });

  const existing = await Submission.findOne({ schoolId, homeworkId: homework._id, studentId: ctx.studentId }).lean();
  if (existing?.status === 'evaluated') throw new AppError('BUSINESS_RULE', `${E}.evaluated`);
  const kept = (existing?.attachments ?? []).filter((file) => keep.includes(String(file._id)));
  const kinds = files.map((file) => detectFileKind(file.bytes));
  if (kinds.some((kind) => !kind) || files.some((file) => file.bytes.length > MAX_FILE_BYTES)) {
    throw new AppError('VALIDATION', `${E}.submissionFile`);
  }
  if (kept.length + files.length > MAX_SUBMISSION_FILES) {
    throw new AppError('BUSINESS_RULE', `${E}.tooManyFiles`, { max: MAX_SUBMISSION_FILES });
  }
  const body = text.trim().slice(0, 4000);
  if (!body && kept.length + files.length === 0) throw new AppError('VALIDATION', `${E}.emptySubmission`);

  const added = await Promise.all(
    files.map(async (file, index) => {
      const kind = kinds[index] as NonNullable<(typeof kinds)[number]>;
      const key = `${schoolId.toString()}/${String(homework._id)}/${randomUUID()}.${kind.ext}`;
      await putFile(key, file.bytes);
      return { key, fileName: safeFileName(file.fileName, kind.ext), mime: kind.mime, size: file.bytes.length };
    }),
  );
  const submission = await Submission.findOneAndUpdate(
    { schoolId, homeworkId: homework._id, studentId: ctx.studentId, status: { $ne: 'evaluated' } },
    {
      $set: {
        sectionId: enrollment.sectionId,
        text: body,
        attachments: [...kept, ...added],
        submittedAt: new Date(),
        isLate,
        status: 'submitted',
        updatedBy: ctx.userId,
      },
      $setOnInsert: { createdBy: ctx.userId, deletedAt: null },
    },
    { upsert: true, new: true },
  ).lean();
  const removed = (existing?.attachments ?? []).filter((file) => !keep.includes(String(file._id)));
  await Promise.all(removed.map((file) => removeFile(file.key)));
  const teacher = await Staff.findOne({ schoolId, _id: homework.teacherId }).setOptions({ withDeleted: true }).select('name').lean();
  return { id: submission._id, homeworkId: homework._id, isLate, files: submission.attachments.length, teacher: teacher?.name ?? '' };
}

/** The teacher who set the homework gives marks (when graded) and feedback. */
export async function evaluateSubmission(ctx: RequestContext, { submissionId, marks, feedback }: EvaluateInput) {
  const { schoolId } = ctx;
  const submission = await Submission.findOne({ schoolId, _id: submissionId }).select('homeworkId studentId').lean();
  const homework = submission
    ? await Homework.findOne({ schoolId, _id: submission.homeworkId }).select('teacherId graded maxMarks title').lean()
    : null;
  if (!submission || !homework || !ctx.staffId?.equals(homework.teacherId)) throw new AppError('NOT_FOUND', `${E}.notFound`);
  if (homework.graded) {
    const max = homework.maxMarks ?? 0;
    if (marks === undefined || marks > max || !Number.isInteger(marks * 2)) {
      throw new AppError('VALIDATION', `${E}.marks`, { max });
    }
  } else if (marks !== undefined) {
    throw new AppError('VALIDATION', `${E}.notGraded`);
  }
  await Submission.updateOne(
    { schoolId, _id: submission._id },
    {
      status: 'evaluated',
      evaluation: { ...(marks !== undefined && { marks }), feedback, evaluatedBy: ctx.userId, evaluatedAt: new Date() },
      updatedBy: ctx.userId,
    },
  );
  return { id: submission._id, homeworkId: homework._id, studentId: submission.studentId, title: homework.title };
}

/** A submitted file, for the student and their parents, the teacher who set the homework, and the office. */
export async function readSubmissionFile(ctx: RequestContext, submissionId: string, fileId: string) {
  const { schoolId } = ctx;
  if (!Types.ObjectId.isValid(submissionId) || !Types.ObjectId.isValid(fileId)) throw new AppError('NOT_FOUND', `${E}.notFound`);
  const submission = await Submission.findOne({ schoolId, _id: submissionId }).lean();
  const file = submission?.attachments.find((candidate) => String(candidate._id) === fileId);
  if (!submission || !file) throw new AppError('NOT_FOUND', `${E}.notFound`);
  const { family } = await access(ctx, String(submission.homeworkId));
  if (family && !family.some((enrollment) => enrollment.studentId.equals(submission.studentId))) {
    throw new AppError('NOT_FOUND', `${E}.notFound`);
  }
  return { fileName: file.fileName, mime: file.mime, bytes: await getFile(file.key) };
}

/**
 * In the evening before a due date, students who haven't handed the homework in get an in-app reminder. The
 * dedupe key makes every later run of the scheduler a no-op for the same homework and student.
 */
export async function remindDueTomorrow(
  schoolId: Types.ObjectId,
  titleFor: (title: string) => string,
  now = new Date(),
  fromHour = 17,
) {
  const school = await School.findById(schoolId).select('timezone').lean();
  const timeZone = school?.timezone ?? 'Asia/Kolkata';
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < fromHour) return 0;
  const tomorrow = daysBefore(todayIn(timeZone, now), -1);
  const due = await Homework.find({ schoolId, dueOn: tomorrow, status: 'published' }).select('title sectionIds').lean();
  let sent = 0;
  for (const homework of due) {
    const [enrolled, handedIn] = await Promise.all([
      Enrollment.distinct('studentId', { schoolId, sectionId: { $in: homework.sectionIds }, status: 'active' }),
      Submission.distinct('studentId', { schoolId, homeworkId: homework._id }),
    ]);
    const done = new Set(handedIn.map(String));
    const waiting = enrolled.filter((id) => !done.has(String(id)));
    if (waiting.length === 0) continue;
    const users = await User.find({ status: 'active', roles: { $elemMatch: { schoolId } }, studentId: { $in: waiting } })
      .select('_id')
      .lean();
    const result = await Notification.insertMany(
      users.map((user) => ({
        schoolId,
        userId: user._id,
        category: 'homework' as const,
        title: titleFor(homework.title),
        link: `/homework/${String(homework._id)}`,
        deliveries: [{ channel: 'in_app' as const, status: 'sent' as const, at: new Date() }],
        dedupeKey: `homework-reminder:${String(homework._id)}:${String(user._id)}`,
      })),
      { ordered: false, throwOnValidationError: false },
    ).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 11000) return [];
      throw error;
    });
    sent += Array.isArray(result) ? result.length : 0;
  }
  return sent;
}
