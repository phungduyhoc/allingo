import type { TokenStore } from '@allingo/api-client';

/** Kho khoá–giá trị an toàn (expo-secure-store: Keychain iOS / Keystore Android); test dùng bản giả */
export interface SecureKV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

export const REFRESH_KEY = 'allingo.refresh_token';

/**
 * Token mobile (ADR-0018, API `X-Client: mobile`): access token 15 phút chỉ trong bộ nhớ; refresh token (xoay vòng) trong kho an toàn
 * của hệ điều hành – không AsyncStorage, không log. `setTokens(null)` = đăng xuất (xoá cả hai).
 */
export class MobileTokenStore implements TokenStore {
  private access: string | null = null;
  private refresh: string | null | undefined = undefined;

  constructor(private readonly kv: SecureKV) {}

  getAccessToken(): string | null {
    return this.access;
  }

  async getRefreshToken(): Promise<string | null> {
    if (this.refresh === undefined) this.refresh = await this.kv.get(REFRESH_KEY);
    return this.refresh;
  }

  async setTokens(tokens: { access_token: string; refresh_token?: string; expires_in?: number } | null): Promise<void> {
    if (!tokens) {
      this.access = null;
      this.refresh = null;
      await this.kv.del(REFRESH_KEY);
      return;
    }
    this.access = tokens.access_token;
    if (tokens.refresh_token) {
      this.refresh = tokens.refresh_token;
      await this.kv.set(REFRESH_KEY, tokens.refresh_token);
    }
  }

  /** Có phiên đã lưu (mở app lại → thử refresh) */
  async hasSession(): Promise<boolean> {
    return !!(await this.getRefreshToken());
  }
}
