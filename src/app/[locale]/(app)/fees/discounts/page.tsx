import { getTranslations } from 'next-intl/server';
import { FeeDiscounts } from '@/features/fees/FeeDiscounts';
import { getDiscountRules } from '@/server/modules/fees/discounts';
import { pageContext } from '../../pageContext';
import { allowed } from '@/server/auth/context';

export async function generateMetadata() {
  const t = await getTranslations('fees.discounts');
  return { title: t('title') };
}

export default async function FeeDiscountsPage() {
  const ctx = await pageContext('fees.discount.read');
  return (
    <FeeDiscounts
      rules={await getDiscountRules(ctx)}
      canEdit={allowed(ctx, 'fees.discount.update')}
      canApprove={allowed(ctx, 'fees.discount.approve')}
    />
  );
}
