import { IELTS_FULL_01 } from '@allingo/schemas/content/ielts-full/index';
import { IELTS_WS_GRACE_SEC, ieltsWsPlan, isIeltsWsSection, type IeltsWsResult } from '@allingo/schemas/api/ielts-ws';
import { swStepSkill, toeicSwWindows, type ToeicSwDraft, type ToeicSwFormat, type ToeicSwItem } from '@allingo/schemas/api/toeic-sw';
import { countEssayWords } from '@allingo/schemas/api/writing';
import { questionContentSchema } from '@allingo/schemas/question/content';
import type { MockQuestion, MockTestSet } from './fixtures';
import { IELTS_LISTENING_01_SET, IELTS_READING_ACADEMIC_01_SET } from './ielts-fixtures';
import type { MockAttemptRecord } from './state';

/**
 * Đợt 2 – đề IELTS 4 kỹ năng `ielts-full-01` của web mock (bám hợp đồng API – IeltsFullService): L/R dùng lại câu mock của hai đề C3,
 * W/S từ nội dung dùng chung (`IELTS_FULL_01.ws_items`). Đồng hồ kỹ năng L/R (mockSectionClock) rồi bước W/S (`sw.kind = ielts_ws`,
 * `after_skills`). Chấm W/S GIẢ LẬP theo luật (không AI): "đang chấm" ~1,5 s rồi band theo số từ / độ dài ghi âm.
 */

const uid = (n: number) => `77830000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const svgUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
/** Mock: chấm W/S xong sau ~1,5 s kể từ lúc nộp */
const GRADING_MS = 1500;

function buildSet(): MockTestSet {
  const images = new Map(IELTS_FULL_01.images.map((im) => [im.placeholder_id, im]));
  const ws: MockQuestion[] = IELTS_FULL_01.ws_items.map((it, i) => {
    const content = questionContentSchema.parse(it.content);
    const image = 'image_asset_id' in content && content.image_asset_id ? images.get(content.image_asset_id) : undefined;
    return {
      question_id: uid(i + 1),
      question_version_id: uid(101 + i),
      section_code: it.section,
      group_key: null,
      order_no: 0,
      content,
      media: image ? [{ id: image.placeholder_id, kind: 'image', url: svgUrl(image.svg), duration_ms: null }] : [],
      passage: null,
      community_correct_rate: 50,
    };
  });
  const lr = [...IELTS_LISTENING_01_SET.questions, ...IELTS_READING_ACADEMIC_01_SET.questions];
  const questions = [...lr, ...ws].map((q, i) => ({ ...q, order_no: i + 1 }));
  const label = (code: string) => (code.startsWith('writing_') ? `Writing Task ${code.slice(-1)}` : `Speaking Part ${code.slice(-1)}`);
  const sections: MockTestSet['sections'] = [
    // Như seed core: Listening 4 × 450 s, Reading 3 × 1.200 s (đồng hồ kỹ năng của mock theo thời lượng section)
    ...IELTS_LISTENING_01_SET.sections.map((s) => ({ ...s, duration_sec: 450 })),
    ...IELTS_READING_ACADEMIC_01_SET.sections.map((s) => ({ ...s, duration_sec: 1200 })),
    ...ws.map((q) => ({ code: q.section_code, skill: q.section_code.startsWith('writing_') ? 'writing' : 'speaking', name: { vi: label(q.section_code), en: label(q.section_code) }, duration_sec: null, question_count: 1 })),
  ];
  return {
    id: uid(998),
    code: IELTS_FULL_01.code,
    title: IELTS_FULL_01.title,
    kind: 'full',
    level: IELTS_FULL_01.level,
    is_free: true,
    locked: false,
    duration_sec: IELTS_FULL_01.duration_sec,
    question_count: 80,
    skills: ['listening', 'reading', 'writing', 'speaking'],
    sections,
    questions,
  };
}

export const IELTS_FULL4_SET: MockTestSet = buildSet();
export const isIeltsFull4Set = (t: MockTestSet | undefined): boolean => !!t && t.id === IELTS_FULL4_SET.id;

/** Kế hoạch bước W/S (như API); `fast` (E2E): Writing 40 s, Speaking chuẩn bị 1 s / nói 3 s */
export function mockIeltsWsDraft(t: MockTestSet, fast: boolean): ToeicSwDraft | null {
  const steps = ieltsWsPlan(t.questions.map((q) => ({ question_id: q.question_id, section_code: q.section_code, content: q.content })));
  if (!steps) return null;
  const timed = fast ? steps.map((s) => (s.skill === 'writing' ? { ...s, response_sec: 40 } : { ...s, prep_sec: s.prep_sec ? 1 : 0, response_sec: 3 })) : steps;
  return { kind: 'ielts_ws', skill: 'writing', grace_sec: IELTS_WS_GRACE_SEC, steps: timed, started_at: {}, after_skills: true, auto: null };
}

/** Mốc bắt đầu bước đầu khi chưa ghi nhận: hết giờ phần L/R (`lrEndsAt`) nếu đã qua, chưa tới → null */
export function mockWsFirstStart(sw: ToeicSwDraft, lrEndsAt: string | null): string | null {
  if (!sw.after_skills) return null;
  return lrEndsAt && Date.now() >= Date.parse(lrEndsAt) ? lrEndsAt : null;
}

export function mockWsFormat(sw: ToeicSwDraft, firstStart: string | null): ToeicSwFormat {
  const w = toeicSwWindows(sw, firstStart, Date.now());
  return { kind: 'ielts_ws', skill: swStepSkill(sw, sw.steps[w.current_step] ?? sw.steps[0]!), grace_sec: sw.grace_sec, steps: w.steps, current_step: w.current_step, after_skills: true };
}

/** step_start: bước đầu sau L/R (giữ mốc hết giờ nếu đã quá), các bước sau chỉ khi bước trước đã bắt đầu */
export function mockWsStartStep(a: MockAttemptRecord, key: string, firstStart: string | null): void {
  const sw = a.sw!;
  const i = sw.steps.findIndex((s) => s.key === key);
  if (i < 0 || sw.started_at[key]) return;
  if (i === 0) {
    const now = new Date().toISOString();
    sw.started_at = { ...sw.started_at, [key]: firstStart && firstStart < now ? firstStart : now };
    return;
  }
  if (!toeicSwWindows(sw, firstStart, Date.now()).steps[i - 1]?.started_at) return;
  sw.started_at = { ...sw.started_at, [key]: new Date().toISOString() };
}

/** Bước của câu W/S đã khoá (null = nhận đáp án; lần lưu đầu của bước chưa bắt đầu = bắt đầu bước đó) */
export function mockWsLockedStep(a: MockAttemptRecord, questionId: string, firstStart: string | null): string | null {
  const sw = a.sw!;
  const i = sw.steps.findIndex((s) => s.question_ids.includes(questionId));
  if (i < 0) return null;
  const key = sw.steps[i]!.key;
  if (!sw.started_at[key]) mockWsStartStep(a, key, firstStart);
  const w = toeicSwWindows(sw, firstStart, Date.now()).steps[i]!;
  return !w.started_at || w.locked ? key : null;
}

export const mockWsStepsStarted = (a: MockAttemptRecord): boolean => !!a.sw && a.sw.kind === 'ielts_ws' && !!a.sw.started_at[a.sw.steps[0]!.key];
export const isWsQuestion = (q: Pick<MockQuestion, 'section_code'>) => isIeltsWsSection(q.section_code);

const roundBand = (mean: number) => {
  const base = Math.floor(mean);
  const frac = Math.round((mean - base) * 100) / 100;
  return frac < 0.25 ? base : frac < 0.75 ? base + 0.5 : base + 1;
};

/**
 * Kết quả W/S giả lập: Task đủ số từ tối thiểu → 6.5, ngắn hơn → 5; Part nói ≥ 25 % thời gian → 6, ngắn hơn → 5; bỏ trống 0. Band
 * Writing (Task 2 × 2), Speaking (trung bình các Part), overall 4 kỹ năng – cùng quy tắc API.
 */
export function mockIeltsWsResult(a: MockAttemptRecord, t: MockTestSet, recordingMs: (id: string) => number | null, lrBands: { listening: number | null; reading: number | null }): IeltsWsResult {
  const sw = a.sw!;
  const done = !!a.submitted_at && Date.now() - Date.parse(a.submitted_at) >= GRADING_MS;
  const items: ToeicSwItem[] = t.questions.filter(isWsQuestion).map((q) => {
    const step = sw.steps.find((s) => s.question_ids.includes(q.question_id));
    const number = step ? (step.numbers[step.question_ids.indexOf(q.question_id)] ?? 1) : 1;
    const ans = a.answers[q.question_id]?.answer;
    const base = { question_id: q.question_id, question_version_id: q.question_version_id, number, section_code: q.section_code, task_type: 'task_type' in q.content ? String(q.content.task_type) : '', max_score: 9, submission_id: null, error_code: null };
    let band: number | null = null;
    if (ans?.type === 'essay' && ans.text.trim()) {
      const min = q.content.type === 'essay' ? (q.content.word_limit?.min ?? 150) : 150;
      band = countEssayWords(ans.text) >= min ? 6.5 : 5;
    } else if (ans?.type === 'speaking') {
      const ms = recordingMs(ans.recording_id) ?? 0;
      band = ms >= (step?.response_sec ?? 60) * 250 ? 6 : 5;
    }
    if (band === null) return { ...base, status: 'unanswered', score: 0 };
    return done ? { ...base, status: 'graded', score: band } : { ...base, status: 'pending', score: null };
  });
  const writing = items.filter((i) => i.section_code.startsWith('writing_'));
  const speaking = items.filter((i) => i.section_code.startsWith('speaking_'));
  const taskBand = (code: string) => writing.find((i) => i.section_code === code)?.score ?? null;
  const t1 = taskBand('writing_task1');
  const t2 = taskBand('writing_task2');
  const wBand = done ? Math.min(9, roundBand(((t1 ?? 0) + 2 * (t2 ?? 0)) / 3)) : null;
  const sBand = done && speaking.length ? Math.min(9, roundBand(speaking.reduce((x, i) => x + (i.score ?? 0), 0) / speaking.length)) : null;
  const criteria = sBand === null ? null : { fluency_coherence: sBand, lexical_resource: sBand, grammatical_range_accuracy: sBand, pronunciation: sBand };
  const bands = { listening: lrBands.listening, reading: lrBands.reading, writing: wBand, speaking: sBand };
  const all = Object.values(bands);
  const overall = done && all.every((b) => b !== null) ? roundBand(all.reduce<number>((x, b) => x + (b ?? 0), 0) / 4) : null;
  return {
    status: done ? 'graded' : 'grading',
    items,
    writing: { band: wBand, task1: done ? t1 : null, task2: done ? t2 : null },
    speaking: { band: sBand, criteria },
    bands,
    overall,
    estimated: true,
    graded_count: items.filter((i) => i.status === 'graded').length,
    total: items.length,
  };
}
