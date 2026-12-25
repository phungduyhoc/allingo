import { HSKK_BEGINNER_01 } from './beginner-01.js';
import { HSKK_INTERMEDIATE_01 } from './intermediate-01.js';
import type { HskkTestSource } from './types.js';

/** D8 – nội dung HSKK tự biên soạn (seed demo + web mock): 2 đề đầy đủ, ngân hàng luyện tập 22 câu, 4 tranh SVG */
export * from './types.js';
export { HSKK_BEGINNER_01 } from './beginner-01.js';
export { HSKK_INTERMEDIATE_01 } from './intermediate-01.js';
export { HSKK_PRACTICE } from './practice.js';
export { HSKK_IMAGES } from './images.js';
export { HSKK_SECTION_OF_PART, hskkAudioKey, hskkSpeakingContent } from './hskk-content.js';

export const HSKK_FULL_TESTS: readonly HskkTestSource[] = [HSKK_BEGINNER_01, HSKK_INTERMEDIATE_01];

/**
 * Thời lượng đề (giây, catalog.test_sets.duration_sec) – ước tính theo mô tả công khai (Sơ cấp ≈ 17 phút gồm 7 phút chuẩn bị,
 * Trung cấp ≈ 21 phút gồm 10 phút chuẩn bị – A428); hạn attempt = max(giá trị này, tổng các bước + dư).
 */
export const HSKK_TEST_DURATION_SEC: Readonly<Record<HskkTestSource['level'], number>> = { hskk_beginner: 1020, hskk_intermediate: 1260 };
