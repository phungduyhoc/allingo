import { z } from 'zod';
import { isoDateTimeSchema, programCodeSchema, uuidSchema, type ProgramCode } from '../common.js';
import { programDef } from '../program/registry.js';
import { IMPROMPTU_TOPIC_GROUPS } from '../question/content.js';
import { parseRuby, rubyToPlain } from '../question/ruby.js';
import { isCjk, kataToHira, normalizeKana } from '../text/cjk.js';

/**
 * C5/C6 – Speaking (IELTS Part 1–3, TOEIC Q1–11), Shadowing, chấm phát âm và chép chính tả: cấu hình nhiệm vụ, DTO
 * (PronunciationScore, SpeakingTask, Video/VideoSentence, Dictation*) và so khớp chép chính tả từng từ – dùng chung API và web.
 * Bám docs/spec/allingo-openapi.yaml (v1.1 – C5/C6) và prompt grade_speaking_ielts/grade_speaking_toeic.
 */

// ----------------------------------------------------------------------------- Nhiệm vụ Speaking
/**
 * D8: + luyện nói JLPT (JLPT thật không thi nói – bài luyện tập, thang 0–5 của Allingo, prompt grade_speaking_jlpt); + HSKK Sơ cấp
 * (`hskk_b_*`) / Trung cấp (`hskk_i_*`) – grade_speaking_hskk, thang câu 0–4 (nhắc lại, nghe trả lời) hoặc 0–10.
 */
export const SPEAKING_TASK_TYPES = [
  'ielts_part1',
  'ielts_part2',
  'ielts_part3',
  'toeic_s_q1_2',
  'toeic_s_q3_4',
  'toeic_s_q5_7',
  'toeic_s_q8_10',
  'toeic_s_q11',
  'jlpt_read_aloud',
  'jlpt_self_intro',
  'jlpt_situational',
  'jlpt_retell',
  'hskk_b_repeat',
  'hskk_b_listen_answer',
  'hskk_b_answer',
  'hskk_i_repeat',
  'hskk_i_picture',
  'hskk_i_answer',
] as const;
export type SpeakingTaskType = (typeof SPEAKING_TASK_TYPES)[number];
export const speakingTaskTypeSchema = z.enum(SPEAKING_TASK_TYPES);

export interface SpeakingTaskDef {
  type: SpeakingTaskType;
  program: ProgramCode;
  section_code: string;
  ai_task: 'grade_speaking_ielts' | 'grade_speaking_toeic' | 'grade_speaking_jlpt' | 'grade_speaking_hskk';
  /** Biến `part` (IELTS: 1|2|3) hoặc `question_type` (TOEIC/JLPT/HSKK) của prompt */
  prompt_type:
    | '1'
    | '2'
    | '3'
    | 'q1_2_read_aloud'
    | 'q3_4_describe_picture'
    | 'q5_7_respond_questions'
    | 'q8_10_respond_with_info'
    | 'q11_express_opinion'
    | 'jlpt_read_aloud'
    | 'jlpt_self_intro'
    | 'jlpt_situational'
    | 'jlpt_retell'
    | HskkQuestionType;
  /** Số câu đại diện gửi prompt TOEIC (question_number) */
  question_number: number | null;
  rubric_code: string;
  /** Thời gian chuẩn bị / trả lời (giây) khi nội dung không đặt prep_seconds/response_seconds */
  prep_sec: number;
  response_sec: number;
  scale: 'band' | 'points';
  max_score: number;
  /** Ghi âm ngắn hơn → 400 recording_too_short (không tiêu credit/quota) */
  accept_min_ms: number;
  /** Dưới mức này coi là quá ngắn (cờ too_short, hạ confidence) */
  short_ms: number;
  /** true: có văn bản mẫu (đọc to) – đánh giá phát âm theo `reading_text` */
  scripted: boolean;
  /** Credit một lần chấm; null = theo route. TOEIC: 80 credit/bài 11 câu (prompt registry) → 7/câu */
  credits: number | null;
}

const ielts = (type: SpeakingTaskType, part: '1' | '2' | '3', prep: number, resp: number, shortMs: number): SpeakingTaskDef => ({ type, program: 'ielts', section_code: `speaking_part${part}`, ai_task: 'grade_speaking_ielts', prompt_type: part, question_number: null, rubric_code: `ielts_speaking_p${part}`, prep_sec: prep, response_sec: resp, scale: 'band', max_score: 9, accept_min_ms: 5_000, short_ms: shortMs, scripted: false, credits: null });
const toeic = (type: SpeakingTaskType, section: string, promptType: SpeakingTaskDef['prompt_type'], qn: number, prep: number, resp: number, max: number, scripted = false): SpeakingTaskDef => ({ type, program: 'toeic', section_code: section, ai_task: 'grade_speaking_toeic', prompt_type: promptType, question_number: qn, rubric_code: `toeic_speaking_${section.replace('speaking_', '')}`, prep_sec: prep, response_sec: resp, scale: 'points', max_score: max, accept_min_ms: 3_000, short_ms: Math.round(resp * 300), scripted, credits: 7 });
/**
 * D8 – luyện nói JLPT (phần thi `speaking` chỉ luyện tập của registry): thang 0–5, rubric `jlpt_speaking_practice`; credit đọc to 3,
 * còn lại 5 (prompt registry `credits_cost: 5`). Đọc to có văn bản mẫu (reading_text bỏ chú âm) cho đánh giá phát âm ja-JP.
 */
const jlpt = (type: Extract<SpeakingTaskType, `jlpt_${string}`>, prep: number, resp: number, credits: number, scripted = false): SpeakingTaskDef => ({ type, program: 'jlpt', section_code: 'speaking', ai_task: 'grade_speaking_jlpt', prompt_type: type, question_number: null, rubric_code: 'jlpt_speaking_practice', prep_sec: prep, response_sec: resp, scale: 'points', max_score: 5, accept_min_ms: 3_000, short_ms: Math.round(resp * 300), scripted, credits });

/** D8 – biến `question_type` của grade_speaking_hskk */
export type HskkQuestionType = 'hskk_repeat' | 'hskk_listen_answer' | 'hskk_answer_question' | 'hskk_describe_picture';
/**
 * D8 – HSKK (phần thi `hskk_*` của HSK, cấp theo catalog.sections.level): rubric `hskk_speaking`, nhắc lại/nghe trả lời thang 0–4
 * (2 credit), trả lời câu hỏi/nhìn tranh 0–10 (7 credit – prompt registry `credits_cost: 7` là mức tối đa). Nhắc lại có văn bản mẫu
 * (`listen_text` – câu nghe) cho đánh giá phát âm zh-CN. Thời gian = HSKK_TIMING (ước tính Allingo – A428). Câu ngắn: nhận ghi âm từ
 * 1,5 s (câu nhắc lại 5–12 chữ).
 */
const hskk = (type: Extract<SpeakingTaskType, `hskk_${string}`>, qtype: HskkQuestionType, prep: number, resp: number, max: 4 | 10, credits: number, scripted = false): SpeakingTaskDef => ({ type, program: 'hsk', section_code: qtype, ai_task: 'grade_speaking_hskk', prompt_type: qtype, question_number: null, rubric_code: 'hskk_speaking', prep_sec: prep, response_sec: resp, scale: 'points', max_score: max, accept_min_ms: max === 4 ? 1_500 : 3_000, short_ms: max === 4 ? 2_000 : Math.round(resp * 300), scripted, credits });

export const SPEAKING_TASKS: Readonly<Record<SpeakingTaskType, SpeakingTaskDef>> = {
  ielts_part1: ielts('ielts_part1', '1', 0, 120, 30_000),
  ielts_part2: ielts('ielts_part2', '2', 60, 120, 60_000),
  ielts_part3: ielts('ielts_part3', '3', 0, 180, 45_000),
  toeic_s_q1_2: toeic('toeic_s_q1_2', 'speaking_q1_2', 'q1_2_read_aloud', 1, 45, 45, 3, true),
  toeic_s_q3_4: toeic('toeic_s_q3_4', 'speaking_q3_4', 'q3_4_describe_picture', 3, 45, 30, 3),
  toeic_s_q5_7: toeic('toeic_s_q5_7', 'speaking_q5_7', 'q5_7_respond_questions', 5, 3, 30, 3),
  toeic_s_q8_10: toeic('toeic_s_q8_10', 'speaking_q8_10', 'q8_10_respond_with_info', 8, 45, 30, 3),
  toeic_s_q11: toeic('toeic_s_q11', 'speaking_q11', 'q11_express_opinion', 11, 45, 60, 5),
  // Thời gian theo nội dung tự biên soạn (content/cjk/jlpt-speaking.ts): đọc to 30/45, tự giới thiệu 30/60, tình huống 30/45, kể lại 20/60
  jlpt_read_aloud: jlpt('jlpt_read_aloud', 30, 45, 3, true),
  jlpt_self_intro: jlpt('jlpt_self_intro', 30, 60, 5),
  jlpt_situational: jlpt('jlpt_situational', 30, 45, 5),
  jlpt_retell: jlpt('jlpt_retell', 20, 60, 5),
  // D8 – HSKK: Sơ cấp nhắc lại 10 s / nghe trả lời 12 s (không chuẩn bị), trả lời câu hỏi 90 + 90 s; Trung cấp nhắc lại 15 s,
  // nhìn tranh / trả lời câu hỏi 120 + 120 s (A428)
  hskk_b_repeat: hskk('hskk_b_repeat', 'hskk_repeat', 0, 10, 4, 2, true),
  hskk_b_listen_answer: hskk('hskk_b_listen_answer', 'hskk_listen_answer', 0, 12, 4, 2),
  hskk_b_answer: hskk('hskk_b_answer', 'hskk_answer_question', 90, 90, 10, 7),
  hskk_i_repeat: hskk('hskk_i_repeat', 'hskk_repeat', 0, 15, 4, 2, true),
  hskk_i_picture: hskk('hskk_i_picture', 'hskk_describe_picture', 120, 120, 10, 7),
  hskk_i_answer: hskk('hskk_i_answer', 'hskk_answer_question', 120, 120, 10, 7),
};

export function speakingTaskOf(taskType: string | null | undefined): SpeakingTaskDef | null {
  return taskType && taskType in SPEAKING_TASKS ? SPEAKING_TASKS[taskType as SpeakingTaskType] : null;
}

/** D8 – cấp HSKK của dạng câu (`hskk_b_*` Sơ cấp, `hskk_i_*` Trung cấp); dạng khác → null */
export function hskkLevelOfTask(taskType: string | null | undefined): 'hskk_beginner' | 'hskk_intermediate' | null {
  if (!taskType || !(taskType in SPEAKING_TASKS) || SPEAKING_TASKS[taskType as SpeakingTaskType].ai_task !== 'grade_speaking_hskk') return null;
  return taskType.startsWith('hskk_b_') ? 'hskk_beginner' : 'hskk_intermediate';
}

/** D8 – dạng câu HSKK theo cấp + phần (nguồn nội dung `HskkItemSource.part`); tổ hợp không có trong đề thật → null */
export function hskkTaskTypeOf(level: string, part: string): SpeakingTaskType | null {
  const b: Record<string, SpeakingTaskType> = { repeat: 'hskk_b_repeat', listen_answer: 'hskk_b_listen_answer', answer_question: 'hskk_b_answer' };
  const i: Record<string, SpeakingTaskType> = { repeat: 'hskk_i_repeat', describe_picture: 'hskk_i_picture', answer_question: 'hskk_i_answer' };
  return (level === 'hskk_beginner' ? b[part] : level === 'hskk_intermediate' ? i[part] : undefined) ?? null;
}

export function speakingTasksOf(program: string): SpeakingTaskDef[] {
  return SPEAKING_TASK_TYPES.map((t) => SPEAKING_TASKS[t]).filter((d) => d.program === program);
}

/** D8: locale STT/đánh giá phát âm (Azure) theo ngôn ngữ đích – en-US, ja-JP, zh-CN */
export type SpeechLocale = 'en-US' | 'ja-JP' | 'zh-CN';
const SPEECH_LOCALE_BY_LANGUAGE: Readonly<Record<string, SpeechLocale>> = { en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };

/** D8: locale theo mã ngôn ngữ (`catalog.videos.language`: en | ja | zh); mã lạ/trống → null */
export function speechLocaleOfLanguage(language: string | null | undefined): SpeechLocale | null {
  return language ? (SPEECH_LOCALE_BY_LANGUAGE[language.toLowerCase().slice(0, 2)] ?? null) : null;
}

/** D8: locale STT/đánh giá phát âm theo mã chương trình (ProgramCode) – registry `target_language` (JLPT → ja-JP, HSK → zh-CN); mã lạ → en-US */
export function speechLocaleOf(program: string | null | undefined): SpeechLocale {
  return speechLocaleOfLanguage(programDef(program)?.target_language) ?? 'en-US';
}

/** D8: ngôn ngữ của đề/bài nói theo chương trình (registry `target_language`: en | ja | zh); mã lạ → en */
export function speakingLanguageOf(program: string | null | undefined): 'en' | 'ja' | 'zh' {
  return programDef(program)?.target_language ?? 'en';
}

/**
 * D8: cờ ra mắt tối (dark launch) luyện nói JLPT + chấm shadowing/phát âm tiếng Nhật/Trung (ja-JP/zh-CN) – bật mặc định ở
 * development/test, tắt ở staging/production khi chưa có dòng trong DB (FLAG_FALLBACKS theo APP_ENV ở API).
 */
export const CJK_SPEAKING_FLAG = 'ff.grading.speaking_cjk';

/** D8: locale cần cờ `ff.grading.speaking_cjk` (tiếng Nhật/Trung) */
export const isCjkSpeechLocale = (locale: string | null | undefined): boolean => !!locale && (locale.startsWith('ja') || locale.startsWith('zh'));

/** D8: giọng TTS mặc định theo locale (bộ câu/đề không đặt giọng) – bí danh spec en-US-neural-f, tên Azure Neural cho ja/zh */
export const DEFAULT_TTS_VOICE: Readonly<Record<SpeechLocale, string>> = { 'en-US': 'en-US-neural-f', 'ja-JP': 'ja-JP-NanamiNeural', 'zh-CN': 'zh-CN-XiaoxiaoNeural' };
export const defaultTtsVoiceOf = (program: string | null | undefined): string => DEFAULT_TTS_VOICE[speechLocaleOf(program)];

/** Đợt 1 (S194): dung sai sau thời gian nói của câu khi chấm (tải/kết thúc ghi âm trễ); phần sau đó không được chấm */
export const SPEAKING_RESPONSE_GRACE_MS = 3_000;

// ----------------------------------------------------------------------------- Phát âm
export const pronunciationWordSchema = z.object({
  word: z.string(),
  score: z.number(),
  error_type: z.string().nullable(),
  /** Mốc trong ghi âm (ms) – tô từ khi nghe lại */
  offset_ms: z.number().int().nullable(),
  duration_ms: z.number().int().nullable(),
  phonemes: z.array(z.object({ p: z.string(), score: z.number() })),
});
export type PronunciationWordScore = z.infer<typeof pronunciationWordSchema>;

/**
 * D8: một âm tiết tiếng Trung (zh-CN) – Azure trả âm vị dạng pinyin có số thanh ("mai 3"): `expected` = thanh theo văn bản mẫu
 * (1–4, 5 = thanh nhẹ), `detected` = null (Azure không báo thanh người học đọc), `score` = điểm âm tiết (0–100).
 */
export const toneScoreSchema = z.object({ syllable: z.string(), expected: z.number().int(), detected: z.number().int().nullable(), score: z.number() });
export type ToneScore = z.infer<typeof toneScoreSchema>;

/** PronunciationScore (OpenAPI) + v1.1: `band` (IELTS ước tính từ PA), `provider`; D8: `tones` (zh-CN, ngôn ngữ khác null) */
export const pronunciationScoreSchema = z.object({
  accuracy: z.number(),
  fluency: z.number(),
  /** D8: chỉ en-US có prosody – ja-JP/zh-CN null */
  prosody: z.number().nullable(),
  completeness: z.number(),
  overall: z.number(),
  words: z.array(pronunciationWordSchema),
  tones: z.array(toneScoreSchema).nullable(),
  pitch_contour: z.null(),
  transcript: z.string(),
  band: z.number().nullable(),
  provider: z.string(),
});
export type PronunciationScore = z.infer<typeof pronunciationScoreSchema>;

// ----------------------------------------------------------------------------- Đề Speaking
export const speakingTaskSchema = z.object({
  question_id: uuidSchema,
  question_version_id: uuidSchema,
  program: programCodeSchema,
  section_code: z.string(),
  task_type: speakingTaskTypeSchema,
  /** D8: ngôn ngữ đề/bài nói (registry target_language) – web đặt `lang`, chọn locale chấm */
  language: z.enum(['en', 'ja', 'zh']),
  /** D8: tiếng Nhật có thể chứa chú âm `{漢字|かな}` (RubyText) */
  stem: z.string(),
  /** IELTS Part 1/3, TOEIC Q5–7/Q8–10: các câu hỏi (trả lời liên tiếp trong một ghi âm); D8 HSKK 回答问题: câu hỏi hiện trên màn hình */
  questions: z.array(z.string()),
  /** D8 – HSKK: pinyin có dấu thanh của từng câu hỏi trong `questions` (cùng thứ tự); vắng với chương trình khác */
  questions_pinyin: z.array(z.string()).optional(),
  /** IELTS Part 2: gợi ý trên cue card; D8: JLPT tự giới thiệu – các ý cần nói */
  cue_points: z.array(z.string()),
  /** TOEIC Q1–2 / D8 JLPT: đoạn đọc to (JLPT có chú âm – văn bản mẫu chấm phát âm là bản bỏ chú âm) */
  reading_text: z.string().nullable(),
  /** TOEIC Q8–10: lịch/thông tin để trả lời */
  info_text: z.string().nullable(),
  /** D8: JLPT ứng xử tình huống – tình huống + người nghe (có chú âm) */
  situation: z.string().nullable(),
  listener: z.string().nullable(),
  /** D8: JLPT nghe rồi kể lại – audio đoạn nghe (URL ký); văn bản đoạn nghe (`listen_text`) là bí mật, không trả */
  audio: z.object({ url: z.string(), expires_at: isoDateTimeSchema.nullable() }).nullable(),
  image: z.object({ url: z.string(), expires_at: isoDateTimeSchema.nullable() }).nullable(),
  prep_seconds: z.number().int(),
  response_seconds: z.number().int(),
  scale: z.enum(['band', 'points']),
  max_score: z.number(),
  topic_code: z.string().nullable(),
  difficulty: z.string().nullable(),
  my_last: z.object({ submission_id: uuidSchema, status: z.string(), overall_score: z.number().nullable(), created_at: isoDateTimeSchema }).nullable(),
});
export type SpeakingTask = z.infer<typeof speakingTaskSchema>;

// ----------------------------------------------------------------------------- Đợt 1: Speaking ngẫu hứng
export { IMPROMPTU_TOPIC_GROUPS, type ImpromptuTopicGroup } from '../question/content.js';
export const IMPROMPTU_PARTS = ['part1', 'part2', 'part3', 'toeic_q11'] as const;
export type ImpromptuPart = (typeof IMPROMPTU_PARTS)[number];
/** Part ngẫu hứng → loại nhiệm vụ Speaking (chấm bằng cùng rubric/prompt grade_speaking_*) */
export const IMPROMPTU_PART_TASK: Readonly<Record<ImpromptuPart, SpeakingTaskType>> = { part1: 'ielts_part1', part2: 'ielts_part2', part3: 'ielts_part3', toeic_q11: 'toeic_s_q11' };
export const impromptuPartsOf = (program: string): ImpromptuPart[] => IMPROMPTU_PARTS.filter((p) => SPEAKING_TASKS[IMPROMPTU_PART_TASK[p]].program === program);
export const impromptuPartOfTask = (taskType: string): ImpromptuPart | null => IMPROMPTU_PARTS.find((p) => IMPROMPTU_PART_TASK[p] === taskType) ?? null;

export const impromptuDrawSchema = z
  .object({
    program: z.enum(['ielts', 'toeic']).default('ielts'),
    /** Bỏ trống = mọi Part của chương trình */
    part: z.enum(IMPROMPTU_PARTS).optional(),
    topic_group: z.enum(IMPROMPTU_TOPIC_GROUPS).optional(),
    /** v1.1 – Đợt 1: prompt_id vừa gặp (nút "Đề khác") – tránh lặp khi còn đề khác */
    exclude: z.array(uuidSchema).max(30).default([]),
  })
  .default({ program: 'ielts', exclude: [] })
  .refine((v) => !v.part || impromptuPartsOf(v.program).includes(v.part), { message: 'part does not belong to program', path: ['part'] });
export type ImpromptuDrawInput = z.infer<typeof impromptuDrawSchema>;

export const impromptuPromptSchema = z.object({
  /** = question_version_id – nộp bài: POST /submissions { kind: impromptu, prompt_ref_type: impromptu_prompt, prompt_ref_id } */
  prompt_id: uuidSchema,
  question_id: uuidSchema,
  program: z.enum(['ielts', 'toeic']),
  part: z.enum(IMPROMPTU_PARTS),
  task_type: speakingTaskTypeSchema,
  topic_group: z.enum(IMPROMPTU_TOPIC_GROUPS),
  text: z.string(),
  questions: z.array(z.string()),
  cue_card: z.array(z.string()),
  prep_seconds: z.number().int(),
  answer_seconds: z.number().int(),
  framework: z.object({ name: z.string(), hints: z.array(z.string()) }).nullable(),
  useful_phrases: z.array(z.string()),
  connectors: z.array(z.string()),
  scale: z.enum(['band', 'points']),
  max_score: z.number(),
  /** Nhóm chủ đề còn đề của Part (chip lọc trên web) */
  topic_groups: z.array(z.enum(IMPROMPTU_TOPIC_GROUPS)),
});
export type ImpromptuPrompt = z.infer<typeof impromptuPromptSchema>;

export const speakingTasksQuerySchema = z.object({
  task_type: speakingTaskTypeSchema.optional(),
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type SpeakingTasksQuery = z.infer<typeof speakingTasksQuerySchema>;

// ----------------------------------------------------------------------------- Shadowing
export const VIDEO_SOURCES = ['youtube', 'tts'] as const;

/** Video (OpenAPI) + v1.1: `source` (tts = bộ câu đọc bằng TTS, không có video), `voice`, `language` */
export const videoSchema = z.object({
  id: uuidSchema,
  youtube_id: z.string().nullable(),
  source: z.enum(VIDEO_SOURCES),
  title: z.string(),
  channel: z.string().nullable(),
  duration_sec: z.number().int().nullable(),
  category: z.string(),
  level: z.string().nullable(),
  language: z.string(),
  voice: z.string().nullable(),
  sentence_count: z.number().int(),
  has_translation: z.boolean(),
  /** Tiến độ của người học: số câu đã chấm / tổng (0–1) */
  progress: z.number(),
  /** v1.1 – Đợt 1: published | draft (video người học dán – chỉ chủ video thấy) */
  status: z.string().optional(),
  /** v1.1 – Đợt 1: video do chính người học dán */
  mine: z.boolean().optional(),
});
export type Video = z.infer<typeof videoSchema>;

export const videoSentenceSchema = z.object({
  id: uuidSchema,
  order_no: z.number().int(),
  start_ms: z.number().int(),
  end_ms: z.number().int(),
  text: z.string(),
  ipa: z.string().nullable(),
  reading: z.string().nullable(),
  translation: z.string().nullable(),
  best_score: z.number().nullable(),
});
export type VideoSentence = z.infer<typeof videoSentenceSchema>;
export const videoDetailSchema = videoSchema.extend({ sentences: z.array(videoSentenceSchema) });
export type VideoDetail = z.infer<typeof videoDetailSchema>;

// ----------------------------------------------------------------------------- Đợt 1: video YouTube + phụ đề dán
/** Video dán link: tối đa 10 phút (spec) */
export const VIDEO_MAX_SEC = 600;
export const SUBTITLE_MAX_CUES = 300;
export const SUBTITLE_CUE_MAX_CHARS = 300;

/** ID video YouTube (11 ký tự) từ link watch / youtu.be / shorts / embed; null nếu không phải link YouTube hợp lệ */
export function youtubeIdOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const ok = (id: string | null | undefined) => (id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null);
  if (host === 'youtu.be') return ok(u.pathname.split('/')[1]);
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  if (u.pathname === '/watch') return ok(u.searchParams.get('v'));
  const m = /^\/(?:shorts|embed|live)\/([^/?#]+)/.exec(u.pathname);
  return ok(m?.[1]);
}

export interface SubtitleCue {
  start_ms: number;
  end_ms: number;
  text: string;
}

const CUE_TIME = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const toMs = (m: RegExpExecArray) => ((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]!.padEnd(3, '0'));

/**
 * Tách phụ đề WebVTT / SRT (người học/biên tập dán – có mốc thời gian) thành câu: bỏ header WEBVTT, khối NOTE/STYLE, số thứ tự
 * SRT, thẻ định dạng `<i>`, `<c.…>`, `{\an8}`; gộp nhiều dòng của một cue; bỏ cue rỗng/sai mốc; sắp theo thời gian; tối đa 300 câu.
 */
export function parseSubtitles(raw: string): SubtitleCue[] {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: SubtitleCue[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.includes('-->')) continue;
    const [a, b] = line.split('-->');
    const s = CUE_TIME.exec(a ?? '');
    const e = CUE_TIME.exec(b ?? '');
    if (!s || !e) continue;
    const text: string[] = [];
    while (i + 1 < lines.length && lines[i + 1]!.trim() !== '' && !lines[i + 1]!.includes('-->')) text.push(lines[++i]!);
    const clean = text
      .join(' ')
      .replace(/<[^>]*>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, SUBTITLE_CUE_MAX_CHARS);
    const start = toMs(s);
    const end = toMs(e);
    if (clean && end > start) cues.push({ start_ms: start, end_ms: end, text: clean });
  }
  return cues.sort((x, y) => x.start_ms - y.start_ms).slice(0, SUBTITLE_MAX_CUES);
}

export const videoCreateSchema = z.object({
  program: programCodeSchema,
  youtube_url: z.string().trim().url().max(500),
  /** Phụ đề WebVTT/SRT có mốc thời gian (bản người học/biên tập dán) */
  subtitles: z.string().min(10).max(200_000),
  title: z.string().trim().min(1).max(200).optional(),
  level: z.string().trim().max(16).optional(),
});
export type VideoCreateInput = z.infer<typeof videoCreateSchema>;

export const videoTranslateResultSchema = z.object({
  video_id: uuidSchema,
  locale: z.string(),
  /** queued: đang dịch (job); done: đã có bản dịch đủ câu (không tiêu lượt) */
  status: z.enum(['queued', 'done']),
  job_id: z.string().nullable(),
});
export type VideoTranslateResult = z.infer<typeof videoTranslateResultSchema>;

export const videosQuerySchema = z.object({
  program: programCodeSchema.default('toeic'),
  category: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type VideosQuery = z.infer<typeof videosQuerySchema>;

export const shadowingScoreInputSchema = z.object({ video_sentence_id: uuidSchema, recording_id: uuidSchema }).strict();
export type ShadowingScoreInput = z.infer<typeof shadowingScoreInputSchema>;

export const PRONUNCIATION_LANGUAGES = ['en-US', 'en-GB', 'en-AU', 'ja-JP', 'zh-CN'] as const;
export const pronunciationScoreInputSchema = z
  .object({ reference_text: z.string().trim().min(1).max(500), language: z.enum(PRONUNCIATION_LANGUAGES), recording_id: uuidSchema, exercise_id: uuidSchema.optional() })
  .strict();
export type PronunciationScoreInput = z.infer<typeof pronunciationScoreInputSchema>;

/** Kết quả chấm một câu shadowing (PronunciationScore + v1.1 `best_score`, `progress`) */
export const shadowingScoreSchema = pronunciationScoreSchema.extend({ submission_id: uuidSchema, best_score: z.number(), progress: z.number() });
export type ShadowingScore = z.infer<typeof shadowingScoreSchema>;

// ----------------------------------------------------------------------------- Chép chính tả
/** D8: đơn vị chấm/đếm – `word` (tiếng Anh, theo khoảng trắng) | `char` (tiếng Nhật/Trung: mỗi chữ Hán/kana, nhóm chú âm) */
export const DICTATION_UNITS = ['word', 'char'] as const;
export type DictationUnit = (typeof DICTATION_UNITS)[number];

/** Một câu chép chính tả = một đoạn có mốc thời gian trong audio Listening đã phát hành (`asset:index`) */
export const dictationItemSchema = z.object({
  id: z.string().regex(/^[0-9a-f-]{36}:\d{1,4}$/),
  program: programCodeSchema,
  section_code: z.string(),
  audio_url: z.string(),
  expires_at: isoDateTimeSchema.nullable(),
  start_ms: z.number().int(),
  end_ms: z.number().int(),
  /** Số đơn vị theo `unit` (từ / chữ) */
  word_count: z.number().int(),
  unit: z.enum(DICTATION_UNITS),
  speaker: z.string().nullable(),
});
export type DictationItem = z.infer<typeof dictationItemSchema>;

export const dictationItemsQuerySchema = z.object({ section: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(30).default(10) });
export type DictationItemsQuery = z.infer<typeof dictationItemsQuerySchema>;

export const dictationCheckInputSchema = z.object({ item_id: dictationItemSchema.shape.id, text: z.string().max(2000) }).strict();
export type DictationCheckInput = z.infer<typeof dictationCheckInputSchema>;

export const DICTATION_WORD_STATUSES = ['correct', 'close', 'wrong', 'missing'] as const;
export const dictationResultSchema = z.object({
  item_id: z.string(),
  score: z.number(),
  is_correct: z.boolean(),
  /** Văn bản thường của đáp án (không chú âm) */
  reference_text: z.string(),
  /** D8: `char` → `words` là từng chữ / nhóm chú âm (hiển thị liền nhau, không cách) */
  unit: z.enum(DICTATION_UNITS),
  /** `ruby` (D8): cách đọc kana khi `expected` là nhóm chú âm `{漢字|かな}` */
  words: z.array(z.object({ expected: z.string(), typed: z.string().nullable(), status: z.enum(DICTATION_WORD_STATUSES), ruby: z.string().optional() })),
  /** Từ người học gõ thừa (không khớp từ nào của đáp án); `char`: mỗi cụm chữ thừa liền nhau một phần tử */
  extra: z.array(z.string()),
});
export type DictationResult = z.infer<typeof dictationResultSchema>;
export type DictationDiff = Omit<DictationResult, 'item_id' | 'reference_text'>;

/** Đơn vị của câu chép chính tả: văn bản (bỏ chú âm) có chữ Hán/kana → `char`, còn lại `word` */
export const dictationUnitOf = (reference: string): DictationUnit => (isCjk(rubyToPlain(reference)) ? 'char' : 'word');

/** Chuẩn hoá để so chép chính tả: chữ thường, nháy cong → thẳng, bỏ dấu câu (giữ nháy/gạch nối trong từ) */
export function dictationTokens(text: string): string[] {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[‘’ʼ]/g, "'")
      .match(/[\p{L}\p{N}]+(?:['\-.][\p{L}\p{N}]+)*/gu) ?? []
  );
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

export interface DictationDiffOptions {
  maxEdit?: number;
  passRatio?: number;
  /** Mặc định theo văn bản đáp án (`dictationUnitOf`) */
  unit?: DictationUnit;
}

/**
 * So khớp chép chính tả bằng căn chỉnh chuỗi (quy hoạch động): trùng = correct, sai ≤ `maxEdit` ký tự = close (tính nửa điểm),
 * thay bằng từ khác = wrong, thiếu = missing, gõ thừa → `extra`. `score` = (đúng + 0,5 × gần đúng) / số đơn vị đáp án; đạt khi
 * ≥ `passRatio` (0,9). Tiếng Anh so từng từ; tiếng Nhật/Trung (D8) so từng chữ – xem `diffDictationChars`. `reference` có thể
 * chứa chú âm `{漢字|かな}` (transcript JLPT) – chỉ chế độ chữ dùng tới.
 */
export function diffDictation(reference: string, typed: string, opts: DictationDiffOptions = {}): DictationDiff {
  return (opts.unit ?? dictationUnitOf(reference)) === 'char' ? diffDictationChars(reference, typed, opts) : diffDictationWords(reference, typed, opts);
}

/** Tiếng Anh: từng từ (`dictationTokens`) – hành vi C6 giữ nguyên */
function diffDictationWords(reference: string, typed: string, opts: DictationDiffOptions): DictationDiff {
  const maxEdit = opts.maxEdit ?? 1;
  const ref = dictationTokens(reference);
  const got = dictationTokens(typed);
  const n = ref.length;
  const m = got.length;
  const subCost = (a: string, b: string) => (a === b ? 0 : lev(a, b) <= maxEdit && Math.min(a.length, b.length) > 2 ? 0.5 : 1.2);
  const dp: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + subCost(ref[i - 1]!, got[j - 1]!));
  const words: DictationResult['words'] = [];
  const extra: string[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i]![j] === dp[i - 1]![j - 1]! + subCost(ref[i - 1]!, got[j - 1]!)) {
      const c = subCost(ref[i - 1]!, got[j - 1]!);
      words.unshift({ expected: ref[i - 1]!, typed: got[j - 1]!, status: c === 0 ? 'correct' : c === 0.5 ? 'close' : 'wrong' });
      i--;
      j--;
    } else if (i > 0 && (j === 0 || dp[i]![j] === dp[i - 1]![j]! + 1)) {
      words.unshift({ expected: ref[i - 1]!, typed: null, status: 'missing' });
      i--;
    } else {
      extra.unshift(got[j - 1]!);
      j--;
    }
  }
  return scored(words, n, extra, 'word', opts);
}

function scored(words: DictationResult['words'], n: number, extra: string[], unit: DictationUnit, opts: DictationDiffOptions): DictationDiff {
  const points = words.reduce((s, w) => s + (w.status === 'correct' ? 1 : w.status === 'close' ? 0.5 : 0), 0);
  const score = n === 0 ? 0 : Math.round((points / n) * 1000) / 1000;
  return { score, is_correct: score >= (opts.passRatio ?? 0.9), unit, words, extra };
}

/** Dấu câu, ký hiệu, khoảng trắng – không chấm ở chế độ chữ (cả đáp án lẫn bài gõ); trường âm ー và 々 là chữ (Lm) nên vẫn chấm */
const DICTATION_SKIP_RE = /[\s\p{P}\p{S}]/u;
/** Chuẩn hoá một ký tự/chuỗi: NFKC (chữ số/Latin toàn khổ, katakana nửa khổ → chuẩn) + chữ thường, bỏ ký tự không chấm */
const charsOf = (s: string): string[] => [...s.normalize('NFKC').toLowerCase()].filter((ch) => !DICTATION_SKIP_RE.test(ch));

interface CharUnit {
  /** Hiển thị: một chữ, hoặc chữ gốc của nhóm chú âm */
  expected: string;
  ruby?: string;
  /** Chữ gốc đã chuẩn hoá (so khớp chính xác) */
  base: string;
  /** Cách đọc đã chuẩn hoá về hiragana (nhóm chú âm) */
  reading?: string;
  /** Độ dài tối đa đoạn gõ được ghép với đơn vị này */
  span: number;
}

/** Đơn vị chấm của đáp án: mỗi nhóm `{gốc|đọc}` một đơn vị; chữ ngoài nhóm (Hán/kana/số/Latin) mỗi chữ một đơn vị */
function charUnits(reference: string): CharUnit[] {
  const out: CharUnit[] = [];
  for (const part of parseRuby(reference.normalize('NFC'))) {
    if ('base' in part) {
      const base = charsOf(part.base).join('');
      if (!base) continue;
      const reading = normalizeKana(part.ruby);
      out.push({ expected: part.base, ruby: part.ruby, base, ...(reading ? { reading } : {}), span: Math.max(base.length, reading.length) + 1 });
    } else {
      for (const ch of part.text) for (const c of charsOf(ch)) out.push({ expected: c === ch.toLowerCase() ? ch : c, base: c, span: 1 });
    }
  }
  return out;
}

/**
 * D8 – tiếng Nhật/Trung (không cách từ): căn chỉnh đơn vị đáp án với CHUỖI CHỮ người học gõ (bỏ dấu câu/khoảng trắng hai bên).
 * Nhóm chú âm `{漢字|かな}` đúng khi gõ chữ gốc HOẶC cách đọc (katakana ≈ hiragana – `normalizeKana`); cách đọc ≥ 3 chữ sai
 * ≤ `maxEdit` chữ (vd. きよう ↔ きょう) = close. Mọi chữ khác (kana ngoài nhóm, chữ Hán tiếng Trung…) so khớp chính xác – gõ
 * pinyin/cách đọc cho chữ không chú âm là sai. Chữ gõ thừa liền nhau gộp một phần tử `extra`.
 */
function diffDictationChars(reference: string, typed: string, opts: DictationDiffOptions): DictationDiff {
  const maxEdit = opts.maxEdit ?? 1;
  const units = charUnits(reference);
  const got = charsOf(typed.normalize('NFC'));
  const n = units.length;
  const m = got.length;
  // Sai = 1,2 cộng độ lệch số chữ so với chữ gốc/cách đọc gần nhất – không "nuốt" chữ gõ thừa bên cạnh vào một nhóm chú âm
  const cost = (u: CharUnit, span: string): number => {
    if (span === u.base) return 0;
    if (u.reading === undefined) return 1.2 + Math.abs(span.length - u.base.length);
    const kana = kataToHira(span);
    if (kana === u.reading) return 0;
    if (Math.min(kana.length, u.reading.length) > 2 && lev(kana, u.reading) <= maxEdit) return 0.5;
    return 1.2 + Math.min(Math.abs(span.length - u.base.length), Math.abs(span.length - u.reading.length));
  };
  // dp[i][j]: chi phí nhỏ nhất ghép i đơn vị đầu với j chữ gõ đầu; back: k > 0 = ghép k chữ, 0 = thiếu, -1 = gõ thừa
  const dp: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  const back: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    const u = units[i - 1]!;
    for (let j = 1; j <= m; j++) {
      let best = Infinity;
      let pick = 0;
      for (let k = 1; k <= Math.min(u.span, j); k++) {
        const c = dp[i - 1]![j - k]! + cost(u, got.slice(j - k, j).join(''));
        if (c < best) [best, pick] = [c, k];
      }
      if (dp[i - 1]![j]! + 1 < best) [best, pick] = [dp[i - 1]![j]! + 1, 0];
      if (dp[i]![j - 1]! + 1 < best) [best, pick] = [dp[i]![j - 1]! + 1, -1];
      dp[i]![j] = best;
      back[i]![j] = pick;
    }
  }
  const words: DictationResult['words'] = [];
  const extra: string[] = [];
  let run = '';
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const pick = i === 0 ? -1 : j === 0 ? 0 : back[i]![j]!;
    if (pick === -1) {
      run = got[j - 1]! + run;
      j--;
      continue;
    }
    if (run) {
      extra.unshift(run);
      run = '';
    }
    const u = units[i - 1]!;
    const ruby = u.ruby ? { ruby: u.ruby } : {};
    if (pick === 0) words.unshift({ expected: u.expected, typed: null, status: 'missing', ...ruby });
    else {
      const span = got.slice(j - pick, j).join('');
      const c = cost(u, span);
      words.unshift({ expected: u.expected, typed: span, status: c === 0 ? 'correct' : c === 0.5 ? 'close' : 'wrong', ...ruby });
      j -= pick;
    }
    i--;
  }
  if (run) extra.unshift(run);
  return scored(words, n, extra, 'char', opts);
}
