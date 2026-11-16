import { unwrap } from '@allingo/api-client';
import { lessonDetailSchema, lessonStepResultSchema, type LessonDetail, type LessonStepResult } from '@allingo/schemas/api/lessons';
import { type AnswerInput } from '@allingo/schemas/question/answer';
import { getApi } from './api';
import { parseOr } from './zod-parse';

/** Đợt 1 – GET /lessons/{id}: các bước (bước check không có đáp án) + tiến độ + khoá theo gói */
export async function getLesson(lessonId: string): Promise<LessonDetail> {
  return parseOr(lessonDetailSchema, unwrap(await getApi().GET('/lessons/{lessonId}', { params: { path: { lessonId } } })));
}

/** POST /lessons/{id}/steps/{n}/complete – bước check gửi kèm `answer` (chấm ở server, trả đáp án + giải thích) */
export async function completeLessonStep(lessonId: string, stepNo: number, answer?: AnswerInput | null): Promise<LessonStepResult> {
  return parseOr(
    lessonStepResultSchema,
    unwrap(await getApi().POST('/lessons/{lessonId}/steps/{stepNo}/complete', { params: { path: { lessonId, stepNo } }, body: (answer ? { answer } : {}) as never })),
  );
}
