'use client';

import * as React from 'react';
import { Mic } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { grantVoiceConsent, type VoiceConsentRequest } from '@/lib/voice-consent';

/** Thân hộp thoại đồng ý giọng nói (S180) – tách để tải lười (Đợt 6, T9); `voice-consent-dialog.tsx` giữ handler */
export function VoiceConsentBody({ req, onDone }: { req: VoiceConsentRequest; onDone: (ok: boolean) => void }) {
  const t = useTranslations('voiceConsent');
  const [busy, setBusy] = React.useState(false);

  const close = (ok: boolean) => onDone(ok);
  const accept = async () => {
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
    <Dialog open onOpenChange={(o) => (o ? null : close(false))}>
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
          <Button
            type="button"
            variant="outline"
            onClick={() => close(false)}
            disabled={busy}
            data-testid="voice-consent-decline"
          >
            {t('decline')}
          </Button>
          <Button
            type="button"
            variant="navy"
            onClick={() => void accept()}
            disabled={busy}
            data-testid="voice-consent-accept"
          >
            {busy ? <Spinner className="size-4" /> : null}
            {t('accept')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
