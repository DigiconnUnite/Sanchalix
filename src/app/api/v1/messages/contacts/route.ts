import { requirePermission } from '@/server/auth/context';
import { messageStudents, recipientsFor } from '@/server/modules/comms/messages';
import { jsonRoute } from '@/server/route';

/** `?student=` lists who may be written to about that child; otherwise `?q=` finds children to write about. */
export async function GET(request: Request) {
  return jsonRoute('comms.message.contacts', async () => {
    const ctx = await requirePermission('comms.message.create');
    const query = new URL(request.url).searchParams;
    const student = query.get('student');
    return student ? { recipients: await recipientsFor(ctx, student) } : { students: await messageStudents(ctx, (query.get('q') ?? '').slice(0, 60)) };
  });
}
