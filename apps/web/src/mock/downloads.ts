/**
 * v1.2 – R4: `/downloads/manifest.json` giả cho dev/E2E (NEXT_PUBLIC_API_MOCK=1) – bản thật do script vận hành ghi cạnh tệp APK và
 * reverse proxy phục vụ cùng origin với web (không đi qua Next). Mặc định có bản APK mẫu; E2E đổi bằng init script
 * `window.__ALLINGO_MOCK_DOWNLOADS__`:
 *  - `'absent'` → 404 (chưa phát hành APK), `'invalid'` → 200 với thân không phải JSON,
 *  - một object → thân manifest thay cho bản mẫu (vd `{ android: { …, sha256: 'xyz' } }` để thử sai dạng).
 * Không phải dữ liệu thật: mã băm/dung lượng là giá trị mẫu.
 */

export const MOCK_DOWNLOAD_MANIFEST = {
  android: {
    version: '1.0.0',
    file: 'allingo-1.0.0.apk',
    size: 31_876_234,
    sha256: '3F5A9C1E7B2D4F6081A3C5E7092B4D6F8A1C3E5079B2D4F6A8C1E3507B9D2F4A',
    published_at: '2026-11-20T03:00:00.0000000Z',
    notes: { vi: 'Bản phát hành đầu tiên (mock).', en: 'First release (mock).' },
  },
} as const;

type MockDownloadsVariant = 'absent' | 'invalid' | Record<string, unknown>;

function variant(): MockDownloadsVariant | null {
  if (typeof window === 'undefined') return null;
  const v = (window as unknown as { __ALLINGO_MOCK_DOWNLOADS__?: unknown }).__ALLINGO_MOCK_DOWNLOADS__;
  if (v === 'absent' || v === 'invalid') return v;
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
}

/** fetch giả cho `/downloads/*` (đường dẫn khác → 404 như thư mục tĩnh của reverse proxy) */
export const mockDownloadsFetch: typeof fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  await new Promise((r) => setTimeout(r, 80));
  if (url.pathname !== '/downloads/manifest.json') return new Response('Not Found', { status: 404 });
  const v = variant();
  if (v === 'absent') return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
  if (v === 'invalid') return new Response('<html>oops</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  return new Response(JSON.stringify(v ?? MOCK_DOWNLOAD_MANIFEST), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' } });
};
