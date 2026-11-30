import { getTranslations } from 'next-intl/server';
import { Reports } from '@/features/reports/Reports';
import { getExamResultsReport } from '@/server/modules/exams/results';
import { getAdmissionsReport, getStaffReport } from '@/server/modules/reports/service';
import { pageContext } from '../pageContext';
import { allowed } from '@/server/auth/context';

export async function generateMetadata() {
  const t = await getTranslations('reports');
  return { title: t('title') };
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('sis.admission.read');
  const seesStaff = allowed(ctx, 'hr.staff.read');
  const { exam } = await searchParams;
  const [t, admissions, staff, results] = await Promise.all([
    getTranslations('reports'),
    getAdmissionsReport(ctx),
    seesStaff ? getStaffReport(ctx) : undefined,
    allowed(ctx, 'exams.exam.read') ? getExamResultsReport(ctx, typeof exam === 'string' ? exam : undefined) : undefined,
  ]);
  const links = [
    ...(allowed(ctx, 'attendance.record.read') ? [{ href: '/attendance/report', text: t('links.attendance') }] : []),
    ...(allowed(ctx, 'fees.payment.read') ? [{ href: '/fees/reports', text: t('links.fees') }] : []),
    ...(allowed(ctx, 'fees.invoice.read') ? [{ href: '/fees/dues', text: t('links.dues') }] : []),
  ];
  return <Reports admissions={admissions} links={links} {...(staff && { staff })} {...(results && { results })} />;
}
