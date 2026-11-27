'use client';

import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import Multiselect from '@cloudscape-design/components/multiselect';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea from '@cloudscape-design/components/textarea';
import TimeInput from '@cloudscape-design/components/time-input';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { AppLink } from '@/components/AppLink';
import { useCrumb } from '@/components/Crumb';
import { type Column, DataTable } from '@/components/DataTable';
import { svg } from '@/components/icons';
import { useRouter } from '@/i18n/navigation';
import { saveOfficeHours, sendMessage, startThread } from '@/server/modules/comms/actions';
import type { Contact, OfficeHours, ThreadDetail, ThreadRow } from '@/server/modules/comms/messages';

const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const clock = new Intl.DateTimeFormat('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const DAYS = [1, 2, 3, 4, 5, 6, 0];
type Failure = { message: string; fieldErrors?: Record<string, string> };

/** "Class teacher, 7-B", "Mother" or the subjects someone teaches. */
function useDetail() {
  const t = useTranslations('comms.messages');
  const tRelation = useTranslations('sis.students.relation');
  return (detail: string) =>
    detail
      .split(', ')
      .map((part) =>
        part.startsWith('class:') ? t('classTeacherOf', { section: part.slice(6) }) : part.startsWith('relation:') ? tRelation(part.slice(9)) : part,
      )
      .join(', ');
}

async function contacts<T>(query: string): Promise<T> {
  const response = await fetch(`/api/v1/messages/contacts?${query}`);
  const body = (await response.json()) as { ok: boolean; data: T };
  return body.data;
}

export function MessagesInbox({ threads, officeHours, isTeacher }: { threads: ThreadRow[]; officeHours: OfficeHours | null; isTeacher: boolean }) {
  const t = useTranslations('comms.messages');
  const [writing, setWriting] = useState(false);
  const [editingHours, setEditingHours] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const newButton = (primary: boolean) => (
    <Button {...(primary && { variant: 'primary' as const })} iconSvg={svg('send')} onClick={() => setWriting(true)}>
      {t('new')}
    </Button>
  );

  const columns: Column<ThreadRow>[] = [
    {
      id: 'subject',
      header: t('columns.subject'),
      isRowHeader: true,
      cell: (row) => (
        <>
          <Box fontWeight={row.unread ? 'bold' : 'normal'}>
            <AppLink href={`/messages/${row.id}`}>{row.subject}</AppLink>
          </Box>
          <Box color="text-body-secondary">{row.lastMessage}</Box>
        </>
      ),
    },
    { id: 'with', header: t('columns.with'), cell: (row) => row.with, sortBy: (row) => row.with },
    { id: 'student', header: t('columns.student'), cell: (row) => row.student, sortBy: (row) => row.student },
    {
      id: 'last',
      header: t('columns.last'),
      cell: (row) => when.format(new Date(row.lastMessageAt)),
      sortBy: (row) => row.lastMessageAt,
    },
    {
      id: 'unread',
      header: t('columns.unread'),
      cell: (row) => (row.unread ? <StatusIndicator type="info">{t('unread', { count: row.unread })}</StatusIndicator> : '—'),
      sortBy: (row) => row.unread,
    },
  ];

  return (
    <>
      <DataTable
        id="messages"
        title={t('title')}
        description={t('description')}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            {isTeacher && (
              <Button iconSvg={svg('calendar')} onClick={() => setEditingHours(true)}>
                {t('hours.button')}
              </Button>
            )}
            {newButton(true)}
          </SpaceBetween>
        }
        above={
          <>
            {saved && (
              <Alert type="success" dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setSaved(null)}>
                {saved}
              </Alert>
            )}
            {isTeacher && !officeHours && !saved && <Alert type="info">{t('hours.none')}</Alert>}
          </>
        }
        items={threads}
        columns={columns}
        search={(row) => `${row.subject} ${row.with} ${row.student} ${row.lastMessage}`}
        searchPlaceholder={t('searchPlaceholder')}
        empty={{ icon: 'messages', heading: t('empty.heading'), body: t('empty.body'), action: newButton(false) }}
      />
      {writing && <NewMessage onClose={() => setWriting(false)} />}
      {editingHours && (
        <OfficeHoursModal
          hours={officeHours}
          onClose={(message) => {
            setEditingHours(false);
            if (message) setSaved(message);
          }}
        />
      )}
    </>
  );
}

function NewMessage({ onClose }: { onClose: () => void }) {
  const t = useTranslations('comms.messages');
  const describe = useDetail();
  const router = useRouter();
  const [students, setStudents] = useState<SelectProps.Option[]>([]);
  const [loading, setLoading] = useState(false);
  const [student, setStudent] = useState<SelectProps.Option | null>(null);
  const [recipients, setRecipients] = useState<Contact[] | null>(null);
  const [recipient, setRecipient] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);

  const search = async (q: string) => {
    setLoading(true);
    const found = await contacts<{ students: { id: string; name: string; detail: string }[] }>(`q=${encodeURIComponent(q)}`);
    setStudents(found.students.map((option) => ({ value: option.id, label: option.name, description: option.detail })));
    setLoading(false);
  };
  async function choose(option: SelectProps.Option) {
    setStudent(option);
    setRecipient(null);
    setRecipients(null);
    const found = await contacts<{ recipients: Contact[] }>(`student=${option.value ?? ''}`);
    setRecipients(found.recipients);
    if (found.recipients.length === 1) setRecipient(found.recipients[0]?.userId ?? null);
  }

  async function send() {
    setBusy(true);
    setError(null);
    const result = await startThread({
      studentId: student?.value ?? '',
      recipientId: recipient ?? '',
      subject,
      body,
      idempotencyKey: crypto.randomUUID(),
    });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    router.push(`/messages/${result.data.threadId}`);
  }

  const recipientOptions = (recipients ?? []).map((contact) => ({ value: contact.userId, label: contact.name, description: describe(contact.detail) }));
  return (
    <Modal
      visible
      size="medium"
      header={t('new')}
      closeAriaLabel={t('cancel')}
      onDismiss={onClose}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button variant="primary" iconSvg={svg('send')} loading={busy} disabled={!recipient || !subject.trim() || !body.trim()} onClick={() => void send()}>
              {t('send')}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {error && !error.fieldErrors && <Alert type="error">{error.message}</Alert>}
        <FormField label={t('student')} errorText={error?.fieldErrors?.studentId}>
          <Select
            selectedOption={student}
            options={students}
            filteringType="manual"
            statusType={loading ? 'loading' : 'finished'}
            loadingText={t('searching')}
            empty={t('noStudents')}
            placeholder={t('studentPlaceholder')}
            onLoadItems={({ detail }) => void search(detail.filteringText)}
            onChange={({ detail }) => void choose(detail.selectedOption)}
          />
        </FormField>
        {recipients && recipients.length === 0 && <Alert type="info">{t('noRecipients')}</Alert>}
        {recipients && recipients.length > 0 && (
          <FormField label={t('to')} errorText={error?.fieldErrors?.recipientId}>
            <Select
              selectedOption={recipientOptions.find((option) => option.value === recipient) ?? null}
              options={recipientOptions}
              placeholder={t('toPlaceholder')}
              onChange={({ detail }) => setRecipient(detail.selectedOption.value ?? null)}
            />
          </FormField>
        )}
        <FormField label={t('subject')} errorText={error?.fieldErrors?.subject}>
          <Input value={subject} onChange={({ detail }) => setSubject(detail.value)} />
        </FormField>
        <FormField label={t('message')} constraintText={t('messageHint')} errorText={error?.fieldErrors?.body}>
          <Textarea value={body} rows={5} onChange={({ detail }) => setBody(detail.value)} />
        </FormField>
      </SpaceBetween>
    </Modal>
  );
}

function OfficeHoursModal({ hours, onClose }: { hours: OfficeHours | null; onClose: (saved?: string) => void }) {
  const t = useTranslations('comms.messages.hours');
  const tDay = useTranslations('comms.messages.days');
  const [days, setDays] = useState<number[]>(hours?.days ?? [1, 2, 3, 4, 5]);
  const [start, setStart] = useState(hours?.start ?? '15:00');
  const [end, setEnd] = useState(hours?.end ?? '17:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const options = DAYS.map((day) => ({ value: String(day), label: tDay(String(day)) }));

  async function save(clear: boolean) {
    setBusy(true);
    const result = await saveOfficeHours(clear ? null : { days, start, end });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onClose(t(clear ? 'cleared' : 'saved'));
  }

  return (
    <Modal
      visible
      header={t('title')}
      closeAriaLabel={t('cancel')}
      onDismiss={() => onClose()}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            {hours && (
              <Button variant="link" loading={busy} onClick={() => void save(true)}>
                {t('clear')}
              </Button>
            )}
            <Button variant="primary" loading={busy} onClick={() => void save(false)}>
              {t('save')}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>{t('body')}</Box>
        {error && !error.fieldErrors && <Alert type="error">{error.message}</Alert>}
        <FormField label={t('days')} errorText={error?.fieldErrors?.days}>
          <Multiselect
            selectedOptions={options.filter((option) => days.includes(Number(option.value)))}
            options={options}
            onChange={({ detail }) => setDays(detail.selectedOptions.map((option) => Number(option.value)))}
          />
        </FormField>
        <SpaceBetween direction="horizontal" size="m">
          <FormField label={t('start')} errorText={error?.fieldErrors?.start}>
            <TimeInput format="hh:mm" placeholder="hh:mm" value={start} onChange={({ detail }) => setStart(detail.value)} />
          </FormField>
          <FormField label={t('end')} errorText={error?.fieldErrors?.end}>
            <TimeInput format="hh:mm" placeholder="hh:mm" value={end} onChange={({ detail }) => setEnd(detail.value)} />
          </FormField>
        </SpaceBetween>
      </SpaceBetween>
    </Modal>
  );
}

export function ThreadView({ thread }: { thread: ThreadDetail }) {
  const t = useTranslations('comms.messages');
  const describe = useDetail();
  useCrumb(thread.subject);
  const router = useRouter();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  // New replies appear without a reload while the conversation is open.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 20_000);
    return () => clearInterval(timer);
  }, [router]);

  async function send() {
    setBusy(true);
    const result = await sendMessage({ threadId: thread.id, body, idempotencyKey: crypto.randomUUID() });
    setBusy(false);
    if (!result.ok) return setNotice({ type: 'error', text: result.error.message });
    setBody('');
    setNotice(result.data.notifyAt ? { type: 'info', text: t('notifyAt', { name: thread.with.name, time: clock.format(new Date(result.data.notifyAt)) }) } : null);
    router.refresh();
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={t('about', { name: thread.with.name, detail: describe(thread.with.detail), student: thread.student })}
        >
          {thread.subject}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container>
          <SpaceBetween size="m">
            {thread.messages.map((message) => (
              <div key={message.id} role="article" aria-label={t('from', { name: message.mine ? t('you') : message.sender })}>
                <SpaceBetween size="xxxs">
                  <Box fontWeight="bold">
                    {message.mine ? t('you') : message.sender}{' '}
                    <Box variant="span" color="text-body-secondary" fontWeight="normal">
                      · {when.format(new Date(message.sentAt))}
                    </Box>
                  </Box>
                  {message.auto && <StatusIndicator type="info">{t('automatic')}</StatusIndicator>}
                  <Box variant="p">{message.body}</Box>
                </SpaceBetween>
              </div>
            ))}
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">{t('reply')}</Header>}>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <SpaceBetween size="s">
              {notice && (
                <Alert type={notice.type} dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setNotice(null)}>
                  {notice.text}
                </Alert>
              )}
              <FormField label={t('message')} constraintText={t('messageHint')}>
                <Textarea value={body} rows={4} onChange={({ detail }) => setBody(detail.value)} />
              </FormField>
              <Button variant="primary" iconSvg={svg('send')} loading={busy} disabled={!body.trim()}>
                {t('send')}
              </Button>
            </SpaceBetween>
          </form>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
