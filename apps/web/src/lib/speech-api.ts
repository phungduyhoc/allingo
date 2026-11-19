import { ApiError, unwrap } from '@allingo/api-client';
import { defaultTtsVoiceOf, speechLocaleOf, type DictationItem, type DictationResult, type ImpromptuDrawInput, type ImpromptuPrompt, type PronunciationScore, type ShadowingScore, type SpeakingTask, type SpeakingTaskType, type Video, type VideoCreateInput, type VideoDetail, type VideoTranslateResult } from '@allingo/schemas/api/speech';
import type { Submission } from '@allingo/schemas/api/writing';
import { getApi, getApiFetch } from './api';
import { fetchTts } from './learning-api';
import { withVoiceConsent } from './voice-consent';
import type { Page } from './types';

/**
 * C5/C6 – Speaking, Shadowing, chấm phát âm, chép chính tả (OpenAPI v1.1). Ghi âm: presign → PUT trực tiếp (Content-Type đúng
 * chuỗi đã khai báo, không cookie) → `resource_id` dùng làm `recording_id`. Quyền/quota/credit do server quyết định.
 */

export const speechKeys = {
  speakingTasks: (program: string, taskType?: SpeakingTaskType | null) => ['speech', 'speaking-tasks', program, taskType ?? 'all'] as const,
  speakingTask: (questionId: string) => ['speech', 'speaking-task', questionId] as const,
  videos: (program: string) => ['speech', 'videos', program] as const,
  video: (id: string) => ['speech', 'video', id] as const,
  dictation: (program: string, section: string | null) => ['speech', 'dictation', program, section ?? 'all'] as const,
};

export async function getSpeakingTasks(program: string, taskType?: SpeakingTaskType | null): Promise<Page<SpeakingTask>> {
  return unwrap(await getApi().GET('/programs/{program}/speaking-tasks', { params: { path: { program: program as never }, query: (taskType ? { task_type: taskType, limit: 50 } : { limit: 50 }) as never } })) as unknown as Page<SpeakingTask>;
}

export async function getSpeakingTask(questionId: string): Promise<SpeakingTask> {
  return unwrap(await getApi().GET('/speaking-tasks/{questionId}', { params: { path: { questionId } } })) as unknown as SpeakingTask;
}

/** Tải ghi âm lên bucket riêng: trả recording_id. `mime` gửi nguyên chuỗi (vd audio/webm;codecs=opus) – URL ký theo đúng chuỗi */
export async function uploadRecording(blob: Blob, mime: string, durationMs: number): Promise<string> {
  // Đợt 1 (S180): thiếu đồng ý xử lý giọng nói → hộp thoại đồng ý → thử lại một lần
  const presign = (await withVoiceConsent(async () => unwrap(await getApi().POST('/uploads/presign', { body: { kind: 'recording', mime_type: mime, size_bytes: blob.size, duration_ms: Math.round(durationMs) } })))) as { upload_url?: string; resource_id?: string };
  if (!presign.upload_url || !presign.resource_id) throw new ApiError(500, undefined, 'Presign failed');
  const res = await getApiFetch()(presign.upload_url, { method: 'PUT', headers: { 'Content-Type': mime }, body: blob, credentials: 'omit' });
  if (!res.ok) throw new ApiError(res.status, undefined, 'Upload failed');
  return presign.resource_id;
}

export async function submitSpeaking(input: { program: string; questionVersionId: string; recordingId: string }, idempotencyKey: string): Promise<Submission> {
  return unwrap(await getApi().POST('/submissions', { params: { header: { 'Idempotency-Key': idempotencyKey } }, body: { program: input.program, kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: input.questionVersionId, recording_id: input.recordingId } as never })) as unknown as Submission;
}

export async function redoSpeaking(parentId: string, recordingId: string, idempotencyKey: string): Promise<Submission> {
  return unwrap(await getApi().POST('/submissions/{submissionId}/redo', { params: { path: { submissionId: parentId }, header: { 'Idempotency-Key': idempotencyKey } } as never, body: { recording_id: recordingId } as never })) as unknown as Submission;
}

export async function getVideos(program: string): Promise<Page<Video>> {
  return unwrap(await getApi().GET('/videos', { params: { query: { program, limit: 50 } as never } })) as unknown as Page<Video>;
}

export async function getVideo(id: string): Promise<VideoDetail> {
  return unwrap(await getApi().GET('/videos/{videoId}', { params: { path: { videoId: id } } })) as unknown as VideoDetail;
}

export async function scoreShadowing(videoSentenceId: string, recordingId: string): Promise<ShadowingScore> {
  return unwrap(await getApi().POST('/shadowing/score', { body: { video_sentence_id: videoSentenceId, recording_id: recordingId } })) as unknown as ShadowingScore;
}

/** D8: locale chấm theo chương trình (`speechLocaleOf` – JLPT ja-JP, HSK zh-CN, còn lại en-US) thay cho en-US cố định */
export async function scorePronunciation(referenceText: string, recordingId: string, program: string): Promise<PronunciationScore> {
  return unwrap(await getApi().POST('/pronunciation/score', { body: { reference_text: referenceText, language: speechLocaleOf(program), recording_id: recordingId } })) as unknown as PronunciationScore;
}

export async function getDictationItems(program: string, section?: string | null): Promise<{ data: DictationItem[] }> {
  return unwrap(await getApi().GET('/programs/{program}/dictation-items', { params: { path: { program: program as never }, query: (section ? { section, limit: 10 } : { limit: 10 }) as never } })) as unknown as { data: DictationItem[] };
}

export async function checkDictation(itemId: string, text: string): Promise<DictationResult> {
  return unwrap(await getApi().POST('/dictation/check', { body: { item_id: itemId, text } })) as unknown as DictationResult;
}

/** Audio mẫu một câu shadowing (TTS cache ở server, theo giọng của bộ câu); D8: bộ câu không có giọng → giọng mặc định theo locale của chương trình */
export async function sentenceAudioUrl(text: string, voice: string | null, program: string): Promise<string> {
  return (await fetchTts(text, voice ?? defaultTtsVoiceOf(program))).url;
}

// ----------------------------------------------------------------------------- Đợt 1: Speaking ngẫu hứng
export type ImpromptuDrawRequest = Partial<ImpromptuDrawInput> & Pick<ImpromptuDrawInput, 'program'>;

/** POST /impromptu/draw – quay đề theo Part/nhóm chủ đề (không tốn credit); `exclude` = đề vừa gặp */
export async function drawImpromptu(input: ImpromptuDrawRequest): Promise<ImpromptuPrompt> {
  return unwrap(await getApi().POST('/impromptu/draw', { body: input as never })) as unknown as ImpromptuPrompt;
}

/** POST /submissions kind = impromptu (prompt_ref_id = prompt_id) – chấm như Speaking */
export async function submitImpromptu(input: { program: string; promptId: string; recordingId: string }, idempotencyKey: string): Promise<Submission> {
  return unwrap(await getApi().POST('/submissions', { params: { header: { 'Idempotency-Key': idempotencyKey } }, body: { program: input.program, kind: 'impromptu', prompt_ref_type: 'impromptu_prompt', prompt_ref_id: input.promptId, recording_id: input.recordingId } as never })) as unknown as Submission;
}

// ----------------------------------------------------------------------------- Đợt 1: video YouTube + phụ đề dán
/** POST /videos – link YouTube + phụ đề WebVTT/SRT → bộ câu nháp của tôi (201 kèm câu) */
export async function createVideo(input: VideoCreateInput): Promise<VideoDetail> {
  return unwrap(await getApi().POST('/videos', { body: input as never })) as unknown as VideoDetail;
}

/** POST /videos/{id}/translate – dịch phụ đề sang ngôn ngữ giải thích (job; done = đã có bản dịch) */
export async function translateVideo(videoId: string): Promise<VideoTranslateResult> {
  return unwrap(await getApi().POST('/videos/{videoId}/translate', { params: { path: { videoId } } })) as unknown as VideoTranslateResult;
}
