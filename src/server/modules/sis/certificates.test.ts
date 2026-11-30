import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { allowed, type RequestContext } from '@/server/auth/context';
import { connectDb } from '@/server/db/connect';
import { Certificate } from '@/server/models/certificate';
import { Guardian } from '@/server/models/guardian';
import { Student } from '@/server/models/student';
import { getCertificate, IssueCertificate, issueCertificate, isStudentCertificateLink, listOwnCertificates } from './certificates';

const schoolId = new Types.ObjectId();
const office: RequestContext = { userId: new Types.ObjectId(), name: 'Meena', role: 'school_admin', scope: 'school', schoolId };
let current: Types.ObjectId;
let former: Types.ObjectId;
let guardianId: Types.ObjectId;

const student = (admissionNo: string, status: 'active' | 'transferred') =>
  Student.create({
    schoolId,
    branchId: new Types.ObjectId(),
    admissionNo,
    firstName: admissionNo === 'A-1' ? 'Kabir' : 'Ria',
    lastName: 'Mehta',
    dob: '2014-05-01',
    gender: admissionNo === 'A-1' ? 'male' : 'female',
    guardianIds: [guardianId],
    primaryGuardianId: guardianId,
    status,
  });

beforeAll(async () => {
  await connectDb();
  await Certificate.init();
  guardianId = new Types.ObjectId();
  current = (await student('A-1', 'active'))._id;
  former = (await student('A-2', 'transferred'))._id;
  await Guardian.create({ _id: guardianId, schoolId, name: 'Anita Mehta', relation: 'mother', phone: '+919876543210', studentIds: [current] });
});

afterAll(() => mongoose.disconnect());

it('asks bonafide certificates for a purpose and character certificates for the conduct', () => {
  const fails = (input: object) => !IssueCertificate.safeParse({ studentId: String(current), ...input }).success;
  expect(fails({ type: 'bonafide', purpose: '' })).toBe(true);
  expect(fails({ type: 'character', conduct: '' })).toBe(true);
  expect(fails({ type: 'bonafide', purpose: 'a bank account' })).toBe(false);
});

it('numbers certificates by kind and year, and gives bonafide ones only to current students', async () => {
  const first = await issueCertificate(office, IssueCertificate.parse({ studentId: String(current), type: 'bonafide', purpose: 'a passport' }));
  const second = await issueCertificate(office, IssueCertificate.parse({ studentId: String(current), type: 'bonafide', purpose: 'a bank account' }));
  expect(first.certificateNo).toMatch(/^BON\/\d{4}\/0001$/);
  expect(second.certificateNo).toMatch(/^BON\/\d{4}\/0002$/);
  await expect(
    issueCertificate(office, IssueCertificate.parse({ studentId: String(former), type: 'bonafide', purpose: 'a passport' })),
  ).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  const character = await issueCertificate(office, IssueCertificate.parse({ studentId: String(former), type: 'character', conduct: 'Very good' }));
  expect(character.certificateNo).toMatch(/^CHR\/\d{4}\/0001$/);
});

it('shows a certificate to the office and the child’s parent, never to another family or school', async () => {
  const { id } = await issueCertificate(office, IssueCertificate.parse({ studentId: String(current), type: 'character', conduct: 'Good' }));
  const found = await getCertificate(office, id);
  expect(found).toMatchObject({ name: 'Kabir Mehta', guardians: 'Anita Mehta' });
  const [, , , schoolPart, idPart] = new URL(found?.verifyUrl ?? '').pathname.split('/');
  expect(isStudentCertificateLink(schoolPart ?? '', idPart ?? '', new URL(found?.verifyUrl ?? '').searchParams.get('s') ?? '')).toBe(true);

  const parent: RequestContext = { ...office, role: 'parent', scope: 'ward', guardianId };
  expect(await getCertificate(parent, id)).not.toBeNull();
  expect((await listOwnCertificates(parent)).length).toBeGreaterThan(0);
  expect(await getCertificate({ ...parent, guardianId: new Types.ObjectId() }, id)).toBeNull();
  expect(await getCertificate({ ...office, schoolId: new Types.ObjectId() }, id)).toBeNull();
});

it('keeps View as read-only, and personal data behind emergency access', () => {
  const until = new Date(Date.now() + 60_000);
  const viewing = { ...office, role: 'principal' as const, viewAs: { until, breakGlass: false } };
  expect(allowed(viewing, 'calendar.event.read')).toBe(true);
  expect(allowed(viewing, 'sis.student.read')).toBe(false);
  expect(allowed(viewing, 'calendar.event.update')).toBe(false);
  const emergency = { ...viewing, viewAs: { until, breakGlass: true } };
  expect(allowed(emergency, 'sis.student.read')).toBe(true);
  expect(allowed(emergency, 'sis.certificate.create')).toBe(false);
  expect(allowed(office, 'sis.certificate.create')).toBe(true);
});
