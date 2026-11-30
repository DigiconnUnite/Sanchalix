import { requirePermission } from '@/server/auth/context';
import { startThread } from '@/server/modules/comms/actions';
import { listThreads } from '@/server/modules/comms/messages';
import { jsonRoute, toResponse } from '@/server/route';

export async function GET() {
  return jsonRoute('mobile.messages', async () => listThreads(await requirePermission('comms.message.create')));
}

/** Starts a conversation, through the web's action. Who may be written to comes from `/api/v1/messages/contacts`. */
export async function POST(request: Request) {
  return toResponse(await startThread(await request.json().catch(() => null)));
}
