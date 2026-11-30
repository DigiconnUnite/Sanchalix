import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { RequestContext } from '@/server/auth/context';
import { connectDb } from '@/server/db/connect';
import { LeaveRequest } from '@/server/models/leaveRequest';
import { PayrollRun, Payslip } from '@/server/models/payroll';
import { Staff } from '@/server/models/staff';
import { StaffAttendance } from '@/server/models/staffAttendance';
import {
  approvePayroll,
  bankFileRows,
  computePayroll,
  getPayrollRun,
  getPayslip,
  listMyPayslips,
  markPayrollPaid,
  payFor,
  SalaryInput,
  saveSalary,
} from './payroll';

const schoolId = new Types.ObjectId();
const branchId = new Types.ObjectId();
const as = (role: RequestContext['role'], extra: Partial<RequestContext> = {}): RequestContext => ({
  userId: new Types.ObjectId(),
  name: 'Office',
  role,
  scope: 'school',
  schoolId,
  branchId,
  ...extra,
});
const accountant = as('accountant');
const principal = as('principal');
const MONTH = '2026-09';
let asha: Types.ObjectId;
let ravi: Types.ObjectId;
let newJoiner: Types.ObjectId;

const person = (employeeNo: string, name: string, joinedOn = '2024-06-01') =>
  Staff.create({
    schoolId,
    branchId,
    employeeNo,
    name,
    phone: '+919876543210',
    designation: 'PGT',
    type: 'teaching',
    joinedOn,
  });

const salary = (id: Types.ObjectId, bank = true) =>
  saveSalary(
    accountant,
    SalaryInput.parse({
      id: String(id),
      effectiveFrom: '2026-04-01',
      components: [
        { name: 'Basic', type: 'earning', amount: '30000' },
        { name: 'HRA', type: 'earning', amount: '12000' },
        { name: 'PF', type: 'deduction', amount: '1800' },
      ],
      bank: bank ? { name: 'Asha Rao', accountNo: '123456789012', ifsc: 'sbin0001234' } : { name: '', accountNo: '', ifsc: '' },
    }),
  );

beforeAll(async () => {
  await connectDb();
  await Promise.all([PayrollRun.init(), Payslip.init(), Staff.init(), StaffAttendance.init()]);
  asha = (await person('EMP-1', 'Asha Rao'))._id;
  ravi = (await person('EMP-2', 'Ravi Kumar'))._id;
  newJoiner = (await person('EMP-3', 'Neha Singh', '2026-09-16'))._id;
  await person('EMP-4', 'No Salary');
  await salary(asha);
  await salary(ravi, false);
  await salary(newJoiner);
  await StaffAttendance.create([
    { schoolId, branchId, staffId: asha, date: '2026-09-07', status: 'absent' },
    { schoolId, branchId, staffId: asha, date: '2026-09-08', status: 'half_day' },
  ]);
  await LeaveRequest.create({
    schoolId,
    requesterType: 'staff',
    requesterId: asha,
    leaveTypeCode: 'LOP',
    from: '2026-09-21',
    to: '2026-09-22',
    reason: 'Personal',
    status: 'approved',
  });
});

afterAll(() => mongoose.disconnect());

it('pays earnings for paid days only and never lets deductions go below zero', () => {
  const days = Array.from({ length: 30 }, (_, i) => `2026-09-${String(i + 1).padStart(2, '0')}`);
  const components = [
    { code: 'BASIC', name: 'Basic', type: 'earning' as const, amountMinor: 3_000_000 },
    { code: 'PF', name: 'PF', type: 'deduction' as const, amountMinor: 180_000 },
  ];
  expect(payFor(components, days, new Map())).toMatchObject({ paidDays: 30, grossMinor: 3_000_000, netMinor: 2_820_000 });
  expect(payFor(components, days, new Map([['2026-09-01', 1], ['2026-09-02', 0.5]]))).toMatchObject({
    lopDays: 1.5,
    paidDays: 28.5,
    grossMinor: 2_850_000,
  });
  const nothing = payFor(components, days, new Map(days.map((day) => [day, 1])));
  expect(nothing).toMatchObject({ grossMinor: 0, deductionsMinor: 0, netMinor: 0 });
});

it('rejects a salary with no earning, a repeated name or a bad IFSC', () => {
  const base = { id: String(new Types.ObjectId()), effectiveFrom: '2026-04-01', bank: { name: '', accountNo: '', ifsc: '' } };
  const fails = (input: object) => !SalaryInput.safeParse({ ...base, ...input }).success;
  expect(fails({ components: [{ name: 'PF', type: 'deduction', amount: '100' }] })).toBe(true);
  expect(fails({ components: [{ name: 'Basic', type: 'earning', amount: '1' }, { name: 'basic', type: 'earning', amount: '1' }] })).toBe(
    true,
  );
  expect(
    fails({ components: [{ name: 'Basic', type: 'earning', amount: '1' }], bank: { name: '', accountNo: '123456789', ifsc: 'BAD' } }),
  ).toBe(true);
});

it('computes a month from attendance and unpaid leave, and lists who could not be paid', async () => {
  await expect(computePayroll(accountant, '2999-01')).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  const result = await computePayroll(accountant, MONTH);
  expect(result).toMatchObject({ staff: 3, exceptions: 2 });
  const run = await getPayrollRun(accountant, MONTH);
  const byName = new Map(run?.payslips.map((slip) => [slip.name, slip]));
  // Absent 1 day, a half day, and 2 days of unpaid leave: 3.5 of 30 days unpaid.
  expect(byName.get('Asha Rao')).toMatchObject({ workingDays: 30, lopDays: 3.5, grossMinor: Math.round((4_200_000 * 26.5) / 30) });
  // Joined on the 16th: the 15 days before are not paid.
  expect(byName.get('Neha Singh')).toMatchObject({ lopDays: 15, grossMinor: 2_100_000 });
  expect(run?.exceptions.map((e) => e.issue).sort()).toEqual(['noBank', 'noSalary']);
  expect(await getPayrollRun(as('accountant', { schoolId: new Types.ObjectId() }), MONTH)).toBeNull();

  // Recomputing replaces the payslips rather than adding to them.
  await computePayroll(accountant, MONTH);
  expect(await Payslip.countDocuments({ schoolId, payrollRunId: new Types.ObjectId(run?.id) })).toBe(3);
});

it('goes computed, approved, paid in order, and releases payslips only when paid', async () => {
  const run = await getPayrollRun(accountant, MONTH);
  const id = run?.id ?? '';
  await expect(markPayrollPaid(accountant, id)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  expect(await bankFileRows(accountant, id)).toBeNull();
  await approvePayroll(principal, id);
  await expect(computePayroll(accountant, MONTH)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

  const bank = await bankFileRows(accountant, id);
  // Ravi has no bank account, so the file holds the two who do.
  expect(bank?.rows.map((row) => row[0]).sort()).toEqual(['EMP-1', 'EMP-3']);
  expect(bank?.rows[0]?.[3]).toBe('SBIN0001234');

  const asStaff = as('teacher', { staffId: asha });
  const slipId = run?.payslips.find((slip) => slip.name === 'Asha Rao')?.id ?? '';
  expect(await listMyPayslips(asStaff)).toHaveLength(0);
  expect(await getPayslip(asStaff, slipId)).toBeNull();

  await markPayrollPaid(accountant, id);
  expect(await listMyPayslips(asStaff)).toMatchObject([{ month: MONTH }]);
  expect(await getPayslip(asStaff, slipId)).not.toBeNull();
  expect(await getPayslip(as('teacher', { staffId: ravi }), slipId)).toBeNull();
});
