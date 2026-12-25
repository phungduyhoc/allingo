import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { DbService } from '../../src/shared/db/db.module.js';
import { MailerService } from '../../src/shared/notify/mailer.service.js';
import { OutboxService } from '../../src/shared/events/outbox.service.js';
import { B2BQuotesService } from '../../src/modules/billing/index.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Allingo@2026';
const TERMS = process.env.B2B_TERMS_VERSION ?? '2026-11';
const BUYER = { company: 'Công ty TNHH Trường Ngoại ngữ Sao Mai (thử)', tax_code: '0312345678', address: '12 Đường Số 3, Quận 1, TP.HCM', email: 'ketoan@saomai.example', name: 'Phòng kế toán' };

/**
 * Đợt 6 (S204) – bán gói B2B dưới RLS thật (API chạy bằng `allingo_app`): nhân viên lập báo giá (bậc chiết khấu) → gửi (thông báo
 * quản trị tổ chức) → quản trị tổ chức chấp thuận kèm MST + phiên bản điều khoản (= hợp đồng điện tử, tạo đơn) → PDF → nhân viên xác
 * nhận chuyển khoản (đúng số tiền, idempotent theo mã GD) → ghế của tổ chức + gia hạn quyền học viên + hoá đơn theo MST + thông báo;
 * cô lập giữa tổ chức; job gia hạn ghế (báo giá gia hạn, nối tiếp kỳ cũ, không trùng) và hết hạn báo giá.
 */
describe('Đợt 6 – bán gói B2B: báo giá, hợp đồng, chuyển khoản, ghế, hoá đơn (integration, allingo_app)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;

  async function user(prefix: string) {
    const c = client(app);
    const email = `${prefix}-${uniq()}@center.example`;
    expect((await c.call('POST', '/auth/register', { email, password: 'Hoc-vien#D6-bQ7n', display_name: `D6 ${prefix}`, accept_terms: true })).status).toBe(201);
    const id = (await c.call('GET', '/me')).body.id as string;
    return { c, email, id };
  }
  async function org(owner: Awaited<ReturnType<typeof user>>) {
    const r = await owner.c.call('POST', '/orgs', { name: `Trung tâm D6 ${uniq()}`, type: 'center' });
    expect(r.status).toBe(201);
    return r.body.id as string;
  }
  /** Dữ liệu billing cần đọc ngoài RLS tổ chức → transaction vai trò service */
  const svc = <T>(fn: Parameters<DbService['withRls']>[1]) => dbs.withRls({ role: 'service' }, fn) as Promise<T>;
  const relay = async () => {
    for (let i = 0; i < 20; i++) if ((await app.get(OutboxService).relayBatch(500)) === 0) break;
  };
  async function until<T>(fn: () => Promise<T | null | undefined | false>, ms = 8000): Promise<T> {
    const end = Date.now() + ms;
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() > end) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    app = await bootTestApp({ appRole: true });
    dbs = app.get(DbService);
    admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
  }, 180_000);
  afterAll(async () => {
    await app?.close();
  });

  it('báo giá → chấp thuận (MST) → chuyển khoản → ghế + gia hạn học viên + hoá đơn; cô lập tổ chức', async () => {
    const owner = await user('owner');
    const orgId = await org(owner);
    // Ghế hiện có 1 (hợp đồng tay) + 1 học viên đang học → kiểm gia hạn quyền khi mua ghế mới
    expect((await admin.call('POST', `/admin/orgs/${orgId}/seats`, { seats: 1, valid_to: new Date(Date.now() + 10 * 86_400_000).toISOString(), note: 'HĐ thử' })).status).toBe(200);
    const learner = await user('learner');
    const cls = await owner.c.call('POST', `/orgs/${orgId}/classes`, { name: 'IELTS 6.5', program: 'ielts' });
    expect((await owner.c.call('POST', `/classes/${cls.body.id}/members`, { emails: [learner.email] })).status).toBe(201);
    const token = /org-invites\/([A-Za-z0-9_-]{20,})/.exec(app.get(MailerService).lastTo(learner.email)!.text)![1]!;
    expect((await learner.c.call('POST', `/org-invites/${token}/accept`, {})).status).toBe(200);

    // Nhân viên lập báo giá 60 ghế × 12 tháng: chiết khấu mặc định 10 % + 5 % = 15 %; người thường → 403
    expect((await owner.c.call('POST', `/admin/orgs/${orgId}/quotes`, { seats: 60, months: 12 })).status).toBe(403);
    const created = await admin.call('POST', `/admin/orgs/${orgId}/quotes`, { seats: 60, months: 12, notes: 'Ưu đãi năm học' });
    expect(created.status).toBe(201);
    const q = created.body;
    expect(q).toMatchObject({ status: 'draft', seats: 60, months: 12, unit_price: 99_000, discount_pct: 15, subtotal: 71_280_000, discount: 10_692_000, total: 60_588_000, currency: 'VND', is_renewal: false, terms_version_current: TERMS });
    expect(q.number).toMatch(/^Q\d{6}-[0-9A-F]{6}$/);
    // Bản nháp: tổ chức không thấy
    expect((await owner.c.call('GET', `/orgs/${orgId}/quotes`)).body.data).toEqual([]);
    expect((await owner.c.call('GET', `/orgs/${orgId}/quotes/${q.id}`)).status).toBe(404);
    // Gửi → thông báo quản trị tổ chức (outbox)
    expect((await admin.call('POST', `/admin/quotes/${q.id}/send`, {})).body).toMatchObject({ status: 'sent' });
    expect((await admin.call('POST', `/admin/quotes/${q.id}/send`, {})).status).toBe(409);
    await relay();
    const notes = (await owner.c.call('GET', '/me/notifications')).body.data as Array<{ template_code: string; payload: Record<string, unknown> }>;
    expect(notes.find((n) => n.template_code === 'b2b.quote_sent')?.payload).toMatchObject({ number: q.number, renewal: false });

    // Tổ chức khác không thấy báo giá
    const other = await user('other');
    const otherOrg = await org(other);
    expect((await other.c.call('GET', `/orgs/${orgId}/quotes/${q.id}`)).status).toBe(404);
    expect((await other.c.call('GET', `/orgs/${otherOrg}/quotes/${q.id}`)).status).toBe(404);

    // Chấp thuận: sai phiên bản điều khoản 409, MST sai 400, giáo viên/học viên không có quyền
    expect((await owner.c.call('POST', `/orgs/${orgId}/quotes/${q.id}/accept`, { buyer: BUYER, accept_terms: true, terms_version: '2020-01' })).body.error).toMatchObject({ code: 'conflict', details: { reason: 'terms_outdated', terms_version: TERMS } });
    expect((await owner.c.call('POST', `/orgs/${orgId}/quotes/${q.id}/accept`, { buyer: { ...BUYER, tax_code: '12345' }, accept_terms: true, terms_version: TERMS })).status).toBe(400);
    expect((await owner.c.call('POST', `/orgs/${orgId}/quotes/${q.id}/accept`, { buyer: BUYER, accept_terms: false, terms_version: TERMS })).status).toBe(400);
    // Học viên là thành viên nhưng không phải quản trị → 403 (không là thành viên → 404)
    expect((await learner.c.call('POST', `/orgs/${orgId}/quotes/${q.id}/accept`, { buyer: BUYER, accept_terms: true, terms_version: TERMS })).status).toBe(403);
    const acc = await owner.c.call('POST', `/orgs/${orgId}/quotes/${q.id}/accept`, { buyer: BUYER, accept_terms: true, terms_version: TERMS });
    expect(acc.status).toBe(200);
    expect(acc.body).toMatchObject({ status: 'accepted', terms_version: TERMS, buyer: { tax_code: '0312345678' }, accepted_by_name: expect.stringContaining('D6 owner'), order: { status: 'pending', total: 60_588_000 } });
    expect(acc.body.payment).toMatchObject({ amount: 60_588_000, transfer_content: `ALLINGO ${q.number.replace('-', '')}` });
    const orderId = acc.body.order.id as string;
    // Idempotent: chấp thuận lại trả cùng đơn
    expect((await owner.c.call('POST', `/orgs/${orgId}/quotes/${q.id}/accept`, { buyer: BUYER, accept_terms: true, terms_version: TERMS })).body.order.id).toBe(orderId);
    // Đơn của người chấp thuận (org_id NULL – thanh toán qua cổng/hoá đơn dùng chung luồng B2C), MST lưu cho hoá đơn
    const [o] = await svc<Array<typeof schema.billingOrders.$inferSelect>>(async (tx) => tx.select().from(schema.billingOrders).where(eq(schema.billingOrders.id, orderId)));
    expect(o).toMatchObject({ userId: owner.id, orgId: null, quantity: 60, status: 'pending', buyerInfo: expect.objectContaining({ type: 'business', tax_code: '0312345678' }) });
    expect((await owner.c.call('GET', `/orders/${orderId}`)).status).toBe(200);

    // PDF báo giá / xác nhận hợp đồng
    const pdf = await owner.c.call('GET', `/orgs/${orgId}/quotes/${q.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(String(pdf.headers['content-type'])).toContain('application/pdf');
    expect(String(pdf.raw).slice(0, 5)).toBe('%PDF-');
    expect(String(pdf.raw)).toContain('0312345678');

    // Xác nhận chuyển khoản: người thường 403, sai số tiền 409, đúng → paid; cùng mã GD lần 2 → already_confirmed
    const ref = `FT${Date.now()}${uniq()}`;
    expect((await owner.c.call('POST', `/admin/orders/${orderId}/confirm-transfer`, { reference: ref, amount: 60_588_000 })).status).toBe(403);
    expect((await admin.call('POST', `/admin/orders/${orderId}/confirm-transfer`, { reference: ref, amount: 60_000_000 })).body.error.details).toMatchObject({ reason: 'amount_mismatch', expected_amount: 60_588_000 });
    expect((await admin.call('POST', `/admin/orders/${orderId}/confirm-transfer`, { reference: ref, amount: 60_588_000 })).body).toEqual({ order_id: orderId, status: 'paid', already_confirmed: false });
    expect((await admin.call('POST', `/admin/orders/${orderId}/confirm-transfer`, { reference: ref, amount: 60_588_000 })).body).toMatchObject({ already_confirmed: true });

    // Ghế: báo giá paid → subscription 60 ghế 12 tháng; tổng ghế 61; học viên được gia hạn tới hạn ghế mới
    const paid = await until(async () => {
      const r = await owner.c.call('GET', `/orgs/${orgId}/quotes/${q.id}`);
      return r.body.status === 'paid' ? r.body : null;
    });
    expect(paid.payment).toBeNull();
    const orgView = (await owner.c.call('GET', `/orgs/${orgId}`)).body;
    expect(orgView.seats).toBe(61);
    expect(new Date(orgView.seats_valid_to).getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);
    const ents = await svc<Array<{ validTo: Date | null }>>(async (tx) => tx.select({ validTo: schema.billingEntitlements.validTo }).from(schema.billingEntitlements).where(and(eq(schema.billingEntitlements.userId, learner.id), eq(schema.billingEntitlements.source, 'org'))));
    expect(ents.length).toBeGreaterThan(0);
    for (const e of ents) expect(e.validTo!.getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);
    // Người trả tiền KHÔNG nhận quyền cá nhân từ đơn ghế
    const ownerEnts = await svc<Array<{ id: string }>>(async (tx) => tx.select({ id: schema.billingEntitlements.id }).from(schema.billingEntitlements).where(and(eq(schema.billingEntitlements.userId, owner.id), eq(schema.billingEntitlements.source, 'subscription'))));
    expect(ownerEnts).toEqual([]);
    // Hoá đơn theo MST người mua
    const inv = await until(async () => (await svc<Array<{ buyer: unknown; status: string }>>(async (tx) => tx.select({ buyer: schema.billingInvoices.buyer, status: schema.billingInvoices.status }).from(schema.billingInvoices).where(eq(schema.billingInvoices.orderId, orderId))))[0]);
    expect(inv.buyer).toMatchObject({ type: 'business', tax_code: '0312345678' });
    // Thông báo đã thanh toán
    await relay();
    const after = (await owner.c.call('GET', '/me/notifications')).body.data as Array<{ template_code: string; payload: Record<string, unknown> }>;
    expect(after.find((n) => n.template_code === 'b2b.quote_paid')?.payload).toMatchObject({ number: q.number, seats: 60 });
    // Đã thanh toán → không huỷ được
    expect((await admin.call('POST', `/admin/quotes/${q.id}/cancel`, {})).status).toBe(409);
  });

  it('job: báo giá gia hạn trước khi ghế hết hạn (nối tiếp kỳ cũ, không tạo trùng); báo giá quá hạn → expired; huỷ', async () => {
    const owner = await user('renew');
    const orgId = await org(owner);
    const oldEnd = new Date(Date.now() + 10 * 86_400_000);
    expect((await admin.call('POST', `/admin/orgs/${orgId}/seats`, { seats: 20, valid_to: oldEnd.toISOString(), note: 'HĐ sắp hết' })).status).toBe(200);
    const quotes = app.get(B2BQuotesService);
    expect(await quotes.createRenewals()).toBeGreaterThanOrEqual(1);
    expect(await quotes.createRenewals()).toBe(0);
    const list = (await owner.c.call('GET', `/orgs/${orgId}/quotes`)).body.data as Array<{ id: string; status: string; is_renewal: boolean; seats: number; months: number; total: number }>;
    const renewal = list.find((x) => x.is_renewal)!;
    expect(renewal).toMatchObject({ status: 'sent', seats: 20, months: 12 });
    await relay();
    expect(((await owner.c.call('GET', '/me/notifications')).body.data as Array<{ template_code: string; payload: { renewal?: boolean } }>).find((n) => n.template_code === 'b2b.quote_sent')?.payload.renewal).toBe(true);
    const acc = await owner.c.call('POST', `/orgs/${orgId}/quotes/${renewal.id}/accept`, { buyer: BUYER, accept_terms: true, terms_version: TERMS });
    expect((await admin.call('POST', `/admin/orders/${acc.body.order.id}/confirm-transfer`, { reference: `FT-RENEW-${uniq()}`, amount: renewal.total })).body.status).toBe('paid');
    await until(async () => (await owner.c.call('GET', `/orgs/${orgId}/quotes/${renewal.id}`)).body.status === 'paid');
    // Kỳ mới bắt đầu ở cuối kỳ cũ (không mất ngày), dài 12 tháng
    const subs = await svc<Array<{ start: Date; end: Date | null; seats: number | null }>>(async (tx) =>
      tx.select({ start: schema.billingSubscriptions.currentPeriodStart, end: schema.billingSubscriptions.currentPeriodEnd, seats: schema.billingSubscriptions.seats }).from(schema.billingSubscriptions).where(eq(schema.billingSubscriptions.orgId, orgId)).orderBy(schema.billingSubscriptions.currentPeriodStart),
    );
    expect(subs).toHaveLength(2);
    expect(Math.abs(subs[1]!.start.getTime() - oldEnd.getTime())).toBeLessThan(2000);
    expect(subs[1]!.end!.getTime() - subs[1]!.start.getTime()).toBeGreaterThan(360 * 86_400_000);
    // Đã có kỳ nối tiếp → job không tạo báo giá gia hạn nữa
    expect(await quotes.createRenewals()).toBe(0);

    // Hết hạn: báo giá đã gửi quá valid_until → expired → chấp thuận 409
    const q2 = (await admin.call('POST', `/admin/orgs/${orgId}/quotes`, { seats: 5, months: 1, valid_days: 1, send: true })).body;
    expect(q2).toMatchObject({ status: 'sent', discount_pct: 0, total: 495_000 });
    await svc(async (tx) => tx.update(schema.billingB2BQuotes).set({ validUntil: new Date(Date.now() - 60_000) }).where(eq(schema.billingB2BQuotes.id, q2.id)));
    expect(await quotes.expireDue()).toBeGreaterThanOrEqual(1);
    const late = await owner.c.call('POST', `/orgs/${orgId}/quotes/${q2.id}/accept`, { buyer: BUYER, accept_terms: true, terms_version: TERMS });
    expect(late.body.error.details).toMatchObject({ reason: 'quote_expired' });
    // Huỷ báo giá nháp; đơn giá/chiết khấu ghi đè
    const q3 = (await admin.call('POST', `/admin/orgs/${orgId}/quotes`, { seats: 10, months: 6, unit_price: 80_000, discount_pct: 20 })).body;
    expect(q3).toMatchObject({ unit_price: 80_000, discount_pct: 20, subtotal: 4_800_000, discount: 960_000, total: 3_840_000 });
    expect((await admin.call('POST', `/admin/quotes/${q3.id}/cancel`, {})).body.status).toBe('cancelled');
    expect((await admin.call('GET', `/admin/orgs/${orgId}/quotes`)).body.data.map((x: { status: string }) => x.status)).toEqual(expect.arrayContaining(['cancelled', 'expired', 'paid']));
  });
});
