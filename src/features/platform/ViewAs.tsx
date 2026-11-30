'use client';

import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { svg } from '@/components/icons';
import { endViewAs, startViewAs } from '@/server/platform/viewAs';

const ROLES = ['school_admin', 'principal', 'accountant'] as const;
const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' });

/** From the console: look at a school as one of its roles, read-only, with a reason. */
export function ViewAsButton({ schoolId, schoolName }: { schoolId: string; schoolName: string }) {
  const t = useTranslations('platform.viewAs');
  const tRoles = useTranslations('shell.roles');
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<(typeof ROLES)[number]>('principal');
  const [breakGlass, setBreakGlass] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const options = ROLES.map((value) => ({ value, label: tRoles(value) }));

  async function start() {
    setBusy(true);
    setError(null);
    const result = await startViewAs({ schoolId, role, breakGlass, reason });
    if (!result.ok) {
      setBusy(false);
      setErrors(result.error.fieldErrors ?? {});
      return setError(result.error.fieldErrors ? null : result.error.message);
    }
    // A full load, so the whole app is drawn again for the school instead of the console.
    window.location.assign('/');
  }

  return (
    <>
      <Button iconSvg={svg('view')} onClick={() => setOpen(true)}>
        {t('action')}
      </Button>
      <Modal
        visible={open}
        onDismiss={() => setOpen(false)}
        header={t('title', { school: schoolName })}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button variant="primary" loading={busy} onClick={() => void start()}>
                {t(breakGlass ? 'startBreakGlass' : 'start')}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Box>{t('hint')}</Box>
          {error && <Alert type="error">{error}</Alert>}
          <FormField label={t('role')}>
            <Select
              selectedOption={options.find((option) => option.value === role) ?? null}
              options={options}
              onChange={({ detail }) => setRole(detail.selectedOption.value as (typeof ROLES)[number])}
            />
          </FormField>
          <FormField label={t('reason')} description={t('reasonHint')} errorText={errors.reason}>
            <Textarea value={reason} rows={3} onChange={({ detail }) => setReason(detail.value)} />
          </FormField>
          <Checkbox checked={breakGlass} description={t('breakGlassHint')} onChange={({ detail }) => setBreakGlass(detail.checked)}>
            {t('breakGlass')}
          </Checkbox>
          {breakGlass && <Alert type="warning">{t('breakGlassWarning')}</Alert>}
        </SpaceBetween>
      </Modal>
    </>
  );
}

/** Shown on every school page while support is viewing it: whose eyes, until when, and the way out. */
export function ViewAsBanner({ schoolName, role, until, breakGlass }: { schoolName: string; role: string; until: string; breakGlass: boolean }) {
  const t = useTranslations('platform.viewAs');
  const [busy, setBusy] = useState(false);

  async function exit() {
    setBusy(true);
    await endViewAs();
    window.location.assign('/console');
  }

  return (
    <Alert
      type={breakGlass ? 'error' : 'warning'}
      header={t(breakGlass ? 'bannerBreakGlass' : 'banner', { school: schoolName, role })}
      action={
        <Button loading={busy} onClick={() => void exit()}>
          {t('exit')}
        </Button>
      }
    >
      {t('bannerBody', { until: time.format(new Date(until)) })}
    </Alert>
  );
}
