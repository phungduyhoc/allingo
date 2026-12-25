import type { QuestionContentInput } from '../../question/content.js';

/**
 * Đợt 4 – cấu trúc đề JLPT / HSK tự biên soạn (source = 'human', chờ người duyệt bản ngữ – A360): dùng chung cho seed demo
 * (`db/seed/demo/cjk-tests.seed.ts`) và web mock (`apps/web/src/mock/cjk-fixtures.ts`) – một nguồn nội dung, mã đề giống nhau.
 * Bám cấu trúc đề công khai (số mondai/phần, số câu, thời lượng) nhưng nội dung, nhân vật, địa danh đều hư cấu; KHÔNG sao chép
 * đề JLPT (JEES) / HSK (CLEC) thật (CLAUDE.md §10).
 */

/** Khớp `Speaker` của seed:media (giọng TTS theo ngôn ngữ × vai) – N = người dẫn */
export type CjkSpeaker = 'N' | 'M1' | 'M2' | 'W1' | 'W2';

export interface CjkScriptSegment {
  speaker: CjkSpeaker;
  /** Tên hiển thị trong transcript (男の人 / 女 …) */
  name: string;
  /**
   * Lời thoại. D8: JLPT có furigana `{漢字|かな}` (cú pháp question/ruby.ts) – TTS, thân passage và chấm chép chính tả lấy bản
   * thường bằng `rubyToPlain`; transcript lưu thêm bản chú âm ở `ruby`.
   */
  text: string;
}

export interface CjkQuestion {
  /** Khoá ổn định (seed_key) */
  key: string;
  content: QuestionContentInput;
}

/** Một nhóm câu = một đoạn văn (đọc) / một lời thoại (nghe) / câu lẻ (không passage) */
export interface CjkGroup {
  /** jlpt: vocab | grammar | reading | listening; hsk: listening | reading | writing */
  section_code: string;
  group_key: string;
  /** Mondai / phần của đề (hiển thị, kiểm cấu trúc trong test) – vd 'jlpt.vocab.m1', 'hsk.listening.p2' */
  part: string;
  passage?:
    | { kind: 'reading_passage'; title: string | null; body: string }
    | { kind: 'audio_script'; title: string | null; segments: readonly CjkScriptSegment[] };
  questions: readonly CjkQuestion[];
}

export interface CjkTest {
  program: 'jlpt' | 'hsk';
  code: string;
  /** catalog.test_sets.level – cấp đề (N3, 3) quyết định cách quy đổi điểm */
  level: string;
  kind: 'full' | 'mini';
  title: { vi: string; en: string };
  duration_sec: number;
  /** Ngôn ngữ TTS của lời thoại */
  locale: 'ja-JP' | 'zh-CN';
  groups: readonly CjkGroup[];
}

const KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

/** Câu trắc nghiệm một đáp án: `correct` là chỉ số (0 = A) */
export function mcq(
  key: string,
  stem: string,
  options: readonly string[],
  correct: number,
  tags: readonly string[] = [],
): CjkQuestion {
  if (correct < 0 || correct >= options.length) throw new Error(`[cjk] ${key}: đáp án ngoài phạm vi`);
  return {
    key,
    content: {
      type: 'mcq_single',
      stem,
      options: options.map((text, i) => ({ key: KEYS[i]!, text })),
      answer_key: { correct: KEYS[correct]! },
      tags: [...tags],
    },
  };
}

/** Câu sắp xếp từ thành câu (HSK 完成句子): `words` theo thứ tự ĐÚNG, hiển thị xáo trộn theo `shuffle` (chỉ số trong `words`) */
export function ordering(
  key: string,
  stem: string,
  words: readonly string[],
  shuffle: readonly number[],
  tags: readonly string[] = [],
): CjkQuestion {
  if ([...shuffle].sort((a, b) => a - b).join() !== words.map((_, i) => i).join())
    throw new Error(`[cjk] ${key}: shuffle không hợp lệ`);
  const k = (i: number) => `w${i + 1}`;
  return {
    key,
    content: {
      type: 'ordering',
      stem,
      items: shuffle.map((i) => ({ key: k(i), text: words[i]! })),
      answer_key: { order: words.map((_, i) => k(i)), scoring: 'exact' },
      tags: [...tags],
    },
  };
}

/** Câu viết chữ Hán theo pinyin (HSK 看拼音写汉字) – trả lời bằng bộ gõ */
export function hanzi(
  key: string,
  stem: string,
  target: string,
  reading: string,
  tags: readonly string[] = [],
): CjkQuestion {
  return {
    key,
    content: { type: 'handwriting', stem, target, script: 'hanzi', reading, answer_key: {}, tags: [...tags] },
  };
}

/** Lời thoại ngắn: [vai, tên, lời] */
export const script = (...turns: ReadonlyArray<readonly [CjkSpeaker, string, string]>): CjkScriptSegment[] =>
  turns.map(([speaker, name, text]) => ({ speaker, name, text }));

/** Giải thích của tác giả cho một câu (song ngữ) – hiện ở phản hồi luyện tập, Review, và làm hạt giống cho AI giải thích */
export interface CjkExplanation {
  vi: string;
  en: string;
}

/**
 * D7: gắn giải thích của tác giả vào câu đã dựng bằng `mcq` / `ordering` / `hanzi` → `content.explanation`.
 * Quy ước nội dung: đáp án đúng + lý do (cách đọc, nghĩa, quy tắc ngữ pháp, hoặc câu trích trong bài đọc/lời thoại kèm nghĩa)
 * + vì sao phương án nhiễu sai; giữ nguyên chữ Nhật/Trung khi trích. Chờ người duyệt bản ngữ (A360, A407).
 */
export function explained(q: CjkQuestion, explanation: CjkExplanation): CjkQuestion {
  if (explanation.vi.trim().length < 40 || explanation.en.trim().length < 20)
    throw new Error(`[cjk] ${q.key}: giải thích quá ngắn`);
  return {
    ...q,
    content: { ...q.content, explanation: { vi: explanation.vi, en: explanation.en } },
  };
}

/** Đề mini = tập con nhóm của đề đầy đủ (giữ nguyên nhóm – câu dùng chung, không nhân bản nội dung) */
export function miniOf(
  full: CjkTest,
  code: string,
  title: CjkTest['title'],
  durationSec: number,
  groupKeys: readonly string[],
): CjkTest {
  const groups = groupKeys.map((g) => {
    const found = full.groups.find((x) => x.group_key === g);
    if (!found) throw new Error(`[cjk] ${code}: thiếu nhóm ${g}`);
    return found;
  });
  return { ...full, code, kind: 'mini', title, duration_sec: durationSec, groups };
}

/** Số câu theo phần thi */
export function countBySection(test: CjkTest): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of test.groups) out[g.section_code] = (out[g.section_code] ?? 0) + g.questions.length;
  return out;
}
