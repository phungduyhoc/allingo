import { z } from 'zod';
import { APP_VERSION_RE } from '@allingo/schemas/api/app-version';
import { intlLocaleOf } from '@/lib/intl-locale';

/**
 * v1.2 – R4: bản APK Android phát hành trực tiếp – script vận hành chép tệp vào `https://app.<miền>/downloads/` và ghi
 * `manifest.json` = `{ "android": { version, file, size, sha256, published_at, notes? } }` (reverse proxy phục vụ CÙNG origin với
 * web; chưa phát hành → 404). Web đọc ở client (`cache: no-cache` – luôn hỏi lại máy chủ, dùng ETag nếu có) và kiểm bằng Zod:
 * thiếu/hỏng/sai dạng → coi như chưa có APK (ẩn thẻ, không báo lỗi). Thuần – có test.
 */

export const DOWNLOADS_BASE_PATH = '/downloads';
export const DOWNLOAD_MANIFEST_PATH = `${DOWNLOADS_BASE_PATH}/manifest.json`;

/** ISO 8601 có múi giờ; phần giây lẻ tới 9 chữ số (PowerShell `ToString('o')` ghi 7 chữ số) */
const ISO_DATETIME_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?)(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$/;

/** Đọc ISO 8601 (chuẩn hoá phần giây lẻ về mili giây trước khi `Date.parse`); sai → null */
export function parseIsoDateTime(s: string): Date | null {
  const m = ISO_DATETIME_RE.exec(s.trim());
  if (!m) return null;
  const tz = m[3] === 'Z' ? 'Z' : m[3]!.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2');
  const ms = Date.parse(`${m[1]}${m[2] ? `.${m[2].slice(0, 3).padEnd(3, '0')}` : ''}${tz}`);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

/** Ghi chú phát hành: một chuỗi hoặc theo ngôn ngữ `{vi, en, …}`; sai dạng → bỏ qua (không ẩn cả bản APK) */
const notesSchema = z
  .union([z.string().trim().min(1).max(1000), z.record(z.string(), z.string().trim().min(1).max(1000))])
  .nullish()
  .catch(null);

export const androidReleaseSchema = z.object({
  version: z.string().regex(APP_VERSION_RE),
  /** Chỉ tên tệp (không đường dẫn/giao thức) – link tải luôn là `/downloads/<file>` cùng origin */
  file: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.apk$/),
  /** Byte; chặn trên 2 GiB */
  size: z.number().int().positive().max(2 * 1024 ** 3),
  /** Get-FileHash/sha256sum (hoa hoặc thường) → hiển thị chữ thường */
  sha256: z
    .string()
    .regex(/^[A-Fa-f0-9]{64}$/)
    .transform((s) => s.toLowerCase()),
  published_at: z.string().max(64).refine((s) => parseIsoDateTime(s) !== null),
  notes: notesSchema,
});
export type AndroidRelease = z.infer<typeof androidReleaseSchema>;

/** Trường lạ (nền tảng khác sau này) giữ nguyên; `android` sai dạng → coi như không có */
export const downloadManifestSchema = z.looseObject({ android: androidReleaseSchema.optional().catch(undefined) });

export interface DownloadManifest {
  android: AndroidRelease | null;
}

export function parseDownloadManifest(body: unknown): DownloadManifest | null {
  const r = downloadManifestSchema.safeParse(body);
  if (!r.success) return null;
  return { android: r.data.android ?? null };
}

/**
 * GET /downloads/manifest.json – 404/lỗi mạng/không phải JSON/sai dạng → null (trang ẩn thẻ APK). Không ném lỗi: không có APK là
 * trạng thái bình thường (chưa phát hành), không phải lỗi của người dùng.
 */
export async function fetchDownloadManifest(init: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<DownloadManifest | null> {
  const f = init.fetch ?? fetch;
  try {
    const res = await f(DOWNLOAD_MANIFEST_PATH, { method: 'GET', cache: 'no-cache', credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: init.signal });
    if (!res.ok) return null;
    return parseDownloadManifest(await res.json());
  } catch {
    return null;
  }
}

/** Link tải APK cùng origin (tên tệp đã kiểm bằng regex – vẫn mã hoá cho chắc) */
export const apkHref = (file: string): string => `${DOWNLOADS_BASE_PATH}/${encodeURIComponent(file)}`;

/** Dung lượng theo MB (1 MB = 1 048 576 byte, như hộp thoại tải của trình duyệt), 1 chữ số lẻ, tối thiểu 0,1 MB; đơn vị theo Intl */
export function formatSizeMb(bytes: number, locale: string): string {
  const mb = Math.max(0.1, Math.round((bytes / 1024 ** 2) * 10) / 10);
  return new Intl.NumberFormat(intlLocaleOf(locale), { style: 'unit', unit: 'megabyte', unitDisplay: 'short', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(mb);
}

/** Ngày phát hành theo giờ Việt Nam (như phần còn lại của ứng dụng); sai → chuỗi gốc */
export function formatPublishedDate(iso: string, locale: string): string {
  const d = parseIsoDateTime(iso);
  return d ? new Intl.DateTimeFormat(intlLocaleOf(locale), { dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' }).format(d) : iso;
}

/** Ghi chú theo ngôn ngữ giao diện → en → vi → bản đầu tiên */
export function releaseNotesFor(notes: AndroidRelease['notes'], locale: string): string | null {
  if (!notes) return null;
  if (typeof notes === 'string') return notes;
  return notes[locale] ?? notes.en ?? notes.vi ?? Object.values(notes)[0] ?? null;
}
