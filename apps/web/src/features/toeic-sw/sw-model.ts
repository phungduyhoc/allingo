import type { SwFormatKind, ToeicSwResult } from '@allingo/schemas/api/toeic-sw';
import { stepSkillsOf, type HskkLevelCode } from '@allingo/schemas/program/registry';

/**
 * Hàm thuần cho đề làm theo bước (C7 TOEIC S&W, Đợt 2 IELTS W/S, D8 HSKK) phía web – có test (sw-model.test.ts). Không import
 * `@allingo/schemas/api/speech` (bảng dạng câu, chép chính tả…) để danh sách đề/hộp thoại mở đề không nặng thêm.
 */

/** Cấp HSKK theo tiền tố dạng câu – như `hskkLevelOfTask` của @allingo/schemas (hskk_b_* Sơ cấp, hskk_i_* Trung cấp) */
const hskkLevelOfTaskType = (taskType: unknown): HskkLevelCode | null => (typeof taskType !== 'string' ? null : taskType.startsWith('hskk_b_') ? 'hskk_beginner' : taskType.startsWith('hskk_i_') ? 'hskk_intermediate' : null);

/**
 * D8 – đề chỉ mở Exam Mode (API 400 `exam_only`): đề có câu thuộc kỹ năng làm theo BƯỚC của chương trình
 * (`Program.step_skills` – TOEIC speaking/writing, IELTS writing/speaking, HSK speaking = HSKK). Viết HSK 3 tự chấm → không.
 */
export function isExamOnlyTestSet(program: string, skills: readonly string[] | null | undefined): boolean {
  const step = stepSkillsOf(program);
  return !!skills?.some((s) => step.includes(s));
}

/** Loại đề theo bước của kết quả (thiếu = toeic_sw – kết quả cũ) */
export const swKindOf = (r: Pick<ToeicSwResult, 'kind'>): SwFormatKind => r.kind ?? 'toeic_sw';

/** Điểm tối đa của `scaled` (TOEIC S&W 200, HSKK 100) – kết quả cũ thiếu `scale_max` → theo loại đề */
export const swScaleMax = (r: Pick<ToeicSwResult, 'kind' | 'scale_max'>): number => r.scale_max ?? (r.kind === 'hskk' ? 100 : 200);

/** Chương trình của loại đề theo bước – liên kết "Danh sách đề" ở trang kết quả */
export const programOfSwKind = (kind: SwFormatKind): 'toeic' | 'ielts' | 'hsk' => (kind === 'hskk' ? 'hsk' : kind === 'ielts_ws' ? 'ielts' : 'toeic');

/** Cấp HSKK chung của các câu (dạng câu hskk_b_* / hskk_i_*); không thuần HSKK một cấp → null */
export function hskkLevelOfQuestions(questions: readonly { content: unknown }[]): HskkLevelCode | null {
  const levels = new Set(questions.map((q) => hskkLevelOfTaskType((q.content as { task_type?: unknown } | null)?.task_type)));
  if (levels.size !== 1) return null;
  return [...levels][0] ?? null;
}

/** Asset audio pha nghe của câu Speaking (HSKK nghe nhắc lại / nghe trả lời – `content.media.audio_asset_id`) */
export function listenAssetOf(content: unknown): string | null {
  const id = (content as { media?: { audio_asset_id?: unknown } } | null)?.media?.audio_asset_id;
  return typeof id === 'string' && id ? id : null;
}

/** Câu hỏi hiện trên màn hình + pinyin cùng thứ tự (HSKK 回答问题); thiếu pinyin → null */
export function questionsWithPinyin(questions: readonly string[] | null | undefined, pinyin: readonly string[] | null | undefined): Array<{ text: string; pinyin: string | null }> {
  return (questions ?? []).map((text, i) => {
    const p = pinyin?.[i]?.trim();
    return { text, pinyin: p ? p : null };
  });
}

/** Mã ngôn ngữ HTML cho chữ của đề (`lang`): tiếng Trung giản thể → zh-CN; ja/en giữ nguyên */
export const htmlLangOf = (language: string | null | undefined): string | undefined => (language === 'zh' ? 'zh-CN' : (language ?? undefined));

export type SpeakingPhase = 'read' | 'listen' | 'prep' | 'record' | 'save';

/** Mốc từng pha của bước Speaking (giờ server, ms): đọc thông tin → nghe → chuẩn bị → nói */
export function speakingStepTimeline(step: { read_sec: number; listen_sec?: number; prep_sec: number; response_sec: number }, startMs: number): { listenAt: number; prepAt: number; recordAt: number; recordEnd: number } {
  const listenAt = startMs + step.read_sec * 1000;
  const prepAt = listenAt + (step.listen_sec ?? 0) * 1000;
  const recordAt = prepAt + step.prep_sec * 1000;
  return { listenAt, prepAt, recordAt, recordEnd: recordAt + step.response_sec * 1000 };
}

/** Pha hiện tại + ms còn lại của pha theo giờ `nowMs` */
export function speakingPhaseAt(t: ReturnType<typeof speakingStepTimeline>, nowMs: number): { phase: SpeakingPhase; left: number } {
  if (nowMs < t.listenAt) return { phase: 'read', left: t.listenAt - nowMs };
  if (nowMs < t.prepAt) return { phase: 'listen', left: t.prepAt - nowMs };
  if (nowMs < t.recordAt) return { phase: 'prep', left: t.recordAt - nowMs };
  if (nowMs < t.recordEnd) return { phase: 'record', left: t.recordEnd - nowMs };
  return { phase: 'save', left: 0 };
}

// ------------------------------------------------------------------ HSKK: "nghe một lần" phía trình duyệt
/**
 * Bước đã phát audio (sessionStorage theo attempt) – tải lại trang trong cửa sổ nghe không phát lại (server vẫn cấp URL tới hết
 * cửa sổ + 10 giây). Mọi truy cập storage bọc try/catch (chế độ riêng tư / bị chặn → chỉ nhớ trong phiên React).
 */
const playedKey = (attemptId: string) => `allingo.hskk.played.${attemptId}`;

export function wasListenPlayed(attemptId: string, stepKey: string): boolean {
  try {
    const raw = window.sessionStorage.getItem(playedKey(attemptId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) && list.includes(stepKey);
  } catch {
    return false;
  }
}

export function markListenPlayed(attemptId: string, stepKey: string): void {
  try {
    const raw = window.sessionStorage.getItem(playedKey(attemptId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    if (!list.includes(stepKey)) window.sessionStorage.setItem(playedKey(attemptId), JSON.stringify([...list, stepKey]));
  } catch {
    /* storage bị chặn – bỏ qua */
  }
}
