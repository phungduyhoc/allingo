import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { AI_OUTPUT_SCHEMAS, JLPT_SPEAKING_N3, rubyToPlain, SPEAKING_TASKS, unitCount, type GradeSpeakingJlptOutput } from '@allingo/schemas';
import { PromptRenderer } from '../../src/modules/ai-gateway/core/prompt-renderer.js';
import { buildMock } from '../../src/modules/ai-gateway/providers/mock.provider.js';
import { DEV_FLAG_FALLBACKS, flagFallback, FLAG_FALLBACKS, PUBLIC_FLAG_KEYS } from '../../src/modules/billing/feature-flags.service.js';
import { normalizeSpeaking } from '../../src/modules/grading/speaking/speaking-grader.service.js';
import { jlptPromptMaterial, normalizeJlptSpeaking, pronunciationReference, speakingVariables, type SpeakingPrompt, type SpeechFacts } from '../../src/modules/grading/speaking/speaking-result.js';
import { SpeakingTasksService } from '../../src/modules/grading/speaking/speaking-tasks.service.js';
import { toGradingResultDto } from '../../src/modules/grading/writing/writing-result.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROMPTS = parse(fs.readFileSync(path.resolve(here, '../../../../docs/spec/allingo-prompts.yaml'), 'utf8')) as { prompts: Array<{ code: string; user_template: string }> };

const src = (task: string) => JLPT_SPEAKING_N3.find((s) => s.task === task)!;
const promptOf = (task: string): SpeakingPrompt => {
  const s = src(task);
  return { stem: s.instruction, cue_points: s.points ?? [], reading_text: s.reading_text, situation: s.situation, listener: s.listener, listen_text: s.listen_text, prep_seconds: s.prep_sec, response_seconds: s.response_sec, level: 'N3' };
};
const TRANSCRIPT = 'えーと、はじめまして。グエンです。ベトナムから来ました。どうぞよろしくお願いします。';
const facts = (over: Partial<SpeechFacts> = {}): SpeechFacts => ({
  durationMs: 30_000,
  transcript: TRANSCRIPT,
  sttConfidence: 0.9,
  assessment: { accuracy: 82, fluency: 75, prosody: null, completeness: 96, pronScore: 80, words: [{ word: '来', accuracy: 55, errorType: 'Mispronunciation', offsetMs: 0, durationMs: 300, phonemes: [] }] },
  provider: 'mock',
  locale: 'ja-JP',
  ...over,
});
const ruby = /\{[^{}|]+\|[^{}]+\}/;

/** D8 – Giai đoạn 4: biến prompt grade_speaking_jlpt, chuẩn hoá kết quả, văn bản mẫu bỏ chú âm, cờ ra mắt tối */
describe('D8 – biến prompt grade_speaking_jlpt', () => {
  it('đọc to: văn bản mẫu PA = đoạn đọc BỎ chú âm; tiếng Anh/không kịch bản không đổi', () => {
    const p = promptOf('read_aloud');
    expect(pronunciationReference(SPEAKING_TASKS.jlpt_read_aloud, p)).toBe(rubyToPlain(p.reading_text!));
    expect(pronunciationReference(SPEAKING_TASKS.jlpt_read_aloud, p)).not.toMatch(ruby);
    expect(pronunciationReference(SPEAKING_TASKS.toeic_s_q1_2, { reading_text: 'Welcome to the library.' })).toBe('Welcome to the library.');
    expect(pronunciationReference(SPEAKING_TASKS.jlpt_situational, promptOf('situational'))).toBeNull();
  });

  it('prompt_material theo dạng bài, mọi chữ bỏ chú âm; kể lại gửi heard_text (đoạn nghe bí mật)', () => {
    const read = jlptPromptMaterial(SPEAKING_TASKS.jlpt_read_aloud, promptOf('read_aloud'));
    expect(read).toEqual({ instructions: rubyToPlain(src('read_aloud').instruction), text_to_read: rubyToPlain(src('read_aloud').reading_text!) });
    const intro = jlptPromptMaterial(SPEAKING_TASKS.jlpt_self_intro, promptOf('self_intro'));
    expect(intro.points_to_cover).toEqual(src('self_intro').points!.map(rubyToPlain));
    const sit = jlptPromptMaterial(SPEAKING_TASKS.jlpt_situational, promptOf('situational'));
    expect(sit).toMatchObject({ situation: rubyToPlain(src('situational').situation!), listener: rubyToPlain(src('situational').listener!) });
    const retell = jlptPromptMaterial(SPEAKING_TASKS.jlpt_retell, promptOf('retell'));
    expect(retell.heard_text).toBe(rubyToPlain(src('retell').listen_text!));
    for (const m of [read, intro, sit, retell]) expect(JSON.stringify(m)).not.toMatch(ruby);
  });

  it('biến đủ cho user_template: cấp (đề → ghi danh → N3), độ dài do server đếm, từ đệm tiếng Nhật, pa_summary không band', () => {
    const v = speakingVariables(SPEAKING_TASKS.jlpt_self_intro, promptOf('self_intro'), facts(), { targetBand: 7, pronunciationBand: null, level: 'N2' });
    expect(v).toMatchObject({ level: 'N3', question_type: 'jlpt_self_intro', time_limit_sec: 60, duration_sec: 30, char_count: unitCount(TRANSCRIPT), filler_count: 1, transcript: TRANSCRIPT });
    expect(v.chars_per_min).toBeGreaterThan(0);
    expect((v.pa_summary as { given_pronunciation_band: unknown }).given_pronunciation_band).toBeNull();
    expect(v).not.toHaveProperty('target_band');
    // Đề không gắn cấp → cấp mục tiêu của ghi danh; cấp lạ → N3
    expect(speakingVariables(SPEAKING_TASKS.jlpt_self_intro, { ...promptOf('self_intro'), level: 'B1' }, facts(), { targetBand: null, pronunciationBand: null, level: 'N2' }).level).toBe('N2');
    expect(speakingVariables(SPEAKING_TASKS.jlpt_self_intro, { ...promptOf('self_intro'), level: null }, facts(), { targetBand: null, pronunciationBand: null, level: 'x' }).level).toBe('N3');
    // Template render đủ biến, transcript chỉ trong <user_input>, không ngoặc chú âm
    const tpl = PROMPTS.prompts.find((p) => p.code === 'grade_speaking_jlpt')!;
    const msgs = new PromptRenderer().render({ taskCode: 'grade_speaking_jlpt', systemPrompt: 'SYS', userTemplate: tpl.user_template, fewShots: [], modelPolicy: { partials: {} } } as never, speakingVariables(SPEAKING_TASKS.jlpt_retell, promptOf('retell'), facts(), { targetBand: null, pronunciationBand: null }));
    const user = msgs.at(-1)!.content;
    expect(user).toContain('level: N3 | question_type: jlpt_retell | time_limit_sec: 60');
    expect(user).toContain(`char_count: ${unitCount(TRANSCRIPT)}`);
    expect(user).toContain('heard_text');
    expect(user).toMatch(/<user_input>\s*えーと、はじめまして。/);
    expect(user).not.toMatch(ruby);
  });
});

describe('D8 – chuẩn hoá kết quả luyện nói JLPT (thang 0–5)', () => {
  const out = (over: Partial<GradeSpeakingJlptOutput> = {}): GradeSpeakingJlptOutput =>
    AI_OUTPUT_SCHEMAS.grade_speaking_jlpt.parse({ ...(buildMock('grade_speaking_jlpt', `<data>\nquestion_type: jlpt_situational\n</data>\n<user_input>\n${TRANSCRIPT}\n</user_input>`) as object), ...over });

  it('điểm/ max 5, nhận xét theo chiều, bài mẫu thường + chú âm, không band IELTS', () => {
    const r = normalizeJlptSpeaking(SPEAKING_TASKS.jlpt_situational, out(), facts());
    expect(r).toMatchObject({ rubric_code: 'jlpt_speaking_practice', overall: 3, criterion_scores: { score: 3 } });
    expect(r.feedback).toMatchObject({ scale: 'points', max_score: 5, by_criterion: {}, requirements_met: [], word_count: unitCount(TRANSCRIPT) });
    expect(Object.keys(r.feedback.dimension_notes!)).toEqual(['pronunciation', 'grammar']);
    expect(r.model_answer).not.toMatch(ruby);
    expect(r.model_answer_meta?.ruby).toMatch(ruby);
    expect(rubyToPlain(r.model_answer_meta!.ruby!)).toBe(r.model_answer);
    expect(r.model_answer_meta?.target_band).toBeNull();
    expect(r.errors[0]).toMatchObject({ quote: expect.any(String), span: expect.any(Array) });
    expect(normalizeSpeaking(SPEAKING_TASKS.jlpt_situational, out(), facts(), 6)).toEqual(r);
  });

  it('kẹp điểm, không lời nói → 0, ghi âm ngắn → too_short + low; ruby không có chú âm → null; chiều rỗng bị bỏ', () => {
    expect(normalizeJlptSpeaking(SPEAKING_TASKS.jlpt_read_aloud, out({ score: 5 }), facts({ transcript: '   ' })).overall).toBe(0);
    const short = normalizeJlptSpeaking(SPEAKING_TASKS.jlpt_retell, out({ improved_response_ruby: 'ひらがなだけ', improved_response: '', dimension_notes: { content: 'ok', register: ' ' } }), facts({ durationMs: 5_000 }));
    expect(short.feedback.flags).toMatchObject({ too_short: true });
    expect(short.confidence).toBe('low');
    expect(short.feedback.warnings).toEqual(['too_short', 'low_confidence']);
    expect(short.model_answer_meta?.ruby).toBeNull();
    expect(short.model_answer).toBe('ひらがなだけ');
    expect(short.feedback.dimension_notes).toEqual({ content: 'ok' });
  });

  it('DTO GradingResult: trả dimension_notes và model_answer_meta.ruby; chấm khác không có dimension_notes', () => {
    const r = normalizeJlptSpeaking(SPEAKING_TASKS.jlpt_self_intro, out(), facts());
    const row = { id: '00000000-0000-4000-8000-000000000001', rubricCode: r.rubric_code, overallScore: String(r.overall), criterionScores: r.criterion_scores, feedback: r.feedback, errors: r.errors, modelAnswer: r.model_answer, modelAnswerMeta: r.model_answer_meta, confidence: r.confidence, gradedAt: new Date() };
    const dto = toGradingResultDto(row, { revealSuggestions: true });
    expect(dto).toMatchObject({ scale: 'points', max_score: 5, overall_score: 3, weakest_criterion: null });
    expect(dto.feedback.dimension_notes).toEqual(r.feedback.dimension_notes);
    expect(dto.model_answer_meta?.ruby).toBe(r.model_answer_meta?.ruby);
    expect(toGradingResultDto({ ...row, feedback: { ...r.feedback, dimension_notes: undefined } }).feedback).not.toHaveProperty('dimension_notes');
  });
});

describe('D8 – đề luyện nói JLPT từ catalog', () => {
  it('asSpeakingTask: giữ tình huống/người nghe/đoạn nghe (bí mật, chỉ cho prompt) + audio + cấp', () => {
    const s = src('retell');
    const audio = '00000000-0000-4000-8000-0000000000aa';
    const q = { question_id: 'q', question_version_id: 'v', program_code: 'jlpt', difficulty: 'N3', content: { type: 'speaking', stem: s.instruction, task_type: 'jlpt_retell', prep_seconds: 20, response_seconds: 60, rubric_code: 'jlpt_speaking_practice', cue_points: [], listen_text: s.listen_text, media: { audio_asset_id: audio, listen_policy: 'free' }, answer_key: {} } };
    const t = SpeakingTasksService.asSpeakingTask(q as never)!;
    expect(t.def.type).toBe('jlpt_retell');
    expect(t.prompt).toMatchObject({ listen_text: s.listen_text, audio_asset_id: audio, level: 'N3' });
    // Đề JLPT gắn nhầm chương trình khác → bỏ
    expect(SpeakingTasksService.asSpeakingTask({ ...q, program_code: 'ielts' } as never)).toBeNull();
  });
});

describe('D8 – cờ ra mắt tối ff.grading.speaking_cjk', () => {
  // v1.2 – R1 (bản 1.0 năm ra mắt, quyết định chủ sản phẩm): luyện nói tiếng Nhật/Trung + 4 chương trình mở cả staging/production
  it('công khai; mặc định bật ở mọi môi trường từ v1.2 – R1 (D8: tắt ở staging/production); cờ khác không đổi', () => {
    expect(PUBLIC_FLAG_KEYS).toContain('ff.grading.speaking_cjk');
    expect(FLAG_FALLBACKS['ff.grading.speaking_cjk']).toBe(true);
    expect(DEV_FLAG_FALLBACKS['ff.grading.speaking_cjk']).toBe(true);
    expect(['development', 'test', 'staging', 'production'].map((e) => flagFallback('ff.grading.speaking_cjk', e))).toEqual([true, true, true, true]);
    expect(flagFallback('ff.catalog.program.jlpt', 'development')).toBe(true);
    expect(flagFallback('ff.ai.explain', 'production')).toBe(true);
    expect(flagFallback('ff.unknown.key', 'production')).toBe(true);
  });
});
