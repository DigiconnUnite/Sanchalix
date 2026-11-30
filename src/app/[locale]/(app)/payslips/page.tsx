import { getTranslations } from 'next-intl/server';
import { MyPayslips } from '@/features/hr/Payroll';
import { listMyPayslips } from '@/server/modules/hr/payroll';
import { pageContext } from '../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('hr.payroll');
  return { title: t('mineTitle') };
}

export default async function PayslipsPage() {
  const ctx = await pageContext('hr.payslip.read');
  return <MyPayslips rows={await listMyPayslips(ctx)} hasStaffRecord={Boolean(ctx.staffId)} />;
}
