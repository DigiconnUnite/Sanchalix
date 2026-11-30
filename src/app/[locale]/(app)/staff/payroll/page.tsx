import { getTranslations } from 'next-intl/server';
import { PayrollHome } from '@/features/hr/Payroll';
import { can } from '@/server/auth/permissions';
import { listPayrollRuns, listSalaries } from '@/server/modules/hr/payroll';
import { pageContext } from '../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('hr.payroll');
  return { title: t('title') };
}

export default async function PayrollPage() {
  const ctx = await pageContext('hr.payroll.read');
  const [runs, salaries] = await Promise.all([listPayrollRuns(ctx), listSalaries(ctx)]);
  return <PayrollHome runs={runs} salaries={salaries} canRun={can(ctx.role, 'hr.payroll.create')} />;
}
