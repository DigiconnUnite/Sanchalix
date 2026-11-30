import { getTranslations } from 'next-intl/server';
import { MessagesInbox } from '@/features/comms/Messages';
import { getOfficeHours, listThreads } from '@/server/modules/comms/messages';
import { pageContext } from '../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('comms.messages');
  return { title: t('title') };
}

export default async function MessagesPage() {
  const ctx = await pageContext('comms.message.create');
  const [threads, officeHours] = await Promise.all([listThreads(ctx), getOfficeHours(ctx)]);
  return <MessagesInbox threads={threads} officeHours={officeHours} isTeacher={ctx.role === 'teacher' && Boolean(ctx.staffId)} />;
}
