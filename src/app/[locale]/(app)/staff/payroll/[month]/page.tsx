import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PayrollRunView } from '@/features/hr/Payroll';
import { getPayrollRun } from '@/server/modules/hr/payroll';
import { pageContext } from '../../../pageContext';
import { allowed } from '@/server/auth/context';

export async function generateMetadata() {
  const t = await getTranslations('hr.payroll');
  return { title: t('title') };
}

export default async function PayrollRunPage({ params }: { params: Promise<{ month: string }> }) {
  const ctx = await pageContext('hr.payroll.read');
  const run = await getPayrollRun(ctx, (await params).month);
  if (!run) notFound();
  return (
    <PayrollRunView
      run={run}
      canCompute={allowed(ctx, 'hr.payroll.create')}
      canApprove={allowed(ctx, 'hr.payroll.approve')}
      canPay={allowed(ctx, 'hr.payroll.publish')}
    />
  );
}
