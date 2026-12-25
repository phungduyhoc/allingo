import { describe, expect, it } from 'vitest';
import { MOCK_SW_TEST_SETS, mockSwDraft, mockSwLockedStep, mockSwResult } from './toeic-sw';
import type { MockAttemptRecord } from './state';

const attempt = (testSetId: string, sw: MockAttemptRecord['sw'], over: Partial<MockAttemptRecord> = {}): MockAttemptRecord => ({ id: 'a1', user_id: 'u1', test_set_id: testSetId, program: 'toeic', mode: 'exam', status: 'in_progress', started_at: new Date().toISOString(), expires_at: null, submitted_at: null, answers: {}, section_elapsed_sec: {}, ui_state: {}, events: [], result: null, sw, ...over });

describe('C7 – đề TOEIC S&W trong API giả lập', () => {
  const [speaking, writing] = MOCK_SW_TEST_SETS;

  it('cùng nội dung seed: Speaking 11 câu (ảnh Q3–4 data URI, không lộ mô tả tranh khi trả client), Writing 8 câu', () => {
    expect(speaking!.questions).toHaveLength(11);
    expect(writing!.questions).toHaveLength(8);
    expect(speaking!.skills).toEqual(['speaking']);
    expect(speaking!.questions[2]!.media[0]!.url).toMatch(/^data:image\/svg\+xml/);
    expect(mockSwDraft(speaking!, false)!.steps).toHaveLength(11);
    // Đồng hồ nhanh cho E2E
    expect(mockSwDraft(speaking!, true)!.steps.every((s) => s.prep_sec === 1 && s.response_sec === 3)).toBe(true);
    expect(mockSwDraft(writing!, true)!.steps.map((s) => s.key)).toEqual(['w1_2_3_4_5', 'w6', 'w7', 'w8']);
  });

  it('khoá bước + chấm giả lập: đang chấm 1,5 s rồi 0–200 + mức; bỏ trống 0 điểm', () => {
    const a = attempt(writing!.id, mockSwDraft(writing!, false)!);
    const [q1, , , , , q6] = writing!.questions;
    expect(mockSwLockedStep(a, q1!.question_id)).toBeNull();
    // Q6 (bước 2) – lần lưu đầu mở bước → bước 1 khoá
    expect(mockSwLockedStep(a, q6!.question_id)).toBeNull();
    expect(mockSwLockedStep(a, q1!.question_id)).toBe('w1_2_3_4_5');
    a.answers[q1!.question_id] = { answer: { type: 'essay', text: 'A man reads a newspaper while he sits on a bench.' } };
    a.submitted_at = new Date().toISOString();
    expect(mockSwResult(a, writing!, () => null).toeic_sw.status).toBe('grading');
    a.submitted_at = new Date(Date.now() - 5000).toISOString();
    const r = mockSwResult(a, writing!, () => null).toeic_sw;
    expect(r).toMatchObject({ status: 'graded', raw_score: 3, raw_max: 28, scaled: 20, level: 1, level_max: 9 });
    expect(r.items.filter((i) => i.status === 'unanswered')).toHaveLength(7);
  });
});
