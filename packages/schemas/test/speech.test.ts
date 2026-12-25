import { describe, expect, it } from 'vitest';
import { AI_OUTPUT_SCHEMAS, PROGRAM_REGISTRY, SPEAKING_TASK_TYPES, SPEAKING_TASKS, diffDictation, dictationTokens, dictationUnitOf, speakingContentSchema, speakingTaskOf, speakingTasksOf, submissionSchema } from '../src/index.js';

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
    const speaking = { ...base, task_type: 'ielts_part2', language: 'en', questions: [], cue_points: ['what'], reading_text: null, info_text: null, situation: null, listener: null, audio: null, prep_seconds: 60, response_seconds: 120 };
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
  it('tiếng Anh giữ nguyên chế độ từ (unit = word, không có ruby)', () => {
    const r = diffDictation('The delivery van is parked outside the warehouse.', 'The delivery vans parked outside warehouse');
    expect(r.unit).toBe('word');
    expect(dictationUnitOf('The court costs twelve pounds per hour.')).toBe('word');
    expect(r.words.map((w) => `${w.expected}:${w.status}`)).toEqual(['the:correct', 'delivery:correct', 'van:close', 'is:missing', 'parked:correct', 'outside:correct', 'the:missing', 'warehouse:correct']);
    expect(r.words.some((w) => 'ruby' in w)).toBe(false);
  });
});

describe('D8 – chép chính tả tiếng Nhật/Trung (từng chữ, nhóm chú âm)', () => {
  const REF = '{今日|きょう}は{会議|かいぎ}がありますか。';
  const marks = (r: ReturnType<typeof diffDictation>) => r.words.map((w) => `${w.expected}:${w.status}`);

  it('đơn vị chữ: nhóm chú âm là một đơn vị, kana/chữ Hán ngoài nhóm từng chữ; dấu câu không chấm', () => {
    expect(dictationUnitOf(REF)).toBe('char');
    const r = diffDictation(REF, '今日は会議がありますか');
    expect(r.unit).toBe('char');
    expect(r.words.map((w) => w.expected)).toEqual(['今日', 'は', '会議', 'が', 'あ', 'り', 'ま', 'す', 'か']);
    expect(r.words.filter((w) => w.ruby).map((w) => w.ruby)).toEqual(['きょう', 'かいぎ']);
    expect(r).toMatchObject({ score: 1, is_correct: true, extra: [] });
  });

  it('gõ chữ Hán, gõ cách đọc kana, hoặc trộn – đều đúng', () => {
    expect(diffDictation(REF, '今日は会議がありますか。').score).toBe(1);
    expect(diffDictation(REF, 'きょうはかいぎがありますか').score).toBe(1);
    expect(diffDictation(REF, 'きょうは会議がありますか？').score).toBe(1);
    expect(diffDictation(REF, '今日はかいぎがありますか').words.find((w) => w.expected === '会議')).toMatchObject({ typed: 'かいぎ', status: 'correct', ruby: 'かいぎ' });
  });

  it('katakana ≈ hiragana cho cách đọc của nhóm chú âm (kể cả nửa khổ); kana ngoài nhóm so khớp chính xác', () => {
    expect(diffDictation(REF, 'キョウはカイギがありますか').score).toBe(1);
    expect(diffDictation(REF, 'ｷｮｳは会議がありますか').score).toBe(1);
    const strict = diffDictation(REF, '今日ハ会議がありますか');
    expect(strict.words.find((w) => w.expected === 'は')).toMatchObject({ typed: 'ハ', status: 'wrong' });
  });

  it('dấu câu và khoảng trắng bị bỏ qua ở cả đáp án lẫn bài gõ; chữ số toàn khổ = nửa khổ', () => {
    expect(diffDictation('お{客|きゃく}さん、{6時|ろくじ}に{来|く}るんだけど、まだ{準備|じゅんび}が{終|お}わってないの。', 'お客さん ６時に来るんだけど まだ準備が終わってないの').score).toBe(1);
    expect(diffDictation('{6時|ろくじ}に{来|く}る。', 'ろくじにくる').score).toBe(1);
  });

  it('sai/thiếu/thừa: cách đọc sai 1 chữ = close, chữ khác = wrong, chữ gõ thừa liền nhau gộp một phần tử', () => {
    const r = diffDictation(REF, 'きよう会議がありませか');
    expect(marks(r)).toEqual(['今日:close', 'は:missing', '会議:correct', 'が:correct', 'あ:correct', 'り:correct', 'ま:correct', 'す:wrong', 'か:correct']);
    expect(r.extra).toEqual([]);
    // (6 đúng + 0,5 gần đúng) / 9 đơn vị
    expect(r.score).toBe(0.722);
    expect(r.is_correct).toBe(false);
    expect(diffDictation(REF, '今日は会議がありますかですね').extra).toEqual(['ですね']);
    // Chữ thừa ngay trước nhóm chú âm không bị gộp thành "sai" của nhóm
    const extraMid = diffDictation(REF, 'きょうはあの会議がありますか');
    expect(extraMid).toMatchObject({ score: 1, extra: ['あの'] });
    expect(diffDictation(REF, '').words.every((w) => w.status === 'missing')).toBe(true);
  });

  it('tiếng Trung: từng chữ Hán so khớp chính xác (không nhận pinyin), dấu câu bỏ qua', () => {
    const ref = '你好，请问去火车站怎么走？';
    expect(diffDictation(ref, '你好请问去火车站怎么走').score).toBe(1);
    const r = diffDictation(ref, '你好请问去火车占怎么走');
    expect(marks(r)).toContain('站:wrong');
    expect(r.words).toHaveLength(11);
    expect(diffDictation(ref, 'nǐ hǎo qǐngwèn qù huǒchēzhàn zěnme zǒu').score).toBe(0);
  });
});
