import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { LAUNCH_ACCESS_FLAG } from '@allingo/schemas';
import { FreeCreditsService, launchMonthlyRefId } from '../../src/modules/billing/index.js';
import { OtpService } from '../../src/modules/iam/index.js';
import { FakeClock, useClock } from '../../src/shared/clock/clock.module.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { MailerService } from '../../src/shared/notify/mailer.service.js';
import { bootTestApp, client, setFlag } from './setup.js';

const PASSWORD = 'Allingo@2026';
const DAY = 86_400_000;
const uniq = () => Math.random().toString(36).slice(2, 8);
const BUYER = { company: 'Trung tâm Ngoại ngữ Bình Minh (thử)', tax_code: '0312345678', address: '5 Đường Số 7, Quận 3, TP.HCM', email: 'ketoan@binhminh.example' };

/** Bài IELTS Task 2 tự viết (~270 từ) để chấm thử bằng AI giả lập */
const ESSAY = [
  'Some people believe that public libraries are no longer necessary because almost everything can be found online, while others think libraries remain essential.',
  'In this essay I will examine both opinions before explaining why I believe libraries still deserve public money in the digital age.',
  'Those who want to close libraries point out that most students now carry a phone that can open millions of books, articles and videos in seconds.',
  'Maintaining large buildings full of paper is expensive, and the same budget could pay for faster internet, online courses or digital archives that anyone can use at home at any time of day.',
  'However, this argument ignores the people who cannot afford a laptop or a stable connection. For them a library is often the only quiet place with free computers, printers and trained staff who can help them find reliable information.',
  'Libraries also offer services that a search engine cannot replace, such as reading clubs for children, language classes for newcomers and safe meeting rooms for local groups.',
  'Furthermore, librarians teach visitors how to judge whether a source is trustworthy, which is a vital skill at a time when false stories spread quickly on social media.',
  'In conclusion, although digital resources are cheaper and more convenient for many people, public libraries continue to provide equal access, community support and guidance that the internet alone does not offer.',
  'Governments should therefore modernise libraries rather than close them, combining digital tools with the human help that makes these places valuable to every member of society.',
].join(' ');

/** WAV PCM 16 kHz mono – nhiễu nhỏ tất định theo `seed` */
function wav(seconds: number, seed: number): Buffer {
  const rate = 16000;
  const n = Math.round(seconds * rate);
  const data = Buffer.alloc(n * 2);
  let x = seed * 9301 + 49297;
  for (let i = 0; i < n; i++) {
    x = (x * 9301 + 49297) % 233280;
    data.writeInt16LE(Math.round(((x / 233280) * 2 - 1) * 2000 * Math.sin(i / 40)), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/**
 * v1.2 – R1 – năm ra mắt (cờ ff.billing.launch_access) dưới RLS thật (API chạy bằng `allingo_app`): tài khoản mới dùng tính năng
 * chỉ Pro (chấm Writing IELTS, chấm Speaking TOEIC/JLPT/HSK, chấm phát âm) không bị 403 nâng cấp, /me/entitlements `launch`, hạn
 * mức Pro, credit năm ra mắt (chào mừng khi đã xác minh + job tháng 5 000), tổ chức B2B dùng ghế miễn phí; bán hàng tắt → 503;
 * đồng hồ qua `ends_at` → cùng người dùng về Free (403 nâng cấp) mà không cần deploy.
 */
describe('R1 – năm ra mắt: Pro miễn phí tới ends_at (integration, allingo_app)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;
  let seededRules: Record<string, unknown> = {};
  const T0 = Date.now();
  // Mốc tương đối (test chạy được mọi ngày): cấu hình cờ +200 ngày, env dự phòng +300 ngày
  const ENDS = new Date(T0 + 200 * DAY);
  const ENV_ENDS = new Date(T0 + 300 * DAY);
  const clock = new FakeClock(T0);
  let restoreClock: () => void = () => undefined;
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allingo-r1-storage-'));
  const fastify = () => app.getHttpAdapter().getInstance();
  const rel = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };
  const svc = <T>(fn: Parameters<DbService['withRls']>[1]) => dbs.withRls({ role: 'service' }, fn) as Promise<T>;
  const putLaunch = (body: Record<string, unknown>) => admin.call('PUT', `/admin/flags/${LAUNCH_ACCESS_FLAG}`, body);
  const launchConfig = (extra: Record<string, unknown> = {}) => ({ ...((seededRules.config as Record<string, unknown>) ?? {}), ends_at: ENDS.toISOString(), ...extra });

  async function register(prefix: string) {
    const c = client(app);
    const email = `r1-${prefix}-${uniq()}@example.com`;
    const r = await c.call('POST', '/auth/register', { email, password: 'Hoc-vien#R1-zP4m', display_name: `R1 ${prefix}`, accept_terms: true });
    expect(r.status).toBe(201);
    return { c, email, id: r.body.user.id as string };
  }
  async function otpLogin(c: ReturnType<typeof client>, email: string) {
    expect((await c.call('POST', '/auth/otp/request', { email })).status).toBe(202);
    const code = app.get(OtpService).memorySender!.last(email)!.code;
    const v = await c.call('POST', '/auth/otp/verify', { email, otp: code, display_name: 'R1 OTP' });
    expect(v.status).toBe(200);
    return v.body as { user: { id: string }; created: boolean };
  }
  async function upload(c: ReturnType<typeof client>, body: Buffer, durationMs: number): Promise<string> {
    const r = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: 'audio/wav', size_bytes: body.length, duration_ms: durationMs });
    expect(r.status).toBe(201);
    expect((await fastify().inject({ method: 'PUT', url: rel(r.body.upload_url as string), payload: body, headers: { 'content-type': 'audio/wav' } })).statusCode).toBe(200);
    return r.body.resource_id as string;
  }
  async function speakingTask(c: ReturnType<typeof client>, program: string, query: string) {
    const r = await c.call('GET', `/programs/${program}/speaking-tasks?${query}`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    return r.body.data[0] as { question_version_id: string };
  }
  async function writingTask(c: ReturnType<typeof client>) {
    const r = await c.call('GET', '/programs/ielts/writing-tasks?task_type=ielts_task2');
    expect(r.status).toBe(200);
    return r.body.data[0] as { question_version_id: string };
  }
  async function waitGraded(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 80; i++) {
      const r = await c.call('GET', `/submissions/${id}`);
      if (r.body.status === 'graded' || r.body.status === 'failed') return r;
      await new Promise((res) => setTimeout(res, 50));
    }
    throw new Error(`submission ${id} not graded`);
  }
  async function ledger(userId: string) {
    return svc<Array<{ delta: number; reason: string; refType: string | null; refId: string | null; expiresAt: Date | null }>>((tx) =>
      tx.select({ delta: schema.billingCreditLedger.delta, reason: schema.billingCreditLedger.reason, refType: schema.billingCreditLedger.refType, refId: schema.billingCreditLedger.refId, expiresAt: schema.billingCreditLedger.expiresAt }).from(schema.billingCreditLedger).where(eq(schema.billingCreditLedger.userId, userId)),
    );
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    process.env.STORAGE_DRIVER = '';
    process.env.STORAGE_FS_DIR = storageDir;
    process.env.SPEECH_PROVIDER = 'mock';
    process.env.LAUNCH_ACCESS_ENDS_AT = ENV_ENDS.toISOString();
    restoreClock = useClock(clock);
    app = await bootTestApp({ appRole: true, launchAccess: true, checkout: false });
    dbs = app.get(DbService);
    admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
    const f = await admin.call('GET', `/admin/flags/${LAUNCH_ACCESS_FLAG}`);
    expect(f.status).toBe(200);
    seededRules = (f.body.rules ?? {}) as Record<string, unknown>;
    // Seed core: cấu hình năm ra mắt đủ trường (ends_at mặc định 2027-11-30 23:59:59 +07)
    expect(seededRules.config).toMatchObject({ plan_kind: 'yearly', reference_plan: 'combo_all_yearly', monthly_credits: 5000, org_seats: 200 });
    expect(typeof (seededRules.config as { ends_at?: unknown }).ends_at).toBe('string');
    expect(f.body.public).toBe(true);
    expect((await putLaunch({ enabled: true, rules: { ...seededRules, config: launchConfig() } })).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    restoreClock();
    if (app) {
      await putLaunch({ enabled: false, rules: seededRules }).catch(() => undefined);
      await app.close();
    }
    delete process.env.LAUNCH_ACCESS_ENDS_AT;
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it('GET /programs: 4 chương trình, content_status stable (TOEIC/IELTS) | preview (JLPT/HSK); GET /flags năm ra mắt + mốc kết thúc', async () => {
    const c = client(app);
    const programs = await c.call('GET', '/programs');
    expect(programs.status).toBe(200);
    const byCode = Object.fromEntries((programs.body as Array<{ code: string; content_status: string }>).map((p) => [p.code, p.content_status]));
    expect(byCode).toEqual({ toeic: 'stable', ielts: 'stable', jlpt: 'preview', hsk: 'preview' });
    const flags = await c.call('GET', '/flags');
    expect(flags.body.flags[LAUNCH_ACCESS_FLAG]).toBe(true);
    expect(flags.body.flags['ff.billing.checkout']).toBe(false);
    expect(flags.body.launch_access_ends_at).toBe(ENDS.toISOString());
  });

  it('tài khoản mới dùng tính năng chỉ Pro: /me/entitlements launch + hạn mức Pro; chấm Writing IELTS; Speaking TOEIC/JLPT/HSK, chấm phát âm không 403', async () => {
    const u = await register('pro-free');
    const ent = await u.c.call('GET', '/me/entitlements?program=ielts');
    expect(ent.status).toBe(200);
    expect(ent.body).toMatchObject({ program: 'ielts', is_pro: true, plan_kind: 'yearly', access_source: 'launch', access_ends_at: ENDS.toISOString(), launch_ends_at: ENDS.toISOString() });
    expect(ent.body.features).toEqual(expect.arrayContaining(['grade_writing', 'grade_speaking', 'shadowing', 'ai_diagnose', 'streak_freeze']));
    // Hạn mức Pro (yearly): giải thích 300/ngày (Free 10), thẻ mới 30/ngày (Free 10), gia sư 200/ngày
    const quota = (f: string) => (ent.body.quotas as Array<{ feature: string; limit: number }>).find((q) => q.feature === f)?.limit;
    expect([quota('ai_explain'), quota('srs_new_cards'), quota('ai_tutor')]).toEqual([300, 30, 200]);
    expect((await u.c.call('GET', '/me/subscriptions')).body).toEqual([]); // không có subscription → không có nhắc hết hạn

    const t2 = await writingTask(u.c);
    const w = await u.c.call('POST', '/submissions', { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY });
    expect(w.status).toBe(202);
    expect((await waitGraded(u.c, w.body.id)).body.status).toBe('graded');

    expect((await u.c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: process.env.VOICE_CONSENT_VERSION ?? '2026-11' })).status).toBe(200);
    const missing = '00000000-0000-4000-8000-000000000001';
    for (const [program, query] of [['toeic', 'task_type=toeic_s_q3_4'], ['jlpt', 'limit=1'], ['hsk', 'task_type=hskk_b_repeat']] as const) {
      const task = await speakingTask(u.c, program, query);
      // Qua cổng quyền grade_speaking (không 403) → tới bước kiểm ghi âm (không tồn tại → 404)
      const r = await u.c.call('POST', '/submissions', { program, kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: task.question_version_id, recording_id: missing });
      expect([program, r.status, r.body.error?.code]).toEqual([program, 404, 'not_found']);
    }
    const p = await u.c.call('POST', '/pronunciation/score', { reference_text: 'The library opens at nine every morning.', language: 'en-US', recording_id: await upload(u.c, wav(3, 61), 3000) });
    expect(p.status).toBe(200);
    expect(p.body.words.length).toBeGreaterThan(0);
  });

  it('credit năm ra mắt: mật khẩu 300 rồi +5 000 khi xác minh OTP; OTP/Google 5 000; khách 30 không Pro; job tháng 5 000 launch_monthly, người trả phí bỏ qua', async () => {
    const pw = await register('credits');
    const welcome = await ledger(pw.id);
    expect(welcome).toEqual([expect.objectContaining({ delta: 300, reason: 'subscription_grant', refType: 'plan' })]);
    // Xác minh lần đầu (đăng nhập OTP bằng email đã đăng ký) → credit năm ra mắt của tháng, hết hạn đầu tháng sau
    const v = await otpLogin(client(app), pw.email);
    expect(v.created).toBe(false);
    const afterVerify = await ledger(pw.id);
    expect(afterVerify.filter((l) => l.refType === 'launch_welcome')).toEqual([expect.objectContaining({ delta: 5000, reason: 'subscription_grant' })]);
    expect(afterVerify.find((l) => l.refType === 'launch_welcome')!.expiresAt!.getTime()).toBeGreaterThan(T0);
    // Đăng nhập OTP lần nữa không cấp thêm
    await otpLogin(client(app), pw.email);
    expect((await ledger(pw.id)).filter((l) => l.refType === 'launch_welcome')).toHaveLength(1);

    const otpC = client(app);
    const otpUser = await otpLogin(otpC, `r1-otp-${uniq()}@example.com`);
    expect(otpUser.created).toBe(true);
    expect((await otpC.call('GET', '/me/credits')).body.balance).toBe(5000);
    const pageOf = await otpC.call('GET', '/me/credits/ledger');
    expect(pageOf.body.data[0]).toMatchObject({ delta: 5000, reason: 'subscription_grant', ref: { type: 'launch_welcome' } });

    const g = client(app);
    const google = await g.call('POST', '/auth/oauth/google', { id_token: `mock:g-${uniq()}:r1-g-${uniq()}@example.com:R1 Google` });
    expect(google.status).toBe(200);
    expect((await g.call('GET', '/me/credits')).body.balance).toBe(5000);

    const guest = client(app);
    expect((await guest.call('POST', '/auth/guest', {})).status).toBe(201);
    expect(await guest.call('GET', '/me/entitlements?program=toeic').then((r) => r.body)).toMatchObject({ is_pro: false, plan_kind: 'free', access_source: 'free', launch_ends_at: null });
    expect((await guest.call('GET', '/me/credits')).body.balance).toBe(30);

    // Người đã trả phí (combo năm, subscription thật): quyền/nguồn/hạn giữ nguyên, năm ra mắt chỉ cộng thêm; job tháng bỏ qua
    const paid = await register('paid');
    const subEnd = new Date(Date.now() + 90 * DAY); // còn hiệu lực ở mốc job tháng (T0 + 35 ngày)
    await svc(async (tx) => {
      const [plan] = await tx.select().from(schema.billingPlans).where(eq(schema.billingPlans.code, 'combo_all_yearly'));
      const [sub] = await tx.insert(schema.billingSubscriptions).values({ userId: paid.id, planId: plan!.id, programCode: null, status: 'active', currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: subEnd }).returning({ id: schema.billingSubscriptions.id });
      for (const f of Object.keys(plan!.features as Record<string, unknown>)) await tx.insert(schema.billingEntitlements).values({ userId: paid.id, programCode: null, featureCode: f, source: 'subscription', sourceId: sub!.id, validFrom: new Date(Date.now() - DAY), validTo: subEnd });
    });
    const pe = await paid.c.call('GET', '/me/entitlements?program=hsk');
    expect(pe.body).toMatchObject({ is_pro: true, plan_kind: 'combo', access_source: 'subscription', launch_ends_at: ENDS.toISOString() });
    expect(Date.parse(pe.body.access_ends_at)).toBe(subEnd.getTime());

    // Job credit.grant_free_monthly ở tháng sau: đã xác minh → 5 000 (launch_monthly); trả phí → bỏ qua
    const next = new Date(T0 + 35 * DAY);
    const job = await app.get(FreeCreditsService).grantDue(next, { userIds: [pw.id, otpUser.user.id, paid.id] });
    expect(job).toMatchObject({ users: 2, launch_users: 2, credits: 10_000 });
    const monthly = (await ledger(otpUser.user.id)).filter((l) => l.refType === 'launch_monthly');
    expect(monthly).toEqual([expect.objectContaining({ delta: 5000, reason: 'subscription_grant' })]);
    expect((await ledger(paid.id)).some((l) => l.refType === 'launch_monthly')).toBe(false);
    // Idempotent theo kỳ
    expect(await app.get(FreeCreditsService).grantDue(next, { userIds: [pw.id, otpUser.user.id] })).toMatchObject({ users: 0 });
    expect(monthly[0]!.refId).toBe(launchMonthlyRefId(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(next).slice(0, 7)));
  });

  it('bán hàng tắt: POST /orders, chấp thuận/lập báo giá B2B → 503; tổ chức dùng 200 ghế miễn phí, học viên vào lớp có Pro (launch)', async () => {
    const buyer = await register('buyer');
    const plans = await buyer.c.call('GET', '/plans?program=toeic');
    const price = (plans.body as Array<{ code: string; price: { id: string } | null }>).find((p) => p.code === 'toeic_pro_monthly')!.price!;
    const order = await buyer.c.call('POST', '/orders', { price_id: price.id }, { 'idempotency-key': crypto.randomUUID() });
    expect(order.status).toBe(503);
    expect(order.body.error).toMatchObject({ code: 'feature_disabled', details: { flag: 'ff.billing.checkout' } });
    expect((await buyer.c.call('GET', '/payments/providers')).body.checkout_enabled).toBe(false);

    const owner = await register('owner');
    const org = await owner.c.call('POST', '/orgs', { name: `Trung tâm R1 ${uniq()}`, type: 'center' });
    expect(org.status).toBe(201);
    expect(org.body).toMatchObject({ seats: 200, seats_used: 0, seats_source: 'launch', seats_valid_to: ENDS.toISOString() });
    const orgId = org.body.id as string;
    const cls = await owner.c.call('POST', `/orgs/${orgId}/classes`, { name: 'JLPT N4', program: 'jlpt' });
    expect(cls.status).toBe(201);
    const learner = await register('learner');
    expect((await owner.c.call('POST', `/classes/${cls.body.id}/members`, { emails: [learner.email] })).status).toBe(201);
    const token = /org-invites\/([A-Za-z0-9_-]{20,})/.exec(app.get(MailerService).lastTo(learner.email)!.text)![1]!;
    expect((await learner.c.call('POST', `/org-invites/${token}/accept`, {})).status).toBe(200);
    expect((await owner.c.call('GET', `/orgs/${orgId}`)).body).toMatchObject({ seats: 200, seats_used: 1, seats_source: 'launch' });
    // Ghế miễn phí không cấp entitlement `org` – học viên có Pro nhờ năm ra mắt
    expect((await learner.c.call('GET', '/me/entitlements?program=jlpt')).body).toMatchObject({ is_pro: true, access_source: 'launch' });
    const orgEnt = await svc<unknown[]>((tx) => tx.select().from(schema.billingEntitlements).where(and(eq(schema.billingEntitlements.userId, learner.id), eq(schema.billingEntitlements.source, 'org'))));
    expect(orgEnt).toHaveLength(0);

    // Báo giá lập khi bán hàng còn bật → tắt bán hàng → chấp thuận 503; nhân viên lập mới 503
    await setFlag(app, 'ff.billing.checkout', true);
    const q = await admin.call('POST', `/admin/orgs/${orgId}/quotes`, { seats: 20, months: 12, send: true });
    expect(q.status).toBe(201);
    await setFlag(app, 'ff.billing.checkout', false);
    const accept = await owner.c.call('POST', `/orgs/${orgId}/quotes/${q.body.id}/accept`, { buyer: BUYER, accept_terms: true, terms_version: process.env.B2B_TERMS_VERSION ?? '2026-11' });
    expect(accept.status).toBe(503);
    expect(accept.body.error).toMatchObject({ code: 'feature_disabled', details: { flag: 'ff.billing.checkout' } });
    expect((await admin.call('POST', `/admin/orgs/${orgId}/quotes`, { seats: 20, months: 12 })).status).toBe(503);
    expect((await owner.c.call('GET', `/orgs/${orgId}/quotes/${q.body.id}`)).body.status).toBe('sent');
  });

  it('cấu hình qua PUT /admin/flags: sai kiểu → 400; thiếu ends_at → env LAUNCH_ACCESS_ENDS_AT; ends_at đã qua → về Free ngay (xoá cache quyền)', async () => {
    const u = await register('config');
    expect((await u.c.call('GET', '/me/entitlements?program=toeic')).body.access_ends_at).toBe(ENDS.toISOString());
    const bad = await putLaunch({ enabled: true, rules: { config: { ends_at: 'sau Tết', monthly_credits: -1 } } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.reason).toBe('invalid_launch_config');
    const noEnd = { ...launchConfig() };
    delete (noEnd as { ends_at?: string }).ends_at;
    expect((await putLaunch({ enabled: true, rules: { config: noEnd } })).status).toBe(200);
    expect((await u.c.call('GET', '/me/entitlements?program=toeic')).body).toMatchObject({ access_source: 'launch', access_ends_at: ENV_ENDS.toISOString() });
    expect((await putLaunch({ enabled: true, rules: { config: launchConfig({ ends_at: new Date(T0 - DAY).toISOString() }) } })).status).toBe(200);
    expect((await u.c.call('GET', '/me/entitlements?program=toeic')).body).toMatchObject({ is_pro: false, plan_kind: 'free', access_source: 'free', launch_ends_at: null });
    // Tắt cờ (giữ cấu hình) → Free; bật lại → Pro
    expect((await putLaunch({ enabled: true, rules: { config: launchConfig() } })).status).toBe(200);
    expect((await putLaunch({ enabled: false })).status).toBe(200);
    expect((await u.c.call('GET', '/me/entitlements?program=toeic')).body.access_source).toBe('free');
    expect((await putLaunch({ enabled: true })).status).toBe(200);
    expect((await u.c.call('GET', '/me/entitlements?program=toeic')).body.access_source).toBe('launch');
  });

  it('đồng hồ qua ends_at: cùng người dùng về Free (403 nâng cấp), /flags tắt, tổ chức hết ghế miễn phí, job tháng về 300 Free', async () => {
    const u = await register('expiry');
    const t2 = await writingTask(u.c);
    expect((await u.c.call('GET', '/me/entitlements?program=ielts')).body.is_pro).toBe(true); // nạp cache khi còn năm ra mắt
    const owner = await register('expiry-owner');
    const org = await owner.c.call('POST', '/orgs', { name: `Trung tâm R1 hết hạn ${uniq()}`, type: 'school' });
    const cls = await owner.c.call('POST', `/orgs/${org.body.id}/classes`, { name: 'IELTS 6.0', program: 'ielts' });

    clock.set(ENDS.getTime() + 1000);
    const ent = await u.c.call('GET', '/me/entitlements?program=ielts');
    expect(ent.body).toMatchObject({ is_pro: false, plan_kind: 'free', access_source: 'free', access_ends_at: null, launch_ends_at: null });
    expect(ent.body.features).not.toContain('grade_writing');
    const w = await u.c.call('POST', '/submissions', { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY });
    expect(w.status).toBe(403);
    expect(w.body.error).toMatchObject({ code: 'forbidden', details: { gate: 'grade_writing', upgrade: true } });
    const task = await speakingTask(u.c, 'toeic', 'task_type=toeic_s_q3_4');
    expect((await u.c.call('POST', '/submissions', { program: 'toeic', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: task.question_version_id, recording_id: '00000000-0000-4000-8000-000000000001' })).status).toBe(403);

    const flags = await client(app).call('GET', '/flags');
    expect(flags.body.flags[LAUNCH_ACCESS_FLAG]).toBe(false);
    expect(flags.body.launch_access_ends_at).toBeNull();

    expect((await owner.c.call('GET', `/orgs/${org.body.id}`)).body).toMatchObject({ seats: 0, seats_source: 'paid', seats_valid_to: null });
    const invite = await owner.c.call('POST', `/classes/${cls.body.id}/members`, { emails: [`r1-late-${uniq()}@example.com`] });
    expect(invite.status).toBe(409);
    expect(invite.body.error.details.reason).toBe('seats_exhausted');

    // Người đã xác minh, tháng sau khi kết thúc: lượt Free 300 (ref free_monthly), không còn launch_monthly
    const otpC = client(app);
    clock.set(T0);
    const verified = await otpLogin(otpC, `r1-after-${uniq()}@example.com`);
    const after = new Date(ENDS.getTime() + 40 * DAY);
    clock.set(after.getTime());
    const job = await app.get(FreeCreditsService).grantDue(after, { userIds: [verified.user.id] });
    expect(job).toMatchObject({ users: 1, launch_users: 0, credits: 300 });
    expect((await ledger(verified.user.id)).filter((l) => l.refType === 'free_monthly')).toEqual([expect.objectContaining({ delta: 300 })]);
    clock.set(T0);
  });
});
