/* eslint-disable no-console -- seed CLI in tiến độ ra stdout như các seed demo khác */
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { essayContentSchema, type QuestionContent } from '@allingo/schemas';
import type { Db } from '../../src/client.js';
import { billingEntitlements, billingPlans, catalogSections, catalogTopics } from '../../drizzle/schema/index.js';
import { ensureSeedMedia, loadSeededQuestions, upsertSeedQuestion, type SeedContext } from './seed-helpers.js';
import type { SeedMediaSource } from './listening-01.seed.js';

/**
 * C4 – đề Writing mẫu (luyện chấm AI): IELTS Task 1 Academic (biểu đồ cột tự vẽ), Task 1 General (thư), Task 2 ×2;
 * TOEIC Q1–5 (tranh tự vẽ + 2 từ bắt buộc) ×2, Q6–7 (trả lời e-mail), Q8 (luận ý kiến).
 * Nội dung TỰ BIÊN SOẠN (source = 'human'), tên người/công ty/thành phố hư cấu – KHÔNG sao chép đề IELTS/ETS (CLAUDE.md §10).
 * Đề đứng riêng (không thuộc bộ đề) – GET /programs/{program}/writing-tasks liệt kê theo section writing_*.
 */

export const WRITING_DEMO_TEST_CODE = 'writing-demo';

// ----------------------------------------------------------------------------- SVG tự vẽ
/** Số liệu biểu đồ Task 1 – nguồn DUY NHẤT cho AI (image_description) và cho SVG */
const COMMUTE = {
  years: ['2005', '2015', '2025'],
  series: [
    { label: 'Car', color: '#1f4e79', values: [58, 49, 37] },
    { label: 'Bus', color: '#e0a526', values: [22, 26, 24] },
    { label: 'Bicycle', color: '#3c8d5a', values: [8, 14, 27] },
  ],
} as const;

export function commuteChartSvg(): string {
  const W = 640;
  const H = 400;
  const left = 60;
  const bottom = 340;
  const top = 50;
  const max = 60;
  const groupW = 170;
  const barW = 40;
  const y = (v: number) => bottom - ((bottom - top) * v) / max;
  const grid = [0, 10, 20, 30, 40, 50, 60]
    .map(
      (v) =>
        `<line x1="${left}" y1="${y(v)}" x2="${W - 20}" y2="${y(v)}" stroke="#d9dde3"/><text x="${left - 8}" y="${y(v) + 4}" font-size="12" text-anchor="end" fill="#444">${v}%</text>`,
    )
    .join('');
  const bars = COMMUTE.years
    .map((yr, gi) => {
      const gx = left + 30 + gi * groupW;
      const rects = COMMUTE.series
        .map((s, si) => {
          const v = s.values[gi]!;
          const x = gx + si * (barW + 6);
          return `<rect x="${x}" y="${y(v)}" width="${barW}" height="${bottom - y(v)}" fill="${s.color}"/><text x="${x + barW / 2}" y="${y(v) - 5}" font-size="11" text-anchor="middle" fill="#222">${v}</text>`;
        })
        .join('');
      return `${rects}<text x="${gx + (3 * barW + 12) / 2}" y="${bottom + 20}" font-size="13" text-anchor="middle" fill="#222">${yr}</text>`;
    })
    .join('');
  const legend = COMMUTE.series
    .map(
      (s, i) =>
        `<rect x="${left + 20 + i * 120}" y="${H - 28}" width="14" height="14" fill="${s.color}"/><text x="${left + 40 + i * 120}" y="${H - 16}" font-size="13" fill="#222">${s.label}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Commuting by transport type in Norbridge, 2005–2025"><rect width="${W}" height="${H}" fill="#ffffff"/><text x="${W / 2}" y="26" font-size="15" font-weight="bold" text-anchor="middle" fill="#111">Main way of commuting to work in Norbridge (% of workers)</text>${grid}<line x1="${left}" y1="${bottom}" x2="${W - 20}" y2="${bottom}" stroke="#555"/>${bars}${legend}</svg>`;
}

const COMMUTE_DESCRIPTION = [
  'Bar chart, title "Main way of commuting to work in Norbridge (% of workers)", years 2005, 2015, 2025.',
  ...COMMUTE.series.map((s) => `${s.label}: ${COMMUTE.years.map((yr, i) => `${yr} = ${s.values[i]}%`).join(', ')}.`),
  'Car falls steadily; bus rises slightly then dips; bicycle more than triples and almost reaches car by 2025.',
].join(' ');

/** Tranh TOEIC Q1–5 #1: người phụ nữ tưới cây cạnh cửa sổ văn phòng */
export const OFFICE_PLANT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" width="480" height="320" role="img" aria-label="A woman watering a plant by an office window"><rect width="480" height="320" fill="#f4f6f8"/><rect x="250" y="30" width="200" height="150" fill="#cfe6f7" stroke="#7a8a99" stroke-width="4"/><line x1="350" y1="30" x2="350" y2="180" stroke="#7a8a99" stroke-width="4"/><rect x="0" y="250" width="480" height="70" fill="#c9b79c"/><rect x="40" y="200" width="160" height="12" fill="#8a6d4b"/><rect x="50" y="212" width="10" height="40" fill="#8a6d4b"/><rect x="180" y="212" width="10" height="40" fill="#8a6d4b"/><rect x="70" y="170" width="60" height="30" fill="#333d48"/><rect x="300" y="205" width="50" height="45" fill="#b5542f"/><path d="M325 205 C305 170 300 150 310 130 M325 205 C330 165 340 145 355 135 M325 205 C320 175 325 160 330 140" stroke="#3c8d5a" stroke-width="6" fill="none"/><circle cx="230" cy="105" r="18" fill="#e8b98f"/><path d="M212 100 C212 80 248 80 248 100" fill="#4a2f22"/><rect x="215" y="123" width="30" height="70" rx="8" fill="#5b7fb5"/><rect x="215" y="193" width="12" height="57" fill="#2f3b4c"/><rect x="233" y="193" width="12" height="57" fill="#2f3b4c"/><path d="M245 140 L275 165" stroke="#e8b98f" stroke-width="8"/><path d="M268 158 L298 158 L290 175 L272 175 Z" fill="#6aa7c7"/><path d="M298 160 L318 178" stroke="#6aa7c7" stroke-width="4"/><path d="M318 182 L322 192 M314 186 L316 196" stroke="#6aa7c7" stroke-width="2"/></svg>`;

/** Tranh TOEIC Q1–5 #2: hai người khiêng thùng lên xe tải */
export const DELIVERY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" width="480" height="320" role="img" aria-label="Two workers carrying a box into a delivery truck"><rect width="480" height="320" fill="#eef1f4"/><rect x="0" y="260" width="480" height="60" fill="#9aa3ad"/><rect x="260" y="90" width="200" height="150" fill="#ffffff" stroke="#556" stroke-width="4"/><rect x="270" y="100" width="180" height="130" fill="#3b4652"/><circle cx="300" cy="255" r="22" fill="#222"/><circle cx="420" cy="255" r="22" fill="#222"/><rect x="150" y="160" width="90" height="60" fill="#c79a5b" stroke="#8a6534" stroke-width="3"/><line x1="150" y1="190" x2="240" y2="190" stroke="#8a6534" stroke-width="2"/><circle cx="120" cy="120" r="16" fill="#c98f63"/><rect x="104" y="136" width="32" height="64" rx="8" fill="#e07b2d"/><rect x="106" y="200" width="12" height="60" fill="#2f3b4c"/><rect x="122" y="200" width="12" height="60" fill="#2f3b4c"/><path d="M134 150 L152 170" stroke="#c98f63" stroke-width="8"/><circle cx="268" cy="118" r="16" fill="#e8b98f"/><rect x="252" y="134" width="32" height="64" rx="8" fill="#e07b2d"/><path d="M254 150 L238 170" stroke="#e8b98f" stroke-width="8"/><rect x="254" y="198" width="12" height="40" fill="#2f3b4c"/><rect x="270" y="198" width="12" height="40" fill="#2f3b4c"/></svg>`;

const CHART_ALT = {
  vi: 'Biểu đồ cột: phương tiện đi làm ở thành phố Norbridge (2005, 2015, 2025)',
  en: 'Bar chart: commuting by car, bus and bicycle in Norbridge (2005, 2015, 2025)',
};
const PLANT_ALT = {
  vi: 'Một người phụ nữ đang tưới cây cạnh cửa sổ văn phòng',
  en: 'A woman watering a plant by an office window',
};
const DELIVERY_ALT = {
  vi: 'Hai nhân viên khiêng một thùng hàng lên xe tải',
  en: 'Two workers carrying a box into a delivery truck',
};

/** Nguồn media cho seed:media (apps/api/scripts/seed-media.ts) */
export function writingDemoMediaSources(): Map<string, SeedMediaSource> {
  return new Map<string, SeedMediaSource>([
    ['writing-demo:commute-chart', { type: 'svg', svg: commuteChartSvg(), alt: CHART_ALT }],
    ['writing-demo:office-plant', { type: 'svg', svg: OFFICE_PLANT_SVG, alt: PLANT_ALT }],
    ['writing-demo:delivery', { type: 'svg', svg: DELIVERY_SVG, alt: DELIVERY_ALT }],
  ]);
}

// ----------------------------------------------------------------------------- Nội dung đề
interface WritingDemoItem {
  key: string;
  program: 'ielts' | 'toeic';
  section: string;
  topic: string;
  difficulty: 'B1' | 'B2';
  content: QuestionContent;
}

export function writingDemoItems(ids: { chart: string; plant: string; delivery: string }): WritingDemoItem[] {
  // Dạng đầu vào của essayContentSchema (answer_key/tags có mặc định) – upsertSeedQuestion parse lại bằng questionContentSchema
  const essay = (c: Omit<z.input<typeof essayContentSchema>, 'type'>): QuestionContent =>
    essayContentSchema.parse({ type: 'essay', ...c });
  return [
    {
      key: 'writing-demo-ielts-t1-academic-commute',
      program: 'ielts',
      section: 'writing_task1',
      topic: 'travel',
      difficulty: 'B2',
      content: essay({
        stem: 'The bar chart below shows the main way workers in the city of Norbridge travelled to work in 2005, 2015 and 2025.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.',
        task_type: 'ielts_task1_academic',
        word_limit: { min: 150 },
        time_limit_sec: 1200,
        rubric_code: 'grade_writing_ielts',
        image_asset_id: ids.chart,
        image_description: COMMUTE_DESCRIPTION,
        answer_key: { notes: 'Overview: car share falls, bicycle share more than triples; bus roughly stable.' },
        tags: ['writing:task1', 'chart:bar'],
      }),
    },
    {
      key: 'writing-demo-ielts-t1-general-heating',
      program: 'ielts',
      section: 'writing_task1',
      topic: 'business',
      difficulty: 'B1',
      content: essay({
        stem: 'You recently moved into a rented flat, and the heating has stopped working.\n\nWrite a letter to your landlord. Begin your letter as follows: Dear Mr Calloway,\n\nWrite at least 150 words.',
        task_type: 'ielts_task1_general',
        word_limit: { min: 150 },
        time_limit_sec: 1200,
        rubric_code: 'grade_writing_ielts',
        bullets: [
          'describe the problem with the heating',
          'explain how it is affecting you',
          'say what you would like the landlord to do',
        ],
        answer_key: { notes: 'Semi-formal tone; all three bullet points must be covered.' },
        tags: ['writing:task1', 'letter:semi_formal'],
      }),
    },
    {
      key: 'writing-demo-ielts-t2-community-service',
      program: 'ielts',
      section: 'writing_task2',
      topic: 'education',
      difficulty: 'B2',
      content: essay({
        stem: 'Some people believe that university students should be required to do unpaid community work as part of their degree. Others think that this kind of work should be entirely voluntary.\n\nDiscuss both these views and give your own opinion.\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words.',
        task_type: 'ielts_task2',
        word_limit: { min: 250 },
        time_limit_sec: 2400,
        rubric_code: 'grade_writing_ielts',
        tags: ['writing:task2', 'essay:discuss_both_views'],
      }),
    },
    {
      key: 'writing-demo-ielts-t2-car-free-centres',
      program: 'ielts',
      section: 'writing_task2',
      topic: 'travel',
      difficulty: 'B2',
      content: essay({
        stem: 'A growing number of cities are banning private cars from their central areas.\n\nDo the advantages of this policy outweigh the disadvantages?\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words.',
        task_type: 'ielts_task2',
        word_limit: { min: 250 },
        time_limit_sec: 2400,
        rubric_code: 'grade_writing_ielts',
        tags: ['writing:task2', 'essay:advantages_disadvantages'],
      }),
    },
    {
      key: 'writing-demo-toeic-q1-plant',
      program: 'toeic',
      section: 'writing_q1_5',
      topic: 'office',
      difficulty: 'B1',
      content: essay({
        stem: 'Write ONE sentence based on the picture. Use the TWO words or phrases shown below. You may change the forms of the words and use them in any order.',
        task_type: 'toeic_w_q1_5',
        word_limit: { min: 4, max: 40 },
        time_limit_sec: 96,
        rubric_code: 'grade_writing_toeic',
        image_asset_id: ids.plant,
        image_description:
          'An office. A woman in a blue top stands next to a large window and pours water from a light-blue watering can into a potted plant on the floor. A desk with a computer monitor is on the left.',
        keywords: ['water', 'plant'],
        answer_key: { model_answer: 'A woman is watering a plant next to the office window.' },
        tags: ['writing:q1_5'],
      }),
    },
    {
      key: 'writing-demo-toeic-q2-delivery',
      program: 'toeic',
      section: 'writing_q1_5',
      topic: 'logistics',
      difficulty: 'B1',
      content: essay({
        stem: 'Write ONE sentence based on the picture. Use the TWO words or phrases shown below. You may change the forms of the words and use them in any order.',
        task_type: 'toeic_w_q1_5',
        word_limit: { min: 4, max: 40 },
        time_limit_sec: 96,
        rubric_code: 'grade_writing_toeic',
        image_asset_id: ids.delivery,
        image_description:
          'Outdoors, two workers in orange shirts lift a large cardboard box together towards the open back of a white delivery truck.',
        keywords: ['carry', 'into'],
        answer_key: { model_answer: 'Two workers are carrying a heavy box into the truck.' },
        tags: ['writing:q1_5'],
      }),
    },
    {
      key: 'writing-demo-toeic-q6-training-day',
      program: 'toeic',
      section: 'writing_q6_7',
      topic: 'office',
      difficulty: 'B1',
      content: essay({
        stem: 'Read the e-mail below. Respond to the e-mail as if you are a staff member at Brightline Supplies.',
        task_type: 'toeic_w_q6_7',
        word_limit: { min: 50, max: 250 },
        time_limit_sec: 600,
        rubric_code: 'grade_writing_toeic',
        request_text:
          'From: Daniel Hale, Office Manager\nTo: All staff\nSubject: Staff training day\n\nHello everyone,\n\nWe are planning a staff training day for the last Friday of next month. The day will include short workshops in the morning and a team activity in the afternoon. Before we finalise the schedule, I would like to hear from you.\n\nThank you,\nDaniel',
        bullets: ['ask TWO questions about the training day', 'make ONE suggestion for a workshop topic'],
        tags: ['writing:email'],
      }),
    },
    {
      key: 'writing-demo-toeic-q8-four-day-week',
      program: 'toeic',
      section: 'writing_q8',
      topic: 'office',
      difficulty: 'B2',
      content: essay({
        stem: 'Some companies now allow employees to work four longer days each week instead of five regular days. Do you think this is a good idea? Give specific reasons or examples to support your opinion.\n\nWrite at least 300 words.',
        task_type: 'toeic_w_q8',
        word_limit: { min: 300 },
        time_limit_sec: 1800,
        rubric_code: 'grade_writing_toeic',
        tags: ['writing:q8'],
      }),
    },
  ];
}

/**
 * Đợt 4 – đề viết HSK mẫu (chấm AI grade_writing_hsk, tự biên soạn): HSK 4 用词造句 ×2 (một câu dùng từ cho sẵn – đề thật kèm
 * tranh, đề mẫu ghi tình huống bằng chữ), HSK 5 短文 (~80 chữ dùng đủ 5 từ). Phần thi `writing` theo cấp (4 / 5).
 */
export function hskWritingDemoItems(): Array<{ key: string; level: string; content: QuestionContent }> {
  const essay = (c: Omit<z.input<typeof essayContentSchema>, 'type'>): QuestionContent =>
    essayContentSchema.parse({ type: 'essay', ...c });
  return [
    {
      key: 'writing-demo-hsk4-sentence-dasao',
      level: '4',
      content: essay({
        stem: '用所给的词语造一个句子。\n情景：星期天上午，小明在家里收拾自己的房间。',
        task_type: 'hsk_w_sentence',
        word_limit: { min: 4, max: 40 },
        time_limit_sec: 120,
        rubric_code: 'grade_writing_hsk',
        keywords: ['打扫'],
        answer_key: { model_answer: '星期天上午，小明把自己的房间打扫得干干净净。' },
        tags: ['writing:hsk4_sentence'],
      }),
    },
    {
      key: 'writing-demo-hsk4-sentence-zhunbei',
      level: '4',
      content: essay({
        stem: '用所给的词语造一个句子。\n情景：明天有汉语考试，她晚上还在图书馆看书。',
        task_type: 'hsk_w_sentence',
        word_limit: { min: 4, max: 40 },
        time_limit_sec: 120,
        rubric_code: 'grade_writing_hsk',
        keywords: ['准备'],
        answer_key: { model_answer: '她正在图书馆认真准备明天的汉语考试。' },
        tags: ['writing:hsk4_sentence'],
      }),
    },
    {
      key: 'writing-demo-hsk5-essay-weekend',
      level: '5',
      content: essay({
        stem: '请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。',
        task_type: 'hsk_w_essay',
        word_limit: { min: 60, max: 120 },
        time_limit_sec: 900,
        rubric_code: 'grade_writing_hsk',
        keywords: ['周末', '朋友', '公园', '放松', '天气'],
        answer_key: {
          model_answer:
            '上个周末天气特别好，我和几个朋友一起去公园玩儿。我们在湖边散步、拍照，还在草地上吃了自己做的午饭。平时工作很忙，压力也大，这次出去玩儿让我觉得非常放松。我们约好以后每个月都去一次。',
        },
        tags: ['writing:hsk5_essay'],
      }),
    },
  ];
}

/**
 * Demo: learner_pro (Pro TOEIC) nhận thêm quyền Pro IELTS (entitlement `promo`, không hết hạn) để thử chấm Writing IELTS.
 * Cấp ĐỦ tính năng của gói ielts_pro_monthly – EntitlementService coi người có entitlement là Pro và không gộp tính năng Free.
 */
async function grantDemoIeltsPro(db: Db, userId: string): Promise<void> {
  const [plan] = await db
    .select({ features: billingPlans.features })
    .from(billingPlans)
    .where(eq(billingPlans.code, 'ielts_pro_monthly'))
    .limit(1);
  const features = Object.entries((plan?.features ?? {}) as Record<string, unknown>)
    .filter(([, v]) => !!v)
    .map(([k]) => k);
  if (features.length === 0) return;
  await db
    .insert(billingEntitlements)
    .values(
      features.map((featureCode) => ({
        userId,
        programCode: 'ielts',
        featureCode,
        source: 'promo',
        sourceId: null,
        validFrom: new Date(),
        validTo: null,
      })),
    )
    .onConflictDoNothing();
}

export async function seedWritingDemo(db: Db, adminId: string, proUserId?: string): Promise<{ questions: number }> {
  if (proUserId) await grantDemoIeltsPro(db, proUserId);
  const svg = (key: string, body: string, alt: { vi: string; en: string }) =>
    ensureSeedMedia(db, {
      key,
      kind: 'image',
      mimeType: 'image/svg+xml',
      createdBy: adminId,
      source: JSON.stringify({ type: 'svg', svg: body, alt }),
      metadata: { bucket: 'media', origin: 'cms', alt },
    });
  const ids = {
    chart: await svg('writing-demo:commute-chart', commuteChartSvg(), CHART_ALT),
    plant: await svg('writing-demo:office-plant', OFFICE_PLANT_SVG, PLANT_ALT),
    delivery: await svg('writing-demo:delivery', DELIVERY_SVG, DELIVERY_ALT),
  };
  const items = writingDemoItems(ids);
  const existing = await loadSeededQuestions(
    db,
    items.map((i) => i.key),
  );
  const topics = await db.select({ id: catalogTopics.id, code: catalogTopics.code }).from(catalogTopics);
  for (const program of ['ielts', 'toeic'] as const) {
    const sections = await db
      .select({ id: catalogSections.id, code: catalogSections.code })
      .from(catalogSections)
      .where(eq(catalogSections.programCode, program));
    const ctx: SeedContext = {
      adminId,
      sectionId: new Map(sections.map((s) => [s.code, s.id])),
      subskillId: new Map(),
      topicId: new Map(topics.map((t) => [t.code, t.id])),
    };
    for (const [i, it] of items.filter((x) => x.program === program).entries()) {
      await upsertSeedQuestion(db, ctx, existing, {
        key: it.key,
        number: i + 1,
        section: it.section,
        passageId: null,
        difficulty: it.difficulty,
        topic: it.topic,
        content: it.content,
        testCode: WRITING_DEMO_TEST_CODE,
        changeNote: 'seed demo – C4 writing tasks',
        program,
      });
    }
  }
  // Đợt 4 – HSK: phần thi `writing` theo cấp của nhiệm vụ
  const hsk = hskWritingDemoItems();
  const hskExisting = await loadSeededQuestions(
    db,
    hsk.map((i) => i.key),
  );
  for (const [i, it] of hsk.entries()) {
    const sections = await db
      .select({ id: catalogSections.id, code: catalogSections.code })
      .from(catalogSections)
      .where(and(eq(catalogSections.programCode, 'hsk'), eq(catalogSections.level, it.level)));
    const ctx: SeedContext = {
      adminId,
      sectionId: new Map(sections.map((s) => [s.code, s.id])),
      subskillId: new Map(),
      topicId: new Map(),
    };
    await upsertSeedQuestion(db, ctx, hskExisting, {
      key: it.key,
      number: i + 1,
      section: 'writing',
      passageId: null,
      difficulty: 'B1',
      content: it.content,
      testCode: WRITING_DEMO_TEST_CODE,
      changeNote: 'seed demo – Đợt 4 HSK writing tasks',
      program: 'hsk',
    });
  }
  console.log(
    `[seed:demo] ${WRITING_DEMO_TEST_CODE} questions=${items.length} (ielts + toeic, source=human) + hsk ${hsk.length}`,
  );
  return { questions: items.length };
}
