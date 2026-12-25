import { unwrap } from '@allingo/api-client';
import type { MySubmissionsQuery, PhrasingFixInput, PhrasingFixOutput, Submission, SubmissionCreate, SubmissionRedo, WritingTask, WritingTaskType } from '@allingo/schemas/api/writing';
import { getApi } from './api';
import type { Page } from './types';

/**
 * C4 – Writing (OpenAPI v1.1 nhóm Grading): đề theo chương trình, nộp/làm lại bài, kết quả chấm AI, Upgrade your phrasing.
 * Kiểu theo Zod của `@allingo/schemas/api/writing` (cùng nguồn với API). Quyền/quota/credit do SERVER quyết định.
 */

export const writingKeys = {
  all: ['writing'] as const,
  tasks: (program: string, taskType?: WritingTaskType | null) => ['writing', 'tasks', program, taskType ?? 'all'] as const,
  task: (questionId: string) => ['writing', 'task', questionId] as const,
  submission: (id: string) => ['writing', 'submission', id] as const,
  history: (q: Partial<MySubmissionsQuery>) => ['writing', 'history', q] as const,
};

type Query = Record<string, string | number | boolean | undefined | null>;
const clean = (q: Query) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''));

export async function getWritingTasks(program: string, taskType?: WritingTaskType | null): Promise<Page<WritingTask>> {
  return unwrap(await getApi().GET('/programs/{program}/writing-tasks', { params: { path: { program: program as never }, query: clean({ task_type: taskType ?? undefined, limit: 50 }) as never } })) as unknown as Page<WritingTask>;
}

export async function getWritingTask(questionId: string): Promise<WritingTask> {
  return unwrap(await getApi().GET('/writing-tasks/{questionId}', { params: { path: { questionId } } })) as unknown as WritingTask;
}

export async function createSubmission(body: SubmissionCreate, idempotencyKey: string): Promise<Submission> {
  return unwrap(await getApi().POST('/submissions', { params: { header: { 'Idempotency-Key': idempotencyKey } }, body: body as never })) as unknown as Submission;
}

export async function redoSubmission(id: string, body: SubmissionRedo, idempotencyKey: string): Promise<Submission> {
  return unwrap(await getApi().POST('/submissions/{submissionId}/redo', { params: { path: { submissionId: id }, header: { 'Idempotency-Key': idempotencyKey } } as never, body: body as never })) as unknown as Submission;
}

export async function getSubmission(id: string): Promise<Submission> {
  return unwrap(await getApi().GET('/submissions/{submissionId}', { params: { path: { submissionId: id } } })) as unknown as Submission;
}

export async function getMySubmissions(q: Partial<MySubmissionsQuery>): Promise<Page<Submission>> {
  return unwrap(await getApi().GET('/me/submissions', { params: { query: clean({ limit: 20, ...q }) as never } })) as unknown as Page<Submission>;
}

export async function postPhrasingFix(resultId: string, body: PhrasingFixInput): Promise<PhrasingFixOutput> {
  return unwrap(await getApi().POST('/grading-results/{resultId}/phrasing-fixes', { params: { path: { resultId } }, body: body as never })) as unknown as PhrasingFixOutput;
}

/** Đã chốt (không cần chờ/poll nữa) */
export const isSettledSubmission = (s: Submission['status'] | undefined): boolean => s === 'graded' || s === 'failed' || s === 'cancelled';

/** Chu kỳ poll khi chưa có Socket.IO: 2 s đầu 30 s, rồi 5 s, sau 3 phút 15 s */
export function submissionPollInterval(elapsedMs: number): number {
  if (elapsedMs < 30_000) return 2_000;
  if (elapsedMs < 180_000) return 5_000;
  return 15_000;
}
