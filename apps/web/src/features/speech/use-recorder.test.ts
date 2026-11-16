import { describe, expect, it } from 'vitest';
import { pickRecorderMime, recorderErrorOf } from './use-recorder';

describe('use-recorder', () => {
  it('chọn định dạng đầu tiên trình duyệt hỗ trợ và server nhận', () => {
    expect(pickRecorderMime(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecorderMime((m) => m === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecorderMime(() => false)).toBeNull();
  });
  it('phân loại lỗi getUserMedia', () => {
    expect(recorderErrorOf({ name: 'NotAllowedError' })).toBe('denied');
    expect(recorderErrorOf({ name: 'NotFoundError' })).toBe('no_device');
    expect(recorderErrorOf(new Error('x'))).toBe('failed');
  });
});
