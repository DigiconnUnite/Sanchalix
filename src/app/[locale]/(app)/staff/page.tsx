import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { StaffTable } from '@/features/hr/Staff';
import { allowed, type RequestContext } from '@/server/auth/context';
import { ListStaff } from '@/server/modules/hr/schemas';
import { listStaff } from '@/server/modules/hr/service';
import { pageContext } from '../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('hr');
  return { title: t('title') };
}

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('hr.staff.read');
  const params = await searchParams;
  const query = ListStaff.parse(params);
  const shared = {
    canCreate: allowed(ctx, 'hr.staff.create'),
    created: typeof params.created === 'string' ? params.created.slice(0, 120) : null,
    updated: typeof params.updated === 'string' ? params.updated.slice(0, 120) : null,
  };
  return (
    <Suspense key={JSON.stringify(query)} fallback={<StaffTable {...shared} data={null} />}>
      <StaffList ctx={ctx} query={query} shared={shared} />
    </Suspense>
  );
}

async function StaffList({
  ctx,
  query,
  shared,
}: {
  ctx: RequestContext;
  query: ListStaff;
  shared: { canCreate: boolean; created: string | null; updated: string | null };
}) {
  return <StaffTable {...shared} data={await listStaff(ctx, query)} />;
}
