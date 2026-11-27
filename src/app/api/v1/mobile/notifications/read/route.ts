import { markNotificationsRead } from '@/server/modules/comms/actions';
import { toResponse } from '@/server/route';

/** Body: `"all"` or a list of notification ids. */
export async function POST(request: Request) {
  return toResponse(await markNotificationsRead(await request.json().catch(() => null)));
}
