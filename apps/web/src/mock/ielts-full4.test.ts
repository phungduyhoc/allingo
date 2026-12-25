import { describe, expect, it } from 'vitest';
import { IELTS_FULL4_SET, isWsQuestion, mockIeltsWsDraft, mockIeltsWsResult, mockWsFirstStart, mockWsFormat } from './ielts-full4';
import type { MockAttemptRecord } from './state';

/** Đợt 2 – mock đề IELTS 4 kỹ năng: cùng khung đề với seed demo, kế hoạch bước W/S như API, chấm W/S giả lập */

const ws = IELTS_FULL4_SET.questions.filter(isWsQuestion);

function attempt(over: Partial<MockAttemptRecord> = {}): MockAttemptRecord {
  return { id: 'a', user_id: 'u', test_set_id: IELTS_FULL4_SET.id, program: 'ielts', mode: 'exam', status: 'submitted', started_at: new Date().toISOString(), expires_at: null, submitted_at: null, answers: {}, section_elapsed_sec: {}, ui_state: {}, events: [], result: null, sw: mockIeltsWsDraft(IELTS_FULL4_SET, false)!, ...over };
}

describe('mock ielts-full-01', () => {
  it('L/R của hai đề C3 (26 câu, 80 mục) + 5 câu W/S; section theo thứ tự thi', () => {
    expect(IELTS_FULL4_SET.questions).toHaveLength(31);
    expect(ws.map((q) => q.section_code)).toEqual(['writing_task1', 'writing_task2', 'speaking_part1', 'speaking_part2', 'speaking_part3']);
    expect(IELTS_FULL4_SET.skills).toEqual(['listening', 'reading', 'writing', 'speaking']);
    expect(ws[0]!.media[0]?.kind).toBe('image');
  });

  it('kế hoạch bước như API; chưa hết Reading → chưa bước nào bắt đầu; `fast` rút ngắn đồng hồ', () => {
    const sw = mockIeltsWsDraft(IELTS_FULL4_SET, false)!;
    expect(sw.steps.map((s) => [s.key, s.response_sec])).toEqual([
      ['w', 3600],
      ['s1', 120],
      ['s2', 120],
      ['s3', 180],
    ]);
    expect(mockWsFirstStart(sw, null)).toBeNull();
    expect(mockWsFormat(sw, null).steps[0]!.started_at).toBeNull();
    const past = new Date(Date.now() - 1000).toISOString();
    expect(mockWsFormat(sw, mockWsFirstStart(sw, past)).steps[0]!.started_at).toBe(past);
    expect(mockIeltsWsDraft(IELTS_FULL4_SET, true)!.steps.map((s) => s.response_sec)).toEqual([40, 3, 3, 3]);
  });

  it('chấm W/S giả lập: đang chấm ~1,5 s → band theo số từ / độ dài ghi âm; bỏ trống 0; overall khi đủ 4 band', () => {
    const long = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
    const answers: MockAttemptRecord['answers'] = {
      [ws[0]!.question_id]: { answer: { type: 'essay', text: long(160) } },
      [ws[1]!.question_id]: { answer: { type: 'essay', text: long(100) } },
      [ws[2]!.question_id]: { answer: { type: 'speaking', recording_id: 'r1' } },
    };
    const rec = (id: string) => (id === 'r1' ? 60_000 : null);
    const pending = mockIeltsWsResult(attempt({ answers, submitted_at: new Date().toISOString() }), IELTS_FULL4_SET, rec, { listening: 7, reading: 6.5 });
    expect(pending.status).toBe('grading');
    expect(pending.overall).toBeNull();
    const r = mockIeltsWsResult(attempt({ answers, submitted_at: new Date(Date.now() - 5000).toISOString() }), IELTS_FULL4_SET, rec, { listening: 7, reading: 6.5 });
    expect(r.status).toBe('graded');
    expect(r.writing).toMatchObject({ task1: 6.5, task2: 5, band: 5.5 }); // (6.5 + 10) / 3 = 5.5
    expect(r.items.filter((i) => i.status === 'unanswered').map((i) => i.section_code)).toEqual(['speaking_part2', 'speaking_part3']);
    expect(r.speaking.band).toBe(2); // (6 + 0 + 0) / 3 = 2
    expect(r.overall).toBe(5.5); // (7 + 6.5 + 5.5 + 2) / 4 = 5.25 → 5.5
  });
});
