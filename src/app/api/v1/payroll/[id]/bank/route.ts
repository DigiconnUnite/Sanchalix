import { getTranslations } from 'next-intl/server';
import { getContext } from '@/server/auth/context';
import { can } from '@/server/auth/permissions';
import { audit } from '@/server/audit';
import { csvResponse } from '@/server/csv';
import { bankFileRows } from '@/server/modules/hr/payroll';
import { Types } from 'mongoose';

/** The salary transfer file for the bank, for an approved or paid run. Opening it is logged: it holds account numbers. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 });
  if (!can(ctx.role, 'hr.payroll.read')) return Response.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  const { id } = await params;
  const file = await bankFileRows(ctx, id);
  if (!file) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  const t = await getTranslations('hr.payroll.bank');
  await audit(ctx, 'hr.payroll.bankFile', { type: 'payrollRun', id: new Types.ObjectId(id) }, { after: { rows: file.rows.length } });
  return csvResponse(`salary-${file.month}.csv`, [
    [t('employeeNo'), t('accountName'), t('accountNo'), t('ifsc'), t('amount')],
    ...file.rows,
  ]);
}
