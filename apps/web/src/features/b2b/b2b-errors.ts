import { ApiError } from '@allingo/api-client';

/** Khoá thông điệp lỗi B2B: `details.reason` của API (seats_exhausted, last_org_admin…) hoặc mã lỗi (insufficient_credits) */
export function b2bErrorKey(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : err.code;
}
