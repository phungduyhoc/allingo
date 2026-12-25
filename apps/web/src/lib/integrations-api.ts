import { ApiError, unwrap } from '@allingo/api-client';
import { calendarAuthorizeResultSchema, calendarIntegrationSchema, calendarSyncResultSchema, type CalendarAuthorizeResult, type CalendarConnectInput, type CalendarIntegration, type CalendarSyncResult } from '@allingo/schemas/api/growth';
import { getApi } from './api';
import { parseOr } from './zod-parse';

/**
 * Đợt 5 (ADR-0047) – tích hợp Google Calendar: trạng thái, URL đồng ý OAuth, đổi code (trang Cài đặt → Tích hợp nhận code qua
 * route `/api/integrations/google-calendar/callback`), đồng bộ ngay, ngắt kết nối. Token Google không bao giờ tới trình duyệt.
 */
export type { CalendarIntegration };

export const integrationKeys = { calendar: ['integrations', 'google-calendar'] as const };

export async function getCalendarIntegration(): Promise<CalendarIntegration> {
  return parseOr(calendarIntegrationSchema, unwrap(await getApi().GET('/integrations/google-calendar')));
}

export async function authorizeCalendar(): Promise<CalendarAuthorizeResult> {
  return parseOr(calendarAuthorizeResultSchema, unwrap(await getApi().POST('/integrations/google-calendar/authorize')));
}

export async function connectCalendar(input: CalendarConnectInput): Promise<CalendarIntegration> {
  return parseOr(calendarIntegrationSchema, unwrap(await getApi().POST('/integrations/google-calendar', { body: input })));
}

export async function syncCalendar(): Promise<CalendarSyncResult> {
  return parseOr(calendarSyncResultSchema, unwrap(await getApi().POST('/integrations/google-calendar/sync')));
}

export async function disconnectCalendar(): Promise<void> {
  unwrap(await getApi().DELETE('/integrations/google-calendar'));
}

/** Khoá thông điệp lỗi: `details.reason` (invalid_state, scope_missing…) hoặc mã lỗi; null khi không phải lỗi API */
export function calendarErrorKey(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : err.code;
}
