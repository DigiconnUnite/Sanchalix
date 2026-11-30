import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { countUnread, listNotifications } from '@/server/modules/comms/service';
import { jsonRoute } from '@/server/route';

export async function GET() {
  return jsonRoute('mobile.notifications', async () => {
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    const [items, unread] = await Promise.all([listNotifications(ctx, 50), countUnread(ctx)]);
    return { items, unread };
  });
}
