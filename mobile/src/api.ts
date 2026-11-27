import { API_URL } from './config';

type Result<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; fieldErrors?: Record<string, string> } };

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly fieldErrors: Record<string, string> = {}) {
    super(message);
  }
}

let token: string | null = null;
let onSignedOut: () => void = () => undefined;

export const setToken = (next: string | null) => {
  token = next;
};
/** Called when the server no longer accepts the token, so the app returns to sign-in. */
export const whenSignedOut = (handler: () => void) => {
  onSignedOut = handler;
};

export const fileUrl = (path: string) => `${API_URL}${path}`;
export const authHeader = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

export async function api<T>(path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: init.method ?? (init.body || init.form ? 'POST' : 'GET'),
      headers: { Accept: 'application/json', ...authHeader(), ...(init.body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(init.form ? { body: init.form } : init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch {
    throw new ApiError('OFFLINE', "You're offline. Check your connection and try again.");
  }
  const result = (await response.json().catch(() => null)) as Result<T> | null;
  if (response.status === 401 && token) onSignedOut();
  if (!result) throw new ApiError('INTERNAL', 'Something went wrong. Try again in a moment.');
  if (!result.ok) throw new ApiError(result.error.code, result.error.message, result.error.fieldErrors);
  return result.data;
}
