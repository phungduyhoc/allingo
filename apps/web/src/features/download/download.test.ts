import { describe, expect, it, vi } from 'vitest';
import { MOCK_DOWNLOAD_MANIFEST, mockDownloadsFetch } from '@/mock/downloads';
import { apkHref, DOWNLOAD_MANIFEST_PATH, fetchDownloadManifest, formatPublishedDate, formatSizeMb, parseDownloadManifest, parseIsoDateTime, releaseNotesFor } from './manifest';
import { desktopGuides, detectBrowser, detectPlatform, recommendedSection, sectionOrder } from './platform';

const UA = {
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  cros: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

describe('trang Tải ứng dụng – nhận diện nền tảng/trình duyệt (v1.2 – R4)', () => {
  it('detectPlatform: Windows, macOS, Android, iPhone, iPadOS (UA Mac + cảm ứng), Linux/ChromeOS, không rõ', () => {
    expect(detectPlatform({ ua: UA.win })).toBe('windows');
    expect(detectPlatform({ ua: UA.macSafari })).toBe('macos');
    expect(detectPlatform({ ua: UA.macSafari, maxTouchPoints: 5 })).toBe('ios');
    expect(detectPlatform({ ua: UA.android })).toBe('android');
    expect(detectPlatform({ ua: UA.iphone })).toBe('ios');
    expect(detectPlatform({ ua: UA.linux })).toBe('linux');
    expect(detectPlatform({ ua: UA.cros })).toBe('linux');
    expect(detectPlatform({ ua: '' })).toBe('other');
    expect(detectPlatform({ ua: 'curl/8.0' })).toBe('other');
  });

  it('detectPlatform: UA thắng UA-CH (giả lập thiết bị); UA-CH chỉ bổ sung khi UA không rõ', () => {
    expect(detectPlatform({ ua: UA.win, uaPlatform: '"Linux"' })).toBe('windows');
    expect(detectPlatform({ ua: UA.android, uaPlatform: 'Windows' })).toBe('android');
    expect(detectPlatform({ ua: 'Mozilla/5.0', uaPlatform: '"macOS"' })).toBe('macos');
    expect(detectPlatform({ ua: 'Mozilla/5.0', uaPlatform: 'Windows' })).toBe('windows');
    expect(detectPlatform({ ua: 'Mozilla/5.0', uaPlatform: 'Chrome OS' })).toBe('linux');
  });

  it('detectBrowser: Edge/Samsung/Firefox trước Chrome, Chrome trước Safari, Chrome trên iOS', () => {
    expect(detectBrowser(UA.win)).toBe('chrome');
    expect(detectBrowser(UA.winEdge)).toBe('edge');
    expect(detectBrowser(UA.winFirefox)).toBe('firefox');
    expect(detectBrowser(UA.macSafari)).toBe('safari');
    expect(detectBrowser(UA.samsung)).toBe('samsung');
    expect(detectBrowser(UA.iphoneChrome)).toBe('chrome');
    expect(detectBrowser('')).toBe('other');
  });

  it('khối phù hợp lên đầu; không rõ thiết bị → thứ tự mặc định, không đánh dấu', () => {
    expect(sectionOrder('windows')).toEqual(['desktop', 'android', 'ios']);
    expect(sectionOrder('macos')).toEqual(['desktop', 'android', 'ios']);
    expect(sectionOrder('android')).toEqual(['android', 'desktop', 'ios']);
    expect(sectionOrder('ios')).toEqual(['ios', 'desktop', 'android']);
    expect(sectionOrder('other')).toEqual(['desktop', 'android', 'ios']);
    expect(recommendedSection('linux')).toBe('desktop');
    expect(recommendedSection('other')).toBeNull();
  });

  it('hướng dẫn cài trên máy tính: Windows không có Safari, macOS ưu tiên Safari, trình duyệt đang dùng lên đầu', () => {
    expect(desktopGuides('windows', 'chrome')).toEqual(['chrome', 'edge']);
    expect(desktopGuides('windows', 'edge')).toEqual(['edge', 'chrome']);
    expect(desktopGuides('windows', 'firefox')).toEqual(['edge', 'chrome']);
    expect(desktopGuides('macos', 'safari')).toEqual(['safari', 'chrome', 'edge']);
    expect(desktopGuides('macos', 'edge')).toEqual(['edge', 'safari', 'chrome']);
    expect(desktopGuides('android', 'chrome')).toEqual(['chrome', 'edge', 'safari']);
  });
});

describe('manifest APK /downloads/manifest.json (v1.2 – R4)', () => {
  const valid = { version: '1.0.0', file: 'allingo-1.0.0.apk', size: 12_345_678, sha256: 'AB'.repeat(32), published_at: '2026-11-20T03:00:00Z', notes: 'Bản đầu tiên' };

  it('hợp lệ → chuẩn hoá SHA-256 chữ thường; trường lạ ở gốc được giữ qua (looseObject)', () => {
    const m = parseDownloadManifest({ android: valid, windows: { version: '1.0.0' } });
    expect(m).toEqual({ android: { ...valid, sha256: 'ab'.repeat(32) } });
    expect(parseDownloadManifest({})).toEqual({ android: null });
  });

  it('android sai dạng → coi như chưa có APK; thân không phải object → null', () => {
    expect(parseDownloadManifest({ android: { ...valid, sha256: 'xyz' } })!.android).toBeNull();
    expect(parseDownloadManifest({ android: { ...valid, version: '1.0' } })!.android).toBeNull();
    expect(parseDownloadManifest({ android: { ...valid, size: -1 } })!.android).toBeNull();
    expect(parseDownloadManifest({ android: { ...valid, size: '12345678' } })!.android).toBeNull();
    expect(parseDownloadManifest({ android: { ...valid, published_at: 'hôm qua' } })!.android).toBeNull();
    // tên tệp chỉ là tên (không đường dẫn, không giao thức)
    for (const file of ['../etc/passwd.apk', 'https://evil.example/x.apk', 'javascript:alert(1).apk', 'allingo.exe', '.apk']) {
      expect(parseDownloadManifest({ android: { ...valid, file } })!.android, file).toBeNull();
    }
    expect(parseDownloadManifest(null)).toBeNull();
    expect(parseDownloadManifest('<html>')).toBeNull();
    expect(parseDownloadManifest([valid])).toBeNull();
  });

  it('ghi chú sai dạng không làm ẩn APK; ghi chú theo ngôn ngữ → locale → en → vi', () => {
    expect(parseDownloadManifest({ android: { ...valid, notes: 42 } })!.android!.notes).toBeNull();
    expect(parseDownloadManifest({ android: { ...valid, notes: undefined } })!.android).not.toBeNull();
    const notes = { vi: 'Bản đầu', en: 'First' };
    expect(releaseNotesFor(notes, 'vi')).toBe('Bản đầu');
    expect(releaseNotesFor(notes, 'ja')).toBe('First');
    expect(releaseNotesFor({ vi: 'Chỉ vi' }, 'th')).toBe('Chỉ vi');
    expect(releaseNotesFor('Một chuỗi', 'en')).toBe('Một chuỗi');
    expect(releaseNotesFor(null, 'en')).toBeNull();
  });

  it('ISO 8601: Z, lệch múi giờ, giây lẻ 7 chữ số (PowerShell "o"); sai → null', () => {
    expect(parseIsoDateTime('2026-11-20T03:00:00Z')!.toISOString()).toBe('2026-11-20T03:00:00.000Z');
    expect(parseIsoDateTime('2026-11-20T10:00:00+07:00')!.toISOString()).toBe('2026-11-20T03:00:00.000Z');
    expect(parseIsoDateTime('2026-11-20T03:00:00.1234567Z')!.toISOString()).toBe('2026-11-20T03:00:00.123Z');
    expect(parseIsoDateTime('2026-11-20T03:00:00.5+0700')!.toISOString()).toBe('2026-11-19T20:00:00.500Z');
    expect(parseIsoDateTime('2026-11-20')).toBeNull();
    expect(parseIsoDateTime('2026-11-20T03:00:00')).toBeNull();
    expect(parseIsoDateTime('2026-13-45T99:00:00Z')).toBeNull();
  });

  it('dung lượng MB (1 chữ số lẻ, tối thiểu 0,1) và ngày phát hành theo locale/giờ Việt Nam', () => {
    expect(formatSizeMb(12_345_678, 'en')).toBe('11.8 MB');
    expect(formatSizeMb(12_345_678, 'vi')).toBe('11,8 MB');
    expect(formatSizeMb(31_876_234, 'en')).toBe('30.4 MB');
    expect(formatSizeMb(1_000, 'en')).toBe('0.1 MB');
    // 2026-11-19T20:00Z = 03:00 ngày 20/11 giờ Việt Nam
    expect(formatPublishedDate('2026-11-19T20:00:00Z', 'en')).toBe('20 Nov 2026');
    expect(formatPublishedDate('2026-11-19T20:00:00Z', 'vi')).toMatch(/20.*11.*2026/);
    expect(formatPublishedDate('nope', 'en')).toBe('nope');
    expect(apkHref('allingo-1.0.0.apk')).toBe('/downloads/allingo-1.0.0.apk');
  });

  it('fetchDownloadManifest: no-cache cùng origin; 404 / không phải JSON / lỗi mạng → null', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ android: valid }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect((await fetchDownloadManifest({ fetch: ok as unknown as typeof fetch }))!.android!.version).toBe('1.0.0');
    expect(ok).toHaveBeenCalledWith(DOWNLOAD_MANIFEST_PATH, expect.objectContaining({ cache: 'no-cache', credentials: 'same-origin' }));
    const notFound = async () => new Response('Not Found', { status: 404 });
    expect(await fetchDownloadManifest({ fetch: notFound as unknown as typeof fetch })).toBeNull();
    const html = async () => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    expect(await fetchDownloadManifest({ fetch: html as unknown as typeof fetch })).toBeNull();
    const offline = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await fetchDownloadManifest({ fetch: offline as unknown as typeof fetch })).toBeNull();
  });

  it('bản mock: mặc định có APK hợp lệ (dữ liệu mẫu đúng schema); đường dẫn khác → 404', async () => {
    const m = await fetchDownloadManifest({ fetch: mockDownloadsFetch });
    expect(m!.android).toMatchObject({ version: MOCK_DOWNLOAD_MANIFEST.android.version, file: MOCK_DOWNLOAD_MANIFEST.android.file, sha256: MOCK_DOWNLOAD_MANIFEST.android.sha256.toLowerCase() });
    expect((await mockDownloadsFetch('http://localhost/downloads/other.json')).status).toBe(404);
  });
});
