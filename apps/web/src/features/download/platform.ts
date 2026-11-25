/**
 * v1.2 – R4: nhận diện nền tảng/trình duyệt cho trang "Tải ứng dụng" (thuần – có test). Chỉ dùng để SẮP XẾP và gợi ý lựa chọn
 * phù hợp trước – mọi lựa chọn vẫn hiện (UA có thể bị giả/thu gọn). Server đoán từ header `User-Agent` (+ `Sec-CH-UA-Platform`)
 * để thứ tự đúng ngay lần vẽ đầu; client đoán lại sau hydrate (iPadOS báo UA "Macintosh" – chỉ phân biệt được bằng cảm ứng).
 */

export type DownloadPlatform = 'windows' | 'macos' | 'android' | 'ios' | 'linux' | 'other';
export type DownloadBrowser = 'edge' | 'chrome' | 'safari' | 'firefox' | 'samsung' | 'opera' | 'other';
/** Khối trên trang: máy tính (PWA), Android (Google Play/APK/PWA), iPhone/iPad (App Store/PWA) */
export type DownloadSection = 'desktop' | 'android' | 'ios';
/** Hướng dẫn cài PWA thủ công trên máy tính */
export type DesktopGuide = 'edge' | 'chrome' | 'safari';

export const DOWNLOAD_PLATFORMS: readonly DownloadPlatform[] = ['windows', 'macos', 'android', 'ios', 'linux', 'other'];

export interface PlatformHints {
  ua: string;
  /** `navigator.userAgentData.platform` hoặc header `Sec-CH-UA-Platform` (có thể còn ngoặc kép) */
  uaPlatform?: string | null;
  /** `navigator.maxTouchPoints` – iPadOS 13+ mặc định báo UA máy Mac */
  maxTouchPoints?: number;
}

/**
 * UA trước (Chrome thu gọn UA nhưng vẫn giữ đúng hệ điều hành Windows/macOS/Android), gợi ý UA-CH chỉ khi UA không rõ (Linux/khác)
 * – tránh lệch khi trình duyệt giả lập thiết bị (UA giả nhưng UA-CH là máy thật).
 */
export function detectPlatform({ ua, uaPlatform, maxTouchPoints = 0 }: PlatformHints): DownloadPlatform {
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'macos';
  const hint = (uaPlatform ?? '').replace(/"/g, '').trim().toLowerCase();
  if (hint === 'android') return 'android';
  if (hint === 'ios') return 'ios';
  if (hint === 'windows') return 'windows';
  if (hint === 'macos') return 'macos';
  if (hint === 'linux' || hint === 'chrome os' || hint === 'chromeos' || /CrOS|Linux|X11/.test(ua)) return 'linux';
  return 'other';
}

/** Trình duyệt (thứ tự quan trọng: Edge/Samsung/Opera đều chứa "Chrome/", Chrome chứa "Safari/") */
export function detectBrowser(ua: string): DownloadBrowser {
  if (/Edg(?:e|A|iOS)?\//.test(ua)) return 'edge';
  if (/SamsungBrowser\//.test(ua)) return 'samsung';
  if (/OPR\/|OPiOS\/|Opera/.test(ua)) return 'opera';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'firefox';
  if (/Chrome\/|CriOS\/|Chromium\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'other';
}

export const isDesktopPlatform = (p: DownloadPlatform): boolean => p === 'windows' || p === 'macos' || p === 'linux';

/** Khối phù hợp với thiết bị (đánh dấu "Phù hợp với thiết bị của bạn"); không rõ thiết bị → null */
export function recommendedSection(p: DownloadPlatform): DownloadSection | null {
  if (p === 'android') return 'android';
  if (p === 'ios') return 'ios';
  return isDesktopPlatform(p) ? 'desktop' : null;
}

/** Thứ tự khối: khối phù hợp lên đầu, còn lại giữ thứ tự máy tính → Android → iPhone/iPad */
export function sectionOrder(p: DownloadPlatform): DownloadSection[] {
  const base: DownloadSection[] = ['desktop', 'android', 'ios'];
  const first = recommendedSection(p);
  return first ? [first, ...base.filter((s) => s !== first)] : base;
}

/**
 * Hướng dẫn cài thủ công trên máy tính: Windows/Linux không có Safari; macOS ưu tiên Safari ("Thêm vào Dock", Safari 17+); trình
 * duyệt đang dùng (nếu có hướng dẫn) lên đầu.
 */
export function desktopGuides(p: DownloadPlatform, browser: DownloadBrowser): DesktopGuide[] {
  const base: DesktopGuide[] = p === 'macos' ? ['safari', 'chrome', 'edge'] : p === 'windows' || p === 'linux' ? ['edge', 'chrome'] : ['edge', 'chrome', 'safari'];
  const current = base.find((g) => g === browser);
  return current ? [current, ...base.filter((g) => g !== current)] : base;
}

/** Gợi ý từ navigator (chỉ gọi ở client) */
export function navigatorHints(): PlatformHints {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return { ua: nav.userAgent, uaPlatform: nav.userAgentData?.platform ?? null, maxTouchPoints: nav.maxTouchPoints ?? 0 };
}
