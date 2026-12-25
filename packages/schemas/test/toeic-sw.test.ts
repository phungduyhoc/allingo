import { describe, expect, it } from 'vitest';
import { toPublicContent, questionContentSchema } from '../src/index.js';
import { TOEIC_SW_GRACE_SEC, toeicSwPlan, toeicSwPlanTotalSec, toeicSwStepIndexOf, toeicSwWindows, type ToeicSwPlanItem } from '../src/api/toeic-sw.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sp = (n: number, section: string, response: number, prep = 0): ToeicSwPlanItem => ({ question_id: id(n), section_code: section, content: { type: 'speaking', prep_seconds: prep, response_seconds: response, question_number: n } });
const wr = (n: number, section: string, time?: number): ToeicSwPlanItem => ({ question_id: id(100 + n), section_code: section, content: { type: 'essay', time_limit_sec: time, question_number: n } });

const SPEAKING: ToeicSwPlanItem[] = [
  sp(1, 'speaking_q1_2', 45, 45),
  sp(2, 'speaking_q1_2', 45, 45),
  sp(3, 'speaking_q3_4', 30, 45),
  sp(4, 'speaking_q3_4', 30, 45),
  sp(5, 'speaking_q5_7', 15, 3),
  sp(6, 'speaking_q5_7', 15, 3),
  sp(7, 'speaking_q5_7', 30, 3),
  sp(8, 'speaking_q8_10', 15, 3),
  sp(9, 'speaking_q8_10', 15, 3),
  sp(10, 'speaking_q8_10', 30, 3),
  sp(11, 'speaking_q11', 60, 45),
];
const WRITING: ToeicSwPlanItem[] = [1, 2, 3, 4, 5].map((n) => wr(n, 'writing_q1_5', 96)).concat([wr(6, 'writing_q6_7', 600), wr(7, 'writing_q6_7', 600), wr(8, 'writing_q8', 1800)]);

describe('C7 – kế hoạch đồng hồ đề TOEIC Speaking/Writing', () => {
  it('Speaking: 11 bước, đọc thông tin 45 s trước Q8, nghe câu hỏi 6 s ở Q5–10 (Đợt 1 – S191), tổng ≈ 10,9 phút', () => {
    const plan = toeicSwPlan(SPEAKING)!;
    expect(plan.skill).toBe('speaking');
    expect(plan.steps.map((s) => s.key)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11']);
    expect(plan.steps[7]).toMatchObject({ read_sec: 45, listen_sec: 6, prep_sec: 3, response_sec: 15 });
    expect(plan.steps.map((s) => s.listen_sec)).toEqual([0, 0, 0, 0, 6, 6, 6, 6, 6, 6, 0]);
    expect(plan.steps[8]!.read_sec).toBe(0);
    expect(plan.steps[0]).toMatchObject({ prep_sec: 45, response_sec: 45 });
    expect(toeicSwPlanTotalSec(plan.steps)).toBe(654);
    // prep_seconds 0 (mặc định của schema) → thời gian chuẩn bị mặc định của phần thi
    expect(toeicSwPlan([sp(1, 'speaking_q1_2', 45, 0)])!.steps[0]!.prep_sec).toBe(45);
  });

  it('Writing: Q1–5 một bước 8 phút, Q6/Q7 10 phút, Q8 30 phút', () => {
    const plan = toeicSwPlan(WRITING)!;
    expect(plan.skill).toBe('writing');
    expect(plan.steps.map((s) => [s.key, s.response_sec, s.question_ids.length])).toEqual([
      ['w1_2_3_4_5', 480, 5],
      ['w6', 600, 1],
      ['w7', 600, 1],
      ['w8', 1800, 1],
    ]);
    expect(toeicSwStepIndexOf(plan.steps, id(103))).toBe(0);
    expect(toeicSwStepIndexOf(plan.steps, id(108))).toBe(3);
    expect(toeicSwStepIndexOf(plan.steps, id(999))).toBe(-1);
  });

  it('đề trộn kỹ năng / đề L&R → null (luồng thường)', () => {
    expect(toeicSwPlan([])).toBeNull();
    expect(toeicSwPlan([...SPEAKING.slice(0, 1), ...WRITING.slice(0, 1)])).toBeNull();
    expect(toeicSwPlan([{ question_id: id(1), section_code: 'part5', content: { type: 'mcq_single' } }])).toBeNull();
  });

  it('cửa sổ: bước đầu bắt đầu cùng attempt, chỉ đi tiếp, khoá sau hạn + dung sai', () => {
    const { steps } = toeicSwPlan(SPEAKING)!;
    const t0 = Date.parse('2026-11-16T10:00:00Z');
    const draft = { steps, started_at: {} as Record<string, string>, grace_sec: TOEIC_SW_GRACE_SEC.speaking };
    let w = toeicSwWindows(draft, new Date(t0), t0 + 30_000);
    expect(w.current_step).toBe(0);
    expect(w.steps[0]).toMatchObject({ started_at: '2026-11-16T10:00:00.000Z', ends_at: '2026-11-16T10:01:30.000Z', locked: false });
    expect(w.steps[1]).toMatchObject({ started_at: null, ends_at: null, locked: false });
    // Quá hạn 90 s + 45 s dung sai → khoá
    expect(toeicSwWindows(draft, new Date(t0), t0 + 134_000).steps[0]!.locked).toBe(false);
    expect(toeicSwWindows(draft, new Date(t0), t0 + 136_000).steps[0]!.locked).toBe(true);
    // Bắt đầu bước 2 → bước 1 khoá ngay (không quay lại)
    draft.started_at = { s2: '2026-11-16T10:01:00.000Z' };
    w = toeicSwWindows(draft, new Date(t0), t0 + 61_000);
    expect(w.current_step).toBe(1);
    expect(w.steps.map((s) => s.locked).slice(0, 3)).toEqual([true, false, false]);
  });

  it('image_description (cho AI chấm) không lộ trong nội dung công khai', () => {
    const c = questionContentSchema.parse({ type: 'speaking', stem: 'Describe the picture.', task_type: 'toeic_s_q3_4', prep_seconds: 45, response_seconds: 30, rubric_code: 'grade_speaking_toeic', image_description: 'A market stall.', question_number: 3 });
    const pub = toPublicContent(c) as Record<string, unknown>;
    expect(pub.image_description).toBeUndefined();
    expect(pub.question_number).toBe(3);
  });
});
