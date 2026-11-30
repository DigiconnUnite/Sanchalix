import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { getTranslations } from 'next-intl/server';
import { PublicPage } from '@/features/marketing/PublicPage';
import { connectDb } from '@/server/db/connect';
import { Certificate } from '@/server/models/certificate';
import { School } from '@/server/models/school';
import { isStudentCertificateLink } from '@/server/modules/sis/certificates';
import { clientIp, withinLimit } from '@/server/rateLimit';

const ID = /^[0-9a-f]{24}$/;
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'UTC' });

export async function generateMetadata() {
  const t = await getTranslations('sis.certificates.verify');
  return { title: t('title'), robots: { index: false } };
}

// Public on purpose: a bank or another school can check a certificate it was handed. It shows only what is on the
// paper: the school, the kind of certificate, its number, the student's name and the date it was issued.
export default async function VerifyStudentCertificatePage({
  params,
  searchParams,
}: {
  params: Promise<{ schoolId: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ schoolId, id }, { s }, t, tTypes] = await Promise.all([
    params,
    searchParams,
    getTranslations('sis.certificates.verify'),
    getTranslations('sis.certificates.types'),
  ]);
  const allowed = await withinLimit('verifyCertificate', await clientIp(), 60, 60);
  const genuine = allowed && ID.test(schoolId) && ID.test(id) && typeof s === 'string' && isStudentCertificateLink(schoolId, id, s);
  await connectDb();
  const [certificate, school] = genuine
    ? await Promise.all([
        Certificate.findOne({ schoolId, _id: id }).select('type certificateNo issuedOn snapshot.name').lean(),
        School.findById(schoolId).select('name').lean(),
      ])
    : [null, null];

  return (
    <PublicPage>
      <ContentLayout defaultPadding maxContentWidth={640} header={<Header variant="h1">{t('title')}</Header>}>
        <Box padding={{ vertical: 'xl' }}>
          <Container>
            {certificate && school ? (
              <SpaceBetween size="l">
                <StatusIndicator type="success">{t('valid')}</StatusIndicator>
                <KeyValuePairs
                  columns={2}
                  items={[
                    { label: t('school'), value: school.name },
                    { label: t('type'), value: tTypes(certificate.type) },
                    { label: t('certificateNo'), value: certificate.certificateNo },
                    { label: t('name'), value: certificate.snapshot?.name ?? '' },
                    { label: t('issuedOn'), value: date.format(new Date(`${certificate.issuedOn}T00:00:00Z`)) },
                  ]}
                />
                <Box color="text-body-secondary">{t('compare')}</Box>
              </SpaceBetween>
            ) : (
              <SpaceBetween size="s">
                <StatusIndicator type="error">{t(allowed ? 'invalid' : 'tooMany')}</StatusIndicator>
                <Box color="text-body-secondary">{t(allowed ? 'invalidBody' : 'tooManyBody')}</Box>
              </SpaceBetween>
            )}
          </Container>
        </Box>
      </ContentLayout>
    </PublicPage>
  );
}
