import { cancelPtmBooking } from '@/server/modules/comms/actions';
import { toResponse } from '@/server/route';

/** `{ slotId }`, by the parent who booked it, before it starts. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { slotId?: unknown };
  return toResponse(await cancelPtmBooking(body.slotId));
}
