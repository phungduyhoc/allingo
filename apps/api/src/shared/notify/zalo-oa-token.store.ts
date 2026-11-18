import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { schema, type Db } from '@allingo/db';
import type { SecretBox } from '../crypto/secret-box.js';
import { getLogger } from '../telemetry/logger.js';
import { defaultProviderFetch, ProviderDeliveryError, readJson, scalarText, type ProviderFetch } from './provider-http.js';

const { opsProviderTokens } = schema;
const PROVIDER = 'zalo_oa';
/** Làm mới sớm 5 phút trước khi access token hết hạn */
const SKEW_MS = 5 * 60_000;
/** Refresh token Zalo OA sống 3 tháng và chỉ dùng được một lần (mỗi lần làm mới trả refresh token mới) */
const REFRESH_TTL_MS = 90 * 24 * 3600_000;
/** Cache trong process – tránh đọc DB mỗi lần gửi OTP */
const CACHE_MS = 60_000;

/** Nguồn access token Zalo OA cho ZNS */
export interface ZaloOaTokenSource {
  readonly kind: 'static' | 'db';
  get(): Promise<string>;
  /** Zalo báo token không hợp lệ → buộc làm mới ở lần gọi sau */
  invalidate(): Promise<void>;
}

/** Token cố định từ ZALO_ZNS_ACCESS_TOKEN (thử nhanh – hết hạn sau ~25 giờ, không tự làm mới) */
export class StaticZaloOaToken implements ZaloOaTokenSource {
  readonly kind = 'static' as const;
  constructor(private readonly token: string) {}
  async get(): Promise<string> {
    return this.token;
  }
  async invalidate(): Promise<void> {
    /* không làm mới được */
  }
}

export interface ZaloOauthConfig {
  appId: string;
  appSecret: string;
  /** https://oauth.zaloapp.com/v4/oa/access_token */
  oauthUrl: string;
  /** Refresh token ban đầu (Key Vault). Đổi giá trị = vận hành cấp lại → dùng thay token đã xoay trong DB */
  bootstrapRefreshToken?: string;
  timeoutMs: number;
}

interface StoredSecret {
  access_token: string;
  refresh_token: string;
}

/**
 * Token Zalo OA lưu ở `ops.provider_tokens` (Đợt 6, A382), mã hoá SecretBox. Refresh token dùng một lần nên lần làm mới
 * phải tuần tự giữa các replica: transaction + `pg_advisory_xact_lock`; replica chờ khoá thấy token mới thì dùng luôn.
 * Không lưu ở Redis vì Azure Cache Basic không bền (mất refresh token = phải cấp lại thủ công).
 */
export class DbZaloOaTokenStore implements ZaloOaTokenSource {
  readonly kind = 'db' as const;
  private readonly logger = getLogger({ component: 'notify.zalo_oa_token' });
  private cache: { token: string; until: number; rotatedAt: Date } | null = null;

  constructor(
    private readonly db: Db,
    private readonly box: SecretBox,
    private readonly cfg: ZaloOauthConfig,
    private readonly http: ProviderFetch = defaultProviderFetch,
    private readonly now: () => number = Date.now,
  ) {}

  private bootstrapHash(): string | null {
    return this.cfg.bootstrapRefreshToken ? createHash('sha256').update(this.cfg.bootstrapRefreshToken).digest('hex') : null;
  }

  /** Vận hành đặt refresh token mới vào env (khác token đã ghi nhận) → ưu tiên token đó */
  private reseeded(row: { bootstrapHash: string | null }): boolean {
    const h = this.bootstrapHash();
    return h !== null && row.bootstrapHash !== h;
  }

  private decode(enc: string): StoredSecret {
    return JSON.parse(this.box.decryptText(enc)) as StoredSecret;
  }

  async get(): Promise<string> {
    if (this.cache && this.cache.until > this.now()) return this.cache.token;
    const [row] = await this.db.select().from(opsProviderTokens).where(eq(opsProviderTokens.provider, PROVIDER));
    if (row && !this.reseeded(row) && row.accessExpiresAt.getTime() - SKEW_MS > this.now()) {
      const s = this.decode(row.secretEnc);
      if (s.access_token) return this.remember(s.access_token, row.accessExpiresAt, row.rotatedAt);
    }
    return this.refresh();
  }

  private remember(token: string, accessExpiresAt: Date, rotatedAt: Date): string {
    this.cache = { token, until: Math.min(this.now() + CACHE_MS, accessExpiresAt.getTime() - SKEW_MS), rotatedAt };
    return token;
  }

  async refresh(): Promise<string> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ops.provider_tokens:zalo_oa'))`);
      const [row] = await tx.select().from(opsProviderTokens).where(eq(opsProviderTokens.provider, PROVIDER));
      if (row && !this.reseeded(row) && row.accessExpiresAt.getTime() - SKEW_MS > this.now()) {
        const s = this.decode(row.secretEnc);
        if (s.access_token) return this.remember(s.access_token, row.accessExpiresAt, row.rotatedAt);
      }
      const refreshToken = row && !this.reseeded(row) ? this.decode(row.secretEnc).refresh_token : this.cfg.bootstrapRefreshToken;
      if (!refreshToken) throw new ProviderDeliveryError('zalo_oauth', 'no_refresh_token', 'Zalo OA refresh token missing');
      const fresh = await this.callRefresh(refreshToken);
      const now = this.now();
      const values = {
        secretEnc: this.box.encrypt(JSON.stringify({ access_token: fresh.accessToken, refresh_token: fresh.refreshToken } satisfies StoredSecret)),
        accessExpiresAt: new Date(now + fresh.expiresInSec * 1000),
        refreshExpiresAt: new Date(now + REFRESH_TTL_MS),
        bootstrapHash: this.bootstrapHash() ?? row?.bootstrapHash ?? null,
        rotatedAt: new Date(now),
      };
      await tx
        .insert(opsProviderTokens)
        .values({ provider: PROVIDER, ...values })
        .onConflictDoUpdate({ target: opsProviderTokens.provider, set: values });
      this.logger.info({ expires_in_sec: fresh.expiresInSec }, 'zalo oa token refreshed');
      return this.remember(fresh.accessToken, values.accessExpiresAt, values.rotatedAt);
    });
  }

  async invalidate(): Promise<void> {
    const rotatedAt = this.cache?.rotatedAt;
    this.cache = null;
    if (!rotatedAt) return;
    // Chỉ huỷ đúng token đã dùng – replica khác vừa làm mới thì giữ token mới
    await this.db
      .update(opsProviderTokens)
      .set({ accessExpiresAt: new Date(0) })
      .where(and(eq(opsProviderTokens.provider, PROVIDER), eq(opsProviderTokens.rotatedAt, rotatedAt)));
  }

  /** Cho `ops:check`: trạng thái lưu trữ, không giải mã */
  async status(): Promise<{ stored: boolean; accessExpiresAt: Date | null; refreshExpiresAt: Date | null; reseeded: boolean }> {
    const [row] = await this.db.select().from(opsProviderTokens).where(eq(opsProviderTokens.provider, PROVIDER));
    return { stored: !!row, accessExpiresAt: row?.accessExpiresAt ?? null, refreshExpiresAt: row?.refreshExpiresAt ?? null, reseeded: row ? this.reseeded(row) : false };
  }

  private async callRefresh(refreshToken: string): Promise<{ accessToken: string; refreshToken: string; expiresInSec: number }> {
    const res = await this.http(this.cfg.oauthUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', secret_key: this.cfg.appSecret },
      body: new URLSearchParams({ refresh_token: refreshToken, app_id: this.cfg.appId, grant_type: 'refresh_token' }).toString(),
      timeoutMs: this.cfg.timeoutMs,
    });
    if (res.status >= 500) throw new ProviderDeliveryError('zalo_oauth', `upstream_${res.status}`, 'Zalo OAuth upstream error');
    const r = await readJson(res);
    const access = typeof r.access_token === 'string' ? r.access_token : '';
    const refresh = typeof r.refresh_token === 'string' ? r.refresh_token : '';
    if (!access || !refresh) {
      const code = scalarText(r.error) || String(res.status);
      throw new ProviderDeliveryError('zalo_oauth', `refresh_failed:${code}`, 'Zalo OA token refresh failed');
    }
    const expires = Number(r.expires_in);
    return { accessToken: access, refreshToken: refresh, expiresInSec: Number.isFinite(expires) && expires > 0 ? expires : 3600 };
  }
}
