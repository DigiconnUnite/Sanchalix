import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PayrollRunView } from '@/features/hr/Payroll';
import { can } from '@/server/auth/permissions';
import { getPayrollRun } from '@/server/modules/hr/payroll';
import { pageContext } from '../../../pageContext';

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
      canCompute={can(ctx.role, 'hr.payroll.create')}
      canApprove={can(ctx.role, 'hr.payroll.approve')}
      canPay={can(ctx.role, 'hr.payroll.publish')}
    />
  );
}
