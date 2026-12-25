import type { Settings } from 'meilisearch';

/**
 * Đợt 6 (T10 – S140): xếp hạng tìm kiếm câu hỏi. Lỗi S11: khớp mờ/sai chính tả và câu cũ đứng trước câu khớp đúng hơn.
 *
 * Meilisearch: `exactness` (khớp đúng nguyên từ, không chỉ tiền tố/sai chính tả) đứng TRƯỚC `typo`; cùng mức liên quan thì
 * câu phát hành mới hơn trước (luật tuỳ biến `published_at:desc` ở cuối – không lấn át độ liên quan). Thuộc tính tìm kiếm theo
 * thứ tự quan trọng: đề → lựa chọn → tag → đoạn văn. Không sửa chính tả số (năm, số câu) và tag (mã chủ đề).
 */
export const QUESTION_INDEX_SETTINGS = {
  searchableAttributes: ['stem', 'options_text', 'tags', 'passage_excerpt'],
  filterableAttributes: ['program', 'section_code', 'question_type', 'topic', 'difficulty'],
  sortableAttributes: ['published_at'],
  displayedAttributes: ['id', 'version_id', 'program', 'section_code', 'question_type', 'topic', 'difficulty', 'stem'],
  rankingRules: ['words', 'exactness', 'typo', 'proximity', 'attribute', 'sort', 'published_at:desc'],
  // Từ chức năng tiếng Anh không quyết định liên quan (truy vấn "the meeting" ≈ "meeting"); tiếng Nhật/Trung không tách bằng khoảng trắng
  stopWords: ['a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'for', 'and', 'or', 'is', 'are', 'was', 'were', 'be', 'by', 'with'],
  typoTolerance: {
    enabled: true,
    minWordSizeForTypos: { oneTypo: 5, twoTypos: 9 },
    disableOnAttributes: ['tags'],
    disableOnNumbers: true,
  },
} satisfies Settings;

/** Thoát ký tự đặc biệt của biểu thức chính quy PostgreSQL (`~*`) */
export function pgRegexEscape(s: string): string {
  return s.replace(/[\\^$.*+?()[\]{}|]/g, (m) => `\\${m}`);
}

/** Thoát ký tự đại diện của LIKE/ILIKE */
export function likeEscape(s: string): string {
  return s.replace(/[%_\\]/g, (m) => `\\${m}`);
}

/**
 * Bậc điểm của nhà cung cấp PostgreSQL (dự phòng khi Meilisearch lỗi, dev/test). Điểm = bậc + độ giống trigram (0..1):
 * nguyên cụm từ trong đề (ranh giới từ) 3 · chứa chuỗi trong đề 2 · trong lựa chọn 1,5 · trong đoạn văn 1 · chỉ giống mờ 0.
 * Cùng điểm → câu phát hành mới hơn trước, rồi id (ổn định).
 */
export const PG_RANK_TIERS = { stemWord: 3, stemSubstring: 2, options: 1.5, passage: 1 } as const;
