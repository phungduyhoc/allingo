import {
  countEssayWords,
  locateQuote,
  WRITING_TASKS,
  writingOutlineSchema,
  type ErrorSpan,
  type GradingResult,
  type Submission,
  type WritingTask,
  type WritingTaskType,
} from '@allingo/schemas/api/writing';
import { CJK_SPEAKING_FLAG, SPEAKING_TASKS } from '@allingo/schemas/api/speech';
import { isCjk, unitCount } from '@allingo/schemas/text/cjk';
import { addLedger, balanceOf, emitTo } from './billing-core';
import { isCjkSpeakingProgram, MOCK_IMPROMPTU, MOCK_SPEAKING_TASKS, mockSpeakingResult, speakingSeedOf, speakingTaskDto } from './speech';
import type { MockState, MockUserRecord } from './state';

/**
 * "Máy chủ" giả lập C4 – Writing (dev:mock / E2E mock) bám OpenAPI v1.1 nhóm Grading: đề theo chương trình, POST /submissions
 * (Idempotency-Key, 403 Free/Exam Mode, 400 quá ngắn, 402 thiếu credit) → queued → graded sau ~0,6 s (Socket.IO giả
 * `submission.graded`), redo, lịch sử, Upgrade your phrasing. Chấm bằng luật đơn giản (không phải AI) – chỉ để giao diện chạy.
 */

interface MockSubmission {
  id: string;
  /** C5: mặc định writing */
  kind?: 'writing' | 'speaking' | 'impromptu';
  recording_id?: string;
  user_id: string;
  program: Submission['program'];
  question_id: string;
  text: string;
  /** Đợt 1 – dàn ý của tôi */
  outline?: Submission['outline'];
  word_count: number;
  duration_ms: number | null;
  parent_id: string | null;
  created_at: string;
  grade_at: number;
  graded_at: string | null;
  result: GradingResult | null;
  corrections: string[];
  fixes: Record<number, { verdict: 'fixed' | 'partly' | 'not_yet'; attempts: number; last_rewrite: string }>;
  fail: boolean;
}
export interface MockWritingState {
  submissions: Record<string, MockSubmission>;
  idem: Record<string, { id: string; body: string }>;
  phrasingUsed: Record<string, number>;
}

type Ctx = {
  url: URL;
  params: Record<string, string>;
  body: unknown;
  method: string;
  locale: string;
  headers: Headers;
};
type Handler = (ctx: Ctx) => Promise<Response> | Response;
export interface WritingDeps<R> {
  state: MockState & { writing?: MockWritingState };
  persist: () => void;
  route: (method: string, path: string, handler: Handler) => R;
  json: (status: number, body: unknown, headers?: Record<string, string>) => Response;
  error: (status: number, code: string, message: string, details?: Record<string, unknown>) => Response;
  uuid: () => string;
  nowIso: () => string;
  requireUser: () => MockUserRecord | Response;
  isPro: (u: MockUserRecord) => boolean;
  openExamId: (userId: string) => string | null;
  flagOn: (key: string) => boolean;
}

const id = (n: number) => `00000000-0000-4000-8000-0000000c40${String(n).padStart(2, '0')}`;
const vid = (n: number) => `00000000-0000-4000-8000-0000000c41${String(n).padStart(2, '0')}`;
const CHART_SVG = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#fff"/><g fill="#1f4e79"><rect x="30" y="40" width="24" height="120"/><rect x="130" y="62" width="24" height="98"/><rect x="230" y="86" width="24" height="74"/></g><g fill="#3c8d5a"><rect x="58" y="144" width="24" height="16"/><rect x="158" y="132" width="24" height="28"/><rect x="258" y="106" width="24" height="54"/></g><text x="160" y="20" font-size="12" text-anchor="middle">Commuting in Norbridge (%)</text></svg>')}`;

type TaskSeed = Omit<
  WritingTask,
  'my_last' | 'scale' | 'max_score' | 'section_code' | 'time_limit_sec' | 'word_limit'
> & { word_limit?: WritingTask['word_limit'] };
/** Đợt 3: dùng chung cho mock B2B (kiểm tham chiếu bài giao Writing) */
export const MOCK_WRITING_TASKS: TaskSeed[] = [
  {
    question_id: id(1),
    question_version_id: vid(1),
    program: 'ielts',
    task_type: 'ielts_task1_academic',
    stem: 'The bar chart below shows the main way workers in the city of Norbridge travelled to work in 2005, 2015 and 2025.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.',
    image: { url: CHART_SVG, expires_at: null },
    keywords: [],
    request_text: null,
    bullets: [],
    topic_code: 'travel',
    difficulty: 'B2',
  },
  {
    question_id: id(2),
    question_version_id: vid(2),
    program: 'ielts',
    task_type: 'ielts_task1_general',
    stem: 'You recently moved into a rented flat, and the heating has stopped working.\n\nWrite a letter to your landlord. Begin your letter as follows: Dear Mr Calloway,\n\nWrite at least 150 words.',
    image: null,
    keywords: [],
    request_text: null,
    bullets: [
      'describe the problem with the heating',
      'explain how it is affecting you',
      'say what you would like the landlord to do',
    ],
    topic_code: 'business',
    difficulty: 'B1',
  },
  {
    question_id: id(3),
    question_version_id: vid(3),
    program: 'ielts',
    task_type: 'ielts_task2',
    stem: 'Some people believe that university students should be required to do unpaid community work as part of their degree. Others think that this kind of work should be entirely voluntary.\n\nDiscuss both these views and give your own opinion. Write at least 250 words.',
    image: null,
    keywords: [],
    request_text: null,
    bullets: [],
    topic_code: 'education',
    difficulty: 'B2',
  },
  {
    question_id: id(4),
    question_version_id: vid(4),
    program: 'toeic',
    task_type: 'toeic_w_q1_5',
    stem: 'Write ONE sentence based on the picture. Use the TWO words or phrases shown below.',
    image: { url: CHART_SVG, expires_at: null },
    keywords: ['water', 'plant'],
    request_text: null,
    bullets: [],
    topic_code: 'office',
    difficulty: 'B1',
    word_limit: { min: 4, max: 40 },
  },
  {
    question_id: id(5),
    question_version_id: vid(5),
    program: 'toeic',
    task_type: 'toeic_w_q6_7',
    stem: 'Read the e-mail below. Respond to the e-mail as if you are a staff member at Brightline Supplies.',
    image: null,
    keywords: [],
    request_text:
      'From: Daniel Hale, Office Manager\nSubject: Staff training day\n\nWe are planning a staff training day for the last Friday of next month. Before we finalise the schedule, I would like to hear from you.',
    bullets: ['ask TWO questions about the training day', 'make ONE suggestion for a workshop topic'],
    topic_code: 'office',
    difficulty: 'B1',
    word_limit: { min: 50, max: 250 },
  },
  // Đợt 4 – HSK (cùng nội dung seed demo hskWritingDemoItems)
  {
    question_id: id(7),
    question_version_id: vid(7),
    program: 'hsk',
    task_type: 'hsk_w_sentence',
    stem: '用所给的词语造一个句子。\n情景：星期天上午，小明在家里收拾自己的房间。',
    image: null,
    keywords: ['打扫'],
    request_text: null,
    bullets: [],
    topic_code: null,
    difficulty: 'B1',
    word_limit: { min: 4, max: 40 },
  },
  {
    question_id: id(8),
    question_version_id: vid(8),
    program: 'hsk',
    task_type: 'hsk_w_essay',
    stem: '请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。',
    image: null,
    keywords: ['周末', '朋友', '公园', '放松', '天气'],
    request_text: null,
    bullets: [],
    topic_code: null,
    difficulty: 'B1',
    word_limit: { min: 60, max: 120 },
  },
  {
    question_id: id(6),
    question_version_id: vid(6),
    program: 'toeic',
    task_type: 'toeic_w_q8',
    stem: 'Some companies now allow employees to work four longer days each week instead of five regular days. Do you think this is a good idea? Give specific reasons or examples to support your opinion.',
    image: null,
    keywords: [],
    request_text: null,
    bullets: [],
    topic_code: 'office',
    difficulty: 'B2',
  },
];
const TASKS = MOCK_WRITING_TASKS;

/** D7: hướng dẫn + bài mẫu của tác giả trong mock (API thật lấy content.explanation / answer_key.model_answer của đề đã nộp) */
export const MOCK_AUTHOR_GUIDE = {
  writing: {
    vi: 'Yêu cầu: trả lời đúng câu hỏi của đề, đủ số từ tối thiểu.\nCách làm:\n1. Đọc kỹ đề, gạch ý chính.\n2. Lập dàn ý: mở bài – 2 đoạn thân – kết luận.\n3. Viết, rồi dành 3 phút soát lỗi.\nCụm từ hữu ích: On the one hand… / In conclusion…',
    en: 'Task: answer the exact question and meet the minimum word count.\nSteps:\n1. Underline the key ideas.\n2. Outline: intro – two body paragraphs – conclusion.\n3. Write, then proofread for 3 minutes.',
  },
  speaking: {
    vi: 'Yêu cầu: trả lời trực tiếp câu hỏi rồi mở rộng bằng lý do và ví dụ.\nCách làm:\n1. Câu trả lời chính.\n2. Lý do.\n3. Ví dụ cụ thể của bản thân.\nCụm từ hữu ích: The main reason is… / For example…',
    en: 'Task: answer directly, then extend with a reason and an example.\nSteps:\n1. Main answer.\n2. Reason.\n3. A personal example.',
  },
  modelAnswer: 'In my opinion, the benefits clearly outweigh the drawbacks. First, … Second, … In conclusion, …',
} as const;

const taskDto = (t: TaskSeed): Omit<WritingTask, 'my_last'> => {
  const def = WRITING_TASKS[t.task_type];
  return {
    ...t,
    section_code: def.section_code,
    scale: def.scale,
    max_score: def.max_score,
    time_limit_sec: def.time_sec,
    word_limit: t.word_limit ?? { min: def.min_words, max: def.max_words },
  };
};

/** Luật lỗi giả (trích nguyên văn để tô sáng) */
const RULES: Array<{
  re: RegExp;
  type: string;
  explanation: string;
  fix: (m: string) => string;
  severity: ErrorSpan['severity'];
}> = [
  {
    re: /\b(?:people|they|we|students) (?:is|was)\b/i,
    type: 'subject_verb_agreement',
    explanation: 'Chủ ngữ số nhiều cần động từ số nhiều.',
    fix: (m) => m.replace(/\bis\b/i, 'are').replace(/\bwas\b/i, 'were'),
    severity: 'major',
  },
  {
    re: /\bmore (?:better|easier|cheaper)\b/i,
    type: 'comparison',
    explanation: 'Không dùng "more" với tính từ đã có -er.',
    fix: (m) => m.replace(/^more\s+/i, ''),
    severity: 'moderate',
  },
  {
    re: /\ba (?=[aeiou]\w)\w+/i,
    type: 'article',
    explanation: 'Trước nguyên âm dùng "an".',
    fix: (m) => m.replace(/^a /i, 'an '),
    severity: 'minor',
  },
];

function gradeMock(
  s: MockSubmission,
  task: TaskSeed,
  previous: number | null,
): { result: GradingResult; corrections: string[] } {
  const def = WRITING_TASKS[task.task_type];
  const min = task.word_limit?.min && task.word_limit.min > 0 ? task.word_limit.min : def.min_words;
  const tooShort = min > 0 && s.word_count < min;
  const found = RULES.map((r) => ({ r, m: r.re.exec(s.text) })).filter((x) => x.m);
  const errors: ErrorSpan[] = found.map(({ r, m }, index) => ({
    index,
    span: locateQuote(s.text, m![0], 1),
    quote: m![0],
    type: r.type,
    severity: r.severity,
    explanation: r.explanation,
    suggestion_hidden: true,
    suggestion: null,
    grammar_topic_id: null,
    lesson_id: null,
    fix: null,
  }));
  const corrections = found.map(({ r, m }) => r.fix(m![0]));
  const nowIso = new Date().toISOString();
  if (def.scale === 'band') {
    const base = tooShort ? 5 : s.word_count >= min * 1.15 ? 6.5 : 6;
    const crit = {
      task: tooShort ? 5 : base,
      coherence_cohesion: base,
      lexical_resource: Math.min(9, base + 0.5),
      grammatical_range_accuracy: base - 0.5,
    };
    const mean = (crit.task + crit.coherence_cohesion + crit.lexical_resource + crit.grammatical_range_accuracy) / 4;
    const overall = Math.floor(mean) + (mean % 1 < 0.25 ? 0 : mean % 1 < 0.75 ? 0.5 : 1);
    const cf = (band: number, name: string) => ({
      band,
      strengths: [`${name}: ý chính rõ ràng.`],
      issues: [`${name}: cần ví dụ cụ thể hơn.`],
      how_to_improve: [`${name}: thêm một ví dụ cho mỗi luận điểm.`],
    });
    return {
      corrections,
      result: {
        id: `${s.id.slice(0, 24)}aaaaaaaaaaaa`,
        rubric_code: def.rubric_code,
        overall_score: overall,
        max_score: 9,
        scale: 'band',
        criterion_scores: crit,
        weakest_criterion: 'grammatical_range_accuracy',
        feedback: {
          summary: `Bài ${s.word_count} từ (tối thiểu ${min}) – ${tooShort ? 'chưa đủ độ dài nên Task Response bị giới hạn.' : 'đáp ứng yêu cầu cơ bản.'}`,
          by_criterion: {
            task: cf(crit.task, 'Task'),
            coherence_cohesion: cf(crit.coherence_cohesion, 'Coherence'),
            lexical_resource: cf(crit.lexical_resource, 'Lexical'),
            grammatical_range_accuracy: cf(crit.grammatical_range_accuracy, 'Grammar'),
          },
          fix_first: 'Sửa lỗi hoà hợp chủ ngữ – động từ trước, rồi thêm ví dụ cụ thể.',
          requirements_met: [],
        },
        flags: {
          off_topic: false,
          too_short: tooShort,
          memorized_template: false,
          language_mismatch: false,
          plagiarism_suspected: false,
        },
        warnings: tooShort ? ['too_short', 'low_confidence'] : [],
        errors,
        model_answer:
          'In recent years, this issue has attracted considerable debate. On the one hand, supporters argue that the change brings clear benefits; for instance, it can save time and money. On the other hand, critics point out several drawbacks.',
        model_answer_meta: {
          target_band: Math.min(8.5, overall + 1.5),
          highlights: [
            { phrase: 'attracted considerable debate', function: 'less common collocation' },
            { phrase: 'On the one hand', function: 'cohesive device' },
            { phrase: 'for instance', function: 'example signpost' },
          ],
        },
        pronunciation: null,
        connectors_used: [],
        confidence: tooShort ? 'low' : 'normal',
        is_estimate: true,
        previous_overall: previous,
        graded_at: nowIso,
      },
    };
  }
  const used = task.keywords.filter((k) =>
    s.text.toLowerCase().includes(k.slice(0, Math.max(3, k.length - 2)).toLowerCase()),
  );
  const all = task.keywords.length > 0 && used.length === task.keywords.length;
  const score =
    def.type === 'toeic_w_q1_5' || def.type === 'hsk_w_sentence'
      ? all
        ? 3
        : used.length
          ? 2
          : 1
      : def.type === 'hsk_w_essay'
        ? Math.min(5, (s.word_count >= 70 ? 3 : s.word_count >= 40 ? 2 : 1) + (all ? 2 : used.length ? 1 : 0))
        : def.type === 'toeic_w_q6_7'
          ? s.word_count >= 50
            ? 3
            : 2
          : s.word_count >= 300
            ? 4
            : s.word_count >= 150
              ? 3
              : 2;
  return {
    corrections,
    result: {
      id: `${s.id.slice(0, 24)}bbbbbbbbbbbb`,
      rubric_code: def.rubric_code,
      overall_score: Math.min(score, def.max_score),
      max_score: def.max_score,
      scale: 'points',
      criterion_scores: { score: Math.min(score, def.max_score) },
      weakest_criterion: null,
      feedback: {
        summary: `Điểm ${Math.min(score, def.max_score)}/${def.max_score} theo hướng dẫn chấm.`,
        by_criterion: {},
        fix_first: null,
        requirements_met:
          def.type === 'toeic_w_q1_5' || def.program === 'hsk'
            ? task.keywords.map((k) => ({ requirement: `Dùng từ "${k}"`, met: used.includes(k) }))
            : [{ requirement: 'Hoàn thành mọi yêu cầu', met: s.word_count >= 50 }],
      },
      flags: {
        off_topic: false,
        too_short: tooShort,
        memorized_template: false,
        language_mismatch: false,
        plagiarism_suspected: false,
      },
      warnings: tooShort ? ['too_short', 'low_confidence'] : [],
      errors,
      model_answer:
        def.type === 'toeic_w_q1_5'
          ? 'A woman is watering a plant next to the office window.'
          : 'Thank you for your message. I have two questions about the training day…',
      model_answer_meta: { target_band: null, highlights: [] },
      pronunciation: null,
      connectors_used: [],
      confidence: tooShort ? 'low' : 'normal',
      is_estimate: true,
      previous_overall: previous,
      graded_at: nowIso,
    },
  };
}

export function writingMock<R>(deps: WritingDeps<R>): { routes: R[] } {
  const { state, persist, route, json, error, uuid, nowIso, requireUser, isPro, openExamId, flagOn } = deps;
  const ws = (): MockWritingState => (state.writing ??= { submissions: {}, idem: {}, phrasingUsed: {} });
  const taskOf = (questionId: string) => TASKS.find((t) => t.question_id === questionId);
  const taskByVersion = (v: string) => TASKS.find((t) => t.question_version_id === v);
  const launched = (program: string) => program === 'toeic' || flagOn(`ff.catalog.program.${program}`);
  const costOf = (t: TaskSeed) => WRITING_TASKS[t.task_type].credits ?? 60;

  /** Chốt trạng thái khi đến hạn (job giả ~0,6 s) – trừ credit lúc chấm xong như API */
  const settle = (s: MockSubmission) => {
    if (s.result || s.fail || Date.now() < s.grade_at) return;
    if (s.kind === 'speaking' || s.kind === 'impromptu') {
      // C5: chấm giả bài nói (transcript mẫu / đoạn đọc to, phát âm tất định), trừ credit khi xong; Đợt 1: cả bài ngẫu hứng
      const st = speakingSeedOf(s.question_id)!;
      const cost = SPEAKING_TASKS[st.task_type].credits ?? 80;
      if (balanceOf(state, s.user_id) < cost) {
        s.fail = true;
        return;
      }
      const parent = s.parent_id ? ws().submissions[s.parent_id] : undefined;
      const g = mockSpeakingResult(s.id, st, parent?.result?.overall_score ?? null, s.duration_ms ?? null);
      s.result = g.result;
      s.text = g.transcript;
      s.graded_at = nowIso();
      addLedger(state, s.user_id, { delta: -cost, reason: 'consume', note: SPEAKING_TASKS[st.task_type].ai_task });
      persist();
      return;
    }
    const task = taskOf(s.question_id)!;
    const parent = s.parent_id ? ws().submissions[s.parent_id] : undefined;
    if (balanceOf(state, s.user_id) < costOf(task)) {
      s.fail = true;
      return;
    }
    const g = gradeMock(s, task, parent?.result?.overall_score ?? null);
    s.result = g.result;
    s.corrections = g.corrections;
    s.graded_at = nowIso();
    addLedger(state, s.user_id, {
      delta: -costOf(task),
      reason: 'consume',
      note: WRITING_TASKS[task.task_type].ai_task,
    });
    persist();
  };

  const toDto = (s: MockSubmission, summary = false): Submission => {
    settle(s);
    if (s.kind === 'speaking' || s.kind === 'impromptu') {
      const st = speakingSeedOf(s.question_id)!;
      return {
        id: s.id,
        program: s.program,
        kind: s.kind,
        status: s.fail
          ? 'failed'
          : s.result
            ? 'graded'
            : Date.now() - Date.parse(s.created_at) > 200
              ? 'processing'
              : 'queued',
        prompt: speakingTaskDto(st),
        text_body: summary || !s.result ? null : s.text,
        outline: null,
        recording_url: null,
        // D8: bài nói tiếng Nhật/Trung đếm theo chữ như API (unitCount)
        word_count: s.result ? (isCjk(s.text) ? unitCount(s.text) : s.text.split(/\s+/).length) : null,
        duration_ms: s.duration_ms,
        parent_submission_id: s.parent_id,
        result: s.result
          ? summary
            ? { ...s.result, errors: [], model_answer: null, model_answer_meta: null, pronunciation: null }
            : s.result
          : null,
        credits_charged: s.result ? (SPEAKING_TASKS[st.task_type].credits ?? 80) : null,
        error_code: s.fail ? 'insufficient_credits' : null,
        // D8: đề luyện nói JLPT có hướng dẫn + bài mẫu (chú âm) của tác giả như seed demo
        author_explanation: summary ? null : (st.author?.explanation ?? MOCK_AUTHOR_GUIDE.speaking),
        author_model_answer: summary ? null : (st.author?.model_answer ?? null),
        // D8 – HSKK: câu nghe + pinyin, pinyin bài mẫu chỉ mở sau khi nộp (như SubmissionsService.authorOf)
        author_meta: summary || !st.hskk ? null : st.hskk,
        created_at: s.created_at,
        graded_at: s.graded_at,
      };
    }
    const task = taskOf(s.question_id)!;
    const result = s.result
      ? {
          ...s.result,
          errors: summary
            ? []
            : s.result.errors.map((e) => {
                const fix = s.fixes[e.index];
                const revealed = !!fix && (fix.verdict === 'fixed' || fix.attempts >= 3);
                return {
                  ...e,
                  suggestion_hidden: !revealed,
                  suggestion: revealed ? (s.corrections[e.index] ?? null) : null,
                  fix: fix ? { verdict: fix.verdict, attempts: fix.attempts, last_rewrite: fix.last_rewrite } : null,
                };
              }),
          model_answer: summary ? null : s.result.model_answer,
          model_answer_meta: summary ? null : s.result.model_answer_meta,
        }
      : null;
    return {
      id: s.id,
      program: s.program,
      kind: 'writing',
      status: s.fail
        ? 'failed'
        : s.result
          ? 'graded'
          : Date.now() - Date.parse(s.created_at) > 200
            ? 'processing'
            : 'queued',
      prompt: taskDto(task),
      text_body: summary ? null : s.text,
      outline: summary ? null : (s.outline ?? null),
      recording_url: null,
      word_count: s.word_count,
      duration_ms: s.duration_ms,
      parent_submission_id: s.parent_id,
      result,
      credits_charged: s.result ? costOf(task) : null,
      error_code: s.fail ? 'insufficient_credits' : null,
      author_explanation: summary ? null : MOCK_AUTHOR_GUIDE.writing,
      author_model_answer: summary ? null : MOCK_AUTHOR_GUIDE.modelAnswer,
      created_at: s.created_at,
      graded_at: s.graded_at,
    };
  };

  const submit = (
    u: MockUserRecord,
    task: TaskSeed,
    body: { text_body?: string; time_spent_sec?: number; outline?: unknown },
    parentId: string | null,
    headers: Headers,
  ): Response => {
    const def = WRITING_TASKS[task.task_type];
    const exam = openExamId(u.id);
    if (exam) return error(403, 'exam_mode_locked', 'Exam in progress', { attempt_id: exam });
    if (!isPro(u))
      return error(403, 'forbidden', 'Feature requires an upgrade', {
        feature: 'grade_writing',
        program: task.program,
        gate: 'grade_writing',
        upgrade: true,
      });
    const text = String(body.text_body ?? '');
    const words = countEssayWords(text);
    if (words < def.accept_min_words)
      return error(400, 'validation_failed', 'Too short', {
        reason: 'text_too_short',
        min_words: def.accept_min_words,
        word_count: words,
      });
    if (def.max_words !== null && words > def.max_words)
      return error(400, 'validation_failed', 'Too long', {
        reason: 'text_too_long',
        max_words: def.max_words,
        word_count: words,
      });
    const cost = costOf(task);
    if (balanceOf(state, u.id) < cost)
      return error(402, 'insufficient_credits', 'Not enough credits', {
        required: cost,
        balance: balanceOf(state, u.id),
      });
    const key = headers.get('Idempotency-Key');
    const fingerprint = JSON.stringify({ q: task.question_version_id, text, parentId });
    if (key) {
      const prior = ws().idem[`${u.id}|${key}`];
      if (prior && prior.body !== fingerprint)
        return error(409, 'conflict', 'Idempotency-Key reused', {
          reason: 'idempotency_key_reused',
          submission_id: prior.id,
        });
      if (prior) return json(202, toDto(ws().submissions[prior.id]!));
    }
    const outline = body.outline === undefined ? null : writingOutlineSchema.safeParse(body.outline);
    if (outline && !outline.success)
      return error(400, 'validation_failed', 'Invalid outline', {
        issues: outline.error.issues.map((i) => ({ path: `outline.${i.path.join('.')}`, message: i.message })),
      });
    const s: MockSubmission = {
      id: uuid(),
      user_id: u.id,
      program: task.program,
      question_id: task.question_id,
      text,
      outline: outline ? outline.data : null,
      word_count: words,
      duration_ms: body.time_spent_sec ? body.time_spent_sec * 1000 : null,
      parent_id: parentId,
      created_at: nowIso(),
      grade_at: Date.now() + 600,
      graded_at: null,
      result: null,
      corrections: [],
      fixes: {},
      fail: false,
    };
    ws().submissions[s.id] = s;
    if (key) ws().idem[`${u.id}|${key}`] = { id: s.id, body: fingerprint };
    persist();
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const dto = toDto(s);
        emitTo(state, u.id, 'submission.graded', {
          submission_id: s.id,
          status: dto.status,
          overall_score: dto.result?.overall_score ?? null,
          error_code: dto.error_code,
        });
      }, 700);
    }
    return json(202, toDto(s));
  };

  /** C5: nộp bài nói – ghi âm (mock upload) của người học đã PUT, chưa dùng */
  const submitSpeaking = (
    u: MockUserRecord,
    st: (typeof MOCK_SPEAKING_TASKS)[number],
    recordingId: string | undefined,
    parentId: string | null,
    kind: 'speaking' | 'impromptu' = 'speaking',
  ): Response => {
    const exam = openExamId(u.id);
    if (exam) return error(403, 'exam_mode_locked', 'Exam in progress', { attempt_id: exam });
    if (!isPro(u))
      return error(403, 'forbidden', 'Feature requires an upgrade', {
        feature: 'grade_speaking',
        program: st.program,
        gate: 'grade_speaking',
        upgrade: true,
      });
    const up = recordingId
      ? (
          state as {
            s12?: { uploads?: Record<string, { user_id: string; uploaded: boolean; duration_ms?: number | null }> };
          }
        ).s12?.uploads?.[recordingId]
      : undefined;
    if (!up || up.user_id !== u.id) return error(404, 'not_found', 'recording not found');
    if (!up.uploaded) return error(400, 'validation_failed', 'Upload first', { reason: 'recording_not_uploaded' });
    if (Object.values(ws().submissions).some((x) => x.recording_id === recordingId))
      return error(409, 'conflict', 'Recording already submitted', { reason: 'recording_in_use' });
    const s: MockSubmission = {
      id: uuid(),
      kind,
      recording_id: recordingId!,
      user_id: u.id,
      program: st.program,
      question_id: st.question_id,
      text: '',
      word_count: 0,
      duration_ms: up.duration_ms ?? null,
      parent_id: parentId,
      created_at: nowIso(),
      grade_at: Date.now() + 600,
      graded_at: null,
      result: null,
      corrections: [],
      fixes: {},
      fail: false,
    };
    ws().submissions[s.id] = s;
    persist();
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const dto = toDto(s);
        emitTo(state, u.id, 'submission.graded', {
          submission_id: s.id,
          status: dto.status,
          overall_score: dto.result?.overall_score ?? null,
          error_code: dto.error_code,
        });
      }, 700);
    }
    return json(202, toDto(s));
  };

  const routes: R[] = [
    route('GET', '/programs/{program}/writing-tasks', ({ params, url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!launched(params.program!)) return json(200, { data: [], next_cursor: null });
      const type = url.searchParams.get('task_type') as WritingTaskType | null;
      const mine = Object.values(ws().submissions)
        .filter((s) => s.user_id === u.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const data = TASKS.filter((t) => t.program === params.program && (!type || t.task_type === type)).map((t) => {
        const last = mine.find((s) => s.question_id === t.question_id);
        const dto = last ? toDto(last, true) : null;
        return {
          ...taskDto(t),
          my_last: dto
            ? {
                submission_id: dto.id,
                status: dto.status,
                overall_score: dto.result?.overall_score ?? null,
                created_at: dto.created_at,
              }
            : null,
        };
      });
      return json(200, { data, next_cursor: null });
    }),
    route('GET', '/writing-tasks/{questionId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const t = taskOf(params.questionId!);
      if (!t || !launched(t.program)) return error(404, 'not_found', 'writing_task not found');
      return json(200, { ...taskDto(t), my_last: null });
    }),
    route('POST', '/submissions', ({ body, headers }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const b = (body ?? {}) as {
        kind?: string;
        prompt_ref_type?: string;
        prompt_ref_id?: string;
        text_body?: string;
        time_spent_sec?: number;
        recording_id?: string;
        outline?: unknown;
      };
      if (b.kind === 'impromptu') {
        if (!flagOn('ff.grading.speaking'))
          return error(503, 'feature_disabled', 'Feature disabled', { flag: 'ff.grading.speaking' });
        if (b.prompt_ref_type !== 'impromptu_prompt')
          return error(400, 'validation_failed', 'prompt_ref_type = impromptu_prompt is required', {
            reason: 'unsupported',
          });
        const st = MOCK_IMPROMPTU.find((x) => x.question_version_id === b.prompt_ref_id);
        if (!st) return error(404, 'not_found', 'impromptu_prompt not found');
        return submitSpeaking(u, st, b.recording_id, null, 'impromptu');
      }
      if (b.kind === 'speaking') {
        if (!flagOn('ff.grading.speaking'))
          return error(503, 'feature_disabled', 'Feature disabled', { flag: 'ff.grading.speaking' });
        const st = MOCK_SPEAKING_TASKS.find((x) => x.question_version_id === b.prompt_ref_id);
        if (!st) return error(404, 'not_found', 'speaking_task not found');
        // D8: luyện nói JLPT – cờ ra mắt tối như API (503, không tiêu lượt)
        if (isCjkSpeakingProgram(st.program) && !flagOn(CJK_SPEAKING_FLAG))
          return error(503, 'feature_disabled', 'Feature disabled', { flag: CJK_SPEAKING_FLAG, message_key: 'errors.feature_disabled', retry_after_sec: 60 });
        return submitSpeaking(u, st, b.recording_id, null);
      }
      if (b.kind !== 'writing') return error(400, 'validation_failed', 'Unsupported kind', { reason: 'unsupported' });
      const task = b.prompt_ref_id ? taskByVersion(b.prompt_ref_id) : undefined;
      if (!task) return error(404, 'not_found', 'writing_task not found');
      return submit(u, task, b, null, headers);
    }),
    route('POST', '/submissions/{submissionId}/redo', ({ params, body, headers }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const parent = ws().submissions[params.submissionId!];
      if (!parent || parent.user_id !== u.id) return error(404, 'not_found', 'submission not found');
      if (parent.kind === 'speaking' || parent.kind === 'impromptu')
        return submitSpeaking(
          u,
          speakingSeedOf(parent.question_id)!,
          (body as { recording_id?: string } | null)?.recording_id,
          parent.id,
          parent.kind,
        );
      return submit(u, taskOf(parent.question_id)!, body ?? {}, parent.id, headers);
    }),
    route('GET', '/submissions/{submissionId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = ws().submissions[params.submissionId!];
      if (!s || s.user_id !== u.id) return error(404, 'not_found', 'submission not found');
      return json(200, toDto(s));
    }),
    route('GET', '/me/submissions', ({ url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const program = url.searchParams.get('program');
      const qid = url.searchParams.get('question_id');
      const kind = url.searchParams.get('kind');
      const list = Object.values(ws().submissions)
        .filter(
          (s) =>
            s.user_id === u.id &&
            (!program || s.program === program) &&
            (!qid || s.question_id === qid) &&
            (!kind || (s.kind ?? 'writing') === kind),
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((s) => toDto(s, true));
      return json(200, { data: list, next_cursor: null });
    }),
    route('POST', '/grading-results/{resultId}/phrasing-fixes', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = Object.values(ws().submissions).find((x) => x.result?.id === params.resultId && x.user_id === u.id);
      if (!s || !s.result) return error(404, 'not_found', 'grading_result not found');
      const exam = openExamId(u.id);
      if (exam) return error(403, 'exam_mode_locked', 'Exam in progress', { attempt_id: exam });
      const b = (body ?? {}) as { error_index?: number; user_rewrite?: string };
      const err = s.result.errors.find((e) => e.index === b.error_index);
      if (!err) return error(400, 'validation_failed', 'Invalid error_index', { reason: 'invalid_error_index' });
      if (balanceOf(state, u.id) < 2)
        return error(402, 'insufficient_credits', 'Not enough credits', {
          required: 2,
          balance: balanceOf(state, u.id),
        });
      const rewrite = String(b.user_rewrite ?? '').trim();
      const correction = s.corrections[err.index] ?? '';
      const verdict =
        correction && rewrite.toLowerCase().includes(correction.toLowerCase())
          ? 'fixed'
          : rewrite.toLowerCase().includes(err.quote.toLowerCase())
            ? 'not_yet'
            : 'partly';
      const prev = s.fixes[err.index];
      const attempts = (prev?.attempts ?? 0) + 1;
      s.fixes[err.index] = { verdict: prev?.verdict === 'fixed' ? 'fixed' : verdict, attempts, last_rewrite: rewrite };
      const used = (ws().phrasingUsed[u.id] ?? 0) + 1;
      ws().phrasingUsed[u.id] = used;
      addLedger(state, u.id, { delta: -2, reason: 'consume', note: 'upgrade_phrasing' });
      persist();
      const revealed = verdict === 'fixed' || attempts >= 3;
      return json(200, {
        verdict,
        note:
          verdict === 'fixed'
            ? 'Bạn đã sửa đúng lỗi.'
            : verdict === 'partly'
              ? 'Câu đã tốt hơn nhưng lỗi được đánh dấu chưa sửa hết.'
              : 'Lỗi được đánh dấu vẫn còn trong câu.',
        remaining_issue: verdict === 'fixed' ? null : err.type,
        suggestion: revealed ? correction : null,
        attempts,
        remaining_today: Math.max(0, 50 - used),
      });
    }),
  ];
  return { routes };
}
