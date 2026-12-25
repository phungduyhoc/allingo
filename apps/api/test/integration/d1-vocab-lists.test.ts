import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { CatalogQueryService, DictionaryService } from '../../src/modules/catalog/index.js';
import { bootTestApp, client } from './setup.js';
import { DbService } from '../../src/shared/db/db.module.js';

const uniq = () => Math.random().toString(36).slice(2, 8);

/**
 * Đợt 1 – bộ từ của tôi (POST /vocab/lists): headword → mục từ điển / mục nháp, trùng bỏ qua, chỉ chủ bộ thấy, Free thêm được
 * vào ôn tập (is_free), không lọt vào gợi ý lộ trình, hạn mức theo gói (403 custom_list_limit / 400 too_many_words), xoá theo yêu cầu.
 */
describe('Đợt 1 – bộ từ của tôi (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;

  async function learner(features: string[] = []) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d1v-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner D1', accept_terms: true })).status).toBe(201);
    const userId = (await c.call('GET', '/me')).body.id as string;
    for (const featureCode of features) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: 'toeic', featureCode, source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    return { c, userId };
  }

  beforeAll(async () => {
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    app = await bootTestApp();
    dbs = app.get(DbService);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('tạo bộ, chỉ chủ bộ thấy, Free thêm vào ôn tập, không vào gợi ý lộ trình, xoá theo yêu cầu', async () => {
    const { c, userId } = await learner();
    const other = await learner();
    const unknown = `zqx${uniq()}word`;
    const r = await c.call('POST', '/vocab/lists', { program: 'toeic', title: 'Từ của tôi', headwords: ['invoice', 'Invoice ', 'deadline', unknown] });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ program: 'toeic', kind: 'custom', is_free: true, enrolled: false, next_action_code: 'enroll' });
    expect(r.body.title.vi).toBe('Từ của tôi');
    // "invoice" trùng (hoa thường) bị bỏ → 3 mục
    expect(r.body.counts.total).toBe(3);
    const id = r.body.id as string;

    const mine = await c.call('GET', '/vocab/lists?program=toeic');
    expect((mine.body as Array<{ id: string }>).some((l) => l.id === id)).toBe(true);
    const items = await c.call('GET', `/vocab/lists/${id}/items?limit=10`);
    expect((items.body.data as Array<{ headword: string }>).map((i) => i.headword.toLowerCase())).toEqual(['invoice', 'deadline', unknown]);
    // Người khác không thấy
    expect(((await other.c.call('GET', '/vocab/lists?program=toeic')).body as Array<{ id: string }>).some((l) => l.id === id)).toBe(false);
    expect((await other.c.call('GET', `/vocab/lists/${id}/items`)).status).toBe(404);
    expect((await other.c.call('POST', `/vocab/lists/${id}/enroll`)).status).toBe(404);
    // Free thêm được bộ của chính mình
    const en = await c.call('POST', `/vocab/lists/${id}/enroll`);
    expect(en.status).toBe(200);
    expect(en.body).toMatchObject({ total: 3, added: 3 });
    // Gợi ý lộ trình / danh sách bộ hệ thống không chứa bộ tự tạo
    const plan = await app.get(CatalogQueryService).planContent('toeic');
    expect(plan.vocabLists.some((l) => l.id === id)).toBe(false);
    expect((await app.get(CatalogQueryService).vocabLists('toeic')).some((l) => l.id === id)).toBe(false);

    expect(await app.get(DictionaryService).purgeCustomLists(userId)).toBeGreaterThanOrEqual(1);
    expect(await dbs.db.select().from(schema.catalogVocabLists).where(eq(schema.catalogVocabLists.ownerUserId, userId))).toHaveLength(0);
  });

  it('hạn mức: Free 3 bộ × 100 từ (403 custom_list_limit, 400 too_many_words); Pro nhiều hơn', async () => {
    const free = await learner();
    const many = Array.from({ length: 101 }, (_, i) => `w${i}${uniq()}`);
    const tooMany = await free.c.call('POST', '/vocab/lists', { program: 'toeic', title: 'Quá dài', headwords: many });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.details).toMatchObject({ reason: 'too_many_words', max_words: 100 });
    for (let i = 0; i < 3; i++) expect((await free.c.call('POST', '/vocab/lists', { program: 'toeic', title: `Bộ ${i + 1}` })).status).toBe(201);
    const fourth = await free.c.call('POST', '/vocab/lists', { program: 'toeic', title: 'Bộ 4' });
    expect(fourth.status).toBe(403);
    expect(fourth.body.error.details).toMatchObject({ reason: 'custom_list_limit', limit: 3, upgrade: true });
    // Thiếu tiêu đề → 400
    expect((await free.c.call('POST', '/vocab/lists', { program: 'toeic', title: '  ' })).status).toBe(400);

    const pro = await learner(['full_test', 'ai_explain', 'srs_unlimited']);
    const big = await pro.c.call('POST', '/vocab/lists', { program: 'toeic', title: 'Pro 150', headwords: Array.from({ length: 150 }, (_, i) => `p${i}${uniq()}`) });
    expect(big.status).toBe(201);
    expect(big.body.counts.total).toBe(150);
  });
});
