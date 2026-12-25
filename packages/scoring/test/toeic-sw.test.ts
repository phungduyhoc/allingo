import { describe, expect, it } from 'vitest';
import { TOEIC_SW_LEVEL_MAX, TOEIC_SW_RAW_MAX, toeicSwLevel, toeicSwScaled } from '../src/index.js';

describe('C7 – quy đổi TOEIC Speaking/Writing 0–200 (ước tính, scoring_rules)', () => {
  it('scaled = round(raw / max × 200 / 10) × 10, kẹp 0–200', () => {
    expect(TOEIC_SW_RAW_MAX).toEqual({ speaking: 35, writing: 28 });
    expect(toeicSwScaled('speaking', 35)).toBe(200);
    expect(toeicSwScaled('speaking', 0)).toBe(0);
    expect(toeicSwScaled('speaking', 24)).toBe(140); // 137,1 → 140
    expect(toeicSwScaled('speaking', 17)).toBe(100); // 97,1 → 100
    expect(toeicSwScaled('writing', 21)).toBe(150);
    expect(toeicSwScaled('writing', 13)).toBe(90); // 92,9 → 90
    expect(toeicSwScaled('writing', 40)).toBe(200);
    expect(toeicSwScaled('writing', -3)).toBe(0);
    // Đề thiếu câu: chia theo tổng tối đa thực có
    expect(toeicSwScaled('speaking', 3, 6)).toBe(100);
    expect(toeicSwScaled('speaking', 1, 0)).toBe(0);
  });

  it('mức năng lực: Speaking 1–8 theo bảng spec, Writing 1–9', () => {
    expect(TOEIC_SW_LEVEL_MAX).toEqual({ speaking: 8, writing: 9 });
    expect([0, 30, 40, 50, 60, 70, 80, 100, 110, 120, 130, 150, 160, 180, 190, 200].map((s) => toeicSwLevel('speaking', s))).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8]);
    expect([0, 30, 40, 50, 60, 70, 80, 90, 100, 110, 130, 140, 160, 170, 190, 200].map((s) => toeicSwLevel('writing', s))).toEqual([1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9]);
  });
});
