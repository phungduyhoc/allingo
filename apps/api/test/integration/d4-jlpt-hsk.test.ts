import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq, inArray, like, or } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { JLPT_N3_MINI_01, HSK3_MINI_01, RUBY_RE, hasRuby, keyAnswerOf, rubyToPlain, type AnswerInput, type QuestionContent } from '@allingo/schemas';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';
const uniq = () => Math.random().toString(36).slice(2, 8);

interface PublicQ {
  question_id: string;
  question_version_id: string;
  section_code: string;
  content: Record<string, unknown> & { type: string };
}

/**
 * Đợt 4 – JLPT N3 / HSK 3 (integration, Postgres/Redis thật): đề mini tự biên soạn của seed demo (`seedCjkTests`, chạy trong
 * setup) làm ở Exam Mode → quy đổi điểm theo cấp đề (JLPT N3: ba phần × 60, sàn 19; HSK 3: ba phần × 100), đỗ/trượt ước tính;
 * HSK 3 書写 gồm sắp xếp câu + gõ chữ Hán (tự chấm) – chữ đích không lộ trong nội dung công khai khi làm bài.
 */
describe('Đợt 4 – đề JLPT N3 / HSK 3 (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;

  async function learner(): Promise<ReturnType<typeof client>> {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d4-${uniq()}@example.com`, password: 'Hoc-vien#D4-pX7m', display_name: 'Learner D4', accept_terms: true })).status).toBe(201);
    return c;
  }

  /** Nội dung đầy đủ (có đáp án) theo question_version_id */
  async function contentsOf(qs: readonly PublicQ[]): Promise<Map<string, QuestionContent>> {
    const rows = await dbs.db
      .select({ id: schema.catalogQuestionVersions.id, content: schema.catalogQuestionVersions.content })
      .from(schema.catalogQuestionVersions)
      .where(inArray(schema.catalogQuestionVersions.id, qs.map((q) => q.question_version_id)));
    return new Map<string, QuestionContent>(rows.map((r) => [r.id, r.content]));
  }

  /** Câu sai có chủ đích: trắc nghiệm chọn phương án khác đáp án */
  const wrong = (c: QuestionContent): AnswerInput => (c.type === 'mcq_single' ? { type: 'mcq_single', selected: c.options.find((o) => o.key !== c.answer_key.correct)!.key } : keyAnswerOf(c)!);

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    app = await bootTestApp();
    dbs = app.get(DbService);
    const admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
    for (const key of ['ff.catalog.program.jlpt', 'ff.catalog.program.hsk']) expect((await admin.call('PUT', `/admin/flags/${key}`, { enabled: true, rules: {} })).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('chương trình JLPT/HSK "học được" khi bật cờ + có đề; danh sách đề có cấp', async () => {
    const me = await learner();
    const programs = (await me.call('GET', '/programs')).body as Array<{ code: string; status: string }>;
    expect(programs.find((p) => p.code === 'jlpt')?.status).toBe('available');
    expect(programs.find((p) => p.code === 'hsk')?.status).toBe('available');
    const sets = (await me.call('GET', '/programs/jlpt/test-sets?limit=100')).body.data as Array<{ code: string; level: string; kind: string; question_count: number }>;
    expect(sets.find((s) => s.code === 'jlpt-n3-full-01')).toMatchObject({ level: 'N3', kind: 'full', question_count: 102 });
    expect(sets.find((s) => s.code === 'jlpt-n3-mini-01')).toMatchObject({ level: 'N3', kind: 'mini', question_count: 17 });
    const hsk = (await me.call('GET', '/programs/hsk/test-sets?limit=100')).body.data as Array<{ code: string; question_count: number }>;
    expect(hsk.find((s) => s.code === 'hsk3-full-01')?.question_count).toBe(80);
  });

  it('JLPT N3 mini Exam Mode: điểm ba phần × 60, tổng /180, đỗ khi ≥ 95 và mọi phần ≥ 19', async () => {
    const me = await learner();
    const sets = (await me.call('GET', '/programs/jlpt/test-sets?limit=100')).body.data as Array<{ id: string; code: string }>;
    const set = sets.find((s) => s.code === JLPT_N3_MINI_01.code)!;
    const a = await me.call('POST', '/attempts', { program: 'jlpt', test_set_id: set.id, mode: 'exam' }, { 'idempotency-key': `d4-${uniq()}` });
    expect(a.status).toBe(201);
    const qs = a.body.questions as PublicQ[];
    expect(qs).toHaveLength(17);
    const contents = await contentsOf(qs);
    // Sai một câu Nghe (l07), còn lại đúng hết
    const answers = qs.map((q) => {
      const c = contents.get(q.question_version_id)!;
      return { question_id: q.question_id, answer: q.section_code === 'listening' && (c.tags ?? []).includes('jlpt.listening.m2') ? wrong(c) : keyAnswerOf(c)! };
    });
    expect((await me.call('PUT', `/attempts/${a.body.id}/answers`, { answers })).status).toBe(204);
    const res = await me.call('POST', `/attempts/${a.body.id}/submit`);
    expect(res.status).toBe(200);
    // Kiến thức ngôn ngữ 8/8 → 60; Đọc 4/4 → 60; Nghe 4/5 → 48 → tổng 168
    expect(res.body.scale).toMatchObject({ program: 'jlpt', unit: 'points', implemented: true, level: 'N3', total: 168, total_max: 180, pass_mark: 95, passed: true, partial: false });
    expect(res.body.scale.sections).toMatchObject({ language_knowledge: { scaled: 60, max: 60, min_pass: 19 }, reading: { scaled: 60 }, listening: { scaled: 48, raw: { correct: 4, total: 5 } } });
    expect(res.body.scaled_score).toBe(168);
    expect(res.body.by_section).toMatchObject({ vocab: { score: 60 }, grammar: { score: 60 }, reading: { score: 60 }, listening: { score: 48 } });
    expect(res.body.by_skill.listening).toMatchObject({ scaled: 48 });
    // D8: transcript Xem lại có furigana ở `segments[].ruby`; `text` và thân passage chỉ là văn bản thường (không lộ ngoặc chú âm)
    const review = await me.call('GET', `/attempts/${a.body.id}/review`);
    expect(review.status).toBe(200);
    type ReviewItem = { question: { section_code: string; passage: { body: string | null } | null }; transcript_highlight: { segments?: Array<{ text: string; ruby?: string }> } | null };
    const listening = (review.body.items as ReviewItem[]).filter((i) => i.question.section_code === 'listening');
    expect(listening).toHaveLength(5);
    const segs = listening.flatMap((i) => i.transcript_highlight?.segments ?? []);
    expect(segs.some((s) => rubyToPlain(s.ruby ?? '') === s.text && hasRuby(s.ruby))).toBe(true);
    for (const s of segs) expect(hasRuby(s.text), s.text).toBe(false);
    for (const i of listening) expect(hasRuby(i.question.passage?.body), i.question.passage?.body ?? '').toBe(false);
  });

  it('HSK 3 mini: sắp xếp câu + gõ chữ Hán tự chấm, chữ đích ẩn khi làm bài; tổng /300', async () => {
    const me = await learner();
    const sets = (await me.call('GET', '/programs/hsk/test-sets?limit=100')).body.data as Array<{ id: string; code: string }>;
    const set = sets.find((s) => s.code === HSK3_MINI_01.code)!;
    const a = await me.call('POST', '/attempts', { program: 'hsk', test_set_id: set.id, mode: 'exam' }, { 'idempotency-key': `d4-${uniq()}` });
    expect(a.status).toBe(201);
    const qs = a.body.questions as PublicQ[];
    expect(qs).toHaveLength(14);
    const hw = qs.find((q) => q.content.type === 'handwriting')!;
    expect(hw.content).toMatchObject({ reading: 'guān', script: 'hanzi' });
    expect(hw.content).not.toHaveProperty('target');
    expect(hw.content).not.toHaveProperty('answer_key');
    const contents = await contentsOf(qs);
    // Viết: câu sắp xếp đúng, chữ Hán gõ sai; Nghe + Đọc đúng hết
    const answers = qs.map((q) => {
      const c = contents.get(q.question_version_id)!;
      const answer: AnswerInput = c.type === 'handwriting' ? { type: 'handwriting', text: '关系' } : keyAnswerOf(c)!;
      return { question_id: q.question_id, answer };
    });
    expect((await me.call('PUT', `/attempts/${a.body.id}/answers`, { answers })).status).toBe(204);
    const res = await me.call('POST', `/attempts/${a.body.id}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.scale).toMatchObject({ program: 'hsk', level: '3', total: 250, total_max: 300, pass_mark: 180, passed: true });
    expect(res.body.scale.sections).toMatchObject({ listening: { scaled: 100 }, reading: { scaled: 100 }, writing: { scaled: 50, raw: { correct: 1, total: 2 } } });
    expect(res.body.by_question_type.handwriting).toMatchObject({ correct: 0, total: 1 });
    expect(res.body.by_question_type.ordering).toMatchObject({ correct: 1, total: 1 });
    // Xem lại: đáp án đúng của câu viết chữ trả sau khi nộp
    const review = await me.call('GET', `/attempts/${a.body.id}/review`);
    expect(review.status).toBe(200);
    expect(JSON.stringify(review.body)).toContain('关');
  });

  it('D8 – chép chính tả JLPT/HSK: câu theo chữ (4–40), nhóm chú âm nhận cách đọc kana, đáp án không lộ trước khi chấm', async () => {
    type Seg = { speaker: string | null; text: string; ruby?: string; start_ms?: number; end_ms?: number };
    const A = schema.catalogMediaAssets;
    // Lời thoại seed chưa có mốc thời gian (seed:media không chạy trong test) → gắn mốc + URL ngoài như seed:media, khôi phục sau
    const assets = await dbs.db
      .select({ id: A.id, status: A.status, externalUrl: A.externalUrl, durationMs: A.durationMs, transcript: A.transcript })
      .from(A)
      .where(or(like(A.checksum, 'seed:jlpt:%:audio'), like(A.checksum, 'seed:hsk:%:audio')));
    expect(assets.length).toBeGreaterThan(28);
    const timed = new Map<string, Seg[]>();
    /** Đoạn transcript của câu chép chính tả `<question_version_id>:<chỉ số>` (qua passage audio của câu) */
    const segmentOf = async (itemId: string): Promise<Seg> => {
      const [versionId, idx] = itemId.split(':');
      const [row] = await dbs.db
        .select({ asset: schema.catalogPassages.mediaAssetId })
        .from(schema.catalogQuestionVersions)
        .innerJoin(schema.catalogQuestions, eq(schema.catalogQuestions.id, schema.catalogQuestionVersions.questionId))
        .innerJoin(schema.catalogPassages, eq(schema.catalogPassages.id, schema.catalogQuestions.passageId))
        .where(eq(schema.catalogQuestionVersions.id, versionId!));
      return timed.get(row!.asset!)![Number(idx)]!;
    };
    const kanaOf = (ruby: string) => ruby.replace(new RegExp(RUBY_RE.source, 'g'), '$2');
    try {
      for (const a of assets) {
        const segs = (a.transcript as Seg[]).map((s, i) => ({ ...s, start_ms: i * 3000, end_ms: i * 3000 + 2500 }));
        timed.set(a.id, segs);
        await dbs.db.update(A).set({ status: 'ready', externalUrl: `https://media.example.test/d8/${a.id}.mp3`, durationMs: segs.length * 3000, transcript: segs }).where(eq(A.id, a.id));
      }
      const me = await learner();
      const jlpt = await me.call('GET', '/programs/jlpt/dictation-items?limit=30');
      expect(jlpt.status).toBe(200);
      const items = jlpt.body.data as Array<{ id: string; unit: string; word_count: number }>;
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((i) => i.unit === 'char' && i.word_count >= 4 && i.word_count <= 40)).toBe(true);
      expect(JSON.stringify(items)).not.toContain('ruby');
      // Câu có chữ Hán: gõ toàn bộ bằng kana → đúng; gõ chữ Hán (bản thường) → đúng
      let target: { id: string; seg: Seg } | null = null;
      for (const it of items) {
        const seg = await segmentOf(it.id);
        if (hasRuby(seg.ruby)) {
          target = { id: it.id, seg };
          break;
        }
      }
      expect(target).not.toBeNull();
      const { id, seg } = target!;
      expect(JSON.stringify(items)).not.toContain(seg.text);
      const kana = await me.call('POST', '/dictation/check', { item_id: id, text: kanaOf(seg.ruby!) });
      expect(kana.status).toBe(200);
      expect(kana.body).toMatchObject({ unit: 'char', score: 1, is_correct: true, reference_text: seg.text, extra: [] });
      expect((kana.body.words as Array<{ ruby?: string }>).some((w) => !!w.ruby)).toBe(true);
      expect((await me.call('POST', '/dictation/check', { item_id: id, text: seg.text })).body).toMatchObject({ score: 1, is_correct: true });

      // HSK: chữ Hán so khớp chính xác theo chữ
      const hsk = await me.call('GET', '/programs/hsk/dictation-items?limit=5');
      expect(hsk.status).toBe(200);
      const h = (hsk.body.data as Array<{ id: string; unit: string }>)[0]!;
      expect(h.unit).toBe('char');
      const hseg = await segmentOf(h.id);
      expect((await me.call('POST', '/dictation/check', { item_id: h.id, text: hseg.text })).body).toMatchObject({ unit: 'char', score: 1, is_correct: true });
    } finally {
      for (const a of assets) await dbs.db.update(A).set({ status: a.status, externalUrl: a.externalUrl, durationMs: a.durationMs, transcript: a.transcript }).where(eq(A.id, a.id));
    }
  });
});
