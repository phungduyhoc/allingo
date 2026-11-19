'use client';

import * as React from 'react';
import { Headphones, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button, cn } from '@allingo/ui';
import { fetchAttemptMedia } from '@/lib/queries';
import { markListenPlayed, wasListenPlayed } from './sw-model';

/** ms (đồng hồ máy) còn tới mốc giờ server `serverMs` */
const msUntil = (serverMs: number, offset: number) => Math.max(0, serverMs - offset - Date.now());

export type ListenState = 'loading' | 'ready' | 'playing' | 'played' | 'blocked' | 'unavailable' | 'missed';

/**
 * D8 – pha NGHE của bước HSKK ở Exam Mode (nghe nhắc lại / nghe trả lời): audio của chính câu, phát MỘT lần.
 * - URL chỉ có trong cửa sổ nghe của bước (server giữ lại URL của bước chưa tới/đã qua): sau `step_start` gọi
 *   GET /attempts/{id}/media lấy URL ký của asset; lỗi mạng → URL trong Attempt (bước đầu / tải lại trang giữa bước).
 * - Tự phát đúng mốc đầu pha nghe; trình duyệt chặn tự phát → nút "Phát" (vẫn chỉ một lần); hết pha nghe → dừng (không lọt vào
 *   ghi âm), chưa phát được → "đã qua phần nghe". Không bao giờ hiện chữ câu nghe (server không gửi `listen_text`).
 * - Đã phát → ghi sessionStorage theo attempt + bước: tải lại trang trong cửa sổ nghe không phát lại.
 */
export function HskkListen({ attemptId, stepKey, assetId, fallbackUrl, listenAt, listenEnd, offset }: { attemptId: string; stepKey: string; assetId: string | null; fallbackUrl: string | null; listenAt: number; listenEnd: number; offset: number }) {
  const t = useTranslations('toeicSw');
  // Đã phát ở lần tải trước (cùng phiên) / cửa sổ nghe đã qua → không phát
  const [state, setState] = React.useState<ListenState>(() => (wasListenPlayed(attemptId, stepKey) ? 'played' : msUntil(listenEnd, offset) <= 0 ? 'missed' : 'loading'));
  const url = React.useRef<string | null>(null);
  const audio = React.useRef<HTMLAudioElement | null>(null);
  const started = React.useRef(state === 'played');
  const needUrl = state === 'loading';

  // 1) URL ký của asset (sau step_start)
  React.useEffect(() => {
    if (!needUrl) return;
    let cancelled = false;
    void fetchAttemptMedia(attemptId)
      .then((r) => (assetId ? r.data.find((m) => m.id === assetId)?.url : r.data.find((m) => m.kind === 'audio')?.url) ?? null)
      .catch(() => null)
      .then((u) => {
        if (cancelled) return;
        url.current = u ?? fallbackUrl;
        setState(url.current ? 'ready' : 'unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [needUrl, attemptId, assetId, fallbackUrl]);

  // Đang gọi play() – bấm "Phát" liên tiếp không tạo hai lượt phát
  const starting = React.useRef(false);
  const play = React.useCallback(() => {
    if (started.current || starting.current || !url.current || msUntil(listenEnd, offset) <= 0) return;
    starting.current = true;
    const a = new Audio(url.current);
    audio.current = a;
    a.onended = () => setState('played');
    a.play()
      .then(() => {
        started.current = true;
        markListenPlayed(attemptId, stepKey);
        setState((s) => (s === 'played' ? s : 'playing'));
      })
      // Chặn tự phát (NotAllowedError) → nút "Phát"; lỗi khác (tệp hỏng/URL hết hạn) → không phát được
      .catch((err: unknown) => {
        starting.current = false;
        setState(err instanceof DOMException && err.name === 'NotAllowedError' ? 'blocked' : 'unavailable');
      });
  }, [attemptId, stepKey, listenEnd, offset]);

  // 2) Tự phát ở mốc đầu pha nghe (tải lại giữa pha → phát ngay phần còn lại của cửa sổ)
  React.useEffect(() => {
    if (state !== 'ready') return;
    const id = window.setTimeout(play, msUntil(listenAt, offset));
    return () => window.clearTimeout(id);
  }, [state, play, listenAt, offset]);

  // 3) Hết pha nghe → dừng audio; chưa phát được → đã qua phần nghe
  React.useEffect(() => {
    const id = window.setTimeout(() => {
      audio.current?.pause();
      setState((s) => (s === 'playing' || s === 'played' ? 'played' : s === 'unavailable' ? s : 'missed'));
    }, msUntil(listenEnd, offset));
    return () => window.clearTimeout(id);
  }, [listenEnd, offset]);

  React.useEffect(() => () => audio.current?.pause(), []);

  const playing = state === 'playing';
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 rounded-md border p-3', playing ? 'border-navy/40 bg-navy/5' : 'border-border bg-muted/30')} data-testid="hskk-listen" data-state={state}>
      <p className="inline-flex items-center gap-2 text-sm font-medium" role="status" aria-live="polite">
        <Headphones className={cn('size-4', playing && 'animate-pulse')} aria-hidden />
        {t(`hskk.audio.${state}`)}
      </p>
      {state === 'blocked' ? (
        <Button type="button" size="sm" variant="navy" className="gap-1.5" onClick={play} data-testid="hskk-play">
          <Play className="size-4" aria-hidden />
          {t('hskk.play')}
        </Button>
      ) : null}
    </div>
  );
}
