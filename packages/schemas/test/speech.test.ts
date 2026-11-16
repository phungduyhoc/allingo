import { describe, expect, it } from 'vitest';
import { AI_OUTPUT_SCHEMAS, PROGRAM_REGISTRY, SPEAKING_TASK_TYPES, SPEAKING_TASKS, diffDictation, dictationTokens, speakingContentSchema, speakingTaskOf, speakingTasksOf, submissionSchema } from '../src/index.js';

describe('C5 – cấu hình nhiệm vụ Speaking', () => {
  it('mọi nhiệm vụ trỏ phần thi speaking có trong registry, tác vụ AI có Zod', () => {
    for (const t of SPEAKING_TASK_TYPES) {
      const d = SPEAKING_TASKS[t];
      expect(PROGRAM_REGISTRY[d.program].sections.find((s) => s.code === d.section_code), t).toMatchObject({ skill: 'speaking', auto: false });
      expect(AI_OUTPUT_SCHEMAS[d.ai_task]).toBeDefined();
    }
  });
  it('TOEIC: thang câu 3 (Q11: 5), tổng điểm thô 11 câu = 35 (scoring_rules.toeic_speaking_scaled); 7 credit/câu', () => {
    const count = { toeic_s_q1_2: 2, toeic_s_q3_4: 2, toeic_s_q5_7: 3, toeic_s_q8_10: 3, toeic_s_q11: 1 } as const;
    const raw = Object.entries(count).reduce((s, [t, n]) => s + SPEAKING_TASKS[t as keyof typeof count].max_score * n, 0);
    expect(raw).toBe(35);
    expect(speakingTasksOf('toeic').every((d) => d.credits === 7)).toBe(true);
    expect(SPEAKING_TASKS.toeic_s_q1_2.scripted).toBe(true);
    expect(speakingTaskOf('nope')).toBeNull();
  });
  it('nội dung speaking nhận trường C5 (câu hỏi, đoạn đọc to, thông tin, mô tả tranh)', () => {
    const c = speakingContentSchema.parse({ type: 'speaking', stem: 'Read aloud.', task_type: 'toeic_s_q1_2', response_seconds: 45, rubric_code: 'grade_speaking_toeic', reading_text: 'Welcome.', questions: ['a?'], info_text: 'x', image_description: 'y' });
    expect(c).toMatchObject({ reading_text: 'Welcome.', questions: ['a?'], prep_seconds: 0 });
  });
  it('Submission.prompt nhận cả đề Speaking', () => {
    const base = { question_id: '00000000-0000-4000-8000-000000000001', question_version_id: '00000000-0000-4000-8000-000000000002', program: 'ielts', section_code: 'speaking_part2', stem: 's', image: null, topic_code: null, difficulty: null, scale: 'band', max_score: 9 };
    const speaking = { ...base, task_type: 'ielts_part2', questions: [], cue_points: ['what'], reading_text: null, info_text: null, prep_seconds: 60, response_seconds: 120 };
    const sub = { id: base.question_id, program: 'ielts', kind: 'speaking', status: 'queued', prompt: speaking, text_body: null, outline: null, recording_url: null, word_count: null, duration_ms: null, parent_submission_id: null, result: null, credits_charged: null, error_code: null, created_at: '2026-11-16T00:00:00Z', graded_at: null };
    expect(submissionSchema.safeParse(sub).success).toBe(true);
  });
});

describe('C6 – so khớp chép chính tả', () => {
  it('chuẩn hoá: chữ thường, bỏ dấu câu, giữ nháy/gạch nối/số thập phân trong từ', () => {
    expect(dictationTokens("It's a well-known café, isn’t it? 3.5 kg!")).toEqual(["it's", 'a', 'well-known', 'café', "isn't", 'it', '3.5', 'kg']);
  });
  it('đúng/gần đúng/sai/thiếu/thừa và điểm', () => {
    const r = diffDictation('The meeting starts at nine.', 'the meating start at at ten');
    expect(r.words.map((w) => `${w.expected}:${w.status}`)).toEqual(['the:correct', 'meeting:close', 'starts:close', 'at:correct', 'nine:wrong']);
    expect(r.extra).toEqual(['at']);
    expect(r.score).toBe(0.6);
    expect(r.is_correct).toBe(false);
    expect(diffDictation('Hello there', 'hello there').score).toBe(1);
    expect(diffDictation('Hello there', '').words.every((w) => w.status === 'missing')).toBe(true);
  });
});
