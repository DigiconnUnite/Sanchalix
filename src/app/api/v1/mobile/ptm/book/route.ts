import { bookPtmSlot } from '@/server/modules/comms/actions';
import { toResponse } from '@/server/route';

/** `{ slotId, studentId }`. A slot someone else just took answers 409. */
export async function POST(request: Request) {
  return toResponse(await bookPtmSlot(await request.json().catch(() => null)));
}
