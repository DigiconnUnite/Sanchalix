import { getTranslations } from 'next-intl/server';
import { RequestOtp, requestOtp } from '@/server/auth/recovery';
import { enforceLimit } from '@/server/rateLimit';
import { jsonRoute } from '@/server/route';

/** Texts a sign-in code to a parent's or student's phone. The answer is the same whether or not the number is known. */
export async function POST(request: Request) {
  return jsonRoute('mobile.requestOtp', async () => {
    const { phone } = RequestOtp.parse(await request.json().catch(() => ({})));
    await enforceLimit('otp', 8, 900);
    const t = await getTranslations('outbound');
    await requestOtp(phone, (code) => t('otp', { code }));
    return { sent: true };
  });
}
