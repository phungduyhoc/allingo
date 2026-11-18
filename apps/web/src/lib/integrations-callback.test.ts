import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@allingo/api-client';
import { GET } from '@/app/api/integrations/google-calendar/callback/route';
import { calendarErrorKey } from './integrations-api';

/** Đợt 5 – route callback OAuth Google Calendar (không theo locale) chuyển tiếp code/state sang trang Cài đặt → Tích hợp */
describe('GET /api/integrations/google-calendar/callback', () => {
  it('chuyển code/state sang trang theo ngôn ngữ cookie, 303 + no-referrer + no-store', () => {
    const req = new NextRequest('https://allingo.test/api/integrations/google-calendar/callback?code=4%2F0Ab&state=eyJ.x.y&scope=ignored', { headers: { cookie: 'NEXT_LOCALE=en' } });
    const res = GET(req);
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get('location')!);
    expect(loc.pathname).toBe('/en/settings/integrations');
    expect(loc.searchParams.get('gcal_code')).toBe('4/0Ab');
    expect(loc.searchParams.get('gcal_state')).toBe('eyJ.x.y');
    expect(loc.searchParams.has('scope')).toBe(false);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('không có/ sai cookie ngôn ngữ → vi; người dùng huỷ → gcal_error', () => {
    const res = GET(new NextRequest('https://allingo.test/api/integrations/google-calendar/callback?error=access_denied', { headers: { cookie: 'NEXT_LOCALE=xx' } }));
    const loc = new URL(res.headers.get('location')!);
    expect(loc.pathname).toBe('/vi/settings/integrations');
    expect(loc.searchParams.get('gcal_error')).toBe('access_denied');
    expect(loc.searchParams.has('gcal_code')).toBe(false);
  });

  it('khoá lỗi: details.reason ưu tiên, rồi mã lỗi; lỗi không phải API → null', () => {
    expect(calendarErrorKey(new ApiError(400, { error: { code: 'validation_failed', message: 'x', details: { reason: 'scope_missing' } } }))).toBe('scope_missing');
    expect(calendarErrorKey(new ApiError(503, { error: { code: 'feature_disabled', message: 'x' } }))).toBe('feature_disabled');
    expect(calendarErrorKey(new Error('x'))).toBeNull();
  });
});
