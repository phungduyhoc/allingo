/**
 * D8 – nguồn nội dung luyện nói JLPT (JLPT thật không có phần thi nói – chỉ luyện tập) và bộ shadowing tiếng Nhật / tiếng Trung.
 * Tự biên soạn (`source = 'human'`), chờ người bản ngữ duyệt (A360). Văn bản tiếng Nhật dùng ruby `{漢字|かな}` (question/ruby.ts)
 * cho MỌI từ có kanji; TTS/chấm phát âm dùng bản không ruby (rubyToPlain).
 */

export type JlptSpeakingTask = 'read_aloud' | 'self_intro' | 'situational' | 'retell';

export interface JlptSpeakingSource {
  /** Khoá seed duy nhất, vd `jlpt-n3-speak-read-01` */
  key: string;
  level: 'N3';
  task: JlptSpeakingTask;
  topic: string;
  title: { vi: string; en: string };
  /** Chỉ dẫn hiện cho người học (tiếng Nhật có ruby; ngắn) */
  instruction: string;
  /** read_aloud: đoạn cần đọc (2–4 câu, 60–120 chữ, có ruby) */
  reading_text?: string;
  /** self_intro: các ý cần nói (tiếng Nhật có ruby) */
  points?: string[];
  /** situational: tình huống (có ruby) + người nghe (上司, 友だち, 店員…) */
  situation?: string;
  listener?: string;
  /** retell: đoạn NGHE (bí mật trước khi nộp; TTS ja-JP) 80–160 chữ, có ruby */
  listen_text?: string;
  prep_sec: number;
  response_sec: number;
  /** Bài mẫu (tiếng Nhật tự nhiên cấp N3, có ruby) */
  model_answer: string;
  /** Hướng dẫn của tác giả (vi ≥ 40 ký tự, en ≥ 20) */
  explanation: { vi: string; en: string };
}

export interface CjkShadowingSentence {
  /** Câu gốc (chữ Hán/kana, không ruby) */
  text: string;
  /** ja: câu có ruby `{漢字|かな}`; zh: pinyin có dấu thanh của cả câu */
  reading: string;
  /** Nghĩa tiếng Việt */
  vi: string;
}

export interface CjkShadowingSet {
  key: string;
  program: 'jlpt' | 'hsk';
  language: 'ja' | 'zh';
  /** Giọng Azure Neural (ja-JP-…Neural / zh-CN-…Neural) – tiền tố locale quyết định locale chấm (shadowing.service) */
  voice: string;
  level: string;
  title: { vi: string; en: string };
  category: string;
  sentences: CjkShadowingSentence[];
}
