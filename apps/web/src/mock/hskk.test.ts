import { describe, expect, it } from 'vitest';
import { speakingTaskSchema } from '@allingo/schemas/api/speech';
import { toPublicContent } from '@allingo/schemas/question/public';
import { MOCK_HSKK_TEST_SETS, mockHskkDraft, mockHskkWithheld } from './hskk';
import { MOCK_HSKK_SPEAKING, mockSpeakingResult, speakingTaskDto } from './speech';
import { mockSwFormat, mockSwResult, mockSwStartStep, mockSwStats } from './toeic-sw';
import type { MockAttemptRecord } from './state';

const attempt = (testSetId: string, sw: MockAttemptRecord['sw'], over: Partial<MockAttemptRecord> = {}): MockAttemptRecord => ({ id: 'a1', user_id: 'u1', test_set_id: testSetId, program: 'hsk', mode: 'exam', status: 'in_progress', started_at: new Date().toISOString(), expires_at: null, submitted_at: null, answers: {}, section_elapsed_sec: {}, ui_state: {}, events: [], result: null, sw, ...over });

/** D8 – "máy chủ" giả HSKK: đề theo bước + ngân hàng luyện (để E2E mock chạy như API) */
describe('mock D8 – HSKK', () => {
  const [beginner, intermediate] = MOCK_HSKK_TEST_SETS;

  it('cùng nội dung seed: Sơ cấp 27 câu / Trung cấp 14 câu, chỉ Speaking, câu nghe không lộ khi trả client, tranh data URI', () => {
    expect(beginner).toMatchObject({ code: 'hskk-beginner-01', level: 'hskk_beginner', kind: 'full', skills: ['speaking'], question_count: 27 });
    expect(intermediate).toMatchObject({ code: 'hskk-intermediate-01', level: 'hskk_intermediate', question_count: 14 });
    expect(beginner!.sections.map((s) => [s.code, s.question_count])).toEqual([['hskk_repeat', 15], ['hskk_listen_answer', 10], ['hskk_answer_question', 2]]);
    const q1 = beginner!.questions[0]!;
    expect(q1.media[0]).toMatchObject({ kind: 'audio', duration_ms: 500 });
    expect(JSON.stringify(toPublicContent(q1.content))).not.toContain('listen_text');
    const picture = intermediate!.questions.find((q) => q.section_code === 'hskk_describe_picture')!;
    expect(picture.media.find((m) => m.kind === 'image')!.url).toMatch(/^data:image\/svg\+xml/);
  });

  it('kế hoạch bước như API: s1..s27, pha nghe chỉ ở nhắc lại/nghe trả lời; đồng hồ nhanh cho E2E; kind hskk ra client', () => {
    const d = mockHskkDraft(beginner!, false)!;
    expect(d).toMatchObject({ kind: 'hskk', skill: 'speaking', grace_sec: 30, level: 'hskk_beginner' });
    expect(d.steps.map((s) => s.key)).toEqual(Array.from({ length: 27 }, (_, i) => `s${i + 1}`));
    expect(d.steps[0]).toMatchObject({ listen_sec: 2, prep_sec: 0, response_sec: 10 });
    expect(d.steps[26]).toMatchObject({ section_code: 'hskk_answer_question', listen_sec: 0, prep_sec: 90, response_sec: 90 });
    expect(Object.keys(d.listen_assets ?? {})).toHaveLength(25);
    const fast = mockHskkDraft(beginner!, true)!;
    expect(fast.steps.every((s) => s.response_sec === 2 && s.prep_sec <= 1)).toBe(true);
    expect(fast.steps[0]).toMatchObject({ listen_sec: 2, prep_sec: 0 });
    expect(mockHskkDraft(intermediate!, false)!.steps).toHaveLength(14);
    expect(mockSwFormat(attempt(beginner!.id, d)).kind).toBe('hskk');
  });

  it('nghe một lần: chỉ audio của bước đang trong cửa sổ nghe có URL; luyện tập / đã nộp không giữ', () => {
    const d = mockHskkDraft(beginner!, false)!;
    const a = attempt(beginner!.id, d);
    const [q1, q2] = beginner!.questions;
    const audio = (q: typeof q1) => q!.media.find((m) => m.kind === 'audio')!.id;
    let w = mockHskkWithheld(a);
    expect(w.has(audio(q1))).toBe(false);
    expect(w.has(audio(q2))).toBe(true);
    mockSwStartStep(a, 's2');
    w = mockHskkWithheld(a);
    expect(w.has(audio(q1))).toBe(true);
    expect(w.has(audio(q2))).toBe(false);
    expect(mockHskkWithheld({ ...a, status: 'submitted' }).size).toBe(0);
    expect(mockHskkWithheld({ ...a, mode: 'practice' }).size).toBe(0);
  });

  it('chấm giả lập: đang chấm → 0–100 có trọng số phần, đạt ≥ 60, không có mức năng lực; bỏ trống → 0, chưa đạt; thống kê kind hskk', () => {
    const d = mockHskkDraft(beginner!, false)!;
    const answers = Object.fromEntries(beginner!.questions.map((q, i) => [q.question_id, { answer: { type: 'speaking' as const, recording_id: `rec-${i}` } }]));
    const a = attempt(beginner!.id, d, { answers, submitted_at: new Date().toISOString() });
    expect(mockSwResult(a, beginner!, () => 3000).toeic_sw).toMatchObject({ kind: 'hskk', status: 'grading', scaled: null, passed: null, parts: null, scale_max: 100 });
    a.submitted_at = new Date(Date.now() - 5000).toISOString();
    const r = mockSwResult(a, beginner!, () => 3000);
    expect(r.toeic_sw).toMatchObject({ kind: 'hskk', status: 'graded', level: null, level_max: 0, scale_max: 100, pass_mark: 60, passed: true, level_code: 'hskk_beginner' });
    // nhắc lại 3/4, nghe trả lời 3/4, trả lời câu hỏi 9/10 → 22,5 + 22,5 + 36 = 81
    expect(r.toeic_sw.scaled).toBe(81);
    expect(r.toeic_sw.parts!.map((p) => [p.section_code, p.weight, p.points])).toEqual([['hskk_repeat', 30, 22.5], ['hskk_listen_answer', 30, 22.5], ['hskk_answer_question', 40, 36]]);
    expect(r.scale).toMatchObject({ kind: 'hskk', max: 100, pass_mark: 60 });
    const empty = mockSwResult(attempt(beginner!.id, d, { submitted_at: new Date(Date.now() - 5000).toISOString() }), beginner!, () => null).toeic_sw;
    expect(empty).toMatchObject({ scaled: 0, passed: false });
    expect(empty.parts!.every((p) => p.ungraded === p.total)).toBe(true);

    const graded = { ...a, status: 'graded' as const, result: r };
    const stats = mockSwStats([graded]);
    expect(stats.sw_history).toEqual([{ date: a.submitted_at.slice(0, 10), at: a.submitted_at, skill: 'speaking', scaled: 81, level: null, attempt_id: 'a1', kind: 'hskk', scale_max: 100 }]);
    expect(stats.sw_latest).toMatchObject({ speaking: { scaled: 81, best: 81, count: 1 }, writing: null });
  });

  it('ngân hàng luyện 22 câu: DTO hợp lệ (zh), câu nghe chỉ có audio, 回答问题 có pinyin, 看图说话 có tranh; không lộ bài mẫu', () => {
    expect(MOCK_HSKK_SPEAKING).toHaveLength(22);
    const dtos = MOCK_HSKK_SPEAKING.map((t) => speakingTaskSchema.parse({ ...speakingTaskDto(t), my_last: null }));
    for (const [i, dto] of dtos.entries()) {
      const src = MOCK_HSKK_SPEAKING[i]!;
      expect(dto).toMatchObject({ program: 'hsk', language: 'zh', scale: 'points' });
      expect(dto.audio !== null).toBe(!!src.hskk?.listen_text);
      if (src.hskk?.listen_text) expect(JSON.stringify(dto)).not.toContain(src.hskk.listen_text);
      expect(JSON.stringify(dto)).not.toContain('model_answer');
    }
    expect(new Set(dtos.map((d) => d.task_type))).toEqual(new Set(['hskk_b_repeat', 'hskk_b_listen_answer', 'hskk_b_answer', 'hskk_i_repeat', 'hskk_i_picture', 'hskk_i_answer']));
    expect(dtos.find((d) => d.task_type === 'hskk_b_answer')!.questions_pinyin?.length).toBe(1);
    expect(dtos.find((d) => d.task_type === 'hskk_i_picture')!.image?.url).toMatch(/^data:image\/svg\+xml/);
  });

  it('kết quả luyện HSKK: thang câu, tones zh, pinyin bài mẫu, nhận xét theo chiều; nhắc lại quá ngắn → trần 2/4 + repeat_incomplete', () => {
    const repeat = MOCK_HSKK_SPEAKING.find((t) => t.task_type === 'hskk_b_repeat')!;
    const full = mockSpeakingResult('00000000-0000-4000-8000-000000000abc', repeat, null, 4000);
    expect(full.transcript).toBe(repeat.hskk!.listen_text);
    expect(full.result).toMatchObject({ max_score: 4, overall_score: 3, warnings: [] });
    expect(full.result.pronunciation!.tones!.length).toBeGreaterThan(0);
    expect(full.result.model_answer_meta?.pinyin).toBe(repeat.hskk!.model_answer_pinyin);
    expect(Object.keys(full.result.feedback.dimension_notes ?? {})).toContain('pronunciation_tones');
    const short = mockSpeakingResult('00000000-0000-4000-8000-000000000abd', repeat, null, 2000).result;
    expect(short).toMatchObject({ overall_score: 2, warnings: ['repeat_incomplete'] });
    const answer = MOCK_HSKK_SPEAKING.find((t) => t.task_type === 'hskk_i_answer')!;
    expect(mockSpeakingResult('00000000-0000-4000-8000-000000000abe', answer, null, 2000).result).toMatchObject({ max_score: 10, overall_score: 7, warnings: [] });
  });
});
