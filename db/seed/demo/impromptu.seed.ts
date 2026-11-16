/* eslint-disable no-console -- seed CLI in tiến độ ra stdout như các seed demo khác */
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { speakingContentSchema, type ImpromptuTopicGroup, type QuestionContent } from '@allingo/schemas';
import type { Db } from '../../src/client.js';
import { catalogSections, catalogTopics } from '../../drizzle/schema/index.js';
import { loadSeededQuestions, upsertSeedQuestion, type SeedContext } from './seed-helpers.js';

/**
 * Đợt 1 – đề Speaking NGẪU HỨNG tự biên soạn (source = 'human', CLAUDE.md §10): câu `speaking` có khối `impromptu` (nhóm chủ đề,
 * khung trả lời, cụm từ, từ nối) – chỉ đến qua POST /impromptu/draw. IELTS Part 1/3: MỖI đề một câu hỏi (luyện trả lời từng câu –
 * S183), Part 2: cue card; TOEIC Q11: nêu ý kiến. Khung/cụm từ theo Part, thêm cụm riêng theo đề.
 */
export const IMPROMPTU_TEST_CODE = 'impromptu-demo';

type Part = 'part1' | 'part2' | 'part3' | 'toeic_q11';
interface Item {
  part: Part;
  group: ImpromptuTopicGroup;
  text: string;
  cue?: string[];
  phrases?: string[];
}

const PART: Record<Part, { program: 'ielts' | 'toeic'; section: string; taskType: string; prep: number; resp: number; rubric: string; framework: { name: string; hints: string[] }; phrases: string[]; connectors: string[] }> = {
  part1: {
    program: 'ielts',
    section: 'speaking_part1',
    taskType: 'ielts_part1',
    prep: 0,
    resp: 40,
    rubric: 'grade_speaking_ielts',
    framework: { name: 'ARE', hints: ['Answer: trả lời thẳng câu hỏi trong 1 câu', 'Reason: nêu một lý do', 'Example: thêm một ví dụ ngắn của bản thân'] },
    phrases: ['To be honest, …', 'I would say that …', 'The main reason is that …'],
    connectors: ['because', 'for example', 'actually', 'so'],
  },
  part2: {
    program: 'ielts',
    section: 'speaking_part2',
    taskType: 'ielts_part2',
    prep: 60,
    resp: 120,
    rubric: 'grade_speaking_ielts',
    framework: { name: 'PPF', hints: ['Past: bối cảnh – chuyện xảy ra khi nào, ở đâu', 'Present: hiện tại bạn nghĩ/cảm thấy thế nào', 'Future: điều bạn mong muốn hoặc dự định', 'Trả lời đủ các ý trên cue card theo thứ tự'] },
    phrases: ['I would like to talk about …', 'What made it special was …', 'Looking back, I realise …'],
    connectors: ['first of all', 'after that', 'eventually', 'as a result', 'overall'],
  },
  part3: {
    program: 'ielts',
    section: 'speaking_part3',
    taskType: 'ielts_part3',
    prep: 0,
    resp: 60,
    rubric: 'grade_speaking_ielts',
    framework: { name: 'OREC', hints: ['Opinion: nêu quan điểm rõ ràng', 'Reason: giải thích vì sao', 'Example: ví dụ trong xã hội / đất nước bạn', 'Contrast: nhắc góc nhìn ngược lại rồi chốt'] },
    phrases: ['It depends on …', 'One possible explanation is that …', 'On the other hand, some people argue that …'],
    connectors: ['however', 'whereas', 'in addition', 'that is why', 'in the long run'],
  },
  toeic_q11: {
    program: 'toeic',
    section: 'speaking_q11',
    taskType: 'toeic_s_q11',
    prep: 45,
    resp: 60,
    rubric: 'grade_speaking_toeic',
    framework: { name: 'OREO', hints: ['Opinion: chọn một phía ngay câu đầu', 'Reason: hai lý do rõ ràng', 'Example: một ví dụ ở nơi làm việc', 'Opinion: nhắc lại quan điểm ở câu cuối'] },
    phrases: ['In my opinion, …', 'From my experience at work, …', 'For these reasons, I believe …'],
    connectors: ['first', 'second', 'for instance', 'therefore', 'in conclusion'],
  },
};

const ITEMS: Item[] = [
  // IELTS Part 1 – một câu hỏi
  { part: 'part1', group: 'work_study', text: 'Do you work or are you a student?' },
  { part: 'part1', group: 'work_study', text: 'What is the most difficult part of your studies or your job?' },
  { part: 'part1', group: 'places', text: 'What is your favourite place in your neighbourhood?', phrases: ['It is within walking distance of …'] },
  { part: 'part1', group: 'places', text: 'Would you like to live in a different city in the future?' },
  { part: 'part1', group: 'leisure', text: 'How do you usually spend your weekends?', phrases: ['I tend to …', 'Every now and then, …'] },
  { part: 'part1', group: 'leisure', text: 'Do you prefer watching films at home or at the cinema?' },
  { part: 'part1', group: 'technology', text: 'How often do you use your phone during the day?' },
  { part: 'part1', group: 'technology', text: 'Is there an app you could not live without?' },
  { part: 'part1', group: 'objects', text: 'Do you keep any old things from your childhood?' },
  { part: 'part1', group: 'people', text: 'Who do you usually spend your free time with?' },
  // IELTS Part 2 – cue card
  { part: 'part2', group: 'people', text: 'Describe a teacher who has influenced you.', cue: ['who this teacher was', 'what subject he or she taught', 'how he or she taught', 'and explain why this teacher influenced you'] },
  { part: 'part2', group: 'places', text: 'Describe a quiet place where you like to relax.', cue: ['where it is', 'how often you go there', 'what you do there', 'and explain why you find it relaxing'] },
  { part: 'part2', group: 'objects', text: 'Describe a gift you received that was useful.', cue: ['what the gift was', 'who gave it to you', 'when you received it', 'and explain why it was useful'], phrases: ['It came in handy when …'] },
  { part: 'part2', group: 'experiences', text: 'Describe a time when you helped someone.', cue: ['who you helped', 'what the situation was', 'how you helped', 'and explain how you felt afterwards'] },
  { part: 'part2', group: 'experiences', text: 'Describe a trip that did not go as planned.', cue: ['where you were going', 'what went wrong', 'how you dealt with it', 'and explain what you learned from it'] },
  { part: 'part2', group: 'leisure', text: 'Describe a skill you would like to learn in your free time.', cue: ['what the skill is', 'why you want to learn it', 'how you would learn it', 'and explain how it would change your life'] },
  { part: 'part2', group: 'technology', text: 'Describe a piece of technology that makes your life easier.', cue: ['what it is', 'when you started using it', 'how you use it', 'and explain why it makes your life easier'] },
  { part: 'part2', group: 'work_study', text: 'Describe a project you worked on with other people.', cue: ['what the project was', 'who you worked with', 'what your role was', 'and explain whether it was successful'] },
  // IELTS Part 3 – một câu hỏi thảo luận
  { part: 'part3', group: 'society', text: 'Why do some people prefer to live in big cities rather than in the countryside?' },
  { part: 'part3', group: 'society', text: 'Should young people be required to do volunteer work?', phrases: ['There is a strong case for …'] },
  { part: 'part3', group: 'technology', text: 'How has technology changed the way families spend time together?' },
  { part: 'part3', group: 'technology', text: 'Do you think people will still read printed books in the future?' },
  { part: 'part3', group: 'work_study', text: 'What qualities make someone a good leader at work?' },
  { part: 'part3', group: 'work_study', text: 'Is it better to study a subject you enjoy or one that leads to a well-paid job?' },
  { part: 'part3', group: 'places', text: 'What can local governments do to make public spaces more attractive?' },
  { part: 'part3', group: 'people', text: 'Why do people often admire famous athletes?' },
  // TOEIC Q11 – nêu ý kiến
  { part: 'toeic_q11', group: 'work_study', text: 'Some companies allow employees to work from home several days a week. Do you think this is a good policy? Give reasons and examples to support your opinion.' },
  { part: 'toeic_q11', group: 'work_study', text: 'Is it better for a new employee to receive training from a supervisor or from an experienced co-worker? Give reasons for your answer.' },
  { part: 'toeic_q11', group: 'technology', text: 'Do you agree or disagree that video meetings are as effective as face-to-face meetings? Give reasons and examples.' },
  { part: 'toeic_q11', group: 'society', text: 'Should businesses spend more money on environmentally friendly products even if prices rise? Explain your opinion.' },
];

export function impromptuItems(): Array<{ key: string; program: 'ielts' | 'toeic'; section: string; group: ImpromptuTopicGroup; content: QuestionContent }> {
  const counter: Record<string, number> = {};
  return ITEMS.map((it) => {
    const def = PART[it.part];
    counter[it.part] = (counter[it.part] ?? 0) + 1;
    const raw: Omit<z.input<typeof speakingContentSchema>, 'type'> = {
      stem: it.text,
      task_type: def.taskType,
      prep_seconds: def.prep,
      response_seconds: def.resp,
      rubric_code: def.rubric,
      cue_points: it.cue ?? [],
      tags: ['impromptu'],
      impromptu: { topic_group: it.group, framework: def.framework, useful_phrases: [...def.phrases, ...(it.phrases ?? [])], connectors: def.connectors },
    };
    return { key: `impromptu-${it.part}-${String(counter[it.part]).padStart(2, '0')}`, program: def.program, section: def.section, group: it.group, content: speakingContentSchema.parse({ type: 'speaking', ...raw }) };
  });
}

/** Nhóm chủ đề ngẫu hứng → chủ đề catalog gần nhất (lọc/thống kê; không bắt buộc) */
const TOPIC_OF: Partial<Record<ImpromptuTopicGroup, string>> = { work_study: 'office', technology: 'technology', places: 'travel', leisure: 'health' };

export async function seedImpromptuDemo(db: Db, adminId: string): Promise<number> {
  const items = impromptuItems();
  const existing = await loadSeededQuestions(db, items.map((i) => i.key));
  const topics = await db.select({ id: catalogTopics.id, code: catalogTopics.code }).from(catalogTopics);
  for (const program of ['ielts', 'toeic'] as const) {
    const sections = await db.select({ id: catalogSections.id, code: catalogSections.code }).from(catalogSections).where(eq(catalogSections.programCode, program));
    const ctx: SeedContext = { adminId, sectionId: new Map(sections.map((s) => [s.code, s.id])), subskillId: new Map(), topicId: new Map(topics.map((t) => [t.code, t.id])) };
    for (const [i, it] of items.filter((x) => x.program === program).entries()) {
      await upsertSeedQuestion(db, ctx, existing, { key: it.key, number: i + 1, section: it.section, passageId: null, difficulty: 'B1', topic: TOPIC_OF[it.group], content: it.content, testCode: IMPROMPTU_TEST_CODE, changeNote: 'seed demo – Đợt 1 impromptu speaking', program });
    }
  }
  console.log(`[seed:demo] ${IMPROMPTU_TEST_CODE} questions=${items.length} (ielts + toeic, source=human)`);
  return items.length;
}
