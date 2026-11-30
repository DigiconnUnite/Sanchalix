import { getTranslations } from 'next-intl/server';
import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { School } from '@/server/models/school';
import { getPayslip } from '@/server/modules/hr/payroll';
import { renderPayslipPdf } from '@/server/modules/hr/payslipPdf';

const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 });
  try {
    // Someone else's payslip, or one not yet released, is answered as missing.
    const slip = await getPayslip(ctx, (await params).id);
    if (!slip) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    const [school, t] = await Promise.all([
      School.findById(ctx.schoolId).select('name').lean(),
      getTranslations('hr.payroll.pdf'),
    ]);
    const pdf = await renderPayslipPdf(
      { ...slip, schoolName: school?.name ?? '', monthLabel: monthLabel(slip.month) },
      {
        title: t('title'),
        employee: t('employee'),
        employeeNo: t('employeeNo'),
        designation: t('designation'),
        workingDays: t('workingDays'),
        lopDays: t('lopDays'),
        paidDays: t('paidDays'),
        earnings: t('earnings'),
        deductions: t('deductions'),
        gross: t('gross'),
        totalDeductions: t('totalDeductions'),
        net: t('net'),
        computer: t('computer'),
      },
    );
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="payslip-${slip.month}-${slip.employeeNo}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    if (error instanceof AppError) return Response.json({ error: { code: error.code } }, { status: 400 });
    throw error;
  }
}
