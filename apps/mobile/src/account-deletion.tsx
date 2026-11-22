import * as React from 'react';
import { Alert } from 'react-native';
import { useTranslations } from 'use-intl';
import { INTL_LOCALE, isAppLocale } from '@allingo/i18n';
import { Button } from './ui';

/**
 * v1.2 – R4 – xoá tài khoản trong app (App Store Review 5.1.1(v), Google Play "Account deletion"): `DELETE /me` → 202 `{due_at}`
 * (xoá vĩnh viễn trong 72 giờ, mọi phiên bị thu hồi NGAY) – đã có yêu cầu → 409 kèm `details.due_at` (coi như đã lên lịch).
 * Thứ tự: xoá đăng ký push (cần phiên còn hiệu lực) → DELETE /me → xoá phiên trên máy. Không có endpoint huỷ yêu cầu.
 */
export interface DeletionDeps {
  /** DELETE /me/push-tokens/{id} (lỗi bỏ qua – server cũng xoá token khi purge) */
  unregisterPush: () => Promise<void>;
  /** DELETE /me – trả mã HTTP + thân JSON (thành công hoặc envelope lỗi) */
  requestDeletion: () => Promise<{ status: number; body: unknown }>;
  /** Xoá token trên máy, cache truy vấn, về màn đăng nhập */
  clearSession: () => Promise<void>;
}

export class DeletionFailedError extends Error {
  constructor(readonly status: number) {
    super(`account deletion failed (${status})`);
    this.name = 'DeletionFailedError';
  }
}

/** Luồng xoá tài khoản (thuần – có test). Lỗi mạng/5xx → ném, KHÔNG xoá phiên trên máy (người dùng thử lại được) */
export async function deleteAccountFlow(deps: DeletionDeps): Promise<{ dueAt: string | null }> {
  await deps.unregisterPush().catch(() => undefined);
  const { status, body } = await deps.requestDeletion();
  let dueAt: string | null = null;
  if (status === 202) {
    const due = (body as { due_at?: unknown } | null)?.due_at;
    dueAt = typeof due === 'string' ? due : null;
  } else if (status === 409) {
    const due = (body as { error?: { details?: { due_at?: unknown } } } | null)?.error?.details?.due_at;
    dueAt = typeof due === 'string' ? due : null;
  } else {
    throw new DeletionFailedError(status);
  }
  await deps.clearSession();
  return { dueAt };
}

/** "30 tháng 11, 2026 14:05" (giờ Việt Nam) – Hermes: tuỳ chọn tường minh thay dateStyle */
export function formatDueDate(iso: string | null, locale: string): string | null {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  const tag = isAppLocale(locale) ? INTL_LOCALE[locale] : 'vi-VN';
  return new Intl.DateTimeFormat(tag, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(ms));
}

/**
 * Nút "Xoá tài khoản" + hộp xác nhận hệ thống (giải thích 72 giờ, nút phá huỷ màu đỏ). Lỗi → thông báo, giữ nguyên phiên.
 */
export function DeleteAccountButton({ onDelete }: { onDelete: () => Promise<unknown> }) {
  const t = useTranslations('mobile.account');
  const [busy, setBusy] = React.useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onDelete();
    } catch {
      Alert.alert(t('deleteTitle'), t('deleteFailed'));
      setBusy(false);
    }
  };
  const ask = () =>
    Alert.alert(t('deleteTitle'), t('deleteBody'), [
      { text: t('deleteCancel'), style: 'cancel' },
      { text: t('deleteConfirm'), style: 'destructive', onPress: () => void run() },
    ]);
  return <Button variant="outline" label={t('delete')} busy={busy} onPress={ask} testID="delete-account" />;
}
