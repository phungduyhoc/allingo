import { createHash } from 'node:crypto';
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

  async assessPronunciation(audio: AudioInput, referenceText: string, _locale: string): Promise<PronunciationAssessment> {
    const ref = normalizeScript(referenceText);
    const hash = createHash('sha256').update(audio.data).update('\u0000').update(ref).digest();
    const accuracy = det(hash, 'accuracy', 55, 98);
    const fluency = det(hash, 'fluency', 50, 98);
    const prosody = det(hash, 'prosody', 45, 95);
    const completeness = det(hash, 'completeness', 70, 100);
    const words = ref
      .split(/\s+/)
      .filter(Boolean)
      .map((w, i) => {
        const acc = det(hash, `w${i}`, Math.max(0, accuracy - 25), Math.min(100, accuracy + 10));
        const word = w.replace(/[^\p{L}\p{N}'-]/gu, '');
        // C6: "âm vị" giả = nhóm nguyên âm/phụ âm của chữ viết (chỉ để kiểm luồng hiển thị theo âm vị)
        const phonemes = (word.toLowerCase().match(/[aeiouy]+|[^aeiouy'-]+/g) ?? []).map((p, j) => ({ phoneme: p, accuracy: det(hash, `w${i}p${j}`, Math.max(0, acc - 20), Math.min(100, acc + 10)) }));
        return { word, accuracy: acc, errorType: acc < 60 ? 'Mispronunciation' : 'None', offsetMs: i * MOCK_MS_PER_WORD, durationMs: MOCK_MS_PER_WORD, phonemes };
      });
    const pronScore = Math.round((0.4 * accuracy + 0.2 * fluency + 0.2 * prosody + 0.2 * completeness) * 10) / 10;
    return { provider: 'mock', accuracy, fluency, prosody, completeness, pronScore, recognizedText: ref, words, durationMs: wavDurationMs(audio.data) };
  }

  /**
   * C5 – STT giả: chọn XÁC ĐỊNH một bài nói mẫu (tự biên soạn, có lỗi ngữ pháp + từ đệm để luồng chấm/tô lỗi chạy được) theo
   * hash(audio); mốc thời gian 350 ms/từ. Không nhận dạng giọng nói thật.
   */
  async transcribe(audio: AudioInput, _locale: string): Promise<TranscriptionResult> {
    const hash = createHash('sha256').update(audio.data).digest();
    const text = MOCK_TRANSCRIPTS[hash.readUInt32BE(0) % MOCK_TRANSCRIPTS.length]!;
    const segments: TranscriptSegment[] = [];
    let cursor = 0;
    for (const sentence of text.match(/[^.!?]+[.!?]?/g) ?? [text]) {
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
