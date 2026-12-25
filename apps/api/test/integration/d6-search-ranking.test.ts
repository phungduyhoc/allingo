import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '@allingo/db';
import type { QuestionSearchDoc } from '../../src/modules/catalog/search/question-doc.js';
import { MeiliSearchProvider } from '../../src/modules/catalog/search/meili.provider.js';
import { PgSearchProvider } from '../../src/modules/catalog/search/pg.provider.js';
import { prepareTestDatabase } from './setup.js';

/**
 * Đợt 6 (T10 – S140) – bộ truy vấn chuẩn cho xếp hạng tìm kiếm câu hỏi. Từ khoá là từ tự đặt (không trùng nội dung seed):
 * khớp nguyên từ trước khớp chuỗi con/tiền tố, đề trước lựa chọn, cùng độ liên quan thì câu phát hành mới hơn trước, vẫn chịu
 * sai chính tả. PostgreSQL (dự phòng) chạy luôn; Meilisearch chạy khi MEILISEARCH_TEST_HOST (mặc định localhost:7700) sẵn sàng.
 */
const tag = crypto.randomBytes(3).toString('hex');

describe('Đợt 6 – xếp hạng tìm kiếm PostgreSQL (integration)', () => {
  let conn: ReturnType<typeof createDb>;
  let pg: PgSearchProvider;
  const ids: Record<string, string> = {};

  async function question(key: string, content: Record<string, unknown>, publishedAt: string) {
    const [sec] = await conn.db.execute<{ id: string }>(sql`select id from catalog.sections where program_code = 'toeic' order by code limit 1`);
    const [q] = await conn.db.execute<{ id: string }>(sql`
      insert into catalog.questions (program_code, section_id, question_type_code, status, source)
      values ('toeic', ${sec!.id}, 'mcq_single', 'published', 'human') returning id`);
    const [v] = await conn.db.execute<{ id: string }>(sql`
      insert into catalog.question_versions (question_id, version_no, content, metadata)
      values (${q!.id}, 1, ${JSON.stringify(content)}::jsonb, ${JSON.stringify({ published_at: publishedAt })}::jsonb) returning id`);
    await conn.db.execute(sql`update catalog.questions set current_version_id = ${v!.id} where id = ${q!.id}`);
    ids[key] = q!.id;
  }

  beforeAll(async () => {
    conn = createDb({ url: await prepareTestDatabase(), max: 2 });
    pg = new PgSearchProvider(conn.db);
    const opts = ['Option one', 'Option two', 'Option three', 'Option four'];
    // 1) nguyên từ vs chuỗi con (id ngẫu nhiên – trước Đợt 6 thứ tự phụ thuộc id)
    await question('word', { stem: `Workers praised the vorplex${tag} design.`, options: opts }, '2026-01-01T00:00:00Z');
    await question('substr', { stem: `The supervorplex${tag}ion report was late.`, options: opts }, '2026-09-01T00:00:00Z');
    // 2) đề trước lựa chọn
    await question('inStem', { stem: `Quintar${tag} deliveries arrive on Monday.`, options: opts }, '2026-01-01T00:00:00Z');
    await question('inOptions', { stem: 'Which item was ordered?', options: ['A lamp', `A quintar${tag}`, 'A desk', 'A chair'] }, '2026-09-01T00:00:00Z');
    // 3) cùng độ liên quan → mới phát hành trước
    await question('older', { stem: `Zelvaro${tag} shipments resumed.`, options: opts }, '2026-01-01T00:00:00Z');
    await question('newer', { stem: `Zelvaro${tag} shipments resumed.`, options: opts }, '2026-06-01T00:00:00Z');
  });

  afterAll(async () => {
    const all = Object.values(ids);
    if (all.length) {
      await conn.db.execute(sql`update catalog.questions set current_version_id = null where id in ${sql.raw(`('${all.join("','")}')`)}`);
      await conn.db.execute(sql`delete from catalog.questions where id in ${sql.raw(`('${all.join("','")}')`)}`);
    }
    await conn.sql.end({ timeout: 2 });
  });

  const order = async (q: string) => (await pg.searchQuestions(q, { program: 'toeic' }, 20)).map((h) => h.id);

  it('nguyên từ trong đề đứng trước chuỗi con (dù câu chuỗi con mới hơn)', async () => {
    expect(await order(`vorplex${tag}`)).toEqual([ids.word, ids.substr]);
  });

  it('khớp trong đề đứng trước khớp trong lựa chọn; lựa chọn chỉ khớp chữ (không khớp khoá JSON)', async () => {
    expect(await order(`quintar${tag}`)).toEqual([ids.inStem, ids.inOptions]);
    expect(await order('text')).not.toContain(ids.inOptions);
  });

  it('cùng điểm → câu phát hành mới hơn trước; ký tự đặc biệt không làm lỗi truy vấn', async () => {
    expect(await order(`zelvaro${tag}`)).toEqual([ids.newer, ids.older]);
    await expect(order(`zelvaro${tag} (shipments`)).resolves.toBeInstanceOf(Array);
    await expect(order('100%_[a-z]*')).resolves.toBeInstanceOf(Array);
  });
});

const meiliHost = process.env.MEILISEARCH_TEST_HOST ?? 'http://localhost:7700';
const meiliKey = process.env.MEILISEARCH_TEST_KEY ?? 'masterKey-dev-only';
const meili = new MeiliSearchProvider(meiliHost, meiliKey, `test_rank_${tag}_`);
const meiliUp = await meili.healthy();
// CI có service Meilisearch riêng (cổng 7711) → bắt buộc chạy, không âm thầm bỏ qua
if (process.env.MEILISEARCH_TEST_REQUIRED === '1' && !meiliUp) throw new Error(`Meilisearch test không sẵn sàng ở ${meiliHost}`);

describe.skipIf(!meiliUp)('Đợt 6 – xếp hạng Meilisearch thật (integration)', () => {
  const base = { version_id: 'v', program: 'toeic', section_code: 'part5', question_type: 'mcq_single', topic: null, difficulty: null, passage_excerpt: '', tags: [] };
  const doc = (id: string, stem: string, options: string, publishedAt: string): QuestionSearchDoc => ({ ...base, id, stem, options_text: options, published_at: Date.parse(publishedAt) });

  beforeAll(async () => {
    await meili.upsertQuestions([
      // khớp nguyên từ (trong lựa chọn) vs khớp tiền tố (trong đề): luật cũ (attribute trước exactness) xếp tiền tố trước
      doc('exact-in-options', 'Which item did the customer return?', `A lamp | A vorplex | A desk`, '2026-01-01T00:00:00Z'),
      doc('prefix-in-stem', `Bring your vorplexcoat to the meeting.`, 'Yes | No', '2026-09-01T00:00:00Z'),
      // cùng nội dung → mới hơn trước
      doc('zel-old', 'Zelvaro shipments resumed after the strike.', 'A | B', '2026-01-01T00:00:00Z'),
      doc('zel-new', 'Zelvaro shipments resumed after the strike.', 'A | B', '2026-06-01T00:00:00Z'),
      // sai chính tả vẫn tìm được
      doc('quint', 'Quintarion deliveries arrive on Monday.', 'A | B', '2026-01-01T00:00:00Z'),
    ]);
  }, 60_000);

  afterAll(async () => {
    const { Meilisearch } = await import('meilisearch');
    await new Meilisearch({ host: meiliHost, apiKey: meiliKey }).deleteIndex(`test_rank_${tag}_questions`).waitTask();
  });

  const order = async (q: string) => (await meili.searchQuestions(q, { program: 'toeic' }, 10)).map((h) => h.id);

  it('exactness trước typo/attribute: khớp nguyên từ trong lựa chọn đứng trước tiền tố trong đề', async () => {
    expect((await order('vorplex')).slice(0, 2)).toEqual(['exact-in-options', 'prefix-in-stem']);
  });

  it('cùng độ liên quan → published_at giảm dần; stop word không đổi kết quả', async () => {
    expect((await order('zelvaro shipments')).slice(0, 2)).toEqual(['zel-new', 'zel-old']);
    expect((await order('the zelvaro shipments')).slice(0, 2)).toEqual(['zel-new', 'zel-old']);
  });

  it('vẫn chịu sai chính tả (1 lỗi với từ ≥ 5 ký tự)', async () => {
    expect(await order('quintarian')).toContain('quint');
  });
});
