'use client';

import * as React from 'react';
import { ALLOWED_AUDIO_MIME, baseMime } from '@allingo/schemas/api/media';

/**
 * C5/C6 – ghi âm trong trình duyệt (getUserMedia + MediaRecorder). Chọn định dạng trình duyệt hỗ trợ VÀ server nhận
 * (`ALLOWED_AUDIO_MIME`): Chrome/Firefox webm|ogg Opus, Safari mp4 (AAC). Server chuyển sang WAV 16 kHz trước khi chấm.
 */

export const RECORDER_MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'] as const;

/** Định dạng ghi đầu tiên trình duyệt hỗ trợ và nằm trong danh sách server nhận; không có → null */
export function pickRecorderMime(isSupported: (m: string) => boolean): string | null {
  return RECORDER_MIME_CANDIDATES.find((m) => (ALLOWED_AUDIO_MIME as readonly string[]).includes(baseMime(m)) && isSupported(m)) ?? null;
}

export type RecorderError = 'denied' | 'no_device' | 'unsupported' | 'failed';
export type RecorderState = 'idle' | 'requesting' | 'recording' | 'recorded' | 'error';

export interface Recording {
  blob: Blob;
  /** Chuỗi MIME đã ghi (gửi nguyên chuỗi khi presign + PUT) */
  mime: string;
  durationMs: number;
  /** blob: URL để nghe lại (thu hồi khi reset/unmount) */
  url: string;
}

export function recorderErrorOf(err: unknown): RecorderError {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no_device';
  return 'failed';
}

export function useRecorder(opts: { maxMs: number }) {
  const [state, setState] = React.useState<RecorderState>('idle');
  const [error, setError] = React.useState<RecorderError | null>(null);
  const [elapsedMs, setElapsed] = React.useState(0);
  const [recording, setRecording] = React.useState<Recording | null>(null);
  const recRef = React.useRef<MediaRecorder | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const startedRef = React.useRef(0);
  const timerRef = React.useRef<number | null>(null);
  const urlRef = React.useRef<string | null>(null);

  const cleanupStream = () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  React.useEffect(
    () => () => {
      cleanupStream();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const stop = React.useCallback(() => {
    if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop();
  }, []);

  const start = React.useCallback(async () => {
    setError(null);
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('unsupported');
      setState('error');
      return;
    }
    const mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) {
      setError('unsupported');
      setState('error');
      return;
    }
    setState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const rec = new MediaRecorder(stream, { mimeType: mime });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        const durationMs = Date.now() - startedRef.current;
        cleanupStream();
        const blob = new Blob(chunks, { type: mime });
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        setRecording({ blob, mime, durationMs, url });
        setElapsed(durationMs);
        setState('recorded');
      };
      recRef.current = rec;
      startedRef.current = Date.now();
      setElapsed(0);
      rec.start(250);
      setState('recording');
      timerRef.current = window.setInterval(() => {
        const ms = Date.now() - startedRef.current;
        setElapsed(ms);
        if (ms >= opts.maxMs && rec.state !== 'inactive') rec.stop();
      }, 200);
    } catch (err) {
      cleanupStream();
      setError(recorderErrorOf(err));
      setState('error');
    }
  }, [opts.maxMs]);

  const reset = React.useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setRecording(null);
    setElapsed(0);
    setError(null);
    setState('idle');
  }, []);

  return { state, error, elapsedMs, recording, start, stop, reset };
}
