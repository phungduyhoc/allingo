import * as React from 'react';
import { AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { unwrap } from '@allingo/api-client';
import { isBelowMinVersion, type AppMinVersion } from '@allingo/schemas';
import { APP_VERSION, storeUrl, webPage } from './config';
import type { Api } from './session';
import { Body, Button, Card, colors, Screen, Title } from './ui';

/**
 * v1.2 – R4: buộc cập nhật app – cờ công khai `ff.app.min_version` (GET /flags → `app_min_version`). Kiểm khi mở app và mỗi lần app
 * về foreground; phiên bản (`expo.version`) thấp hơn mức của nền tảng → màn "Cần cập nhật" chặn dùng tiếp (nút mở cửa hàng).
 * Không tải được cờ (ngoại tuyến, API lỗi) → KHÔNG chặn (học ngoại tuyến vẫn chạy).
 */

export interface UpdateState {
  required: boolean;
  min: string | null;
  message: string | null;
  storeUrl: string | null;
}

const NO_UPDATE: UpdateState = { required: false, min: null, message: null, storeUrl: null };

/** Thông điệp của server: chuỗi, hoặc theo ngôn ngữ (thiếu → en → vi) */
export function localizedMessage(message: AppMinVersion['message'] | undefined, locale: string): string | null {
  if (!message) return null;
  if (typeof message === 'string') return message;
  return message[locale] ?? message.en ?? message.vi ?? null;
}

/** Thuần (có test): cờ công khai + phiên bản hiện tại + nền tảng → có phải cập nhật không, URL cửa hàng */
export function updateStateOf(
  flags: { app_min_version?: AppMinVersion | null } | null | undefined,
  current: string | null,
  os: string,
  locale: string,
  fallbackStoreUrl: string | null,
): UpdateState {
  const cfg = flags?.app_min_version;
  if (!cfg) return NO_UPDATE;
  const min = os === 'ios' ? cfg.ios : os === 'android' ? cfg.android : null;
  if (!isBelowMinVersion(current, min)) return NO_UPDATE;
  const url = (os === 'ios' ? cfg.ios_store_url : cfg.android_store_url) ?? fallbackStoreUrl;
  return { required: true, min, message: localizedMessage(cfg.message, locale), storeUrl: url };
}

/** Đọc GET /flags (dùng chung khoá ['flags'] với năm ra mắt) + làm mới khi app về foreground */
export function useUpdateState(api: Api, locale: string): UpdateState & { recheck: () => void } {
  const flags = useQuery({
    queryKey: ['flags'],
    queryFn: async () => unwrap(await api.GET('/flags')) as unknown as { flags?: Record<string, boolean>; app_min_version?: AppMinVersion | null },
    staleTime: 30_000,
  });
  const { refetch } = flags;
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refetch();
    });
    return () => sub.remove();
  }, [refetch]);
  const state = React.useMemo(() => updateStateOf(flags.data, APP_VERSION, Platform.OS, locale, storeUrl()), [flags.data, locale]);
  return { ...state, recheck: () => void refetch() };
}

/** Màn chặn "Cần cập nhật Allingo" */
export function UpdateRequired({ state, current, locale, onRecheck }: { state: UpdateState; current: string | null; locale: string; onRecheck: () => void }) {
  const t = useTranslations('mobile.update');
  const open = () => void Linking.openURL(state.storeUrl ?? webPage(locale, '/'));
  return (
    <Screen>
      <View testID="update-required">
        <Title>{t('title')}</Title>
        <Card>
          <Body>{state.message ?? t('body', { current: current ?? '?', min: state.min ?? '?' })}</Body>
          <Button label={t('cta')} onPress={open} testID="update-open-store" />
          <Button variant="outline" label={t('retry')} onPress={onRecheck} testID="update-recheck" />
        </Card>
      </View>
    </Screen>
  );
}

/**
 * Bọc điều hướng của app: phiên bản quá cũ → màn cập nhật phủ kín (navigator vẫn mount bên dưới – Expo Router cần layout gốc luôn
 * có navigator, điều hướng từ thông báo không lỗi; lớp phủ chặn mọi thao tác).
 */
export function MinVersionGate({ api, locale, children }: { api: Api; locale: string; children: React.ReactNode }) {
  const state = useUpdateState(api, locale);
  return (
    <View style={{ flex: 1 }}>
      {children}
      {state.required ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
          <UpdateRequired state={state} current={APP_VERSION} locale={locale} onRecheck={state.recheck} />
        </View>
      ) : null}
    </View>
  );
}
