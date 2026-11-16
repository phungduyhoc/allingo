import { describe, expect, it } from 'vitest';
import type { ErrorSpan } from '@allingo/schemas/api/writing';
import { clearDraft, draftKey, essaySegments, formatWritingScore, highlightPhrases, loadDraft, practiceRemaining, saveDraft } from './writing-model';

const err = (index: number, span: [number, number] | null): ErrorSpan => ({ index, span, quote: '', type: 'article', severity: 'minor', explanation: '', suggestion_hidden: true, suggestion: null, grammar_topic_id: null, lesson_id: null, fix: null });

describe('writing-model', () => {
  it('essaySegments: tô theo span, bỏ lỗi null/chồng lấn/ngoài biên', () => {
    const text = 'Many people is here. I has a idea.';
    const segs = essaySegments(text, [err(1, [23, 26]), err(0, [5, 14]), err(2, [6, 10]), err(3, null), err(4, [30, 99])]);
    expect(segs.map((s) => [s.text, s.error?.index ?? null])).toEqual([
      ['Many ', null],
      ['people is', 0],
      [' here. I ', null],
      ['has', 1],
      [' a idea.', null],
    ]);
    expect(segs.map((s) => s.text).join('')).toBe(text);
  });

  it('highlightPhrases: không phân biệt hoa thường, cụm dài trước, không chồng', () => {
    const parts = highlightPhrases('On the one hand, it helps. On the other hand, it costs.', ['on the one hand', 'hand', 'On the other hand']);
    expect(parts.filter((p) => p.phrase).map((p) => p.text)).toEqual(['On the one hand', 'On the other hand']);
    expect(highlightPhrases('abc', [])).toEqual([{ text: 'abc', phrase: null }]);
  });

  it('nháp: lưu/đọc/xoá; JSON hỏng → null', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const key = draftKey('v1', 'r1');
    expect(key).toBe('allingo:writing-draft:v1:redo:r1');
    saveDraft(key, { text: 'hi', started_at: 5, idem_key: 'k', updated_at: 1 }, storage);
    expect(loadDraft(key, storage)).toEqual({ text: 'hi', started_at: 5, idem_key: 'k', updated_at: 1 });
    clearDraft(key, storage);
    expect(loadDraft(key, storage)).toBeNull();
    mem.set(key, '{bad');
    expect(loadDraft(key, storage)).toBeNull();
  });

  it('đồng hồ luyện tập và hiển thị điểm', () => {
    expect(practiceRemaining(null, 60)).toBeNull();
    expect(practiceRemaining(1000, 60, 31_000)).toBe(30_000);
    expect(practiceRemaining(0, 60, 61_000)).toBe(-1000);
    expect(practiceRemaining(5000, 60, 1000)).toBe(60_000);
    expect(formatWritingScore(6, 'band', 9)).toBe('6.0');
    expect(formatWritingScore(3, 'points', 5)).toBe('3/5');
    expect(formatWritingScore(null, 'band', 9)).toBe('—');
  });

  it('Đợt 1 – nháp giữ dàn ý của tôi; dàn ý hỏng/cũ bị bỏ qua', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveDraft('k', { text: 'abc', outline: { thesis: 'T', main_points: ['a', 'b', 'c'], conclusion: 'C' }, started_at: null, idem_key: 'i', updated_at: 1 }, storage);
    expect(loadDraft('k', storage)?.outline).toEqual({ thesis: 'T', main_points: ['a', 'b', 'c'], conclusion: 'C' });
    mem.set('old', JSON.stringify({ text: 'x', idem_key: 'i' }));
    expect(loadDraft('old', storage)?.outline).toBeUndefined();
    mem.set('bad', JSON.stringify({ text: 'x', idem_key: 'i', outline: { thesis: 5, main_points: 'no' } }));
    expect(loadDraft('bad', storage)?.outline).toEqual({ thesis: '', main_points: ['', ''], conclusion: '' });
  });
});
