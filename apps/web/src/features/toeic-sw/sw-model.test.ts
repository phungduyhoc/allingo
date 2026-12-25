import { afterEach, describe, expect, it, vi } from 'vitest';
import { hskkLevelOfQuestions, htmlLangOf, isExamOnlyTestSet, listenAssetOf, markListenPlayed, programOfSwKind, questionsWithPinyin, speakingPhaseAt, speakingStepTimeline, swKindOf, swScaleMax, wasListenPlayed } from './sw-model';

describe('đề theo bước – hàm thuần web (C7/Đợt 2/D8 HSKK)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('chỉ Exam Mode = step_skills của chương trình ∩ kỹ năng của đề (TOEIC/IELTS như cũ, + HSKK; Viết HSK 3 không)', () => {
    expect(isExamOnlyTestSet('toeic', ['speaking'])).toBe(true);
    expect(isExamOnlyTestSet('toeic', ['writing'])).toBe(true);
    expect(isExamOnlyTestSet('toeic', ['listening', 'reading'])).toBe(false);
    expect(isExamOnlyTestSet('ielts', ['listening', 'reading', 'writing', 'speaking'])).toBe(true);
    expect(isExamOnlyTestSet('ielts', ['reading'])).toBe(false);
    expect(isExamOnlyTestSet('hsk', ['speaking'])).toBe(true);
    expect(isExamOnlyTestSet('hsk', ['listening', 'reading', 'writing'])).toBe(false);
    expect(isExamOnlyTestSet('jlpt', ['speaking'])).toBe(false);
    expect(isExamOnlyTestSet('toeic', undefined)).toBe(false);
  });

  it('kết quả: loại đề, thang tối đa (HSKK 100, TOEIC 200 – kết quả cũ thiếu trường), chương trình của danh sách đề', () => {
    expect(swKindOf({})).toBe('toeic_sw');
    expect(swKindOf({ kind: 'hskk' })).toBe('hskk');
    expect(swScaleMax({})).toBe(200);
    expect(swScaleMax({ kind: 'hskk' })).toBe(100);
    expect(swScaleMax({ kind: 'hskk', scale_max: 100 })).toBe(100);
    expect(programOfSwKind('hskk')).toBe('hsk');
    expect(programOfSwKind('ielts_ws')).toBe('ielts');
    expect(programOfSwKind('toeic_sw')).toBe('toeic');
  });

  it('cấp HSKK theo dạng câu; asset audio pha nghe; câu hỏi + pinyin; lang zh-CN', () => {
    expect(hskkLevelOfQuestions([{ content: { task_type: 'hskk_b_repeat' } }, { content: { task_type: 'hskk_b_answer' } }])).toBe('hskk_beginner');
    expect(hskkLevelOfQuestions([{ content: { task_type: 'hskk_i_picture' } }])).toBe('hskk_intermediate');
    expect(hskkLevelOfQuestions([{ content: { task_type: 'hskk_b_repeat' } }, { content: { task_type: 'hskk_i_repeat' } }])).toBeNull();
    expect(hskkLevelOfQuestions([{ content: { task_type: 'toeic_s_q11' } }])).toBeNull();
    expect(listenAssetOf({ type: 'speaking', media: { audio_asset_id: 'a1', listen_policy: 'once' } })).toBe('a1');
    expect(listenAssetOf({ type: 'speaking' })).toBeNull();
    expect(questionsWithPinyin(['你喜欢什么运动？', '为什么？'], ['Nǐ xǐhuan shénme yùndòng?'])).toEqual([
      { text: '你喜欢什么运动？', pinyin: 'Nǐ xǐhuan shénme yùndòng?' },
      { text: '为什么？', pinyin: null },
    ]);
    expect(htmlLangOf('zh')).toBe('zh-CN');
    expect(htmlLangOf('ja')).toBe('ja');
    expect(htmlLangOf(null)).toBeUndefined();
  });

  it('mốc pha bước Speaking: nghe → nói (HSKK nhắc lại không chuẩn bị); đọc → nghe → chuẩn bị → nói (TOEIC Q8)', () => {
    const hskk = speakingStepTimeline({ read_sec: 0, listen_sec: 4, prep_sec: 0, response_sec: 10 }, 0);
    expect(hskk).toEqual({ listenAt: 0, prepAt: 4000, recordAt: 4000, recordEnd: 14_000 });
    expect(speakingPhaseAt(hskk, 1000)).toEqual({ phase: 'listen', left: 3000 });
    expect(speakingPhaseAt(hskk, 4000)).toEqual({ phase: 'record', left: 10_000 });
    expect(speakingPhaseAt(hskk, 14_000)).toEqual({ phase: 'save', left: 0 });
    const q8 = speakingStepTimeline({ read_sec: 45, listen_sec: 6, prep_sec: 3, response_sec: 15 }, 1000);
    expect(speakingPhaseAt(q8, 2000).phase).toBe('read');
    expect(speakingPhaseAt(q8, 47_000).phase).toBe('listen');
    expect(speakingPhaseAt(q8, 52_500).phase).toBe('prep');
    expect(speakingPhaseAt(q8, 60_000)).toEqual({ phase: 'record', left: 10_000 });
  });

  it('nghe một lần: nhớ bước đã phát theo attempt (sessionStorage); storage bị chặn → không lỗi', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', { sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });
    expect(wasListenPlayed('a1', 's1')).toBe(false);
    markListenPlayed('a1', 's1');
    markListenPlayed('a1', 's1');
    markListenPlayed('a1', 's2');
    expect(wasListenPlayed('a1', 's1')).toBe(true);
    expect(wasListenPlayed('a2', 's1')).toBe(false);
    expect(JSON.parse(store.get('allingo.hskk.played.a1')!)).toEqual(['s1', 's2']);
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(wasListenPlayed('a1', 's1')).toBe(false);
    expect(() => markListenPlayed('a1', 's3')).not.toThrow();
  });
});
