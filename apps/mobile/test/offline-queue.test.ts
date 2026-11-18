import {
  classifyStatus,
  OfflineQueue,
  QUEUE_KEY,
  type OfflineJob,
  type QueueStorage,
  type SendResult,
} from '../src/offline/queue';
import { MobileTokenStore, REFRESH_KEY, type SecureKV } from '../src/auth/token-store';
import { cardFaces } from '../src/srs';

class MemStorage implements QueueStorage {
  data = new Map<string, string>();
  async getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  async setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

const review = (card: string, at: string): OfflineJob => ({
  kind: 'srs_review',
  id: `${card}:${at}`,
  createdAt: at,
  payload: { reviews: [{ card_id: card, rating: 3, reviewed_at: at }] },
});
const answers = (attemptId: string, qv: string, key: string): OfflineJob => ({
  kind: 'attempt_answers',
  id: `${attemptId}:${qv}:${key}`,
  createdAt: 'x',
  payload: { attemptId, answers: [{ question_version_id: qv, answer: { type: 'mcq_single', selected: key } }] },
});

describe('OfflineQueue (Đợt 5 – học khi mất mạng)', () => {
  it('gửi đúng thứ tự; lỗi mạng → dừng và giữ lại; 4xx → bỏ việc đó; lưu bền qua phiên', async () => {
    const storage = new MemStorage();
    const results: SendResult[] = ['retry'];
    const sent: string[] = [];
    const q = new OfflineQueue(storage, async (job) => {
      const r = results.shift() ?? 'ok';
      if (r === 'ok') sent.push(job.id);
      return r;
    });
    await q.enqueue(review('c1', '2026-11-18T01:00:00Z'));
    await q.enqueue(review('c2', '2026-11-18T01:00:05Z'));
    expect(await q.flush()).toEqual({ sent: 0, dropped: 0, remaining: 2 });
    // mở lại app: đọc từ storage
    results.push('drop', 'ok');
    const q2 = new OfflineQueue(storage, async (job) => {
      const r = results.shift() ?? 'ok';
      if (r === 'ok') sent.push(job.id);
      return r;
    });
    expect(await q2.size()).toBe(2);
    expect(await q2.flush()).toEqual({ sent: 1, dropped: 1, remaining: 0 });
    expect(sent).toEqual(['c2:2026-11-18T01:00:05Z']);
    expect(JSON.parse(storage.data.get(QUEUE_KEY)!)).toEqual([]);
  });

  it('lưu đáp án cùng attempt gộp thành một việc, đáp án mới nhất thắng', async () => {
    const storage = new MemStorage();
    const got: OfflineJob[] = [];
    const q = new OfflineQueue(storage, async (j) => {
      got.push(j);
      return 'ok';
    });
    await q.enqueue(answers('a1', 'q1', 'A'));
    await q.enqueue(answers('a1', 'q2', 'B'));
    await q.enqueue(answers('a1', 'q1', 'C'));
    expect(await q.size()).toBe(1);
    await q.flush();
    expect(got[0]!.payload).toEqual({
      attemptId: 'a1',
      answers: [
        { question_version_id: 'q1', answer: { type: 'mcq_single', selected: 'C' } },
        { question_version_id: 'q2', answer: { type: 'mcq_single', selected: 'B' } },
      ],
    });
  });

  it('phân loại trạng thái HTTP', () => {
    expect(classifyStatus(200)).toBe('ok');
    expect(classifyStatus(204)).toBe('ok');
    expect(classifyStatus(429)).toBe('retry');
    expect(classifyStatus(503)).toBe('retry');
    expect(classifyStatus(409)).toBe('drop');
    expect(classifyStatus(404)).toBe('drop');
  });
});

describe('MobileTokenStore', () => {
  it('access chỉ trong bộ nhớ, refresh trong kho an toàn; đăng xuất xoá cả hai', async () => {
    const kv = new Map<string, string>();
    const secure: SecureKV = {
      get: async (k) => kv.get(k) ?? null,
      set: async (k, v) => void kv.set(k, v),
      del: async (k) => void kv.delete(k),
    };
    const s = new MobileTokenStore(secure);
    expect(await s.hasSession()).toBe(false);
    await s.setTokens({ access_token: 'AT', refresh_token: 'RT' });
    expect(s.getAccessToken()).toBe('AT');
    expect(kv.get(REFRESH_KEY)).toBe('RT');
    expect([...kv.values()]).not.toContain('AT');
    const reopened = new MobileTokenStore(secure);
    expect(reopened.getAccessToken()).toBeNull();
    expect(await reopened.getRefreshToken()).toBe('RT');
    await reopened.setTokens(null);
    expect(kv.has(REFRESH_KEY)).toBe(false);
    expect(await reopened.hasSession()).toBe(false);
  });
});

describe('cardFaces', () => {
  it('thẻ từ vựng: headword, IPA, nghĩa tiếng Việt (vi) / tiếng Anh (ngôn ngữ khác), ví dụ', () => {
    const c = {
      payload: {
        headword: 'invoice',
        ipa_us: '/ˈɪnvɔɪs/',
        meanings_local: ['hoá đơn'],
        meaning_en: 'a bill',
        example: 'Please send the invoice.',
      },
    };
    expect(cardFaces(c, 'vi')).toEqual({
      front: 'invoice',
      back: ['/ˈɪnvɔɪs/', 'hoá đơn', 'Please send the invoice.'],
    });
    expect(cardFaces(c, 'ja').back[1]).toBe('a bill');
  });
});
