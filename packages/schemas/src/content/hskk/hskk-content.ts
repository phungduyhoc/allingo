import { HSKK_TIMING } from '../../api/hskk.js';
import { hskkTaskTypeOf } from '../../api/speech.js';
import type { HskkSectionCode } from '../../program/registry.js';
import type { HskkItemSource, HskkLevel, HskkPart } from './types.js';

/**
 * D8 – nội dung câu `speaking` (catalog.question_versions.content) của một mục HSKK tự biên soạn – dùng chung seed demo
 * (db/seed/demo/hskk.seed.ts) và web mock. Đầu ra chưa parse – caller parse bằng speakingContentSchema.
 * - Câu nghe `listen_text` là BÍ MẬT (SECRET_FIELDS) – người học chỉ nghe audio `media.audio_asset_id` (TTS zh-CN); đề đầy đủ
 *   `listen_policy = once` (Exam Mode cấp URL trong cửa sổ nghe của bước), ngân hàng luyện `free`.
 * - 回答问题: câu hỏi hiện trên màn hình (`questions` + `questions_pinyin`); 看图说话: ảnh `image_asset_id`, mô tả tranh cho AI chấm
 *   ở `image_description` (bí mật).
 * - Bài mẫu + pinyin, pinyin câu nghe ở `answer_key` (bí mật – mở sau khi nộp qua Submission.author_model_answer/author_meta).
 * - Hướng dẫn của tác giả: phần nhắc lại / nghe trả lời ghép hướng dẫn chung của phần (yêu cầu, cách làm, tiêu chí) + lưu ý riêng
 *   của câu; trả lời câu hỏi / nhìn tranh giữ nguyên hướng dẫn riêng (đã đủ yêu cầu → cách làm → lỗi thường gặp).
 */

export const HSKK_SECTION_OF_PART: Readonly<Record<HskkPart, HskkSectionCode>> = {
  repeat: 'hskk_repeat',
  listen_answer: 'hskk_listen_answer',
  answer_question: 'hskk_answer_question',
  describe_picture: 'hskk_describe_picture',
};

/** Lời dẫn đề (tiếng Trung, tự viết theo định dạng công khai – không chép đề thật) */
const STEM: Readonly<Record<HskkLevel, Partial<Record<HskkPart, string>>>> = {
  hskk_beginner: {
    repeat: '听后重复：请听一个句子，然后马上重复这个句子。',
    listen_answer: '听后回答：请听一个问题，然后用一个句子回答。',
    answer_question: '回答问题：请先准备一分半钟，然后回答下面的问题，回答时间大约一分半钟。',
  },
  hskk_intermediate: {
    repeat: '听后重复：请听一个句子，然后马上重复这个句子。',
    describe_picture: '看图说话：请先看图准备两分钟，然后说一说图片里的内容，说话时间大约两分钟。',
    answer_question: '回答问题：请先准备两分钟，然后回答下面的问题，回答时间大约两分钟。',
  },
};

/** Hướng dẫn chung của phần nhắc lại / nghe trả lời (đủ "yêu cầu → cách làm → tiêu chí chấm" như hướng dẫn đề TOEIC S&W) */
const PART_GUIDE: Partial<Record<HskkPart, { vi: string; en: string }>> = {
  repeat: {
    vi: 'Yêu cầu: Nghe một câu (chỉ phát một lần) rồi nhắc lại nguyên văn ngay, không có thời gian chuẩn bị.\nCách làm:\n1. Nghe theo cụm nghĩa (chủ ngữ – thời gian – địa điểm – động từ – tân ngữ), đừng cố nhớ từng âm tiết rời.\n2. Bắt đầu nói ngay khi câu kết thúc, giữ đúng trật tự từ và thanh điệu; quên một từ thì nói tiếp phần còn lại, không dừng hẳn.\nTiêu chí chấm cần chú ý: đủ chữ, đúng thanh điệu, rõ âm, trôi chảy – nói chưa được một nửa câu thì câu đó tối đa 2/4 điểm.',
    en: 'Task: listen to one sentence (played once) and repeat it word for word straight away – there is no preparation time.\nHow: listen in meaning chunks (subject – time – place – verb – object), start as soon as the audio ends and keep the word order and tones; if you miss a word, carry on.\nScoring focus: completeness, tones, clarity, fluency – repeating less than half of the sentence caps the item at 2/4.',
  },
  listen_answer: {
    vi: 'Yêu cầu: Nghe một câu hỏi (chỉ phát một lần) rồi trả lời ngay bằng một câu ngắn, đầy đủ.\nCách làm:\n1. Bắt từ để hỏi (什么、哪儿、几、谁、怎么、为什么) và động từ chính của câu hỏi.\n2. Trả lời bằng câu hoàn chỉnh, dùng lại cấu trúc của câu hỏi (你去哪儿？→ 我去学校。), có thể thêm một chi tiết ngắn.\nTiêu chí chấm cần chú ý: trả lời đúng ý câu hỏi, ngữ pháp, thanh điệu, trôi chảy; chỉ nói một từ hoặc lạc đề thì điểm thấp.',
    en: "Task: listen to a question (played once) and answer it at once in one short, complete sentence.\nHow: catch the question word (什么, 哪儿, 几, 谁, 怎么, 为什么) and the main verb, reuse the question's structure in your answer (你去哪儿？→ 我去学校。) and add one detail if you can.\nScoring focus: relevance, grammar, tones and fluency; one-word or off-topic answers score low.",
  },
};

function explanationOf(src: HskkItemSource): { vi: string; en: string } {
  const guide = PART_GUIDE[src.part];
  if (!guide) return src.explanation;
  return { vi: `${guide.vi}\nLưu ý cho câu này: ${src.explanation.vi}`, en: `${guide.en}\nNotes for this item: ${src.explanation.en}` };
}

/** Khoá seed của asset audio câu nghe (TTS zh-CN – `seed:media`) */
export const hskkAudioKey = (src: Pick<HskkItemSource, 'key'>): string => `hskk:${src.key}:audio`;

export function hskkSpeakingContent(src: HskkItemSource, media: { audio_asset_id?: string; image_asset_id?: string; listen_policy?: 'once' | 'free' } = {}) {
  const taskType = hskkTaskTypeOf(src.level, src.part);
  const section = HSKK_SECTION_OF_PART[src.part];
  const timing = HSKK_TIMING[src.level][section];
  if (!taskType || !timing) throw new Error(`[hskk] ${src.key}: phần ${src.part} không có ở cấp ${src.level}`);
  return {
    type: 'speaking' as const,
    stem: STEM[src.level][src.part]!,
    task_type: taskType,
    prep_seconds: timing.prep_sec,
    response_seconds: timing.response_sec,
    rubric_code: 'hskk_speaking',
    question_number: src.question_number,
    ...(src.listen_text ? { listen_text: src.listen_text } : {}),
    ...(src.question_text ? { questions: [src.question_text], ...(src.question_pinyin ? { questions_pinyin: [src.question_pinyin] } : {}) } : {}),
    ...(src.picture ? { image_description: src.picture.description } : {}),
    ...(media.image_asset_id ? { image_asset_id: media.image_asset_id } : {}),
    ...(media.audio_asset_id ? { media: { audio_asset_id: media.audio_asset_id, listen_policy: media.listen_policy ?? ('free' as const) } } : {}),
    explanation: explanationOf(src),
    tags: ['hskk', src.level, src.part, src.topic],
    answer_key: { model_answer: src.model_answer, model_answer_pinyin: src.model_answer_pinyin, ...(src.listen_pinyin ? { listen_pinyin: src.listen_pinyin } : {}) },
  };
}
