import { z } from 'zod';
import { AppError } from '@/lib/appError';
import { getContext } from '@/server/auth/context';
import { DeviceToken } from '@/server/models/deviceToken';
import { jsonRoute } from '@/server/route';

const Device = z.object({ token: z.string().trim().min(20, 'errors.validation').max(4096, 'errors.validation') });

/** The app registers its FCM token after sign-in and whenever Firebase rotates it. A token moves to whoever signed in last. */
export async function POST(request: Request) {
  return jsonRoute('mobile.device.register', async () => {
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    const { token } = Device.parse(await request.json().catch(() => ({})));
    await DeviceToken.updateOne(
      { token },
      { $set: { userId: ctx.userId, activeSchoolId: ctx.schoolId, lastSeenAt: new Date() }, $setOnInsert: { platform: 'android' } },
      { upsert: true },
    );
    return { registered: true };
  });
}

/** Called on sign-out, so a shared phone stops showing the last person's notifications. */
export async function DELETE(request: Request) {
  return jsonRoute('mobile.device.remove', async () => {
    const ctx = await getContext();
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'errors.unauthenticated');
    const { token } = Device.parse(await request.json().catch(() => ({})));
    await DeviceToken.deleteOne({ token, userId: ctx.userId });
    return { removed: true };
  });
}
