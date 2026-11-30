import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { todayIn } from '@/lib/dates';
import { env } from '@/lib/env';
import { DEFAULT_PAGE_SIZE, TableQuery } from '@/lib/tableQuery';
import { allowed, type RequestContext } from '@/server/auth/context';
import { paginate, textMatch } from '@/server/db/paginate';
import { AcademicYear } from '@/server/models/academicYear';
import { Certificate, CERTIFICATE_TYPES } from '@/server/models/certificate';
import { Counter } from '@/server/models/counter';
import { Enrollment } from '@/server/models/enrollment';
import { Guardian } from '@/server/models/guardian';
import { School } from '@/server/models/school';
import { Section } from '@/server/models/section';
import { Student } from '@/server/models/student';
import { ownStudentIds } from '@/server/modules/portal/own';
import { scopeFilter } from './queries';

const E = 'sis.certificates.errors';
const Id = z.string().regex(/^[0-9a-f]{24}$/, `${E}.notFound`);
const PREFIX = { bonafide: 'BON', character: 'CHR' } as const;

export const IssueCertificate = z
  .object({
    studentId: Id,
    type: z.enum(CERTIFICATE_TYPES, `${E}.type`),
    purpose: z.string().trim().max(120, `${E}.purpose`).default(''),
    conduct: z.string().trim().max(60, `${E}.conduct`).default(''),
  })
  .refine((input) => input.type !== 'bonafide' || input.purpose.length >= 3, { message: `${E}.purpose`, path: ['purpose'] })
  .refine((input) => input.type !== 'character' || input.conduct.length >= 2, { message: `${E}.conduct`, path: ['conduct'] });
export type IssueCertificate = z.infer<typeof IssueCertificate>;

export const ListCertificates = TableQuery.extend({ type: z.enum(['all', ...CERTIFICATE_TYPES]).catch('all') });
export type ListCertificates = z.infer<typeof ListCertificates>;

const sign = (schoolId: string, id: string) =>
  createHmac('sha256', env.AUTH_SECRET).update(`certificate:${schoolId}:${id}`).digest('base64url').slice(0, 22);

/** The address printed as a QR code on a certificate, so whoever is handed it can check it is real. */
export const studentCertificateUrl = (schoolId: string, id: string) =>
  `${env.APP_URL}/verify/certificate/${schoolId}/${id}?s=${sign(schoolId, id)}`;

/** True only for an address this server issued, so the ids in it can be trusted without a sign-in. */
export function isStudentCertificateLink(schoolId: string, id: string, signature: string) {
  const expected = sign(schoolId, id);
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export async function issueCertificate(ctx: RequestContext, input: IssueCertificate) {
  const { schoolId } = ctx;
  const student = await Student.findOne(await scopeFilter(ctx))
    .and([{ _id: input.studentId }])
    .select('firstName lastName admissionNo dob gender guardianIds currentEnrollmentId status')
    .lean();
  if (!student) throw new AppError('NOT_FOUND', `${E}.notFound`);
  // A bonafide certificate says the child studies here now, so it is only for a current student.
  if (input.type === 'bonafide' && student.status !== 'active') throw new AppError('BUSINESS_RULE', `${E}.notCurrent`);

  const [school, enrollment, guardians] = await Promise.all([
    School.findById(schoolId).select('timezone').lean(),
    Enrollment.findOne({ schoolId, _id: student.currentEnrollmentId }).select('sectionId academicYearId').lean(),
    Guardian.find({ schoolId, _id: { $in: student.guardianIds } }).select('name').lean(),
  ]);
  const [section, year] = await Promise.all([
    enrollment ? Section.findOne({ schoolId, _id: enrollment.sectionId }).select('displayName').lean() : null,
    enrollment ? AcademicYear.findOne({ schoolId, _id: enrollment.academicYearId }).select('label').lean() : null,
  ]);
  const issuedOn = todayIn(school?.timezone ?? 'Asia/Kolkata');
  const counter = await Counter.findOneAndUpdate(
    { _id: `${String(schoolId)}:certificate:${input.type}:${issuedOn.slice(0, 4)}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  const certificate = await Certificate.create({
    schoolId,
    studentId: student._id,
    type: input.type,
    certificateNo: `${PREFIX[input.type]}/${issuedOn.slice(0, 4)}/${String(counter.seq).padStart(4, '0')}`,
    issuedOn,
    ...(input.type === 'bonafide' ? { purpose: input.purpose } : { conduct: input.conduct }),
    snapshot: {
      name: `${student.firstName} ${student.lastName ?? ''}`.trim(),
      admissionNo: student.admissionNo,
      dob: student.dob,
      gender: student.gender,
      guardians: guardians.map((guardian) => guardian.name).join(', '),
      ...(section && { classSection: section.displayName }),
      ...(year && { academicYear: year.label }),
    },
    issuedBy: ctx.userId,
    issuerName: ctx.name,
  });
  return { id: String(certificate._id), certificateNo: certificate.certificateNo, studentId: String(student._id) };
}

const row = (certificate: {
  _id: unknown;
  type: string;
  certificateNo: string;
  issuedOn: string;
  studentId: unknown;
  snapshot?: { name: string; admissionNo: string; classSection?: string | null } | null;
}) => ({
  id: String(certificate._id),
  type: certificate.type as (typeof CERTIFICATE_TYPES)[number],
  certificateNo: certificate.certificateNo,
  issuedOn: certificate.issuedOn,
  studentId: String(certificate.studentId),
  name: certificate.snapshot?.name ?? '',
  admissionNo: certificate.snapshot?.admissionNo ?? '',
  classSection: certificate.snapshot?.classSection ?? null,
});
export type CertificateRow = ReturnType<typeof row>;

export async function listCertificates(ctx: RequestContext, query: ListCertificates) {
  const { rows, ...page } = await paginate(
    Certificate,
    {
      schoolId: ctx.schoolId,
      ...(query.type !== 'all' && { type: query.type }),
      ...(query.q && textMatch(query.q, ['certificateNo', 'snapshot.name', 'snapshot.admissionNo'])),
    },
    {
      sortField: 'createdAt',
      select: ['type', 'certificateNo', 'issuedOn', 'studentId', 'snapshot'],
      limit: query.pageSize ?? DEFAULT_PAGE_SIZE,
      cursor: query.cursor,
      descending: true,
    },
  );
  return { rows: rows.map(row), ...page };
}

/** A family's own certificates, for the portal. */
export async function listOwnCertificates(ctx: RequestContext) {
  const ids = await ownStudentIds(ctx);
  if (ids.length === 0) return [];
  const certificates = await Certificate.find({ schoolId: ctx.schoolId, studentId: { $in: ids } })
    .select('type certificateNo issuedOn studentId snapshot')
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  return certificates.map(row);
}

/** A certificate for its page or PDF: office staff who can see the student, or the student and their parents. */
export async function getCertificate(ctx: RequestContext, id: string) {
  if (!Types.ObjectId.isValid(id)) return null;
  const certificate = await Certificate.findOne({ schoolId: ctx.schoolId, _id: id }).lean();
  if (!certificate) return null;
  const office =
    allowed(ctx, 'sis.student.read') &&
    Boolean(await Student.exists({ ...(await scopeFilter(ctx).catch(() => ({ _id: null }))), _id: certificate.studentId }));
  const own = !office && (await ownStudentIds(ctx)).some((studentId) => studentId.equals(certificate.studentId));
  if (!office && !own) return null;
  const school = await School.findById(ctx.schoolId).select('name address affiliationNo').lean();
  const address = school?.address;
  return {
    ...row(certificate),
    purpose: certificate.purpose ?? '',
    conduct: certificate.conduct ?? '',
    dob: certificate.snapshot?.dob ?? '',
    gender: certificate.snapshot?.gender ?? '',
    guardians: certificate.snapshot?.guardians ?? '',
    academicYear: certificate.snapshot?.academicYear ?? '',
    issuerName: certificate.issuerName ?? '',
    schoolName: school?.name ?? '',
    schoolAddress: address ? [address.line1, address.line2, address.city, address.state, address.pincode].filter(Boolean).join(', ') : '',
    affiliationNo: school?.affiliationNo ?? null,
    verifyUrl: studentCertificateUrl(String(ctx.schoolId), String(certificate._id)),
  };
}
export type StudentCertificate = NonNullable<Awaited<ReturnType<typeof getCertificate>>>;
