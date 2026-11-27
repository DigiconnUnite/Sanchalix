import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ThreadView } from '@/features/comms/Messages';
import { getThread } from '@/server/modules/comms/messages';
import { pageContext } from '../../pageContext';

export async function generateMetadata() {
  const t = await getTranslations('comms.messages');
  return { title: t('title') };
}

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await pageContext('comms.message.create');
  const thread = await getThread(ctx, (await params).id);
  if (!thread) notFound();
  return <ThreadView key={`${thread.id}:${thread.messages.length}`} thread={thread} />;
}
