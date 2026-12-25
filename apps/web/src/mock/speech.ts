import { CJK_SPEAKING_FLAG, IMPROMPTU_PART_TASK, SPEAKING_TASKS, VIDEO_MAX_SEC, diffDictation, dictationUnitOf, impromptuDrawSchema, isCjkSpeechLocale, parseSubtitles, speakingLanguageOf, speechLocaleOf, speechLocaleOfLanguage, videoCreateSchema, youtubeIdOf, impromptuPartOfTask, impromptuPartsOf, type DictationItem, type ImpromptuPrompt, type ImpromptuTopicGroup, type PronunciationScore, type SpeakingTask, type SpeakingTaskType, type Video, type VideoDetail } from '@allingo/schemas/api/speech';
import type { GradingResult } from '@allingo/schemas/api/writing';
import { CJK_SHADOWING_SETS, HSK3_FULL_01, JLPT_N3_FULL_01, JLPT_SPEAKING_N3, type CjkTest } from '@allingo/schemas/content/cjk/index';
import { HSKK_IMAGES, HSKK_PRACTICE, hskkSpeakingContent } from '@allingo/schemas/content/hskk/index';
import { HSKK_REPEAT_CAP } from '@allingo/scoring';
import type { LocalizedText } from '@allingo/schemas/common';
import { hasRuby, rubyToPlain } from '@allingo/schemas/question/ruby';
import { unitCount } from '@allingo/schemas/text/cjk';
import type { MockState, MockUserRecord } from './state';

/**
 * "Máy chủ" giả lập C5/C6 (dev:mock / E2E): đề Speaking, bộ câu shadowing (TTS), chấm phát âm giả (điểm tất định theo câu +
 * kích thước ghi âm), chép chính tả (audio WAV im lặng sinh tại chỗ, đáp án ở "server" mock). Không phải chấm thật.
 * D8: luyện nói JLPT (12 bài tự biên soạn – chú âm trong đề, bài kể lại có audio im lặng), bộ shadowing tiếng Nhật/Trung, chấm phát
 * âm theo chữ (zh: âm tiết pinyin + thanh, một âm tiết "nghi sai thanh"), cờ ra mắt tối `ff.grading.speaking_cjk` như API.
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
  /** Đợt 1: video YouTube người học dán (nháp) */
  userVideos?: Record<string, { id: string; owner: string; program: string; youtube_id: string; title: string; sentences: Array<{ id: string; start_ms: number; end_ms: number; text: string; vi: string | null }> }>;
}

const sid = (n: number) => `00000000-0000-4000-8000-0000000c50${String(n).padStart(2, '0')}`;
const svid = (n: number) => `00000000-0000-4000-8000-0000000c51${String(n).padStart(2, '0')}`;

type SpeakingSeed = Omit<SpeakingTask, 'my_last' | 'scale' | 'max_score' | 'section_code' | 'prep_seconds' | 'response_seconds' | 'language' | 'situation' | 'listener' | 'audio'> & {
  prep_seconds?: number;
  response_seconds?: number;
  /** D8 – JLPT tình huống */
  situation?: string | null;
  listener?: string | null;
  /** D8 – chỉ ở "server" mock (không vào DTO đề): bài mẫu + hướng dẫn của tác giả, trả sau khi nộp như API */
  author?: { model_answer: string; explanation: LocalizedText };
  /** D8 – HSKK, chỉ ở "server" mock: câu nghe + pinyin, pinyin bài mẫu (Submission.author_meta sau khi nộp) */
  hskk?: { listen_text: string | null; listen_pinyin: string | null; model_answer_pinyin: string | null };
};

/** D8: 12 bài luyện nói JLPT N3 (cùng nội dung seed demo) – đoạn nghe của bài kể lại KHÔNG có ở đây (chỉ audio) */
const jid = (n: number) => `00000000-0000-4000-8000-0000000d80${String(n).padStart(2, '0')}`;
const jvid = (n: number) => `00000000-0000-4000-8000-0000000d81${String(n).padStart(2, '0')}`;
export const MOCK_JLPT_SPEAKING: SpeakingSeed[] = JLPT_SPEAKING_N3.map((s, i) => ({
  question_id: jid(i + 1),
  question_version_id: jvid(i + 1),
  program: 'jlpt',
  task_type: `jlpt_${s.task}`,
  stem: s.instruction,
  questions: [],
  cue_points: s.points ?? [],
  reading_text: s.reading_text ?? null,
  info_text: null,
  situation: s.situation ?? null,
  listener: s.listener ?? null,
  image: null,
  topic_code: null,
  difficulty: s.level,
  prep_seconds: s.prep_sec,
  response_seconds: s.response_sec,
  author: { model_answer: s.model_answer, explanation: s.explanation },
}));

/**
 * D8: ngân hàng luyện HSKK (22 câu, cùng nội dung seed demo – content/hskk practice): nghe nhắc lại / nghe trả lời chỉ có audio
 * (WAV im lặng – câu nghe không vào DTO như API), trả lời câu hỏi có pinyin, nhìn tranh có tranh SVG.
 */
const hkid = (n: number) => `00000000-0000-4000-8000-0000000d86${String(n).padStart(2, '0')}`;
const hkvid = (n: number) => `00000000-0000-4000-8000-0000000d87${String(n).padStart(2, '0')}`;
const svgUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
export const MOCK_HSKK_SPEAKING: SpeakingSeed[] = HSKK_PRACTICE.map((src, i) => {
  const c = hskkSpeakingContent(src);
  const image = src.picture ? HSKK_IMAGES[src.picture.image] : undefined;
  return {
    question_id: hkid(i + 1),
    question_version_id: hkvid(i + 1),
    program: 'hsk',
    task_type: c.task_type,
    stem: c.stem,
    questions: c.questions ?? [],
    ...(c.questions_pinyin ? { questions_pinyin: c.questions_pinyin } : {}),
    cue_points: [],
    reading_text: null,
    info_text: null,
    image: image ? { url: svgUri(image.svg), expires_at: null } : null,
    topic_code: null,
    difficulty: src.level === 'hskk_beginner' ? 'HSK2' : 'HSK4',
    prep_seconds: c.prep_seconds,
    response_seconds: c.response_seconds,
    author: { model_answer: src.model_answer, explanation: c.explanation },
    hskk: { listen_text: src.listen_text ?? null, listen_pinyin: src.listen_pinyin ?? null, model_answer_pinyin: src.model_answer_pinyin },
  };
});

export const MOCK_SPEAKING_TASKS: SpeakingSeed[] = [
  { question_id: sid(1), question_version_id: svid(1), program: 'ielts', task_type: 'ielts_part1', stem: 'Part 1 – Hometown. Answer each question in two or three sentences.', questions: ['Where is your hometown?', 'What do you like most about living there?'], cue_points: [], reading_text: null, info_text: null, image: null, topic_code: 'travel', difficulty: 'B1', response_seconds: 60 },
  { question_id: sid(2), question_version_id: svid(2), program: 'ielts', task_type: 'ielts_part2', stem: 'Describe a book that you enjoyed reading.', questions: [], cue_points: ['what the book was', 'when you read it', 'what it was about', 'and explain why you enjoyed it'], reading_text: null, info_text: null, image: null, topic_code: 'education', difficulty: 'B2', prep_seconds: 5 },
  { question_id: sid(3), question_version_id: svid(3), program: 'toeic', task_type: 'toeic_s_q1_2', stem: 'Read the text on the screen aloud.', questions: [], cue_points: [], reading_text: 'Welcome to the Harbourview Community Library. Our opening hours have changed this month.', info_text: null, image: null, topic_code: 'office', difficulty: 'B1', prep_seconds: 3 },
  { question_id: sid(4), question_version_id: svid(4), program: 'toeic', task_type: 'toeic_s_q11', stem: 'Some people think employees should be allowed to choose their own working hours. Do you agree or disagree?', questions: [], cue_points: [], reading_text: null, info_text: null, image: null, topic_code: 'hr', difficulty: 'B2' },
  ...MOCK_JLPT_SPEAKING,
  ...MOCK_HSKK_SPEAKING,
];

/** D8: đề Speaking tiếng Nhật/Trung cần cờ ra mắt tối như API */
export const isCjkSpeakingProgram = (program: string): boolean => isCjkSpeechLocale(speechLocaleOf(program));

/** Đợt 1 – đề Speaking ngẫu hứng giả lập (như seed impromptu-demo: Part 1/3 một câu hỏi, Part 2 cue card, TOEIC Q11) */
const iid = (n: number) => `00000000-0000-4000-8000-0000000d14${String(n).padStart(2, '0')}`;
const ivid = (n: number) => `00000000-0000-4000-8000-0000000d15${String(n).padStart(2, '0')}`;
interface ImpromptuMetaSeed {
  topic_group: ImpromptuTopicGroup;
  framework: { name: string; hints: string[] };
  useful_phrases: string[];
  connectors: string[];
}
type ImpromptuSeed = SpeakingSeed & { impromptu: ImpromptuMetaSeed };
const IMP_PART2: Omit<ImpromptuMetaSeed, 'topic_group'> = { framework: { name: 'PPF', hints: ['Past: bối cảnh – chuyện xảy ra khi nào, ở đâu', 'Present: hiện tại bạn nghĩ/cảm thấy thế nào', 'Future: điều bạn mong muốn hoặc dự định'] }, useful_phrases: ['I would like to talk about …', 'What made it special was …'], connectors: ['first of all', 'after that', 'as a result'] };
const IMP_PART1: Omit<ImpromptuMetaSeed, 'topic_group'> = { framework: { name: 'ARE', hints: ['Answer: trả lời thẳng câu hỏi', 'Reason: nêu một lý do', 'Example: thêm một ví dụ ngắn'] }, useful_phrases: ['To be honest, …', 'The main reason is that …'], connectors: ['because', 'for example', 'so'] };
const IMP_Q11: Omit<ImpromptuMetaSeed, 'topic_group'> = { framework: { name: 'OREO', hints: ['Opinion: chọn một phía', 'Reason: hai lý do', 'Example: ví dụ ở nơi làm việc', 'Opinion: nhắc lại quan điểm'] }, useful_phrases: ['In my opinion, …', 'For these reasons, I believe …'], connectors: ['first', 'second', 'therefore'] };
const imp = (n: number, program: 'ielts' | 'toeic', task_type: SpeakingTaskType, stem: string, meta: ImpromptuMetaSeed, extra: Partial<SpeakingSeed> = {}): ImpromptuSeed => ({
  question_id: iid(n),
  question_version_id: ivid(n),
  program,
  task_type,
  stem,
  questions: [],
  cue_points: [],
  reading_text: null,
  info_text: null,
  image: null,
  topic_code: null,
  difficulty: 'B1',
  impromptu: meta,
  ...extra,
});
export const MOCK_IMPROMPTU: ImpromptuSeed[] = [
  imp(1, 'ielts', 'ielts_part2', 'Describe a piece of technology that makes your life easier.', { topic_group: 'technology', ...IMP_PART2 }, { prep_seconds: 60, response_seconds: 120, cue_points: ['what it is', 'when you started using it', 'how you use it', 'and explain why it makes your life easier'] }),
  imp(2, 'ielts', 'ielts_part2', 'Describe a quiet place where you like to relax.', { topic_group: 'places', ...IMP_PART2 }, { prep_seconds: 60, response_seconds: 120, cue_points: ['where it is', 'how often you go there', 'what you do there', 'and explain why you find it relaxing'] }),
  imp(3, 'ielts', 'ielts_part1', 'How often do you use your phone during the day?', { topic_group: 'technology', ...IMP_PART1 }, { response_seconds: 40 }),
  imp(4, 'ielts', 'ielts_part1', 'How do you usually spend your weekends?', { topic_group: 'leisure', ...IMP_PART1 }, { response_seconds: 40 }),
  imp(5, 'ielts', 'ielts_part3', 'Do you think people will still read printed books in the future?', { topic_group: 'technology', framework: { name: 'OREC', hints: ['Opinion', 'Reason', 'Example', 'Contrast'] }, useful_phrases: ['It depends on …'], connectors: ['however', 'in the long run'] }, { response_seconds: 60 }),
  imp(6, 'toeic', 'toeic_s_q11', 'Some companies allow employees to work from home several days a week. Do you think this is a good policy? Give reasons and examples to support your opinion.', { topic_group: 'work_study', ...IMP_Q11 }, { prep_seconds: 45, response_seconds: 60 }),
];

/** Đề Speaking theo question_id – cả đề luyện thường lẫn đề ngẫu hứng */
export const speakingSeedOf = (questionId: string): SpeakingSeed | undefined => MOCK_SPEAKING_TASKS.find((x) => x.question_id === questionId) ?? MOCK_IMPROMPTU.find((x) => x.question_id === questionId);

let listenAudio: string | null = null;
let hskkAudio: string | null = null;

export function speakingTaskDto(t: SpeakingSeed): Omit<SpeakingTask, 'my_last'> {
  const def = SPEAKING_TASKS[t.task_type];
  const { author: _author, hskk: _hskk, ...rest } = t;
  return {
    ...rest,
    section_code: def.section_code,
    scale: def.scale,
    max_score: def.max_score,
    prep_seconds: t.prep_seconds ?? def.prep_sec,
    response_seconds: t.response_seconds ?? def.response_sec,
    // D8: ngôn ngữ đề theo chương trình; bài kể lại chỉ có audio đoạn nghe (WAV im lặng – văn bản không trả như API)
    language: speakingLanguageOf(t.program),
    situation: t.situation ?? null,
    listener: t.listener ?? null,
    // D8 – HSKK nghe nhắc lại / nghe trả lời: audio câu nghe (WAV im lặng 1 s)
    audio: t.task_type === 'jlpt_retell' ? { url: (listenAudio ??= silentWavDataUri(2)), expires_at: null } : t.hskk?.listen_text ? { url: (hskkAudio ??= silentWavDataUri(1)), expires_at: null } : null,
  };
}

export const MOCK_TRANSCRIPT = 'Well, I think my hometown is a quiet place. People is very friendly and, um, there are many green parks where families go at the weekend.';
/** D8: bài nói tiếng Nhật giả (có từ đệm えーと và một lỗi kính ngữ 来ました → 参りました) */
export const MOCK_TRANSCRIPT_JA = 'えーと、はじめまして。グエンです。ベトナムから来ました。日本語を勉強しています。どうぞよろしくお願いします。';

/** Điểm giả tất định 55–95 theo chuỗi */
function det(seed: string, min = 55, max = 95): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.round((min + (h % 1000) / 1000 * (max - min)) * 10) / 10;
}

/** Dấu thanh pinyin → (nguyên âm gốc, thanh) */
const PINYIN_MARKS: Readonly<Record<string, readonly [string, number]>> = Object.fromEntries(
  (['a', 'e', 'i', 'o', 'u', 'ü'] as const).flatMap((v, vi) => [...['āēīōūǖ', 'áéíóúǘ', 'ǎěǐǒǔǚ', 'àèìòùǜ'].entries()].map(([ti, row]) => [row[vi]!, [v, ti + 1] as const])),
);
const VOWEL = /[aeiouü]/;

/**
 * D8 (mock): tách pinyin có dấu của cả câu thành âm tiết + thanh (như âm vị Azure "mai 3"): âm tiết mới bắt đầu ở phụ âm đứng sau
 * nguyên âm, trừ n/ng/r làm âm cuối (không có nguyên âm theo sau). Đủ cho câu mẫu tự biên soạn – không phải bộ tách pinyin đầy đủ.
 */
export function pinyinSyllables(reading: string): Array<{ base: string; tone: number }> {
  const out: Array<{ base: string; tone: number }> = [];
  for (const token of reading.toLowerCase().normalize('NFC').split(/[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+/u).filter(Boolean)) {
    const letters = [...token].map((c) => PINYIN_MARKS[c] ?? ([c, 0] as const));
    let cur = '';
    let tone = 0;
    letters.forEach(([c, t], i) => {
      const next = letters[i + 1]?.[0];
      const hasVowel = VOWEL.test(cur);
      const finalConsonant = (c === 'n' || c === 'r' || (c === 'g' && cur.endsWith('n'))) && !(next && VOWEL.test(next));
      if (hasVowel && !VOWEL.test(c) && !finalConsonant) {
        out.push({ base: cur, tone: tone || 5 });
        cur = '';
        tone = 0;
      }
      cur += c;
      if (t) tone = t;
    });
    if (cur) out.push({ base: cur, tone: tone || 5 });
  }
  return out;
}

const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]/u;
const HAN = /\p{Script=Han}/u;

/**
 * Chấm phát âm giả: tiếng Anh theo từ + âm vị (như C6). D8 – tiếng Nhật/Trung: mỗi chữ một "từ" (bỏ dấu câu), không prosody/band;
 * tiếng Nhật không âm vị; tiếng Trung: âm vị = âm tiết pinyin có số thanh lấy từ `reading` của câu, `tones` theo thứ tự – âm tiết
 * thứ hai luôn 68 điểm (một "nghi sai thanh" để giao diện có dữ liệu), còn lại ≥ 80.
 */
export function mockPronunciation(text: string, seed: string, opts: { language?: string | null; reading?: string | null } = {}): PronunciationScore {
  const lang = opts.language === 'ja' || opts.language === 'zh' ? opts.language : CJK_CHAR.test(text) ? (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : 'zh') : 'en';
  if (lang !== 'en') {
    const syllables = lang === 'zh' ? pinyinSyllables(opts.reading ?? '') : [];
    let k = 0;
    const words = [...text]
      .filter((c) => CJK_CHAR.test(c))
      .map((c, i, all) => {
        // 儿 nhi hoá (哪儿 nǎr) đã gộp vào âm tiết trước – không nhận âm tiết riêng
        const erhua = c === '儿' && i > 0 && HAN.test(all[i - 1]!) && /[^e]r$/.test(syllables[k - 1]?.base ?? '');
        const syl = lang === 'zh' && HAN.test(c) && !erhua ? syllables[k++] : undefined;
        const score = syl ? (k === 2 ? 68 : det(`${seed}:${i}`, 80, 98)) : det(`${seed}:${i}`, 55, 98);
        return { word: c, score, error_type: score < 60 ? 'Mispronunciation' : null, offset_ms: i * 300, duration_ms: 300, phonemes: syl ? [{ p: `${syl.base} ${syl.tone}`, score }] : [] };
      });
    const tones = lang === 'zh' ? words.flatMap((w) => w.phonemes.map((p) => ({ syllable: p.p.split(' ')[0]!, expected: Number(p.p.split(' ')[1]), detected: null, score: p.score }))) : null;
    const accuracy = det(`${seed}a`);
    const fluency = det(`${seed}f`);
    const completeness = det(`${seed}c`, 80, 100);
    const overall = Math.round((0.5 * accuracy + 0.25 * fluency + 0.25 * completeness) * 10) / 10;
    return { accuracy, fluency, prosody: null, completeness, overall, words, tones, pitch_contour: null, transcript: text, band: null, provider: 'mock' };
  }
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

/** D8: kết quả luyện nói JLPT giả (thang 0–5, như grade_speaking_jlpt mock của API): nhận xét theo chiều, bài mẫu có chú âm */
function mockJlptSpeakingResult(id: string, t: SpeakingSeed, previous: number | null): { result: GradingResult; transcript: string } {
  const def = SPEAKING_TASKS[t.task_type];
  const transcript = def.scripted ? rubyToPlain(t.reading_text ?? '') : MOCK_TRANSCRIPT_JA;
  const score = def.scripted ? 4 : 3;
  const at = transcript.indexOf('来ました');
  const errors = at >= 0 ? [{ index: 0, span: [at, at + 4] as [number, number], quote: '来ました', type: 'register', severity: 'moderate' as const, explanation: 'Nói về mình ở nơi làm việc nên dùng khiêm nhường ngữ (mock).', suggestion_hidden: false, suggestion: '参りました', grammar_topic_id: null, lesson_id: null, fix: null }] : [];
  const ruby = 'はじめまして。{毎日|まいにち}{少|すこ}しずつ{日本語|にほんご}を{勉強|べんきょう}しています。どうぞよろしくお{願|ねが}いします。';
  return {
    transcript,
    result: {
      id: `${id.slice(0, 24)}cccccccccccc`,
      rubric_code: def.rubric_code,
      max_score: def.max_score,
      scale: def.scale,
      warnings: [],
      errors,
      pronunciation: mockPronunciation(transcript, id, { language: 'ja' }),
      confidence: 'normal',
      is_estimate: true,
      previous_overall: previous,
      graded_at: new Date().toISOString(),
      model_answer: rubyToPlain(ruby),
      model_answer_meta: { target_band: null, highlights: [], ruby },
      overall_score: score,
      criterion_scores: { score },
      weakest_criterion: null,
      feedback: { summary: `Điểm ${score}/5 – bài luyện tập, không phải điểm JLPT (mock).`, by_criterion: {}, fix_first: null, requirements_met: [], dimension_notes: { pronunciation: 'Phần lớn từ rõ, vài từ điểm thấp (mock)', grammar: 'Dùng đúng thể ます, còn lỗi trợ từ nhỏ (mock)', register: 'Nên dùng khiêm nhường ngữ khi nói về mình (mock)' } },
      flags: { too_short: false },
      connectors_used: [],
    },
  };
}

/** D8: bài nói tiếng Trung giả (trả lời câu hỏi / nghe trả lời / nhìn tranh) + pinyin – 19 chữ Hán, 19 âm tiết */
export const MOCK_TRANSCRIPT_ZH = '我觉得学习汉语很有意思，我每天都练习说话。';
const MOCK_TRANSCRIPT_ZH_PINYIN = 'Wǒ juéde xuéxí Hànyǔ hěn yǒu yìsi, wǒ měitiān dōu liànxí shuōhuà.';
/** Nhắc lại: ghi âm ngắn hơn ngưỡng này → coi như nói chưa được nửa câu (PA completeness < 50) */
const MOCK_REPEAT_FULL_MS = 3_000;

/**
 * D8: kết quả HSKK giả (như grade_speaking_hskk + normalizeHskkSpeaking của API): thang câu 0–4 (nhắc lại/nghe trả lời) hoặc 0–10;
 * phát âm zh-CN có thanh điệu (`tones` theo pinyin của câu mẫu); nhận xét theo chiều; bài nói cải thiện + pinyin
 * (`model_answer_meta.pinyin`). Nhắc lại có ghi âm < 3 s → completeness 40 → trần 2/4 + cảnh báo `repeat_incomplete` (hskkRepeatCap).
 */
function mockHskkSpeakingResult(id: string, t: SpeakingSeed, previous: number | null, durationMs: number | null): { result: GradingResult; transcript: string } {
  const def = SPEAKING_TASKS[t.task_type];
  const repeat = def.prompt_type === 'hskk_repeat';
  const transcript = repeat ? (t.hskk?.listen_text ?? MOCK_TRANSCRIPT_ZH) : MOCK_TRANSCRIPT_ZH;
  const pronunciation = mockPronunciation(transcript, id, { language: 'zh', reading: repeat ? (t.hskk?.listen_pinyin ?? MOCK_TRANSCRIPT_ZH_PINYIN) : MOCK_TRANSCRIPT_ZH_PINYIN });
  const incomplete = repeat && durationMs !== null && durationMs < MOCK_REPEAT_FULL_MS;
  if (incomplete) pronunciation.completeness = 40;
  const base = def.max_score === 4 ? 3 : 7;
  const score = incomplete ? Math.min(base, HSKK_REPEAT_CAP) : base;
  const dimension_notes: Record<string, string> = repeat
    ? { completeness: incomplete ? 'Mới nhắc lại được khoảng một nửa câu (mock)' : 'Nhắc lại gần đủ câu (mock)', pronunciation_tones: 'Thanh 3 ở cuối câu còn lên giọng chưa đủ (mock)', fluency: 'Nói liền mạch, ngắt đúng cụm (mock)' }
    : { relevance: 'Trả lời đúng ý câu hỏi (mock)', grammar: 'Câu đơn đúng trật tự từ (mock)', vocabulary: 'Từ vựng đúng cấp độ, còn lặp từ (mock)', pronunciation_tones: 'Phần lớn thanh điệu đúng, nhầm thanh 2/3 ở vài chữ (mock)', fluency: 'Còn ngập ngừng giữa hai ý (mock)' };
  return {
    transcript,
    result: {
      id: `${id.slice(0, 24)}cccccccccccc`,
      rubric_code: def.rubric_code,
      max_score: def.max_score,
      scale: def.scale,
      warnings: incomplete ? ['repeat_incomplete'] : [],
      errors: [],
      pronunciation,
      confidence: 'normal',
      is_estimate: true,
      previous_overall: previous,
      graded_at: new Date().toISOString(),
      model_answer: t.author?.model_answer ?? null,
      model_answer_meta: { target_band: null, highlights: [], pinyin: t.hskk?.model_answer_pinyin ?? null },
      overall_score: score,
      criterion_scores: { score },
      weakest_criterion: null,
      feedback: { summary: `Điểm ${score}/${def.max_score} – ước tính HSKK của Allingo, không phải điểm chính thức (mock).`, by_criterion: {}, fix_first: null, requirements_met: [], dimension_notes },
      flags: { too_short: false, off_topic: false, memorized_script: false, language_mismatch: false, repeat_incomplete: incomplete },
      connectors_used: [],
    },
  };
}

/** Kết quả chấm Speaking giả (IELTS 4 tiêu chí; TOEIC thang câu; D8: JLPT luyện tập 0–5, HSKK 0–4 / 0–10) */
export function mockSpeakingResult(id: string, t: SpeakingSeed, previous: number | null, durationMs: number | null = null): { result: GradingResult; transcript: string } {
  const def = SPEAKING_TASKS[t.task_type];
  if (def.ai_task === 'grade_speaking_jlpt') return mockJlptSpeakingResult(id, t, previous);
  if (def.ai_task === 'grade_speaking_hskk') return mockHskkSpeakingResult(id, t, previous, durationMs);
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

type MockSet = Omit<VideoDetail, 'progress' | 'sentences'> & { program: string; sentences: Array<{ id: string; text: string; vi: string; reading?: string }> };

/** D8: bộ shadowing tiếng Nhật (JLPT) / tiếng Trung (HSK) – cùng nội dung seed demo, tên bộ câu tiếng Việt */
const CJK_SETS: MockSet[] = CJK_SHADOWING_SETS.map((s, si) => ({
  id: `00000000-0000-4000-8000-0000000d82${String(si).padStart(2, '0')}`,
  program: s.program,
  youtube_id: null,
  source: 'tts',
  title: s.title.vi,
  channel: 'Allingo',
  duration_sec: 30,
  category: 'conversation',
  level: s.level,
  language: s.language,
  voice: s.voice,
  sentence_count: s.sentences.length,
  has_translation: true,
  sentences: s.sentences.map((x, i) => ({ id: `00000000-0000-4000-8000-0000000d83${si}${i}`, text: x.text, vi: x.vi, reading: x.reading })),
}));

const SETS: MockSet[] = [
  {
    id: '00000000-0000-4000-8000-0000000c6001',
    program: 'toeic',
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
  ...CJK_SETS,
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

interface MockDictation {
  id: string;
  program: 'toeic' | 'ielts' | 'jlpt' | 'hsk';
  section_code: string;
  start_ms: number;
  end_ms: number;
  /** Văn bản thường */
  text: string;
  /** D8: bản chú âm `{漢字|かな}` (JLPT) – chấm nhận chữ Hán hoặc kana */
  ruby: string | null;
  speaker: string | null;
}

/** D8: câu chép chính tả JLPT/HSK lấy đúng lời thoại 聴解/听力 của đề tự biên soạn (cùng nội dung seed) – `group_key` + chỉ số lượt */
function cjkDictation(program: 'jlpt' | 'hsk', test: CjkTest, picks: ReadonlyArray<readonly [string, number]>, idBase: number): MockDictation[] {
  return picks.map(([groupKey, index], n) => {
    const p = test.groups.find((g) => g.group_key === groupKey)?.passage;
    const seg = p?.kind === 'audio_script' ? p.segments[index] : undefined;
    if (!seg) throw new Error(`[mock] thiếu lời thoại ${groupKey}#${index}`);
    const id = `00000000-0000-4000-8000-${(idBase + n).toString(16).padStart(12, '0')}:${index}`;
    return { id, program, section_code: 'listening', start_ms: index * 1500, end_ms: index * 1500 + 1500, text: rubyToPlain(seg.text), ruby: hasRuby(seg.text) ? seg.text : null, speaker: seg.speaker };
  });
}

const DICTATION: MockDictation[] = [
  { id: '00000000-0000-4000-8000-0000000c7001:0', program: 'toeic', section_code: 'part1', start_ms: 0, end_ms: 1500, text: 'The delivery van is parked outside the warehouse.', ruby: null, speaker: 'W1' },
  { id: '00000000-0000-4000-8000-0000000c7001:1', program: 'toeic', section_code: 'part1', start_ms: 1500, end_ms: 3000, text: 'Some boxes are being loaded onto a truck.', ruby: null, speaker: 'M1' },
  { id: '00000000-0000-4000-8000-0000000c7002:0', program: 'ielts', section_code: 'listening_p1', start_ms: 0, end_ms: 1500, text: 'The court costs twelve pounds per hour.', ruby: null, speaker: 'W1' },
  // JLPT 聴解 問題1 (l01): 「田中さん、明日の会議の準備、お願いできる？」… – có furigana
  ...cjkDictation('jlpt', JLPT_N3_FULL_01, [['jlpt-n3-01-l01', 1], ['jlpt-n3-01-l01', 2], ['jlpt-n3-01-l03', 4]], 0xc7d01),
  // HSK 听力 第一部分 (l01): 「你好，请问去火车站怎么走？」…
  ...cjkDictation('hsk', HSK3_FULL_01, [['hsk3-01-l01', 0], ['hsk3-01-l01', 1]], 0xc7e01),
];

/** Đơn vị + số đơn vị như API: có chữ Hán/kana → đếm chữ; tiếng Anh → đếm từ */
const measure = (text: string) => {
  const unit = dictationUnitOf(text);
  return { unit, word_count: unit === 'char' ? unitCount(text) : text.split(/\s+/).length };
};

export function speechMock<R>(deps: SpeechMockDeps<R>): { routes: R[] } {
  const { state, persist, route, json, error, requireUser, isPro, flagOn } = deps;
  const ss = (): MockSpeechState => (state.speech ??= { best: {}, used: {} });
  const launched = (p: string) => p === 'toeic' || flagOn(`ff.catalog.program.${p}`);
  // D8: đề Speaking tiếng Nhật/Trung dùng được khi chương trình ra mắt + cờ ra mắt tối (như SpeakingTasksService.available)
  const speakingAvailable = (p: string) => launched(p) && (!isCjkSpeakingProgram(p) || flagOn(CJK_SPEAKING_FLAG));
  const cjkScoringOff = (language: string | null | undefined) => isCjkSpeechLocale(speechLocaleOfLanguage(language)) && !flagOn(CJK_SPEAKING_FLAG);
  const cjkDisabled = () => error(503, 'feature_disabled', 'Feature is disabled', { flag: CJK_SPEAKING_FLAG, message_key: 'errors.feature_disabled', retry_after_sec: 60 });
  const upload = (u: MockUserRecord, id: string) => {
    const up = (state as { s12?: { uploads?: Record<string, { user_id: string; uploaded: boolean; duration_ms?: number | null }> } }).s12?.uploads?.[id];
    return up && up.user_id === u.id ? up : null;
  };
  const toVideo = (u: MockUserRecord, v: (typeof SETS)[number]): Video => {
    const best = ss().best[u.id] ?? {};
    const done = v.sentences.filter((s) => best[s.id] !== undefined).length;
    const { sentences: _s, program: _p, ...rest } = v;
    return { ...rest, sentence_count: v.sentences.length, progress: Math.round((done / v.sentences.length) * 1000) / 1000 };
  };
  const userVideoDetail = (u: MockUserRecord, v: NonNullable<MockSpeechState['userVideos']>[string]): VideoDetail => {
    const best = ss().best[u.id] ?? {};
    const done = v.sentences.filter((s) => best[s.id] !== undefined).length;
    return {
      id: v.id,
      youtube_id: v.youtube_id,
      source: 'youtube',
      title: v.title,
      channel: null,
      duration_sec: Math.ceil((v.sentences.at(-1)?.end_ms ?? 0) / 1000),
      category: 'user_link',
      level: null,
      language: 'en',
      voice: null,
      sentence_count: v.sentences.length,
      has_translation: v.sentences.every((s) => !!s.vi),
      progress: v.sentences.length ? Math.round((done / v.sentences.length) * 1000) / 1000 : 0,
      status: 'draft',
      mine: true,
      sentences: v.sentences.map((s, i) => ({ id: s.id, order_no: i + 1, start_ms: s.start_ms, end_ms: s.end_ms, text: s.text, ipa: null, reading: null, translation: s.vi, best_score: best[s.id] ?? null })),
    };
  };
  let audio: string | null = null;
  const audioUri = () => (audio ??= silentWavDataUri(3));

  const routes: R[] = [
    // Đợt 1 – quay đề ngẫu hứng (như SpeakingTasksService.draw)
    route('POST', '/impromptu/draw', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const parsed = impromptuDrawSchema.safeParse(body ?? {});
      if (!parsed.success) return error(400, 'validation_failed', 'Invalid body', { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      const q = parsed.data;
      if (!launched(q.program)) return error(404, 'not_found', 'impromptu_prompt not found');
      const types = new Set((q.part ? [q.part] : impromptuPartsOf(q.program)).map((p) => IMPROMPTU_PART_TASK[p]));
      const pool = MOCK_IMPROMPTU.filter((t) => t.program === q.program && types.has(t.task_type));
      const matching = pool.filter((t) => !q.topic_group || t.impromptu.topic_group === q.topic_group);
      if (!matching.length) return error(404, 'not_found', 'impromptu_prompt not found');
      const fresh = matching.filter((t) => !q.exclude.includes(t.question_version_id));
      const choices = fresh.length ? fresh : matching;
      const pick = choices[Math.floor(Math.random() * choices.length)]!;
      const dto = speakingTaskDto(pick);
      const out: ImpromptuPrompt = {
        prompt_id: pick.question_version_id,
        question_id: pick.question_id,
        program: q.program,
        part: impromptuPartOfTask(pick.task_type)!,
        task_type: pick.task_type,
        topic_group: pick.impromptu.topic_group,
        text: pick.stem,
        questions: pick.questions,
        cue_card: pick.cue_points,
        prep_seconds: dto.prep_seconds,
        answer_seconds: dto.response_seconds,
        framework: pick.impromptu.framework,
        useful_phrases: pick.impromptu.useful_phrases,
        connectors: pick.impromptu.connectors,
        scale: dto.scale,
        max_score: dto.max_score,
        topic_groups: [...new Set(pool.map((t) => t.impromptu.topic_group))].sort(),
      };
      return json(200, out);
    }),
    route('GET', '/programs/{program}/speaking-tasks', ({ params, url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!speakingAvailable(params.program!)) return json(200, { data: [], next_cursor: null });
      const type = url.searchParams.get('task_type') as SpeakingTaskType | null;
      return json(200, { data: MOCK_SPEAKING_TASKS.filter((t) => t.program === params.program && (!type || t.task_type === type)).map((t) => ({ ...speakingTaskDto(t), my_last: null })), next_cursor: null });
    }),
    route('GET', '/speaking-tasks/{questionId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const t = MOCK_SPEAKING_TASKS.find((x) => x.question_id === params.questionId);
      if (!t || !speakingAvailable(t.program)) return error(404, 'not_found', 'speaking_task not found');
      return json(200, { ...speakingTaskDto(t), my_last: null });
    }),
    // Đợt 1 – video YouTube + phụ đề dán (như UserVideosService)
    route('POST', '/videos', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const parsed = videoCreateSchema.safeParse(body);
      if (!parsed.success) return error(400, 'validation_failed', 'Invalid body', { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      const b = parsed.data;
      const yt = youtubeIdOf(b.youtube_url);
      if (!yt) return error(400, 'validation_failed', 'Not a YouTube link', { reason: 'invalid_youtube_url' });
      const cues = parseSubtitles(b.subtitles);
      if (!cues.length) return error(400, 'validation_failed', 'No timed cue', { reason: 'subtitles_invalid' });
      if (cues.at(-1)!.end_ms > VIDEO_MAX_SEC * 1000) return error(422, 'validation_failed', 'Video too long', { reason: 'video_too_long' });
      const vids = (ss().userVideos ??= {});
      const prior = Object.values(vids).find((v) => v.program === b.program && v.youtube_id === yt);
      if (prior && prior.owner !== u.id) return error(409, 'conflict', 'Video in review', { reason: 'video_in_review' });
      const id = prior?.id ?? deps.uuid();
      vids[id] = { id, owner: u.id, program: b.program, youtube_id: yt, title: b.title ?? prior?.title ?? `YouTube ${yt}`, sentences: cues.map((c) => ({ id: deps.uuid(), start_ms: c.start_ms, end_ms: c.end_ms, text: c.text, vi: null })) };
      persist();
      return json(201, userVideoDetail(u, vids[id]));
    }),
    route('POST', '/videos/{videoId}/translate', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const v = ss().userVideos?.[params.videoId!];
      if (!v || v.owner !== u.id) return error(404, 'not_found', 'video not found');
      if (v.sentences.every((s) => s.vi)) return json(202, { video_id: v.id, locale: 'vi', status: 'done', job_id: null });
      for (const s of v.sentences) s.vi ??= `[VI] ${s.text}`;
      persist();
      return json(202, { video_id: v.id, locale: 'vi', status: 'queued', job_id: `video.translate__${v.id}:vi` });
    }),
    route('GET', '/videos', ({ url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const program = url.searchParams.get('program') ?? 'toeic';
      const mine = Object.values(ss().userVideos ?? {}).filter((v) => v.owner === u.id && v.program === program).map((v) => { const { sentences: _s, ...rest } = userVideoDetail(u, v); return rest; });
      // D8: bộ câu TTS theo chương trình (TOEIC tiếng Anh, JLPT tiếng Nhật, HSK tiếng Trung)
      return json(200, { data: [...mine, ...SETS.filter((v) => v.program === program).map((v) => toVideo(u, v))], next_cursor: null });
    }),
    route('GET', '/videos/{videoId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const uv = ss().userVideos?.[params.videoId!];
      if (uv) return uv.owner === u.id ? json(200, userVideoDetail(u, uv)) : error(404, 'not_found', 'video not found');
      const v = SETS.find((x) => x.id === params.videoId);
      if (!v) return error(404, 'not_found', 'video not found');
      const best = ss().best[u.id] ?? {};
      let t = 0;
      return json(200, { ...toVideo(u, v), sentences: v.sentences.map((s, i) => { const start = t; t += 2500; return { id: s.id, order_no: i + 1, start_ms: start, end_ms: start + 2000, text: s.text, ipa: null, reading: s.reading ?? null, translation: s.vi, best_score: best[s.id] ?? null }; }) } satisfies VideoDetail);
    }),
    route('POST', '/shadowing/score', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPro(u)) return error(403, 'forbidden', 'Feature requires an upgrade', { feature: 'shadowing', gate: 'shadowing', upgrade: true });
      const b = (body ?? {}) as { video_sentence_id?: string; recording_id?: string };
      const set = SETS.find((v) => v.sentences.some((s) => s.id === b.video_sentence_id));
      // Đợt 1: câu của video YouTube nháp của chính mình
      const own = Object.values(ss().userVideos ?? {}).find((v) => v.owner === u.id && v.sentences.some((s) => s.id === b.video_sentence_id));
      const sentence = set?.sentences.find((s) => s.id === b.video_sentence_id) ?? own?.sentences.find((s) => s.id === b.video_sentence_id);
      if ((!set && !own) || !sentence) return error(404, 'not_found', 'video_sentence not found');
      // D8: câu tiếng Nhật/Trung chấm theo locale của bộ câu – cần cờ ra mắt tối (trước khi tiêu lượt, như API)
      const language = set?.language ?? 'en';
      if (cjkScoringOff(language)) return cjkDisabled();
      const up = b.recording_id ? upload(u, b.recording_id) : null;
      if (!up) return error(404, 'not_found', 'recording not found');
      if (!up.uploaded) return error(400, 'validation_failed', 'Upload first', { reason: 'recording_not_uploaded' });
      if (ss().used[b.recording_id!]) return error(409, 'conflict', 'Recording already scored', { reason: 'recording_in_use' });
      ss().used[b.recording_id!] = true;
      const score = mockPronunciation(sentence.text, b.recording_id!, { language, reading: 'reading' in sentence ? sentence.reading : null });
      const best = (ss().best[u.id] ??= {});
      best[sentence.id] = Math.max(best[sentence.id] ?? 0, score.overall);
      persist();
      return json(200, { ...score, submission_id: deps.uuid(), best_score: best[sentence.id], progress: set ? toVideo(u, set).progress : userVideoDetail(u, own!).progress });
    }),
    route('POST', '/pronunciation/score', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPro(u)) return error(403, 'forbidden', 'Feature requires an upgrade', { feature: 'shadowing', gate: 'shadowing', upgrade: true });
      const b = (body ?? {}) as { reference_text?: string; recording_id?: string; language?: string };
      // D8: ja-JP / zh-CN cần cờ ra mắt tối; chấm theo chữ (zh không có pinyin của câu → không có âm tiết)
      if (cjkScoringOff(b.language)) return cjkDisabled();
      return json(200, mockPronunciation(String(b.reference_text ?? ''), String(b.recording_id ?? 'x'), { language: b.language?.slice(0, 2) }));
    }),
    route('GET', '/programs/{program}/dictation-items', ({ params, url }) => {
      const section = url.searchParams.get('section');
      // Không trả văn bản/bản chú âm (đáp án) – như API
      const data: DictationItem[] = DICTATION.filter((d) => d.program === params.program && (!section || d.section_code === section)).map((d) => ({ id: d.id, program: d.program, section_code: d.section_code, audio_url: audioUri(), expires_at: null, start_ms: d.start_ms, end_ms: d.end_ms, ...measure(d.text), speaker: d.speaker }));
      return json(200, { data });
    }),
    route('POST', '/dictation/check', ({ body }) => {
      const b = (body ?? {}) as { item_id?: string; text?: string };
      const d = DICTATION.find((x) => x.id === b.item_id);
      if (!d) return error(404, 'not_found', 'dictation_item not found');
      if (!String(b.text ?? '').trim()) return error(400, 'validation_failed', 'Empty', { reason: 'empty_text' });
      return json(200, { item_id: d.id, reference_text: d.text, ...diffDictation(d.ruby ?? d.text, String(b.text), { unit: measure(d.text).unit }) });
    }),
  ];
  return { routes };
}
