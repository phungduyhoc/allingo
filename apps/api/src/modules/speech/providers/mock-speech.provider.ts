import { createHash } from 'node:crypto';
import { isCjk, spokenUnits } from '@allingo/schemas';
import { silenceMp3, type FfmpegConfig } from '../media/ffmpeg.js';
import { countWords, normalizeScript, type AudioInput, type PronunciationAssessment, type SpeechProvider, type SynthesisResult, type TranscriptionResult, type TranscriptSegment } from '../speech-provider.js';

/** Thời lượng giả lập mỗi từ (ms) */
export const MOCK_MS_PER_WORD = 350;

/** Đọc thời lượng từ header WAV (RIFF/fmt/data) nếu có – không cần ffprobe */
/**
 * Đợt 1 (S194): cắt WAV PCM (chưa qua ffmpeg – dev/test không có ffmpeg) còn `maxMs` đầu; không phải WAV → trả nguyên tệp.
 */
export function truncateWav(buf: Buffer, maxMs: number): Buffer {
  if (buf.length < 44 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return buf;
  let off = 12;
  let byteRate = 0;
  let blockAlign = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ' && off + 16 <= buf.length) {
      byteRate = buf.readUInt32LE(off + 16);
      blockAlign = Math.max(1, buf.readUInt16LE(off + 20));
    }
    if (id === 'data') {
      const dataSize = Math.min(size, buf.length - off - 8);
      if (byteRate <= 0) return buf;
      const keep = Math.min(dataSize, Math.floor((byteRate * maxMs) / 1000 / blockAlign) * blockAlign);
      if (keep >= dataSize) return buf;
      const out = Buffer.from(buf.subarray(0, off + 8 + keep));
      out.writeUInt32LE(keep, off + 4);
      out.writeUInt32LE(out.length - 8, 4);
      return out;
    }
    off += 8 + size + (size % 2);
  }
  return buf;
}

export function wavDurationMs(buf: Buffer): number | null {
  if (buf.length < 44 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return null;
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ' && off + 16 <= buf.length) byteRate = buf.readUInt32LE(off + 16);
    if (id === 'data') {
      const dataSize = Math.min(size, buf.length - off - 8);
      return byteRate > 0 ? Math.round((dataSize / byteRate) * 1000) : null;
    }
    off += 8 + size + (size % 2);
  }
  return null;
}

/** Số giả ngẫu nhiên xác định trong [min, max] từ hash + nhãn */
function det(hash: Buffer, label: string, min: number, max: number): number {
  const h = createHash('sha256').update(hash).update(label).digest();
  const r = h.readUInt32BE(0) / 0xffffffff;
  return Math.round((min + r * (max - min)) * 10) / 10;
}

/**
 * Mock cho dev/test (không gọi mạng): TTS = MP3 im lặng 48 kbps mono dài ≈ số từ × 350 ms (ffmpeg anullsrc);
 * Pronunciation Assessment = số liệu XÁC ĐỊNH theo hash(audio, reference) – chỉ để kiểm chứng luồng, không phản ánh phát âm thật.
 */
export class MockSpeechProvider implements SpeechProvider {
  readonly name = 'mock' as const;
  synthesizeCalls = 0;

  constructor(private readonly ffmpeg: FfmpegConfig) {}

  async synthesize(text: string, _voice: string, _locale: string): Promise<SynthesisResult> {
    this.synthesizeCalls++;
    const durationMs = Math.max(1, countWords(text)) * MOCK_MS_PER_WORD;
    const audio = await silenceMp3(this.ffmpeg, durationMs);
    return { audio, durationMs, mime: 'audio/mpeg' };
  }

  /**
   * D8: văn bản tiếng Nhật/Trung → mỗi chữ một "từ" (như Azure tách theo chữ/cụm); zh-CN: âm vị = âm tiết pinyin có số thanh
   * ("mai 3") theo bảng nhỏ MOCK_PINYIN (chữ ngoài bảng → không có âm vị); ja-JP: không có âm vị (Azure trả tên âm vị rỗng – bị
   * bỏ khi phân tích). Prosody chỉ có với tiếng Anh (Azure chỉ bật prosody cho en-US – CJK null).
   */
  async assessPronunciation(audio: AudioInput, referenceText: string, locale: string): Promise<PronunciationAssessment> {
    const ref = normalizeScript(referenceText);
    const hash = createHash('sha256').update(audio.data).update('\u0000').update(ref).digest();
    const accuracy = det(hash, 'accuracy', 55, 98);
    const fluency = det(hash, 'fluency', 50, 98);
    const prosody = locale.startsWith('ja') || locale.startsWith('zh') ? null : det(hash, 'prosody', 45, 95);
    const completeness = det(hash, 'completeness', 70, 100);
    const cjk = isCjk(ref);
    const words = (cjk ? spokenUnits(ref) : ref.split(/\s+/).filter(Boolean)).map((w, i) => {
      const acc = det(hash, `w${i}`, Math.max(0, accuracy - 25), Math.min(100, accuracy + 10));
      const word = cjk ? w : w.replace(/[^\p{L}\p{N}'-]/gu, '');
      // C6: "âm vị" giả = nhóm nguyên âm/phụ âm của chữ viết (chỉ để kiểm luồng hiển thị theo âm vị)
      const parts = cjk ? (locale.startsWith('zh') && MOCK_PINYIN.has(word) ? [MOCK_PINYIN.get(word)!] : []) : (word.toLowerCase().match(/[aeiouy]+|[^aeiouy'-]+/g) ?? []);
      const phonemes = parts.map((p, j) => ({ phoneme: p, accuracy: det(hash, `w${i}p${j}`, Math.max(0, acc - 20), Math.min(100, acc + 10)) }));
      return { word, accuracy: acc, errorType: acc < 60 ? 'Mispronunciation' : 'None', offsetMs: i * MOCK_MS_PER_WORD, durationMs: MOCK_MS_PER_WORD, phonemes };
    });
    const pronScore = Math.round((prosody === null ? 0.6 * accuracy + 0.2 * fluency + 0.2 * completeness : 0.4 * accuracy + 0.2 * fluency + 0.2 * prosody + 0.2 * completeness) * 10) / 10;
    return { provider: 'mock', accuracy, fluency, prosody, completeness, pronScore, recognizedText: ref, words, durationMs: wavDurationMs(audio.data) };
  }

  /**
   * C5 – STT giả: chọn XÁC ĐỊNH một bài nói mẫu (tự biên soạn, có lỗi ngữ pháp + từ đệm để luồng chấm/tô lỗi chạy được) theo
   * hash(audio) trong bộ bài của locale (D8: ja-JP, zh-CN; còn lại tiếng Anh); mốc thời gian 350 ms/từ (CJK: /chữ). Không nhận dạng giọng nói thật.
   */
  async transcribe(audio: AudioInput, locale: string): Promise<TranscriptionResult> {
    const hash = createHash('sha256').update(audio.data).digest();
    const pool = MOCK_TRANSCRIPTS_BY_LOCALE[locale] ?? MOCK_TRANSCRIPTS;
    const text = pool[hash.readUInt32BE(0) % pool.length]!;
    const segments: TranscriptSegment[] = [];
    let cursor = 0;
    for (const sentence of (isCjk(text) ? text.match(/[^。！？]+[。！？]?/g) : text.match(/[^.!?]+[.!?]?/g)) ?? [text]) {
      const s = sentence.trim();
      if (!s) continue;
      const dur = Math.max(1, countWords(s)) * MOCK_MS_PER_WORD;
      segments.push({ start_ms: cursor, end_ms: cursor + dur, text: s, confidence: 0.9 });
      cursor += dur + 300;
    }
    return { provider: 'mock', text, confidence: det(hash, 'stt', 0.75, 0.97), segments, durationMs: wavDurationMs(audio.data) ?? cursor };
  }
}

/** Bài nói mẫu của STT giả (tự biên soạn) – mỗi bài có ≥ 1 lỗi ngữ pháp ("people is", "have" ngôi 3, "travel") và từ đệm */
export const MOCK_TRANSCRIPTS: readonly string[] = [
  'Well, I think my hometown is a quiet place. People is very friendly and, um, there are many green parks where families go at the weekend. I really enjoy walking there in the evening.',
  'In my opinion, working from home have many benefits. For example, you save time on commuting and, uh, you can focus more on your tasks. However, some people feel lonely without their colleagues.',
  'I would like to talk about a book that I read last year. It was a story about a young woman who travel to many countries to find her family. I liked it because, um, the ending was very surprising.',
];

/**
 * D8: bài nói mẫu tiếng Nhật/Trung của STT giả (tự biên soạn – câu trả lời thường ngày của người học), mỗi bài một từ đệm và một
 * lỗi ngữ pháp nhỏ – ja: 大きいな公園 (đúng: 大きい/大きな), 会社を行きます (に), 多いでした (多かったです); zh: 都很热情的 (thừa 的),
 * 学习汉语两个小时 (bổ ngữ thời lượng đặt sai), 再去一次北京了 (thừa 了 với việc tương lai).
 */
export const MOCK_TRANSCRIPTS_BY_LOCALE: Readonly<Record<string, readonly string[]>> = {
  'ja-JP': [
    'えーと、私の町は静かな所です。駅の近くに大きいな公園があって、週末はよく家族と散歩します。町の人はとても親切です。',
    '私は毎朝七時に起きます。あの、朝ご飯を食べてから、電車で会社を行きます。夜は日本語の勉強をしています。',
    '去年、友達と京都へ旅行しました。うーん、お寺がとてもきれいでしたが、人が多いでした。また行きたいです。',
  ],
  'zh-CN': [
    '嗯，我的家乡是一个很安静的地方。那里有很多公园，周末我常常跟家人去散步。我觉得人们都很热情的。',
    '我每天早上七点起床。吃早饭以后，我坐地铁去公司上班。呃，晚上我学习汉语两个小时。',
    '去年我和朋友去了北京旅游。那个那个，长城非常漂亮，可是人太多了。我想明年再去一次北京了。',
  ],
};

/** D8: bảng pinyin (thanh gốc, 5 = thanh nhẹ) cho chữ thường gặp – âm vị giả của mock zh-CN dạng Azure ("mai 3") */
const MOCK_PINYIN: ReadonlyMap<string, string> = new Map(
  (
    '我wo3 你ni3 他ta1 她ta1 们men5 的de5 是shi4 一yi1 个ge4 很hen3 好hao3 想xiang3 买mai3 卖mai4 本ben3 书shu1 不bu4 了le5 在zai4 有you3 ' +
    '去qu4 来lai2 人ren2 大da4 小xiao3 中zhong1 国guo2 天tian1 今jin1 明ming2 年nian2 上shang4 下xia4 早zao3 晚wan3 吃chi1 饭fan4 喝he1 水shui3 ' +
    '茶cha2 学xue2 习xi2 汉han4 语yu3 说shuo1 话hua4 朋peng2 友you3 家jia1 乡xiang1 安an1 静jing4 地di4 方fang1 那na4 里li3 多duo1 公gong1 园yuan2 ' +
    '周zhou1 末mo4 常chang2 跟gen1 散san4 步bu4 觉jue2 得de2 都dou1 热re4 情qing2 每mei3 七qi1 点dian3 起qi3 床chuang2 以yi3 后hou4 坐zuo4 铁tie3 ' +
    '司si1 班ban1 两liang3 时shi2 和he2 北bei3 京jing1 旅lv3 游you2 长chang2 城cheng2 非fei1 漂piao4 亮liang4 可ke3 太tai4 再zai4 次ci4 看kan4 这zhe4 ' +
    '么me5 什shen2 会hui4 要yao4 做zuo4 工gong1 作zuo4 喜xi3 欢huan1 听ting1 音yin1 乐yue4 爱ai4 生sheng1 老lao3 师shi1 同tong2 校xiao4 呃e4'
  )
    .split(' ')
    .map((s) => [s[0]!, `${s.slice(1, -1)} ${s.at(-1)}`] as const),
);
