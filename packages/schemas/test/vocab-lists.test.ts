import { describe, expect, it } from 'vitest';
import { CUSTOM_VOCAB_LIMITS, parseHeadwords, vocabListCreateSchema } from '../src/api/learning-s10.js';

describe('Đợt 1 – bộ từ của tôi', () => {
  it('parseHeadwords: tách dòng/dấu phẩy/chấm phẩy/tab, bỏ gạch đầu dòng + số thứ tự, bỏ trùng không phân biệt hoa thường', () => {
    expect(parseHeadwords('invoice\nshipment, Invoice\n- delivery\n2) quantity;  quarterly   report \t•  deadline\n\n')).toEqual(['invoice', 'shipment', 'delivery', 'quantity', 'quarterly report', 'deadline']);
    expect(parseHeadwords('   ')).toEqual([]);
    expect(parseHeadwords('x'.repeat(150))[0]).toHaveLength(100);
  });

  it('body: tiêu đề bắt buộc, tối đa 500 từ (hạn mức theo gói kiểm ở server)', () => {
    expect(vocabListCreateSchema.safeParse({ program: 'toeic', title: 'A' }).success).toBe(true);
    expect(vocabListCreateSchema.parse({ program: 'toeic', title: 'A' }).headwords).toEqual([]);
    expect(vocabListCreateSchema.safeParse({ program: 'toeic', title: '   ' }).success).toBe(false);
    expect(vocabListCreateSchema.safeParse({ program: 'toeic', title: 'A', headwords: Array.from({ length: 501 }, (_, i) => `w${i}`) }).success).toBe(false);
    expect(CUSTOM_VOCAB_LIMITS.free).toEqual({ lists: 3, words: 100 });
  });
});
