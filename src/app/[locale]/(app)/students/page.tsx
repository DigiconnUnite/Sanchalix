import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { StudentsTable } from '@/features/sis/StudentsTable';
import { allowed, type RequestContext } from '@/server/auth/context';
import { listCurrentSections } from '@/server/modules/academics/queries';
import { countStudents, listStudents } from '@/server/modules/sis/queries';
import { ListStudents } from '@/server/modules/sis/schemas';
import { pageContext } from '../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('sis.students');
  return { title: t('title') };
}

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('sis.student.read');
  const query = ListStudents.parse(await searchParams);
  const canCreate = allowed(ctx, 'sis.student.create');
  const sections = await listCurrentSections(ctx);

  return (
    <Suspense
      key={JSON.stringify(query)}
      fallback={<StudentsTable status={query.status} canCreate={canCreate} sections={sections} data={null} />}
    >
      <Students ctx={ctx} query={query} canCreate={canCreate} sections={sections} />
    </Suspense>
  );
}

async function Students({
  ctx,
  query,
  canCreate,
  sections,
}: {
  ctx: RequestContext;
  query: ListStudents;
  canCreate: boolean;
  sections: { id: string; name: string }[];
}) {
  const [list, total] = await Promise.all([listStudents(ctx, query), countStudents(ctx, query.status)]);
  return (
    <StudentsTable status={query.status} canCreate={canCreate} sections={sections} data={{ ...list, total }} />
  );
}
