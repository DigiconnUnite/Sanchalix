'use client';

import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import DatePicker from '@cloudscape-design/components/date-picker';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useCrumb } from '@/components/Crumb';
import { type Column, DataTable } from '@/components/DataTable';
import { svg } from '@/components/icons';
import { useRouter } from '@/i18n/navigation';
import { formatMoney } from '@/lib/money';
import type { MyPayslip, PayrollRunDetail, PayrollRunRow, Salary, SalaryRow } from '@/server/modules/hr/payroll';
import { approvePayroll, computePayroll, markPayrollPaid, saveSalary } from '@/server/modules/hr/payrollActions';

const HOME = '/staff/payroll';
const STATUS_TYPE: Record<string, StatusIndicatorProps.Type> = { computed: 'pending', approved: 'in-progress', paid: 'success' };
const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
const lastMonth = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
};
const days = (value: number) => String(value);
const pdf = (id: string) => `/api/v1/payslips/${id}/pdf`;

type Feedback = { type: 'success' | 'error'; text: string } | null;

function Status({ status }: { status: string }) {
  const t = useTranslations('hr.payroll.status');
  return <StatusIndicator type={STATUS_TYPE[status] ?? 'pending'}>{t(status as 'paid')}</StatusIndicator>;
}

/** Payroll runs by month, and below them the monthly pay each person is set up with. */
export function PayrollHome({
  runs,
  salaries,
  canRun,
}: {
  runs: PayrollRunRow[];
  salaries: SalaryRow[];
  canRun: boolean;
}) {
  const t = useTranslations('hr.payroll');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(lastMonth());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (href: string) => (event: CustomEvent) => {
    event.preventDefault();
    router.push(href);
  };

  async function run() {
    setBusy(true);
    setError(null);
    const result = await computePayroll(month);
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    router.push(`${HOME}/${month}`);
  }

  const runColumns: Column<PayrollRunRow>[] = [
    {
      id: 'month',
      header: t('columns.month'),
      cell: (row) => (
        <Button variant="inline-link" href={`${HOME}/${row.month}`} onFollow={go(`${HOME}/${row.month}`)}>
          {monthName(row.month)}
        </Button>
      ),
      isRowHeader: true,
    },
    { id: 'status', header: t('columns.status'), cell: (row) => <Status status={row.status} /> },
    { id: 'staff', header: t('columns.staff'), cell: (row) => row.staff },
    { id: 'net', header: t('columns.net'), cell: (row) => formatMoney(row.netMinor) },
    {
      id: 'exceptions',
      header: t('columns.exceptions'),
      cell: (row) =>
        row.exceptions > 0 ? (
          <StatusIndicator type="warning">{t('exceptionCount', { count: row.exceptions })}</StatusIndicator>
        ) : (
          t('none')
        ),
    },
  ];

  const salaryColumns: Column<SalaryRow>[] = [
    { id: 'name', header: t('columns.name'), cell: (row) => row.name, isRowHeader: true },
    { id: 'employeeNo', header: t('columns.employeeNo'), cell: (row) => row.employeeNo },
    { id: 'designation', header: t('columns.designation'), cell: (row) => row.designation },
    {
      id: 'gross',
      header: t('columns.monthlyGross'),
      cell: (row) => (row.hasSalary ? formatMoney(row.grossMinor) : <StatusIndicator type="warning">{t('noSalary')}</StatusIndicator>),
    },
    {
      id: 'bank',
      header: t('columns.bank'),
      cell: (row) =>
        row.hasBank ? (
          <StatusIndicator type="success">{t('bankSet')}</StatusIndicator>
        ) : (
          <StatusIndicator type="warning">{t('bankMissing')}</StatusIndicator>
        ),
    },
    ...(canRun
      ? [
          {
            id: 'edit',
            header: t('columns.actions'),
            cell: (row: SalaryRow) => (
              <Button
                variant="inline-link"
                href={`/staff/${row.id}/salary`}
                onFollow={go(`/staff/${row.id}/salary`)}
                ariaLabel={t('editSalaryLabel', { name: row.name })}
              >
                {t('editSalary')}
              </Button>
            ),
          },
        ]
      : []),
  ];

  const runButton = canRun && (
    <Button variant="primary" iconSvg={svg('payroll')} onClick={() => setOpen(true)}>
      {t('run')}
    </Button>
  );

  return (
    <SpaceBetween size="l">
      <DataTable
        id="payroll-runs"
        title={t('runsTitle')}
        description={t('runsDescription')}
        actions={runButton}
        items={runs}
        columns={runColumns}
        empty={{ icon: 'payroll', heading: t('emptyRuns.heading'), body: t('emptyRuns.body'), action: runButton }}
      />
      <DataTable
        id="payroll-salaries"
        title={t('salariesTitle')}
        description={t('salariesDescription')}
        items={salaries}
        columns={salaryColumns}
        search={(row) => `${row.employeeNo} ${row.name}`}
        searchPlaceholder={t('searchStaff')}
        empty={{ icon: 'staff', heading: t('emptySalaries.heading'), body: t('emptySalaries.body') }}
      />
      <Modal
        visible={open}
        onDismiss={() => setOpen(false)}
        header={t('run')}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button variant="primary" loading={busy} disabled={!/^\d{4}-\d{2}$/.test(month)} onClick={() => void run()}>
                {t('compute')}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Box>{t('runHint')}</Box>
          <FormField label={t('month')} errorText={error}>
            <DatePicker
              granularity="month"
              value={month}
              placeholder="YYYY/MM"
              isDateEnabled={(date) => date <= new Date()}
              onChange={({ detail }) => setMonth(detail.value)}
            />
          </FormField>
        </SpaceBetween>
      </Modal>
    </SpaceBetween>
  );
}

/** One month's run: what everyone is paid, what still needs fixing, and the next step for whoever may take it. */
export function PayrollRunView({
  run,
  canCompute,
  canApprove,
  canPay,
}: {
  run: PayrollRunDetail;
  canCompute: boolean;
  canApprove: boolean;
  canPay: boolean;
}) {
  const t = useTranslations('hr.payroll');
  const router = useRouter();
  const label = monthName(run.month);
  useCrumb(label);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function act(kind: 'compute' | 'approve' | 'paid') {
    setBusy(kind);
    setFeedback(null);
    const result =
      kind === 'compute'
        ? await computePayroll(run.month)
        : kind === 'approve'
          ? await approvePayroll(run.id)
          : await markPayrollPaid(run.id);
    setBusy(null);
    setConfirmPaid(false);
    setFeedback(result.ok ? { type: 'success', text: t(`done.${kind}`, { month: label }) } : { type: 'error', text: result.error.message });
    router.refresh();
  }

  const columns: Column<PayrollRunDetail['payslips'][number]>[] = [
    { id: 'name', header: t('columns.name'), cell: (row) => row.name, isRowHeader: true },
    { id: 'employeeNo', header: t('columns.employeeNo'), cell: (row) => row.employeeNo },
    { id: 'paidDays', header: t('columns.paidDays'), cell: (row) => `${days(row.paidDays)} / ${row.workingDays}` },
    { id: 'lopDays', header: t('columns.lopDays'), cell: (row) => days(row.lopDays) },
    { id: 'gross', header: t('columns.gross'), cell: (row) => formatMoney(row.grossMinor) },
    { id: 'deductions', header: t('columns.deductions'), cell: (row) => formatMoney(row.deductionsMinor) },
    { id: 'net', header: t('columns.net'), cell: (row) => <Box fontWeight="bold">{formatMoney(row.netMinor)}</Box> },
    {
      id: 'pdf',
      header: t('columns.payslip'),
      cell: (row) => (
        <Button
          variant="inline-link"
          href={pdf(row.id)}
          target="_blank"
          iconSvg={svg('payslip')}
          ariaLabel={t('payslipLabel', { name: row.name })}
        >
          {t('view')}
        </Button>
      ),
    },
  ];

  const actions = (
    <SpaceBetween direction="horizontal" size="xs">
      {run.status !== 'computed' && (
        <Button href={`/api/v1/payroll/${run.id}/bank`} download iconSvg={svg('download')}>
          {t('bankFile')}
        </Button>
      )}
      {run.status === 'computed' && canCompute && (
        <Button loading={busy === 'compute'} onClick={() => void act('compute')}>
          {t('recompute')}
        </Button>
      )}
      {run.status === 'computed' && canApprove && (
        <Button variant="primary" loading={busy === 'approve'} onClick={() => void act('approve')}>
          {t('approve')}
        </Button>
      )}
      {run.status === 'approved' && canPay && (
        <Button variant="primary" onClick={() => setConfirmPaid(true)}>
          {t('markPaid')}
        </Button>
      )}
    </SpaceBetween>
  );

  return (
    <ContentLayout
      header={
        <Header variant="h1" description={<Status status={run.status} />} actions={actions}>
          {t('runTitle', { month: label })}
        </Header>
      }
    >
      <SpaceBetween size="l">
        {feedback && (
          <Alert type={feedback.type} dismissible onDismiss={() => setFeedback(null)}>
            {feedback.text}
          </Alert>
        )}
        <Alert type="info">{t(`next.${run.status}`)}</Alert>
        {run.exceptions.length > 0 && (
          <Alert type="warning" header={t('exceptionCount', { count: run.exceptions.length })}>
            <SpaceBetween size="xxs">
              {run.exceptions.map((item) => (
                <Box key={`${item.staffId}-${item.issue}`}>
                  {t(`issues.${item.issue}` as 'issues.noBank', { name: item.name })}{' '}
                  {canCompute && (
                    <Button variant="inline-link" href={`/staff/${item.staffId}/salary`}>
                      {t('fix')}
                    </Button>
                  )}
                </Box>
              ))}
            </SpaceBetween>
          </Alert>
        )}
        <Container header={<Header variant="h2">{t('totals')}</Header>}>
          <KeyValuePairs
            columns={4}
            items={[
              { label: t('columns.staff'), value: run.totals.staff },
              { label: t('columns.gross'), value: formatMoney(run.totals.grossMinor) },
              { label: t('columns.deductions'), value: formatMoney(run.totals.deductionsMinor) },
              { label: t('columns.net'), value: formatMoney(run.totals.netMinor) },
            ]}
          />
        </Container>
        <DataTable
          id="payroll-payslips"
          title={t('payslipsTitle')}
          items={run.payslips}
          columns={columns}
          search={(row) => `${row.employeeNo} ${row.name}`}
          searchPlaceholder={t('searchStaff')}
          empty={{ icon: 'payslip', heading: t('emptyPayslips.heading'), body: t('emptyPayslips.body') }}
        />
      </SpaceBetween>
      <Modal
        visible={confirmPaid}
        onDismiss={() => setConfirmPaid(false)}
        header={t('confirmPaid.title', { month: label })}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setConfirmPaid(false)}>
                {t('cancel')}
              </Button>
              <Button variant="primary" loading={busy === 'paid'} onClick={() => void act('paid')}>
                {t('markPaid')}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        {t('confirmPaid.body', { count: run.totals.staff, net: formatMoney(run.totals.netMinor) })}
      </Modal>
    </ContentLayout>
  );
}

/** A member of staff's own payslips, newest first. */
export function MyPayslips({ rows, hasStaffRecord }: { rows: MyPayslip[]; hasStaffRecord: boolean }) {
  const t = useTranslations('hr.payroll');
  const columns: Column<MyPayslip>[] = [
    { id: 'month', header: t('columns.month'), cell: (row) => monthName(row.month), isRowHeader: true },
    { id: 'paidDays', header: t('columns.paidDaysOnly'), cell: (row) => days(row.paidDays) },
    { id: 'lopDays', header: t('columns.lopDays'), cell: (row) => days(row.lopDays) },
    { id: 'gross', header: t('columns.gross'), cell: (row) => formatMoney(row.grossMinor) },
    { id: 'deductions', header: t('columns.deductions'), cell: (row) => formatMoney(row.deductionsMinor) },
    { id: 'net', header: t('columns.net'), cell: (row) => <Box fontWeight="bold">{formatMoney(row.netMinor)}</Box> },
    {
      id: 'pdf',
      header: t('columns.payslip'),
      cell: (row) => (
        <Button
          variant="inline-link"
          href={pdf(row.id)}
          target="_blank"
          iconSvg={svg('download')}
          ariaLabel={t('myPayslipLabel', { month: monthName(row.month) })}
        >
          {t('download')}
        </Button>
      ),
    },
  ];
  return (
    <DataTable
      id="my-payslips"
      title={t('mineTitle')}
      items={rows}
      columns={columns}
      empty={{
        icon: 'payslip',
        heading: t(hasStaffRecord ? 'emptyMine.heading' : 'noStaffRecord.heading'),
        body: t(hasStaffRecord ? 'emptyMine.body' : 'noStaffRecord.body'),
      }}
    />
  );
}

type Row = { name: string; type: 'earning' | 'deduction'; amount: string };
const toRupees = (minor: number) => (minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2));

/** The pay a person is set up with, line by line, and the bank account salary goes to. */
export function SalaryForm({ salary }: { salary: Salary }) {
  const t = useTranslations('hr.payroll.salary');
  const tp = useTranslations('hr.payroll');
  const router = useRouter();
  useCrumb(salary.name);
  const [rows, setRows] = useState<Row[]>(
    salary.components.length > 0
      ? salary.components.map((c) => ({ name: c.name, type: c.type, amount: toRupees(c.amountMinor) }))
      : [
          { name: t('defaults.basic'), type: 'earning', amount: '' },
          { name: t('defaults.hra'), type: 'earning', amount: '' },
          { name: t('defaults.pf'), type: 'deduction', amount: '' },
        ],
  );
  const [effectiveFrom, setEffectiveFrom] = useState(salary.effectiveFrom || new Date().toISOString().slice(0, 10));
  const [bank, setBank] = useState(salary.bank);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Feedback>(null);
  const typeOptions = (['earning', 'deduction'] as const).map((value) => ({ value, label: t(`types.${value}`) }));
  const update = (index: number, change: Partial<Row>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...change } : row)));

  async function save() {
    setBusy(true);
    setFeedback(null);
    const result = await saveSalary({ id: salary.id, effectiveFrom, components: rows, bank });
    setBusy(false);
    if (result.ok) {
      setErrors({});
      setFeedback({ type: 'success', text: t('saved', { name: salary.name }) });
      router.refresh();
    } else {
      setErrors(result.error.fieldErrors ?? {});
      setFeedback({ type: 'error', text: result.error.message });
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Form
        header={
          <Header variant="h1" description={`${salary.designation} · ${salary.employeeNo}`}>
            {t('title', { name: salary.name })}
          </Header>
        }
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" href={HOME} onFollow={(event) => (event.preventDefault(), router.push(HOME))}>
              {tp('backToPayroll')}
            </Button>
            <Button variant="primary" formAction="submit" loading={busy}>
              {t('save')}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {feedback && <Alert type={feedback.type}>{feedback.text}</Alert>}
          <Container header={<Header variant="h2" description={t('componentsHint')}>{t('components')}</Header>}>
            <SpaceBetween size="m">
              <FormField label={t('effectiveFrom')} errorText={errors.effectiveFrom}>
                <DatePicker value={effectiveFrom} placeholder="YYYY/MM/DD" onChange={({ detail }) => setEffectiveFrom(detail.value)} />
              </FormField>
              {rows.map((row, index) => (
                <Grid
                  key={index}
                  gridDefinition={[
                    { colspan: { default: 12, s: 5 } },
                    { colspan: { default: 6, s: 3 } },
                    { colspan: { default: 6, s: 3 } },
                    { colspan: { default: 12, s: 1 } },
                  ]}
                >
                  <FormField label={t('name')} errorText={errors[`components.${index}.name`]}>
                    <Input value={row.name} onChange={({ detail }) => update(index, { name: detail.value })} />
                  </FormField>
                  <FormField label={t('type')}>
                    <Select
                      selectedOption={typeOptions.find((option) => option.value === row.type) ?? null}
                      options={typeOptions}
                      onChange={({ detail }) => update(index, { type: detail.selectedOption.value as Row['type'] })}
                    />
                  </FormField>
                  <FormField label={t('amount')} errorText={errors[`components.${index}.amount`]}>
                    <Input
                      value={row.amount}
                      inputMode="decimal"
                      onChange={({ detail }) => update(index, { amount: detail.value })}
                    />
                  </FormField>
                  <FormField label={t('remove')}>
                    <Button
                      iconSvg={svg('delete')}
                      variant="icon"
                      ariaLabel={t('removeLabel', { name: row.name || t('line') })}
                      onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                    />
                  </FormField>
                </Grid>
              ))}
              {errors.components && <Box color="text-status-error">{errors.components}</Box>}
              <Button
                iconSvg={svg('add')}
                disabled={rows.length >= 20}
                onClick={() => setRows((current) => [...current, { name: '', type: 'earning', amount: '' }])}
              >
                {t('addLine')}
              </Button>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description={t('bankHint')}>{t('bank')}</Header>}>
            <SpaceBetween size="m">
              <FormField label={t('accountName')} errorText={errors['bank.name']}>
                <Input value={bank.name} onChange={({ detail }) => setBank({ ...bank, name: detail.value })} />
              </FormField>
              <FormField label={t('accountNo')} errorText={errors['bank.accountNo']}>
                <Input value={bank.accountNo} inputMode="numeric" onChange={({ detail }) => setBank({ ...bank, accountNo: detail.value })} />
              </FormField>
              <FormField label={t('ifsc')} constraintText={t('ifscHint')} errorText={errors['bank.ifsc']}>
                <Input value={bank.ifsc} onChange={({ detail }) => setBank({ ...bank, ifsc: detail.value })} />
              </FormField>
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      </Form>
    </form>
  );
}
