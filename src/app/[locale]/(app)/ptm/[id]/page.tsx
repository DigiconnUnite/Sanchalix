import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PtmView } from '@/features/comms/Ptm';
import { getPtm } from '@/server/modules/comms/ptm';
import { pageContext } from '../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('comms.ptm');
  return { title: t('title') };
}

export default async function PtmEventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('comms.ptm.read');
  const [{ id }, { student }] = await Promise.all([params, searchParams]);
  const ptm = await getPtm(ctx, id, typeof student === 'string' ? student : undefined);
  if (!ptm) notFound();
  return <PtmView key={`${ptm.id}:${ptm.student?.id ?? ''}`} ptm={ptm} />;
}
