import { getTranslations } from 'next-intl/server';
import { PtmList } from '@/features/comms/Ptm';
import { can } from '@/server/auth/permissions';
import { listCurrentSections } from '@/server/modules/academics/queries';
import { listPtms } from '@/server/modules/comms/ptm';
import { pageContext } from '../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('comms.ptm');
  return { title: t('title') };
}

export default async function PtmPage() {
  const ctx = await pageContext('comms.ptm.read');
  const canManage = can(ctx.role, 'comms.ptm.manage');
  const [events, sections] = await Promise.all([listPtms(ctx), canManage ? listCurrentSections(ctx) : []]);
  return <PtmList events={events} canManage={canManage} sections={sections} />;
}
