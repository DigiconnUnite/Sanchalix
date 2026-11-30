import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { CertificateView } from '@/features/sis/Certificates';
import { getCertificate } from '@/server/modules/sis/certificates';
import { certificateText } from '@/server/modules/sis/certificateText';
import { pageContext } from '../../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('sis.certificates');
  return { title: t('title') };
}

export default async function CertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageContext('sis.student.read');
  const certificate = await getCertificate(ctx, (await params).id);
  if (!certificate) notFound();
  const text = await certificateText(certificate);
  return <CertificateView certificate={certificate} title={text.title} body={text.body} />;
}
