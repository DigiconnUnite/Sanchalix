import { api, ApiError, setToken, whenSignedOut } from '../src/api';

const respond = (status: number, body: unknown) =>
  jest.fn().mockResolvedValue({ status, json: async () => body }) as unknown as typeof fetch;

afterEach(() => setToken(null));

test('sends the bearer token and returns the data', async () => {
  globalThis.fetch = respond(200, { ok: true, data: { name: 'Asha' } });
  setToken('abc');
  await expect(api('/api/v1/mobile/me')).resolves.toEqual({ name: 'Asha' });
  expect(globalThis.fetch).toHaveBeenCalledWith(
    'http://10.0.2.2:3000/api/v1/mobile/me',
    expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer abc' }) }),
  );
});

test('turns a server error into an ApiError with its message and field errors', async () => {
  globalThis.fetch = respond(422, { ok: false, error: { code: 'VALIDATION', message: 'Fix 1 field', fieldErrors: { marks: 'Too high' } } });
  await expect(api('/x', { body: {} })).rejects.toMatchObject({ code: 'VALIDATION', message: 'Fix 1 field', fieldErrors: { marks: 'Too high' } });
});

test('signs out when the server stops accepting the token', async () => {
  const signedOut = jest.fn();
  whenSignedOut(signedOut);
  setToken('expired');
  globalThis.fetch = respond(401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in again' } });
  await expect(api('/x')).rejects.toBeInstanceOf(ApiError);
  expect(signedOut).toHaveBeenCalled();
});

test('says the phone is offline when the request cannot be sent', async () => {
  globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed')) as unknown as typeof fetch;
  await expect(api('/x')).rejects.toMatchObject({ code: 'OFFLINE' });
});
