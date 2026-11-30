import 'server-only';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { todayIn } from '@/lib/dates';
import { toMinor } from '@/lib/money';
import type { RequestContext } from '@/server/auth/context';
import { can } from '@/server/auth/permissions';
import { Branch } from '@/server/models/branch';
import { LeaveRequest } from '@/server/models/leaveRequest';
import { MONTH, PayrollRun, Payslip } from '@/server/models/payroll';
import { Staff } from '@/server/models/staff';
import { StaffAttendance } from '@/server/models/staffAttendance';

const E = 'hr.payroll.errors';
const Id = z.string().regex(/^[0-9a-f]{24}$/, `${E}.notFound`);

export const Month = z.string().regex(MONTH, `${E}.month`);
export const RunId = Id;

const Component = z.object({
  name: z.string().trim().min(1, `${E}.componentName`).max(40, `${E}.componentName`),
  type: z.enum(['earning', 'deduction'], `${E}.componentType`),
  amount: z
    .string()
    .transform((value, issue) => toMinor(value) ?? (issue.addIssue({ code: 'custom', message: `${E}.amount` }), z.NEVER)),
});

export const SalaryInput = z
  .object({
    id: Id,
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${E}.effectiveFrom`),
    components: z.array(Component).max(20, `${E}.tooManyComponents`),
    bank: z.object({
      name: z.string().trim().max(80, `${E}.bankName`),
      accountNo: z.union([z.literal(''), z.string().trim().regex(/^\d{9,18}$/, `${E}.accountNo`)]),
      ifsc: z.union([
        z.literal(''),
        z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, `${E}.ifsc`),
      ]),
    }),
  })
  .refine((input) => input.components.some((c) => c.type === 'earning'), { message: `${E}.noEarning`, path: ['components'] })
  .refine((input) => new Set(input.components.map((c) => c.name.toLowerCase())).size === input.components.length, {
    message: `${E}.duplicateComponent`,
    path: ['components'],
  });
export type SalaryInput = z.infer<typeof SalaryInput>;

const codeOf = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'PAY';

type Line = { code: string; name: string; amountMinor: number };

export async function getSalary(ctx: RequestContext, staffId: string) {
  if (!Types.ObjectId.isValid(staffId)) return null;
  const staff = await Staff.findOne({ schoolId: ctx.schoolId, _id: staffId })
    .select('name employeeNo designation +salary +bank')
    .lean();
  if (!staff) return null;
  return {
    id: String(staff._id),
    name: staff.name,
    employeeNo: staff.employeeNo,
    designation: staff.designation,
    effectiveFrom: staff.salary?.effectiveFrom ?? '',
    components: (staff.salary?.components ?? []).map((c) => ({
      name: c.name ?? '',
      type: c.type ?? 'earning',
      amountMinor: c.amountMinor ?? 0,
    })),
    bank: { name: staff.bank?.name ?? '', accountNo: staff.bank?.accountNo ?? '', ifsc: staff.bank?.ifsc ?? '' },
  };
}
export type Salary = NonNullable<Awaited<ReturnType<typeof getSalary>>>;

export async function saveSalary(ctx: RequestContext, input: SalaryInput) {
  const { id, effectiveFrom, components, bank } = input;
  const result = await Staff.updateOne(
    { schoolId: ctx.schoolId, _id: id },
    {
      salary: {
        effectiveFrom,
        components: components.map((c) => ({ code: codeOf(c.name), name: c.name, type: c.type, amountMinor: c.amount })),
      },
      bank,
      updatedBy: ctx.userId,
    },
  );
  if (result.matchedCount === 0) throw new AppError('NOT_FOUND', `${E}.notFound`);
}

async function branchOf(ctx: RequestContext) {
  const branch = ctx.branchId
    ? { _id: ctx.branchId }
    : await Branch.findOne({ schoolId: ctx.schoolId, isDefault: true }).select('_id').lean();
  if (!branch) throw new AppError('BUSINESS_RULE', 'hr.errors.noBranch');
  return branch._id;
}

const monthDays = (month: string) => {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const count = new Date(Date.UTC(year, index, 0)).getUTCDate();
  return Array.from({ length: count }, (_, day) => `${month}-${String(day + 1).padStart(2, '0')}`);
};

/**
 * One person's pay for a month. Salary is for every calendar day, so Sundays and holidays are paid. A day before
 * joining, an absence, or approved leave without pay is not paid; a half day loses half. A day with no attendance
 * marked counts as worked. Earnings shrink with unpaid days; deductions (PF, professional tax) are fixed amounts.
 */
export function payFor(
  components: { code: string; name: string; type: 'earning' | 'deduction'; amountMinor: number }[],
  days: string[],
  unpaid: Map<string, number>,
) {
  const lopDays = [...unpaid.values()].reduce((sum, part) => sum + part, 0);
  const paidDays = days.length - lopDays;
  const line = (c: (typeof components)[number], amountMinor: number): Line => ({ code: c.code, name: c.name, amountMinor });
  const earnings = components
    .filter((c) => c.type === 'earning')
    .map((c) => line(c, Math.round((c.amountMinor * paidDays) / days.length)));
  const grossMinor = earnings.reduce((sum, e) => sum + e.amountMinor, 0);
  // Deductions never take pay below zero, so a month of no pay gives a payslip of zero rather than a debt.
  let left = grossMinor;
  const deductions = components
    .filter((c) => c.type === 'deduction')
    .map((c) => {
      const amountMinor = Math.min(c.amountMinor, left);
      left -= amountMinor;
      return line(c, amountMinor);
    });
  const deductionsMinor = grossMinor - left;
  return { workingDays: days.length, lopDays, paidDays, earnings, deductions, grossMinor, deductionsMinor, netMinor: left };
}

export async function computePayroll(ctx: RequestContext, month: string) {
  const { schoolId } = ctx;
  if (month > todayIn('Asia/Kolkata').slice(0, 7)) throw new AppError('BUSINESS_RULE', `${E}.future`);
  const branchId = await branchOf(ctx);
  const existing = await PayrollRun.findOne({ schoolId, branchId, month }).select('status').lean();
  if (existing && existing.status !== 'computed') throw new AppError('BUSINESS_RULE', `${E}.locked`);

  const days = monthDays(month);
  const first = days[0] as string;
  const last = days.at(-1) as string;
  const [staff, absences, unpaidLeave] = await Promise.all([
    Staff.find({ schoolId, branchId, status: { $in: ['active', 'on_leave'] }, joinedOn: { $lte: last } })
      .select('name employeeNo designation joinedOn +salary +bank')
      .sort({ name: 1 })
      .lean(),
    StaffAttendance.find({ schoolId, date: { $gte: first, $lte: last }, status: { $in: ['absent', 'half_day'] } })
      .select('staffId date status')
      .lean(),
    LeaveRequest.find({
      schoolId,
      requesterType: 'staff',
      status: 'approved',
      leaveTypeCode: 'LOP',
      from: { $lte: last },
      to: { $gte: first },
    })
      .select('requesterId from to halfDay')
      .lean(),
  ]);

  const unpaidBy = new Map<string, Map<string, number>>();
  const mark = (staffId: unknown, date: string, part: number) => {
    const key = String(staffId);
    const dates = unpaidBy.get(key) ?? new Map<string, number>();
    dates.set(date, Math.max(dates.get(date) ?? 0, part));
    unpaidBy.set(key, dates);
  };
  for (const row of absences) mark(row.staffId, row.date, row.status === 'absent' ? 1 : 0.5);
  for (const leave of unpaidLeave) {
    for (const date of days) if (date >= leave.from && date <= leave.to) mark(leave.requesterId, date, leave.halfDay ? 0.5 : 1);
  }

  const exceptions: { staffId: Types.ObjectId; name: string; issue: 'noSalary' | 'noBank' }[] = [];
  const payslips: (ReturnType<typeof payFor> & Record<string, unknown>)[] = [];
  for (const member of staff) {
    const components = (member.salary?.components ?? []).flatMap((c) =>
      c.code && c.name && c.type && typeof c.amountMinor === 'number'
        ? [{ code: c.code, name: c.name, type: c.type, amountMinor: c.amountMinor }]
        : [],
    );
    if (!components.some((c) => c.type === 'earning')) {
      exceptions.push({ staffId: member._id, name: member.name, issue: 'noSalary' });
      continue;
    }
    if (!member.bank?.accountNo || !member.bank.ifsc) exceptions.push({ staffId: member._id, name: member.name, issue: 'noBank' });
    const unpaid = new Map(unpaidBy.get(String(member._id)) ?? []);
    for (const date of days) if (date < member.joinedOn) unpaid.set(date, 1);
    payslips.push({
      schoolId,
      staffId: member._id,
      month,
      name: member.name,
      employeeNo: member.employeeNo,
      designation: member.designation,
      ...payFor(components, days, unpaid),
    });
  }

  const sum = (key: 'grossMinor' | 'deductionsMinor' | 'netMinor') => payslips.reduce((total, slip) => total + slip[key], 0);
  const run = await PayrollRun.findOneAndUpdate(
    { schoolId, branchId, month, status: 'computed' },
    {
      $set: {
        totals: { staff: payslips.length, grossMinor: sum('grossMinor'), deductionsMinor: sum('deductionsMinor'), netMinor: sum('netMinor') },
        exceptions,
        updatedBy: ctx.userId,
      },
      $setOnInsert: { createdBy: ctx.userId },
    },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  await Payslip.deleteMany({ schoolId, payrollRunId: run._id });
  await Payslip.insertMany(payslips.map((slip) => ({ ...slip, payrollRunId: run._id })));
  return { id: String(run._id), month, staff: payslips.length, exceptions: exceptions.length };
}

async function advance(ctx: RequestContext, id: string, from: 'computed' | 'approved', to: 'approved' | 'paid') {
  const now = new Date();
  const run = await PayrollRun.findOneAndUpdate(
    { schoolId: ctx.schoolId, _id: id, status: from },
    to === 'approved'
      ? { status: to, approvedBy: ctx.userId, approvedAt: now }
      : { status: to, paidBy: ctx.userId, paidAt: now },
    { returnDocument: 'after' },
  )
    .select('month')
    .lean();
  if (!run) throw new AppError('BUSINESS_RULE', `${E}.wrongStatus`);
  return run;
}

export const approvePayroll = (ctx: RequestContext, id: string) => advance(ctx, id, 'computed', 'approved');

export async function markPayrollPaid(ctx: RequestContext, id: string) {
  const run = await advance(ctx, id, 'approved', 'paid');
  await Payslip.updateMany({ schoolId: ctx.schoolId, payrollRunId: id }, { released: true });
  return run;
}

export async function listPayrollRuns(ctx: RequestContext) {
  const runs = await PayrollRun.find({ schoolId: ctx.schoolId, branchId: await branchOf(ctx) })
    .select('month status totals exceptions')
    .sort({ month: -1 })
    .limit(36)
    .lean();
  return runs.map((run) => ({
    id: String(run._id),
    month: run.month,
    status: run.status,
    staff: run.totals?.staff ?? 0,
    netMinor: run.totals?.netMinor ?? 0,
    exceptions: run.exceptions?.length ?? 0,
  }));
}
export type PayrollRunRow = Awaited<ReturnType<typeof listPayrollRuns>>[number];

export async function getPayrollRun(ctx: RequestContext, month: string) {
  if (!MONTH.test(month)) return null;
  const run = await PayrollRun.findOne({ schoolId: ctx.schoolId, branchId: await branchOf(ctx), month }).lean();
  if (!run) return null;
  const payslips = await Payslip.find({ schoolId: ctx.schoolId, payrollRunId: run._id })
    .select('name employeeNo designation workingDays lopDays paidDays grossMinor deductionsMinor netMinor')
    .sort({ name: 1 })
    .lean();
  return {
    id: String(run._id),
    month: run.month,
    status: run.status,
    totals: {
      staff: run.totals?.staff ?? 0,
      grossMinor: run.totals?.grossMinor ?? 0,
      deductionsMinor: run.totals?.deductionsMinor ?? 0,
      netMinor: run.totals?.netMinor ?? 0,
    },
    exceptions: (run.exceptions ?? []).map((e) => ({ staffId: String(e.staffId), name: e.name ?? '', issue: e.issue ?? '' })),
    payslips: payslips.map((slip) => ({
      id: String(slip._id),
      name: slip.name,
      employeeNo: slip.employeeNo,
      designation: slip.designation ?? '',
      workingDays: slip.workingDays,
      lopDays: slip.lopDays,
      paidDays: slip.paidDays,
      grossMinor: slip.grossMinor,
      deductionsMinor: slip.deductionsMinor,
      netMinor: slip.netMinor,
    })),
  };
}
export type PayrollRunDetail = NonNullable<Awaited<ReturnType<typeof getPayrollRun>>>;

/** The rows a bank needs to pay salaries: everyone with pay to receive and an account to receive it in. */
export async function bankFileRows(ctx: RequestContext, id: string) {
  if (!Types.ObjectId.isValid(id)) return null;
  const run = await PayrollRun.findOne({ schoolId: ctx.schoolId, _id: id, status: { $in: ['approved', 'paid'] } })
    .select('month')
    .lean();
  if (!run) return null;
  const payslips = await Payslip.find({ schoolId: ctx.schoolId, payrollRunId: run._id, netMinor: { $gt: 0 } })
    .select('staffId employeeNo name netMinor')
    .sort({ name: 1 })
    .lean();
  const banks = await Staff.find({ schoolId: ctx.schoolId, _id: { $in: payslips.map((slip) => slip.staffId) } })
    .select('+bank')
    .lean();
  const bankOf = new Map(banks.map((member) => [String(member._id), member.bank]));
  const rows = payslips.flatMap((slip) => {
    const bank = bankOf.get(String(slip.staffId));
    return bank?.accountNo && bank.ifsc
      ? [[slip.employeeNo, bank.name || slip.name, bank.accountNo, bank.ifsc, (slip.netMinor / 100).toFixed(2)]]
      : [];
  });
  return { month: run.month, rows };
}

export async function listMyPayslips(ctx: RequestContext) {
  if (!ctx.staffId) return [];
  const slips = await Payslip.find({ schoolId: ctx.schoolId, staffId: ctx.staffId, released: true })
    .select('month paidDays lopDays grossMinor deductionsMinor netMinor')
    .sort({ month: -1 })
    .limit(36)
    .lean();
  return slips.map((slip) => ({
    id: String(slip._id),
    month: slip.month,
    paidDays: slip.paidDays,
    lopDays: slip.lopDays,
    grossMinor: slip.grossMinor,
    deductionsMinor: slip.deductionsMinor,
    netMinor: slip.netMinor,
  }));
}
export type MyPayslip = Awaited<ReturnType<typeof listMyPayslips>>[number];

/** A payslip for its PDF: anyone who reads payroll, or the person it belongs to once it is released. */
export async function getPayslip(ctx: RequestContext, id: string) {
  if (!Types.ObjectId.isValid(id)) return null;
  const slip = await Payslip.findOne({ schoolId: ctx.schoolId, _id: id }).lean();
  if (!slip) return null;
  const office = can(ctx.role, 'hr.payroll.read');
  const own = slip.released && ctx.staffId?.equals(slip.staffId);
  return office || own ? slip : null;
}

/** Everyone payroll would pay, with their monthly pay before deductions and whether the bank can pay them. */
export async function listSalaries(ctx: RequestContext) {
  const staff = await Staff.find({
    schoolId: ctx.schoolId,
    branchId: await branchOf(ctx),
    status: { $in: ['active', 'on_leave'] },
  })
    .select('name employeeNo designation +salary +bank')
    .sort({ name: 1 })
    .lean();
  return staff.map((member) => {
    const components = member.salary?.components ?? [];
    const total = (type: 'earning' | 'deduction') =>
      components.filter((c) => c.type === type).reduce((sum, c) => sum + (c.amountMinor ?? 0), 0);
    return {
      id: String(member._id),
      name: member.name,
      employeeNo: member.employeeNo,
      designation: member.designation,
      grossMinor: total('earning'),
      deductionsMinor: total('deduction'),
      hasSalary: components.some((c) => c.type === 'earning'),
      hasBank: Boolean(member.bank?.accountNo && member.bank.ifsc),
    };
  });
}
export type SalaryRow = Awaited<ReturnType<typeof listSalaries>>[number];
