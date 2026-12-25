import { describe, expect, it } from 'vitest';
import { HSKK_LEVELS, HSKK_SECTION_CODES, PROGRAM_CODES, PROGRAM_REGISTRY, QUESTION_TYPE_CODES, autoSectionCodes, practiceSkillsOf } from '@allingo/schemas';
import { CATALOG_SEED_DEFINITION } from '../seed/index.js';

/**
 * C1 (ADR-0038) – registry chương trình ở @allingo/schemas là bản sao tĩnh của seed `catalog.programs/skills/sections`: hai phía
 * không được lệch (thêm chương trình/phần thi = sửa cả hai).
 */
describe('PROGRAM_REGISTRY ↔ seed catalog', () => {
  const seed = CATALOG_SEED_DEFINITION;

  it('cùng tập chương trình, ngôn ngữ mục tiêu và loại thang', () => {
    expect(seed.programs.map((p) => p.code).sort()).toEqual([...PROGRAM_CODES].sort());
    for (const p of seed.programs) {
      const def = PROGRAM_REGISTRY[p.code];
      expect(p.languages).toContain(def.target_language);
      const kind = (p.scoreScale as { type: string }).type;
      expect(def.scale.kind === 'toeic_lr' ? kind === 'toeic' : def.scale.kind === 'band' ? kind === 'band' : kind === 'points', `${p.code}: ${kind}`).toBe(true);
      // Đợt 4: thang points (JLPT/HSK) cùng điểm tối đa với registry (trước đây seed HSK ghi 'hsk3' không có max)
      if (def.scale.kind === 'points') expect((p.scoreScale as { max?: number }).max).toBe(def.scale.max);
    }
  });

  it.each(PROGRAM_CODES.map((c) => [c] as const))('%s: kỹ năng và phần thi của registry có trong seed (đúng kỹ năng)', (code) => {
    const def = PROGRAM_REGISTRY[code];
    const seedSkills = seed.skills.filter((s) => s.program === code).map((s) => s.code);
    // D8: seed có cả kỹ năng chỉ luyện tập (JLPT speaking) – so với skills ∪ practice_skills
    expect([...practiceSkillsOf(code)].sort()).toEqual([...new Set(seedSkills)].sort());
    const seedSections = seed.sections.filter((s) => s.program === code);
    for (const s of def.sections) {
      const match = seedSections.filter((x) => x.code === s.code);
      expect(match.length, `${code}/${s.code}`).toBeGreaterThan(0);
      for (const m of match) expect(m.skill).toBe(s.skill);
    }
    // Mọi phần thi trong seed đều khai báo trong registry
    for (const s of seedSections) expect(def.sections.some((x) => x.code === s.code), `${code}/${s.code}`).toBe(true);
    for (const sp of def.spoken_sections) expect(def.sections.some((x) => x.code === sp)).toBe(true);
  });

  it('D8: kỹ năng/phần thi chỉ luyện tập – không thuộc kỹ năng kỳ thi, seed một hàng level = null, không số câu chuẩn', () => {
    expect(PROGRAM_REGISTRY.jlpt.skills).toEqual(['language_knowledge', 'reading', 'listening']);
    expect(PROGRAM_REGISTRY.jlpt.practice_skills).toEqual(['speaking']);
    for (const code of PROGRAM_CODES) {
      const def = PROGRAM_REGISTRY[code];
      for (const skill of def.practice_skills ?? []) expect(def.skills, `${code}/${skill}`).not.toContain(skill);
      for (const s of def.sections.filter((x) => x.practice_only)) {
        expect(def.practice_skills ?? [], `${code}/${s.code}`).toContain(s.skill);
        const rows = seed.sections.filter((x) => x.program === code && x.code === s.code);
        expect(rows).toHaveLength(1);
        expect(rows[0]!.level ?? null).toBeNull();
        expect(rows[0]!.questionCount ?? null).toBeNull();
        expect(rows[0]!.rules).toMatchObject({ practice_only: true });
      }
    }
  });

  it('D8: HSKK – kỹ năng speaking của HSK làm theo bước; phần thi HSKK theo cấp hskk_* đúng số câu; cấp HSK 1–9 không đổi', () => {
    expect(PROGRAM_REGISTRY.hsk.skills).toEqual(['listening', 'reading', 'writing', 'speaking']);
    expect(PROGRAM_REGISTRY.hsk.step_skills).toEqual(['speaking']);
    expect(PROGRAM_REGISTRY.toeic.step_skills).toEqual(['speaking', 'writing']);
    expect(PROGRAM_REGISTRY.ielts.step_skills).toEqual(['writing', 'speaking']);
    const rows = seed.sections.filter((s) => s.program === 'hsk' && HSKK_SECTION_CODES.includes(s.code as (typeof HSKK_SECTION_CODES)[number]));
    expect(rows.map((r) => [r.level, r.code, r.questionCount, r.skill])).toEqual([
      ['hskk_beginner', 'hskk_repeat', 15, 'speaking'],
      ['hskk_beginner', 'hskk_listen_answer', 10, 'speaking'],
      ['hskk_beginner', 'hskk_answer_question', 2, 'speaking'],
      ['hskk_intermediate', 'hskk_repeat', 10, 'speaking'],
      ['hskk_intermediate', 'hskk_describe_picture', 2, 'speaking'],
      ['hskk_intermediate', 'hskk_answer_question', 2, 'speaking'],
    ]);
    for (const level of HSKK_LEVELS) expect(PROGRAM_REGISTRY.hsk.target.levels).not.toContain(level);
    // Phần thi HSK 1–9 không có phần HSKK
    expect(seed.sections.filter((s) => s.program === 'hsk' && !HSKK_LEVELS.includes(s.level as (typeof HSKK_LEVELS)[number])).every((s) => s.skill !== 'speaking')).toBe(true);
    // HSKK không tự chấm → không vào luyện theo Part/sổ lỗi/chẩn đoán
    expect(autoSectionCodes('hsk')).toEqual(['listening', 'reading']);
  });

  it('dạng câu của registry đều có trong seed question_types', () => {
    expect([...seed.questionTypes].sort()).toEqual([...QUESTION_TYPE_CODES].sort());
    for (const code of PROGRAM_CODES) for (const t of PROGRAM_REGISTRY[code].question_types) expect(seed.questionTypes).toContain(t);
  });
});
