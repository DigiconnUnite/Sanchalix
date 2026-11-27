import { discard, enqueue, flush, newKey, type Queued, readQueue } from '../src/outbox';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest'));

type Reply = 'ok' | 'offline' | 'locked';
let reply: Reply = 'ok';
const sent: string[] = [];

beforeEach(async () => {
  sent.length = 0;
  for (const item of await readQueue()) await discard(item.idempotencyKey);
  globalThis.fetch = jest.fn(async (_url: string, init: { body: string }) => {
    if (reply === 'offline') throw new TypeError('Network request failed');
    const body = JSON.parse(init.body) as { idempotencyKey: string };
    if (reply === 'locked') {
      return { status: 409, json: async () => ({ ok: false, error: { code: 'BUSINESS_RULE', message: 'This day is locked.' } }) };
    }
    sent.push(body.idempotencyKey);
    return { status: 200, json: async () => ({ ok: true, data: {} }) };
  }) as unknown as typeof fetch;
});

const sheet = (period: number | null = null): Queued => ({
  idempotencyKey: newKey(),
  sectionId: 'a'.repeat(24),
  sectionName: '7-B',
  date: '2026-12-01',
  period,
  entries: [{ studentId: 'b'.repeat(24), status: 'absent' }],
  savedAt: '2026-12-01T03:30:00Z',
});

test('makes keys the server accepts as UUIDs', () => {
  expect(newKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('sends at once when online and keeps nothing', async () => {
  const item = sheet();
  expect(await enqueue(item)).toBe(1);
  expect(sent).toEqual([item.idempotencyKey]);
  expect(await readQueue()).toEqual([]);
});

test('keeps a sheet taken offline and sends it, with the same key, once back online', async () => {
  reply = 'offline';
  const item = sheet();
  expect(await enqueue(item)).toBe(0);
  expect(await readQueue()).toHaveLength(1);
  reply = 'ok';
  expect(await flush()).toBe(1);
  expect(sent).toEqual([item.idempotencyKey]);
  expect(await readQueue()).toEqual([]);
});

test('replaces an unsent sheet for the same class and period, but not another period', async () => {
  reply = 'offline';
  await enqueue(sheet());
  const again = sheet();
  await enqueue(again);
  await enqueue(sheet(3));
  const queue = await readQueue();
  expect(queue).toHaveLength(2);
  expect(queue.some((item) => item.idempotencyKey === again.idempotencyKey)).toBe(true);
});

test('keeps a refused sheet with the reason and stops retrying it', async () => {
  reply = 'locked';
  await enqueue(sheet());
  expect(await readQueue()).toMatchObject([{ error: 'This day is locked.' }]);
  reply = 'ok';
  expect(await flush()).toBe(0);
  expect(sent).toEqual([]);
});
