import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { isCjk, joinSpoken, kataToHira, spokenUnits } from '@allingo/schemas';
import { ENV, type Env } from '../../config/env.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { MediaToolError, probeMedia, sniffMedia, splitWav, toAssessmentWav } from './media/ffmpeg.js';
import { ffmpegConfigFromEnv } from './media/media-processor.service.js';
import { truncateWav, wavDurationMs } from './providers/mock-speech.provider.js';
import { SPEECH_PROVIDER, SpeechProviderError, type PronunciationWord, type SpeechProvider, type SpeechProviderName, type TranscriptSegment } from './speech-provider.js';

/** Độ dài tối đa mỗi đoạn gửi REST short-audio (Azure ≤ 30 s khi đánh giá phát âm – chừa biên) */
export const ANALYSIS_CHUNK_SEC = 28;

export interface SpeechAnalysis {
  provider: SpeechProviderName;
  /** Thời lượng ghi âm ĐÃ phân tích, đo bằng ffprobe (null khi không đo được – chỉ mock không ffmpeg) */
  durationMs: number | null;
  /** Đợt 1 (S194): ghi âm gốc dài hơn `maxMs` – phần thừa không được chấm */
  truncated: boolean;
  transcript: { text: string; confidence: number | null; segments: TranscriptSegment[] };
  /** null khi không nhận dạng được lời nói (im lặng, sai ngôn ngữ) */
  assessment: { accuracy: number; fluency: number; prosody: number | null; completeness: number; pronScore: number; words: PronunciationWord[] } | null;
  /** true: có văn bản mẫu (đọc to, shadowing); false: nói tự do – đánh giá phát âm so với chính lời nhận dạng (unscripted) */
  scripted: boolean;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** Token so khớp độ phủ: tiếng Anh theo từ (như trước D8); văn bản mẫu có chữ Hán/kana → mỗi chữ một token, katakana → hiragana (D8) */
const tokens = (s: string, cjk: boolean): string[] => {
  const t = s.toLowerCase().normalize('NFKC');
  return cjk ? spokenUnits(kataToHira(t)) : (t.match(/[\p{L}\p{N}']+/gu) ?? []);
};

/** Tỷ lệ (0–100) từ (tiếng Nhật/Trung: chữ) của văn bản mẫu xuất hiện trong lời nhận dạng (đa tập) – completeness khi bài đọc to dài > 1 đoạn */
export function referenceCoverage(reference: string, recognized: string): number {
  const cjk = isCjk(reference);
  const ref = tokens(reference, cjk);
  if (ref.length === 0) return 0;
  const pool = new Map<string, number>();
  for (const t of tokens(recognized, cjk)) pool.set(t, (pool.get(t) ?? 0) + 1);
  let hit = 0;
  for (const t of ref) {
    const c = pool.get(t) ?? 0;
    if (c > 0) {
      hit++;
      pool.set(t, c - 1);
    }
  }
  return r1((hit / ref.length) * 100);
}

/**
 * C5/C6 – phân tích một ghi âm qua SpeechProvider (CLAUDE.md §5.2 – không gọi Azure trực tiếp từ module nghiệp vụ):
 * nhận dạng chữ ký tệp → WAV PCM 16 kHz mono (ffmpeg, `-protocol_whitelist file`) → đo thời lượng → cắt đoạn ≤ 28 s →
 * mỗi đoạn: có văn bản mẫu và chỉ một đoạn → đánh giá phát âm theo mẫu; còn lại STT rồi đánh giá theo lời nhận dạng (unscripted)
 * → gộp điểm theo thời lượng đoạn, cộng dồn mốc thời gian từ/đoạn. Không log nội dung lời nói (§9).
 */
@Injectable()
export class SpeechAnalysisService {
  private readonly logger = getLogger({ component: 'speech.analysis' });

  constructor(
    @Inject(SPEECH_PROVIDER) private readonly provider: SpeechProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get providerName(): SpeechProviderName {
    return this.provider.name;
  }

  /**
   * Đợt 1 (S194): `maxMs` → chỉ phân tích `maxMs` đầu của ghi âm (thời gian nói của câu + dung sai); `durationMs` trả về là thời
   * lượng ĐÃ phân tích, `truncated` = ghi âm gốc dài hơn.
   */
  async analyze(input: { data: Buffer; mime: string; locale: string; referenceText: string | null; maxMs?: number | null }): Promise<SpeechAnalysis> {
    const cfg = ffmpegConfigFromEnv(this.env);
    const sniff = sniffMedia(input.data.subarray(0, 64));
    if (!sniff || !['wav', 'ogg', 'webm', 'mp3', 'mp4'].includes(sniff.container)) throw new SpeechProviderError('unsupported_input', 'Recording is not a supported audio file');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'allingo-speech-'));
    try {
      const src = path.join(dir, `in.${sniff.container}`);
      await fs.writeFile(src, input.data);
      let chunks: Array<{ data: Buffer; mime: string; offsetMs: number; lengthMs: number | null }>;
      let durationMs: number | null;
      let originalMs: number | null = null;
      try {
        const wav = path.join(dir, 'norm.wav');
        if (input.maxMs) {
          // Đo bản gốc để biết có cắt hay không (cờ truncated)
          const full = path.join(dir, 'full.wav');
          await toAssessmentWav(cfg, src, sniff.demuxer, full);
          originalMs = (await probeMedia(cfg, full, 'wav')).durationMs ?? null;
          await toAssessmentWav(cfg, src, sniff.demuxer, wav, input.maxMs / 1000);
        } else {
          await toAssessmentWav(cfg, src, sniff.demuxer, wav);
        }
        durationMs = (await probeMedia(cfg, wav, 'wav')).durationMs ?? null;
        originalMs ??= durationMs;
        const parts = durationMs !== null && durationMs > ANALYSIS_CHUNK_SEC * 1000 ? await splitWav(cfg, wav, await fs.mkdtemp(path.join(dir, 'c-')), ANALYSIS_CHUNK_SEC) : [wav];
        chunks = await Promise.all(
          parts.map(async (p, i) => {
            const data = await fs.readFile(p);
            return { data, mime: 'audio/wav', offsetMs: i * ANALYSIS_CHUNK_SEC * 1000, lengthMs: wavDurationMs(data) };
          }),
        );
      } catch (err) {
        // Dev/test không có ffmpeg: provider mock không cần WAV chuẩn → dùng nguyên tệp; Azure bắt buộc chuyển đổi
        if (!(err instanceof MediaToolError) || this.provider.name !== 'mock') throw err;
        this.logger.warn({ err: err.message.slice(0, 200) }, 'ffmpeg unavailable – mock speech analysis on raw audio');
        originalMs = wavDurationMs(input.data);
        const raw = input.maxMs ? truncateWav(input.data, input.maxMs) : input.data;
        durationMs = wavDurationMs(raw);
        chunks = [{ data: raw, mime: input.mime, offsetMs: 0, lengthMs: durationMs }];
      }

      const scriptedSingle = !!input.referenceText && chunks.length === 1;
      const segments: TranscriptSegment[] = [];
      const words: PronunciationWord[] = [];
      const texts: string[] = [];
      const confidences: number[] = [];
      const scored: Array<{ weight: number; accuracy: number; fluency: number; prosody: number | null; completeness: number; pronScore: number }> = [];
      for (const c of chunks) {
        let reference = input.referenceText ?? '';
        if (!scriptedSingle) {
          const tr = await this.provider.transcribe({ data: c.data, mime: c.mime }, input.locale);
          if (tr.confidence !== null) confidences.push(tr.confidence);
          for (const s of tr.segments) segments.push({ ...s, start_ms: s.start_ms + c.offsetMs, end_ms: s.end_ms + c.offsetMs });
          if (!tr.text.trim()) continue;
          texts.push(tr.text.trim());
          reference = tr.text;
        }
        let pa;
        try {
          pa = await this.provider.assessPronunciation({ data: c.data, mime: c.mime }, reference, input.locale);
        } catch (err) {
          if (err instanceof SpeechProviderError && err.reason === 'no_match') continue;
          throw err;
        }
        if (scriptedSingle) {
          texts.push(pa.recognizedText);
          segments.push({ start_ms: 0, end_ms: pa.durationMs ?? c.lengthMs ?? 0, text: pa.recognizedText, confidence: null });
        }
        for (const w of pa.words) words.push({ ...w, offsetMs: w.offsetMs === null ? null : w.offsetMs + c.offsetMs });
        scored.push({ weight: Math.max(1, c.lengthMs ?? pa.durationMs ?? 1), accuracy: pa.accuracy, fluency: pa.fluency, prosody: pa.prosody, completeness: pa.completeness, pronScore: pa.pronScore });
      }

      // D8: tiếng Nhật/Trung ghép đoạn không chèn khoảng trắng (joinSpoken); tiếng Anh nối bằng khoảng trắng như trước
      const text = joinSpoken(texts).trim();
      let assessment: SpeechAnalysis['assessment'] = null;
      if (scored.length) {
        const total = scored.reduce((s, x) => s + x.weight, 0);
        const avg = (k: 'accuracy' | 'fluency' | 'completeness' | 'pronScore') => r1(scored.reduce((s, x) => s + x[k] * x.weight, 0) / total);
        const prosody = scored.every((x) => x.prosody !== null) ? r1(scored.reduce((s, x) => s + x.prosody! * x.weight, 0) / total) : null;
        // Đọc to dài nhiều đoạn: đoạn được chấm theo lời nhận dạng → completeness tính lại theo độ phủ văn bản mẫu
        const completeness = input.referenceText && !scriptedSingle ? referenceCoverage(input.referenceText, text) : avg('completeness');
        assessment = { accuracy: avg('accuracy'), fluency: avg('fluency'), prosody, completeness, pronScore: avg('pronScore'), words };
      }
      return {
        provider: this.provider.name,
        durationMs,
        truncated: originalMs !== null && durationMs !== null && originalMs - durationMs > 250,
        transcript: { text, confidence: confidences.length ? Math.round((confidences.reduce((a, b) => a + b, 0) / confidences.length) * 1000) / 1000 : null, segments },
        assessment,
        scripted: !!input.referenceText,
      };
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
}
