import { getTranslations } from 'next-intl/server';
import { getContext } from '@/server/auth/context';
import { getCertificate } from '@/server/modules/sis/certificates';
import { renderStudentCertificatePdf } from '@/server/modules/sis/studentCertificatePdf';
import { certificateText } from '@/server/modules/sis/certificateText';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 });
  // One the person may not see is answered as missing, so ids can't be probed.
  const certificate = await getCertificate(ctx, (await params).id);
  if (!certificate) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  const [t, text] = await Promise.all([getTranslations('sis.certificates.pdf'), certificateText(certificate)]);
  const pdf = await renderStudentCertificatePdf(certificate, {
    title: text.title,
    certificateNo: t('certificateNo'),
    date: t('date'),
    issuedOn: text.issuedOn,
    affiliationNo: t('affiliationNo'),
    body: text.body,
    classTeacher: t('classTeacher'),
    principal: t('principal'),
    verify: t('verify'),
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${certificate.certificateNo.replaceAll('/', '-')}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
