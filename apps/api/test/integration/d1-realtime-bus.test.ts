import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ENV, type Env } from '../../src/config/env.js';
import { RedisService } from '../../src/shared/cache/redis.module.js';
import { REALTIME_CHANNEL, RealtimeGateway } from '../../src/shared/realtime/realtime.gateway.js';
import { bootTestApp } from './setup.js';

type Emitted = { room: string; event: string; payload: unknown };

/**
 * Đợt 1 (S177/S193, ADR-0043): emitToUser đi qua Redis pub/sub → process API (có Socket.IO server) giao tới room user:<id>;
 * worker (không có server WS) chỉ publish – sự kiện chấm bài/lộ trình từ job ở worker vẫn tới client.
 */
describe('Đợt 1 – bus realtime qua Redis (integration)', () => {
  let app: NestFastifyApplication;
  let gateway: RealtimeGateway;
  const emitted: Emitted[] = [];
  let realServer: RealtimeGateway['server'];

  const waitFor = async (pred: () => boolean) => {
    for (let i = 0; i < 50 && !pred(); i++) await new Promise((r) => setTimeout(r, 50));
    return pred();
  };

  beforeAll(async () => {
    app = await bootTestApp();
    gateway = app.get(RealtimeGateway);
    realServer = gateway.server;
    // Server Socket.IO giả: ghi lại sự kiện giao tới room
    gateway.server = { to: (room: string) => ({ emit: (event: string, payload: unknown) => emitted.push({ room, event, payload }) }) } as unknown as RealtimeGateway['server'];
    // Chờ subscriber của bus sẵn sàng (publish thử tới khi nhận lại)
    const redis = app.get(RedisService);
    const channel = `${app.get<Env>(ENV).QUEUE_PREFIX}:${REALTIME_CHANNEL}`;
    await waitFor(() => {
      void redis.safe((r) => r.publish(channel, JSON.stringify({ u: 'warmup', e: 'warmup', p: {} })));
      return emitted.some((x) => x.event === 'warmup');
    });
  }, 180_000);

  afterAll(async () => {
    if (gateway) gateway.server = realServer;
    await app?.close();
  });

  it('emitToUser → Redis → giao tới room của người dùng đúng MỘT lần', async () => {
    gateway.emitToUser('user-a', 'plan.updated', { reason: 'task_done' });
    expect(await waitFor(() => emitted.some((x) => x.event === 'plan.updated'))).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    expect(emitted.filter((x) => x.event === 'plan.updated')).toEqual([{ room: 'user:user-a', event: 'plan.updated', payload: { reason: 'task_done' } }]);
  });

  it('tin từ worker (publish trực tiếp, không qua server WS) tới client; tin hỏng bị bỏ qua', async () => {
    const redis = app.get(RedisService);
    const channel = `${app.get<Env>(ENV).QUEUE_PREFIX}:${REALTIME_CHANNEL}`;
    await redis.client.publish(channel, 'not json');
    await redis.client.publish(channel, JSON.stringify({ u: 'user-b', e: 'submission.graded', p: { submission_id: 's1', status: 'graded' } }));
    expect(await waitFor(() => emitted.some((x) => x.event === 'submission.graded'))).toBe(true);
    expect(emitted.find((x) => x.event === 'submission.graded')).toEqual({ room: 'user:user-b', event: 'submission.graded', payload: { submission_id: 's1', status: 'graded' } });
  });
});
