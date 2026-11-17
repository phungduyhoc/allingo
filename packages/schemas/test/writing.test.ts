import { describe, expect, it } from 'vitest';
import {
  AI_OUTPUT_SCHEMAS,
  countEssayWords,
  essayContentSchema,
  locateQuote,
  sentenceAround,
  submissionCreateSchema,
  WRITING_TASK_TYPES,
  WRITING_TASKS,
  writingTaskOf,
  writingTasksOf,
  PROGRAM_REGISTRY,
} from '../src/index.js';

describe('C4 – countEssayWords (đếm từ dùng chung web/server)', () => {
  it.each([
    ['', 0],
    ['   ', 0],
    ['Hello world', 2],
    ["I don't think it's well-known.", 5],
    ['In 2010, 45% of people (3.5 million) used cars.', 9],
    ['Line one.\nLine two!\n\n  Line three?', 6],
    ['e-mail, follow-up – and so on', 5],
    // Đợt 4: mỗi chữ Hán / kana một đơn vị (HSK "80字"); cụm Latin vẫn là một từ
    ['我们明天去图书馆。', 8],
    ['Wi-Fi的密码是1234。', 6],
    ['明日は雨です。', 6],
  ])('%j → %d', (text, n) => {
    expect(countEssayWords(text)).toBe(n);
  });
});

describe('C4 – locateQuote / sentenceAround', () => {
  const text = 'Many people is convinced. Other people is not.\nPeople is people.';
  it('khớp chính xác theo occurrence (vượt quá → lần cuối)', () => {
    expect(locateQuote(text, 'people is', 1)).toEqual([5, 14]);
    const second = locateQuote(text, 'people is', 2)!;
    expect(text.slice(...second)).toBe('people is');
    expect(second[0]).toBeGreaterThan(14);
    expect(locateQuote(text, 'people is', 9)).toEqual(second);
  });
  it('khớp lỏng: hoa thường, khoảng trắng, nháy cong', () => {
    const t = 'It’s   a  “good”\nidea.';
    const s = locateQuote(t, 'it\'s a "good" idea', 1)!;
    expect(t.slice(...s)).toBe('It’s   a  “good”\nidea');
  });
  it('không thấy → null; quote rỗng → null', () => {
    expect(locateQuote(text, 'nowhere to be found')).toBeNull();
    expect(locateQuote(text, '  ')).toBeNull();
  });
  it('câu chứa lỗi theo ranh giới . ! ? xuống dòng', () => {
    expect(sentenceAround(text, locateQuote(text, 'people is', 2)!)).toBe('Other people is not.');
    expect(sentenceAround(text, [48, 57])).toBe('People is people.');
    expect(sentenceAround('x'.repeat(1000), [500, 505], 100)).toHaveLength(100);
  });
});

describe('C4 – cấu hình nhiệm vụ Writing', () => {
  it('mọi nhiệm vụ trỏ phần thi writing có trong registry chương trình', () => {
    for (const t of WRITING_TASK_TYPES) {
      const d = WRITING_TASKS[t];
      const section = PROGRAM_REGISTRY[d.program].sections.find((s) => s.code === d.section_code);
      expect(section, t).toMatchObject({ skill: 'writing', auto: false });
      expect(AI_OUTPUT_SCHEMAS[d.ai_task]).toBeDefined();
    }
  });
  it('bí danh ielts_task1 = Academic; mã lạ → null; lọc theo chương trình', () => {
    expect(writingTaskOf('ielts_task1')?.type).toBe('ielts_task1_academic');
    expect(writingTaskOf('nope')).toBeNull();
    expect(writingTasksOf('toeic').map((d) => d.type)).toEqual(['toeic_w_q1_5', 'toeic_w_q6_7', 'toeic_w_q8']);
    expect(writingTasksOf('jlpt')).toEqual([]);
  });
  it('TOEIC: 40 credit/bài 8 câu chia đều (prompt registry) → 5/câu', () => {
    for (const t of ['toeic_w_q1_5', 'toeic_w_q6_7', 'toeic_w_q8'] as const) expect(WRITING_TASKS[t].credits).toBe(5);
    expect(WRITING_TASKS.ielts_task2.credits).toBeNull();
  });
  it('nội dung essay nhận trường C4 (mô tả ảnh, từ khoá, e-mail, gạch đầu dòng)', () => {
    const c = essayContentSchema.parse({
      type: 'essay',
      stem: 'Write one sentence.',
      task_type: 'toeic_w_q1_5',
      rubric_code: 'grade_writing_toeic',
      keywords: ['water', 'plant'],
      image_description: 'A woman waters a plant.',
      bullets: ['a'],
      request_text: 'Hi',
    });
    expect(c).toMatchObject({ keywords: ['water', 'plant'], answer_key: {} });
    // Đợt 4: tối đa 5 từ bắt buộc (HSK 5 短文)
    expect(essayContentSchema.parse({ ...c, keywords: ['a', 'b', 'c', 'd', 'e'] }).keywords).toHaveLength(5);
    expect(() => essayContentSchema.parse({ ...c, keywords: ['a', 'b', 'c', 'd', 'e', 'f'] })).toThrow();
  });
  it('SubmissionCreate strict: trường lạ bị từ chối', () => {
    expect(() =>
      submissionCreateSchema.parse({ program: 'ielts', kind: 'writing', prompt_ref_type: 'question', user_id: 'x' }),
    ).toThrow();
  });
});

describe('C4 – Zod đầu ra AI giải $ref (nhận xét theo tiêu chí được validate)', () => {
  const base = {
    criterion_scores: { task: 6, coherence_cohesion: 6, lexical_resource: 6, grammatical_range_accuracy: 6 },
    overall: 6,
    weakest_criterion: 'task',
    flags: {
      off_topic: false,
      too_short: false,
      memorized_template: false,
      language_mismatch: false,
      plagiarism_suspected: false,
    },
    errors: [],
    model_answer: {
      target_band: 7,
      text: 'x',
      highlights: Array.from({ length: 6 }, () => ({ phrase: 'p', function: 'f' })),
    },
    confidence: 'normal',
  };
  const cf = { band: 6, strengths: ['ok'], issues: [], how_to_improve: ['do'] };
  it('how_to_improve phải là mảng ≥ 1 phần tử', () => {
    const ok = {
      ...base,
      feedback: {
        summary: 's',
        fix_first: 'f',
        by_criterion: { task: cf, coherence_cohesion: cf, lexical_resource: cf, grammatical_range_accuracy: cf },
      },
    };
    expect(AI_OUTPUT_SCHEMAS.grade_writing_ielts.safeParse(ok).success).toBe(true);
    const bad = {
      ...ok,
      feedback: {
        ...ok.feedback,
        by_criterion: { ...ok.feedback.by_criterion, task: { ...cf, how_to_improve: 'string' } },
      },
    };
    expect(AI_OUTPUT_SCHEMAS.grade_writing_ielts.safeParse(bad).success).toBe(false);
  });
});

describe('Đợt 4 – nhiệm vụ HSK Writing', () => {
  it('HSK 4 câu 0–3, HSK 5 đoạn văn 0–5, đếm theo chữ, phần thi writing theo cấp, chấm bằng grade_writing_hsk', () => {
    expect(writingTasksOf('hsk').map((d) => [d.type, d.max_score, d.length_unit, d.level, d.ai_task])).toEqual([
      ['hsk_w_sentence', 3, 'chars', '4', 'grade_writing_hsk'],
      ['hsk_w_essay', 5, 'chars', '5', 'grade_writing_hsk'],
    ]);
    expect(PROGRAM_REGISTRY.hsk.sections.some((s) => s.code === WRITING_TASKS.hsk_w_essay.section_code)).toBe(true);
    expect(AI_OUTPUT_SCHEMAS.grade_writing_hsk).toBeDefined();
  });
});
