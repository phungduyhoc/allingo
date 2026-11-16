'use client';

import * as React from 'react';
import { Mic } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { grantVoiceConsent, registerVoiceConsentHandler, type VoiceConsentRequest } from '@/lib/voice-consent';

/**
 * Đợt 1 (S180) – hộp thoại đồng ý xử lý dữ liệu giọng nói (một lần cho mỗi phiên bản văn bản): mở khi bắt đầu ghi âm lần đầu
 * hoặc khi server trả 403 `consent_required`. Đồng ý → POST /me/consents (voice_processing + phiên bản) → tiếp tục ghi âm;
 * từ chối → không ghi. Văn bản đầy đủ ở /legal/voice-consent (bản nháp chờ luật sư duyệt).
 */
export function VoiceConsentDialog() {
  const t = useTranslations('voiceConsent');
  const [req, setReq] = React.useState<(VoiceConsentRequest & { resolve: (ok: boolean) => void }) | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => registerVoiceConsentHandler((r) => new Promise<boolean>((resolve) => setReq({ ...r, resolve }))), []);

  const close = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };
  const accept = async () => {
    if (!req) return;
    setBusy(true);
    try {
      await grantVoiceConsent(req.version);
      close(true);
    } catch {
      toast.error(t('failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!req} onOpenChange={(o) => (o ? null : close(false))}>
      <DialogContent data-testid="voice-consent-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mic className="size-5" aria-hidden />
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('desc')}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{t('point1')}</li>
          <li>{t('point2')}</li>
          <li>{t('point3')}</li>
        </ul>
        <p className="text-sm">
          <Link href="/legal/voice-consent" className="underline" target="_blank">
            {t('readFull')}
          </Link>
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)} disabled={busy} data-testid="voice-consent-decline">
            {t('decline')}
          </Button>
          <Button type="button" variant="navy" onClick={() => void accept()} disabled={busy} data-testid="voice-consent-accept">
            {busy ? <Spinner className="size-4" /> : null}
            {t('accept')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
