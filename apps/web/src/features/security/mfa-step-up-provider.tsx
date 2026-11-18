'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { setStepUpHandler, type MfaRequiredInfo } from '@/lib/mfa-step-up';

/** Đợt 6 (T9): thân hộp thoại (form, API MFA) tải lười khi request đầu tiên nhận 403 mfa_required – không nằm trong JS mọi trang */
const StepUpDialog = dynamic(() => import('./mfa-step-up-dialog').then((m) => m.StepUpDialog), { ssr: false });

/**
 * Hộp thoại step-up MFA (S12): đăng ký làm trình xử lý của `lib/mfa-step-up` – khi request quản trị nhận 403 `mfa_required`,
 * hộp thoại hỏi mã TOTP (hoặc mã khôi phục) → `POST /auth/mfa/verify` → request gốc được gửi lại tự động. Chưa đăng ký TOTP → chỉ
 * dẫn tới Cài đặt → Bảo mật. Huỷ → request gốc nhận 403 như bình thường (màn hình hiện lỗi i18n).
 */
export function MfaStepUpProvider() {
  const [pending, setPending] = React.useState<{ info: MfaRequiredInfo; resolve: (ok: boolean) => void } | null>(null);
  React.useEffect(
    () =>
      setStepUpHandler(
        (info) =>
          new Promise<boolean>((resolve) => {
            setPending({ info, resolve });
          }),
      ),
    [],
  );
  if (!pending) return null;
  const finish = (ok: boolean) => {
    pending.resolve(ok);
    setPending(null);
  };
  return <StepUpDialog info={pending.info} onDone={finish} />;
}
