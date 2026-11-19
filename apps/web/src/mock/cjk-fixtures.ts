import { questionContentSchema } from '@allingo/schemas/question/content';
import { markCount } from '@allingo/schemas/question/marks';
import { hasRuby, rubyToPlain } from '@allingo/schemas/question/ruby';
import { CJK_TESTS, type CjkTest } from '@allingo/schemas/content/cjk/index';
import type { MockQuestion, MockSegment, MockTestSet } from './fixtures';

/**
 * Đợt 4 – đề JLPT N3 / HSK 3 cho mock (cùng nội dung + mã đề với seed demo – packages/schemas/src/content/cjk): đề mini dùng lại đúng
 * câu (id) của đề đầy đủ. Audio nghe: tệp demo có sẵn (mock không sinh TTS tiếng Nhật/Trung) – mốc lượt thoại chia theo độ dài chữ.
 */

const uid = (n: number, prefix: string) => `${prefix}0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DEMO_AUDIO = '/demo-audio/ielts/l01-p1.mp3';
const MOCK_AUDIO_MS = 30_000;

const SECTION_NAMES: Record<string, { vi: string; en: string }> = {
  vocab: { vi: 'Từ vựng', en: 'Vocabulary' },
  grammar: { vi: 'Ngữ pháp', en: 'Grammar' },
  reading: { vi: 'Đọc', en: 'Reading' },
  listening: { vi: 'Nghe', en: 'Listening' },
  writing: { vi: 'Viết', en: 'Writing' },
};
const SKILL_OF: Record<string, Record<string, string>> = {
  jlpt: { vocab: 'language_knowledge', grammar: 'language_knowledge', reading: 'reading', listening: 'listening' },
  hsk: { listening: 'listening', reading: 'reading', writing: 'writing' },
};

/** D8: lời thoại JLPT có furigana `{漢字|かな}` – transcript mock giống seed: `text` thường + `ruby` (thân passage chỉ văn bản thường) */
function segmentsOf(segments: ReadonlyArray<{ name: string; text: string }>): MockSegment[] {
  const lens = segments.map((s) => Math.max(1, [...rubyToPlain(s.text)].length));
  const sum = lens.reduce((a, b) => a + b, 0);
  let at = 0;
  return segments.map((s, i) => {
    const len = Math.round((lens[i]! / sum) * MOCK_AUDIO_MS);
    const seg: MockSegment = {
      start_ms: at,
      end_ms: i === segments.length - 1 ? MOCK_AUDIO_MS : at + len,
      speaker: s.name,
      text: rubyToPlain(s.text),
      ...(hasRuby(s.text) ? { ruby: s.text } : {}),
    };
    at += len;
    return seg;
  });
}

/** Câu mock của đề đầy đủ theo khoá (id ổn định theo thứ tự trong đề đầy đủ) */
function questionsOf(full: CjkTest, prefix: string): Map<string, MockQuestion> {
  const out = new Map<string, MockQuestion>();
  let n = 0;
  full.groups.forEach((g, gi) => {
    const p = g.passage;
    const passage: MockQuestion['passage'] = !p
      ? null
      : p.kind === 'audio_script'
        ? {
            id: uid(5000 + gi, prefix),
            kind: 'audio_script',
            title: p.title,
            body: p.segments.map((s) => `${s.name}：${rubyToPlain(s.text)}`).join('\n'),
            media_url: DEMO_AUDIO,
            media_asset_id: uid(7000 + gi, prefix),
            segments: segmentsOf(p.segments),
          }
        : { id: uid(5000 + gi, prefix), kind: 'reading_passage', title: p.title, body: p.body, media_url: null };
    for (const q of g.questions) {
      n += 1;
      out.set(q.key, {
        question_id: uid(n, prefix),
        question_version_id: uid(1000 + n, prefix),
        section_code: g.section_code,
        group_key: g.questions.length > 1 || p ? g.group_key : null,
        order_no: n,
        content: questionContentSchema.parse(q.content),
        media: [],
        passage: passage ? { ...passage } : null,
        community_correct_rate: 55,
      });
    }
  });
  return out;
}

const PREFIX: Record<string, string> = { jlpt: '7a01', hsk: '7a02' };
const SET_PREFIX: Record<string, string> = {
  'jlpt-n3-full-01': '7a11',
  'jlpt-n3-mini-01': '7a12',
  'hsk3-full-01': '7a21',
  'hsk3-mini-01': '7a22',
};
const fullByProgram = new Map(
  CJK_TESTS.filter((t) => t.kind === 'full').map((t) => [t.program, questionsOf(t, PREFIX[t.program]!)]),
);

function testSetOf(test: CjkTest): MockTestSet {
  const bank = fullByProgram.get(test.program)!;
  const questions = test.groups
    .flatMap((g) => g.questions.map((q) => bank.get(q.key)!))
    .map((q, i) => ({ ...q, order_no: i + 1 }));
  const sections: MockTestSet['sections'] = [];
  for (const q of questions) {
    let s = sections.find((x) => x.code === q.section_code);
    if (!s) {
      s = {
        code: q.section_code,
        skill: SKILL_OF[test.program]![q.section_code] ?? q.section_code,
        name: SECTION_NAMES[q.section_code] ?? { vi: q.section_code, en: q.section_code },
        duration_sec: null,
        question_count: 0,
      };
      sections.push(s);
    }
    s.question_count += markCount(q.content);
  }
  return {
    id: uid(9998, SET_PREFIX[test.code] ?? '7a99'),
    code: test.code,
    title: test.title,
    kind: test.kind,
    level: test.level,
    is_free: true,
    locked: false,
    duration_sec: test.duration_sec,
    question_count: questions.length,
    sections,
    questions,
    skills: [...new Set(sections.map((s) => s.skill))],
  };
}

export const MOCK_CJK_TEST_SETS: MockTestSet[] = CJK_TESTS.map(testSetOf);
export const mockCjkSetsOf = (program: string): MockTestSet[] =>
  MOCK_CJK_TEST_SETS.filter((t) => CJK_TESTS.find((c) => c.code === t.code)?.program === program);
export const cjkProgramOf = (testSetId: string): string | null => {
  const t = MOCK_CJK_TEST_SETS.find((x) => x.id === testSetId);
  return t ? (CJK_TESTS.find((c) => c.code === t.code)?.program ?? null) : null;
};
/** Câu duy nhất (đề mini dùng lại câu của đề đầy đủ) */
export const MOCK_CJK_QUESTIONS: MockQuestion[] = [...fullByProgram.values()].flatMap((m) => [...m.values()]);
