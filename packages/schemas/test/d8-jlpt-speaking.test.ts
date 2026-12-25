import { describe, expect, it } from 'vitest';
import {
  CJK_SHADOWING_SETS,
  CJK_SPEAKING_FLAG,
  DEFAULT_TTS_VOICE,
  JLPT_SPEAKING_N3,
  PROGRAM_REGISTRY,
  SPEAKING_TASKS,
  autoSectionCodes,
  defaultTtsVoiceOf,
  hasSecretFields,
  isCjkSpeechLocale,
  isPracticeOnlySection,
  jlptRetellAudioKey,
  jlptSpeakingContent,
  markPinyin,
  practiceSkillsOf,
  questionContentSchema,
  rubyToPlain,
  speakingContentSchema,
  speakingLanguageOf,
  speakingTaskSchema,
  speakingTasksOf,
  toPublicContent,
  validateTestSetStructure,
  type SectionSpec,
} from '../src/index.js';

/** D8 – Giai đoạn 4: luyện nói JLPT (phần thi chỉ luyện tập) + nội dung CJK cho Speaking/Shadowing */
describe('D8 – registry: kỹ năng/phần thi chỉ luyện tập', () => {
  it('JLPT: skills giữ 3 kỹ năng kỳ thi (thang 0–180 không đổi), speaking chỉ là practice_skills', () => {
    const jlpt = PROGRAM_REGISTRY.jlpt;
    expect(jlpt.skills).toEqual(['language_knowledge', 'reading', 'listening']);
    expect(jlpt.practice_skills).toEqual(['speaking']);
    expect(jlpt.scale).toMatchObject({ kind: 'points', min: 0, max: 180 });
    expect(practiceSkillsOf('jlpt')).toEqual(['language_knowledge', 'reading', 'listening', 'speaking']);
    expect(practiceSkillsOf('toeic')).toEqual(['listening', 'reading', 'speaking', 'writing']);
    expect(practiceSkillsOf('nope')).toEqual([]);
    expect(jlpt.sections.find((s) => s.code === 'speaking')).toEqual({ code: 'speaking', skill: 'speaking', auto: false, practice_only: true });
    expect(isPracticeOnlySection('jlpt', 'speaking')).toBe(true);
    expect(isPracticeOnlySection('jlpt', 'listening')).toBe(false);
    expect(isPracticeOnlySection('toeic', 'speaking_q11')).toBe(false);
    // Luyện theo Part (tự chấm) không nhận phần luyện nói
    expect(autoSectionCodes('jlpt')).toEqual(['vocab', 'grammar', 'reading', 'listening']);
    expect(jlpt.question_types).toContain('speaking');
  });

  const sections: SectionSpec[] = [
    { code: 'listening', skill: 'listening', question_count: 28, sort_order: 4 },
    { code: 'speaking', skill: 'speaking', question_count: null, sort_order: 90 },
  ];
  const items = [
    { question_ref: 'q1', section_code: 'listening', sort_order: 1 },
    { question_ref: 'q2', section_code: 'speaking', sort_order: 2 },
  ];

  it.each(['full', 'mini', 'diagnostic'] as const)('validateTestSetStructure(%s) chặn phần thi chỉ luyện tập theo registry', (kind) => {
    const r = validateTestSetStructure(kind, sections, items, { marking: 'per_item', program: 'jlpt' });
    expect(r.ok).toBe(false);
    expect(r.issues.filter((i) => i.code === 'practice_only_section')).toEqual([expect.objectContaining({ section: 'speaking' })]);
  });

  it('cờ practice_only trên SectionSpec cũng chặn (không cần program); part_drill / topic_pack vẫn cho luyện', () => {
    const flagged = sections.map((s) => (s.code === 'speaking' ? { ...s, practice_only: true } : s));
    expect(validateTestSetStructure('mini', flagged, items).issues.map((i) => i.code)).toContain('practice_only_section');
    expect(validateTestSetStructure('part_drill', sections, [items[1]!], { program: 'jlpt' }).ok).toBe(true);
    expect(validateTestSetStructure('topic_pack', sections, items, { program: 'jlpt' }).issues.map((i) => i.code)).not.toContain('practice_only_section');
    // Đề không chứa phần luyện tập → như trước
    expect(validateTestSetStructure('mini', sections, [items[0]!], { program: 'jlpt' }).ok).toBe(true);
  });
});

describe('D8 – nhiệm vụ luyện nói JLPT', () => {
  it('4 dạng: thang 0–5, prompt grade_speaking_jlpt, rubric jlpt_speaking_practice; thời gian theo nội dung; credit đọc to 3, còn lại 5', () => {
    const defs = speakingTasksOf('jlpt');
    expect(defs.map((d) => d.type)).toEqual(['jlpt_read_aloud', 'jlpt_self_intro', 'jlpt_situational', 'jlpt_retell']);
    for (const d of defs) {
      expect(d).toMatchObject({ program: 'jlpt', section_code: 'speaking', ai_task: 'grade_speaking_jlpt', prompt_type: d.type, rubric_code: 'jlpt_speaking_practice', scale: 'points', max_score: 5, question_number: null });
      expect(d.credits).toBe(d.type === 'jlpt_read_aloud' ? 3 : 5);
      expect(d.scripted).toBe(d.type === 'jlpt_read_aloud');
    }
    expect([SPEAKING_TASKS.jlpt_read_aloud, SPEAKING_TASKS.jlpt_self_intro, SPEAKING_TASKS.jlpt_situational, SPEAKING_TASKS.jlpt_retell].map((d) => [d.prep_sec, d.response_sec])).toEqual([
      [30, 45],
      [30, 60],
      [30, 45],
      [20, 60],
    ]);
    // Thời gian mặc định của định nghĩa khớp nội dung tự biên soạn
    for (const src of JLPT_SPEAKING_N3) {
      const d = SPEAKING_TASKS[`jlpt_${src.task}`];
      expect([src.prep_sec, src.response_sec], src.key).toEqual([d.prep_sec, d.response_sec]);
    }
  });

  it('locale/ngôn ngữ/giọng TTS mặc định theo chương trình; cờ CJK', () => {
    expect(CJK_SPEAKING_FLAG).toBe('ff.grading.speaking_cjk');
    expect(speakingLanguageOf('jlpt')).toBe('ja');
    expect(speakingLanguageOf('hsk')).toBe('zh');
    expect(speakingLanguageOf('ielts')).toBe('en');
    expect(defaultTtsVoiceOf('jlpt')).toBe('ja-JP-NanamiNeural');
    expect(defaultTtsVoiceOf('hsk')).toBe('zh-CN-XiaoxiaoNeural');
    expect(defaultTtsVoiceOf('toeic')).toBe(DEFAULT_TTS_VOICE['en-US']);
    expect([isCjkSpeechLocale('ja-JP'), isCjkSpeechLocale('zh-CN'), isCjkSpeechLocale('en-US'), isCjkSpeechLocale(null)]).toEqual([true, true, false, false]);
  });

  it('nội dung 12 bài parse được bằng speakingContentSchema; chú âm giữ nguyên trong đề; bài mẫu có trong answer_key', () => {
    for (const src of JLPT_SPEAKING_N3) {
      const c = speakingContentSchema.parse(jlptSpeakingContent(src));
      expect(c.task_type).toBe(`jlpt_${src.task}`);
      expect(c.stem).toBe(src.instruction);
      expect(c.answer_key.model_answer).toBe(src.model_answer);
      if (src.task === 'read_aloud') expect(c.reading_text).toBe(src.reading_text);
      if (src.task === 'self_intro') expect(c.cue_points).toEqual(src.points);
      if (src.task === 'situational') expect([c.situation, c.listener]).toEqual([src.situation, src.listener]);
      if (src.task === 'retell') expect(c.listen_text).toBe(src.listen_text);
    }
  });

  it('listen_text (đoạn nghe của bài kể lại) là bí mật: toPublicContent bỏ, hasSecretFields phát hiện; audio vẫn giữ', () => {
    const src = JLPT_SPEAKING_N3.find((s) => s.task === 'retell')!;
    const audio = '00000000-0000-4000-8000-000000000123';
    const content = questionContentSchema.parse(jlptSpeakingContent(src, { audio_asset_id: audio }));
    expect(hasSecretFields({ type: 'speaking', listen_text: 'x' })).toBe(true);
    const pub = toPublicContent(content) as Record<string, unknown>;
    expect(pub.listen_text).toBeUndefined();
    expect(pub.answer_key).toBeUndefined();
    expect(pub.explanation).toBeUndefined();
    expect(pub.media).toEqual({ audio_asset_id: audio, listen_policy: 'free' });
    expect(hasSecretFields(pub)).toBe(false);
    expect(jlptRetellAudioKey(src)).toBe('jlpt:jlpt-n3-speak-retell-01:audio');
  });

  it('SpeakingTask DTO có language, situation, listener, audio (đoạn nghe chỉ là URL)', () => {
    const dto = { question_id: '00000000-0000-4000-8000-000000000001', question_version_id: '00000000-0000-4000-8000-000000000002', program: 'jlpt', section_code: 'speaking', task_type: 'jlpt_retell', language: 'ja', stem: '{話|はなし}を{聞|き}いて', questions: [], cue_points: [], reading_text: null, info_text: null, situation: null, listener: null, audio: { url: 'https://x/a.mp3', expires_at: null }, image: null, prep_seconds: 20, response_seconds: 60, scale: 'points', max_score: 5, topic_code: null, difficulty: 'N3', my_last: null };
    expect(speakingTaskSchema.parse(dto).audio?.url).toBe('https://x/a.mp3');
    expect(speakingTaskSchema.safeParse({ ...dto, language: 'ko' }).success).toBe(false);
  });
});

describe('D8 – shadowing CJK + pinyin có dấu', () => {
  it('bộ câu ja: bỏ chú âm của reading = text; zh: reading là pinyin', () => {
    for (const set of CJK_SHADOWING_SETS)
      for (const s of set.sentences) {
        if (set.language === 'ja') expect(rubyToPlain(s.reading), s.text).toBe(s.text);
        else expect(s.reading).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/u);
      }
    expect(new Set(CJK_SHADOWING_SETS.map((s) => s.program))).toEqual(new Set(['jlpt', 'hsk']));
  });

  it('markPinyin: âm tiết + số thanh (dạng Azure) → pinyin có dấu theo quy tắc a/e > ou > nguyên âm cuối; ü từ v', () => {
    expect(markPinyin('mai', 3)).toBe('mǎi');
    expect(markPinyin('hao', 3)).toBe('hǎo');
    expect(markPinyin('xie', 4)).toBe('xiè');
    expect(markPinyin('dou', 1)).toBe('dōu');
    expect(markPinyin('liu', 2)).toBe('liú');
    expect(markPinyin('gui', 4)).toBe('guì');
    expect(markPinyin('lv', 4)).toBe('lǜ');
    expect(markPinyin('nv', 3)).toBe('nǚ');
    expect(markPinyin('zhong', 1)).toBe('zhōng');
    expect(markPinyin('de', 5)).toBe('de');
    expect(markPinyin('ma', 0)).toBe('ma');
    expect(markPinyin('er', 2)).toBe('ér');
  });
});
