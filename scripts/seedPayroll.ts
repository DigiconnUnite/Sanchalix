import mongoose, { type Types } from 'mongoose';
import { todayIn } from '@/lib/dates';
import type { RequestContext } from '@/server/auth/context';
import type { RoleKey } from '@/server/auth/permissions';
import { connectDb } from '@/server/db/connect';
import { PayrollRun } from '@/server/models/payroll';
import { School } from '@/server/models/school';
import { Staff } from '@/server/models/staff';
import { User } from '@/server/models/user';
import { approvePayroll, computePayroll, markPayrollPaid } from '@/server/modules/hr/payroll';

// Monthly pay in rupees by kind of job: [basic, HRA, conveyance]. PF is 12% of basic, professional tax ₹200.
const PAY: [RegExp, number, number, number][] = [
  [/principal/i, 60000, 24000, 3000],
  [/PGT/, 42000, 16800, 2000],
  [/TGT|teacher/i, 32000, 12800, 1600],
  [/librarian|transport|accountant/i, 24000, 9600, 1600],
  [/./, 14000, 5600, 1000],
];

/** Gives every Green Valley staff member without a salary one, with a made-up bank account, then runs two months. */
export async function seedGreenValleyPayroll(schoolId: Types.ObjectId) {
  const staff = await Staff.find({ schoolId, status: { $in: ['active', 'on_leave'] } })
    .select('name designation +salary')
    .sort({ employeeNo: 1 })
    .lean();
  let salaries = 0;
  for (const [index, member] of staff.entries()) {
    if (member.salary?.components?.length) continue;
    const [, basic, hra, conveyance] = PAY.find(([pattern]) => pattern.test(member.designation)) as (typeof PAY)[number];
    const rupees = (amount: number) => amount * 100;
    await Staff.updateOne(
      { schoolId, _id: member._id },
      {
        salary: {
          effectiveFrom: '2026-04-01',
          components: [
            { code: 'BASIC', name: 'Basic', type: 'earning', amountMinor: rupees(basic) },
            { code: 'HRA', name: 'HRA', type: 'earning', amountMinor: rupees(hra) },
            { code: 'CONVEYANCE', name: 'Conveyance', type: 'earning', amountMinor: rupees(conveyance) },
            { code: 'PF', name: 'PF', type: 'deduction', amountMinor: rupees(Math.round(basic * 0.12)) },
            { code: 'PROFESSIONAL_TAX', name: 'Professional tax', type: 'deduction', amountMinor: rupees(200) },
          ],
        },
        // Fictional account numbers and a made-up bank code. The office assistant is left without one, so the
        // demo shows the "no bank account" warning.
        ...(!/office assistant/i.test(member.designation) && {
          bank: { name: member.name, accountNo: `91000000${String(index + 1).padStart(4, '0')}`, ifsc: 'DEMO0000001' },
        }),
      },
    );
    salaries += 1;
  }

  const accounts = await User.find({ 'roles.schoolId': schoolId, 'roles.role': { $in: ['accountant', 'principal'] } })
    .select('name roles staffId')
    .lean();
  const ctxOf = (role: RoleKey): RequestContext => {
    const user = accounts.find((account) => account.roles.some((r) => r.role === role && r.schoolId?.equals(schoolId)));
    if (!user) throw new Error(`Green Valley has no ${role} account`);
    return { userId: user._id, name: user.name, role, scope: 'school', schoolId };
  };
  const accountant = ctxOf('accountant');
  const principal = ctxOf('principal');

  // Two months ago is paid, so staff have a payslip to open; last month waits for the principal's approval.
  const monthsAgo = (count: number) => {
    const [year, month] = todayIn('Asia/Kolkata').split('-').map(Number) as [number, number];
    return new Date(Date.UTC(year, month - 1 - count, 1)).toISOString().slice(0, 7);
  };
  const runs: string[] = [];
  for (const [month, paid] of [
    [monthsAgo(2), true],
    [monthsAgo(1), false],
  ] as const) {
    if (await PayrollRun.exists({ schoolId, month })) continue;
    const run = await computePayroll(accountant, month);
    if (paid) {
      await approvePayroll(principal, run.id);
      await markPayrollPaid(accountant, run.id);
    }
    runs.push(`${month} (${paid ? 'paid' : 'waiting for approval'})`);
  }
  return { salaries, runs };
}

async function main() {
  const host = URL.canParse(process.env.MONGODB_URI ?? '') ? new URL(process.env.MONGODB_URI as string).host : 'an unknown host';
  if (!process.argv.includes('--yes')) {
    console.log(`This adds demo salaries and payroll runs for the school with code VWN in the database at ${host}.`);
    console.log('Nothing is deleted, and salaries already set are kept. Run it again with --yes to go ahead.');
    return;
  }
  await connectDb();
  const school = await School.findOne({ code: 'VWN' }).select('_id').lean();
  if (!school) throw new Error('No school with code VWN in this database');
  const { salaries, runs } = await seedGreenValleyPayroll(school._id);
  console.log(`Salaries set for ${salaries} staff. Payroll runs added: ${runs.join(', ') || 'none (already there)'}.`);
}

if (process.argv[1]?.endsWith('seedPayroll.ts')) {
  main()
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
