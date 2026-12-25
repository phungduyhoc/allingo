import { isProgramCode } from '@allingo/schemas/program/registry';

/**
 * v1.2 – R4 (cài đặt PWA): `start_url` của manifest là `/start?source=pwa` – KHÔNG ghi cứng ngôn ngữ/chương trình. next-intl chuyển
 * `/start` sang `/<locale>/start` (cookie NEXT_LOCALE / Accept-Language); trang khởi động đọc phiên rồi chuyển tiếp:
 *  - đã đăng nhập (kể cả khách) → trang `to` của chương trình đang học (`active_program`, mặc định toeic);
 *  - chưa đăng nhập → trang chủ (marketing).
 * `to` chỉ nhận danh sách cho phép (shortcut của manifest) – không mở chuyển hướng tuỳ ý.
 */
export const LAUNCH_PROGRAM_PAGES = ['dashboard', 'test-sets', 'practice', 'vocab'] as const;
export const LAUNCH_GLOBAL_PAGES = ['notes', 'settings'] as const;
export type LaunchPage = (typeof LAUNCH_PROGRAM_PAGES)[number] | (typeof LAUNCH_GLOBAL_PAGES)[number];

const isProgramPage = (v: string): v is (typeof LAUNCH_PROGRAM_PAGES)[number] => (LAUNCH_PROGRAM_PAGES as readonly string[]).includes(v);
const isGlobalPage = (v: string): v is (typeof LAUNCH_GLOBAL_PAGES)[number] => (LAUNCH_GLOBAL_PAGES as readonly string[]).includes(v);

/** Đường dẫn (không tiền tố locale) sau khi biết phiên: `me = null` → chưa đăng nhập */
export function launchTarget(me: { active_program?: string | null } | null, to: string | null | undefined): string {
  if (!me) return '/';
  const page = to ?? 'dashboard';
  if (isGlobalPage(page)) return `/${page}`;
  const program = me.active_program && isProgramCode(me.active_program) ? me.active_program : 'toeic';
  return `/${program}/${isProgramPage(page) ? page : 'dashboard'}`;
}
