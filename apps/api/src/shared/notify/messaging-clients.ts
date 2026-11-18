import type { Db } from '@allingo/db';
import type { Env } from '../../config/env.js';
import { SecretBox } from '../crypto/secret-box.js';
import { EsmsClient } from './esms.client.js';
import { defaultProviderFetch, type ProviderFetch } from './provider-http.js';
import { DbZaloOaTokenStore, StaticZaloOaToken, type ZaloOaTokenSource } from './zalo-oa-token.store.js';
import { ZaloZnsClient } from './zalo-zns.client.js';

/** Dựng client eSMS từ env (OTP + `ops:check` dùng chung) */
export function esmsFromEnv(env: Env, http: ProviderFetch = defaultProviderFetch): EsmsClient {
  return new EsmsClient(
    {
      apiUrl: env.ESMS_API_URL,
      apiKey: env.ESMS_API_KEY || undefined,
      secretKey: env.ESMS_SECRET_KEY || undefined,
      brandname: env.ESMS_BRANDNAME || undefined,
      smsType: env.ESMS_SMS_TYPE,
      sandbox: env.ESMS_SANDBOX,
      timeoutMs: env.OTP_PROVIDER_TIMEOUT_MS,
    },
    http,
  );
}

/** Có đủ cấu hình để gửi ZNS: mẫu OTP + (token cố định hoặc app id/secret để tự làm mới) */
export function zaloZnsConfigured(env: Env): boolean {
  return !!env.ZALO_ZNS_OTP_TEMPLATE_ID && (!!env.ZALO_ZNS_ACCESS_TOKEN || (!!env.ZALO_APP_ID && !!env.ZALO_APP_SECRET));
}

/** Nguồn token: app id/secret + DB → tự làm mới (ưu tiên); chỉ có access token cố định → dùng nguyên */
export function zaloTokenSourceFromEnv(env: Env, db: Db | undefined, http: ProviderFetch = defaultProviderFetch): ZaloOaTokenSource | null {
  if (env.ZALO_APP_ID && env.ZALO_APP_SECRET && db) {
    const box = new SecretBox(env.INTEGRATION_ENCRYPTION_KEY || `${env.AUTH_SECRET}:integrations-v1`);
    return new DbZaloOaTokenStore(
      db,
      box,
      { appId: env.ZALO_APP_ID, appSecret: env.ZALO_APP_SECRET, oauthUrl: env.ZALO_OAUTH_URL, bootstrapRefreshToken: env.ZALO_ZNS_REFRESH_TOKEN || undefined, timeoutMs: env.OTP_PROVIDER_TIMEOUT_MS },
      http,
    );
  }
  return env.ZALO_ZNS_ACCESS_TOKEN ? new StaticZaloOaToken(env.ZALO_ZNS_ACCESS_TOKEN) : null;
}

export function zaloZnsFromEnv(env: Env, tokens: ZaloOaTokenSource, http: ProviderFetch = defaultProviderFetch): ZaloZnsClient {
  return new ZaloZnsClient({ apiUrl: env.ZALO_ZNS_API_URL, mode: env.ZALO_ZNS_MODE, timeoutMs: env.OTP_PROVIDER_TIMEOUT_MS }, tokens, http);
}
