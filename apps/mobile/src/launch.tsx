import * as React from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { INTL_LOCALE, isAppLocale } from '@allingo/i18n';
import { unwrap } from '@allingo/api-client';
import { colors, Body, Card } from './ui';
import type { Api } from './session';

/**
 * v1.2 – R1 (ADR-0055) – năm ra mắt trên app: mọi tài khoản dùng miễn phí toàn bộ tính năng tới một mốc chung, KHÔNG bán gói
 * (app không có IAP – năm đầu cũng không dẫn ra web để mua). Màn Tài khoản thay nút "Mua gói" bằng thông báo "miễn phí đến <ngày>".
 * Ngày lấy từ API (`/me/entitlements.launch_ends_at`, dự phòng `/flags.launch_access_ends_at`) – không ghi cứng.
 */

const LAUNCH_FLAG = 'ff.billing.launch_access';

export interface LaunchInfo {
  active: boolean;
  endsAt: string | null;
}

const validIso = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);

/** Thuần: entitlements (`launch_ends_at`) thắng cờ công khai; đã qua mốc → không còn năm ra mắt */
export function launchInfoOf(
  ent: { launch_ends_at?: string | null } | null | undefined,
  flags: { flags?: Record<string, boolean>; launch_access_ends_at?: string | null } | null | undefined,
  now = Date.now(),
): LaunchInfo {
  const entEnds = validIso(ent?.launch_ends_at);
  const on = !!entEnds || flags?.flags?.[LAUNCH_FLAG] === true;
  const endsAt = entEnds ?? validIso(flags?.launch_access_ends_at);
  if (!on || (endsAt && Date.parse(endsAt) <= now)) return { active: false, endsAt: null };
  return { active: true, endsAt };
}

/** "30 tháng 11, 2027" / "30 November 2027" (giờ Việt Nam) – Hermes: dùng day/month/year thay dateStyle */
export function formatLaunchDate(iso: string | null, locale: string): string | null {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  const tag = isAppLocale(locale) ? INTL_LOCALE[locale] : 'vi-VN';
  return new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(ms));
}

/** Đọc năm ra mắt cho người dùng hiện tại (entitlements theo chương trình đang học + cờ công khai) */
export function useLaunchInfo(api: Api, program: string): LaunchInfo {
  const ent = useQuery({
    queryKey: ['me', 'entitlements', program],
    queryFn: async () => unwrap(await api.GET('/me/entitlements', { params: { query: { program } } as never })) as unknown as { launch_ends_at?: string | null },
    staleTime: 60_000,
  });
  const flags = useQuery({
    queryKey: ['flags'],
    queryFn: async () => unwrap(await api.GET('/flags')) as unknown as { flags?: Record<string, boolean>; launch_access_ends_at?: string | null },
    staleTime: 30_000,
  });
  return React.useMemo(() => launchInfoOf(ent.data, flags.data), [ent.data, flags.data]);
}

/** Thẻ "Năm ra mắt – miễn phí đến <ngày>" (không có nút mua/liên kết thanh toán). Ngoài năm ra mắt → không hiện gì. */
export function LaunchNotice({ info, locale }: { info: LaunchInfo; locale: string }) {
  const t = useTranslations('mobile.account');
  if (!info.active) return null;
  const date = formatLaunchDate(info.endsAt, locale);
  return (
    <View testID="launch-notice">
      <Card style={{ borderColor: colors.gold, borderWidth: 1 }}>
        <Body style={{ fontWeight: '600' }}>{date ? t('launchTitle', { date }) : t('launchTitleNoDate')}</Body>
        <Body muted>{t('launchDesc')}</Body>
      </Card>
    </View>
  );
}
