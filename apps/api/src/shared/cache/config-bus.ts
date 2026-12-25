import { Global, Inject, Injectable, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { ENV, type Env } from '../../config/env.js';
import { getLogger } from '../telemetry/logger.js';
import { RedisService } from './redis.module.js';

/** Chủ đề cấu hình có cache trong process (thêm chủ đề = thêm vào đây) */
export const CONFIG_TOPICS = ['billing.quotas', 'ai.model_routes'] as const;
export type ConfigTopic = (typeof CONFIG_TOPICS)[number];

const CHANNEL = 'cfg:invalidate';

/**
 * Đợt 1 – bus xoá cache cấu hình giữa các replica (API/worker): admin đổi `billing.quotas` / `ai.model_routes.credits_cost`
 * (PUT /admin/plans) → `publish(topic)` → mọi process gọi handler đã đăng ký (QuotaService.invalidateLimits,
 * TaskRegistry.invalidate) – hiệu lực < 1 s. Redis/pub-sub mất → handler vẫn chạy trong process hiện tại; replica khác tự
 * tải lại sau TTL cache 60 s (cùng mô hình `ff:invalidate` của FeatureFlagService).
 */
@Injectable()
export class ConfigBus implements OnModuleInit, OnModuleDestroy {
  private readonly logger = getLogger({ component: 'config-bus' });
  private readonly handlers = new Map<ConfigTopic, Set<() => void>>();
  private sub: Redis | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly redis: RedisService,
  ) {}

  private get channel(): string {
    return `${this.env.QUEUE_PREFIX}:${CHANNEL}`;
  }

  onModuleInit(): void {
    try {
      this.sub = this.redis.client.duplicate({ lazyConnect: true, enableOfflineQueue: true, maxRetriesPerRequest: null });
      this.sub.on('error', () => undefined);
      this.sub.on('message', (_ch: string, topic: string) => this.fire(topic as ConfigTopic));
      void this.sub
        .connect()
        .then(() => this.sub?.subscribe(this.channel))
        .catch((err: Error) => this.logger.warn({ err: err.message }, 'config invalidation subscriber unavailable (TTL fallback)'));
    } catch (err) {
      this.logger.warn({ err: (err as Error).message }, 'config subscriber init failed');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.sub?.quit().catch(() => undefined);
  }

  /** Đăng ký handler xoá cache; trả hàm huỷ đăng ký */
  on(topic: ConfigTopic, handler: () => void): () => void {
    const set = this.handlers.get(topic) ?? new Set<() => void>();
    set.add(handler);
    this.handlers.set(topic, set);
    return () => set.delete(handler);
  }

  /** Xoá cache trong process ngay + báo replica khác (pub/sub). Gọi SAU commit. */
  async publish(topic: ConfigTopic): Promise<void> {
    this.fire(topic);
    await this.redis.safe((r) => r.publish(this.channel, topic));
  }

  private fire(topic: ConfigTopic): void {
    for (const h of this.handlers.get(topic) ?? []) {
      try {
        h();
      } catch (err) {
        this.logger.warn({ err: (err as Error).message, topic }, 'config invalidation handler failed');
      }
    }
  }
}

/** Toàn cục (như RedisModule) – billing/ai-gateway đăng ký handler, admin phát */
@Global()
@Module({ providers: [ConfigBus], exports: [ConfigBus] })
export class ConfigBusModule {}
