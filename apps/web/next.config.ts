import { readFileSync } from 'node:fs';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { staticSecurityHeaders } from './src/lib/security/csp';

/**
 * S10: biến SERVER-ONLY của web (webhook revalidate CMS, URL CMS) đọc từ `.env` gốc repo khi chưa có trong môi trường (Next chỉ tự
 * nạp `.env` của apps/web). Không nạp NEXT_PUBLIC_* ở đây (giữ nguyên cách inline lúc build). Biến đã đặt sẵn luôn thắng.
 * v1.2 – R4: biến liên kết app (/.well-known/*) và app trên cửa hàng (manifest `related_applications`) – đọc lúc chạy.
 */
const ROOT_ENV_KEYS = [
  'WEB_REVALIDATE_SECRET',
  'CMS_URL',
  'CMS_PUBLIC_URL',
  'IOS_TEAM_ID',
  'IOS_BUNDLE_ID',
  'ANDROID_PACKAGE',
  'ANDROID_SHA256_CERT_FINGERPRINTS',
  'PLAY_STORE_APP_ID',
  'APP_STORE_URL',
];
function loadRootEnv(): void {
  let text = '';
  try {
    text = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m || !ROOT_ENV_KEYS.includes(m[1]!) || process.env[m[1]!] !== undefined) continue;
    const value = m[2]!.replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');
    if (value) process.env[m[1]!] = value;
  }
}
loadRootEnv();

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * Ghi chú PWA: `@serwist/next` (chế độ withSerwist) chỉ hoạt động với webpack, trong khi Next 16 build bằng Turbopack
 * mặc định và dừng build khi thấy cấu hình webpack. Service worker vì vậy được đóng gói riêng bằng esbuild
 * (`pnpm sw:build`, chạy tự động ở `prebuild`) từ `src/app/sw.ts` dùng thư viện runtime `serwist`.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Đóng gói container (apps/web/Dockerfile): server.js + node_modules tối thiểu trong .next/standalone
  output: 'standalone',
  // Không sinh AGENTS.md tự động trong apps/web (quy tắc repo nằm ở CLAUDE.md gốc)
  agentRules: false,
  transpilePackages: ['@allingo/ui', '@allingo/i18n'],
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts'],
  },
  turbopack: {},
  // S11: không lộ "X-Powered-By: Next.js"
  poweredByHeader: false,
  // Luôn inline cờ API giả lập, kể cả khi biến KHÔNG khai báo lúc build (CI, Docker): Next chỉ thay hằng số cho NEXT_PUBLIC_* đã
  // đặt → thiếu dòng này mã `src/mock/**` không bị tree-shake và lọt vào bản production (vượt ngân sách JS)
  env: { NEXT_PUBLIC_API_MOCK: process.env.NEXT_PUBLIC_API_MOCK ?? '' },
  // S11: source map trình duyệt cho Sentry/phân tích hiệu năng – chỉ khi build với WEB_SOURCE_MAPS=1 (CI tải lên Sentry rồi xoá *.map
  // trước khi đóng gói; mặc định không phát hành mã nguồn)
  productionBrowserSourceMaps: process.env.WEB_SOURCE_MAPS === '1',
  headers: async () => [
    // S11: header bảo mật tĩnh cho mọi đường dẫn (CSP có nonce đặt ở src/proxy.ts theo request); HSTS chỉ ở production
    { source: '/:path*', headers: staticSecurityHeaders({ production: process.env.NODE_ENV === 'production' }) },
    {
      source: '/sw.js',
      headers: [
        { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
        { key: 'Service-Worker-Allowed', value: '/' },
      ],
    },
  ],
  // v1.2 – R1 (ADR-0055): bản 1.0 không mở beta kín – trang /beta cũ (link trong email mời, bookmark) chuyển vĩnh viễn (308) về
  // trang chủ cùng ngôn ngữ. Mã API beta giữ nguyên sau cờ ff.growth.beta_gate (tắt); công cụ admin /admin/beta giữ nguyên.
  redirects: async () => [
    { source: '/beta', destination: '/', permanent: true },
    { source: '/:locale(vi|en|ja|ko|th)/beta', destination: '/:locale', permanent: true },
  ],
};

export default withNextIntl(nextConfig);
