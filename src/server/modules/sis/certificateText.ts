import 'server-only';
import { getTranslations } from 'next-intl/server';
import type { StudentCertificate } from './certificates';

const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'UTC' });
const day = (value: string) => (value ? date.format(new Date(`${value}T00:00:00Z`)) : '');

/** The certificate's title and its statement, worded the same on the page and in the PDF. */
export async function certificateText(certificate: StudentCertificate) {
  const t = await getTranslations('sis.certificates');
  const values = {
    name: certificate.name,
    relation: certificate.gender === 'female' || certificate.gender === 'male' ? certificate.gender : 'other',
    guardians: certificate.guardians || '—',
    admissionNo: certificate.admissionNo,
    classSection: certificate.classSection ?? '—',
    academicYear: certificate.academicYear || '—',
    dob: day(certificate.dob),
    purpose: certificate.purpose,
    conduct: certificate.conduct,
  };
  return {
    title: t(`types.${certificate.type}`),
    body: t(`body.${certificate.type}`, values),
    issuedOn: day(certificate.issuedOn),
  };
}
