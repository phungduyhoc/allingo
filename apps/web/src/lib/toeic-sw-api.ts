import { unwrap } from '@allingo/api-client';
import type { AttemptAnswerInput } from '@allingo/schemas/api/attempt';
import { TOEIC_SW_STEP_EVENT, type AttemptRegrade } from '@allingo/schemas/api/toeic-sw';
import { getApi } from './api';

/**
 * C7 – đề TOEIC Speaking/Writing đầy đủ (Exam Mode theo bước): lưu đáp án NGAY (không qua hàng đợi nháp offline – ghi âm cần
 * mạng để tải lên) và báo server bắt đầu bước kế tiếp (sự kiện `step_start` – giờ server; bước trước khoá).
 */

export async function saveSwAnswers(attemptId: string, answers: AttemptAnswerInput[]): Promise<void> {
  if (answers.length === 0) return;
  unwrap(await getApi().PUT('/attempts/{attemptId}/answers', { params: { path: { attemptId } }, body: { answers } as never }));
}

/** Đợt 2 – đề IELTS 4 kỹ năng: kết thúc kỹ năng hiện tại, bắt đầu kỹ năng kế (part_switch – giờ server; kỹ năng trước khoá) */
export async function switchSkill(attemptId: string, sectionCode: string): Promise<void> {
  unwrap(await getApi().POST('/attempts/{attemptId}/events', { params: { path: { attemptId } }, body: { type: 'part_switch', at: new Date().toISOString(), meta: { section_code: sectionCode } } as never }));
}

export async function startSwStep(attemptId: string, step: string): Promise<void> {
  unwrap(await getApi().POST('/attempts/{attemptId}/events', { params: { path: { attemptId } }, body: { type: TOEIC_SW_STEP_EVENT, at: new Date().toISOString(), meta: { step } } as never }));
}

/** Đợt 1 (S190): chấm lại câu lỗi kỹ thuật (202) – kết quả theo dõi qua GET /attempts/{id}/result */
export async function regradeSwAttempt(attemptId: string): Promise<AttemptRegrade> {
  return unwrap(await getApi().POST('/attempts/{attemptId}/regrade', { params: { path: { attemptId } } })) as unknown as AttemptRegrade;
}
