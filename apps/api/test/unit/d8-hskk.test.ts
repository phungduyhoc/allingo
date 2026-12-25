import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { AI_OUTPUT_SCHEMAS, HSKK_BEGINNER_01, HSKK_INTERMEDIATE_01, HSKK_PRACTICE, hskkSpeakingContent, SPEAKING_TASKS, speakingContentSchema, unitCount, type GradeSpeakingHskkOutput, type HskkItemSource } from '@allingo/schemas';
import { PromptRenderer } from '../../src/modules/ai-gateway/core/prompt-renderer.js';
import { buildMock } from '../../src/modules/ai-gateway/providers/mock.provider.js';
import { normalizeSpeaking } from '../../src/modules/grading/speaking/speaking-grader.service.js';
import { hskkPromptMaterial, normalizeHskkSpeaking, pronunciationReference, speakingVariables, type SpeechFacts } from '../../src/modules/grading/speaking/speaking-result.js';
import { SpeakingTasksService, type LoadedSpeakingTask } from '../../src/modules/grading/speaking/speaking-tasks.service.js';
import { toGradingResultDto } from '../../src/modules/grading/writing/writing-result.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROMPTS = parse(fs.readFileSync(path.resolve(here, '../../../../docs/spec/allingo-prompts.yaml'), 'utf8')) as { prompts: Array<{ code: string; user_template: string }> };

const AUDIO = '00000000-0000-4000-8000-0000000000aa';
const IMAGE = '00000000-0000-4000-8000-0000000000bb';
/** Câu HSKK như API nạp từ catalog (asSpeakingTask) */
const loaded = (src: HskkItemSource): LoadedSpeakingTask => {
  const content = speakingContentSchema.parse(hskkSpeakingContent(src, { ...(src.listen_text ? { audio_asset_id: AUDIO } : {}), ...(src.picture ? { image_asset_id: IMAGE } : {}) }));
  return SpeakingTasksService.asSpeakingTask({ question_id: 'q', question_version_id: 'v', program_code: 'hsk', difficulty: 'HSK2', section_code: 'x', content } as never)!;
};
const part = (items: readonly HskkItemSource[], p: HskkItemSource['part']) => items.find((s) => s.part === p)!;
const REPEAT = loaded(part(HSKK_BEGINNER_01.items, 'repeat'));
const LISTEN = loaded(part(HSKK_BEGINNER_01.items, 'listen_answer'));
const ANSWER = loaded(part(HSKK_BEGINNER_01.items, 'answer_question'));
const PICTURE = loaded(part(HSKK_INTERMEDIATE_01.items, 'describe_picture'));
const I_REPEAT = loaded(part(HSKK_PRACTICE.filter((s) => s.level === 'hskk_intermediate'), 'repeat'));

const TRANSCRIPT = '嗯，我是越南人。';
const facts = (over: Partial<SpeechFacts> = {}): SpeechFacts => ({
  durationMs: 4_000,
  transcript: TRANSCRIPT,
  sttConfidence: 0.9,
  assessment: { accuracy: 84, fluency: 80, prosody: null, completeness: 92, pronScore: 82, words: [{ word: '越', accuracy: 58, errorType: 'Mispronunciation', offsetMs: 0, durationMs: 300, phonemes: [{ phoneme: 'yue 4', accuracy: 58 }] }] },
  provider: 'mock',
  locale: 'zh-CN',
  // Câu nhắc lại = có văn bản mẫu → báo nghi sai thanh (A440)
  scripted: true,
  ...over,
});
const out = (over: Partial<GradeSpeakingHskkOutput> = {}, type = 'hskk_repeat'): GradeSpeakingHskkOutput =>
  AI_OUTPUT_SCHEMAS.grade_speaking_hskk.parse({ ...(buildMock('grade_speaking_hskk', `<data>\nquestion_type: ${type}\n</data>\n<user_input>\n${TRANSCRIPT}\n</user_input>`) as object), ...over });

describe('D8 – câu HSKK từ catalog (asSpeakingTask)', () => {
  it('dạng câu theo cấp, câu nghe bí mật chỉ ở prompt, audio/ảnh/pinyin câu hỏi', () => {
    expect([REPEAT.def.type, LISTEN.def.type, ANSWER.def.type, PICTURE.def.type, I_REPEAT.def.type]).toEqual(['hskk_b_repeat', 'hskk_b_listen_answer', 'hskk_b_answer', 'hskk_i_picture', 'hskk_i_repeat']);
    expect(REPEAT.prompt).toMatchObject({ listen_text: part(HSKK_BEGINNER_01.items, 'repeat').listen_text, audio_asset_id: AUDIO, question_number: 1, response_seconds: 10, prep_seconds: 0 });
    expect(ANSWER.prompt.questions_pinyin).toEqual([part(HSKK_BEGINNER_01.items, 'answer_question').question_pinyin]);
    expect(PICTURE.prompt).toMatchObject({ image_asset_id: IMAGE, prep_seconds: 120, response_seconds: 120 });
    expect(PICTURE.prompt.image_description).toBe(part(HSKK_INTERMEDIATE_01.items, 'describe_picture').picture!.description);
    // Câu HSKK gắn nhầm chương trình → bỏ
    expect(SpeakingTasksService.asSpeakingTask({ ...REPEAT.question, program_code: 'jlpt' })).toBeNull();
  });
});

describe('D8 – biến prompt grade_speaking_hskk', () => {
  it('văn bản mẫu PA: nhắc lại = câu nghe; nghe trả lời / trả lời câu hỏi không kịch bản', () => {
    expect(pronunciationReference(REPEAT.def, REPEAT.prompt)).toBe(REPEAT.prompt.listen_text);
    expect(pronunciationReference(LISTEN.def, LISTEN.prompt)).toBeNull();
    expect(pronunciationReference(ANSWER.def, ANSWER.prompt)).toBeNull();
  });

  it('prompt_material theo phần: reference_sentence / heard_question / question_text / picture_description', () => {
    expect(hskkPromptMaterial(REPEAT.def, REPEAT.prompt)).toEqual({ instructions: REPEAT.prompt.stem, reference_sentence: REPEAT.prompt.listen_text });
    expect(hskkPromptMaterial(LISTEN.def, LISTEN.prompt)).toEqual({ instructions: LISTEN.prompt.stem, heard_question: LISTEN.prompt.listen_text });
    expect(hskkPromptMaterial(ANSWER.def, ANSWER.prompt)).toEqual({ instructions: ANSWER.prompt.stem, question_text: ANSWER.prompt.questions![0] });
    expect(hskkPromptMaterial(PICTURE.def, PICTURE.prompt)).toEqual({ instructions: PICTURE.prompt.stem, picture_description: PICTURE.prompt.image_description });
  });

  it('biến đủ cho user_template: cấp theo dạng câu, số câu, độ dài do server đếm, từ đệm tiếng Trung, tone_issues', () => {
    const v = speakingVariables(REPEAT.def, REPEAT.prompt, facts(), { targetBand: null, pronunciationBand: null });
    expect(v).toMatchObject({ level: 'beginner', question_type: 'hskk_repeat', question_number: 1, time_limit_sec: 10, duration_sec: 4, char_count: unitCount(TRANSCRIPT), filler_count: 1, transcript: TRANSCRIPT });
    expect((v.pa_summary as { tone_issues?: unknown[] }).tone_issues).toBeDefined();
    expect(speakingVariables(PICTURE.def, PICTURE.prompt, facts(), { targetBand: null, pronunciationBand: null }).level).toBe('intermediate');
    const tpl = PROMPTS.prompts.find((p) => p.code === 'grade_speaking_hskk')!;
    const msgs = new PromptRenderer().render({ taskCode: 'grade_speaking_hskk', systemPrompt: 'SYS', userTemplate: tpl.user_template, fewShots: [], modelPolicy: { partials: {} } } as never, speakingVariables(LISTEN.def, LISTEN.prompt, facts(), { targetBand: null, pronunciationBand: null }));
    const user = msgs.at(-1)!.content;
    expect(user).toContain('level: beginner | question_type: hskk_listen_answer | question_number: 16 | time_limit_sec: 12');
    expect(user).toContain('heard_question');
    expect(user).toMatch(/<user_input>\s*嗯，我是越南人。/);
  });
});

describe('D8 – chuẩn hoá kết quả HSKK (thang câu 0–4 / 0–10)', () => {
  it('nhắc lại: điểm/max 4, nhận xét theo chiều, bài mẫu + pinyin; normalizeSpeaking chuyển đúng nhánh', () => {
    const r = normalizeHskkSpeaking(REPEAT.def, out(), facts());
    expect(r).toMatchObject({ rubric_code: 'hskk_speaking', overall: 3, criterion_scores: { score: 3 } });
    expect(r.feedback).toMatchObject({ scale: 'points', max_score: 4, by_criterion: {}, requirements_met: [], word_count: unitCount(TRANSCRIPT), model_overall: 3, warnings: [] });
    expect(Object.keys(r.feedback.dimension_notes!)).toEqual(['completeness', 'pronunciation_tones']);
    expect(r.model_answer).toMatch(/[一-鿿]/u);
    expect(r.model_answer_meta).toMatchObject({ target_band: null, highlights: [], pinyin: expect.stringMatching(/[āáǎàēéěèīíǐìōóǒòūúǔù]/u) });
    expect(normalizeSpeaking(REPEAT.def, out(), facts(), null)).toEqual(r);
  });

  it('trần nhắc lại: completeness < 50 → tối đa 2/4 + cảnh báo repeat_incomplete; phần khác không áp trần', () => {
    const capped = normalizeHskkSpeaking(REPEAT.def, out({ score: 4 }), facts({ assessment: { ...facts().assessment!, completeness: 40 } }));
    expect(capped.overall).toBe(2);
    expect(capped.feedback.model_overall).toBe(4);
    expect(capped.feedback.flags).toMatchObject({ repeat_incomplete: true });
    expect(capped.feedback.warnings).toContain('repeat_incomplete');
    expect(normalizeHskkSpeaking(REPEAT.def, out({ score: 4 }), facts({ assessment: { ...facts().assessment!, completeness: 50 } })).overall).toBe(4);
    expect(normalizeHskkSpeaking(LISTEN.def, out({ score: 4 }, 'hskk_listen_answer'), facts({ assessment: { ...facts().assessment!, completeness: 10 } })).overall).toBe(4);
  });

  it('câu dài: thang 10, kẹp điểm; không lời nói → 0; ghi âm ngắn → too_short', () => {
    expect(normalizeHskkSpeaking(ANSWER.def, out({ score: 9, max_score: 10 }, 'hskk_answer_question'), facts({ durationMs: 80_000 })).overall).toBe(9);
    expect(normalizeHskkSpeaking(REPEAT.def, out({ score: 10 }), facts()).overall).toBe(4);
    expect(normalizeHskkSpeaking(ANSWER.def, out({ score: 6 }, 'hskk_answer_question'), facts({ transcript: '  ' })).overall).toBe(0);
    const short = normalizeHskkSpeaking(ANSWER.def, out({}, 'hskk_answer_question'), facts({ durationMs: 10_000 }));
    expect(short.feedback.flags).toMatchObject({ too_short: true });
    expect(short.feedback.warnings).toEqual(['too_short', 'low_confidence']);
  });

  it('DTO GradingResult: model_answer_meta.pinyin + dimension_notes', () => {
    const r = normalizeHskkSpeaking(PICTURE.def, out({}, 'hskk_describe_picture'), facts({ durationMs: 100_000 }));
    const row = { id: '00000000-0000-4000-8000-000000000001', rubricCode: r.rubric_code, overallScore: String(r.overall), criterionScores: r.criterion_scores, feedback: r.feedback, errors: r.errors, modelAnswer: r.model_answer, modelAnswerMeta: r.model_answer_meta, confidence: r.confidence, gradedAt: new Date() };
    const dto = toGradingResultDto(row, { revealSuggestions: true });
    expect(dto).toMatchObject({ scale: 'points', max_score: 10, overall_score: 7 });
    expect(dto.model_answer_meta?.pinyin).toBe(r.model_answer_meta?.pinyin);
    expect(dto.feedback.dimension_notes).toEqual(r.feedback.dimension_notes);
  });

  it('credit theo dạng câu: nhắc lại/nghe trả lời 2, câu dài 7', () => {
    expect([REPEAT, LISTEN, ANSWER, PICTURE].map((t) => t.def.credits)).toEqual([2, 2, 7, 7]);
    expect(SPEAKING_TASKS.hskk_i_answer.credits).toBe(7);
  });
});
