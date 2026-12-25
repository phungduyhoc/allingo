import { describe, expect, it } from 'vitest';
import { safeEqual } from './safe-equal.js';

describe('safeEqual', () => {
  it('đúng khi hai chuỗi giống hệt', () => {
    expect(safeEqual('a1b2c3', 'a1b2c3')).toBe(true);
    expect(safeEqual('', '')).toBe(true);
  });

  it('sai khi khác nội dung hoặc khác độ dài (không ném lỗi)', () => {
    expect(safeEqual('a1b2c3', 'a1b2c4')).toBe(false);
    expect(safeEqual('a1b2c3', 'a1b2')).toBe(false);
    expect(safeEqual('é', 'e')).toBe(false);
  });
});
