'use client';

import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import RadioGroup from '@cloudscape-design/components/radio-group';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AppLink } from '@/components/AppLink';
import { useCrumb } from '@/components/Crumb';
import { type Column, DataTable, useSetParams } from '@/components/DataTable';
import { svg } from '@/components/icons';
import { useRouter } from '@/i18n/navigation';
import { issueCertificate } from '@/server/modules/sis/actions';
import type { CertificateRow, StudentCertificate } from '@/server/modules/sis/certificates';

const LIST = '/students/certificates';
const TYPES = ['bonafide', 'character'] as const;
const NONE = '—';
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const day = (value: string) => date.format(new Date(`${value}T00:00:00Z`));
const pdf = (id: string) => `/api/v1/certificates/${id}/pdf`;

type Data = { rows: CertificateRow[]; page: number; nextCursor: string | null; prevCursor: string | null };

/** Every certificate the school has issued, newest first. */
export function CertificatesTable({ type, data }: { type: string; data: Data | null }) {
  const t = useTranslations('sis.certificates');
  const setParams = useSetParams();
  const options = ['all', ...TYPES].map((value) => ({ value, label: value === 'all' ? t('filterAll') : t(`types.${value}`) }));
  const columns: Column<CertificateRow>[] = [
    {
      id: 'certificateNo',
      header: t('columns.certificateNo'),
      cell: (row) => <AppLink href={`${LIST}/${row.id}`}>{row.certificateNo}</AppLink>,
      isRowHeader: true,
    },
    { id: 'type', header: t('columns.type'), cell: (row) => t(`types.${row.type}`) },
    { id: 'name', header: t('columns.name'), cell: (row) => <AppLink href={`/students/${row.studentId}`}>{row.name}</AppLink> },
    { id: 'admissionNo', header: t('columns.admissionNo'), cell: (row) => row.admissionNo },
    { id: 'classSection', header: t('columns.classSection'), cell: (row) => row.classSection ?? NONE },
    { id: 'issuedOn', header: t('columns.issuedOn'), cell: (row) => day(row.issuedOn) },
  ];
  return (
    <DataTable
      id="certificates"
      title={t('title')}
      description={t('description')}
      items={data?.rows ?? null}
      columns={columns}
      server={{ page: data?.page ?? 1, nextCursor: data?.nextCursor ?? null, prevCursor: data?.prevCursor ?? null }}
      searchPlaceholder={t('searchPlaceholder')}
      filters={
        <Select
          ariaLabel={t('filterLabel')}
          selectedOption={options.find((option) => option.value === type) ?? options[0] ?? null}
          options={options}
          onChange={({ detail }) => setParams({ type: detail.selectedOption.value ?? null, cursor: null })}
        />
      }
      filtered={type !== 'all'}
      clearParams={['type']}
      empty={{ icon: 'certificate', heading: t('empty.heading'), body: t('empty.body') }}
    />
  );
}

/** One certificate: what it says, and the PDF to print or hand over. */
export function CertificateView({ certificate, title, body }: { certificate: StudentCertificate; title: string; body: string }) {
  const t = useTranslations('sis.certificates');
  useCrumb(certificate.certificateNo);
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={t('issuedBy', { name: certificate.issuerName, date: day(certificate.issuedOn) })}
          actions={
            <Button variant="primary" iconSvg={svg('print')} href={pdf(certificate.id)} target="_blank">
              {t('download')}
            </Button>
          }
        >
          {`${title} · ${certificate.certificateNo}`}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">{t('statement')}</Header>}>
          <Box variant="p">{body}</Box>
        </Container>
        <Container header={<Header variant="h2">{t('details')}</Header>}>
          <KeyValuePairs
            columns={3}
            items={[
              { label: t('columns.name'), value: <AppLink href={`/students/${certificate.studentId}`}>{certificate.name}</AppLink> },
              { label: t('columns.admissionNo'), value: certificate.admissionNo },
              { label: t('columns.classSection'), value: certificate.classSection ?? NONE },
              { label: t('columns.issuedOn'), value: day(certificate.issuedOn) },
              { label: t('verifyLabel'), value: <Link href={certificate.verifyUrl} external>{t('verifyLink')}</Link> },
            ]}
          />
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}

/** Issue a bonafide or character certificate from a student's profile, then open it. */
export function IssueCertificateModal({
  studentId,
  studentName,
  isCurrent,
  visible,
  onDismiss,
}: {
  studentId: string;
  studentName: string;
  isCurrent: boolean;
  visible: boolean;
  onDismiss: () => void;
}) {
  const t = useTranslations('sis.certificates');
  const router = useRouter();
  const [type, setType] = useState<(typeof TYPES)[number]>(isCurrent ? 'bonafide' : 'character');
  const [purpose, setPurpose] = useState('');
  const [conduct, setConduct] = useState(t('defaultConduct'));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function issue() {
    setBusy(true);
    setError(null);
    const result = await issueCertificate({ studentId, type, purpose, conduct });
    setBusy(false);
    if (!result.ok) {
      setErrors(result.error.fieldErrors ?? {});
      return setError(result.error.fieldErrors ? null : result.error.message);
    }
    router.push(`${LIST}/${result.data.id}`);
  }

  return (
    <Modal
      visible={visible}
      onDismiss={onDismiss}
      header={t('issueTitle', { name: studentName })}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              {t('cancel')}
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void issue()}>
              {t('issue')}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {error && <Box color="text-status-error">{error}</Box>}
        <FormField label={t('columns.type')}>
          <RadioGroup
            value={type}
            onChange={({ detail }) => setType(detail.value as (typeof TYPES)[number])}
            items={TYPES.map((value) => ({
              value,
              label: t(`types.${value}`),
              description: t(`typeHints.${value}`),
              disabled: value === 'bonafide' && !isCurrent,
            }))}
          />
        </FormField>
        {type === 'bonafide' ? (
          <FormField label={t('purpose')} description={t('purposeHint')} errorText={errors.purpose}>
            <Input value={purpose} placeholder={t('purposePlaceholder')} onChange={({ detail }) => setPurpose(detail.value)} />
          </FormField>
        ) : (
          <FormField label={t('conduct')} description={t('conductHint')} errorText={errors.conduct}>
            <Input value={conduct} onChange={({ detail }) => setConduct(detail.value)} />
          </FormField>
        )}
      </SpaceBetween>
    </Modal>
  );
}

/** Print a whole section's ID cards, eight to an A4 page. */
export function IdCardsButton({ sections }: { sections: { id: string; name: string }[] }) {
  const t = useTranslations('sis.idCards');
  const [open, setOpen] = useState(false);
  const [sectionId, setSectionId] = useState('');
  const options = sections.map(({ id, name }) => ({ value: id, label: name }));
  return (
    <>
      <Button iconSvg={svg('idCard')} onClick={() => setOpen(true)}>
        {t('print')}
      </Button>
      <Modal
        visible={open}
        onDismiss={() => setOpen(false)}
        header={t('print')}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="primary"
                disabled={!sectionId}
                href={`/api/v1/students/id-cards?sectionId=${sectionId}`}
                target="_blank"
                onClick={() => setOpen(false)}
              >
                {t('open')}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Box>{t('hint')}</Box>
          <FormField label={t('section')}>
            <Select
              selectedOption={options.find((option) => option.value === sectionId) ?? null}
              options={options}
              placeholder={t('choose')}
              empty={t('noSections')}
              onChange={({ detail }) => setSectionId(detail.selectedOption.value ?? '')}
            />
          </FormField>
        </SpaceBetween>
      </Modal>
    </>
  );
}
