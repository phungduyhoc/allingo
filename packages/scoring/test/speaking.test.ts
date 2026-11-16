import { describe, expect, it } from 'vitest';
import { countFillers, ieltsSpeakingBand, speakingConfidence, speechRateWpm, toeicSpeakingQuestionScore, weakestSpeakingCriterion } from '../src/index.js';

describe('C5 – hợp nhất band IELTS Speaking', () => {
  it('pronunciation = band PA (bỏ số model), tổng theo quy tắc .25/.75', () => {
    const r = ieltsSpeakingBand({ fluency_coherence: 6, lexical_resource: 6.5, grammatical_range_accuracy: 6, pronunciation: 9 }, 7);
    expect(r.criteria.pronunciation).toBe(7);
    expect(r.overall).toBe(6.5); // 6.375 → 6.5
    expect(ieltsSpeakingBand({ fluency_coherence: 5, lexical_resource: 5, grammatical_range_accuracy: 5, pronunciation: 6 }, null).overall).toBe(5.5); // 5.25 → 5.5
    expect(weakestSpeakingCriterion(r.criteria)).toBe('fluency_coherence');
  });
  it('từ đệm, tốc độ nói, confidence theo cờ/STT, điểm câu TOEIC', () => {
    expect(countFillers('Well, um, I think, uh, it is erm good. Hmm.')).toBe(4);
    expect(speechRateWpm('one two three four five six', 3000)).toBe(120);
    expect(speechRateWpm('x', null)).toBe(0);
    expect(speakingConfidence('high', { too_short: true }, 0.9)).toBe('low');
    expect(speakingConfidence('high', {}, 0.4)).toBe('low');
    expect(speakingConfidence('normal', {}, 0.8)).toBe('normal');
    expect(toeicSpeakingQuestionScore(4.4, 3, { hasSpeech: true })).toBe(3);
    expect(toeicSpeakingQuestionScore(3, 5, { hasSpeech: false })).toBe(0);
  });
});
