import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { StudentProfileView } from '@/features/sis/StudentProfileView';
import { listCurrentSections } from '@/server/modules/academics/queries';
import { getStudentResults } from '@/server/modules/exams/service';
import { listPortalAccounts } from '@/server/modules/portal/service';
import { listDocuments } from '@/server/modules/sis/documents';
import { getStudent, getStudentAttendance, getStudentFees, listStudentHistory } from '@/server/modules/sis/queries';
import { pageContext } from '../../pageContext';
import { allowed } from '@/server/auth/context';

export async function generateMetadata() {
  const t = await getTranslations('sis.students');
  return { title: t('title') };
}

export default async function StudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageContext('sis.student.read');
  const [{ id }, { tab, notice }] = await Promise.all([params, searchParams]);
  const student = await getStudent(ctx, id);
  if (!student) notFound();
  const canEdit = allowed(ctx, 'sis.student.update');
  const [documents, results, accounts, sections, attendance, fees, history] = await Promise.all([
    allowed(ctx, 'sis.document.read') ? listDocuments(ctx, id) : null,
    allowed(ctx, 'exams.exam.read') ? getStudentResults(ctx, id, false) : null,
    allowed(ctx, 'users.user.create') ? listPortalAccounts(ctx, id) : null,
    canEdit && student.status === 'active' ? listCurrentSections(ctx) : [],
    allowed(ctx, 'attendance.record.read') ? getStudentAttendance(ctx, id) : null,
    allowed(ctx, 'fees.invoice.read') ? getStudentFees(ctx, id) : null,
    allowed(ctx, 'audit.log.read') ? listStudentHistory(ctx, id) : null,
  ]);

  return (
    <StudentProfileView
      student={student}
      attendance={attendance}
      fees={fees}
      history={history}
      results={results}
      documents={documents}
      accounts={accounts}
      tab={typeof tab === 'string' ? tab : 'overview'}
      notice={
        notice === 'added' || notice === 'updated' || notice === 'withdrawn' || notice === 'transferred' ? notice : null
      }
      canEdit={canEdit}
      canCertify={allowed(ctx, 'sis.certificate.create')}
      sections={sections.filter((section) => section.name !== student.classSection)}
    />
  );
}
