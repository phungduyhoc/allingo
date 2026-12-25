import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_LOCALE, isAppLocale } from '@allingo/i18n/locales';

/**
 * GET /api/integrations/google-calendar/callback – URI chuyển hướng OAuth DUY NHẤT đăng ký ở Google Cloud Console (không theo
 * locale, nằm ngoài middleware next-intl). Không đổi code ở đây: chuyển tiếp `code`/`state`/`error` sang trang Cài đặt → Tích hợp
 * theo ngôn ngữ của người dùng (cookie NEXT_LOCALE) – trang gửi code lên API bằng phiên đăng nhập hiện tại (state JWT phải khớp
 * người dùng). `Referrer-Policy: no-referrer` để code không lọt qua Referer; trang xoá query ngay sau khi đọc.
 */
export const dynamic = 'force-dynamic';

const FORWARD = [
  ['code', 'gcal_code'],
  ['state', 'gcal_state'],
  ['error', 'gcal_error'],
] as const;

export function GET(req: NextRequest) {
  const cookieLocale = req.cookies.get('NEXT_LOCALE')?.value;
  const locale = isAppLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  const target = req.nextUrl.clone();
  target.pathname = `/${locale}/settings/integrations`;
  target.search = '';
  for (const [from, to] of FORWARD) {
    const v = req.nextUrl.searchParams.get(from);
    if (v) target.searchParams.set(to, v.slice(0, 4096));
  }
  const res = NextResponse.redirect(target, 303);
  res.headers.set('Referrer-Policy', 'no-referrer');
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
