'use client';

import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import DatePicker from '@cloudscape-design/components/date-picker';
import FileUpload from '@cloudscape-design/components/file-upload';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import Multiselect from '@cloudscape-design/components/multiselect';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea from '@cloudscape-design/components/textarea';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AppLink } from '@/components/AppLink';
import { useCrumb } from '@/components/Crumb';
import { type Column, DataTable } from '@/components/DataTable';
import { svg } from '@/components/icons';
import { usePathname, useRouter } from '@/i18n/navigation';
import { MARKS_FILE_HEADER, type MarksFileProblem, type MarksFileRow, readMarksFile } from '@/lib/marksFile';
import { lockMarks, publishExamResults, publishExamTimetable, saveMarks, submitMarks, upsertExam, upsertExamSchedule } from '@/server/modules/exams/actions';
import type { HistoryEntry } from '@/server/modules/audit/history';
import type { ExamDetail, ExamRow, MarksSheet as Sheet } from '@/server/modules/exams/service';

type Option = { id: string; name: string };
type Failure = { message: string; fieldErrors?: Record<string, string> };
type Feedback = { type: 'success' | 'error' | 'info'; text: string };
const TYPES = ['unit_test', 'term', 'annual', 'practical', 'other'];
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const day = (value: string) => date.format(new Date(`${value}T00:00:00Z`));
const options = (items: Option[]) => items.map(({ id, name }) => ({ value: id, label: name }));

function Dialog({
  visible,
  header,
  confirm,
  cancel,
  busy,
  disabled,
  onConfirm,
  onDismiss,
  children,
}: {
  visible: boolean;
  header: string;
  confirm: string;
  cancel: string;
  busy: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      header={header}
      closeAriaLabel={cancel}
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              {cancel}
            </Button>
            <Button variant="primary" loading={busy} disabled={Boolean(disabled)} onClick={onConfirm}>
              {confirm}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      {children}
    </Modal>
  );
}

export function ExamsTable({
  exams,
  classes,
  terms,
  canEdit,
}: {
  exams: ExamRow[];
  classes: Option[];
  terms: Option[];
  canEdit: boolean;
}) {
  const t = useTranslations('exams');
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [values, setValues] = useState({ name: '', type: 'unit_test', termId: '' });
  const termOptions = [{ value: '', label: t('noTerm') }, ...options(terms)];
  const [classIds, setClassIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const typeOptions = TYPES.map((value) => ({ value, label: t(`type.${value}`) }));
  const addButton = (primary: boolean) => (
    <Button {...(primary && { variant: 'primary' as const })} onClick={() => setAdding(true)}>
      {t('add')}
    </Button>
  );

  async function create() {
    setBusy(true);
    setError(null);
    const result = await upsertExam({ ...values, classIds });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    router.push(`/exams/${result.data.id}`);
  }

  const columns: Column<ExamRow>[] = [
    { id: 'name', header: t('columns.name'), isRowHeader: true, cell: (exam) => <AppLink href={`/exams/${exam.id}`}>{exam.name}</AppLink>, sortBy: (exam) => exam.name },
    { id: 'type', header: t('columns.type'), cell: (exam) => t(`type.${exam.type}`) },
    { id: 'term', header: t('columns.term'), cell: (exam) => exam.term ?? '—' },
    { id: 'classes', header: t('columns.classes'), cell: (exam) => exam.classes },
    { id: 'papers', header: t('columns.papers'), cell: (exam) => exam.papers, sortBy: (exam) => exam.papers },
    {
      id: 'status',
      header: t('columns.status'),
      cell: (exam) => (
        <StatusIndicator type={exam.published ? 'success' : 'in-progress'}>
          {t(exam.published ? 'status.published' : 'status.open')}
        </StatusIndicator>
      ),
    },
  ];

  return (
    <>
      <DataTable
        id="exams"
        title={t('title')}
        description={t('description')}
        actions={canEdit && addButton(true)}
        items={exams}
        columns={columns}
        search={(exam) => `${exam.name} ${exam.term ?? ''} ${exam.classes}`}
        searchPlaceholder={t('searchPlaceholder')}
        empty={{ icon: 'exams', heading: t('empty.heading'), body: t('empty.body'), action: canEdit && addButton(false) }}
      />
      <Dialog
        visible={adding}
        header={t('add')}
        confirm={t('create')}
        cancel={t('cancel')}
        busy={busy}
        onConfirm={() => void create()}
        onDismiss={() => setAdding(false)}
      >
        <SpaceBetween size="m">
          {error && !error.fieldErrors && <Alert type="error">{error.message}</Alert>}
          {classes.length === 0 && <Alert type="warning">{t('noClasses')}</Alert>}
          <FormField label={t('columns.name')} constraintText={t('nameHint')} errorText={error?.fieldErrors?.name}>
            <Input value={values.name} autoComplete={false} onChange={({ detail }) => setValues({ ...values, name: detail.value })} />
          </FormField>
          <FormField label={t('columns.type')} errorText={error?.fieldErrors?.type}>
            <Select
              selectedOption={typeOptions.find((option) => option.value === values.type) ?? null}
              options={typeOptions}
              onChange={({ detail }) => setValues({ ...values, type: detail.selectedOption.value ?? 'other' })}
            />
          </FormField>
          {terms.length > 0 && (
            <FormField label={t('columns.term')} errorText={error?.fieldErrors?.termId}>
              <Select
                selectedOption={termOptions.find((option) => option.value === values.termId) ?? null}
                options={termOptions}
                onChange={({ detail }) => setValues({ ...values, termId: detail.selectedOption.value ?? '' })}
              />
            </FormField>
          )}
          <FormField label={t('columns.classes')} errorText={error?.fieldErrors?.classIds}>
            <Multiselect
              placeholder={t('classesPlaceholder')}
              selectedOptions={options(classes).filter((option) => classIds.includes(option.value))}
              options={options(classes)}
              onChange={({ detail }) => setClassIds(detail.selectedOptions.map((option) => option.value ?? ''))}
            />
          </FormField>
        </SpaceBetween>
      </Dialog>
    </>
  );
}

const PAPER = { classId: '', subjectId: '', date: '', maxMarks: '100', passMarks: '33' };
type Paper = ExamDetail['schedules'][number];

export function ExamView({
  exam,
  canEdit,
  canLock,
  canPublish,
}: {
  exam: ExamDetail;
  canEdit: boolean;
  canLock: boolean;
  canPublish: boolean;
}) {
  const t = useTranslations('exams');
  useCrumb(exam.name);
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [paper, setPaper] = useState(PAPER);
  const [unlocking, setUnlocking] = useState<Paper | null>(null);
  const [reason, setReason] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const editable = canEdit && !exam.published;
  const allLocked = exam.schedules.length > 0 && exam.schedules.every((schedule) => schedule.locked);

  const finish = (result: { ok: boolean; error?: { message: string } }, success: string) => {
    setBusy(false);
    setFeedback(result.ok ? { type: 'success', text: success } : { type: 'error', text: result.error?.message ?? '' });
    router.refresh();
  };

  async function addPaper() {
    setBusy(true);
    setError(null);
    const result = await upsertExamSchedule({ examId: exam.id, ...paper });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setAdding(false);
    setPaper({ ...PAPER, classId: paper.classId, date: paper.date });
    router.refresh();
  }

  async function lock(target: Paper) {
    setBusy(true);
    finish(await lockMarks({ examScheduleId: target.id, locked: true }), t('locked', { subject: target.subject }));
  }

  async function unlock() {
    if (!unlocking) return;
    setBusy(true);
    const result = await lockMarks({ examScheduleId: unlocking.id, locked: false, reason });
    if (!result.ok && result.error.fieldErrors?.reason) {
      setBusy(false);
      return setError(result.error);
    }
    finish(result, t('unlocked', { subject: unlocking.subject }));
    setUnlocking(null);
    setReason('');
  }

  async function announce() {
    setBusy(true);
    const result = await publishExamTimetable(exam.id);
    finish(result, result.ok ? t('timetable.done', { name: result.data.name, count: result.data.notified }) : '');
    setAnnouncing(false);
  }

  async function publish() {
    setBusy(true);
    finish(await publishExamResults(exam.id), t('publishedDone', { name: exam.name }));
    setPublishing(false);
  }

  const number = (field: 'maxMarks' | 'passMarks') => (
    <FormField label={t(`paper.${field}`)} errorText={error?.fieldErrors?.[field]}>
      <Input
        type="number"
        inputMode="numeric"
        value={paper[field]}
        onChange={({ detail }) => setPaper({ ...paper, [field]: detail.value })}
      />
    </FormField>
  );
  const choose = (field: 'classId' | 'subjectId', items: Option[]) => (
    <FormField label={t(`paper.${field}`)} errorText={error?.fieldErrors?.[field]}>
      <Select
        placeholder={t(`paper.${field}Placeholder`)}
        selectedOption={options(items).find((option) => option.value === paper[field]) ?? null}
        options={options(items)}
        onChange={({ detail }) => setPaper({ ...paper, [field]: detail.selectedOption.value ?? '' })}
      />
    </FormField>
  );

  const paperColumns: Column<Paper>[] = [
    { id: 'date', header: t('paper.date'), cell: (row) => day(row.date), sortBy: (row) => row.date },
    { id: 'class', header: t('paper.classId'), cell: (row) => row.className, sortBy: (row) => row.className },
    {
      id: 'subject',
      header: t('paper.subjectId'),
      isRowHeader: true,
      cell: (row) => <AppLink href={`/exams/${exam.id}/marks?paper=${row.id}`}>{row.subject}</AppLink>,
      sortBy: (row) => row.subject,
    },
    { id: 'marks', header: t('paper.marks'), cell: (row) => t('paper.maxPass', { max: row.maxMarks, pass: row.passMarks }) },
    { id: 'entered', header: t('paper.entered'), cell: (row) => row.entered, sortBy: (row) => row.entered },
    {
      id: 'status',
      header: t('columns.status'),
      cell: (row) =>
        row.locked ? (
          <StatusIndicator type="success">{t('paper.locked')}</StatusIndicator>
        ) : row.sectionCount > 0 && row.submittedSections >= row.sectionCount ? (
          <StatusIndicator type="pending">{t('paper.submitted')}</StatusIndicator>
        ) : (
          <StatusIndicator type="in-progress">
            {row.submittedSections > 0
              ? t('paper.sectionsSubmitted', { done: row.submittedSections, total: row.sectionCount })
              : t('paper.open')}
          </StatusIndicator>
        ),
    },
    ...(canLock && !exam.published
      ? [
          {
            id: 'actions',
            header: t('columns.actions'),
            cell: (row: Paper) =>
              row.locked ? (
                <Button
                  variant="inline-link"
                  ariaLabel={t('unlockLabel', { subject: row.subject, className: row.className })}
                  onClick={() => {
                    setError(null);
                    setUnlocking(row);
                  }}
                >
                  {t('unlock')}
                </Button>
              ) : (
                <Button
                  variant="inline-link"
                  loading={busy}
                  ariaLabel={t('lockLabel', { subject: row.subject, className: row.className })}
                  onClick={() => void lock(row)}
                >
                  {t('lock')}
                </Button>
              ),
          },
        ]
      : []),
  ];

  return (
    <>
      <DataTable
        id="exams-papers"
        variant="h1"
        title={exam.name}
        description={t('examDescription', { type: t(`type.${exam.type}`), classes: exam.classes })}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            {canPublish && !exam.published && exam.schedules.length > 0 && (
              <Button onClick={() => setAnnouncing(true)}>
                {t(exam.timetablePublishedAt ? 'timetable.republish' : 'timetable.publish')}
              </Button>
            )}
            {canPublish && !exam.published && (
              <Button disabled={!allLocked} onClick={() => setPublishing(true)}>
                {t('publish')}
              </Button>
            )}
            {editable && (
              <Button
                variant="primary"
                onClick={() => {
                  setError(null);
                  setAdding(true);
                }}
              >
                {t('paper.add')}
              </Button>
            )}
          </SpaceBetween>
        }
        above={
          <>
            {feedback && (
              <Alert type={feedback.type} dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setFeedback(null)}>
                {feedback.text}
              </Alert>
            )}
            {!feedback && exam.published && <Alert type="success">{t('publishedNote')}</Alert>}
            {!feedback && !exam.published && exam.timetablePublishedAt && (
              <Alert type="info">{t('timetable.publishedOn', { date: date.format(new Date(exam.timetablePublishedAt)) })}</Alert>
            )}
            {!feedback && !exam.published && canPublish && exam.schedules.length > 0 && !allLocked && (
              <Alert type="info">{t('lockFirst')}</Alert>
            )}
          </>
        }
        items={exam.schedules}
        columns={paperColumns}
        search={(row) => `${row.subject} ${row.className}`}
        searchPlaceholder={t('paper.searchPlaceholder')}
        empty={{ icon: 'exams', heading: t('paper.empty.heading'), body: t('paper.empty.body') }}
      />
      <Dialog
        visible={adding}
        header={t('paper.add')}
        confirm={t('paper.add')}
        cancel={t('cancel')}
        busy={busy}
        onConfirm={() => void addPaper()}
        onDismiss={() => setAdding(false)}
      >
        <SpaceBetween size="m">
          {error && !error.fieldErrors && <Alert type="error">{error.message}</Alert>}
          {exam.subjectOptions.length === 0 && <Alert type="warning">{t('paper.noSubjects')}</Alert>}
          {choose('classId', exam.classOptions)}
          {choose('subjectId', exam.subjectOptions)}
          <FormField label={t('paper.date')} constraintText={t('paper.dateHint')} errorText={error?.fieldErrors?.date}>
            <DatePicker value={paper.date} placeholder="YYYY/MM/DD" onChange={({ detail }) => setPaper({ ...paper, date: detail.value })} />
          </FormField>
          {number('maxMarks')}
          {number('passMarks')}
        </SpaceBetween>
      </Dialog>
      <Dialog
        visible={Boolean(unlocking)}
        header={t('unlockTitle', { subject: unlocking?.subject ?? '' })}
        confirm={t('unlock')}
        cancel={t('cancel')}
        busy={busy}
        onConfirm={() => void unlock()}
        onDismiss={() => setUnlocking(null)}
      >
        <FormField label={t('unlockReason')} description={t('unlockHint')} errorText={error?.fieldErrors?.reason}>
          <Textarea value={reason} rows={3} onChange={({ detail }) => setReason(detail.value)} />
        </FormField>
      </Dialog>
      <Dialog
        visible={announcing}
        header={t('timetable.title', { name: exam.name })}
        confirm={t(exam.timetablePublishedAt ? 'timetable.republish' : 'timetable.publish')}
        cancel={t('cancel')}
        busy={busy}
        onConfirm={() => void announce()}
        onDismiss={() => setAnnouncing(false)}
      >
        {t(exam.timetablePublishedAt ? 'timetable.rebody' : 'timetable.body')}
      </Dialog>
      <Dialog
        visible={publishing}
        header={t('publishTitle', { name: exam.name })}
        confirm={t('publish')}
        cancel={t('cancel')}
        busy={busy}
        onConfirm={() => void publish()}
        onDismiss={() => setPublishing(false)}
      >
        {t('publishBody')}
      </Dialog>
    </>
  );
}

const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export function MarksSheet({ sheet, history }: { sheet: Sheet; history: HistoryEntry[] | null }) {
  const t = useTranslations('exams');
  useCrumb(sheet.exam.name);
  const router = useRouter();
  const pathname = usePathname();
  const [marks, setMarks] = useState(
    () => new Map(sheet.students.map((student) => [student.id, student.marks === null ? '' : String(student.marks)])),
  );
  const [absent, setAbsent] = useState(() => new Set(sheet.students.filter((s) => s.isAbsent).map((s) => s.id)));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [filling, setFilling] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [read, setRead] = useState<{ rows: MarksFileRow[]; problems: MarksFileProblem[] } | null>(null);
  const { paper, section } = sheet;
  const rollOf = new Map(sheet.students.map((student) => [student.rollNo, student.id]));
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(
    `${MARKS_FILE_HEADER.join(',')}\r\n${sheet.students.map((student) => `${student.rollNo},`).join('\r\n')}\r\n`,
  )}`;

  async function chooseFile(next: File[]) {
    setFiles(next.slice(-1));
    const file = next.at(-1);
    setRead(file ? readMarksFile(await file.text(), new Set(rollOf.keys()), paper.maxMarks) : null);
  }

  function fill() {
    if (!read) return;
    const nextMarks = new Map(marks);
    const nextAbsent = new Set(absent);
    for (const row of read.rows) {
      const id = rollOf.get(row.rollNo) as string;
      nextMarks.set(id, row.marks === null ? '' : String(row.marks));
      if (row.absent) nextAbsent.add(id);
      else nextAbsent.delete(id);
    }
    setMarks(nextMarks);
    setAbsent(nextAbsent);
    setFeedback({ type: 'info', text: t('marks.fill.done', { count: read.rows.length }) });
    setFilling(false);
    setFiles([]);
    setRead(null);
  }
  const invalid = (id: string) => {
    const text = marks.get(id) ?? '';
    const value = Number(text);
    return text !== '' && (Number.isNaN(value) || value < 0 || value > paper.maxMarks || !Number.isInteger(value * 2));
  };
  const anyInvalid = sheet.students.some(({ id }) => !absent.has(id) && invalid(id));
  const unsaved = sheet.students.some(
    (student) =>
      absent.has(student.id) !== student.isAbsent ||
      (!absent.has(student.id) && (marks.get(student.id) ?? '') !== (student.marks === null ? '' : String(student.marks))),
  );

  async function submit() {
    if (!section) return;
    setBusy(true);
    const result = await submitMarks({ examScheduleId: paper.id, sectionId: section.id });
    setBusy(false);
    setSubmitting(false);
    setFeedback(
      result.ok
        ? { type: 'success', text: t(result.data.complete ? 'marks.submit.doneAll' : 'marks.submit.done', { subject: result.data.subject, section: result.data.section }) }
        : { type: 'error', text: result.error.message },
    );
    if (result.ok) router.refresh();
  }

  async function save() {
    if (!section) return;
    setBusy(true);
    setFeedback(null);
    const result = await saveMarks({
      examScheduleId: paper.id,
      sectionId: section.id,
      entries: sheet.students.map(({ id }) => {
        const text = marks.get(id) ?? '';
        const isAbsent = absent.has(id);
        return { studentId: id, isAbsent, marks: isAbsent || text === '' ? null : Number(text) };
      }),
    });
    setBusy(false);
    setFeedback(
      result.ok ? { type: 'success', text: t('marks.saved', result.data) } : { type: 'error', text: result.error.message },
    );
    if (result.ok) router.refresh();
  }

  const notice = sheet.exam.published
    ? t('marks.published')
    : paper.locked
      ? t('marks.locked')
      : !section
        ? t('marks.noSection')
        : sheet.submitted && !sheet.canEdit
          ? t('marks.submit.notice')
          : !sheet.canEdit
            ? t('marks.readOnly')
            : null;

  const markColumns: Column<(typeof sheet.students)[number]>[] = [
    { id: 'rollNo', header: t('marks.rollNo'), cell: (student) => student.rollNo, width: 110, sortBy: (student) => student.rollNo },
    { id: 'name', header: t('marks.student'), cell: (student) => student.name, isRowHeader: true, sortBy: (student) => student.name },
    {
      id: 'marks',
      header: t('marks.outOf', { max: paper.maxMarks }),
      width: 200,
      cell: (student) => (
        <Input
          type="number"
          inputMode="decimal"
          step={0.5}
          ariaLabel={t('marks.marksFor', { name: student.name })}
          value={absent.has(student.id) ? '' : (marks.get(student.id) ?? '')}
          disabled={!sheet.canEdit || absent.has(student.id)}
          invalid={!absent.has(student.id) && invalid(student.id)}
          onChange={({ detail }) => setMarks((current) => new Map(current).set(student.id, detail.value))}
        />
      ),
    },
    {
      id: 'absent',
      header: t('marks.absent'),
      cell: (student) => (
        <Checkbox
          ariaLabel={t('marks.absentFor', { name: student.name })}
          checked={absent.has(student.id)}
          disabled={!sheet.canEdit}
          onChange={({ detail }) =>
            setAbsent((current) => {
              const next = new Set(current);
              if (detail.checked) next.add(student.id);
              else next.delete(student.id);
              return next;
            })
          }
        />
      ),
    },
    { id: 'grade', header: t('marks.grade'), cell: (student) => student.grade ?? '—' },
  ];

  return (
    <>
    <DataTable
      id="exams-marks"
      variant="h1"
      defaultPageSize={100}
      title={t('marks.title', { subject: paper.subject })}
      description={t('marks.description', {
        exam: sheet.exam.name,
        className: paper.className,
        date: day(paper.date),
        max: paper.maxMarks,
        pass: paper.passMarks,
      })}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button
            href={`/exams/${sheet.exam.id}`}
            onFollow={(event) => {
              event.preventDefault();
              router.push(`/exams/${sheet.exam.id}`);
            }}
          >
            {t('marks.back')}
          </Button>
          {sheet.canEdit && sheet.students.length > 0 && (
            <Button iconSvg={svg('upload')} onClick={() => setFilling(true)}>
              {t('marks.fill.button')}
            </Button>
          )}
          {sheet.canEdit && sheet.students.length > 0 && (
            <Button variant={sheet.canSubmit ? 'normal' : 'primary'} loading={busy} disabled={anyInvalid} onClick={() => void save()}>
              {t('marks.save')}
            </Button>
          )}
          {sheet.canSubmit && sheet.students.length > 0 && (
            <Button variant="primary" disabled={unsaved || anyInvalid} onClick={() => setSubmitting(true)}>
              {t('marks.submit.button')}
            </Button>
          )}
        </SpaceBetween>
      }
      above={
        <>
          {sheet.sections.length > 1 && (
            <FormField label={t('marks.section')}>
              <Select
                selectedOption={options(sheet.sections).find((option) => option.value === section?.id) ?? null}
                options={options(sheet.sections)}
                onChange={({ detail }) =>
                  router.replace(`${pathname}?paper=${paper.id}&section=${detail.selectedOption.value ?? ''}`)
                }
              />
            </FormField>
          )}
          {feedback && (
            <Alert type={feedback.type} dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setFeedback(null)}>
              {feedback.text}
            </Alert>
          )}
          {notice && !feedback && <Alert type="info">{notice}</Alert>}
          {sheet.canSubmit && unsaved && !feedback && <Alert type="info">{t('marks.submit.unsaved')}</Alert>}
        </>
      }
      items={sheet.students}
      columns={markColumns}
      search={(student) => `${student.rollNo} ${student.name}`}
      searchPlaceholder={t('marks.searchPlaceholder')}
      empty={{ icon: 'marksEntry', heading: t('marks.empty.heading'), body: t('marks.empty.body') }}
    />
    <Dialog
      visible={submitting}
      header={t('marks.submit.title', { subject: paper.subject, section: section?.name ?? '' })}
      confirm={t('marks.submit.button')}
      cancel={t('cancel')}
      busy={busy}
      onConfirm={() => void submit()}
      onDismiss={() => setSubmitting(false)}
    >
      {t('marks.submit.body')}
    </Dialog>
    <Modal
      visible={filling}
      header={t('marks.fill.title')}
      closeAriaLabel={t('cancel')}
      onDismiss={() => {
        setFilling(false);
        setFiles([]);
        setRead(null);
      }}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => setFilling(false)}>
              {t('cancel')}
            </Button>
            <Button variant="primary" disabled={!read || read.problems.length > 0} onClick={fill}>
              {t('marks.fill.apply')}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>{t('marks.fill.body')}</Box>
        <Button href={template} download={`marks-${paper.subject}.csv`} iconSvg={svg('download')}>
          {t('marks.fill.template')}
        </Button>
        <FormField label={t('marks.fill.file')} constraintText={t('marks.fill.hint', { max: paper.maxMarks })}>
          <FileUpload
            value={files}
            accept=".csv"
            showFileSize
            i18nStrings={{
              uploadButtonText: () => t('marks.fill.choose'),
              dropzoneText: () => t('marks.fill.drop'),
              removeFileAriaLabel: () => t('marks.fill.remove'),
              limitShowFewer: t('marks.fill.showFewer'),
              limitShowMore: t('marks.fill.showMore'),
              errorIconAriaLabel: t('marks.fill.errorIcon'),
            }}
            onChange={({ detail }) => void chooseFile(detail.value)}
          />
        </FormField>
        {read && read.problems.length === 0 && <Alert type="success">{t('marks.fill.ready', { count: read.rows.length })}</Alert>}
        {read && read.problems.length > 0 && (
          <Alert type="error" header={t('marks.fill.problems', { count: read.problems.length })}>
            <ul>
              {read.problems.slice(0, 10).map((problem) => (
                <li key={`${problem.line}-${problem.reason}`}>{t(`marks.fill.reason.${problem.reason}`, { line: problem.line })}</li>
              ))}
            </ul>
          </Alert>
        )}
      </SpaceBetween>
    </Modal>
    {history && (
      <DataTable
        id="exams-marks-history"
        title={t('marks.history.title')}
        items={history}
        columns={[
          { id: 'when', header: t('marks.history.when'), isRowHeader: true, cell: (entry) => when.format(new Date(entry.at)), sortBy: (entry) => entry.at },
          { id: 'who', header: t('marks.history.who'), cell: (entry) => entry.actor },
          {
            id: 'what',
            header: t('marks.history.what'),
            cell: (entry) => {
              const key = `marks.history.actions.${entry.action.replaceAll('.', '_')}`;
              return t.has(key) ? t(key) : entry.action;
            },
          },
        ]}
        search={(entry) => `${entry.actor} ${entry.action}`}
        searchPlaceholder={t('marks.history.searchPlaceholder')}
        empty={{ icon: 'auditLog', heading: t('marks.history.emptyHeading'), body: t('marks.history.emptyBody') }}
      />
    )}
    </>
  );
}
