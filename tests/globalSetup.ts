import { MongoMemoryReplSet } from 'mongodb-memory-server';

export default async function setup() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = replSet.getUri('vidyawan_test');
  // Unique indexes enforce business rules the tests check, and the in-memory database starts empty.
  process.env.AUTO_INDEX = 'true';
  process.env.APP_URL = 'http://localhost:3000';
  process.env.AUTH_SECRET = 'test-only-secret-test-only-secret-0123';
  return () => replSet.stop();
}
