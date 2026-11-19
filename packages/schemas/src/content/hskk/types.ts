/**
 * D8 – nguồn nội dung HSKK (kỳ thi nói HSK) tự biên soạn: đề đầy đủ Sơ cấp (初级) / Trung cấp (中级) và ngân hàng luyện tập.
 * Định dạng đề theo mô tả công khai của HSKK; câu chữ do Allingo tự viết (`source = 'human'`), chờ người bản ngữ duyệt (A360).
 * Seed (db/seed/demo/hskk.seed.ts) chuyển mỗi mục thành một câu `speaking` (content.ts) + audio TTS zh-CN cho phần nghe.
 *
 * Cấu trúc đề:
 * - Sơ cấp: 听后重复 nghe nhắc lại ×15 (câu 1–15) → 听后回答 nghe trả lời ×10 (16–25) → 回答问题 trả lời câu hỏi ×2 (26–27)
 * - Trung cấp: 听后重复 ×10 (1–10) → 看图说话 nhìn tranh nói ×2 (11–12) → 回答问题 ×2 (13–14)
 */

export type HskkLevel = 'hskk_beginner' | 'hskk_intermediate';
export type HskkPart = 'repeat' | 'listen_answer' | 'answer_question' | 'describe_picture';

export interface HskkItemSource {
  /** Khoá seed duy nhất, vd `hskk-b01-q03` / `hskk-practice-repeat-04` */
  key: string;
  level: HskkLevel;
  part: HskkPart;
  /** Số câu trong đề đầy đủ (1–27 Sơ cấp, 1–14 Trung cấp); ngân hàng luyện tập: thứ tự trong dạng */
  question_number: number;
  /** Chủ đề ngắn (tiếng Anh, kebab-case) – vd `daily-routine`, `shopping` */
  topic: string;
  /**
   * Câu NGHE (bí mật – không hiện trước khi nộp; TTS zh-CN đọc): repeat = câu cần nhắc lại; listen_answer = câu hỏi nghe.
   * Chữ Hán giản thể, có dấu câu; độ dài: Sơ cấp ≤ 12 chữ, Trung cấp 10–25 chữ.
   */
  listen_text?: string;
  /** Pinyin có dấu thanh của listen_text (hiện ở trang kết quả) */
  listen_pinyin?: string;
  /** Câu hỏi HIỆN trên màn hình (answer_question) – chữ Hán giản thể */
  question_text?: string;
  question_pinyin?: string;
  /** describe_picture: khoá ảnh trong HSKK_IMAGES + mô tả những gì tranh vẽ (bí mật, gửi prompt chấm) */
  picture?: { image: string; description: string };
  /** Bài mẫu tham khảo (chữ Hán giản thể, đúng cấp độ, vừa thời gian nói) + pinyin có dấu thanh */
  model_answer: string;
  model_answer_pinyin: string;
  /** Hướng dẫn của tác giả (vi ≥ 40 ký tự, en ≥ 20): yêu cầu, cách triển khai, lỗi thường gặp, cụm từ hữu ích */
  explanation: { vi: string; en: string };
}

export interface HskkTestSource {
  /** Mã đề, vd `hskk-beginner-01` */
  code: string;
  level: HskkLevel;
  title: { vi: string; en: string };
  items: HskkItemSource[];
}

export interface HskkImage {
  alt: { vi: string; en: string };
  /** SVG tự vẽ 480×320 (như TOEIC_SW_IMAGES) */
  svg: string;
}
