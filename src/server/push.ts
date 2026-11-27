import 'server-only';
import { createSign } from 'node:crypto';
import type { Types } from 'mongoose';
import { logger } from '@/server/logger';
import { quietUntil } from '@/server/messaging/quietHours';
import { DeviceToken } from '@/server/models/deviceToken';
import { Notification } from '@/server/models/notification';
import { School } from '@/server/models/school';

// Docs/21-notifications-and-integrations.md: these categories may push during quiet hours; `system` doesn't push.
const URGENT = new Set(['attendance', 'transport']);
const NO_PUSH = new Set(['system']);
const SWEEP_HOURS = 12;

type Account = { project_id: string; client_email: string; private_key: string; token_uri?: string };
let access: { token: string; expires: number } | null = null;

/** The service account from `FCM_SERVICE_ACCOUNT` (its JSON, or the JSON in base64), or null: then nothing is pushed. */
function account(): Account | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT;
  if (!raw) return null;
  return JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as Account;
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/** An OAuth access token for FCM, from a JWT signed with the service account's key, reused until near expiry. */
async function accessToken(service: Account) {
  if (access && access.expires > Date.now() + 60_000) return access.token;
  const now = Math.floor(Date.now() / 1000);
  const audience = service.token_uri ?? 'https://oauth2.googleapis.com/token';
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
    JSON.stringify({
      iss: service.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: audience,
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(service.private_key);
  const response = await fetch(audience, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${base64url(signature)}`,
    }),
  });
  if (!response.ok) throw new Error(`FCM token request failed with ${response.status}`);
  const body = (await response.json()) as { access_token: string; expires_in: number };
  access = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return access.token;
}

type Push = { title: string; body?: string | null | undefined; link?: string | null | undefined; id: string; urgent: boolean };

/** Sends to one phone. Returns 'gone' when FCM says the token no longer exists, so it can be forgotten. */
async function sendOne(service: Account, token: string, push: Push): Promise<'sent' | 'gone' | 'failed'> {
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${service.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(service)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        // Only the title and the in-app body: marks, amounts and other detail stay behind the sign-in (doc 21).
        notification: { title: push.title, ...(push.body && { body: push.body }) },
        data: { id: push.id, link: push.link ?? '/' },
        android: { priority: push.urgent ? 'high' : 'normal' },
      },
    }),
  });
  if (response.ok) return 'sent';
  if (response.status === 404 || response.status === 410) return 'gone';
  logger.warn({ status: response.status }, 'push.send.failed');
  return 'failed';
}

type Pending = {
  _id: Types.ObjectId;
  schoolId: Types.ObjectId;
  userId: Types.ObjectId;
  category: string;
  urgent?: boolean | null | undefined;
  title: string;
  body?: string | null | undefined;
  link?: string | null | undefined;
};

/**
 * Pushes notifications to their people's phones. Each one is claimed before it is sent, so the hook and the sweep
 * never push it twice. During the school's quiet hours only urgent categories go; the rest wait for the sweep.
 */
export async function pushNotifications(pending: Pending[], now = new Date()) {
  const service = account();
  const candidates = pending.filter((notice) => !NO_PUSH.has(notice.category));
  if (!service || candidates.length === 0) return 0;
  const tokens = await DeviceToken.find({ userId: { $in: candidates.map((notice) => notice.userId) } })
    .select('token userId')
    .lean();
  if (tokens.length === 0) return 0;
  const schools = await School.find({ _id: { $in: [...new Set(candidates.map((notice) => String(notice.schoolId)))] } })
    .select('timezone settings.quietHours')
    .lean();
  const quiet = new Map(
    schools.map((school) => [
      String(school._id),
      school.settings?.quietHours ? quietUntil(school.timezone ?? 'Asia/Kolkata', school.settings.quietHours, now) : null,
    ]),
  );
  let pushed = 0;

  for (const notice of candidates) {
    const phones = tokens.filter((token) => token.userId.equals(notice.userId));
    const urgent = Boolean(notice.urgent) || URGENT.has(notice.category);
    if (phones.length === 0 || (!urgent && quiet.get(String(notice.schoolId)))) continue;
    const claimed = await Notification.updateOne(
      { schoolId: notice.schoolId, _id: notice._id, 'deliveries.channel': { $ne: 'push' } },
      { $push: { deliveries: { channel: 'push', status: 'queued', at: now } } },
    );
    if (claimed.modifiedCount === 0) continue;
    const results = await Promise.all(
      phones.map((phone) =>
        sendOne(service, phone.token, { id: String(notice._id), title: notice.title, body: notice.body, link: notice.link, urgent }).catch(
          () => 'failed' as const,
        ),
      ),
    );
    const gone = phones.filter((_, index) => results[index] === 'gone').map((phone) => phone._id);
    if (gone.length) await DeviceToken.deleteMany({ _id: { $in: gone } });
    const status = results.includes('sent') ? 'sent' : 'failed';
    if (status === 'sent') pushed += 1;
    await Notification.updateOne(
      { schoolId: notice.schoolId, _id: notice._id },
      { $set: { 'deliveries.$[push].status': status } },
      { arrayFilters: [{ 'push.channel': 'push' }] },
    );
  }
  return pushed;
}

/** The scheduled run: pushes what was held for quiet hours or missed, from the last 12 hours, for phones in the school. */
export async function sweepPushes(schoolId: Types.ObjectId, now = new Date()) {
  const users = await DeviceToken.distinct('userId', { activeSchoolId: schoolId });
  if (users.length === 0) return 0;
  const pending = await Notification.find({
    schoolId,
    userId: { $in: users },
    readAt: null,
    createdAt: { $gt: new Date(now.getTime() - SWEEP_HOURS * 3_600_000) },
    'deliveries.channel': { $ne: 'push' },
  })
    .select('schoolId userId category urgent title body link')
    .limit(500)
    .lean();
  return pushNotifications(pending, now);
}

/** Started by the notification model right after notifications are written; failures are logged, never thrown. */
export function pushSoon(pending: Pending[]) {
  void pushNotifications(pending).catch((error: unknown) => logger.error({ err: error }, 'push.failed'));
}
