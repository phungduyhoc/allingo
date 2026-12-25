'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button, type ButtonProps } from '@allingo/ui';
import { useRouter } from '@/i18n/navigation';
import { useStartGuest } from '@/lib/guest';

/**
 * "Luyện thử miễn phí": nếu chưa có phiên → POST /auth/guest (cookie + guest_token) rồi vào dashboard.
 * Nếu đã có phiên (khách hoặc thật) → vào thẳng dashboard.
 * v1.2 – R1: `nextPath` – trang giới thiệu IELTS/JLPT/HSK đưa vào khu học của chính chương trình (mặc định TOEIC như GĐ1).
 */
export function TryFreeButton({ children, nextPath = '/toeic/dashboard', ...props }: ButtonProps & { nextPath?: string }) {
  const t = useTranslations('landing');
  const ta = useTranslations('auth');
  const router = useRouter();
  const start = useStartGuest();

  return (
    <Button
      {...props}
      disabled={start.isPending || props.disabled}
      onClick={() => {
        start.mutate(undefined, {
          onSuccess: () => router.push(nextPath),
          onError: () => toast.error(ta('guestFailed')),
        });
      }}
    >
      {start.isPending ? ta('creatingGuest') : (children ?? t('ctaTry'))}
    </Button>
  );
}
