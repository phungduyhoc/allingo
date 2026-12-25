import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import { messages } from '@allingo/i18n';
import { ApiError } from '@allingo/api-client';
import { b2bErrorKey } from './b2b-errors';

/** Mọi `details.reason` mà module b2b của API trả (apps/api/src/modules/b2b) + mã lỗi credit đều có thông điệp vi/en */
const API_REASONS = ['seats_exhausted', 'last_org_admin', 'org_role_required', 'not_class_teacher', 'teacher_not_member', 'org_limit', 'guest_not_allowed', 'invite_email_mismatch', 'invite_expired', 'invite_used', 'invalid_ref', 'invalid_range', 'insufficient_credits'];

describe('Đợt 3 – lỗi B2B', () => {
  it('ưu tiên details.reason, rồi mã lỗi; lỗi không phải ApiError → null', () => {
    expect(b2bErrorKey(new ApiError(409, { error: { code: 'conflict', message: 'x', details: { reason: 'seats_exhausted' } } }))).toBe('seats_exhausted');
    expect(b2bErrorKey(new ApiError(402, { error: { code: 'insufficient_credits', message: 'x', details: { required: 5, balance: 1 } } }))).toBe('insufficient_credits');
    expect(b2bErrorKey(new Error('x'))).toBeNull();
  });

  it('mọi lý do lỗi của API có bản dịch vi/en', () => {
    for (const locale of ['vi', 'en'] as const) {
      const t = createTranslator({ locale, messages: messages[locale], namespace: 'b2b' });
      // Khoá động (lý do từ API) – kiểm tồn tại lúc chạy, không phải khoá tĩnh của kiểu messages
      for (const r of [...API_REASONS, 'generic']) expect(t.has(`errors.${r}` as never), `${locale}:${r}`).toBe(true);
    }
  });
});
