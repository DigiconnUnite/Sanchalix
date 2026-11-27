'use client';

import Alert from '@cloudscape-design/components/alert';
import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Toggle from '@cloudscape-design/components/toggle';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { type Column, DataTable } from '@/components/DataTable';
import { svg } from '@/components/icons';
import { useRouter } from '@/i18n/navigation';
import { makeDefaultGradingScheme, showRankOnReportCards, upsertGradingScheme } from '@/server/modules/exams/actions';
import type { Band, GradingSchemeRow } from '@/server/modules/exams/grading';

type BandField = { min: string; max: string; grade: string; gradePoint: string; descriptor: string };
type Draft = { id?: string; name: string; passPercent: string; bands: BandField[] };
type Failure = { message: string; fieldErrors?: Record<string, string> };
type Feedback = { type: 'success' | 'error'; text: string };

const toFields = (bands: Band[]): BandField[] =>
  bands.map((band) => ({
    min: String(band.min),
    max: String(band.max),
    grade: band.grade,
    gradePoint: band.gradePoint == null ? '' : String(band.gradePoint),
    descriptor: band.descriptor ?? '',
  }));

export function GradingSchemes({
  schemes,
  showRank,
  starter,
  starterPass,
  canEdit,
}: {
  schemes: GradingSchemeRow[];
  showRank: boolean;
  starter: Band[];
  starterPass: number;
  canEdit: boolean;
}) {
  const t = useTranslations('exams.grading');
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const open = (scheme?: GradingSchemeRow) => {
    setError(null);
    setDraft(
      scheme
        ? { id: scheme.id, name: scheme.name, passPercent: String(scheme.passPercent), bands: toFields(scheme.bands) }
        : { name: '', passPercent: String(starterPass), bands: toFields(starter) },
    );
  };
  const setBand = (index: number, field: keyof BandField, value: string) =>
    draft && setDraft({ ...draft, bands: draft.bands.map((band, at) => (at === index ? { ...band, [field]: value } : band)) });

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    const result = await upsertGradingScheme(draft);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setDraft(null);
    const { name, isDefault, regraded } = result.data;
    setFeedback({ type: 'success', text: isDefault ? t('savedDefault', { name, count: regraded }) : t('saved', { name }) });
    router.refresh();
  }

  async function makeDefault(scheme: GradingSchemeRow) {
    const result = await makeDefaultGradingScheme(scheme.id);
    setFeedback(
      result.ok
        ? { type: 'success', text: t('defaultDone', { name: result.data.name, count: result.data.regraded }) }
        : { type: 'error', text: result.error.message },
    );
    router.refresh();
  }

  async function toggleRank(show: boolean) {
    setBusy(true);
    const result = await showRankOnReportCards(show);
    setBusy(false);
    setFeedback(
      result.ok ? { type: 'success', text: t(show ? 'rank.on' : 'rank.off') } : { type: 'error', text: result.error.message },
    );
    router.refresh();
  }

  const addButton = (primary: boolean) => (
    <Button {...(primary && { variant: 'primary' as const })} iconSvg={svg('add')} onClick={() => open()}>
      {t('add')}
    </Button>
  );

  const columns: Column<GradingSchemeRow>[] = [
    { id: 'name', header: t('columns.name'), isRowHeader: true, cell: (scheme) => scheme.name, sortBy: (scheme) => scheme.name },
    {
      id: 'bands',
      header: t('columns.bands'),
      cell: (scheme) => scheme.bands.map((band) => t('band', { grade: band.grade, min: band.min, max: band.max })).join(' · '),
    },
    { id: 'pass', header: t('columns.pass'), cell: (scheme) => `${scheme.passPercent}%`, sortBy: (scheme) => scheme.passPercent },
    {
      id: 'default',
      header: t('columns.default'),
      cell: (scheme) => (scheme.isDefault ? <StatusIndicator type="success">{t('inUse')}</StatusIndicator> : '—'),
    },
    ...(canEdit
      ? [
          {
            id: 'actions',
            header: t('columns.actions'),
            cell: (scheme: GradingSchemeRow) => (
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="inline-link" iconSvg={svg('edit')} ariaLabel={t('editLabel', { name: scheme.name })} onClick={() => open(scheme)}>
                  {t('edit')}
                </Button>
                {!scheme.isDefault && (
                  <Button variant="inline-link" ariaLabel={t('makeDefaultLabel', { name: scheme.name })} onClick={() => void makeDefault(scheme)}>
                    {t('makeDefault')}
                  </Button>
                )}
              </SpaceBetween>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <DataTable
        id="exams-grading"
        title={t('title')}
        description={t('description')}
        actions={canEdit && addButton(true)}
        above={
          (feedback || schemes.length === 0 || canEdit) && (
            <SpaceBetween size="s">
              {canEdit && (
                <FormField description={t('rank.description')}>
                  <Toggle checked={showRank} disabled={busy} onChange={({ detail }) => void toggleRank(detail.checked)}>
                    {t('rank.label')}
                  </Toggle>
                </FormField>
              )}
              {feedback && (
                <Alert type={feedback.type} dismissible dismissAriaLabel={t('dismiss')} onDismiss={() => setFeedback(null)}>
                  {feedback.text}
                </Alert>
              )}
              {schemes.length === 0 && <Alert type="info">{t('fallback')}</Alert>}
            </SpaceBetween>
          )
        }
        items={schemes}
        columns={columns}
        search={(scheme) => `${scheme.name} ${scheme.bands.map((band) => band.grade).join(' ')}`}
        searchPlaceholder={t('searchPlaceholder')}
        empty={{ icon: 'grading', heading: t('empty.heading'), body: t('empty.body'), action: canEdit && addButton(false) }}
      />
      <Modal
        visible={Boolean(draft)}
        size="large"
        header={draft?.id ? t('editTitle', { name: draft.name }) : t('add')}
        closeAriaLabel={t('cancel')}
        onDismiss={() => setDraft(null)}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setDraft(null)}>
                {t('cancel')}
              </Button>
              <Button variant="primary" loading={busy} onClick={() => void save()}>
                {t('save')}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        {draft && (
          <SpaceBetween size="m">
            {error && !error.fieldErrors && <Alert type="error">{error.message}</Alert>}
            <FormField label={t('columns.name')} errorText={error?.fieldErrors?.name}>
              <Input value={draft.name} autoComplete={false} onChange={({ detail }) => setDraft({ ...draft, name: detail.value })} />
            </FormField>
            <FormField label={t('passLabel')} description={t('passHint')} errorText={error?.fieldErrors?.passPercent}>
              <Input
                type="number"
                inputMode="numeric"
                value={draft.passPercent}
                onChange={({ detail }) => setDraft({ ...draft, passPercent: detail.value })}
              />
            </FormField>
            <FormField label={t('columns.bands')} description={t('bandsHint')} errorText={error?.fieldErrors?.bands}>
              <AttributeEditor
                items={draft.bands}
                addButtonText={t('addBand')}
                removeButtonText={t('removeBand')}
                onAddButtonClick={() =>
                  setDraft({ ...draft, bands: [...draft.bands, { min: '', max: '', grade: '', gradePoint: '', descriptor: '' }] })
                }
                onRemoveButtonClick={({ detail }) =>
                  setDraft({ ...draft, bands: draft.bands.filter((_, index) => index !== detail.itemIndex) })
                }
                definition={[
                  {
                    label: t('bandFields.grade'),
                    control: (band, index) => (
                      <Input value={band.grade} ariaLabel={t('bandFields.grade')} onChange={({ detail }) => setBand(index, 'grade', detail.value)} />
                    ),
                  },
                  {
                    label: t('bandFields.min'),
                    control: (band, index) => (
                      <Input type="number" inputMode="numeric" value={band.min} onChange={({ detail }) => setBand(index, 'min', detail.value)} />
                    ),
                  },
                  {
                    label: t('bandFields.max'),
                    control: (band, index) => (
                      <Input type="number" inputMode="numeric" value={band.max} onChange={({ detail }) => setBand(index, 'max', detail.value)} />
                    ),
                  },
                  {
                    label: t('bandFields.gradePoint'),
                    control: (band, index) => (
                      <Input type="number" inputMode="decimal" value={band.gradePoint} onChange={({ detail }) => setBand(index, 'gradePoint', detail.value)} />
                    ),
                  },
                  {
                    label: t('bandFields.descriptor'),
                    control: (band, index) => (
                      <Input value={band.descriptor} onChange={({ detail }) => setBand(index, 'descriptor', detail.value)} />
                    ),
                  },
                ]}
                empty={t('noBands')}
              />
            </FormField>
          </SpaceBetween>
        )}
      </Modal>
    </>
  );
}
