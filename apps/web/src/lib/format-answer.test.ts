import { describe, expect, it } from 'vitest';
import { formatAnswer } from './format-answer';

describe('formatAnswer – Đợt 4 (sắp xếp, chép chính tả, viết chữ)', () => {
  it('thứ tự nối bằng mũi tên; text / target hiển thị nguyên văn', () => {
    expect(formatAnswer({ type: 'ordering', order: ['w2', 'w1', 'w3'] })).toBe('w2 → w1 → w3');
    expect(formatAnswer({ type: 'dictation', text: '我们明天去图书馆。' })).toBe('我们明天去图书馆。');
    expect(formatAnswer({ type: 'handwriting', text: '半' })).toBe('半');
    expect(formatAnswer({ target: '半', stroke_count: 5 })).toBe('半');
    expect(formatAnswer({ type: 'mcq_single', selected: 'B' })).toBe('B');
  });
});
