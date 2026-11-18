'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { registerVoiceConsentHandler, type VoiceConsentRequest } from '@/lib/voice-consent';

/** Đợt 6 (T9): thân hộp thoại tải lười khi lần đầu cần đồng ý (bắt đầu ghi âm / 403 consent_required) */
const VoiceConsentBody = dynamic(() => import('./voice-consent-body').then((m) => m.VoiceConsentBody), { ssr: false });

type Pending = VoiceConsentRequest & { resolve: (ok: boolean) => void };

/**
 * Đợt 1 (S180) – hộp thoại đồng ý xử lý dữ liệu giọng nói (một lần cho mỗi phiên bản văn bản): mở khi bắt đầu ghi âm lần đầu
 * hoặc khi server trả 403 `consent_required`. Đồng ý → POST /me/consents (voice_processing + phiên bản) → tiếp tục ghi âm;
 * từ chối → không ghi. Văn bản đầy đủ ở /legal/voice-consent (bản nháp chờ luật sư duyệt).
 */
export function VoiceConsentDialog() {
  const [req, setReq] = React.useState<Pending | null>(null);
  React.useEffect(
    () => registerVoiceConsentHandler((r) => new Promise<boolean>((resolve) => setReq({ ...r, resolve }))),
    [],
  );
  if (!req) return null;
  return (
    <VoiceConsentBody
      req={req}
      onDone={(ok) => {
        req.resolve(ok);
        setReq(null);
      }}
    />
  );
}
