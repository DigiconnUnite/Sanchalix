import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { HomeworkDetailView } from '@/features/homework/HomeworkDetail';
import { AppError } from '@/lib/appError';
import { getHomeworkDetail } from '@/server/modules/homework/submissions';
import { pageContext } from '../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('homework');
  return { title: t('title') };
}

export default async function HomeworkDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Staff open it by role and families by their child's section; the service decides, so no permission here.
  const ctx = await pageContext();
  const [{ id }, { student }] = await Promise.all([params, searchParams]);
  const homework = await getHomeworkDetail(ctx, id, typeof student === 'string' ? student : undefined).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'NOT_FOUND') return null;
    throw error;
  });
  if (!homework) notFound();
  return <HomeworkDetailView key={`${homework.id}:${homework.view.kind === 'family' ? homework.view.student.id : ''}`} homework={homework} />;
}
