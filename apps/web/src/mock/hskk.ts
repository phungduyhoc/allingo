import { HSKK_FULL_TESTS, HSKK_IMAGES, HSKK_SECTION_OF_PART, HSKK_TEST_DURATION_SEC, hskkSpeakingContent } from '@allingo/schemas/content/hskk/index';
import { HSKK_GRACE_SEC, hskkListenAssets, hskkPlan, hskkWithheldAudio, type HskkPlanItem } from '@allingo/schemas/api/hskk';
import type { ToeicSwDraft } from '@allingo/schemas/api/toeic-sw';
import { questionContentSchema } from '@allingo/schemas/question/content';
import type { MockQuestion, MockTestSet } from './fixtures';
import type { MockAttemptRecord } from './state';

/**
 * D8 – đề HSKK Sơ cấp (27 câu) / Trung cấp (14 câu) đầy đủ trong API giả lập: cùng nội dung seed (`@allingo/schemas` content/hskk,
 * `hskkSpeakingContent` – câu nghe `listen_text` chỉ ở "server"), cùng kế hoạch bước (`hskkPlan`: nghe → chuẩn bị → nói) và quy tắc
 * "nghe một lần" (`hskkWithheldAudio` – URL audio chỉ có trong cửa sổ nghe của bước). Audio câu nghe: tệp WAV demo 0,5 s có sẵn
 * (mock không sinh TTS tiếng Trung); tranh 看图说话: SVG tự vẽ (data URI). Chấm giả lập dùng chung `mockSwResult` (toeic-sw.ts).
 * Cờ `mock.sw_fast` (E2E): nghe 2 s, chuẩn bị 1 s (chỉ câu có chuẩn bị), nói 2 s.
 */

const uid = (n: number, prefix: string) => `${prefix}0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const svgUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const AUDIO = ['q05', 'q06', 'q07', 'q08', 'q09', 'q10'].map((f) => `/demo-audio/listening/${f}.wav`);
/** Thời lượng tệp demo (8 kHz, 16-bit, 8 000 byte) */
const AUDIO_MS = 500;

const SECTION_NAMES: Record<string, { vi: string; en: string }> = {
  hskk_repeat: { vi: 'Nghe nhắc lại · 听后重复', en: 'Listen and repeat · 听后重复' },
  hskk_listen_answer: { vi: 'Nghe trả lời · 听后回答', en: 'Listen and answer · 听后回答' },
  hskk_describe_picture: { vi: 'Nhìn tranh nói · 看图说话', en: 'Describe the picture · 看图说话' },
  hskk_answer_question: { vi: 'Trả lời câu hỏi · 回答问题', en: 'Answer the questions · 回答问题' },
};

export const MOCK_HSKK_TEST_SETS: MockTestSet[] = HSKK_FULL_TESTS.map((test, ti) => {
  const prefix = ti === 0 ? '7b11' : '7b12';
  const questions: MockQuestion[] = test.items.map((src, i) => {
    const audioId = src.listen_text ? uid(300 + i, prefix) : undefined;
    const imageId = src.picture ? uid(600 + i, prefix) : undefined;
    const content = questionContentSchema.parse(hskkSpeakingContent(src, { ...(audioId ? { audio_asset_id: audioId, listen_policy: 'once' as const } : {}), ...(imageId ? { image_asset_id: imageId } : {}) }));
    const image = src.picture ? HSKK_IMAGES[src.picture.image] : undefined;
    return {
      question_id: uid(i + 1, prefix),
      question_version_id: uid(100 + i + 1, prefix),
      section_code: HSKK_SECTION_OF_PART[src.part],
      group_key: null,
      order_no: i + 1,
      content,
      media: [...(audioId ? [{ id: audioId, kind: 'audio', url: AUDIO[i % AUDIO.length]!, duration_ms: AUDIO_MS }] : []), ...(imageId && image ? [{ id: imageId, kind: 'image', url: svgUri(image.svg), duration_ms: null }] : [])],
      passage: null,
      community_correct_rate: 0,
    };
  });
  const sections = [...new Set(questions.map((q) => q.section_code))].map((code) => ({ code, skill: 'speaking', name: SECTION_NAMES[code] ?? { vi: code, en: code }, duration_sec: null, question_count: questions.filter((q) => q.section_code === code).length }));
  return { id: uid(9990 + ti, '7b10'), code: test.code, title: test.title, kind: 'full' as const, level: test.level, is_free: true, locked: false, duration_sec: HSKK_TEST_DURATION_SEC[test.level], question_count: questions.length, skills: ['speaking'], sections, questions };
});

export const isHskkTestSet = (t: MockTestSet | undefined): boolean => !!t && MOCK_HSKK_TEST_SETS.some((x) => x.id === t.id);

const planItems = (t: MockTestSet): HskkPlanItem[] => t.questions.map((q) => ({ question_id: q.question_id, section_code: q.section_code, content: q.content, audio_ms: q.media.find((m) => m.kind === 'audio')?.duration_ms ?? null }));

/** Kế hoạch bước như API (`ToeicSwService.prepare` – kind hskk); `fast` (E2E) rút ngắn đồng hồ */
export function mockHskkDraft(t: MockTestSet, fast: boolean): ToeicSwDraft | null {
  const items = planItems(t);
  const plan = hskkPlan(t.level ?? null, items);
  if (!plan) return null;
  const steps = fast ? plan.steps.map((s) => ({ ...s, listen_sec: s.listen_sec ? 2 : 0, prep_sec: s.prep_sec ? 1 : 0, response_sec: 2 })) : plan.steps;
  return { kind: 'hskk', skill: 'speaking', grace_sec: HSKK_GRACE_SEC, steps, started_at: {}, after_skills: false, level: plan.level, listen_assets: hskkListenAssets(steps, items) };
}

/** Exam Mode đang làm: asset audio không được cấp URL (ngoài cửa sổ nghe của bước) – GET /attempts/{id} và /media */
export function mockHskkWithheld(a: MockAttemptRecord): Set<string> {
  if (a.sw?.kind !== 'hskk' || a.mode !== 'exam' || a.status !== 'in_progress') return new Set();
  return hskkWithheldAudio(a.sw, a.started_at, Date.now());
}
