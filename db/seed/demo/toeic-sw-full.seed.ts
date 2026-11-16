/* eslint-disable no-console -- seed CLI in tiến độ ra stdout như các seed demo khác */
import { eq } from 'drizzle-orm';
import { questionContentSchema, TOEIC_SW_FULL_SETS, TOEIC_SW_IMAGES, type QuestionContent } from '@allingo/schemas';
import type { Db } from '../../src/client.js';
import { catalogSections, catalogTopics } from '../../drizzle/schema/index.js';
import { assertStructure, ensureSeedMedia, loadSectionSpecs, loadSeededQuestions, upsertSeedQuestion, upsertSeedTestSet, type SeedContext, type SeedItem } from './seed-helpers.js';
import type { SeedMediaSource } from './listening-01.seed.js';

/**
 * C7 – đề TOEIC Speaking (11 câu, 20 phút) và Writing (8 câu, 60 phút) ĐẦY ĐỦ mẫu – nội dung tự biên soạn ở
 * `@allingo/schemas/content/toeic-sw-full` (dùng chung API giả lập của web), `source = human`, tranh SVG tự vẽ. Câu của đề đầy đủ
 * không vào danh sách luyện lẻ (GET /programs/{p}/writing-tasks | speaking-tasks loại câu thuộc đề `full`).
 */

/** Nguồn media cho seed:media (apps/api/scripts/seed-media.ts) */
export function toeicSwMediaSources(): Map<string, SeedMediaSource> {
  return new Map<string, SeedMediaSource>(Object.entries(TOEIC_SW_IMAGES).map(([key, img]) => [key, { type: 'svg', svg: img.svg, alt: img.alt }]));
}

export async function seedToeicSwFull(db: Db, adminId: string): Promise<{ testSets: number; questions: number }> {
  const imageIds = new Map<string, string>();
  for (const [key, img] of Object.entries(TOEIC_SW_IMAGES)) {
    imageIds.set(key, await ensureSeedMedia(db, { key, kind: 'image', mimeType: 'image/svg+xml', createdBy: adminId, source: JSON.stringify({ type: 'svg', svg: img.svg, alt: img.alt }), metadata: { bucket: 'media', origin: 'cms', alt: img.alt } }));
  }
  const sections = await db.select({ id: catalogSections.id, code: catalogSections.code }).from(catalogSections).where(eq(catalogSections.programCode, 'toeic'));
  const topics = await db.select({ id: catalogTopics.id, code: catalogTopics.code }).from(catalogTopics);
  const ctx: SeedContext = { adminId, sectionId: new Map(sections.map((s) => [s.code, s.id])), subskillId: new Map(), topicId: new Map(topics.map((t) => [t.code, t.id])) };
  const specs = await loadSectionSpecs(db);
  let questions = 0;
  for (const set of TOEIC_SW_FULL_SETS) {
    const items: SeedItem[] = set.items.map((it) => ({ key: it.key, section: it.section }));
    assertStructure(specs, 'full', set.code, items);
    const existing = await loadSeededQuestions(db, set.items.map((i) => i.key));
    const ids = new Map<string, string>();
    for (const [i, it] of set.items.entries()) {
      const image = it.image ? imageIds.get(it.image) : undefined;
      if (it.image && !image) throw new Error(`[seed:demo] ${set.code}: thiếu ảnh ${it.image}`);
      const content: QuestionContent = questionContentSchema.parse({ ...it.content, ...(image ? { image_asset_id: image } : {}) });
      ids.set(it.key, await upsertSeedQuestion(db, ctx, existing, { key: it.key, number: i + 1, section: it.section, passageId: null, difficulty: it.difficulty, topic: it.topic, content, testCode: set.code, changeNote: 'seed demo – C7 TOEIC Speaking/Writing full test' }));
      questions++;
    }
    await upsertSeedTestSet(db, ctx, { code: set.code, title: set.title, kind: 'full', durationSec: set.duration_sec, items, questionIdByKey: ids });
  }
  console.log(`[seed:demo] toeic-sw-full test_sets=${TOEIC_SW_FULL_SETS.length} questions=${questions} (source=human)`);
  return { testSets: TOEIC_SW_FULL_SETS.length, questions };
}
