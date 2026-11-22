'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Spinner } from '@allingo/ui';
import { useRouter } from '@/i18n/navigation';
import { isApiError } from '@/lib/errors';
import { launchTarget } from '@/lib/pwa/launch-target';
import { useMe } from '@/lib/queries';

/**
 * v1.2 – R4: trang khởi động của PWA đã cài (`start_url` = `/start?source=pwa`, shortcut `/start?to=…`). Đọc phiên (GET /me):
 * có → trang học của chương trình đang học; 401 → trang chủ; lỗi mạng → vẫn vào trang học (AuthGate xử lý tiếp, SW trả trang
 * offline khi mất mạng). Dùng `replace` để nút Back không quay lại trang trung gian này.
 */
export function AppLauncher() {
  const t = useTranslations('common');
  const router = useRouter();
  const me = useMe();
  React.useEffect(() => {
    if (me.isPending) return;
    const to = new URLSearchParams(window.location.search).get('to');
    if (me.data) router.replace(launchTarget(me.data, to));
    else if (isApiError(me.error) && me.error.status === 401) router.replace(launchTarget(null, to));
    else router.replace(launchTarget({ active_program: null }, to));
  }, [me.isPending, me.data, me.error, router]);
  return (
    <div className="flex min-h-dvh items-center justify-center" aria-busy data-testid="app-launcher">
      <Spinner label={t('loading')} className="text-navy dark:text-accent" />
    </div>
  );
}
