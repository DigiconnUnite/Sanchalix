import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ExamView } from '@/features/exams/Exams';
import { getExam } from '@/server/modules/exams/service';
import { pageContext } from '../../pageContext';
import { allowed } from '@/server/auth/context';

export async function generateMetadata() {
  const t = await getTranslations('exams');
  return { title: t('title') };
}

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageContext('exams.exam.read');
  const exam = await getExam(ctx, (await params).id);
  if (!exam) notFound();
  return (
    <ExamView
      key={`${exam.schedules.length}:${exam.published}`}
      exam={exam}
      canEdit={allowed(ctx, 'exams.exam.update')}
      canLock={allowed(ctx, 'exams.mark.approve')}
      canPublish={allowed(ctx, 'exams.exam.publish')}
    />
  );
}
