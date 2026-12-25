import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_OUTPUT_SCHEMAS, joinSpoken, SPEAKING_TASKS, unitCount } from '@allingo/schemas';
import { buildMock } from '../../src/modules/ai-gateway/providers/mock.provider.js';
import {
  normalizeToeicSpeaking,
  paSummary,
  pronunciationRow,
  speakingVariables,
  speechLangOf,
  toPronunciationDto,
  type SpeechFacts,
} from '../../src/modules/grading/speaking/speaking-result.js';
import { transcriptText } from '../../src/modules/grading/submissions.service.js';
import {
  AzureSpeechProvider,
  MOCK_TRANSCRIPTS,
  MOCK_TRANSCRIPTS_BY_LOCALE,
  MockSpeechProvider,
  parseAssessmentResponse,
  parsePinyinPhoneme,
  pronunciationAssessmentHeader,
  referenceCoverage,
  toneIssues,
  toneScores,
  type FetchLike,
  type PronunciationWord,
} from '../../src/modules/speech/index.js';

/** Fixture rút gọn của spike Azure thật (29e78ce): mỗi ca có `pa_current` (header cũ, có prosody) và `pa_no_prosody_sapi` */
interface SpikeWord {
  word: string;
  acc: number;
  err: string;
  phonemes: Array<[string, number]>;
}
interface SpikeFixture {
  locale: string;
  reference: string;
  cases: Record<
    string,
    {
      pa_current: {
        display: string;
        scores: { acc: number; flu: number; comp: number; pron: number; pros: number | null };
        words: SpikeWord[];
      };
    }
  >;
}
const fixture = (lang: 'zh' | 'ja') =>
  JSON.parse(readFileSync(new URL(`../fixtures/azure-pa-${lang}.json`, import.meta.url), 'utf8')) as SpikeFixture;
const ZH = fixture('zh');
const JA = fixture('ja');

/** Dựng lại phản hồi REST Azure (dạng điểm lồng) từ fixture rồi phân tích như provider thật – tên âm vị rỗng (ja) bị bỏ */
function wordsOf(f: SpikeFixture, caseId: string): PronunciationWord[] {
  const c = f.cases[caseId]!.pa_current;
  return parseAssessmentResponse({
    RecognitionStatus: 'Success',
    NBest: [
      {
        Display: c.display,
        PronunciationAssessment: {
          AccuracyScore: c.scores.acc,
          FluencyScore: c.scores.flu,
          CompletenessScore: c.scores.comp,
          PronScore: c.scores.pron,
        },
        Words: c.words.map((w) => ({
          Word: w.word,
          PronunciationAssessment: { AccuracyScore: w.acc, ErrorType: w.err },
          Phonemes: w.phonemes.map(([p, a]) => ({ Phoneme: p, PronunciationAssessment: { AccuracyScore: a } })),
        })),
      },
    ],
  }).words;
}

describe('D8 – header Pronunciation-Assessment theo locale', () => {
  const decode = (h: string) => JSON.parse(Buffer.from(h, 'base64').toString('utf8')) as Record<string, unknown>;
  it('prosody chỉ bật cho en-US; các trường khác giữ nguyên', () => {
    const en = decode(pronunciationAssessmentHeader('Hi there', 'en-US'));
    const zh = decode(pronunciationAssessmentHeader('我想买一本书', 'zh-CN'));
    const ja = decode(pronunciationAssessmentHeader('雨が降っています', 'ja-JP'));
    expect(en).toMatchObject({
      ReferenceText: 'Hi there',
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      EnableMiscue: true,
      EnableProsodyAssessment: 'True',
    });
    for (const cfg of [zh, ja]) {
      expect(cfg).not.toHaveProperty('EnableProsodyAssessment');
      expect(cfg).toMatchObject({
        GradingSystem: 'HundredMark',
        Granularity: 'Phoneme',
        Dimension: 'Comprehensive',
        EnableMiscue: true,
      });
    }
    expect(zh.ReferenceText).toBe('我想买一本书');
    expect(decode(pronunciationAssessmentHeader('Hello', 'en-GB'))).not.toHaveProperty('EnableProsodyAssessment');
  });

  it('provider zh-CN: gửi locale + header không prosody; prosody luôn null kể cả khi dịch vụ vẫn trả', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const c = ZH.cases.tone_only_mai4!.pa_current;
    const body = JSON.stringify({
      RecognitionStatus: 'Success',
      NBest: [
        {
          Display: c.display,
          PronunciationAssessment: {
            AccuracyScore: c.scores.acc,
            FluencyScore: c.scores.flu,
            CompletenessScore: c.scores.comp,
            PronScore: c.scores.pron,
            ProsodyScore: 62.7,
          },
          Words: [],
        },
      ],
    });
    const fetch: FetchLike = async (url, init) => {
      calls.push({ url, headers: init.headers });
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0), text: async () => body };
    };
    const p = new AzureSpeechProvider({ key: 'k', region: 'southeastasia', fetch });
    const r = await p.assessPronunciation(
      { data: Buffer.from('RIFF....WAVE'), mime: 'audio/wav' },
      ZH.reference,
      'zh-CN',
    );
    expect(calls[0]!.url).toContain('language=zh-CN');
    expect(
      JSON.parse(Buffer.from(calls[0]!.headers['Pronunciation-Assessment']!, 'base64').toString('utf8')),
    ).not.toHaveProperty('EnableProsodyAssessment');
    expect(r).toMatchObject({ accuracy: 91, prosody: null, pronScore: 83.3 });
  });
});

describe('D8 – thanh điệu zh-CN từ fixture Azure', () => {
  it('âm vị pinyin có số thanh → âm tiết + thanh (5/0 = thanh nhẹ); không khớp → null', () => {
    expect(parsePinyinPhoneme('mai 3')).toEqual({ syllable: 'mai', tone: 3 });
    expect(parsePinyinPhoneme('de 5')).toEqual({ syllable: 'de', tone: 5 });
    expect(parsePinyinPhoneme('ma 0')).toEqual({ syllable: 'ma', tone: 5 });
    expect(parsePinyinPhoneme('LV 4')).toEqual({ syllable: 'lv', tone: 4 });
    expect(parsePinyinPhoneme('th')).toBeNull();
    expect(parsePinyinPhoneme('')).toBeNull();
  });

  it('đọc đúng: 6 âm tiết đúng thanh theo văn bản mẫu, detected null, không lỗi thanh', () => {
    const words = wordsOf(ZH, 'correct');
    expect(toneScores(words, 'zh-CN')).toEqual([
      { syllable: 'wo', expected: 3, detected: null, score: 100 },
      { syllable: 'xiang', expected: 3, detected: null, score: 100 },
      { syllable: 'mai', expected: 3, detected: null, score: 100 },
      { syllable: 'yi', expected: 4, detected: null, score: 84 },
      { syllable: 'ben', expected: 3, detected: null, score: 100 },
      { syllable: 'shu', expected: 1, detected: null, score: 94 },
    ]);
    expect(toneIssues(words, 'zh-CN')).toEqual([]);
  });

  it('đọc 卖 thay 买 (chỉ khác thanh): đúng một lỗi thanh mai/3/68 ở từ 买', () => {
    expect(toneIssues(wordsOf(ZH, 'tone_only_mai4'), 'zh-CN')).toEqual([
      { word: '买', syllable: 'mai', expected: 3, score: 68 },
    ]);
  });

  it('bỏ chữ / khác âm tiết (Omission): âm tiết kề bên tụt điểm không bị coi là lỗi thanh', () => {
    const omission = wordsOf(ZH, 'omission');
    expect(omission.find((w) => w.word === '一本')!.errorType).toBe('Omission');
    expect(toneScores(omission, 'zh-CN')!.find((t) => t.syllable === 'shu')).toMatchObject({ score: 69 });
    expect(toneIssues(omission, 'zh-CN')).toEqual([]);
    expect(toneIssues(wordsOf(ZH, 'other_syllable'), 'zh-CN')).toEqual([]);
    expect(toneIssues(wordsOf(ZH, 'tone_only_mai2_phoneme'), 'zh-CN')).toEqual([]);
    // Từ chèn thêm (Insertion) cũng loại chính nó và từ kề bên
    const inserted: PronunciationWord[] = [
      {
        word: '我',
        accuracy: 60,
        errorType: 'None',
        offsetMs: null,
        durationMs: null,
        phonemes: [{ phoneme: 'wo 3', accuracy: 60 }],
      },
      {
        word: '嗯',
        accuracy: 40,
        errorType: 'Insertion',
        offsetMs: null,
        durationMs: null,
        phonemes: [{ phoneme: 'en 5', accuracy: 40 }],
      },
      {
        word: '想',
        accuracy: 70,
        errorType: 'None',
        offsetMs: null,
        durationMs: null,
        phonemes: [{ phoneme: 'xiang 3', accuracy: 70 }],
      },
      {
        word: '买',
        accuracy: 70,
        errorType: 'None',
        offsetMs: null,
        durationMs: null,
        phonemes: [{ phoneme: 'mai 3', accuracy: 70 }],
      },
    ];
    expect(toneIssues(inserted, 'zh-CN')).toEqual([{ word: '买', syllable: 'mai', expected: 3, score: 70 }]);
  });

  it('ja-JP: tên âm vị rỗng (bị bỏ khi phân tích), không có dữ liệu thanh → null; en-US → null', () => {
    for (const id of Object.keys(JA.cases)) {
      const words = wordsOf(JA, id);
      expect(words.every((w) => (w.phonemes ?? []).length === 0)).toBe(true);
      expect(toneScores(words, 'ja-JP')).toBeNull();
      expect(toneIssues(words, 'ja-JP')).toBeNull();
    }
    expect(toneScores(wordsOf(ZH, 'correct'), 'en-US')).toBeNull();
    expect(toneScores(wordsOf(ZH, 'correct'), undefined)).toBeNull();
  });
});

const zhFacts = (caseId: string, over: Partial<SpeechFacts> = {}): SpeechFacts => {
  const c = ZH.cases[caseId]!.pa_current;
  return {
    durationMs: 3000,
    transcript: c.display,
    sttConfidence: null,
    provider: 'azure',
    locale: 'zh-CN',
    // Fixture spike = đọc theo câu mẫu 我想买一本书 (A440: chỉ báo thanh khi có văn bản mẫu)
    scripted: true,
    assessment: {
      accuracy: c.scores.acc,
      fluency: c.scores.flu,
      prosody: null,
      completeness: c.scores.comp,
      pronScore: c.scores.pron,
      words: wordsOf(ZH, caseId),
    },
    ...over,
  };
};

describe('D8 – lưu/trả thanh điệu và pa_summary.tone_issues', () => {
  it('A440: nói tự do (không văn bản mẫu) → không tones, không tone_issues dù âm tiết điểm thấp', () => {
    const facts = zhFacts('tone_only_mai4', { scripted: false });
    expect(pronunciationRow(facts)!.tones).toBeNull();
    expect(paSummary(facts, null)).not.toHaveProperty('tone_issues');
  });

  it('zh-CN: hàng pronunciation_scores có tones, DTO trả lại; pa_summary có tone_issues gọn', () => {
    const facts = zhFacts('tone_only_mai4');
    const row = pronunciationRow(facts)!;
    expect(row.tones).toHaveLength(6);
    expect(row.tones![2]).toEqual({ syllable: 'mai', expected: 3, detected: null, score: 68 });
    const dto = toPronunciationDto({ ...row, prosody: null }, facts.transcript, null);
    expect(dto.tones).toEqual(row.tones);
    expect(dto.pitch_contour).toBeNull();
    expect(paSummary(facts, null)).toMatchObject({
      prosody: null,
      tone_issues: [{ word: '买', syllable: 'mai', expected_tone: 3, score: 68 }],
    });
    expect(paSummary(zhFacts('correct'), null).tone_issues).toEqual([]);
  });

  it('ngôn ngữ khác: tones null, pa_summary giữ nguyên các trường cũ (không có tone_issues)', () => {
    const en: SpeechFacts = {
      durationMs: 2000,
      transcript: 'Good morning.',
      sttConfidence: 0.9,
      provider: 'mock',
      assessment: {
        accuracy: 80,
        fluency: 80,
        prosody: 70,
        completeness: 100,
        pronScore: 80,
        words: [
          {
            word: 'Good',
            accuracy: 90,
            errorType: 'None',
            offsetMs: 0,
            durationMs: 300,
            phonemes: [{ phoneme: 'g', accuracy: 90 }],
          },
        ],
      },
    };
    expect(pronunciationRow(en)!.tones).toBeNull();
    expect(Object.keys(paSummary(en, 6))).toEqual([
      'accuracy',
      'fluency',
      'prosody',
      'completeness',
      'top_mispronounced',
      'given_pronunciation_band',
    ]);
    expect(pronunciationRow({ ...en, locale: 'ja-JP' })!.tones).toBeNull();
    // Hàng cũ (trước D8) không có cột tones → null
    expect(
      toPronunciationDto(
        {
          accuracy: '80',
          fluency: '80',
          prosody: '70',
          completeness: '100',
          overall: '80',
          words: [],
          provider: 'mock',
        },
        'x',
        6,
      ).tones,
    ).toBeNull();
  });

  it('biến prompt: ngôn ngữ theo locale – zh/ja tốc độ chữ/phút + từ đệm theo ngôn ngữ; word_count theo chữ', () => {
    expect([speechLangOf('zh-CN'), speechLangOf('ja-JP'), speechLangOf('en-GB'), speechLangOf(undefined)]).toEqual([
      'zh',
      'ja',
      'en',
      'en',
    ]);
    const transcript = MOCK_TRANSCRIPTS_BY_LOCALE['zh-CN']![2]!;
    const v = speakingVariables(
      SPEAKING_TASKS.ielts_part1,
      { stem: 'Talk about a trip.' },
      zhFacts('correct', { transcript, durationMs: 15_000 }),
      { targetBand: null, pronunciationBand: null },
    );
    expect(v).not.toHaveProperty('speech_rate_wpm');
    expect(v.speech_rate_cpm).toBe(Math.round((unitCount(transcript) / 0.25) * 10) / 10);
    expect(v.filler_count).toBe(1); // 那个那个
    const out = AI_OUTPUT_SCHEMAS.grade_speaking_toeic.parse(
      buildMock(
        'grade_speaking_toeic',
        '<data>\nquestion_number: 11 | question_type: q11_express_opinion\n</data>\n<user_input>\n我想买一本书。\n</user_input>',
      ),
    );
    expect(normalizeToeicSpeaking(SPEAKING_TASKS.toeic_s_q11, out, zhFacts('correct')).feedback.word_count).toBe(6);
  });
});

describe('D8 – mock provider và phân tích CJK', () => {
  const p = new MockSpeechProvider({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', timeoutMs: 1000 });
  const audio = { data: Buffer.from('RIFF0000WAVEcjk-audio'), mime: 'audio/wav' };

  it('zh-CN: mỗi chữ một từ, âm vị pinyin có thanh, không prosody; ja-JP: không âm vị', async () => {
    const zh = await p.assessPronunciation(audio, '我想买一本书。', 'zh-CN');
    expect(zh.words.map((w) => w.word)).toEqual(['我', '想', '买', '一', '本', '书']);
    expect(zh.words.map((w) => w.phonemes![0]!.phoneme)).toEqual([
      'wo 3',
      'xiang 3',
      'mai 3',
      'yi 1',
      'ben 3',
      'shu 1',
    ]);
    expect(zh.prosody).toBeNull();
    expect(zh.pronScore).toBe(Math.round((0.6 * zh.accuracy + 0.2 * zh.fluency + 0.2 * zh.completeness) * 10) / 10);
    expect(toneScores(zh.words, 'zh-CN')).toHaveLength(6);
    // Chữ ngoài bảng pinyin → không có âm vị (không lỗi)
    expect((await p.assessPronunciation(audio, '龘', 'zh-CN')).words[0]!.phonemes).toEqual([]);
    const ja = await p.assessPronunciation(audio, '雨が降っています。', 'ja-JP');
    expect(ja.words.map((w) => w.word)).toEqual(['雨', 'が', '降', 'っ', 'て', 'い', 'ま', 'す']);
    expect(ja.words.every((w) => w.phonemes!.length === 0)).toBe(true);
    expect(ja.prosody).toBeNull();
    // Tiếng Anh không đổi
    const en = await p.assessPronunciation(audio, 'Good morning team', 'en-US');
    expect(en.words.map((w) => w.word)).toEqual(['Good', 'morning', 'team']);
    expect(en.prosody).not.toBeNull();
  });

  it('STT giả theo locale: bài ja-JP/zh-CN tự biên soạn, tách câu theo 。！？, ghép lại không khoảng trắng', async () => {
    for (const locale of ['ja-JP', 'zh-CN']) {
      const pool = MOCK_TRANSCRIPTS_BY_LOCALE[locale]!;
      expect(pool).toHaveLength(3);
      const t = await p.transcribe(audio, locale);
      expect(pool).toContain(t.text);
      expect(t.segments.length).toBeGreaterThan(1);
      expect(t.segments.every((s) => /[。！？]$/.test(s.text))).toBe(true);
      expect(joinSpoken(t.segments.map((s) => s.text))).toBe(t.text);
      expect(transcriptText(t.segments)).toBe(t.text);
    }
    expect(MOCK_TRANSCRIPTS).toContain((await p.transcribe(audio, 'en-GB')).text);
    expect(transcriptText([{ text: 'Hello there.' }, { text: 'How are you?' }])).toBe('Hello there. How are you?');
  });

  it('độ phủ văn bản mẫu CJK theo chữ (katakana ≡ hiragana); tiếng Anh như trước', () => {
    expect(referenceCoverage('我想买一本书', '我想买书')).toBe(66.7);
    expect(referenceCoverage('コーヒーを飲みます', 'こーひーを飲みます')).toBe(100);
    expect(referenceCoverage('the cat sat on the mat', 'the cat sat on a mat')).toBe(83.3);
  });
});
