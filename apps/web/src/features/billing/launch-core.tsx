'use client';

import * as React from 'react';
import { useLocale } from 'next-intl';
import type { Entitlements } from '@allingo/schemas/api/core';
import { useFlags } from '@/features/flags/flags-provider';
import { formatLaunchDate, launchStateOf } from '@/lib/launch';
import { useNowMinute } from '@/lib/use-now-minute';

/**
 * v1.2 – R1 (ADR-0055) – lõi "năm ra mắt" ở giao diện, NHẸ (chỉ cờ + định dạng ngày; không kéo `/me`, Zod hay ngữ cảnh chương
 * trình) để header/footer/trang chủ marketing dùng được mà không tăng JS tải lần đầu. Khối có phiên (CTA, banner, thẻ) ở `launch.tsx`.
 */

export interface LaunchAccess {
  active: boolean;
  endsAt: string | null;
  /** Ngày kết thúc đã định dạng theo locale (null khi chưa biết) */
  endsLabel: string | null;
}

/**
 * Năm ra mắt cho người xem: cờ công khai (`GET /flags`, đánh giá theo người dùng khi có phiên) + entitlements nếu màn đã tải
 * (`launch_ends_at` thắng mốc công khai). Chưa tải được cờ → mặc định như API 1.0 (đang chạy, chưa biết ngày).
 */
export function useLaunchAccess(ent?: Pick<Entitlements, 'launch_ends_at'> | null): LaunchAccess {
  const flags = useFlags();
  const locale = useLocale();
  const now = useNowMinute();
  const entEnds = ent?.launch_ends_at ?? null;
  return React.useMemo(() => {
    const s = launchStateOf(flags, entEnds ? { launch_ends_at: entEnds } : null, now);
    return { ...s, endsLabel: formatLaunchDate(s.endsAt, locale) };
  }, [flags, entEnds, now, locale]);
}

/** Chỉ hiện `children` khi KHÔNG trong năm ra mắt (lời mời mua/bảng giá); trong năm ra mắt → `fallback` (mặc định không gì) */
export function SellingOnly({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return <>{useLaunchAccess().active ? fallback : children}</>;
}
