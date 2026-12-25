import { describe, expect, it } from 'vitest';
import { b2bBuyerSchema, b2bQuoteAcceptSchema, b2bQuoteCreateSchema, b2bQuoteTotals, b2bTransferContent, defaultB2BDiscountPct, type B2BQuote } from '@allingo/schemas';
import type { Env } from '../../src/config/env.js';
import { B2BQuotesService } from '../../src/modules/billing/b2b-quotes.service.js';
import { isStructurallyValidPdf } from '../../src/modules/billing/index.js';

describe('Đợt 6 – giá báo giá ghế B2B', () => {
  it('chiết khấu mặc định theo bậc ghế + kỳ ≥ 12 tháng, trần 30 %', () => {
    expect(defaultB2BDiscountPct(10, 1)).toBe(0);
    expect(defaultB2BDiscountPct(49, 11)).toBe(0);
    expect(defaultB2BDiscountPct(50, 1)).toBe(10);
    expect(defaultB2BDiscountPct(199, 12)).toBe(15);
    expect(defaultB2BDiscountPct(200, 6)).toBe(15);
    expect(defaultB2BDiscountPct(5000, 36)).toBe(20);
    expect(defaultB2BDiscountPct(10, 12)).toBe(5);
  });

  it('tổng = ghế × tháng × đơn giá − chiết khấu làm tròn đồng; nội dung chuyển khoản không ký tự đặc biệt', () => {
    expect(b2bQuoteTotals({ seats: 60, months: 12, unitPrice: 99_000, discountPct: 15 })).toEqual({ subtotal: 71_280_000, discount: 10_692_000, total: 60_588_000 });
    expect(b2bQuoteTotals({ seats: 3, months: 1, unitPrice: 99_999, discountPct: 12.5 })).toEqual({ subtotal: 299_997, discount: 37_500, total: 262_497 });
    expect(b2bTransferContent('Q261118-A1B2C3')).toBe('ALLINGO Q261118A1B2C3');
  });

  it('MST 10 số hoặc 10-3; chấp thuận bắt buộc accept_terms = true; tạo báo giá giới hạn ghế/tháng', () => {
    const buyer = { company: 'Công ty A', tax_code: '0312345678', address: '1 Lê Lợi, Q1', email: 'kt@a.example' };
    expect(b2bBuyerSchema.safeParse(buyer).success).toBe(true);
    expect(b2bBuyerSchema.safeParse({ ...buyer, tax_code: '0312345678-001' }).success).toBe(true);
    expect(b2bBuyerSchema.safeParse({ ...buyer, tax_code: '031234567' }).success).toBe(false);
    expect(b2bBuyerSchema.safeParse({ ...buyer, tax_code: '0312345678-01' }).success).toBe(false);
    expect(b2bQuoteAcceptSchema.safeParse({ buyer, accept_terms: false, terms_version: '2026-11' }).success).toBe(false);
    expect(b2bQuoteCreateSchema.safeParse({ seats: 0, months: 12 }).success).toBe(false);
    expect(b2bQuoteCreateSchema.safeParse({ seats: 10, months: 37 }).success).toBe(false);
    expect(b2bQuoteCreateSchema.parse({ seats: 10, months: 12 })).toMatchObject({ valid_days: 14, send: false });
  });

  it('PDF báo giá/xác nhận hợp đồng hợp lệ, không dấu, có MST và hướng dẫn chuyển khoản', () => {
    const env = { B2B_TERMS_VERSION: '2026-11', EINVOICE_SELLER_NAME: 'CÔNG TY TNHH ALLINGO', EINVOICE_SELLER_TAX_CODE: '0109999999', EINVOICE_VAT_RATE: 'KCT' } as unknown as Env;
    const svc = new B2BQuotesService(env, { now: () => Date.now() }, {} as never, {} as never, {} as never, {} as never, {} as never);
    const d: B2BQuote = {
      id: '00000000-0000-4000-8000-000000000001', org_id: '00000000-0000-4000-8000-000000000002', org_name: 'Trung tâm Ánh Dương', number: 'Q261118-ABCDEF', status: 'accepted', seats: 60, months: 12, unit_price: 99_000, discount_pct: 15,
      subtotal: 71_280_000, discount: 10_692_000, total: 60_588_000, currency: 'VND', valid_until: '2026-12-02T00:00:00.000Z', notes: 'Ưu đãi', is_renewal: false, terms_version: '2026-11', terms_version_current: '2026-11',
      buyer: { company: 'Công ty Ánh Dương', tax_code: '0312345678', address: '1 Lê Lợi', email: 'kt@ad.example' }, accepted_at: '2026-11-18T03:00:00.000Z', accepted_by_name: 'Nguyễn Văn A', sent_at: null, paid_at: null,
      order: { id: '00000000-0000-4000-8000-000000000003', status: 'pending', total: 60_588_000, expires_at: null },
      payment: { bank_name: 'Ngân hàng Thử', account_no: '123456789', account_name: 'CONG TY TNHH ALLINGO', transfer_content: 'ALLINGO Q261118ABCDEF', amount: 60_588_000 }, created_at: '2026-11-18T02:00:00.000Z',
    };
    const pdf = svc.pdf(d);
    expect(isStructurallyValidPdf(pdf)).toBe(true);
    const text = pdf.toString('latin1');
    expect(text).toContain('XAC NHAN HOP DONG');
    expect(text).toContain('Trung tam Anh Duong');
    expect(text).toContain('MST 0312345678');
    expect(text).toContain('ALLINGO Q261118ABCDEF');
    expect(text).toContain('60,588,000 VND');
    // Chữ có dấu đã bỏ dấu (font chuẩn của PDF tối giản không có glyph tiếng Việt)
    for (const s of ['Uu dai', 'Nguyen Van A', 'Ngan hang Thu', 'Cong ty Anh Duong', 'CONG TY TNHH ALLINGO']) expect(text).toContain(s);
  });
});
