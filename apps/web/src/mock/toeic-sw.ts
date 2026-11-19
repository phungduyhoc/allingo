import { TOEIC_SW_FULL_SETS, TOEIC_SW_IMAGES } from '@allingo/schemas/content/toeic-sw-full';
import { questionContentSchema } from '@allingo/schemas/question/content';
import { speakingTaskOf } from '@allingo/schemas/api/speech';
import { countEssayWords, writingTaskOf } from '@allingo/schemas/api/writing';
import { TOEIC_SW_GRACE_SEC, toeicSwPlan, toeicSwStepIndexOf, toeicSwWindows, type ToeicSwDraft, type ToeicSwFormat, type ToeicSwItem, type ToeicSwResult } from '@allingo/schemas/api/toeic-sw';
import { HSKK_PASS_MARK, HSKK_SCALE_MAX, hskkScaled, isHskkScoringLevel, TOEIC_SW_LEVEL_MAX, toeicSwLevel, toeicSwScaled } from '@allingo/scoring';
import type { AttemptResult } from '@allingo/schemas/api/attempt';
import type { Stats } from '@allingo/schemas/api/core';
import type { MockQuestion, MockTestSet } from './fixtures';
import type { MockAttemptRecord } from './state';

/**
 * C7 – đề TOEIC Speaking/Writing đầy đủ trong API giả lập: cùng nội dung seed (`@allingo/schemas/content/toeic-sw-full`), cùng
 * kế hoạch/cửa sổ bước (`toeicSwPlan`, `toeicSwWindows`). Chấm GIẢ LẬP theo luật (không AI, không bài chấm chi tiết – `submission_id`
 * null), có độ trễ ~1,5 s để giao diện "đang chấm" hiện ra. Cờ `mock.sw_fast` (E2E): rút ngắn đồng hồ Speaking.
 * D8: cùng cơ chế cho đề HSKK (`sw.kind = hskk` – mock/hskk.ts): quy đổi 0–100 có trọng số phần + đạt ≥ 60 (`hskkScaled`).
 */

const uid = (n: number, prefix: string) => `${prefix}0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const svgUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
/** Độ trễ chấm giả lập sau khi nộp */
const MOCK_GRADE_DELAY_MS = 1500;

export const MOCK_SW_TEST_SETS: MockTestSet[] = TOEIC_SW_FULL_SETS.map((set, si) => {
  const skill = set.items[0]!.section.startsWith('speaking') ? 'speaking' : 'writing';
  const questions: MockQuestion[] = set.items.map((it, i) => {
    const imageId = it.image ? uid(si * 100 + i + 50, '7778') : undefined;
    const content = questionContentSchema.parse({ ...it.content, ...(imageId ? { image_asset_id: imageId } : {}) });
    return {
      question_id: uid(si * 100 + i + 1, '7777'),
      question_version_id: uid(si * 100 + i + 1, '7779'),
      section_code: it.section,
      group_key: null,
      order_no: i + 1,
      content,
      media: imageId && it.image ? [{ id: imageId, kind: 'image', url: svgUri(TOEIC_SW_IMAGES[it.image]!.svg), duration_ms: null }] : [],
      passage: null,
      community_correct_rate: 0,
    };
  });
  const sections = [...new Set(set.items.map((i) => i.section))].map((code) => ({ code, skill, name: { vi: code, en: code }, duration_sec: null, question_count: questions.filter((q) => q.section_code === code).length }));
  return { id: uid(900 + si, '7776'), code: set.code, title: set.title, kind: 'full' as const, level: null, is_free: true, locked: false, duration_sec: set.duration_sec, question_count: questions.length, skills: [skill], sections, questions };
});

export const isSwTestSet = (t: MockTestSet | undefined): boolean => !!t && MOCK_SW_TEST_SETS.some((x) => x.id === t.id);

/** Kế hoạch bước (như API); `fast` (E2E): Speaking đọc 1 s, chuẩn bị 1 s, nói 3 s */
export function mockSwDraft(t: MockTestSet, fast: boolean): ToeicSwDraft | null {
  const plan = toeicSwPlan(t.questions.map((q) => ({ question_id: q.question_id, section_code: q.section_code, content: q.content })));
  if (!plan) return null;
  const steps = fast && plan.skill === 'speaking' ? plan.steps.map((s) => ({ ...s, read_sec: s.read_sec ? 1 : 0, listen_sec: s.listen_sec ? 1 : 0, prep_sec: 1, response_sec: 3 })) : plan.steps;
  return { kind: 'toeic_sw', skill: plan.skill, grace_sec: TOEIC_SW_GRACE_SEC[plan.skill], steps, started_at: {}, after_skills: false };
}

export function mockSwFormat(a: MockAttemptRecord): ToeicSwFormat {
  const sw = a.sw!;
  const w = toeicSwWindows(sw, a.started_at, Date.now());
  return { kind: sw.kind, skill: sw.skill, grace_sec: sw.grace_sec, steps: w.steps, current_step: w.current_step };
}

/** step_start: chỉ mở bước kế tiếp của bước đã bắt đầu */
export function mockSwStartStep(a: MockAttemptRecord, key: string): void {
  const sw = a.sw!;
  const i = sw.steps.findIndex((s) => s.key === key);
  if (i <= 0 || sw.started_at[key]) return;
  if (!toeicSwWindows(sw, a.started_at, Date.now()).steps[i - 1]?.started_at) return;
  sw.started_at[key] = new Date().toISOString();
}

/** Bước khoá của câu (null = nhận đáp án); lần lưu đầu của bước kế tiếp mở bước đó */
export function mockSwLockedStep(a: MockAttemptRecord, questionId: string): string | null {
  const sw = a.sw!;
  const i = toeicSwStepIndexOf(sw.steps, questionId);
  if (i < 0) return null;
  const key = sw.steps[i]!.key;
  if (i > 0 && !sw.started_at[key]) mockSwStartStep(a, key);
  const w = toeicSwWindows(sw, a.started_at, Date.now()).steps[i]!;
  return !w.started_at || w.locked ? key : null;
}

/** Điểm giả lập một câu theo luật (Writing: số từ + từ bắt buộc; Speaking: thời lượng ghi âm) */
function mockScore(q: MockQuestion, answer: unknown, recordingMs: (id: string) => number | null): Pick<ToeicSwItem, 'status' | 'score' | 'error_code'> {
  const c = q.content as { type: string; task_type?: string; keywords?: string[] };
  if (c.type === 'essay') {
    const def = writingTaskOf(c.task_type);
    const text = (answer as { text?: string } | null)?.text ?? '';
    if (!text.trim()) return { status: 'unanswered', score: 0, error_code: null };
    const words = countEssayWords(text);
    if (!def || words < def.accept_min_words) return { status: 'failed', score: 0, error_code: 'text_too_short' };
    const lower = text.toLowerCase();
    const used = (c.keywords ?? []).filter((k) => lower.includes(k.split(' ')[0]!.toLowerCase())).length;
    const score = def.type === 'toeic_w_q1_5' ? (used >= 2 ? 3 : used === 1 ? 2 : 1) : def.type === 'toeic_w_q6_7' ? (words >= 80 ? 4 : words >= 50 ? 3 : 2) : words >= 300 ? 4 : words >= 150 ? 3 : 2;
    return { status: 'graded', score: Math.min(score, def.max_score), error_code: null };
  }
  const def = speakingTaskOf(c.task_type);
  const rid = (answer as { recording_id?: string } | null)?.recording_id;
  if (!rid || /^0{8}-/.test(rid)) return { status: 'unanswered', score: 0, error_code: null };
  const ms = recordingMs(rid);
  if (ms === null) return { status: 'failed', score: 0, error_code: 'recording_not_uploaded' };
  if (ms < 1000) return { status: 'failed', score: 0, error_code: 'no_speech' };
  return { status: 'graded', score: Math.max(1, (def?.max_score ?? 3) - 1), error_code: null };
}

/** Kết quả đề S&W: đang chấm tới submitted_at + 1,5 s, sau đó hợp nhất như API (0–200 + mức năng lực) */
export function mockSwResult(a: MockAttemptRecord, t: MockTestSet, recordingMs: (id: string) => number | null): AttemptResult & { toeic_sw: ToeicSwResult } {
  const sw = a.sw!;
  const done = !!a.submitted_at && Date.now() >= Date.parse(a.submitted_at) + MOCK_GRADE_DELAY_MS;
  const items: ToeicSwItem[] = t.questions.map((q) => {
    const step = sw.steps[toeicSwStepIndexOf(sw.steps, q.question_id)];
    const number = step ? (step.numbers[step.question_ids.indexOf(q.question_id)] ?? q.order_no) : q.order_no;
    const c = q.content as { type: string; task_type?: string };
    const def = c.type === 'essay' ? writingTaskOf(c.task_type) : speakingTaskOf(c.task_type);
    const g0 = mockScore(q, a.answers[q.question_id]?.answer ?? null, recordingMs);
    // Đợt 1 (S190): cờ mock.sw_ai_fail – câu chấm được báo ai_failed (có bài chấm giả = version id) tới khi chấm lại
    const aiFail = !!a.sw_ai_fail && !a.sw_regrades && g0.status === 'graded';
    const g = aiFail ? { status: 'failed' as const, score: 0, error_code: 'ai_failed' } : g0;
    const base = { question_id: q.question_id, question_version_id: q.question_version_id, number, section_code: q.section_code, task_type: c.task_type ?? '', max_score: def?.max_score ?? 0, submission_id: aiFail ? q.question_version_id : null };
    return !done && g0.status === 'graded' ? { ...base, status: 'pending', score: null, error_code: null } : { ...base, ...g };
  });
  const rawMax = items.reduce((s, i) => s + i.max_score, 0);
  const raw = items.reduce((s, i) => s + (i.score ?? 0), 0);
  const common = { status: done ? ('graded' as const) : ('grading' as const), skill: sw.skill, raw_score: done ? raw : null, raw_max: rawMax, estimated: true as const, graded_count: items.filter((i) => i.status === 'graded').length, total: items.length, items, regrades: a.sw_regrades ?? 0 };
  let toeic_sw: ToeicSwResult;
  let scale: AttemptResult['scale'];
  if (sw.kind === 'hskk') {
    // D8 – như ToeicSwService (chiến lược hskk): 0–100 theo trọng số phần, đạt ≥ 60, không có mức năng lực
    const level = isHskkScoringLevel(sw.level) ? sw.level : 'hskk_beginner';
    const h = done ? hskkScaled(level, items.map((i) => ({ section_code: i.section_code, score: i.score, max_score: i.max_score, status: i.status }))) : null;
    toeic_sw = { ...common, kind: 'hskk', scaled: h?.total ?? null, level: null, level_max: 0, scale_max: HSKK_SCALE_MAX, pass_mark: HSKK_PASS_MARK, passed: h ? h.passed : null, parts: h ? h.parts : null, level_code: sw.level ?? null };
    scale = { kind: 'hskk', skill: 'speaking', min: 0, max: HSKK_SCALE_MAX, step: 1, pass_mark: HSKK_PASS_MARK, estimated: true, ...(sw.level ? { level: sw.level } : {}) };
  } else {
    const scaled = done ? toeicSwScaled(sw.skill, raw, rawMax) : null;
    toeic_sw = { ...common, kind: 'toeic_sw', scale_max: 200, scaled, level: scaled === null ? null : toeicSwLevel(sw.skill, scaled), level_max: TOEIC_SW_LEVEL_MAX[sw.skill] };
    scale = { kind: 'toeic_sw', skill: sw.skill, min: 0, max: 200, step: 10, estimated: true };
  }
  const bySection: AttemptResult['by_section'] = {};
  for (const it of items) {
    const s = (bySection[it.section_code] ??= { correct: 0, total: 0, avg_time_ms: null, score: null, marks: 0, max_marks: 0 });
    s.total++;
    if (it.score !== null && it.score >= it.max_score) s.correct++;
    s.marks = (s.marks ?? 0) + (it.score ?? 0);
    s.max_marks = (s.max_marks ?? 0) + it.max_score;
  }
  return { attempt_id: a.id, raw_score: raw, scaled_score: null, scale, by_section: bySection, by_question_type: {}, by_subskill: {}, compared_to_previous: null, diagnosis: null, xp_earned: done ? 10 : 0, scaled: null, by_topic: {}, toeic_sw };
}

/**
 * Đợt 1 (S192) / D8 – `GET /me/stats`: lịch sử điểm đề theo bước (cũ → mới, thang riêng – không vào score_history) + gần nhất/cao
 * nhất theo kỹ năng, như StatsService của API (TOEIC S&W 0–200, HSKK 0–100 – `kind`, `scale_max`).
 */
export function mockSwStats(graded: readonly MockAttemptRecord[]): Pick<Stats, 'sw_history' | 'sw_latest'> {
  const rows = graded
    .filter((a) => a.status === 'graded' && a.submitted_at && typeof a.result?.toeic_sw?.scaled === 'number')
    .sort((x, y) => (x.submitted_at ?? '').localeCompare(y.submitted_at ?? ''));
  const sw_history = rows.map((a) => {
    const r = a.result!.toeic_sw!;
    const kind = r.kind === 'hskk' ? ('hskk' as const) : ('toeic_sw' as const);
    return { date: a.submitted_at!.slice(0, 10), at: a.submitted_at!, skill: r.skill, scaled: r.scaled!, level: r.level ?? null, attempt_id: a.id, kind, scale_max: r.scale_max ?? (kind === 'hskk' ? 100 : 200) };
  });
  const latestOf = (skill: 'speaking' | 'writing') => {
    const list = sw_history.filter((h) => h.skill === skill);
    const last = list.at(-1);
    return last ? { scaled: last.scaled, level: last.level, best: Math.max(...list.map((h) => h.scaled)), count: list.length, at: last.at } : null;
  };
  return { sw_history, sw_latest: { speaking: latestOf('speaking'), writing: latestOf('writing') } };
}
