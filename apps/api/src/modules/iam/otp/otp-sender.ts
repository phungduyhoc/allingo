import { randomUUID } from 'node:crypto';
import type { OtpChannel } from '@allingo/schemas';
import { OtpDeliveryFailed } from '../../../shared/http/errors.js';
import type { EsmsClient } from '../../../shared/notify/esms.client.js';
import type { MailerService } from '../../../shared/notify/mailer.service.js';
import { ProviderDeliveryError, renderTemplate } from '../../../shared/notify/provider-http.js';
import type { ZaloZnsClient } from '../../../shared/notify/zalo-zns.client.js';
import { getLogger } from '../../../shared/telemetry/logger.js';

export interface OtpSendInput {
  channel: OtpChannel;
  /** email hoặc số điện thoại (không log) */
  target: string;
  code: string;
  ttlSeconds: number;
  locale: 'vi' | 'en';
}

/** Kênh thực gửi (có thể khác kênh yêu cầu khi Zalo → SMS dự phòng) */
export interface OtpSendResult {
  channel: OtpChannel;
}

export interface OtpSender {
  send(input: OtpSendInput): Promise<OtpSendResult | void>;
}

/** Giữ trong bộ nhớ – test đọc lại mã */
export class MemoryOtpSender implements OtpSender {
  readonly sent: OtpSendInput[] = [];
  async send(input: OtpSendInput): Promise<void> {
    this.sent.push(input);
  }
  last(target: string): OtpSendInput | undefined {
    return [...this.sent].reverse().find((s) => s.target === target);
  }
}

/** Dev: in mã ra log (chỉ 2 số cuối của định danh) */
export class ConsoleOtpSender implements OtpSender {
  private readonly logger = getLogger({ component: 'otp.console' });
  async send(input: OtpSendInput): Promise<void> {
    this.logger.info({ channel: input.channel, target_tail: input.target.slice(-2), code: input.code }, 'OTP (dev console sender)');
  }
}

/** Email qua SMTP (Mailpit ở dev) */
export class EmailOtpSender implements OtpSender {
  constructor(private readonly mailer: MailerService) {}
  async send(input: OtpSendInput): Promise<void> {
    const minutes = Math.round(input.ttlSeconds / 60);
    const subject = input.locale === 'en' ? `${input.code} is your Allingo verification code` : `${input.code} là mã xác minh Allingo của bạn`;
    const text =
      input.locale === 'en'
        ? `Your Allingo verification code is ${input.code}. It expires in ${minutes} minutes. If you did not request it, ignore this email.`
        : `Mã xác minh Allingo của bạn là ${input.code}. Mã hết hạn sau ${minutes} phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`;
    await this.mailer.send({ to: input.target, subject, text, html: `<p>${text.replace(input.code, `<strong style="font-size:20px">${input.code}</strong>`)}</p>` });
  }
}

/** SMS brandname qua eSMS (Đợt 6): nội dung theo mẫu đã đăng ký với nhà mạng (`{code}`, `{minutes}`), không dấu */
export class EsmsSmsSender implements OtpSender {
  private readonly logger = getLogger({ component: 'otp.esms' });
  constructor(
    private readonly client: EsmsClient,
    private readonly template: string,
  ) {}
  async send(input: OtpSendInput): Promise<OtpSendResult> {
    const content = renderTemplate(this.template, { code: input.code, minutes: Math.round(input.ttlSeconds / 60) });
    const r = await this.client.send(input.target, content, randomUUID());
    this.logger.info({ sms_id: r.smsId }, 'otp sms sent');
    return { channel: 'sms' };
  }
}

/** Zalo ZNS theo mẫu OTP đã duyệt (Đợt 6): tham số mẫu `ZALO_ZNS_OTP_PARAM` = mã */
export class ZaloZnsSender implements OtpSender {
  private readonly logger = getLogger({ component: 'otp.zns' });
  constructor(
    private readonly client: ZaloZnsClient,
    private readonly templateId: string,
    private readonly param: string,
  ) {}
  async send(input: OtpSendInput): Promise<OtpSendResult> {
    const r = await this.client.sendTemplate(input.target, this.templateId, { [this.param]: input.code }, randomUUID());
    this.logger.info({ msg_id: r.msgId }, 'otp zns sent');
    return { channel: 'zalo' };
  }
}

/** Kênh chưa cấu hình (staging/production) → 503 `otp_delivery_failed`, không gửi */
export class UnconfiguredOtpSender implements OtpSender {
  constructor(private readonly channel: OtpChannel) {}
  async send(): Promise<OtpSendResult> {
    throw new OtpDeliveryFailed(this.channel, 'not_configured');
  }
}

/**
 * Zalo lỗi (người nhận không dùng Zalo, hết quota ZNS, mẫu bị khoá, token…) → gửi lại qua SMS nếu có (A383).
 * Kết quả trả kênh thực gửi để client báo đúng "đã gửi qua SMS".
 */
export class FallbackOtpSender implements OtpSender {
  private readonly logger = getLogger({ component: 'otp.fallback' });
  constructor(
    private readonly primary: OtpSender,
    private readonly fallback: OtpSender,
  ) {}
  async send(input: OtpSendInput): Promise<OtpSendResult | void> {
    try {
      return await this.primary.send(input);
    } catch (err) {
      this.logger.warn({ channel: input.channel, code: deliveryCode(err) }, 'otp primary channel failed → fallback');
      return this.fallback.send({ ...input, channel: 'sms' });
    }
  }
}

/** Mã lỗi phân loại (không chứa dữ liệu người dùng) cho log */
export function deliveryCode(err: unknown): string {
  if (err instanceof ProviderDeliveryError) return `${err.provider}:${err.code}`;
  if (err instanceof OtpDeliveryFailed) return 'otp:not_configured';
  return (err as Error)?.name ?? 'error';
}
