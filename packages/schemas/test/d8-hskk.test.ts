import { describe, expect, it } from 'vitest';
import {
  HSKK_BEGINNER_01,
  HSKK_FULL_TESTS,
  HSKK_GRACE_SEC,
  HSKK_INTERMEDIATE_01,
  HSKK_LISTEN_WINDOW_GRACE_SEC,
  HSKK_PRACTICE,
  HSKK_SECTION_CODES,
  HSKK_TEST_DURATION_SEC,
  HSKK_TIMING,
  PROGRAM_REGISTRY,
  SPEAKING_TASKS,
  SW_FORMAT_KINDS,
  hskkLevelOfItems,
  hskkLevelOfTask,
  hskkListenAssets,
  hskkListenSec,
  hskkPlan,
  hskkPlanTotalSec,
  hskkSpeakingContent,
  hskkTaskTypeOf,
  hskkWithheldAudio,
  practiceSkillsOf,
  speakingContentSchema,
  speakingTasksOf,
  stepSkillsOf,
  toPublicContent,
  toeicSwDraftSchema,
  toeicSwResultSchema,
  toeicSwWindows,
  type HskkItemSource,
  type HskkPlanItem,
} from '../src/index.js';

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const planItems = (items: readonly HskkItemSource[], audio = new Map<string, number>()): HskkPlanItem[] =>
  items.map((src, i) => {
    const content = speakingContentSchema.parse(hskkSpeakingContent(src, src.listen_text ? { audio_asset_id: U(1000 + i), listen_policy: 'once' } : {}));
    return { question_id: U(i + 1), section_code: `hskk_${src.part}`, content, audio_ms: audio.get(src.key) ?? null };
  });

describe('D8 – registry HSK + HSKK', () => {
  it('HSK: + kỹ năng speaking (step_skills), 4 phần thi HSKK không tự chấm; cấp HSKK không vào mục tiêu/thang HSK', () => {
    const hsk = PROGRAM_REGISTRY.hsk;
    expect(hsk.skills).toEqual(['listening', 'reading', 'writing', 'speaking']);
    expect(hsk.step_skills).toEqual(['speaking']);
    expect(hsk.practice_skills ?? []).toEqual([]);
    expect(practiceSkillsOf('hsk')).toContain('speaking');
    for (const code of HSKK_SECTION_CODES) expect(hsk.sections.find((s) => s.code === code)).toEqual({ code, skill: 'speaking', auto: false });
    expect(hsk.target.levels).toEqual(['1', '2', '3', '4', '5', '6', '7-9']);
    expect(hsk.scale).toMatchObject({ kind: 'points', max: 300 });
    expect(hsk.question_types).toContain('speaking');
  });

  it('step_skills giữ hành vi exam-only cũ: TOEIC S/W, IELTS W/S; JLPT không có', () => {
    expect(stepSkillsOf('toeic')).toEqual(['speaking', 'writing']);
    expect(stepSkillsOf('ielts')).toEqual(['writing', 'speaking']);
    expect(stepSkillsOf('jlpt')).toEqual([]);
    expect(stepSkillsOf('nope')).toEqual([]);
    expect(SW_FORMAT_KINDS).toEqual(['toeic_sw', 'ielts_ws', 'hskk']);
  });
});

describe('D8 – dạng câu HSKK', () => {
  it('6 dạng: thang 4 (2 credit) / 10 (7 credit), grade_speaking_hskk, nhắc lại có văn bản mẫu, thời gian A428', () => {
    const defs = speakingTasksOf('hsk');
    expect(defs.map((d) => d.type)).toEqual(['hskk_b_repeat', 'hskk_b_listen_answer', 'hskk_b_answer', 'hskk_i_repeat', 'hskk_i_picture', 'hskk_i_answer']);
    expect(defs.every((d) => d.ai_task === 'grade_speaking_hskk' && d.rubric_code === 'hskk_speaking' && d.scale === 'points')).toBe(true);
    expect(defs.map((d) => [d.type, d.section_code, d.max_score, d.credits, d.prep_sec, d.response_sec, d.scripted])).toEqual([
      ['hskk_b_repeat', 'hskk_repeat', 4, 2, 0, 10, true],
      ['hskk_b_listen_answer', 'hskk_listen_answer', 4, 2, 0, 12, false],
      ['hskk_b_answer', 'hskk_answer_question', 10, 7, 90, 90, false],
      ['hskk_i_repeat', 'hskk_repeat', 4, 2, 0, 15, true],
      ['hskk_i_picture', 'hskk_describe_picture', 10, 7, 120, 120, false],
      ['hskk_i_answer', 'hskk_answer_question', 10, 7, 120, 120, false],
    ]);
    expect(SPEAKING_TASKS.hskk_b_repeat.prompt_type).toBe('hskk_repeat');
    expect(SPEAKING_TASKS.hskk_i_picture.prompt_type).toBe('hskk_describe_picture');
    expect(hskkLevelOfTask('hskk_b_answer')).toBe('hskk_beginner');
    expect(hskkLevelOfTask('hskk_i_repeat')).toBe('hskk_intermediate');
    expect(hskkLevelOfTask('toeic_s_q11')).toBeNull();
    expect(hskkTaskTypeOf('hskk_beginner', 'describe_picture')).toBeNull();
    expect(hskkTaskTypeOf('hskk_intermediate', 'listen_answer')).toBeNull();
    // Thời gian của dạng câu = HSKK_TIMING
    for (const d of defs) {
      const t = HSKK_TIMING[hskkLevelOfTask(d.type)!][d.section_code as (typeof HSKK_SECTION_CODES)[number]]!;
      expect([d.prep_sec, d.response_sec], d.type).toEqual([t.prep_sec, t.response_sec]);
    }
  });
});

describe('D8 – nội dung câu HSKK (hskkSpeakingContent)', () => {
  const all = [...HSKK_FULL_TESTS.flatMap((t) => t.items), ...HSKK_PRACTICE];

  it('mọi mục parse được; câu nghe/mô tả tranh/bài mẫu/pinyin là bí mật; câu hỏi + pinyin hiển thị', () => {
    for (const src of all) {
      const c = speakingContentSchema.parse(hskkSpeakingContent(src, { audio_asset_id: src.listen_text ? U(1) : undefined, image_asset_id: src.picture ? U(2) : undefined }));
      expect(c.question_number).toBe(src.question_number);
      expect(c.answer_key).toMatchObject({ model_answer: src.model_answer, model_answer_pinyin: src.model_answer_pinyin });
      const pub = toPublicContent(c) as Record<string, unknown>;
      for (const secret of ['listen_text', 'answer_key', 'image_description', 'explanation']) expect(pub[secret], `${src.key}:${secret}`).toBeUndefined();
      if (src.part === 'answer_question') {
        expect(pub.questions).toEqual([src.question_text]);
        expect(pub.questions_pinyin).toEqual([src.question_pinyin]);
      }
      if (src.part === 'describe_picture') expect(pub.image_asset_id).toBe(U(2));
      if (src.listen_text) expect(c.answer_key.listen_pinyin).toBe(src.listen_pinyin);
      // Hướng dẫn tác giả đủ dài cho trang kết quả (D7: vi ≥ 200, en ≥ 120)
      expect(c.explanation?.vi?.length ?? 0, src.key).toBeGreaterThanOrEqual(200);
      expect(c.explanation?.en?.length ?? 0, src.key).toBeGreaterThanOrEqual(120);
    }
    expect(JSON.stringify(toPublicContent(speakingContentSchema.parse(hskkSpeakingContent(HSKK_BEGINNER_01.items[0]!))))).not.toContain(HSKK_BEGINNER_01.items[0]!.listen_text!);
  });

  it('số câu đến 27 hợp lệ (question_number ≤ 30)', () => {
    expect(() => speakingContentSchema.parse({ ...hskkSpeakingContent(HSKK_BEGINNER_01.items[26]!), question_number: 30 })).not.toThrow();
    expect(() => speakingContentSchema.parse({ ...hskkSpeakingContent(HSKK_BEGINNER_01.items[26]!), question_number: 31 })).toThrow();
  });
});

describe('D8 – hskkPlan (bước nghe → chuẩn bị → nói)', () => {
  it('Sơ cấp 27 bước: nghe theo thời lượng audio (+1 s), nói 10/12 s không chuẩn bị, trả lời câu hỏi 90 + 90 s', () => {
    const audio = new Map(HSKK_BEGINNER_01.items.map((s) => [s.key, 3_400]));
    const plan = hskkPlan('hskk_beginner', planItems(HSKK_BEGINNER_01.items, audio))!;
    expect(plan.level).toBe('hskk_beginner');
    expect(plan.steps).toHaveLength(27);
    expect(plan.steps.map((s) => s.key)).toEqual(Array.from({ length: 27 }, (_, i) => `s${i + 1}`));
    expect(plan.steps[0]).toMatchObject({ section_code: 'hskk_repeat', skill: 'speaking', read_sec: 0, listen_sec: 5, prep_sec: 0, response_sec: 10, numbers: [1] });
    expect(plan.steps[15]).toMatchObject({ section_code: 'hskk_listen_answer', listen_sec: 5, prep_sec: 0, response_sec: 12, numbers: [16] });
    expect(plan.steps[26]).toMatchObject({ section_code: 'hskk_answer_question', listen_sec: 0, prep_sec: 90, response_sec: 90, numbers: [27] });
    // Tổng thời gian các bước ≤ thời lượng đề
    expect(hskkPlanTotalSec(plan.steps)).toBeLessThanOrEqual(HSKK_TEST_DURATION_SEC.hskk_beginner);
  });

  it('Trung cấp 14 bước: nhắc lại 15 s; nhìn tranh / trả lời câu hỏi 120 + 120 s; ước tính pha nghe khi audio chưa sinh', () => {
    const plan = hskkPlan(null, planItems(HSKK_INTERMEDIATE_01.items))!;
    expect(plan.level).toBe('hskk_intermediate');
    const first = HSKK_INTERMEDIATE_01.items[0]!;
    // Không có thời lượng audio → 0,3 s/chữ + 2 s
    expect(plan.steps[0]).toMatchObject({ listen_sec: Math.ceil([...first.listen_text!].filter((ch) => /\p{Script=Han}/u.test(ch)).length * 0.3 + 2), prep_sec: 0, response_sec: 15 });
    expect(plan.steps.slice(10).map((s) => [s.section_code, s.listen_sec, s.prep_sec, s.response_sec])).toEqual([
      ['hskk_describe_picture', 0, 120, 120],
      ['hskk_describe_picture', 0, 120, 120],
      ['hskk_answer_question', 0, 120, 120],
      ['hskk_answer_question', 0, 120, 120],
    ]);
    expect(hskkPlanTotalSec(plan.steps)).toBeLessThanOrEqual(HSKK_TEST_DURATION_SEC.hskk_intermediate);
  });

  it('listen_seconds của nội dung được ưu tiên; không câu nghe → mặc định 6 s', () => {
    expect(hskkListenSec({ content: { type: 'speaking', listen_seconds: 9, listen_text: '我是越南人。' }, audio_ms: 3000 })).toBe(9);
    expect(hskkListenSec({ content: { type: 'speaking' }, audio_ms: null })).toBe(6);
  });

  it('đề không thuần HSKK một cấp → null (đề HSK 3, trộn cấp, cấp đề không khớp)', () => {
    const b = planItems(HSKK_BEGINNER_01.items.slice(0, 3));
    const i = planItems(HSKK_INTERMEDIATE_01.items.slice(0, 2));
    expect(hskkPlan(null, [...b, ...i])).toBeNull();
    expect(hskkPlan('hskk_intermediate', b)).toBeNull();
    expect(hskkPlan(null, [{ question_id: U(9), section_code: 'listening', content: { type: 'mcq_single' } }])).toBeNull();
    expect(hskkPlan(null, [])).toBeNull();
    expect(hskkLevelOfItems(b)).toBe('hskk_beginner');
  });

  it('cửa sổ bước: bước khoá khi sang bước sau / quá hạn + 30 s; audio chỉ cấp trong cửa sổ nghe của bước đang làm', () => {
    const items = planItems(HSKK_BEGINNER_01.items.slice(0, 3), new Map(HSKK_BEGINNER_01.items.slice(0, 3).map((s) => [s.key, 2_000])));
    const plan = hskkPlan(null, items)!;
    const t0 = Date.parse('2026-11-19T10:00:00Z');
    const draft = toeicSwDraftSchema.parse({ kind: 'hskk', skill: 'speaking', grace_sec: HSKK_GRACE_SEC, steps: plan.steps, level: plan.level, listen_assets: hskkListenAssets(plan.steps, items) });
    expect(Object.keys(draft.listen_assets!)).toEqual(['s1', 's2', 's3']);
    // Bước 1: nghe 3 s + nói 10 s; tới t0 + 3 + 10 s cửa sổ nghe (3 + 10 s dung sai) còn mở cho audio bước 1
    const at = (s: number) => t0 + s * 1000;
    expect([...hskkWithheldAudio(draft, new Date(t0), at(1))].sort()).toEqual([U(1001), U(1002)]);
    expect(hskkWithheldAudio(draft, new Date(t0), at(3 + HSKK_LISTEN_WINDOW_GRACE_SEC + 1)).has(U(1000))).toBe(true);
    // Hết bước + dung sai → khoá
    expect(toeicSwWindows(draft, new Date(t0), at(13 + HSKK_GRACE_SEC - 1)).steps[0]!.locked).toBe(false);
    expect(toeicSwWindows(draft, new Date(t0), at(13 + HSKK_GRACE_SEC + 1)).steps[0]!.locked).toBe(true);
    // Sang bước 2: audio bước 2 mở, bước 1 khoá + audio bị giữ
    const d2 = { ...draft, started_at: { s2: new Date(at(14)).toISOString() } };
    expect([...hskkWithheldAudio(d2, new Date(t0), at(15))].sort()).toEqual([U(1000), U(1002)]);
    expect(toeicSwWindows(d2, new Date(t0), at(15)).steps[0]!.locked).toBe(true);
  });

  it('ToeicSwResult nhận trường HSKK (kind, scale_max, pass_mark, passed, parts)', () => {
    const r = toeicSwResultSchema.parse({ kind: 'hskk', status: 'graded', skill: 'speaking', raw_score: 80, raw_max: 120, scaled: 67, level: null, level_max: 0, estimated: true, graded_count: 27, total: 27, items: [], scale_max: 100, pass_mark: 60, passed: true, level_code: 'hskk_beginner', parts: [{ section_code: 'hskk_repeat', weight: 30, raw: 50, raw_max: 60, points: 25, graded: 15, ungraded: 0, total: 15 }] });
    expect(r.parts![0]!.points).toBe(25);
  });
});
