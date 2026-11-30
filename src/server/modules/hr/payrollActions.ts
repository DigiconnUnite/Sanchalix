'use server';

import 'server-only';
import { Types } from 'mongoose';
import { withAction } from '@/server/action';
import { audit } from '@/server/audit';
import { requirePermission } from '@/server/auth/context';
import {
  approvePayroll as approve,
  computePayroll as compute,
  markPayrollPaid as markPaid,
  Month,
  RunId,
  SalaryInput,
  saveSalary as save,
} from './payroll';

export async function saveSalary(input: unknown) {
  return withAction('hr.salary.update', async () => {
    const ctx = await requirePermission('hr.payroll.create');
    const data = SalaryInput.parse(input);
    await save(ctx, data);
    // Amounts and account numbers stay out of the log; it records only that they changed.
    await audit(ctx, 'hr.salary.update', { type: 'staff', id: new Types.ObjectId(data.id) }, {
      after: { components: data.components.length, effectiveFrom: data.effectiveFrom, bank: Boolean(data.bank.accountNo) },
    });
    return { saved: true };
  });
}

export async function computePayroll(input: unknown) {
  return withAction('hr.payroll.create', async () => {
    const ctx = await requirePermission('hr.payroll.create');
    const result = await compute(ctx, Month.parse(input));
    await audit(ctx, 'hr.payroll.create', { type: 'payrollRun', id: new Types.ObjectId(result.id) }, {
      after: { month: result.month, staff: result.staff, exceptions: result.exceptions },
    });
    return result;
  });
}

export async function approvePayroll(input: unknown) {
  return withAction('hr.payroll.approve', async () => {
    const ctx = await requirePermission('hr.payroll.approve');
    const id = RunId.parse(input);
    const run = await approve(ctx, id);
    await audit(ctx, 'hr.payroll.approve', { type: 'payrollRun', id: new Types.ObjectId(id) }, {
      before: { status: 'computed' },
      after: { status: 'approved', month: run.month },
    });
    return { month: run.month };
  });
}

export async function markPayrollPaid(input: unknown) {
  return withAction('hr.payroll.publish', async () => {
    const ctx = await requirePermission('hr.payroll.publish');
    const id = RunId.parse(input);
    const run = await markPaid(ctx, id);
    await audit(ctx, 'hr.payroll.publish', { type: 'payrollRun', id: new Types.ObjectId(id) }, {
      before: { status: 'approved' },
      after: { status: 'paid', month: run.month },
    });
    return { month: run.month };
  });
}
