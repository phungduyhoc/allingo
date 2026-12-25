import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { CreditService } from '../../src/modules/billing/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';
const uniq = () => Math.random().toString(36).slice(2, 8);

interface Task {
  question_id: string;
  question_version_id: string;
  task_type: string;
  keywords: string[];
  word_limit: { min: number; max: number | null };
  scale: string;
  max_score: number;
}

/**
 * Đợt 4 – chấm HSK Writing qua AiGateway (provider mock tất định, grade_writing_hsk): HSK 4 đặt câu (0–3), HSK 5 đoạn văn ~80 chữ
 * (0–5, trần theo số chữ); độ dài đếm theo chữ Hán; quyền grade_writing theo chương trình hsk, credit 5/câu trừ khi chấm xong.
 */
describe('Đợt 4 – HSK Writing AI (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;

  async function learner(): Promise<{ c: ReturnType<typeof client>; userId: string }> {
    const c = client(app);
    expect(
      (
        await c.call('POST', '/auth/register', {
          email: `d4w-${uniq()}@example.com`,
          password: 'Hoc-vien#D4-wQ5n',
          display_name: 'Learner D4W',
          accept_terms: true,
        })
      ).status,
    ).toBe(201);
    const userId = (await c.call('GET', '/me')).body.id as string;
    await dbs.db
      .insert(schema.billingEntitlements)
      .values({
        userId,
        programCode: 'hsk',
        featureCode: 'grade_writing',
        source: 'promo',
        validFrom: new Date(Date.now() - 60_000),
        validTo: null,
      });
    const credits = app.get(CreditService);
    const bal = await credits.balance(userId);
    const [adminRow] = await dbs.db
      .select({ id: schema.iamUsers.id })
      .from(schema.iamUsers)
      .where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
    if (bal !== 100)
      await dbs.db.transaction((tx) =>
        credits.adjust(tx, userId, 100 - bal, { actorId: adminRow!.id, note: 'd4 test' }),
      );
    return { c, userId };
  }

  async function waitGraded(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 60; i++) {
      const r = await c.call('GET', `/submissions/${id}`);
      if (r.body.status === 'graded' || r.body.status === 'failed') return r;
      await new Promise((res) => setTimeout(res, 50));
    }
    throw new Error(`submission ${id} not graded`);
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    app = await bootTestApp();
    dbs = app.get(DbService);
    const admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(
      200,
    );
    expect((await admin.call('PUT', '/admin/flags/ff.catalog.program.hsk', { enabled: true, rules: {} })).status).toBe(
      200,
    );
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('danh sách nhiệm vụ HSK; câu HSK 4 dùng đủ từ → 3/3; đoạn văn HSK 5 đếm theo chữ, ngắn bị trần', async () => {
    const { c, userId } = await learner();
    const list = await c.call('GET', '/programs/hsk/writing-tasks');
    expect(list.status).toBe(200);
    const tasks = list.body.data as Task[];
    const sentence = tasks.find((t) => t.task_type === 'hsk_w_sentence')!;
    const essay = tasks.find((t) => t.task_type === 'hsk_w_essay')!;
    expect(sentence).toMatchObject({ scale: 'points', max_score: 3 });
    expect(essay).toMatchObject({ scale: 'points', max_score: 5, word_limit: { min: 60 } });

    const s = await c.call('POST', '/submissions', {
      program: 'hsk',
      kind: 'writing',
      prompt_ref_type: 'question',
      prompt_ref_id: sentence.question_version_id,
      text_body: `星期天上午，小明把自己的房间${sentence.keywords[0]}得干干净净。`,
    });
    expect(s.status).toBe(202);
    expect(s.body.word_count).toBe(20);
    const gs = await waitGraded(c, s.body.id);
    expect(gs.body.result).toMatchObject({
      scale: 'points',
      max_score: 3,
      overall_score: 3,
      rubric_code: 'hsk_writing_sentence',
    });
    expect(gs.body.credits_charged).toBe(5);

    // 22 chữ, đủ 5 từ: mock cho 1 + 2 = 3; < 40 chữ → trần 2 ở server
    const short = '周末天气好，我和朋友去公园，很放松。';
    const e = await c.call('POST', '/submissions', {
      program: 'hsk',
      kind: 'writing',
      prompt_ref_type: 'question',
      prompt_ref_id: essay.question_version_id,
      text_body: short,
    });
    expect(e.status).toBe(202);
    const ge = await waitGraded(c, e.body.id);
    expect(ge.body.result.overall_score).toBe(2);
    expect(ge.body.result.warnings).toContain('too_short');
    expect(await app.get(CreditService).balance(userId)).toBe(90);

    // Quá ngắn để nhận chấm (< 10 chữ) → 400, không tiêu credit
    const tiny = await c.call('POST', '/submissions', {
      program: 'hsk',
      kind: 'writing',
      prompt_ref_type: 'question',
      prompt_ref_id: essay.question_version_id,
      text_body: '周末很好。',
    });
    expect(tiny.status).toBe(400);
    expect(await app.get(CreditService).balance(userId)).toBe(90);
  });
});
