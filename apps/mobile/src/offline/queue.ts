/**
 * Hàng đợi ngoại tuyến (ADR-0018 – học khi mất mạng): ghi lại thao tác idempotent rồi gửi khi có mạng, đúng thứ tự.
 *  - `srs_review`: POST /me/srs/review – khoá idempotent (card_id, reviewed_at) phía server → gửi lại không chấm trùng.
 *  - `attempt_answers`: PUT /attempts/{id}/answers – ghi đè nháp đáp án (idempotent); các lần lưu cùng attempt gộp lại (bản mới nhất).
 * Lỗi mạng/5xx/429 → dừng, thử lại lần sau; 4xx khác (phiên đã nộp, thẻ không còn) → bỏ việc đó (không chặn hàng đợi).
 */
export type OfflineJob =
  | {
      kind: 'srs_review';
      id: string;
      createdAt: string;
      payload: {
        reviews: Array<{ card_id: string; rating: 1 | 2 | 3 | 4; reviewed_at: string; review_mode?: 'flashcard' }>;
      };
    }
  | {
      kind: 'attempt_answers';
      id: string;
      createdAt: string;
      payload: { attemptId: string; answers: Array<{ question_version_id: string; answer: unknown }> };
    };

export interface QueueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Kết quả gửi một việc: ok | retry (mạng/5xx/429 – giữ lại) | drop (4xx – bỏ) */
export type SendResult = 'ok' | 'retry' | 'drop';
export type JobSender = (job: OfflineJob) => Promise<SendResult>;

export const QUEUE_KEY = 'allingo.offline_queue.v1';
const MAX_JOBS = 500;

export class OfflineQueue {
  private jobs: OfflineJob[] | null = null;
  private flushing: Promise<{ sent: number; dropped: number; remaining: number }> | null = null;

  constructor(
    private readonly storage: QueueStorage,
    private readonly send: JobSender,
  ) {}

  private async load(): Promise<OfflineJob[]> {
    if (this.jobs) return this.jobs;
    try {
      const raw = await this.storage.getItem(QUEUE_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      this.jobs = Array.isArray(parsed) ? (parsed as OfflineJob[]) : [];
    } catch {
      this.jobs = [];
    }
    return this.jobs;
  }

  private async save(): Promise<void> {
    await this.storage.setItem(QUEUE_KEY, JSON.stringify(this.jobs ?? []));
  }

  async size(): Promise<number> {
    return (await this.load()).length;
  }

  /** Thêm việc; lưu đáp án cùng attempt → thay bản cũ chưa gửi (giữ vị trí cuối) */
  async enqueue(job: OfflineJob): Promise<void> {
    const jobs = await this.load();
    if (job.kind === 'attempt_answers') {
      const keep = jobs.filter((j) => !(j.kind === 'attempt_answers' && j.payload.attemptId === job.payload.attemptId));
      const merged = new Map<string, unknown>();
      for (const j of jobs)
        if (j.kind === 'attempt_answers' && j.payload.attemptId === job.payload.attemptId)
          for (const a of j.payload.answers) merged.set(a.question_version_id, a.answer);
      for (const a of job.payload.answers) merged.set(a.question_version_id, a.answer);
      this.jobs = [
        ...keep,
        {
          ...job,
          payload: {
            attemptId: job.payload.attemptId,
            answers: [...merged].map(([question_version_id, answer]) => ({ question_version_id, answer })),
          },
        },
      ];
    } else {
      this.jobs = [...jobs, job];
    }
    if (this.jobs.length > MAX_JOBS) this.jobs = this.jobs.slice(-MAX_JOBS);
    await this.save();
  }

  /** Gửi lần lượt; một lần flush tại một thời điểm */
  flush(): Promise<{ sent: number; dropped: number; remaining: number }> {
    this.flushing ??= (async () => {
      let sent = 0;
      let dropped = 0;
      try {
        const jobs = await this.load();
        while (jobs.length) {
          const job = jobs[0]!;
          let r: SendResult;
          try {
            r = await this.send(job);
          } catch {
            r = 'retry';
          }
          if (r === 'retry') break;
          jobs.shift();
          if (r === 'ok') sent++;
          else dropped++;
          await this.save();
        }
        return { sent, dropped, remaining: jobs.length };
      } finally {
        this.flushing = null;
      }
    })();
    return this.flushing;
  }
}

/** Phân loại phản hồi HTTP cho hàng đợi */
export function classifyStatus(status: number): SendResult {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 429 || status >= 500 || status === 0) return 'retry';
  return 'drop';
}
