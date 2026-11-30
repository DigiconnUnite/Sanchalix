import 'server-only';
import { Schema } from 'mongoose';
import { audit, defineTenantModel } from './shared';

const ObjectId = Schema.Types.ObjectId;

export const PAYROLL_STATUSES = ['computed', 'approved', 'paid'] as const;
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const runSchema = new Schema(
  {
    branchId: { type: ObjectId, ref: 'Branch', required: true },
    month: { type: String, required: true, match: MONTH },
    status: { type: String, enum: PAYROLL_STATUSES, default: 'computed' },
    totals: {
      _id: false,
      staff: { type: Number, default: 0 },
      grossMinor: { type: Number, default: 0 },
      deductionsMinor: { type: Number, default: 0 },
      netMinor: { type: Number, default: 0 },
    },
    exceptions: [{ _id: false, staffId: { type: ObjectId, ref: 'Staff' }, name: String, issue: String }],
    approvedBy: { type: ObjectId, ref: 'User' },
    approvedAt: Date,
    paidBy: { type: ObjectId, ref: 'User' },
    paidAt: Date,
    ...audit,
  },
  { timestamps: true },
);

runSchema.index({ schoolId: 1, branchId: 1, month: 1 }, { unique: true });

const line = { _id: false, code: String, name: String, amountMinor: Number };

const payslipSchema = new Schema(
  {
    payrollRunId: { type: ObjectId, ref: 'PayrollRun', required: true },
    staffId: { type: ObjectId, ref: 'Staff', required: true },
    month: { type: String, required: true, match: MONTH },
    name: { type: String, required: true },
    employeeNo: { type: String, required: true },
    designation: String,
    workingDays: { type: Number, required: true },
    lopDays: { type: Number, required: true },
    paidDays: { type: Number, required: true },
    earnings: [line],
    deductions: [line],
    grossMinor: { type: Number, required: true },
    deductionsMinor: { type: Number, required: true },
    netMinor: { type: Number, required: true },
    // Staff see their payslip only once the run is marked paid.
    released: { type: Boolean, default: false },
  },
  { timestamps: true },
);

payslipSchema.index({ schoolId: 1, staffId: 1, payrollRunId: 1 }, { unique: true });
payslipSchema.index({ schoolId: 1, payrollRunId: 1 });

export const PayrollRun = defineTenantModel('PayrollRun', runSchema, 'payrollRuns');
export const Payslip = defineTenantModel('Payslip', payslipSchema, 'payslips');
