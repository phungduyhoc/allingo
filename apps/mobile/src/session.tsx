import * as React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntlProvider } from 'use-intl';
import { createApiClient, unwrap } from '@allingo/api-client';
import { DEFAULT_LOCALE, isAppLocale, messages, type AppLocale } from '@allingo/i18n';
import { isProgramCode } from '@allingo/schemas/program/registry';
import type { ProgramCode } from '@allingo/schemas';
import { API_URL } from './config';
import { MobileTokenStore, type SecureKV } from './auth/token-store';
import { classifyStatus, OfflineQueue, type OfflineJob } from './offline/queue';
import { registerPush, unregisterPush, type PushApi, type PushRegisterResult } from './push';
import { deleteAccountFlow } from './account-deletion';

export type Api = ReturnType<typeof createApiClient>;

export interface MeUser {
  id: string;
  email: string | null;
  display_name: string;
  ui_locale: string;
  is_guest: boolean;
  active_program?: string | null;
}

interface SessionValue {
  status: 'loading' | 'signedOut' | 'signedIn';
  user: MeUser | null;
  api: Api;
  locale: AppLocale;
  program: ProgramCode;
  setProgram: (p: ProgramCode) => void;
  setLocale: (l: AppLocale) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  queue: OfflineQueue;
  pending: number;
  refreshPending: () => Promise<void>;
  /** Đợt 6: bật thông báo đẩy (hỏi quyền hệ thống) */
  enablePush: () => Promise<PushRegisterResult>;
  /** v1.2 – R4: xoá tài khoản (DELETE /me – 72 giờ) rồi đăng xuất trên máy; lỗi → ném, giữ phiên */
  deleteAccount: () => Promise<void>;
  /** v1.2 – R4: vừa gửi yêu cầu xoá → hạn xoá (ISO, hoặc '' khi API không trả) để màn đăng nhập thông báo; null = không có */
  deletionNotice: string | null;
}

const SessionContext = React.createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const v = React.useContext(SessionContext);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

const secureKV: SecureKV = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
  del: (k) => SecureStore.deleteItemAsync(k),
};

/** Ngôn ngữ máy (vi-VN → vi); không hỗ trợ → vi */
export function deviceLocale(): AppLocale {
  const tag = Intl.DateTimeFormat().resolvedOptions().locale ?? DEFAULT_LOCALE;
  const two = tag.slice(0, 2).toLowerCase();
  return isAppLocale(two) ? two : DEFAULT_LOCALE;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } });

/**
 * Phiên mobile (ADR-0018): token bearer (refresh trong kho an toàn), client OpenAPI dùng chung gắn `X-Client: mobile` +
 * `Accept-Language`, tự refresh 1 lần khi 401; ngôn ngữ = hồ sơ người dùng → máy; chương trình đang học; hàng đợi ngoại tuyến
 * tự gửi khi có mạng hoặc app trở lại foreground.
 */
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const store = React.useMemo(() => new MobileTokenStore(secureKV), []);
  const [status, setStatus] = React.useState<SessionValue['status']>('loading');
  const [user, setUser] = React.useState<MeUser | null>(null);
  const [locale, setLocale] = React.useState<AppLocale>(deviceLocale);
  const [program, setProgram] = React.useState<ProgramCode>('toeic');
  const [pending, setPending] = React.useState(0);
  const [deletionNotice, setDeletionNotice] = React.useState<string | null>(null);

  const api = React.useMemo(
    () =>
      createApiClient({
        baseUrl: API_URL,
        mode: 'bearer',
        tokenStore: store,
        headers: { 'X-Client': 'mobile', 'Accept-Language': locale },
        onUnauthorized: () => {
          void store.setTokens(null);
          setUser(null);
          setStatus('signedOut');
        },
      }),
    [store, locale],
  );

  const queue = React.useMemo(
    () =>
      new OfflineQueue(AsyncStorage, async (job: OfflineJob) => {
        const res =
          job.kind === 'srs_review'
            ? await api.POST('/me/srs/review', { body: job.payload })
            : await api.PUT('/attempts/{attemptId}/answers', {
                params: { path: { attemptId: job.payload.attemptId } },
                body: { answers: job.payload.answers } as never,
              });
        return classifyStatus(res.response.status);
      }),
    [api],
  );
  const refreshPending = React.useCallback(async () => setPending(await queue.size()), [queue]);

  // Đợt 6 (S216): API token Expo push (POST /me/push-tokens · DELETE /me/push-tokens/{id})
  const pushApi = React.useMemo<PushApi>(
    () => ({
      register: async (body) => {
        const r = await api.POST('/me/push-tokens', { body });
        return r.response.ok ? (unwrap(r) as unknown as { id: string }) : null;
      },
      unregister: async (id) => {
        await api.DELETE('/me/push-tokens/{tokenId}', { params: { path: { tokenId: id } } });
      },
    }),
    [api],
  );
  const enablePush = React.useCallback(() => registerPush(pushApi, { ask: true, locale }), [pushApi, locale]);

  const loadMe = React.useCallback(async () => {
    const me = unwrap(await api.GET('/me')) as unknown as MeUser;
    setUser(me);
    if (isAppLocale(me.ui_locale)) setLocale(me.ui_locale);
    if (me.active_program && isProgramCode(me.active_program)) setProgram(me.active_program);
    setStatus('signedIn');
  }, [api]);

  // Mở app (một lần): có refresh token → client tự refresh khi GET /me trả 401
  const booted = React.useRef(false);
  React.useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    let alive = true;
    void (async () => {
      if (!(await store.hasSession())) {
        if (alive) setStatus('signedOut');
        return;
      }
      try {
        await loadMe();
      } catch {
        if (alive) setStatus('signedOut');
      }
    })();
    return () => {
      alive = false;
    };
  }, [store, loadMe]);

  // Có mạng / về foreground → gửi hàng đợi
  React.useEffect(() => {
    if (status !== 'signedIn') return;
    const flush = () => void queue.flush().then(refreshPending);
    const offNet = NetInfo.addEventListener((s) => {
      if (s.isConnected) flush();
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') flush();
    });
    flush();
    return () => {
      offNet();
      sub.remove();
    };
  }, [status, queue, refreshPending]);

  // Đã đăng nhập + máy đã cho phép thông báo → đăng ký lại token (không hỏi quyền ở đây – nút trong Tài khoản mới hỏi)
  React.useEffect(() => {
    if (status !== 'signedIn') return;
    void registerPush(pushApi, { ask: false, locale });
  }, [status, pushApi, locale]);

  const login = React.useCallback(
    async (email: string, password: string) => {
      const body = unwrap(await api.POST('/auth/login', { body: { email, password } })) as unknown as {
        access_token: string;
        refresh_token?: string;
        expires_in?: number;
      };
      await store.setTokens(body);
      setDeletionNotice(null);
      await loadMe();
    },
    [api, store, loadMe],
  );

  // v1.2 – R4: xoá tài khoản – push trước (phiên còn hiệu lực), DELETE /me thu hồi mọi phiên, rồi xoá token trên máy
  const deleteAccount = React.useCallback(async () => {
    const { dueAt } = await deleteAccountFlow({
      unregisterPush: () => unregisterPush(pushApi),
      requestDeletion: async () => {
        const r = await api.DELETE('/me');
        return { status: r.response.status, body: r.data ?? r.error ?? null };
      },
      clearSession: async () => {
        await store.setTokens(null);
        queryClient.clear();
      },
    });
    setDeletionNotice(dueAt ?? '');
    setUser(null);
    setStatus('signedOut');
  }, [api, store, pushApi]);

  const logout = React.useCallback(async () => {
    // Đợt 6: thiết bị không nhận thông báo của tài khoản đã đăng xuất
    await unregisterPush(pushApi);
    const refresh_token = (await store.getRefreshToken()) ?? undefined;
    await api.POST('/auth/logout', { body: { refresh_token } as never }).catch(() => undefined);
    await store.setTokens(null);
    queryClient.clear();
    setUser(null);
    setStatus('signedOut');
  }, [api, store, pushApi]);

  const value: SessionValue = {
    status,
    user,
    api,
    locale,
    program,
    setProgram,
    setLocale,
    login,
    logout,
    queue,
    pending,
    refreshPending,
    enablePush,
    deleteAccount,
    deletionNotice,
  };
  return (
    <SessionContext.Provider value={value}>
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale={locale} messages={messages[locale]} timeZone="Asia/Ho_Chi_Minh" onError={() => undefined}>
          {children}
        </IntlProvider>
      </QueryClientProvider>
    </SessionContext.Provider>
  );
}
