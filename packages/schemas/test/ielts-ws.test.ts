import { describe, expect, it } from 'vitest';
import { IELTS_WS_GRACE_SEC, IELTS_WS_WRITING_SEC, ieltsWsPlan, isIeltsWsSection, toeicSwPlanTotalSec, toeicSwWindows, type ToeicSwDraft } from '../src/api/index.js';

/** Đợt 2 – phần Writing → Speaking theo bước của đề IELTS 4 kỹ năng */

const item = (id: string, section_code: string, content: Record<string, unknown> = {}) => ({ question_id: id, section_code, content: { type: section_code.startsWith('writing') ? 'essay' : 'speaking', ...content } });

describe('ieltsWsPlan', () => {
  it('Writing Task 1 + 2 một bước 60′, Speaking mỗi Part một bước (Part 2: 1′ chuẩn bị); câu L/R bỏ qua', () => {
    const steps = ieltsWsPlan([
      item('l1', 'listening_p1'),
      item('r1', 'reading_p1'),
      item('w1', 'writing_task1'),
      item('w2', 'writing_task2'),
      item('s1', 'speaking_part1', { task_type: 'ielts_part1', prep_seconds: 0, response_seconds: 120 }),
      item('s2', 'speaking_part2', { task_type: 'ielts_part2', prep_seconds: 60, response_seconds: 120 }),
      item('s3', 'speaking_part3', { task_type: 'ielts_part3' }),
    ])!;
    expect(steps.map((s) => [s.key, s.skill, s.question_ids, s.numbers, s.prep_sec, s.response_sec])).toEqual([
      ['w', 'writing', ['w1', 'w2'], [1, 2], 0, IELTS_WS_WRITING_SEC],
      ['s1', 'speaking', ['s1'], [1], 0, 120],
      ['s2', 'speaking', ['s2'], [2], 60, 120],
      ['s3', 'speaking', ['s3'], [3], 0, 180],
    ]);
    expect(toeicSwPlanTotalSec(steps)).toBe(3600 + 120 + 180 + 180);
  });
  it('không có Writing/Speaking → null; trùng Part → khoá s<part>_<n>', () => {
    expect(ieltsWsPlan([item('l1', 'listening_p1')])).toBeNull();
    expect(ieltsWsPlan([item('a', 'speaking_part1'), item('b', 'speaking_part1')])!.map((s) => s.key)).toEqual(['s1', 's1_2']);
    expect(isIeltsWsSection('writing_task2')).toBe(true);
    expect(isIeltsWsSection('reading_p1')).toBe(false);
  });
});

describe('toeicSwWindows – phần bước sau Listening/Reading (after_skills)', () => {
  const steps = ieltsWsPlan([item('w1', 'writing_task1'), item('w2', 'writing_task2'), item('s1', 'speaking_part1')])!;
  const draft: ToeicSwDraft = { kind: 'ielts_ws', skill: 'writing', grace_sec: IELTS_WS_GRACE_SEC, steps, started_at: {}, after_skills: true, auto: null };
  it('chưa tới (firstStart null) → không bước nào bắt đầu, không khoá', () => {
    const w = toeicSwWindows(draft, null, Date.now());
    expect(w.current_step).toBe(0);
    expect(w.steps.map((s) => [s.started_at, s.locked])).toEqual([
      [null, false],
      [null, false],
    ]);
  });
  it('hết giờ Reading (firstStart) → Writing bắt đầu từ mốc đó; bước Speaking ghi nhận → Writing khoá', () => {
    const t0 = Date.parse('2026-11-17T08:00:00Z');
    let w = toeicSwWindows(draft, new Date(t0), t0 + 60_000);
    expect(w.steps[0]!.started_at).toBe(new Date(t0).toISOString());
    expect(w.steps[0]!.ends_at).toBe(new Date(t0 + 3600_000).toISOString());
    w = toeicSwWindows({ ...draft, started_at: { s1: new Date(t0 + 1800_000).toISOString() } }, new Date(t0), t0 + 1801_000);
    expect(w.current_step).toBe(1);
    expect(w.steps[0]!.locked).toBe(true);
  });
});
