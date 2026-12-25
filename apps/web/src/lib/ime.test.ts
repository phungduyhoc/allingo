import { describe, expect, it } from 'vitest';
import { isSubmitEnter } from './ime';

const ev = (key: string, opts: { shiftKey?: boolean; isComposing?: boolean; keyCode?: number } = {}) => ({
  key,
  shiftKey: opts.shiftKey ?? false,
  nativeEvent: { isComposing: opts.isComposing ?? false, keyCode: opts.keyCode ?? 13 },
});

describe('isSubmitEnter (D8 – Enter an toàn với IME)', () => {
  it('Enter thường → gửi', () => {
    expect(isSubmitEnter(ev('Enter'))).toBe(true);
  });
  it('đang ghép chữ IME (isComposing / Safari keyCode 229) → không gửi', () => {
    expect(isSubmitEnter(ev('Enter', { isComposing: true }))).toBe(false);
    expect(isSubmitEnter(ev('Enter', { keyCode: 229 }))).toBe(false);
  });
  it('Shift+Enter (xuống dòng) và phím khác → không gửi', () => {
    expect(isSubmitEnter(ev('Enter', { shiftKey: true }))).toBe(false);
    expect(isSubmitEnter(ev('a'))).toBe(false);
  });
});
