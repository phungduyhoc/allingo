import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { AppError } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';

export interface YoutubeMetadata {
  title: string;
  channel: string | null;
  durationSec: number;
  embeddable: boolean;
}

/** ISO 8601 (PT1H2M3S) → giây; không đọc được → null */
export function isoDurationSec(iso: string | null | undefined): number | null {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? '');
  if (!m) return null;
  return Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

/**
 * Đợt 1 – metadata video YouTube (tiêu đề, kênh, độ dài, có cho nhúng) qua YouTube Data API v3 (`YOUTUBE_API_KEY`). Không có khoá
 * (dev/test/CI) → giả lập: tiêu đề do người dán, độ dài suy từ mốc phụ đề cuối, cho nhúng. Chỉ nhúng (ADR-0016) – không tải
 * video/âm thanh. Không gửi dữ liệu người học sang Google (chỉ ID video).
 */
@Injectable()
export class YoutubeMetadataService {
  private readonly logger = getLogger({ component: 'catalog.youtube' });

  constructor(@Inject(ENV) private readonly env: Env) {}

  get mocked(): boolean {
    return !this.env.YOUTUBE_API_KEY;
  }

  /** null = video không tồn tại (hoặc riêng tư) */
  async fetch(videoId: string, fallback: { title: string | null; durationSec: number }): Promise<YoutubeMetadata | null> {
    if (this.mocked) return { title: fallback.title ?? `YouTube ${videoId}`, channel: null, durationSec: fallback.durationSec, embeddable: true };
    const url = new URL(`${this.env.YOUTUBE_API_URL.replace(/\/$/, '')}/videos`);
    url.searchParams.set('part', 'snippet,contentDetails,status');
    url.searchParams.set('id', videoId);
    url.searchParams.set('key', this.env.YOUTUBE_API_KEY!);
    let body: { items?: Array<{ snippet?: { title?: string; channelTitle?: string }; contentDetails?: { duration?: string }; status?: { embeddable?: boolean; privacyStatus?: string } }> };
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      if (!res.ok) throw new Error(`youtube api ${res.status}`);
      body = (await res.json()) as typeof body;
    } catch (err) {
      this.logger.warn({ err: (err as Error).message }, 'youtube metadata unavailable');
      throw new AppError('internal', 'YouTube metadata is temporarily unavailable', 503, { reason: 'youtube_unavailable' });
    }
    const it = body.items?.[0];
    if (!it || it.status?.privacyStatus === 'private') return null;
    return {
      title: it.snippet?.title?.slice(0, 200) || fallback.title || `YouTube ${videoId}`,
      channel: it.snippet?.channelTitle?.slice(0, 120) ?? null,
      durationSec: isoDurationSec(it.contentDetails?.duration) ?? fallback.durationSec,
      embeddable: it.status?.embeddable !== false,
    };
  }
}
