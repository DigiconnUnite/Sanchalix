import { headers } from 'next/headers';
import { audit } from '@/server/audit';
import { verifyOtp } from '@/server/auth/recovery';
import { verifyCredentials } from '@/server/auth/service';
import { destroySession } from '@/server/auth/session';
import { MobileSignIn, openMobileSession } from '@/server/modules/mobile/service';
import { enforceLimit } from '@/server/rateLimit';
import { jsonRoute } from '@/server/route';

/** Signs in with an email and password, or a phone and the code sent to it, and returns a bearer token. */
export async function POST(request: Request) {
  return jsonRoute('mobile.signIn', async () => {
    await enforceLimit('signIn', 30, 600);
    const input = MobileSignIn.parse(await request.json().catch(() => ({})));
    const requestHeaders = await headers();
    const origin = {
      ip: requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: requestHeaders.get('user-agent')?.slice(0, 256) ?? null,
    };
    const verified = 'email' in input
      ? await verifyCredentials(input.email, input.password, origin)
      : { ...(await verifyOtp(input.phone, input.code)), needsTotp: false };
    const session = await openMobileSession(verified.userId, verified.needsTotp);
    await audit(session, 'email' in input ? 'auth.signIn.mobile' : 'auth.signIn.mobileOtp', { type: 'user', id: session.userId });
    return { token: session.token, role: session.role };
  });
}

export async function DELETE() {
  return jsonRoute('mobile.signOut', async () => {
    await destroySession();
    return { signedOut: true };
  });
}

