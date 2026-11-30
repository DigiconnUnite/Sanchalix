import 'server-only';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import type { RequestContext } from '@/server/auth/context';
import { Exam, ExamSchedule, Mark } from '@/server/models/exam';
import { GradingScheme } from '@/server/models/gradingScheme';
import { School } from '@/server/models/school';

const E = 'exams.grading.errors';
const Id = z.string().regex(/^[0-9a-f]{24}$/, `${E}.notFound`);

export type Band = { min: number; max: number; grade: string; gradePoint?: number | undefined; descriptor?: string | undefined };

// CBSE's 9-point scale, used until a school sets its own default scheme.
export const CBSE_BANDS: Band[] = [
  { min: 91, max: 100, grade: 'A1', gradePoint: 10 },
  { min: 81, max: 90, grade: 'A2', gradePoint: 9 },
  { min: 71, max: 80, grade: 'B1', gradePoint: 8 },
  { min: 61, max: 70, grade: 'B2', gradePoint: 7 },
  { min: 51, max: 60, grade: 'C1', gradePoint: 6 },
  { min: 41, max: 50, grade: 'C2', gradePoint: 5 },
  { min: 33, max: 40, grade: 'D', gradePoint: 4 },
  { min: 0, max: 32, grade: 'E', gradePoint: 0 },
];
export const CBSE_PASS_PERCENT = 33;

/** Percent is rounded to a whole number, so whole-number bands cover every score. */
export const gradeFor = (marks: number, maxMarks: number, bands: Band[] = CBSE_BANDS) => {
  const percent = Math.round((marks / maxMarks) * 100);
  return bands.find(({ min, max }) => percent >= min && percent <= max)?.grade ?? bands.at(-1)?.grade ?? '';
};

/** Bands sorted high to low must run from 100 down to 0 with no gap or overlap. */
export const bandsAreContiguous = (bands: Band[]) => {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  return (
    sorted[0]?.max === 100 &&
    sorted.at(-1)?.min === 0 &&
    sorted.every((band, index) => band.min <= band.max && (index === 0 || band.max === (sorted[index - 1]?.min ?? 0) - 1))
  );
};

const BandInput = z.object({
  min: z.coerce.number(`${E}.bands`).int(`${E}.bands`).min(0, `${E}.bands`).max(100, `${E}.bands`),
  max: z.coerce.number(`${E}.bands`).int(`${E}.bands`).min(0, `${E}.bands`).max(100, `${E}.bands`),
  grade: z.string().trim().min(1, `${E}.grade`).max(4, `${E}.grade`),
  gradePoint: z.union([z.literal('').transform(() => undefined), z.coerce.number().min(0).max(10)]).optional(),
  descriptor: z.string().trim().max(40).optional(),
});

export const GradingInput = z.object({
  id: Id.optional(),
  name: z.string().trim().min(1, `${E}.name`).max(60, `${E}.name`),
  passPercent: z.coerce.number(`${E}.passPercent`).int(`${E}.passPercent`).min(0, `${E}.passPercent`).max(100, `${E}.passPercent`),
  bands: z
    .array(BandInput)
    .min(2, `${E}.bands`)
    .max(12, `${E}.bands`)
    .refine(bandsAreContiguous, `${E}.bands`)
    .refine((bands) => new Set(bands.map((band) => band.grade.toUpperCase())).size === bands.length, `${E}.duplicateGrade`),
});
export type GradingInput = z.infer<typeof GradingInput>;
export const GradingSchemeId = Id;

export type GradingSchemeRow = { id: string; name: string; passPercent: number; bands: Band[]; isDefault: boolean };

type StoredBand = { min: number; max: number; grade: string; gradePoint?: number | null | undefined; descriptor?: string | null | undefined };
const sortBands = (bands: StoredBand[]): Band[] =>
  bands
    .map(({ min, max, grade, gradePoint, descriptor }) => ({
      min,
      max,
      grade,
      ...(gradePoint != null && { gradePoint }),
      ...(descriptor && { descriptor }),
    }))
    .sort((a, b) => b.min - a.min);

export async function listGradingSchemes(ctx: RequestContext): Promise<GradingSchemeRow[]> {
  const [schemes, school] = await Promise.all([
    GradingScheme.find({ schoolId: ctx.schoolId }).sort({ name: 1 }).lean(),
    School.findById(ctx.schoolId).select('settings.defaultGradingSchemeId').lean(),
  ]);
  const defaultId = String(school?.settings?.defaultGradingSchemeId);
  return schemes.map((scheme) => ({
    id: String(scheme._id),
    name: scheme.name,
    passPercent: scheme.passPercent,
    bands: sortBands(scheme.bands),
    isDefault: String(scheme._id) === defaultId,
  }));
}

/** The bands every new grade uses: the school's default scheme, or CBSE's 9-point scale. */
export async function activeBands(ctx: RequestContext): Promise<Band[]> {
  const school = await School.findById(ctx.schoolId).select('settings.defaultGradingSchemeId').lean();
  const id = school?.settings?.defaultGradingSchemeId;
  const scheme = id ? await GradingScheme.findOne({ schoolId: ctx.schoolId, _id: id }).select('bands').lean() : null;
  return scheme ? sortBands(scheme.bands) : CBSE_BANDS;
}

/** Re-grades marks still open to change. Locked papers and published results keep the grades families were shown. */
async function regradeOpenMarks(ctx: RequestContext) {
  const { schoolId } = ctx;
  const bands = await activeBands(ctx);
  const published = (await Exam.find({ schoolId, status: 'results_published' }).select('_id').lean()).map((exam) => exam._id);
  const papers = await ExamSchedule.find({ schoolId, status: { $ne: 'locked' }, examId: { $nin: published } })
    .select('maxMarks')
    .lean();
  if (papers.length === 0) return 0;
  const maxOf = new Map(papers.map((paper) => [String(paper._id), paper.maxMarks]));
  const marks = await Mark.find({ schoolId, examScheduleId: { $in: papers.map((paper) => paper._id) }, total: { $ne: null } })
    .select('examScheduleId total grade')
    .lean();
  const changes = marks.flatMap((mark) => {
    const grade = gradeFor(mark.total as number, maxOf.get(String(mark.examScheduleId)) ?? 1, bands);
    return grade === mark.grade ? [] : [{ updateOne: { filter: { schoolId, _id: mark._id }, update: { $set: { grade } } } }];
  });
  if (changes.length) await Mark.bulkWrite(changes);
  return changes.length;
}

export async function saveGradingScheme(ctx: RequestContext, { id, ...input }: GradingInput) {
  const { schoolId } = ctx;
  const data = { ...input, bands: sortBands(input.bands) };
  try {
    const scheme = id
      ? await GradingScheme.findOneAndUpdate({ schoolId, _id: id }, { ...data, updatedBy: ctx.userId }, { new: true })
          .select('name')
          .lean()
      : (await GradingScheme.create({ schoolId, ...data, createdBy: ctx.userId, updatedBy: ctx.userId })).toObject();
    if (!scheme) throw new AppError('NOT_FOUND', `${E}.notFound`);
    // A school's first scheme becomes its default, so the scheme it just made is the one grades use.
    const madeDefault = await School.updateOne(
      { _id: schoolId, 'settings.defaultGradingSchemeId': null },
      { 'settings.defaultGradingSchemeId': scheme._id },
    );
    const isDefault =
      madeDefault.modifiedCount > 0 ||
      Boolean(await School.exists({ _id: schoolId, 'settings.defaultGradingSchemeId': scheme._id }));
    const regraded = isDefault ? await regradeOpenMarks(ctx) : 0;
    return { id: scheme._id as Types.ObjectId, name: scheme.name, isDefault, regraded };
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 11000) throw new AppError('CONFLICT', `${E}.nameTaken`);
    throw error;
  }
}

export const RankInput = z.boolean();

export async function rankShown(ctx: RequestContext) {
  return Boolean((await School.findById(ctx.schoolId).select('settings.showRank').lean())?.settings?.showRank);
}

export async function setRankShown(ctx: RequestContext, show: boolean) {
  await School.updateOne({ _id: ctx.schoolId }, { 'settings.showRank': show });
  return { show };
}

export async function setDefaultGradingScheme(ctx: RequestContext, id: string) {
  const scheme = await GradingScheme.findOne({ schoolId: ctx.schoolId, _id: id }).select('name').lean();
  if (!scheme) throw new AppError('NOT_FOUND', `${E}.notFound`);
  await School.updateOne({ _id: ctx.schoolId }, { 'settings.defaultGradingSchemeId': scheme._id });
  return { id: scheme._id, name: scheme.name, regraded: await regradeOpenMarks(ctx) };
}
