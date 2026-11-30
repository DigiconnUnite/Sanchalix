'use client';

import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FileUpload from '@cloudscape-design/components/file-upload';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import Textarea from '@cloudscape-design/components/textarea';
import TokenGroup from '@cloudscape-design/components/token-group';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useCrumb } from '@/components/Crumb';
import { type Column, DataTable } from '@/components/DataTable';
import { svg } from '@/components/icons';
import { usePathname, useRouter } from '@/i18n/navigation';
import { evaluateSubmission } from '@/server/modules/homework/actions';
import type { HomeworkDetail as Detail, RosterStatus, SubmissionView } from '@/server/modules/homework/submissions';
import { AttachmentLinks } from './Attachments';

const MAX_FILES = 5;
const PHOTO_BYTES = 1.5 * 1024 * 1024;
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const day = (value: string) => date.format(new Date(`${value}T00:00:00Z`));
const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' });

const STATUS: Record<RosterStatus, StatusIndicatorProps.Type> = {
  pending: 'pending',
  missing: 'error',
  submitted: 'success',
  late: 'warning',
  evaluated: 'success',
};

type Staff = Extract<Detail['view'], { kind: 'staff' }>;
type Family = Extract<Detail['view'], { kind: 'family' }>;
type Row = Staff['roster'][number];

/** A phone photo is often 4–8 MB. It is redrawn as a JPEG of at most 1.5 MB before it leaves the device. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= PHOTO_BYTES) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let blob: Blob | null = null;
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= PHOTO_BYTES) break;
  }
  return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
}

function SubmittedFiles({ submission }: { submission: SubmissionView }) {
  const t = useTranslations('homework.detail');
  if (submission.attachments.length === 0) return null;
  return (
    <SpaceBetween direction="horizontal" size="s">
      {submission.attachments.map((file) => (
        <Link
          key={file.id}
          href={`/api/v1/homework/submissions/${submission.id}/files/${file.id}`}
          external
          externalIconAriaLabel={t('opensFile')}
        >
          {file.fileName}
        </Link>
      ))}
    </SpaceBetween>
  );
}

export function HomeworkDetailView({ homework }: { homework: Detail }) {
  const t = useTranslations('homework.detail');
  useCrumb(homework.title);
  const { view } = homework;

  return (
    <ContentLayout
      header={
        <Header variant="h1" description={t('summary', { subject: homework.subject, sections: homework.sections, teacher: homework.teacher })}>
          {homework.title}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">{t('about')}</Header>}>
          <SpaceBetween size="m">
            <KeyValuePairs
              columns={4}
              items={[
                { label: t('assignedOn'), value: day(homework.assignedOn) },
                {
                  label: t('dueOn'),
                  value: (
                    <StatusIndicator type={homework.isPastDue ? 'stopped' : 'pending'}>{day(homework.dueOn)}</StatusIndicator>
                  ),
                },
                { label: t('marking'), value: homework.graded ? t('outOf', { max: homework.maxMarks ?? 0 }) : t('notGraded') },
                { label: t('lateWork'), value: t(homework.allowLate ? 'lateAllowed' : 'lateRefused') },
              ]}
            />
            {homework.instructions && <Box variant="p">{homework.instructions}</Box>}
            <AttachmentLinks homeworkId={homework.id} files={homework.attachments} />
          </SpaceBetween>
        </Container>
        {view.kind === 'staff' ? <Roster homework={homework} view={view} /> : <FamilyWork homework={homework} view={view} />}
      </SpaceBetween>
    </ContentLayout>
  );
}

function Roster({ homework, view }: { homework: Detail; view: Staff }) {
  const t = useTranslations('homework.detail');
  const router = useRouter();
  const [open, setOpen] = useState<Row | null>(null);
  const [marks, setMarks] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; fieldErrors?: Record<string, string> } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const counts = view.roster.reduce<Record<RosterStatus, number>>(
    (sum, row) => ({ ...sum, [row.status]: sum[row.status] + 1 }),
    { pending: 0, missing: 0, submitted: 0, late: 0, evaluated: 0 },
  );
  const handedIn = view.roster.filter((row) => row.submission);

  const show = (row: Row | null) => {
    setOpen(row);
    setError(null);
    setMarks(row?.submission?.marks == null ? '' : String(row.submission.marks));
    setFeedback(row?.submission?.feedback ?? '');
  };

  async function save(next: boolean) {
    if (!open?.submission) return;
    setBusy(true);
    setError(null);
    const result = await evaluateSubmission({ submissionId: open.submission.id, marks, feedback });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setNotice(t('checked', { name: open.name }));
    const after = handedIn.slice(handedIn.indexOf(open) + 1).find((row) => row.status !== 'evaluated');
    show(next ? (after ?? null) : null);
    router.refresh();
  }

  const columns: Column<Row>[] = [
    { id: 'rollNo', header: t('rollNo'), cell: (row) => row.rollNo, width: 100, sortBy: (row) => row.rollNo },
    { id: 'name', header: t('student'), isRowHeader: true, cell: (row) => row.name, sortBy: (row) => row.name },
    { id: 'section', header: t('section'), cell: (row) => row.section, sortBy: (row) => row.section },
    {
      id: 'status',
      header: t('status'),
      cell: (row) => <StatusIndicator type={STATUS[row.status]}>{t(`statuses.${row.status}`)}</StatusIndicator>,
      sortBy: (row) => row.status,
    },
    {
      id: 'submittedAt',
      header: t('submittedAt'),
      cell: (row) => (row.submission ? when.format(new Date(row.submission.submittedAt)) : '—'),
      sortBy: (row) => row.submission?.submittedAt ?? '',
    },
    ...(homework.graded
      ? [{ id: 'marks', header: t('marks'), cell: (row: Row) => row.submission?.marks ?? '—', sortBy: (row: Row) => row.submission?.marks ?? -1 }]
      : []),
    {
      id: 'actions',
      header: t('actions'),
      cell: (row) =>
        row.submission && (
          <Button variant="inline-link" ariaLabel={t(view.canEvaluate ? 'checkLabel' : 'viewLabel', { name: row.name })} onClick={() => show(row)}>
            {t(view.canEvaluate ? (row.status === 'evaluated' ? 'recheck' : 'check') : 'view')}
          </Button>
        ),
    },
  ];

  return (
    <>
      <DataTable
        id="homework-submissions"
        title={t('submissions')}
        description={t('counts', { ...counts, total: view.roster.length })}
        above={
          notice && (
            <Alert type="success" dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setNotice(null)}>
              {notice}
            </Alert>
          )
        }
        items={view.roster}
        columns={columns}
        trackBy="studentId"
        defaultPageSize={100}
        search={(row) => `${row.rollNo} ${row.name} ${row.section}`}
        searchPlaceholder={t('searchPlaceholder')}
        empty={{ icon: 'students', heading: t('noStudents.heading'), body: t('noStudents.body') }}
      />
      <Modal
        visible={Boolean(open)}
        size="large"
        header={open ? t('workOf', { name: open.name }) : ''}
        closeAriaLabel={t('close')}
        onDismiss={() => show(null)}
        footer={
          view.canEvaluate && (
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="link" onClick={() => show(null)}>
                  {t('close')}
                </Button>
                <Button loading={busy} onClick={() => void save(false)}>
                  {t('save')}
                </Button>
                <Button variant="primary" loading={busy} onClick={() => void save(true)}>
                  {t('saveNext')}
                </Button>
              </SpaceBetween>
            </Box>
          )
        }
      >
        {open?.submission && (
          <SpaceBetween size="m">
            {error && !error.fieldErrors && <Alert type="error">{error.message}</Alert>}
            <StatusIndicator type={STATUS[open.status]}>
              {t('handedIn', { when: when.format(new Date(open.submission.submittedAt)) })}
              {open.submission.isLate && ` · ${t('statuses.late')}`}
            </StatusIndicator>
            {open.submission.text && <Box variant="p">{open.submission.text}</Box>}
            <SubmittedFiles submission={open.submission} />
            {view.canEvaluate ? (
              <>
                {homework.graded && (
                  <FormField label={t('marksOutOf', { max: homework.maxMarks ?? 0 })} errorText={error?.fieldErrors?.marks}>
                    <Input type="number" inputMode="decimal" step={0.5} value={marks} onChange={({ detail }) => setMarks(detail.value)} />
                  </FormField>
                )}
                <FormField label={t('feedback')} constraintText={t('feedbackHint')} errorText={error?.fieldErrors?.feedback}>
                  <Textarea value={feedback} rows={3} onChange={({ detail }) => setFeedback(detail.value)} />
                </FormField>
              </>
            ) : (
              open.submission.status === 'evaluated' && <Evaluation submission={open.submission} graded={homework.graded} max={homework.maxMarks} />
            )}
          </SpaceBetween>
        )}
      </Modal>
    </>
  );
}

function Evaluation({ submission, graded, max }: { submission: SubmissionView; graded: boolean; max: number | null }) {
  const t = useTranslations('homework.detail');
  return (
    <KeyValuePairs
      columns={2}
      items={[
        ...(graded ? [{ label: t('marks'), value: t('marksValue', { marks: submission.marks ?? 0, max: max ?? 0 }) }] : []),
        { label: t('feedback'), value: submission.feedback || '—' },
      ]}
    />
  );
}

function FamilyWork({ homework, view }: { homework: Detail; view: Family }) {
  const t = useTranslations('homework.detail');
  const router = useRouter();
  const pathname = usePathname();
  const camera = useRef<HTMLInputElement>(null);
  const { submission } = view;
  const [text, setText] = useState(submission?.text ?? '');
  const [keep, setKeep] = useState(submission?.attachments ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const room = MAX_FILES - keep.length - files.length;

  const add = async (picked: File[]) => setFiles([...files, ...(await Promise.all(picked.map(shrink)))].slice(0, MAX_FILES - keep.length));

  async function submit() {
    setBusy(true);
    setResult(null);
    const form = new FormData();
    form.set('text', text);
    for (const file of keep) form.append('keep', file.id);
    for (const file of files) form.append('files', file);
    try {
      const response = await fetch(`/api/v1/homework/${homework.id}/submission`, { method: 'POST', body: form });
      const body = (await response.json()) as { ok: boolean; data?: { isLate: boolean; teacher: string }; error?: { message: string } };
      if (!body.ok || !body.data) throw new Error(body.error?.message ?? t('failed'));
      setResult({
        type: 'success',
        text: t(body.data.isLate ? 'sentLate' : 'sent', { teacher: body.data.teacher, time: time.format(new Date()) }),
      });
      setFiles([]);
      router.refresh();
    } catch (error) {
      setResult({ type: 'error', text: error instanceof Error ? error.message : t('failed') });
    } finally {
      setBusy(false);
    }
  }

  const status: RosterStatus = submission
    ? submission.status === 'evaluated'
      ? 'evaluated'
      : submission.isLate
        ? 'late'
        : 'submitted'
    : homework.isPastDue
      ? 'missing'
      : 'pending';

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            view.children.length > 1 && (
              <Select
                ariaLabel={t('child')}
                selectedOption={{ value: view.student.id, label: view.student.name }}
                options={view.children.map((child) => ({ value: child.id, label: child.name }))}
                onChange={({ detail }) => router.replace(`${pathname}?student=${detail.selectedOption.value ?? ''}`)}
              />
            )
          }
        >
          {t('yourWork', { name: view.student.name })}
        </Header>
      }
    >
      <SpaceBetween size="m">
        {result && (
          <Alert type={result.type} dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setResult(null)}>
            {result.text}
          </Alert>
        )}
        <StatusIndicator type={STATUS[status]}>
          {submission ? t('handedIn', { when: when.format(new Date(submission.submittedAt)) }) : t(`statuses.${status}`)}
          {submission?.isLate && ` · ${t('statuses.late')}`}
        </StatusIndicator>
        {submission?.status === 'evaluated' && <Evaluation submission={submission} graded={homework.graded} max={homework.maxMarks} />}
        {homework.closed && !submission && <Alert type="info">{t('closed', { date: day(homework.dueOn) })}</Alert>}

        {view.canSubmit ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <SpaceBetween size="m">
              {homework.isPastDue && <Alert type="warning">{t('lateWarning')}</Alert>}
              <FormField label={t('answer')} constraintText={t('answerHint')}>
                <Textarea value={text} rows={5} onChange={({ detail }) => setText(detail.value)} />
              </FormField>
              {keep.length > 0 && (
                <FormField label={t('keptFiles')}>
                  <TokenGroup
                    items={keep.map((file) => ({ label: file.fileName, dismissLabel: t('removeFile', { name: file.fileName }) }))}
                    onDismiss={({ detail }) => setKeep(keep.filter((_, index) => index !== detail.itemIndex))}
                  />
                </FormField>
              )}
              <FormField label={t('files')} constraintText={t('filesHint', { max: MAX_FILES })}>
                <SpaceBetween size="s">
                  <Button formAction="none" iconSvg={svg('camera')} disabled={room <= 0} onClick={() => camera.current?.click()}>
                    {t('takePhoto')}
                  </Button>
                  {/* Cloudscape's FileUpload can't ask for the camera, so this hidden input opens it on phones. */}
                  <input
                    ref={camera}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    hidden
                    aria-hidden="true"
                    tabIndex={-1}
                    onChange={(event) => {
                      void add([...(event.target.files ?? [])]);
                      event.target.value = '';
                    }}
                  />
                  <FileUpload
                    multiple
                    value={files}
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    showFileSize
                    showFileThumbnail
                    i18nStrings={{
                      uploadButtonText: () => t('chooseFiles'),
                      dropzoneText: () => t('dropFiles'),
                      removeFileAriaLabel: (index) => t('removeFile', { name: files[index]?.name ?? '' }),
                      limitShowFewer: t('showFewer'),
                      limitShowMore: t('showMore'),
                      errorIconAriaLabel: t('errorIcon'),
                    }}
                    onChange={({ detail }) => {
                      const added = detail.value.filter((file) => !files.includes(file));
                      const kept = files.filter((file) => detail.value.includes(file));
                      setFiles(kept);
                      if (added.length) void Promise.all(added.map(shrink)).then((done) => setFiles([...kept, ...done].slice(0, MAX_FILES - keep.length)));
                    }}
                  />
                </SpaceBetween>
              </FormField>
              <Button variant="primary" loading={busy} disabled={!text.trim() && keep.length + files.length === 0}>
                {t(submission ? 'resubmit' : 'submit')}
              </Button>
            </SpaceBetween>
          </form>
        ) : (
          submission && (
            <SpaceBetween size="s">
              {submission.text && <Box variant="p">{submission.text}</Box>}
              <SubmittedFiles submission={submission} />
            </SpaceBetween>
          )
        )}
      </SpaceBetween>
    </Container>
  );
}
