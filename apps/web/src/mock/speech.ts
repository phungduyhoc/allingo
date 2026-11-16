import { SPEAKING_TASKS, diffDictation, type DictationItem, type PronunciationScore, type SpeakingTask, type SpeakingTaskType, type Video, type VideoDetail } from '@allingo/schemas/api/speech';
import type { GradingResult } from '@allingo/schemas/api/writing';
import type { MockState, MockUserRecord } from './state';

/**
 * "Máy chủ" giả lập C5/C6 (dev:mock / E2E): đề Speaking, bộ câu shadowing (TTS), chấm phát âm giả (điểm tất định theo câu +
 * kích thước ghi âm), chép chính tả (audio WAV im lặng sinh tại chỗ, đáp án ở "server" mock). Không phải chấm thật.
 */

type Ctx = { url: URL; params: Record<string, string>; body: unknown; method: string; locale: string; headers: Headers };
type Handler = (ctx: Ctx) => Promise<Response> | Response;
export interface SpeechMockDeps<R> {
  state: MockState & { speech?: MockSpeechState };
  persist: () => void;
  route: (method: string, path: string, handler: Handler) => R;
  json: (status: number, body: unknown) => Response;
  error: (status: number, code: string, message: string, details?: Record<string, unknown>) => Response;
  uuid: () => string;
  requireUser: () => MockUserRecord | Response;
  isPro: (u: MockUserRecord) => boolean;
  flagOn: (key: string) => boolean;
}
export interface MockSpeechState {
  best: Record<string, Record<string, number>>; // user → sentence → điểm cao nhất
  used: Record<string, true>; // recording đã chấm
}

const sid = (n: number) => `00000000-0000-4000-8000-0000000c50${String(n).padStart(2, '0')}`;
const svid = (n: number) => `00000000-0000-4000-8000-0000000c51${String(n).padStart(2, '0')}`;

type SpeakingSeed = Omit<SpeakingTask, 'my_last' | 'scale' | 'max_score' | 'section_code' | 'prep_seconds' | 'response_seconds'> & { prep_seconds?: number; response_seconds?: number };
export const MOCK_SPEAKING_TASKS: SpeakingSeed[] = [
  { question_id: sid(1), question_version_id: svid(1), program: 'ielts', task_type: 'ielts_part1', stem: 'Part 1 – Hometown. Answer each question in two or three sentences.', questions: ['Where is your hometown?', 'What do you like most about living there?'], cue_points: [], reading_text: null, info_text: null, image: null, topic_code: 'travel', difficulty: 'B1', response_seconds: 60 },
  { question_id: sid(2), question_version_id: svid(2), program: 'ielts', task_type: 'ielts_part2', stem: 'Describe a book that you enjoyed reading.', questions: [], cue_points: ['what the book was', 'when you read it', 'what it was about', 'and explain why you enjoyed it'], reading_text: null, info_text: null, image: null, topic_code: 'education', difficulty: 'B2', prep_seconds: 5 },
  { question_id: sid(3), question_version_id: svid(3), program: 'toeic', task_type: 'toeic_s_q1_2', stem: 'Read the text on the screen aloud.', questions: [], cue_points: [], reading_text: 'Welcome to the Harbourview Community Library. Our opening hours have changed this month.', info_text: null, image: null, topic_code: 'office', difficulty: 'B1', prep_seconds: 3 },
  { question_id: sid(4), question_version_id: svid(4), program: 'toeic', task_type: 'toeic_s_q11', stem: 'Some people think employees should be allowed to choose their own working hours. Do you agree or disagree?', questions: [], cue_points: [], reading_text: null, info_text: null, image: null, topic_code: 'hr', difficulty: 'B2' },
];

export function speakingTaskDto(t: SpeakingSeed): Omit<SpeakingTask, 'my_last'> {
  const def = SPEAKING_TASKS[t.task_type];
  return { ...t, section_code: def.section_code, scale: def.scale, max_score: def.max_score, prep_seconds: t.prep_seconds ?? def.prep_sec, response_seconds: t.response_seconds ?? def.response_sec };
}

export const MOCK_TRANSCRIPT = 'Well, I think my hometown is a quiet place. People is very friendly and, um, there are many green parks where families go at the weekend.';

/** Điểm giả tất định 55–95 theo chuỗi */
function det(seed: string, min = 55, max = 95): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.round((min + (h % 1000) / 1000 * (max - min)) * 10) / 10;
}

export function mockPronunciation(text: string, seed: string): PronunciationScore {
  const words = text.split(/\s+/).filter(Boolean).map((w, i) => {
    const word = w.replace(/[^\p{L}\p{N}'-]/gu, '');
    const score = det(`${seed}:${i}`, 45, 98);
    return { word, score, error_type: score < 60 ? 'Mispronunciation' : null, offset_ms: i * 350, duration_ms: 350, phonemes: (word.toLowerCase().match(/[aeiouy]+|[^aeiouy'-]+/g) ?? []).map((p, j) => ({ p, score: det(`${seed}:${i}:${j}`, 40, 98) })) };
  });
  const accuracy = det(`${seed}a`);
  const fluency = det(`${seed}f`);
  const prosody = det(`${seed}p`);
  const completeness = det(`${seed}c`, 80, 100);
  const overall = Math.round((0.4 * accuracy + 0.2 * fluency + 0.2 * prosody + 0.2 * completeness) * 10) / 10;
  const pa = 0.5 * accuracy + 0.25 * fluency + 0.25 * prosody;
  const band = pa >= 92 ? 8 : pa >= 85 ? 7 : pa >= 75 ? 6 : pa >= 65 ? 5 : 4;
  return { accuracy, fluency, prosody, completeness, overall, words, tones: null, pitch_contour: null, transcript: text, band, provider: 'mock' };
}

/** Kết quả chấm Speaking giả (IELTS 4 tiêu chí; TOEIC thang câu) */
export function mockSpeakingResult(id: string, t: SpeakingSeed, previous: number | null): { result: GradingResult; transcript: string } {
  const def = SPEAKING_TASKS[t.task_type];
  const transcript = def.scripted ? (t.reading_text ?? '') : MOCK_TRANSCRIPT;
  const pron = mockPronunciation(transcript, id);
  const errorAt = transcript.indexOf('People is');
  const errors = errorAt >= 0 ? [{ index: 0, span: [errorAt, errorAt + 9] as [number, number], quote: 'People is', type: 'subject_verb_agreement', severity: 'moderate' as const, explanation: 'Chủ ngữ số nhiều cần động từ số nhiều.', suggestion_hidden: false, suggestion: 'People are', grammar_topic_id: null, lesson_id: null, fix: null }] : [];
  const base = { id: `${id.slice(0, 24)}cccccccccccc`, rubric_code: def.rubric_code, max_score: def.max_score, scale: def.scale, warnings: [], errors, pronunciation: pron, confidence: 'normal' as const, is_estimate: true as const, previous_overall: previous, graded_at: new Date().toISOString(), model_answer: 'Well, I come from a small coastal town, and what I love most about it is the relaxed pace of life.', model_answer_meta: { target_band: def.scale === 'band' ? 7.5 : null, highlights: [] } };
  if (def.scale === 'band') {
    const crit = { fluency_coherence: 6, lexical_resource: 6.5, grammatical_range_accuracy: 6, pronunciation: pron.band ?? 6 };
    const mean = (crit.fluency_coherence + crit.lexical_resource + crit.grammatical_range_accuracy + crit.pronunciation) / 4;
    const overall = Math.floor(mean) + (mean % 1 < 0.25 ? 0 : mean % 1 < 0.75 ? 0.5 : 1);
    const cf = (band: number, n: string) => ({ band, strengths: [`${n}: nói tự nhiên.`], issues: [`${n}: còn ngập ngừng.`], how_to_improve: [`${n}: luyện theo cụm.`] });
    return { transcript, result: { ...base, overall_score: overall, criterion_scores: crit, weakest_criterion: 'fluency_coherence', feedback: { summary: 'Bài nói đạt band 6, 1 từ đệm (mock).', by_criterion: { fluency_coherence: cf(crit.fluency_coherence, 'FC'), lexical_resource: cf(crit.lexical_resource, 'LR'), grammatical_range_accuracy: cf(crit.grammatical_range_accuracy, 'GRA'), pronunciation: cf(crit.pronunciation, 'P') }, fix_first: 'Giảm từ đệm "um".', requirements_met: [] }, flags: { too_short: false, off_topic: false, memorized_script: false, language_mismatch: false }, connectors_used: ['and', 'where'] } };
  }
  const score = def.max_score === 5 ? 3 : 2;
  return { transcript, result: { ...base, overall_score: score, criterion_scores: { score }, weakest_criterion: null, feedback: { summary: `Điểm ${score}/${def.max_score} (mock).`, by_criterion: {}, fix_first: null, requirements_met: [{ requirement: 'pronunciation: dễ hiểu', met: true }] }, flags: { too_short: false }, connectors_used: [] } };
}

const SETS: Array<Omit<VideoDetail, 'progress' | 'sentences'> & { sentences: Array<{ id: string; text: string; vi: string }> }> = [
  {
    id: '00000000-0000-4000-8000-0000000c6001',
    youtube_id: null,
    source: 'tts',
    title: 'Office small talk – Monday morning',
    channel: 'Allingo',
    duration_sec: 25,
    category: 'conversation',
    level: 'A2',
    language: 'en',
    voice: 'en-US-JennyNeural',
    sentence_count: 3,
    has_translation: true,
    sentences: [
      { id: '00000000-0000-4000-8000-0000000c6101', text: 'Good morning! Did you have a nice weekend?', vi: 'Chào buổi sáng! Cuối tuần của bạn vui chứ?' },
      { id: '00000000-0000-4000-8000-0000000c6102', text: 'The printer on the third floor is out of paper again.', vi: 'Máy in ở tầng ba lại hết giấy rồi.' },
      { id: '00000000-0000-4000-8000-0000000c6103', text: 'Our team meeting has been moved to two thirty.', vi: 'Cuộc họp nhóm đã dời sang hai giờ ba mươi.' },
    ],
  },
];

/** WAV im lặng 8 kHz 8-bit `seconds` giây (data URI) – audio giả cho chép chính tả */
function silentWavDataUri(seconds: number): string {
  const n = Math.round(8000 * seconds);
  const bytes = new Uint8Array(44 + n);
  const dv = new DataView(bytes.buffer);
  const w = (o: number, s: string) => [...s].forEach((c, i) => (bytes[o + i] = c.charCodeAt(0)));
  w(0, 'RIFF');
  dv.setUint32(4, 36 + n, true);
  w(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, 8000, true);
  dv.setUint32(28, 8000, true);
  dv.setUint16(32, 1, true);
  dv.setUint16(34, 8, true);
  w(36, 'data');
  dv.setUint32(40, n, true);
  bytes.fill(128, 44);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(bin)}`;
}

const DICTATION: Array<{ id: string; program: 'toeic' | 'ielts'; section_code: string; start_ms: number; end_ms: number; text: string; speaker: string | null }> = [
  { id: '00000000-0000-4000-8000-0000000c7001:0', program: 'toeic', section_code: 'part1', start_ms: 0, end_ms: 1500, text: 'The delivery van is parked outside the warehouse.', speaker: 'W1' },
  { id: '00000000-0000-4000-8000-0000000c7001:1', program: 'toeic', section_code: 'part1', start_ms: 1500, end_ms: 3000, text: 'Some boxes are being loaded onto a truck.', speaker: 'M1' },
  { id: '00000000-0000-4000-8000-0000000c7002:0', program: 'ielts', section_code: 'listening_p1', start_ms: 0, end_ms: 1500, text: 'The court costs twelve pounds per hour.', speaker: 'W1' },
];

export function speechMock<R>(deps: SpeechMockDeps<R>): { routes: R[] } {
  const { state, persist, route, json, error, requireUser, isPro, flagOn } = deps;
  const ss = (): MockSpeechState => (state.speech ??= { best: {}, used: {} });
  const launched = (p: string) => p === 'toeic' || flagOn(`ff.catalog.program.${p}`);
  const upload = (u: MockUserRecord, id: string) => {
    const up = (state as { s12?: { uploads?: Record<string, { user_id: string; uploaded: boolean; duration_ms?: number | null }> } }).s12?.uploads?.[id];
    return up && up.user_id === u.id ? up : null;
  };
  const toVideo = (u: MockUserRecord, v: (typeof SETS)[number]): Video => {
    const best = ss().best[u.id] ?? {};
    const done = v.sentences.filter((s) => best[s.id] !== undefined).length;
    const { sentences: _s, ...rest } = v;
    return { ...rest, sentence_count: v.sentences.length, progress: Math.round((done / v.sentences.length) * 1000) / 1000 };
  };
  let audio: string | null = null;
  const audioUri = () => (audio ??= silentWavDataUri(3));

  const routes: R[] = [
    route('GET', '/programs/{program}/speaking-tasks', ({ params, url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!launched(params.program!)) return json(200, { data: [], next_cursor: null });
      const type = url.searchParams.get('task_type') as SpeakingTaskType | null;
      return json(200, { data: MOCK_SPEAKING_TASKS.filter((t) => t.program === params.program && (!type || t.task_type === type)).map((t) => ({ ...speakingTaskDto(t), my_last: null })), next_cursor: null });
    }),
    route('GET', '/speaking-tasks/{questionId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const t = MOCK_SPEAKING_TASKS.find((x) => x.question_id === params.questionId);
      if (!t || !launched(t.program)) return error(404, 'not_found', 'speaking_task not found');
      return json(200, { ...speakingTaskDto(t), my_last: null });
    }),
    route('GET', '/videos', ({ url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const program = url.searchParams.get('program') ?? 'toeic';
      return json(200, { data: program === 'toeic' ? SETS.map((v) => toVideo(u, v)) : [], next_cursor: null });
    }),
    route('GET', '/videos/{videoId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const v = SETS.find((x) => x.id === params.videoId);
      if (!v) return error(404, 'not_found', 'video not found');
      const best = ss().best[u.id] ?? {};
      let t = 0;
      return json(200, { ...toVideo(u, v), sentences: v.sentences.map((s, i) => { const start = t; t += 2500; return { id: s.id, order_no: i + 1, start_ms: start, end_ms: start + 2000, text: s.text, ipa: null, reading: null, translation: s.vi, best_score: best[s.id] ?? null }; }) } satisfies VideoDetail);
    }),
    route('POST', '/shadowing/score', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPro(u)) return error(403, 'forbidden', 'Feature requires an upgrade', { feature: 'shadowing', gate: 'shadowing', upgrade: true });
      const b = (body ?? {}) as { video_sentence_id?: string; recording_id?: string };
      const set = SETS.find((v) => v.sentences.some((s) => s.id === b.video_sentence_id));
      const sentence = set?.sentences.find((s) => s.id === b.video_sentence_id);
      if (!set || !sentence) return error(404, 'not_found', 'video_sentence not found');
      const up = b.recording_id ? upload(u, b.recording_id) : null;
      if (!up) return error(404, 'not_found', 'recording not found');
      if (!up.uploaded) return error(400, 'validation_failed', 'Upload first', { reason: 'recording_not_uploaded' });
      if (ss().used[b.recording_id!]) return error(409, 'conflict', 'Recording already scored', { reason: 'recording_in_use' });
      ss().used[b.recording_id!] = true;
      const score = mockPronunciation(sentence.text, b.recording_id!);
      const best = (ss().best[u.id] ??= {});
      best[sentence.id] = Math.max(best[sentence.id] ?? 0, score.overall);
      persist();
      return json(200, { ...score, submission_id: deps.uuid(), best_score: best[sentence.id], progress: toVideo(u, set).progress });
    }),
    route('POST', '/pronunciation/score', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPro(u)) return error(403, 'forbidden', 'Feature requires an upgrade', { feature: 'shadowing', gate: 'shadowing', upgrade: true });
      const b = (body ?? {}) as { reference_text?: string; recording_id?: string };
      return json(200, mockPronunciation(String(b.reference_text ?? ''), String(b.recording_id ?? 'x')));
    }),
    route('GET', '/programs/{program}/dictation-items', ({ params, url }) => {
      const section = url.searchParams.get('section');
      const data: DictationItem[] = DICTATION.filter((d) => d.program === params.program && (!section || d.section_code === section)).map((d) => ({ id: d.id, program: d.program, section_code: d.section_code, audio_url: audioUri(), expires_at: null, start_ms: d.start_ms, end_ms: d.end_ms, word_count: d.text.split(/\s+/).length, speaker: d.speaker }));
      return json(200, { data });
    }),
    route('POST', '/dictation/check', ({ body }) => {
      const b = (body ?? {}) as { item_id?: string; text?: string };
      const d = DICTATION.find((x) => x.id === b.item_id);
      if (!d) return error(404, 'not_found', 'dictation_item not found');
      if (!String(b.text ?? '').trim()) return error(400, 'validation_failed', 'Empty', { reason: 'empty_text' });
      return json(200, { item_id: d.id, reference_text: d.text, ...diffDictation(d.text, String(b.text)) });
    }),
  ];
  return { routes };
}
