import { AppError } from '@/lib/appError';
import { requirePermission } from '@/server/auth/context';
import { sendMessage } from '@/server/modules/comms/actions';
import { getThread } from '@/server/modules/comms/messages';
import { jsonRoute, toResponse } from '@/server/route';

/** Opening a conversation marks it read for this person. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return jsonRoute('mobile.thread', async () => {
    const thread = await getThread(await requirePermission('comms.message.create'), (await params).id);
    if (!thread) throw new AppError('NOT_FOUND', 'comms.messages.errors.notFound');
    return thread;
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return toResponse(await sendMessage({ ...body, threadId: (await params).id }));
}
