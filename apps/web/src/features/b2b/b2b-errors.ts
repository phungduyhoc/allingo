import { ApiError } from '@allingo/api-client';

/** Khoá thông điệp lỗi B2B: `details.reason` của API (seats_exhausted, last_org_admin…) hoặc mã lỗi (insufficient_credits) */
export function b2bErrorKey(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : err.code;
}

/** Đợt 6: thông điệp i18n cho lỗi B2B – `t` là bộ dịch namespace `b2b` */
export function b2bErrorText(t: { (key: never): string; has(key: string): boolean }, err: unknown): string {
  const reason = b2bErrorKey(err);
  return reason && t.has(`errors.${reason}`) ? t(`errors.${reason}` as never) : t('errors.generic' as never);
}
