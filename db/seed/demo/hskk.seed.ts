/* eslint-disable no-console -- seed CLI in tiến độ ra stdout như các seed demo khác */
import { and, eq } from 'drizzle-orm';
import {
  HSKK_FULL_TESTS,
  HSKK_IMAGES,
  HSKK_PRACTICE,
  HSKK_SECTION_OF_PART,
  HSKK_TEST_DURATION_SEC,
  hskkAudioKey,
  hskkSpeakingContent,
  speakingContentSchema,
  type HskkItemSource,
  type HskkLevel,
  type QuestionContent,
} from '@allingo/schemas';
import type { Db } from '../../src/client.js';
import { catalogSections, catalogTopics } from '../../drizzle/schema/index.js';
import type { SeedMediaSource } from './listening-01.seed.js';
import { assertStructure, ensureSeedMedia, loadSectionSpecs, loadSeededQuestions, upsertSeedQuestion, upsertSeedTestSet, type SeedContext, type SeedItem } from './seed-helpers.js';

/**
 * D8 – HSKK (kỳ thi nói HSK) TỰ BIÊN SOẠN (`source = 'human'`, nội dung ở `@allingo/schemas` content/hskk – chờ người bản ngữ
 * duyệt, A360): 2 đề đầy đủ (`kind = full`, chương trình hsk, `level` = hskk_beginner 27 câu | hskk_intermediate 14 câu – làm theo
 * bước ở Exam Mode, `sw_format.kind = hskk`) + ngân hàng luyện 22 câu (không thuộc đề nào – GET /programs/hsk/speaking-tasks).
 * Câu nghe (nhắc lại / nghe trả lời) có audio TTS zh-CN qua `seed:media` (một lượt đọc: câu số lẻ giọng nữ người dẫn
 * zh-CN-XiaoxiaoNeural, số chẵn giọng nam zh-CN-YunxiNeural); tranh 看图说话 là SVG tự vẽ (HSKK_IMAGES). Idempotent theo khoá seed.
 */

export const HSKK_PRACTICE_CODE = 'hskk-practice';
const LEVELS: readonly HskkLevel[] = ['hskk_beginner', 'hskk_intermediate'];
/** Độ khó từ vựng (catalog.difficulty): Sơ cấp ≈ HSK 1–2, Trung cấp ≈ HSK 3–4 */
const DIFFICULTY: Readonly<Record<HskkLevel, 'HSK2' | 'HSK4'>> = { hskk_beginner: 'HSK2', hskk_intermediate: 'HSK4' };
const ALL_ITEMS = (): HskkItemSource[] => [...HSKK_FULL_TESTS.flatMap((t) => t.items), ...HSKK_PRACTICE];

/** TTS zh-CN của câu nghe (một lượt, văn bản đúng như `listen_text`); mục không có câu nghe → null */
export function hskkTtsSource(src: Pick<HskkItemSource, 'listen_text' | 'question_number'>): Extract<SeedMediaSource, { type: 'tts' }> | null {
  if (!src.listen_text) return null;
  return { type: 'tts', segments: [{ speaker: src.question_number % 2 === 1 ? 'N' : 'M1', accent: 'zh', text: src.listen_text }], gap_ms: 0, locale: 'zh-CN' };
}

const imageSource = (key: string) => {
  const img = HSKK_IMAGES[key];
  if (!img) throw new Error(`[seed:demo] HSKK thiếu tranh ${key}`);
  return { type: 'svg' as const, svg: img.svg, alt: img.alt };
};

/** Nguồn media (TTS câu nghe + tranh SVG) theo khoá seed của asset – cho `seed:media` (gộp vào cjkMediaSources) */
export function hskkMediaSources(): Map<string, SeedMediaSource> {
  const out = new Map<string, SeedMediaSource>();
  for (const key of Object.keys(HSKK_IMAGES)) out.set(key, imageSource(key));
  for (const src of ALL_ITEMS()) {
    const tts = hskkTtsSource(src);
    if (tts) out.set(hskkAudioKey(src), tts);
  }
  return out;
}

export interface HskkDemoItem {
  key: string;
  level: HskkLevel;
  section: string;
  topic: string;
  number: number;
  /** Mã đề đầy đủ chứa câu; ngân hàng luyện → HSKK_PRACTICE_CODE */
  testCode: string;
  content: QuestionContent;
}

/**
 * Mọi câu HSKK (2 đề đầy đủ rồi ngân hàng luyện) dạng câu `speaking` đã parse. `audio`/`image`: khoá seed → asset id (thiếu → câu
 * không gắn media – dùng cho kiểm tra nội dung). Đề đầy đủ `listen_policy = once`, ngân hàng luyện `free`.
 */
export function hskkDemoItems(media: { audio?: ReadonlyMap<string, string>; image?: ReadonlyMap<string, string> } = {}): HskkDemoItem[] {
  const one = (src: HskkItemSource, testCode: string, policy: 'once' | 'free'): HskkDemoItem => {
    // Chỉ câu có câu nghe (nhắc lại / nghe trả lời) mới gắn audio
    const audio = src.listen_text ? media.audio?.get(hskkAudioKey(src)) : undefined;
    const image = src.picture ? media.image?.get(src.picture.image) : undefined;
    const content = speakingContentSchema.parse(hskkSpeakingContent(src, { ...(audio ? { audio_asset_id: audio, listen_policy: policy } : {}), ...(image ? { image_asset_id: image } : {}) }));
    return { key: src.key, level: src.level, section: HSKK_SECTION_OF_PART[src.part], topic: src.topic, number: src.question_number, testCode, content };
  };
  return [...HSKK_FULL_TESTS.flatMap((t) => t.items.map((s) => one(s, t.code, 'once'))), ...HSKK_PRACTICE.map((s) => one(s, HSKK_PRACTICE_CODE, 'free'))];
}

export async function seedHskk(db: Db, adminId: string): Promise<{ testSets: number; questions: number }> {
  // Tranh 看图说话 + audio câu nghe (asset `uploading` – seed:media sinh tệp, đổi nguồn → sinh lại, giữ id)
  const image = new Map<string, string>();
  for (const key of Object.keys(HSKK_IMAGES)) {
    const src = imageSource(key);
    image.set(key, await ensureSeedMedia(db, { key, kind: 'image', mimeType: 'image/svg+xml', createdBy: adminId, source: JSON.stringify(src), metadata: { bucket: 'media', origin: 'cms', alt: src.alt } }));
  }
  const audio = new Map<string, string>();
  for (const src of ALL_ITEMS()) {
    const tts = hskkTtsSource(src);
    if (!tts) continue;
    const key = hskkAudioKey(src);
    audio.set(key, await ensureSeedMedia(db, { key, kind: 'audio', mimeType: 'audio/mpeg', createdBy: adminId, source: JSON.stringify(tts), metadata: { bucket: 'media', origin: 'tts', locale: 'zh-CN' }, transcript: tts.segments.map((s) => ({ speaker: '朗读', text: s.text })) }));
  }
  const items = hskkDemoItems({ audio, image });
  const topics = await db.select({ id: catalogTopics.id, code: catalogTopics.code }).from(catalogTopics);
  const existing = await loadSeededQuestions(db, items.map((i) => i.key));
  let testSets = 0;
  for (const level of LEVELS) {
    // Phần thi theo CẤP HSKK (cùng mã ở hai cấp)
    const sections = await db.select({ id: catalogSections.id, code: catalogSections.code }).from(catalogSections).where(and(eq(catalogSections.programCode, 'hsk'), eq(catalogSections.level, level)));
    const ctx: SeedContext = { adminId, sectionId: new Map(sections.map((s) => [s.code, s.id])), subskillId: new Map(), topicId: new Map(topics.map((t) => [t.code, t.id])) };
    const ids = new Map<string, string>();
    for (const it of items.filter((x) => x.level === level)) {
      ids.set(it.key, await upsertSeedQuestion(db, ctx, existing, { key: it.key, number: it.number, section: it.section, passageId: null, difficulty: DIFFICULTY[level], topic: it.topic, content: it.content, testCode: it.testCode, changeNote: it.testCode === HSKK_PRACTICE_CODE ? 'seed demo – D8 HSKK practice bank' : 'seed demo – D8 HSKK full test', program: 'hsk' }));
    }
    for (const test of HSKK_FULL_TESTS.filter((t) => t.level === level)) {
      const seedItems: SeedItem[] = test.items.map((s) => ({ key: s.key, section: HSKK_SECTION_OF_PART[s.part] }));
      assertStructure(await loadSectionSpecs(db, 'hsk', level), 'full', test.code, seedItems, 'per_item');
      await upsertSeedTestSet(db, ctx, { code: test.code, title: test.title, kind: 'full', durationSec: HSKK_TEST_DURATION_SEC[level], items: seedItems, questionIdByKey: ids, program: 'hsk', level });
      testSets++;
    }
  }
  const practice = items.filter((i) => i.testCode === HSKK_PRACTICE_CODE).length;
  console.log(`[seed:demo] hskk test_sets=${testSets} questions=${items.length} (practice=${practice}, audio=${audio.size}, images=${image.size}, source=human)`);
  return { testSets, questions: items.length };
}
