import { getTranslations } from 'next-intl/server';
import { FeeHeadsTable } from '@/features/fees/FeeHeads';
import { listFeeHeads } from '@/server/modules/fees/queries';
import { pageContext } from '../../pageContext';
import { allowed } from '@/server/auth/context';

export async function generateMetadata() {
  const t = await getTranslations('fees.heads');
  return { title: t('title') };
}

export default async function FeeHeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('fees.structure.read');
  const { created } = await searchParams;
  return (
    <FeeHeadsTable
      heads={await listFeeHeads(ctx)}
      canEdit={allowed(ctx, 'fees.structure.update')}
      created={typeof created === 'string' ? created.slice(0, 60) : null}
    />
  );
}
