import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { api, ApiError } from './api';
import type { AttendanceSheet, AttendanceStatus } from './types';

/** A sheet taken on the phone. The idempotency key makes sending it twice count once on the server. */
export type Queued = {
  idempotencyKey: string;
  sectionId: string;
  sectionName: string;
  date: string;
  period: number | null;
  entries: { studentId: string; status: AttendanceStatus }[];
  savedAt: string;
  /** Why the school refused it, such as the day being locked. It is then kept for the teacher to see, not retried. */
  error?: string;
};

const QUEUE = 'attendance-queue';
const listeners = new Set<(queue: Queued[]) => void>();

// Hermes has no crypto.randomUUID; a v4-shaped random key is enough to tell two submissions apart.
export const newKey = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    return (char === 'x' ? random : (random % 4) + 8).toString(16);
  });

export async function readQueue(): Promise<Queued[]> {
  return JSON.parse((await AsyncStorage.getItem(QUEUE)) ?? '[]') as Queued[];
}

async function writeQueue(queue: Queued[]) {
  await AsyncStorage.setItem(QUEUE, JSON.stringify(queue));
  listeners.forEach((listener) => listener(queue));
}

export function onQueue(listener: (queue: Queued[]) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const send = (item: Queued) =>
  api('/api/v1/mobile/attendance', {
    body: {
      sectionId: item.sectionId,
      date: item.date,
      mode: item.period ? 'period' : 'daily',
      ...(item.period && { period: item.period }),
      entries: item.entries,
      idempotencyKey: item.idempotencyKey,
    },
  });

let flushing: Promise<number> | null = null;

/** Sends what is waiting, oldest first. Stops at the first sign of no connection and tries again later. */
export function flush() {
  flushing ??= (async () => {
    let sent = 0;
    try {
      for (const item of await readQueue()) {
        if (item.error) continue;
        try {
          await send(item);
          sent += 1;
          await writeQueue((await readQueue()).filter((other) => other.idempotencyKey !== item.idempotencyKey));
        } catch (problem) {
          if (problem instanceof ApiError && (problem.code === 'OFFLINE' || problem.code === 'INTERNAL' || problem.code === 'UNAVAILABLE')) break;
          const message = problem instanceof ApiError ? problem.message : String(problem);
          await writeQueue((await readQueue()).map((other) => (other.idempotencyKey === item.idempotencyKey ? { ...other, error: message } : other)));
        }
      }
    } finally {
      flushing = null;
    }
    return sent;
  })();
  return flushing;
}

/** Saves a sheet on the phone, replacing an unsent one for the same class, day and period, and tries to send it. */
export async function enqueue(item: Queued) {
  const queue = (await readQueue()).filter(
    (other) => !(other.sectionId === item.sectionId && other.date === item.date && other.period === item.period),
  );
  await writeQueue([...queue, item]);
  return flush();
}

export async function discard(idempotencyKey: string) {
  await writeQueue((await readQueue()).filter((item) => item.idempotencyKey !== idempotencyKey));
}

/** While signed in: sends the queue when the app comes to the front, and every 30 seconds while anything waits. */
export function startOutbox() {
  void flush();
  const foreground = AppState.addEventListener('change', (state) => {
    if (state === 'active') void flush();
  });
  const timer = setInterval(() => {
    void readQueue().then((queue) => {
      if (queue.some((item) => !item.error)) void flush();
    });
  }, 30_000);
  return () => {
    foreground.remove();
    clearInterval(timer);
  };
}

/** The last copy of a sheet seen online, so a teacher who loses signal can still mark the class. */
export const cacheSheet = (sheet: AttendanceSheet) =>
  AsyncStorage.setItem(`sheet:${sheet.section.id}:${sheet.period ?? 'day'}`, JSON.stringify(sheet));

export async function cachedSheet(sectionId: string, period: number | null) {
  const raw = await AsyncStorage.getItem(`sheet:${sectionId}:${period ?? 'day'}`);
  return raw ? (JSON.parse(raw) as AttendanceSheet) : null;
}

export const cacheSections = (sections: { id: string; name: string }[]) => AsyncStorage.setItem('attendance-sections', JSON.stringify(sections));
export async function cachedSections() {
  const raw = await AsyncStorage.getItem('attendance-sections');
  return raw ? (JSON.parse(raw) as { id: string; name: string }[]) : null;
}
