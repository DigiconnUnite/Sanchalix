import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const request = { authorization: '' };
vi.mock('next/headers', () => ({
  headers: async () => new Headers(request.authorization ? { authorization: request.authorization } : {}),
  cookies: async () => ({ get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined }),
}));

const { connectDb } = await import('@/server/db/connect');
const { School } = await import('@/server/models/school');
const { Session } = await import('@/server/models/session');
const { User } = await import('@/server/models/user');
const { Guardian } = await import('@/server/models/guardian');
const { Student } = await import('@/server/models/student');
const { getContext } = await import('@/server/auth/context');
const { destroySession } = await import('@/server/auth/session');
const { getMe, openMobileSession } = await import('./service');

let schoolId: Types.ObjectId;
const stamp = Date.now().toString(36);

beforeAll(async () => {
  await connectDb();
  const code = `M${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const school = await School.create({
    organizationId: new Types.ObjectId(),
    name: 'Mobile Test School',
    code,
    board: 'CBSE',
    address: { line1: '1 Road', city: 'Bhopal', state: 'MP', pincode: '462001', country: 'IN' },
  });
  schoolId = school._id;
});

afterAll(() => mongoose.disconnect());

it('opens a bearer session for the person’s family role, and reads it back from the header', async () => {
  const studentId = new Types.ObjectId();
  const guardianId = new Types.ObjectId();
  await Student.collection.insertOne({ _id: studentId, schoolId, firstName: 'Asha', lastName: 'Rao', admissionNo: 'M-1', status: 'active', deletedAt: null });
  await Guardian.collection.insertOne({ _id: guardianId, schoolId, name: 'Meera Rao', studentIds: [studentId], deletedAt: null });
  const user = await User.create({
    name: 'Meera Rao',
    email: `meera-${stamp}@example.test`,
    roles: [
      { role: 'school_admin', schoolId, scope: 'school' },
      { role: 'parent', schoolId, scope: 'ward' },
    ],
    guardianId,
    status: 'active',
  });

  const session = await openMobileSession(user._id);
  expect(session.role).toBe('parent');
  expect(await Session.countDocuments({ userId: user._id, sessionToken: session.token })).toBe(0);
  expect(await Session.countDocuments({ userId: user._id, activeRole: 'parent' })).toBe(1);

  request.authorization = `Bearer ${session.token}`;
  const ctx = await getContext();
  expect(ctx).toMatchObject({ role: 'parent', scope: 'ward' });
  expect(await getMe(ctx as NonNullable<typeof ctx>)).toMatchObject({
    name: 'Meera Rao',
    role: 'parent',
    school: { name: 'Mobile Test School' },
    children: [{ id: String(studentId), name: 'Asha Rao' }],
  });

  await destroySession();
  expect(await Session.countDocuments({ userId: user._id })).toBe(0);
  expect(await getContext()).toBeNull();
  request.authorization = 'Bearer not-a-token';
  expect(await getContext()).toBeNull();
  request.authorization = '';
});

it('keeps office-only accounts on the web', async () => {
  const user = await User.create({
    name: 'Office',
    email: `office-${stamp}@example.test`,
    roles: [{ role: 'accountant', schoolId, scope: 'school' }],
    status: 'active',
  });
  await expect(openMobileSession(user._id)).rejects.toMatchObject({ code: 'FORBIDDEN', messageKey: 'mobile.errors.webOnly' });
});
