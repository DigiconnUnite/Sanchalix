'use client';

import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import DatePicker from '@cloudscape-design/components/date-picker';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import Multiselect from '@cloudscape-design/components/multiselect';
import SegmentedControl from '@cloudscape-design/components/segmented-control';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import TimeInput from '@cloudscape-design/components/time-input';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AppLink } from '@/components/AppLink';
import { useCrumb } from '@/components/Crumb';
import { type Column, DataTable } from '@/components/DataTable';
import { svg } from '@/components/icons';
import { usePathname, useRouter } from '@/i18n/navigation';
import { bookPtmSlot, cancelPtmBooking, closePtmEvent, createPtmEvent } from '@/server/modules/comms/actions';
import type { PtmDetail, PtmRow } from '@/server/modules/comms/ptm';

const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const day = (value: string) => date.format(new Date(`${value}T00:00:00Z`));
const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const span = (start: string, end: string) => `${clock.format(new Date(start))}–${clock.format(new Date(end))}`;
type Failure = { message: string; fieldErrors?: Record<string, string> };
type Feedback = { type: 'success' | 'error'; text: string };

export function PtmList({ events, canManage, sections }: { events: PtmRow[]; canManage: boolean; sections: { id: string; name: string }[] }) {
  const t = useTranslations('comms.ptm');
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [values, setValues] = useState({ title: '', date: '', slotMinutes: '10', start: '10:00', end: '13:00', mode: 'in_person', venue: '' });
  const [sectionIds, setSectionIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const sectionOptions = sections.map(({ id, name }) => ({ value: id, label: name }));
  const minuteOptions = ['5', '10', '15', '20', '30'].map((value) => ({ value, label: t('minutes', { count: Number(value) }) }));
  const createButton = (primary: boolean) => (
    <Button {...(primary && { variant: 'primary' as const })} iconSvg={svg('add')} onClick={() => setCreating(true)}>
      {t('create')}
    </Button>
  );

  async function create() {
    setBusy(true);
    setError(null);
    const result = await createPtmEvent({ ...values, sectionIds });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    router.push(`/ptm/${result.data.id}`);
  }

  const columns: Column<PtmRow>[] = [
    { id: 'title', header: t('columns.title'), isRowHeader: true, cell: (row) => <AppLink href={`/ptm/${row.id}`}>{row.title}</AppLink>, sortBy: (row) => row.title },
    { id: 'date', header: t('columns.date'), cell: (row) => `${day(row.date)} · ${row.time}`, sortBy: (row) => row.date },
    { id: 'sections', header: t('columns.sections'), cell: (row) => row.sections },
    ...(canManage ? [{ id: 'booked', header: t('columns.booked'), cell: (row: PtmRow) => t('bookedOf', { booked: row.booked, slots: row.slots }) }] : []),
    {
      id: 'status',
      header: t('columns.status'),
      cell: (row) => <StatusIndicator type={row.open ? 'success' : 'stopped'}>{t(row.open ? 'open' : 'closed')}</StatusIndicator>,
    },
  ];

  return (
    <>
      <DataTable
        id="ptm"
        title={t('title')}
        description={t('description')}
        actions={canManage && createButton(true)}
        items={events}
        columns={columns}
        search={(row) => `${row.title} ${row.sections}`}
        searchPlaceholder={t('searchPlaceholder')}
        empty={{ icon: 'ptm', heading: t('empty.heading'), body: t(canManage ? 'empty.bodyManage' : 'empty.body'), action: canManage && createButton(false) }}
      />
      <Modal
        visible={creating}
        size="large"
        header={t('create')}
        closeAriaLabel={t('cancel')}
        onDismiss={() => setCreating(false)}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setCreating(false)}>
                {t('cancel')}
              </Button>
              <Button variant="primary" loading={busy} onClick={() => void create()}>
                {t('createConfirm')}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          {error && !error.fieldErrors && <Alert type="error">{error.message}</Alert>}
          <FormField label={t('form.title')} errorText={error?.fieldErrors?.title}>
            <Input value={values.title} onChange={({ detail }) => setValues({ ...values, title: detail.value })} />
          </FormField>
          <FormField label={t('form.sections')} constraintText={t('form.sectionsHint')} errorText={error?.fieldErrors?.sectionIds}>
            <Multiselect
              selectedOptions={sectionOptions.filter((option) => sectionIds.includes(option.value))}
              options={sectionOptions}
              filteringType="auto"
              placeholder={t('form.sectionsPlaceholder')}
              onChange={({ detail }) => setSectionIds(detail.selectedOptions.map((option) => option.value ?? ''))}
            />
          </FormField>
          <ColumnLayout columns={2}>
            <FormField label={t('form.date')} errorText={error?.fieldErrors?.date}>
              <DatePicker value={values.date} placeholder="YYYY/MM/DD" onChange={({ detail }) => setValues({ ...values, date: detail.value })} />
            </FormField>
            <FormField label={t('form.slotMinutes')} errorText={error?.fieldErrors?.slotMinutes}>
              <Select
                selectedOption={minuteOptions.find((option) => option.value === values.slotMinutes) ?? null}
                options={minuteOptions}
                onChange={({ detail }) => setValues({ ...values, slotMinutes: detail.selectedOption.value ?? '10' })}
              />
            </FormField>
            <FormField label={t('form.start')} errorText={error?.fieldErrors?.start}>
              <TimeInput format="hh:mm" placeholder="hh:mm" value={values.start} onChange={({ detail }) => setValues({ ...values, start: detail.value })} />
            </FormField>
            <FormField label={t('form.end')} errorText={error?.fieldErrors?.end}>
              <TimeInput format="hh:mm" placeholder="hh:mm" value={values.end} onChange={({ detail }) => setValues({ ...values, end: detail.value })} />
            </FormField>
          </ColumnLayout>
          <FormField label={t('form.mode')}>
            <SegmentedControl
              selectedId={values.mode}
              options={[
                { id: 'in_person', text: t('form.inPerson') },
                { id: 'online', text: t('form.online') },
              ]}
              onChange={({ detail }) => setValues({ ...values, mode: detail.selectedId })}
            />
          </FormField>
          <FormField
            label={t(values.mode === 'online' ? 'form.link' : 'form.venue')}
            constraintText={t(values.mode === 'online' ? 'form.linkHint' : 'form.venueHint')}
            errorText={error?.fieldErrors?.venue}
          >
            <Input value={values.venue} onChange={({ detail }) => setValues({ ...values, venue: detail.value })} />
          </FormField>
          <Box color="text-body-secondary">{t('form.note')}</Box>
        </SpaceBetween>
      </Modal>
    </>
  );
}

export function PtmView({ ptm }: { ptm: PtmDetail }) {
  const t = useTranslations('comms.ptm');
  useCrumb(ptm.title);
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const family = Boolean(ptm.student);
  const venue =
    ptm.mode === 'online' && /^https?:\/\//.test(ptm.venue) ? (
      <Link href={ptm.venue} external externalIconAriaLabel={t('opensNewTab')}>
        {t('joinOnline')}
      </Link>
    ) : (
      ptm.venue
    );

  async function book(slotId: string, teacher: string, time: string) {
    if (!ptm.student) return;
    setBusy(slotId);
    const result = await bookPtmSlot({ slotId, studentId: ptm.student.id });
    setBusy(null);
    setFeedback(
      result.ok
        ? { type: 'success', text: t('booked', { teacher, time, venue: ptm.venue || '—' }) }
        : { type: 'error', text: result.error.message },
    );
    router.refresh();
  }

  async function cancel(slotId: string) {
    setBusy(slotId);
    const result = await cancelPtmBooking(slotId);
    setBusy(null);
    setFeedback(result.ok ? { type: 'success', text: t('cancelled') } : { type: 'error', text: result.error.message });
    router.refresh();
  }

  async function close() {
    setBusy('close');
    const result = await closePtmEvent(ptm.id);
    setBusy(null);
    setFeedback(result.ok ? { type: 'success', text: t('closedDone') } : { type: 'error', text: result.error.message });
    router.refresh();
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={`${day(ptm.date)} · ${ptm.time} · ${ptm.sections}`}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {family && ptm.children.length > 1 && (
                <Select
                  ariaLabel={t('child')}
                  selectedOption={{ value: ptm.student?.id ?? '', label: ptm.student?.name ?? '' }}
                  options={ptm.children.map((child) => ({ value: child.id, label: child.name }))}
                  onChange={({ detail }) => router.replace(`${pathname}?student=${detail.selectedOption.value ?? ''}`)}
                />
              )}
              {ptm.canManage && ptm.open && (
                <Button loading={busy === 'close'} onClick={() => void close()}>
                  {t('close')}
                </Button>
              )}
            </SpaceBetween>
          }
        >
          {ptm.title}
        </Header>
      }
    >
      <SpaceBetween size="l">
        {feedback && (
          <Alert type={feedback.type} dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setFeedback(null)}>
            {feedback.text}
          </Alert>
        )}
        {!ptm.open && <Alert type="info">{t('closedNote')}</Alert>}
        {ptm.venue && (
          <Box>
            <Box variant="span" fontWeight="bold">
              {t(ptm.mode === 'online' ? 'form.link' : 'form.venue')}:
            </Box>{' '}
            {venue}
          </Box>
        )}
        {family && <Box variant="p">{t('familyIntro', { name: ptm.student?.name ?? '' })}</Box>}
        {ptm.teachers.length === 0 && <Alert type="info">{t('noTeachers')}</Alert>}
        {ptm.teachers.map((teacher) => {
          const mine = teacher.slots.find((slot) => slot.mine);
          const free = teacher.slots.filter((slot) => !slot.booked);
          return family ? (
            <Container key={teacher.id} header={<Header variant="h2">{teacher.name}</Header>}>
              {mine ? (
                <SpaceBetween direction="horizontal" size="s" alignItems="center">
                  <StatusIndicator type="success">{t('yourSlot', { time: span(mine.start, mine.end) })}</StatusIndicator>
                  {ptm.open && (
                    <Button variant="inline-link" loading={busy === mine.id} onClick={() => void cancel(mine.id)} ariaLabel={t('cancelLabel', { teacher: teacher.name })}>
                      {t('cancelBooking')}
                    </Button>
                  )}
                </SpaceBetween>
              ) : free.length === 0 || !ptm.open ? (
                <Box color="text-body-secondary">{t('noFreeSlots')}</Box>
              ) : (
                <SpaceBetween direction="horizontal" size="xs">
                  {free.map((slot) => (
                    <Button
                      key={slot.id}
                      loading={busy === slot.id}
                      disabled={Boolean(busy)}
                      ariaLabel={t('bookLabel', { teacher: teacher.name, time: span(slot.start, slot.end) })}
                      onClick={() => void book(slot.id, teacher.name, span(slot.start, slot.end))}
                    >
                      {clock.format(new Date(slot.start))}
                    </Button>
                  ))}
                </SpaceBetween>
              )}
            </Container>
          ) : (
            <DataTable
              key={teacher.id}
              id="ptm-slots"
              title={teacher.name}
              counter={`(${teacher.slots.filter((slot) => slot.booked).length}/${teacher.slots.length})`}
              defaultPageSize={50}
              items={teacher.slots}
              columns={[
                { id: 'time', header: t('columns.time'), isRowHeader: true, cell: (slot) => span(slot.start, slot.end), sortBy: (slot) => slot.start },
                {
                  id: 'student',
                  header: t('columns.student'),
                  cell: (slot) => (slot.booked ? slot.student : <StatusIndicator type="stopped">{t('free')}</StatusIndicator>),
                },
              ]}
              empty={{ icon: 'ptm', heading: t('noSlots'), body: '' }}
            />
          );
        })}
      </SpaceBetween>
    </ContentLayout>
  );
}
