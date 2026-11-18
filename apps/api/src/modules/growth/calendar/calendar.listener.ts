import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DOMAIN_EVENTS } from '@allingo/schemas';
import type { OutboxEvent } from '../../../shared/events/outbox.service.js';
import { getLogger } from '../../../shared/telemetry/logger.js';
import { CalendarIntegrationService } from './calendar.service.js';

/**
 * Đợt 5 – lộ trình đổi (sinh/sinh lại, áp dụng điều chỉnh, hoàn thành nhiệm vụ) → đồng bộ lại Google Calendar (job trễ 30 giây,
 * gom theo mốc). Chỉ người dùng đã kết nối; lỗi không ảnh hưởng consumer outbox khác.
 */
@Injectable()
export class CalendarPlanListener {
  private readonly logger = getLogger({ component: 'growth.calendar.listener' });

  constructor(private readonly calendar: CalendarIntegrationService) {}

  private async handle(ev: OutboxEvent<{ user_id?: string }>): Promise<void> {
    await this.calendar
      .onPlanChanged(ev.payload?.user_id)
      .catch((err: Error) =>
        this.logger.warn({ err: err.message.slice(0, 200), event: ev.event_type }, 'calendar sync scheduling failed'),
      );
  }

  @OnEvent(`outbox.${DOMAIN_EVENTS.PLAN_GENERATED}`)
  async onPlanGenerated(ev: OutboxEvent<{ user_id?: string }>): Promise<void> {
    await this.handle(ev);
  }

  @OnEvent(`outbox.${DOMAIN_EVENTS.PLAN_ADJUSTED}`)
  async onPlanAdjusted(ev: OutboxEvent<{ user_id?: string }>): Promise<void> {
    await this.handle(ev);
  }

  @OnEvent(`outbox.${DOMAIN_EVENTS.PLAN_TASK_COMPLETED}`)
  async onTaskCompleted(ev: OutboxEvent<{ user_id?: string }>): Promise<void> {
    await this.handle(ev);
  }
}
