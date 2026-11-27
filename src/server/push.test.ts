import { generateKeyPairSync } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { connectDb } from '@/server/db/connect';
import { DeviceToken } from '@/server/models/deviceToken';
import { Notification } from '@/server/models/notification';
import { School } from '@/server/models/school';
import { pushNotifications, sweepPushes } from './push';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const sent: { token: string; title: string; priority: string }[] = [];
let schoolId: Types.ObjectId;
const [asha, bela, nobody] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
// 10:00 and 22:00 in India, inside and outside the default 21:00–07:00 quiet hours.
const day = new Date('2026-12-01T04:30:00Z');
const night = new Date('2026-12-01T16:30:00Z');

beforeAll(async () => {
  await connectDb();
  await Promise.all([DeviceToken.init(), Notification.init()]);
  process.env.FCM_SERVICE_ACCOUNT = JSON.stringify({
    project_id: 'sanchalix-test',
    client_email: 'push@sanchalix-test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'fake', expires_in: 3600 }));
    const { message } = JSON.parse(init.body) as { message: { token: string; notification: { title: string }; android: { priority: string } } };
    if (message.token.startsWith('gone')) return new Response('{}', { status: 404 });
    sent.push({ token: message.token, title: message.notification.title, priority: message.android.priority });
    return new Response('{}');
  });
  const code = `P${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const school = await School.create({
    organizationId: new Types.ObjectId(),
    name: code,
    code,
    board: 'CBSE',
    address: { line1: '1 Road', city: 'Bhopal', state: 'MP', pincode: '462001', country: 'IN' },
  });
  schoolId = school._id;
  const token = (name: string) => `${name}-${'x'.repeat(30)}`;
  await DeviceToken.create([
    { token: token('asha-phone'), userId: asha, activeSchoolId: schoolId },
    { token: token('gone-bela-old'), userId: bela, activeSchoolId: schoolId },
    { token: token('bela-phone'), userId: bela, activeSchoolId: schoolId },
  ]);
});

afterAll(async () => {
  delete process.env.FCM_SERVICE_ACCOUNT;
  vi.unstubAllGlobals();
  await mongoose.disconnect();
});

const notice = (userId: Types.ObjectId, category: string, title: string) =>
  Notification.collection
    .insertOne({ schoolId, userId, category, title, link: '/', readAt: null, deliveries: [], deletedAt: null, createdAt: day })
    .then(({ insertedId }) => ({ _id: insertedId, schoolId, userId, category, title }));

it('pushes once per notification, forgets phones FCM no longer knows, and skips system notices', async () => {
  const items = await Promise.all([
    notice(asha, 'homework', 'Due tomorrow: Fractions'),
    notice(bela, 'exams', 'Half-Yearly results are out'),
    notice(nobody, 'homework', 'Nobody has a phone'),
    notice(asha, 'system', 'Export ready'),
  ]);
  expect(await pushNotifications(items, day)).toBe(2);
  expect(await pushNotifications(items, day)).toBe(0);
  expect(sent.map((push) => push.title).sort()).toEqual(['Due tomorrow: Fractions', 'Half-Yearly results are out']);
  expect(await DeviceToken.countDocuments({ userId: bela })).toBe(1);
  const delivered = await Notification.findOne({ schoolId, _id: items[0]?._id }).lean();
  expect(delivered?.deliveries).toMatchObject([{ channel: 'push', status: 'sent' }]);
});

it('holds ordinary notices in quiet hours for the sweep, but sends urgent ones at once', async () => {
  sent.length = 0;
  const [homework, absent] = await Promise.all([notice(asha, 'homework', 'Late homework notice'), notice(asha, 'attendance', 'Asha is absent today')]);
  expect(await pushNotifications([homework, absent], night)).toBe(1);
  expect(sent).toMatchObject([{ title: 'Asha is absent today', priority: 'high' }]);
  expect(await sweepPushes(schoolId, day)).toBe(1);
  expect(sent.at(-1)).toMatchObject({ title: 'Late homework notice', priority: 'normal' });
  expect(await sweepPushes(schoolId, day)).toBe(0);
});
