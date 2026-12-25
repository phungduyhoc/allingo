import type { JlptSpeakingSource } from './speaking-types.js';

/**
 * D8 – nội dung câu `speaking` (catalog.question_versions.content) của một bài luyện nói JLPT tự biên soạn – dùng chung seed demo
 * (db/seed/demo/speaking-demo.seed.ts) và web mock. Giữ nguyên chú âm `{漢字|かな}` trong đề/đoạn đọc/ý/tình huống (web hiển thị
 * bằng RubyText); `listen_text` là bí mật (SECRET_FIELDS) – người học chỉ nghe audio `media.audio_asset_id`. Bài mẫu
 * (`answer_key.model_answer`) giữ chú âm, hiển thị sau khi nộp. Đầu ra chưa parse – caller parse bằng speakingContentSchema.
 */
export function jlptSpeakingContent(src: JlptSpeakingSource, media: { audio_asset_id?: string } = {}) {
  return {
    type: 'speaking' as const,
    stem: src.instruction,
    task_type: `jlpt_${src.task}` as const,
    prep_seconds: src.prep_sec,
    response_seconds: src.response_sec,
    rubric_code: 'jlpt_speaking_practice',
    cue_points: src.points ?? [],
    ...(src.reading_text ? { reading_text: src.reading_text } : {}),
    ...(src.situation ? { situation: src.situation } : {}),
    ...(src.listener ? { listener: src.listener } : {}),
    ...(src.listen_text ? { listen_text: src.listen_text } : {}),
    ...(media.audio_asset_id ? { media: { audio_asset_id: media.audio_asset_id, listen_policy: 'free' as const } } : {}),
    explanation: src.explanation,
    tags: ['jlpt', src.level, src.topic],
    answer_key: { model_answer: src.model_answer },
  };
}

/** Khoá seed của asset audio đoạn nghe (bài kể lại) – `seed:media` sinh TTS ja-JP từ bản bỏ chú âm */
export const jlptRetellAudioKey = (src: Pick<JlptSpeakingSource, 'key'>): string => `jlpt:${src.key}:audio`;
