import { getTranslations } from 'next-intl/server';
import { GradingSchemes } from '@/features/exams/GradingSchemes';
import { can } from '@/server/auth/permissions';
import { CBSE_BANDS, CBSE_PASS_PERCENT, listGradingSchemes, rankShown } from '@/server/modules/exams/grading';
import { pageContext } from '../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('exams.grading');
  return { title: t('title') };
}

export default async function GradingSchemesPage() {
  const ctx = await pageContext('exams.exam.read');
  const [schemes, showRank] = await Promise.all([listGradingSchemes(ctx), rankShown(ctx)]);
  return (
    <GradingSchemes
      schemes={schemes}
      showRank={showRank}
      starter={CBSE_BANDS}
      starterPass={CBSE_PASS_PERCENT}
      canEdit={can(ctx.role, 'exams.gradingScheme.update')}
    />
  );
}
