import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DOMAIN_EVENTS } from '@allingo/schemas';
import type { OutboxEvent } from '../../shared/events/outbox.service.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { B2BQuotesService } from './b2b-quotes.service.js';

/**
 * Đợt 6 (S204): đơn của báo giá B2B đã thanh toán (cổng hoặc chuyển khoản) → ghế của tổ chức. Nghe cả sự kiện cục bộ (ngay sau
 * commit) và outbox (bảo đảm khi process chết giữa chừng); `fulfillPaidOrder` idempotent theo trạng thái báo giá.
 */
@Injectable()
export class B2BQuotesListener {
  private readonly logger = getLogger({ component: 'billing.b2b_quotes' });
  constructor(private readonly quotes: B2BQuotesService) {}

  @OnEvent(`local.${DOMAIN_EVENTS.ORDER_PAID}`)
  onPaidLocal(p: { order_id?: string; plan_kind?: string }): Promise<void> {
    return this.handle(p);
  }

  @OnEvent(`outbox.${DOMAIN_EVENTS.ORDER_PAID}`)
  async onPaidOutbox(ev: OutboxEvent<{ order_id?: string; plan_kind?: string }>): Promise<void> {
    // Outbox: lỗi phải ném lại để relay thử lại (ADR-0036)
    if (ev?.payload?.plan_kind !== 'b2b_seat' || !ev.payload.order_id) return;
    await this.quotes.fulfillPaidOrder(ev.payload.order_id);
  }

  private async handle(p: { order_id?: string; plan_kind?: string }): Promise<void> {
    if (p?.plan_kind !== 'b2b_seat' || !p.order_id) return;
    try {
      await this.quotes.fulfillPaidOrder(p.order_id);
    } catch (err) {
      this.logger.warn({ order_id: p.order_id, err: (err as Error).message.slice(0, 200) }, 'b2b quote fulfillment failed (outbox will retry)');
    }
  }
}
