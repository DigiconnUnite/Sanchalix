import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { SalaryForm } from '@/features/hr/Payroll';
import { getSalary } from '@/server/modules/hr/payroll';
import { pageContext } from '../../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('hr.payroll.salary');
  return { title: t('pageTitle') };
}

export default async function SalaryPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageContext('hr.payroll.create');
  const salary = await getSalary(ctx, (await params).id);
  if (!salary) notFound();
  return <SalaryForm salary={salary} />;
}
