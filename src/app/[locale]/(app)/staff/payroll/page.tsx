import { getTranslations } from 'next-intl/server';
import { PayrollHome } from '@/features/hr/Payroll';
import { listPayrollRuns, listSalaries } from '@/server/modules/hr/payroll';
import { pageContext } from '../../pageContext';
import { allowed } from '@/server/auth/context';

export async function generateMetadata() {
  const t = await getTranslations('hr.payroll');
  return { title: t('title') };
}

export default async function PayrollPage() {
  const ctx = await pageContext('hr.payroll.read');
  const [runs, salaries] = await Promise.all([listPayrollRuns(ctx), listSalaries(ctx)]);
  return <PayrollHome runs={runs} salaries={salaries} canRun={allowed(ctx, 'hr.payroll.create')} />;
}
