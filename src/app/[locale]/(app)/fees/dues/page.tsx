import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { DuesTable } from '@/features/fees/DuesTable';
import { allowed, type RequestContext } from '@/server/auth/context';
import { listDues } from '@/server/modules/fees/queries';
import { ListDues } from '@/server/modules/fees/schemas';
import { pageContext } from '../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('fees.dues');
  return { title: t('title') };
}

export default async function DuesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('fees.invoice.read');
  const query = ListDues.parse(await searchParams);
  const canCollect = allowed(ctx, 'fees.payment.create');
  return (
    <Suspense
      key={JSON.stringify(query)}
      fallback={<DuesTable ageing={query.ageing} canCollect={canCollect} data={null} />}
    >
      <Dues ctx={ctx} query={query} canCollect={canCollect} />
    </Suspense>
  );
}

async function Dues({ ctx, query, canCollect }: { ctx: RequestContext; query: ListDues; canCollect: boolean }) {
  return (
    <DuesTable
      ageing={query.ageing}
     
      canCollect={canCollect}
      data={await listDues(ctx, query)}
    />
  );
}
