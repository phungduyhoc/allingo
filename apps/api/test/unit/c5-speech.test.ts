import { describe, expect, it } from 'vitest';
import { AI_OUTPUT_SCHEMAS, SPEAKING_TASKS } from '@allingo/schemas';
import { buildMock } from '../../src/modules/ai-gateway/providers/mock.provider.js';
import { normalizeIeltsSpeaking, normalizeToeicSpeaking, paSummary, speakingVariables, topMispronounced, type SpeechFacts } from '../../src/modules/grading/speaking/speaking-result.js';
import { MOCK_TRANSCRIPTS, MockSpeechProvider, parseAssessmentResponse, parseTranscriptionResponse, pronunciationAssessmentHeader, referenceCoverage } from '../../src/modules/speech/index.js';

const facts = (over: Partial<SpeechFacts> = {}): SpeechFacts => ({
  durationMs: 95_000,
  transcript: MOCK_TRANSCRIPTS[0]!,
  sttConfidence: 0.9,
  provider: 'mock',
  assessment: { accuracy: 82, fluency: 78, prosody: 70, completeness: 95, pronScore: 80, words: [{ word: 'hometown', accuracy: 45, errorType: 'Mispronunciation', offsetMs: 0, durationMs: 300 }, { word: 'quiet', accuracy: 90, errorType: 'None', offsetMs: 300, durationMs: 300 }] },
  ...over,
});

describe('C5 – biến prompt Speaking (transcript chỉ trong <user_input>, số liệu thời gian do server đo)', () => {
  it('IELTS: part, wpm, từ đệm, câu hỏi (cue card), pa_summary có given band + từ kém', () => {
    const v = speakingVariables(SPEAKING_TASKS.ielts_part2, { stem: 'Describe a book.', cue_points: ['what it was'] }, facts(), { targetBand: 7, pronunciationBand: 6 });
    expect(v).toMatchObject({ part: '2', duration_sec: 95, filler_count: 1, target_band: 7, transcript: MOCK_TRANSCRIPTS[0] });
    expect(v.questions).toEqual(['Describe a book.', 'You should say: what it was']);
    expect(v.pa_summary).toMatchObject({ given_pronunciation_band: 6, top_mispronounced: [{ word: 'hometown', score: 45 }] });
    expect(Object.keys(v)).not.toContain('user_id');
  });
  it('TOEIC: question_type/number, prompt_material theo dạng', () => {
    const v = speakingVariables(SPEAKING_TASKS.toeic_s_q8_10, { stem: 'Use the info.', info_text: 'Schedule', questions: ['When?'] }, facts({ durationMs: 20_000 }), { targetBand: null, pronunciationBand: null });
    expect(v).toMatchObject({ question_number: 8, question_type: 'q8_10_respond_with_info', time_limit_sec: 30, duration_sec: 20, prompt_material: { instructions: 'Use the info.', provided_information: 'Schedule', questions: ['When?'] } });
    expect(topMispronounced(facts())).toEqual([{ word: 'hometown', score: 45 }]);
    expect(paSummary(facts({ assessment: null }), null)).toMatchObject({ accuracy: 0, top_mispronounced: [] });
  });
});

describe('C5 – chuẩn hoá đầu ra Speaking', () => {
  it('IELTS: pronunciation ép theo PA, too_short theo thời lượng Part 2 < 60 s, lỗi định vị trong transcript', () => {
    const user = `<data>\npart: 2 | duration_sec: 40\npronunciation_assessment: {"given_pronunciation_band":6}\n</data>\n<user_input>\n${MOCK_TRANSCRIPTS[0]}\n</user_input>`;
    const out = AI_OUTPUT_SCHEMAS.grade_speaking_ielts.parse(buildMock('grade_speaking_ielts', user));
    const n = normalizeIeltsSpeaking(SPEAKING_TASKS.ielts_part2, { ...out, criterion_scores: { ...out.criterion_scores, pronunciation: 9 } }, facts({ durationMs: 40_000 }), 6.5);
    expect(n.criterion_scores.pronunciation).toBe(6.5);
    expect(n.feedback.flags).toMatchObject({ too_short: true });
    expect(n.confidence).toBe('low');
    const sva = n.errors.find((e) => e.quote === 'People is')!;
    expect(MOCK_TRANSCRIPTS[0]!.slice(...sva.span!)).toBe('People is');
    expect(n.connectors_used).toEqual(['however', 'for example']);
  });
  it('TOEIC: điểm trong thang câu, không lời nói → 0', () => {
    const out = AI_OUTPUT_SCHEMAS.grade_speaking_toeic.parse(buildMock('grade_speaking_toeic', '<data>\nquestion_number: 1 | question_type: q1_2_read_aloud\n</data>\n<user_input>\nWelcome to the library.\n</user_input>'));
    expect(out.max_score).toBe(3);
    expect(normalizeToeicSpeaking(SPEAKING_TASKS.toeic_s_q1_2, out, facts({ durationMs: 30_000 })).overall).toBeLessThanOrEqual(3);
    expect(normalizeToeicSpeaking(SPEAKING_TASKS.toeic_s_q1_2, { ...out, score: 3 }, facts({ transcript: '' })).overall).toBe(0);
  });
});

describe('C5/C6 – SpeechProvider', () => {
  it('mock STT tất định theo audio, PA có âm vị theo từ', async () => {
    const p = new MockSpeechProvider({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', timeoutMs: 1000 });
    const a = Buffer.from('audio-a');
    const t1 = await p.transcribe({ data: a, mime: 'audio/wav' }, 'en-US');
    expect(MOCK_TRANSCRIPTS).toContain(t1.text);
    expect((await p.transcribe({ data: a, mime: 'audio/wav' }, 'en-US')).text).toBe(t1.text);
    expect(t1.segments.length).toBeGreaterThan(1);
    const pa = await p.assessPronunciation({ data: a, mime: 'audio/wav' }, 'Good morning team', 'en-US');
    expect(pa.words.map((w) => w.word)).toEqual(['Good', 'morning', 'team']);
    expect(pa.words[1]!.phonemes!.map((x) => x.phoneme)).toEqual(['m', 'o', 'rn', 'i', 'ng']);
  });
  it('Azure: header Granularity=Phoneme; parse âm vị + STT', () => {
    expect(JSON.parse(Buffer.from(pronunciationAssessmentHeader('Hi', 'en-US'), 'base64').toString())).toMatchObject({ Granularity: 'Phoneme', EnableProsodyAssessment: 'True' });
    const pa = parseAssessmentResponse({ RecognitionStatus: 'Success', NBest: [{ PronunciationAssessment: { AccuracyScore: 80, FluencyScore: 70, CompletenessScore: 90 }, Words: [{ Word: 'hi', PronunciationAssessment: { AccuracyScore: 60 }, Phonemes: [{ Phoneme: 'h', PronunciationAssessment: { AccuracyScore: 50 } }, { Phoneme: 'ay', PronunciationAssessment: { AccuracyScore: 70 } }] }] }] });
    expect(pa.words[0]!.phonemes).toEqual([{ phoneme: 'h', accuracy: 50 }, { phoneme: 'ay', accuracy: 70 }]);
    const tr = parseTranscriptionResponse({ RecognitionStatus: 'Success', Offset: 5_000_000, Duration: 20_000_000, NBest: [{ Display: 'Hello there.', Confidence: 0.93 }] });
    expect(tr).toMatchObject({ text: 'Hello there.', confidence: 0.93, segments: [{ start_ms: 500, end_ms: 2500, text: 'Hello there.' }] });
    expect(parseTranscriptionResponse({ RecognitionStatus: 'NoMatch' }).text).toBe('');
  });
  it('độ phủ văn bản mẫu (completeness bài đọc to nhiều đoạn)', () => {
    expect(referenceCoverage('the cat sat on the mat', 'the cat sat on a mat')).toBe(83.3);
    expect(referenceCoverage('', 'x')).toBe(0);
  });
});
