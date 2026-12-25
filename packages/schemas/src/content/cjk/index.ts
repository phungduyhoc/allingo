import { HSK3_01_GROUPS } from './hsk3-01.js';
import { JLPT_N3_01_LANGUAGE } from './jlpt-n3-01-language.js';
import { JLPT_N3_01_LISTENING, JLPT_N3_01_READING } from './jlpt-n3-01-reading-listening.js';
import { miniOf, type CjkTest } from './types.js';

export * from './types.js';
// D8 – luyện nói JLPT N3 (phần thi `speaking` chỉ luyện tập) + bộ shadowing tiếng Nhật/Trung (seed demo + web mock)
export * from './speaking-types.js';
export { JLPT_SPEAKING_N3 } from './jlpt-speaking.js';
export { jlptRetellAudioKey, jlptSpeakingContent } from './jlpt-speaking-content.js';
export { CJK_SHADOWING_SETS } from './shadowing-cjk.js';

/** JLPT N3 đầy đủ: 言語知識（文字・語彙）30′ + 言語知識（文法）・読解 70′ + 聴解 40′ = 140 phút, 102 câu */
export const JLPT_N3_FULL_01: CjkTest = {
  program: 'jlpt',
  code: 'jlpt-n3-full-01',
  level: 'N3',
  kind: 'full',
  title: { vi: 'JLPT N3 – Đề đầy đủ 01', en: 'JLPT N3 – Full test 01' },
  duration_sec: 8400,
  locale: 'ja-JP',
  groups: [...JLPT_N3_01_LANGUAGE, ...JLPT_N3_01_READING, ...JLPT_N3_01_LISTENING],
};

/** JLPT N3 mini: đủ ba phần tính điểm (kiến thức ngôn ngữ, đọc, nghe) để có tổng ước tính */
export const JLPT_N3_MINI_01: CjkTest = miniOf(
  JLPT_N3_FULL_01,
  'jlpt-n3-mini-01',
  { vi: 'JLPT N3 – Đề mini 01 (17 câu)', en: 'JLPT N3 – Mini test 01 (17 questions)' },
  1800,
  [
    'jlpt-n3-01-v01',
    'jlpt-n3-01-v09',
    'jlpt-n3-01-v15',
    'jlpt-n3-01-v26',
    'jlpt-n3-01-v31',
    'jlpt-n3-01-g01',
    'jlpt-n3-01-g05',
    'jlpt-n3-01-g14',
    'jlpt-n3-01-r-memo',
    'jlpt-n3-01-r-cooking',
    'jlpt-n3-01-l01',
    'jlpt-n3-01-l07',
    'jlpt-n3-01-l13',
    'jlpt-n3-01-l20',
    'jlpt-n3-01-l21',
  ],
);

/** HSK 3 đầy đủ: 听力 ~35′ + 阅读 30′ + 书写 15′ (+ 5′ điền phiếu) = 90 phút, 80 câu */
export const HSK3_FULL_01: CjkTest = {
  program: 'hsk',
  code: 'hsk3-full-01',
  level: '3',
  kind: 'full',
  title: { vi: 'HSK 3 – Đề đầy đủ 01', en: 'HSK 3 – Full test 01' },
  duration_sec: 5400,
  locale: 'zh-CN',
  groups: HSK3_01_GROUPS,
};

/** HSK 3 mini: đủ Nghe + Đọc + Viết */
export const HSK3_MINI_01: CjkTest = miniOf(
  HSK3_FULL_01,
  'hsk3-mini-01',
  { vi: 'HSK 3 – Đề mini 01 (14 câu)', en: 'HSK 3 – Mini test 01 (14 questions)' },
  1500,
  [
    'hsk3-01-l01',
    'hsk3-01-l11',
    'hsk3-01-l21',
    'hsk3-01-l31',
    'hsk3-01-l32',
    'hsk3-01-r-match1',
    'hsk3-01-r-text01',
    'hsk3-01-r-text02',
    'hsk3-01-w01',
    'hsk3-01-w06',
  ],
);

export const CJK_FULL_TESTS: readonly CjkTest[] = [JLPT_N3_FULL_01, HSK3_FULL_01];
export const CJK_TESTS: readonly CjkTest[] = [JLPT_N3_FULL_01, JLPT_N3_MINI_01, HSK3_FULL_01, HSK3_MINI_01];
