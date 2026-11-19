/**
 * D8 – Spike Azure Pronunciation Assessment cho zh-CN / ja-JP (S184, ADR-0054).
 * Mục tiêu: xem Azure trả gì cho tiếng Trung/Nhật (tên âm vị, âm vần có số thanh không, điểm tụt bao nhiêu khi CHỈ sai thanh
 * điệu / trọng âm cao độ, cờ prosody với locale ≠ en-US) để chọn cách báo lỗi thanh điệu (A/B/C trong kế hoạch D8).
 *
 * Audio tự sinh bằng Azure TTS (WAV 16 kHz – đưa thẳng vào STT, không cần ffmpeg); không lưu audio, chỉ lưu JSON rút gọn
 * vào apps/api/test/fixtures/azure-pa-{zh,ja}.json (fixture cho unit test bộ phân tích thanh điệu).
 *
 * Chạy: AZURE_SPEECH_KEY=… AZURE_SPEECH_REGION=… pnpm --filter @allingo/api poc:cjk
 * (khoá chỉ đọc từ biến môi trường, không in ra). Gói F0: 20 giao dịch/60 s → nghỉ giữa các lời gọi.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(here, '../../../apps/api/test/fixtures');
const KEY = process.env.AZURE_SPEECH_KEY ?? '';
const REGION = process.env.AZURE_SPEECH_REGION ?? '';
const GAP_MS = Number(process.env.POC_CJK_GAP_MS ?? 3500);

interface Case {
  id: string;
  note: string;
  /** Nội dung trong thẻ <voice> (SSML, có thể chứa <phoneme>) */
  ssml: string;
}
interface Spec {
  locale: 'zh-CN' | 'ja-JP';
  voice: string;
  reference: string;
  cases: Case[];
}

const SPECS: Spec[] = [
  {
    locale: 'zh-CN',
    voice: 'zh-CN-XiaoxiaoNeural',
    reference: '我想买一本书',
    cases: [
      { id: 'correct', note: 'đọc đúng 买 mǎi (thanh 3)', ssml: '我想买一本书' },
      { id: 'tone_only_mai4', note: 'đọc 卖 mài – cùng âm tiết, CHỈ khác thanh (4)', ssml: '我想卖一本书' },
      { id: 'tone_only_mai2_phoneme', note: 'SSML phoneme sapi "mai 2" cho 买 – chỉ khác thanh (2)', ssml: '我想<phoneme alphabet="sapi" ph="mai 2">买</phoneme>一本书' },
      { id: 'other_syllable', note: 'đọc 看 kàn thay 买 – khác âm tiết', ssml: '我想看一本书' },
      { id: 'omission', note: 'bỏ 一本', ssml: '我想买书' },
    ],
  },
  {
    locale: 'ja-JP',
    voice: 'ja-JP-NanamiNeural',
    reference: '雨が降っています',
    cases: [
      { id: 'correct', note: 'đọc đúng 雨 あめ (đầu cao)', ssml: '雨が降っています' },
      { id: 'mora_error', note: 'đọc あみ – sai mora', ssml: 'あみが降っています' },
      { id: 'pitch_only', note: 'đọc 飴 あめ – chỉ khác trọng âm cao độ', ssml: '飴が降っています' },
    ],
  },
];

/** Biến thể header Pronunciation-Assessment */
const VARIANTS: Array<{ id: string; cfg: Record<string, unknown> }> = [
  { id: 'current', cfg: { GradingSystem: 'HundredMark', Granularity: 'Phoneme', Dimension: 'Comprehensive', EnableMiscue: true, EnableProsodyAssessment: 'True' } },
  { id: 'no_prosody_sapi', cfg: { GradingSystem: 'HundredMark', Granularity: 'Phoneme', Dimension: 'Comprehensive', EnableMiscue: true, PhonemeAlphabet: 'SAPI' } },
];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function escapeXml(s: string): string {
  return s.replace(/&(?!amp;|lt;|gt;|quot;|apos;)/g, '&amp;');
}

async function tts(spec: Spec, c: Case): Promise<Buffer> {
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${spec.locale}"><voice name="${spec.voice}">${escapeXml(c.ssml)}</voice></speak>`;
  const res = await fetch(`https://${REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: { 'Ocp-Apim-Subscription-Key': KEY, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'riff-16khz-16bit-mono-pcm', 'User-Agent': 'allingo-poc' },
    body: ssml,
  });
  if (!res.ok) throw new Error(`TTS ${c.id}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

async function stt(locale: string, wav: Buffer, pa: Record<string, unknown> | null): Promise<{ status: number; body: unknown }> {
  const q = new URLSearchParams({ language: locale, format: 'detailed' });
  const headers: Record<string, string> = { 'Ocp-Apim-Subscription-Key': KEY, 'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000', Accept: 'application/json' };
  if (pa) headers['Pronunciation-Assessment'] = Buffer.from(JSON.stringify(pa), 'utf8').toString('base64');
  const res = await fetch(`https://${REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?${q.toString()}`, { method: 'POST', headers, body: wav });
  const text = await res.text();
  let body: unknown = text.slice(0, 300);
  try {
    body = JSON.parse(text);
  } catch {
    /* giữ chuỗi */
  }
  return { status: res.status, body };
}

type Scores = { AccuracyScore?: number; FluencyScore?: number; CompletenessScore?: number; PronScore?: number; ProsodyScore?: number; ErrorType?: string };
type Ph = Scores & { Phoneme?: string; PronunciationAssessment?: Scores };
type Sy = Scores & { Syllable?: string; Grapheme?: string; PronunciationAssessment?: Scores };
type W = Scores & { Word?: string; PronunciationAssessment?: Scores; Phonemes?: Ph[]; Syllables?: Sy[] };
type NBest = Scores & { Display?: string; Lexical?: string; PronunciationAssessment?: Scores; Words?: W[] };

/** Rút gọn NBest[0]: điểm tổng + từng từ (âm vị, âm tiết nếu có) */
function compact(body: unknown): unknown {
  const b = body as { RecognitionStatus?: string; DisplayText?: string; NBest?: NBest[] };
  const nb = b?.NBest?.[0];
  if (!nb) return body;
  const sc = (s: Scores | undefined) => (s ? { acc: s.AccuracyScore, flu: s.FluencyScore, comp: s.CompletenessScore, pron: s.PronScore, pros: s.ProsodyScore ?? null, err: s.ErrorType } : null);
  return {
    status: b.RecognitionStatus,
    display: b.DisplayText ?? nb.Display,
    lexical: nb.Lexical,
    scores: sc(nb.PronunciationAssessment ?? nb),
    words: (nb.Words ?? []).map((w) => ({
      word: w.Word,
      acc: (w.PronunciationAssessment ?? w).AccuracyScore,
      err: (w.PronunciationAssessment ?? w).ErrorType,
      phonemes: (w.Phonemes ?? []).map((p) => [p.Phoneme ?? '', (p.PronunciationAssessment ?? p).AccuracyScore]),
      syllables: (w.Syllables ?? []).map((s) => [s.Syllable ?? '', s.Grapheme ?? null, (s.PronunciationAssessment ?? s).AccuracyScore]),
    })),
  };
}

async function main(): Promise<void> {
  if (!KEY || !REGION) throw new Error('Cần AZURE_SPEECH_KEY và AZURE_SPEECH_REGION');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const spec of SPECS) {
    const out: Record<string, unknown> = { locale: spec.locale, voice: spec.voice, reference: spec.reference, generated_at: new Date().toISOString(), cases: {} };
    for (const c of spec.cases) {
      const entry: Record<string, unknown> = { note: c.note, ssml: c.ssml };
      try {
        const wav = await tts(spec, c);
        entry.audio_bytes = wav.length;
        await sleep(GAP_MS);
        const plain = await stt(spec.locale, wav, null);
        entry.stt = { http: plain.status, ...(compact(plain.body) as object) };
        for (const v of VARIANTS) {
          await sleep(GAP_MS);
          const r = await stt(spec.locale, wav, { ReferenceText: spec.reference, ...v.cfg });
          entry[`pa_${v.id}`] = { http: r.status, ...(r.status === 200 ? (compact(r.body) as object) : { body: r.body }) };
        }
      } catch (e) {
        entry.error = (e as Error).message;
      }
      (out.cases as Record<string, unknown>)[c.id] = entry;
      const pa = entry.pa_no_prosody_sapi as { scores?: { acc?: number; comp?: number }; words?: Array<{ word: string; acc: number; phonemes: Array<[string, number]> }> } | undefined;
      console.log(`${spec.locale} ${c.id}: acc=${pa?.scores?.acc ?? '-'} comp=${pa?.scores?.comp ?? '-'} | ${JSON.stringify((pa?.words ?? []).map((w) => [w.word, w.acc, w.phonemes.map((p) => p.join(':')).join(' ')])).slice(0, 400)}`);
      await sleep(GAP_MS);
    }
    const file = path.join(OUT_DIR, `azure-pa-${spec.locale.slice(0, 2)}.json`);
    fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
    console.log(`→ ${path.relative(process.cwd(), file)}`);
  }
}

main().catch((e: unknown) => {
  console.error((e as Error).message);
  process.exit(1);
});
