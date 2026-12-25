/* eslint-disable no-console -- seed CLI in tiến độ ra stdout như các seed demo khác */
import { and, eq, sql } from 'drizzle-orm';
import {
  CJK_FULL_TESTS,
  CJK_TESTS,
  JLPT_SPEAKING_N3,
  hasRuby,
  jlptRetellAudioKey,
  markCount,
  questionContentSchema,
  rubyToPlain,
  type CjkGroup,
  type CjkScriptSegment,
  type CjkTest,
  type JlptSpeakingSource,
} from '@allingo/schemas';
import type { Db } from '../../src/client.js';
import {
  billingFeatureFlags,
  catalogPassages,
  catalogSections,
  catalogSubskills,
  catalogTopics,
} from '../../drizzle/schema/index.js';
import {
  assertStructure,
  ensureSeedMedia,
  loadSectionSpecs,
  loadSeededQuestions,
  upsertSeedQuestion,
  upsertSeedTestSet,
  type SeedContext,
  type SeedItem,
} from './seed-helpers.js';
import type { SeedMediaSource } from './listening-01.seed.js';
import type { ScriptSegment } from './toeic-listening-01.js';
import { hskkMediaSources } from './hskk.seed.js';

/**
 * Đợt 4 – đề JLPT N3 và HSK 3 tự biên soạn (nội dung: `packages/schemas/src/content/cjk/`, dùng chung với web mock): mỗi chương
 * trình một đề đầy đủ + một đề mini (tập con nhóm câu của đề đầy đủ – không nhân bản câu). Phần thi theo CẤP (`catalog.sections`
 * có `level`); `catalog.test_sets.level` = N3 / 3 quyết định cách quy đổi điểm. Mỗi câu nghe một lời thoại TTS tiếng Nhật/Trung
 * (`seed:media`). Seed demo bật cờ ra mắt `ff.catalog.program.jlpt|hsk` (seed core vẫn tắt). Nội dung chờ người duyệt bản ngữ (A360).
 */

const GAP_BETWEEN_TURNS_MS = 500;
const DIFFICULTY = { jlpt: 'B1', hsk: 'A2' } as const;

const audioKey = (test: CjkTest, group: CjkGroup) => `${test.program}:${group.group_key}:audio`;
const accentOf = (test: CjkTest): ScriptSegment['accent'] => (test.locale === 'ja-JP' ? 'ja' : 'zh');
/** D8: bản chú âm của lời thoại (chỉ khi có `{漢字|かな}`) – TTS và thân passage luôn dùng bản thường */
const rubyOf = (s: CjkScriptSegment): { ruby?: string } => (hasRuby(s.text) ? { ruby: s.text } : {});
const ttsSource = (
  test: CjkTest,
  segments: readonly CjkScriptSegment[],
): Extract<SeedMediaSource, { type: 'tts' }> => ({
  type: 'tts',
  // Văn bản thường như trước D8 → khoá cache TTS không đổi; `ruby` chỉ đi vào transcript có mốc thời gian (seed:media)
  segments: segments.map((s) => ({
    speaker: s.speaker,
    accent: accentOf(test),
    text: rubyToPlain(s.text),
    ...rubyOf(s),
  })),
  gap_ms: GAP_BETWEEN_TURNS_MS,
  locale: test.locale,
});

/**
 * D8 – audio đoạn nghe của bài luyện nói JLPT "nghe rồi kể lại": một lượt người dẫn (N → ja-JP-NanamiNeural) đọc bản BỎ chú âm;
 * bản chú âm chỉ vào transcript (không UI/AI nào nhận ngoặc {…|…}). Bài không phải retell → null.
 */
export function jlptRetellTtsSource(src: JlptSpeakingSource): Extract<SeedMediaSource, { type: 'tts' }> | null {
  if (src.task !== 'retell' || !src.listen_text) return null;
  return { type: 'tts', segments: [{ speaker: 'N', accent: 'ja', text: rubyToPlain(src.listen_text), ...(hasRuby(src.listen_text) ? { ruby: src.listen_text } : {}) }], gap_ms: 0, locale: 'ja-JP' };
}

/**
 * Nguồn media (TTS từng lời thoại) theo khoá seed của asset – cho `seed:media`; D8: + đoạn nghe của bài luyện nói JLPT kể lại,
 * + câu nghe TTS zh-CN và tranh SVG của HSKK (hskkMediaSources)
 */
export function cjkMediaSources(): Map<string, SeedMediaSource> {
  const out = new Map<string, SeedMediaSource>();
  for (const test of CJK_FULL_TESTS)
    for (const g of test.groups)
      if (g.passage?.kind === 'audio_script') out.set(audioKey(test, g), ttsSource(test, g.passage.segments));
  for (const src of JLPT_SPEAKING_N3) {
    const tts = jlptRetellTtsSource(src);
    if (tts) out.set(jlptRetellAudioKey(src), tts);
  }
  for (const [key, src] of hskkMediaSources()) out.set(key, src);
  return out;
}

async function contextFor(db: Db, adminId: string, program: string, level: string): Promise<SeedContext> {
  const sections = await db
    .select({ id: catalogSections.id, code: catalogSections.code })
    .from(catalogSections)
    .where(and(eq(catalogSections.programCode, program), eq(catalogSections.level, level)));
  const subskills = await db
    .select({ id: catalogSubskills.id, code: catalogSubskills.code })
    .from(catalogSubskills)
    .where(eq(catalogSubskills.programCode, program));
  const topics = await db.select({ id: catalogTopics.id, code: catalogTopics.code }).from(catalogTopics);
  return {
    adminId,
    sectionId: new Map(sections.map((s) => [s.code, s.id])),
    subskillId: new Map(subskills.map((s) => [s.code, s.id])),
    topicId: new Map(topics.map((t) => [t.code, t.id])),
  };
}

/** Câu + đoạn văn/lời thoại của đề đầy đủ (idempotent theo khoá seed); trả id câu theo khoá */
async function seedFullQuestions(db: Db, ctx: SeedContext, test: CjkTest): Promise<Map<string, string>> {
  const keys = test.groups.flatMap((g) => g.questions.map((q) => q.key));
  const existing = await loadSeededQuestions(db, keys);
  const ids = new Map<string, string>();
  let number = 0;
  for (const g of test.groups) {
    let passageId: string | null = null;
    const p = g.passage;
    if (p) {
      let mediaAssetId: string | null = null;
      let body: string;
      if (p.kind === 'audio_script') {
        mediaAssetId = await ensureSeedMedia(db, {
          key: audioKey(test, g),
          kind: 'audio',
          mimeType: 'audio/mpeg',
          createdBy: ctx.adminId,
          source: JSON.stringify(ttsSource(test, p.segments)),
          metadata: { bucket: 'media', origin: 'tts', locale: test.locale },
          // Transcript hiển thị/chấm: text thường + `ruby` (nếu có); thân passage chỉ văn bản thường – không UI/AI nào nhận `{…|…}`
          transcript: p.segments.map((x) => ({ speaker: x.name, text: rubyToPlain(x.text), ...rubyOf(x) })),
        });
        body = p.segments.map((x) => `${x.name}：${rubyToPlain(x.text)}`).join('\n');
      } else {
        body = p.body;
      }
      const values = {
        programCode: test.program,
        kind: p.kind,
        title: p.title,
        body,
        mediaAssetId,
        // Tiếng Nhật/Trung không cách từ – đếm ký tự chữ (A362)
        wordCount: [...body].filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length,
        difficulty: DIFFICULTY[test.program],
        topicId: null,
        source: 'human' as const,
        status: 'published' as const,
        createdBy: ctx.adminId,
      };
      const prior = g.questions.map((q) => existing.get(q.key)?.passageId).find(Boolean);
      if (prior) {
        await db
          .update(catalogPassages)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(catalogPassages.id, prior));
        passageId = prior;
      } else {
        const [row] = await db.insert(catalogPassages).values(values).returning({ id: catalogPassages.id });
        passageId = row!.id;
      }
    }
    for (const q of g.questions) {
      number += 1;
      const id = await upsertSeedQuestion(db, ctx, existing, {
        key: q.key,
        number,
        section: g.section_code,
        passageId,
        difficulty: DIFFICULTY[test.program],
        content: questionContentSchema.parse(q.content),
        testCode: test.code,
        changeNote: `seed demo – Đợt 4 ${test.program.toUpperCase()} ${test.level}`,
        program: test.program,
      });
      ids.set(q.key, id);
    }
  }
  return ids;
}

const itemsOf = (test: CjkTest): SeedItem[] =>
  test.groups.flatMap((g) =>
    g.questions.map((q) => ({
      key: q.key,
      section: g.section_code,
      group_key: g.questions.length > 1 || g.passage ? g.group_key : null,
      marks: markCount(questionContentSchema.parse(q.content)),
    })),
  );

/** Seed đề JLPT N3 + HSK 3 (đầy đủ + mini) và bật cờ ra mắt hai chương trình cho môi trường demo */
export async function seedCjkTests(
  db: Db,
  adminId: string,
): Promise<Array<{ code: string; testSetId: string; questions: number }>> {
  const out: Array<{ code: string; testSetId: string; questions: number }> = [];
  const idsByProgram = new Map<string, Map<string, string>>();
  for (const test of CJK_TESTS) {
    const ctx = await contextFor(db, adminId, test.program, test.level);
    if (test.kind === 'full') idsByProgram.set(`${test.program}:${test.level}`, await seedFullQuestions(db, ctx, test));
    const ids = idsByProgram.get(`${test.program}:${test.level}`);
    if (!ids) throw new Error(`[seed:demo] ${test.code}: chưa seed đề đầy đủ cùng cấp`);
    const items = itemsOf(test);
    assertStructure(await loadSectionSpecs(db, test.program, test.level), test.kind, test.code, items, 'per_item');
    const testSetId = await upsertSeedTestSet(db, ctx, {
      code: test.code,
      title: test.title,
      kind: test.kind,
      durationSec: test.duration_sec,
      items,
      questionIdByKey: ids,
      program: test.program,
      level: test.level,
    });
    out.push({ code: test.code, testSetId, questions: items.length });
    console.log(
      `[seed:demo] ${test.code} questions=${items.length} (${test.program} ${test.level} ${test.kind}, source=human)`,
    );
  }
  for (const key of ['ff.catalog.program.jlpt', 'ff.catalog.program.hsk']) {
    await db
      .insert(billingFeatureFlags)
      .values({ key, enabled: true, rules: {} })
      .onConflictDoUpdate({ target: billingFeatureFlags.key, set: { enabled: true, updatedAt: sql`now()` } });
    console.log(`[seed:demo] ${key} = true (demo)`);
  }
  return out;
}
