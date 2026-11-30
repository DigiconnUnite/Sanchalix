import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { getMe, MOBILE_ROLES } from '@/server/modules/mobile/service';
import { jsonRoute } from '@/server/route';

export async function GET() {
  return jsonRoute('mobile.me', async () => {
    const ctx = await getContext();
    if (!ctx || !MOBILE_ROLES.includes(ctx.role)) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    return getMe(ctx);
  });
}
