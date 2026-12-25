import type { MetadataRoute } from 'next';

/**
 * Web App Manifest (thuần – có test; `src/app/manifest.ts` gọi với `process.env` lúc chạy).
 * Sprint 6: cài được trên Chrome/Edge (Android, Windows, macOS, ChromeOS); `id` cố định = một ứng dụng duy nhất.
 * v1.2 – R4 (sẵn sàng cài PWA / Microsoft Store qua PWABuilder):
 *  - `start_url` `/start?source=pwa` – không ghi cứng ngôn ngữ/chương trình (trang khởi động chọn theo phiên – lib/pwa/launch-target);
 *  - `orientation: any` (máy tính bảng/desktop xoay ngang), `display_override` standalone → minimal-ui (KHÔNG dùng
 *    window-controls-overlay: thanh đầu trang chưa chừa vùng nút cửa sổ `env(titlebar-area-*)`);
 *  - `launch_handler` navigate-existing – mở từ lối tắt/thông báo dùng lại cửa sổ đang mở;
 *  - `screenshots` wide 1280×720 + narrow 720×1280 (hộp cài đặt "richer install UI" của Chrome; chụp bằng e2e/store-screenshots.spec.ts);
 *  - icon 192/512 any + maskable 192/512 (vùng an toàn 80 %), sinh bằng scripts/build-icons.mjs;
 *  - `related_applications` chỉ khi app gốc đã lên cửa hàng (env `PLAY_STORE_APP_ID`, `APP_STORE_URL` – chưa có miền/app thì trống),
 *    `prefer_related_applications: false` – PWA vẫn là lựa chọn chính trên web.
 */
export interface ManifestEnv {
  /** Mã gói Android đã phát hành trên Google Play (vd vn.allingo.app) – trống → không khai báo */
  PLAY_STORE_APP_ID?: string;
  /** URL trang App Store (https://apps.apple.com/app/id…) – trống → không khai báo */
  APP_STORE_URL?: string;
}

const ICON_192 = { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' } as const;

export function buildManifest(env: ManifestEnv = {}): MetadataRoute.Manifest {
  const related: NonNullable<MetadataRoute.Manifest['related_applications']> = [];
  const playId = env.PLAY_STORE_APP_ID?.trim();
  if (playId && /^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(playId)) {
    related.push({ platform: 'play', url: `https://play.google.com/store/apps/details?id=${playId}`, id: playId });
  }
  const appStore = env.APP_STORE_URL?.trim();
  if (appStore && /^https:\/\/apps\.apple\.com\//.test(appStore)) related.push({ platform: 'itunes', url: appStore });

  return {
    id: '/',
    name: 'Allingo – Ngoại ngữ cho tất cả',
    short_name: 'Allingo',
    description: 'Nền tảng luyện thi AI cho TOEIC, IELTS, JLPT và HSK.',
    start_url: '/start?source=pwa',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    launch_handler: { client_mode: ['navigate-existing', 'auto'] },
    orientation: 'any',
    background_color: '#F6F7FB',
    theme_color: '#0B1F4B',
    lang: 'vi',
    dir: 'ltr',
    categories: ['education'],
    prefer_related_applications: false,
    related_applications: related,
    icons: [
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { ...ICON_192, purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    screenshots: [
      { src: '/screenshots/wide-dashboard.png', sizes: '1280x720', type: 'image/png', form_factor: 'wide', label: 'Bảng điều khiển: lộ trình, điểm ước tính và gia sư AI' },
      { src: '/screenshots/wide-exam.png', sizes: '1280x720', type: 'image/png', form_factor: 'wide', label: 'Làm đề đúng định dạng thi' },
      { src: '/screenshots/narrow-dashboard.png', sizes: '720x1280', type: 'image/png', form_factor: 'narrow', label: 'Học mỗi ngày trên điện thoại' },
      { src: '/screenshots/narrow-exam.png', sizes: '720x1280', type: 'image/png', form_factor: 'narrow', label: 'Luyện đề và xem giải thích song ngữ' },
    ],
    shortcuts: [
      { name: 'Đề thi', short_name: 'Đề thi', url: '/start?to=test-sets&source=pwa-shortcut', icons: [ICON_192] },
      { name: 'Ôn từ vựng', short_name: 'Ôn từ', url: '/start?to=vocab&source=pwa-shortcut', icons: [ICON_192] },
      { name: 'Ghi chú của tôi', short_name: 'Ghi chú', url: '/start?to=notes&source=pwa-shortcut', icons: [ICON_192] },
    ],
  };
}
