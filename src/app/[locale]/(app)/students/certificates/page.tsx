import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { CertificatesTable } from '@/features/sis/Certificates';
import type { RequestContext } from '@/server/auth/context';
import { ListCertificates, listCertificates } from '@/server/modules/sis/certificates';
import { pageContext } from '../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('sis.certificates');
  return { title: t('title') };
}

export default async function CertificatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('sis.certificate.create');
  const query = ListCertificates.parse(await searchParams);
  return (
    <Suspense key={JSON.stringify(query)} fallback={<CertificatesTable type={query.type} data={null} />}>
      <Certificates ctx={ctx} query={query} />
    </Suspense>
  );
}

async function Certificates({ ctx, query }: { ctx: RequestContext; query: ListCertificates }) {
  return <CertificatesTable type={query.type} data={await listCertificates(ctx, query)} />;
}
