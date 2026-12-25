import { describe, expect, it } from 'vitest';
import { countFillers, ieltsSpeakingBand, speakingConfidence, speechRate, speechRateWpm, toeicSpeakingQuestionScore, weakestSpeakingCriterion } from '../src/index.js';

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

describe('D8 – từ đệm và tốc độ nói theo ngôn ngữ', () => {
  it('en: mặc định như trước; speechRate trả wpm', () => {
    expect(countFillers('Well, um, I think, uh, it is erm good. Hmm.', 'en')).toBe(4);
    expect(speechRate('one two three four five six', 3000)).toEqual({ unit: 'wpm', value: 120 });
    expect(speechRate('one two', null, 'en')).toEqual({ unit: 'wpm', value: 0 });
  });

  it('ja: えーと/えっと/うーん/あのー luôn tính; あの/まあ/えー chỉ khi đứng riêng', () => {
    expect(countFillers('えーと、私は学生です。えっと、うーん、あのー、大学で勉強しています。', 'ja')).toBe(4);
    expect(countFillers('あの、すみません。まあ、いいです。えー、そうですね。', 'ja')).toBe(3);
    // あの = đại từ chỉ định, まあまあ = "tạm được", あまあま = "ngọt lịm" – không phải từ đệm
    expect(countFillers('あの人は先生です。映画はまあまあでした。このケーキはあまあまです。', 'ja')).toBe(0);
    expect(countFillers('えーっと、ええ、そうです。', 'ja')).toBe(1);
  });

  it('zh: 嗯/呃 luôn tính (chuỗi lặp một lần); 那个/就是/然后 chỉ khi lặp liền nhau hoặc kéo dài bằng dấu lửng', () => {
    expect(countFillers('嗯，我想买一本书。呃呃，那个那个，我不知道。', 'zh')).toBe(3);
    expect(countFillers('就是，就是我觉得很好。然后然后我们去吃饭。', 'zh')).toBe(2);
    expect(countFillers('那个…我想想。然后...我们走吧。', 'zh')).toBe(2);
    // Dùng bình thường một lần – không tính
    expect(countFillers('我喜欢那个人。然后我们去公园。他就是我的老师。', 'zh')).toBe(0);
    expect(countFillers('那个人和那个书', 'zh')).toBe(0);
  });

  it('ja/zh: tốc độ nói theo ký tự/phút (cpm), bỏ dấu câu; cụm Latin/số một đơn vị', () => {
    expect(speechRate('我想买一本书。', 3000, 'zh')).toEqual({ unit: 'cpm', value: 120 });
    expect(speechRate('雨が降っています。', 4000, 'ja')).toEqual({ unit: 'cpm', value: 120 });
    expect(speechRate('我买了3本书，OK！', 6000, 'zh')).toEqual({ unit: 'cpm', value: 70 });
    expect(speechRate('コーヒー', 2000, 'ja')).toEqual({ unit: 'cpm', value: 120 });
    expect(speechRate('我', 0, 'zh')).toEqual({ unit: 'cpm', value: 0 });
    // Hàm cũ giữ nguyên cho tiếng Anh
    expect(speechRateWpm('one two three four five six', 3000)).toBe(speechRate('one two three four five six', 3000, 'en').value);
  });
});
