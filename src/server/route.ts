import 'server-only';
import type { ActionResult, ErrorCode } from '@/lib/appError';
import { withAction } from './action';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  BUSINESS_RULE: 409,
  RATE_LIMITED: 429,
  PAYMENT_FAILED: 402,
  INTERNAL: 500,
  UNAVAILABLE: 503,
};

/** A JSON route with the same result shape, translated messages and logging as a Server Action. */
export async function jsonRoute<T>(action: string, run: () => Promise<T>) {
  return toResponse(await withAction(action, run));
}

/** Sends a Server Action's result as a route response, so the app reuses the actions the web calls. */
export const toResponse = <T>(result: ActionResult<T>) =>
  Response.json(result, { status: result.ok ? 200 : STATUS[result.error.code] });
