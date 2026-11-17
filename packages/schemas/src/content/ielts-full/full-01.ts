import type { z } from 'zod';
import type { essayContentSchema, speakingContentSchema } from '../../question/content.js';
import { ieltsFullImageId, type IeltsFullImage } from './types.js';

/**
 * Đợt 2 – phần Writing + Speaking của đề IELTS đầy đủ 4 kỹ năng `ielts-full-01` (Listening + Reading dùng lại câu của
 * `ielts-listening-01` và `ielts-reading-academic-01`). TỰ BIÊN SOẠN (source = 'human'): thành phố Calderbrook, các bảo tàng và
 * số liệu biểu đồ là hư cấu – KHÔNG sao chép đề Cambridge/IDP/British Council (CLAUDE.md §10). Dùng chung seed demo
 * (db/seed/demo/ielts-full.seed.ts) và API giả lập của web. `image_description` chỉ cho AI chấm – không trả người học.
 */

export interface IeltsFullWsItem {
  /** Khoá ổn định (seed_key) */
  key: string;
  section: 'writing_task1' | 'writing_task2' | 'speaking_part1' | 'speaking_part2' | 'speaking_part3';
  topic: string;
  difficulty: 'B1' | 'B2' | 'C1';
  content: z.input<typeof essayContentSchema> | z.input<typeof speakingContentSchema>;
}

// ----------------------------------------------------------------------------- Task 1: biểu đồ đường tự vẽ
/** Số liệu biểu đồ – nguồn DUY NHẤT cho SVG và `image_description` (AI chấm đối chiếu số liệu) */
export const MUSEUM_VISITORS = {
  years: ['2010', '2015', '2020', '2025'],
  series: [
    { label: 'Science Museum', color: '#1f4e79', values: [120, 150, 95, 240] },
    { label: 'Art Gallery', color: '#c0504d', values: [200, 185, 110, 175] },
    { label: 'History Museum', color: '#3c8d5a', values: [80, 95, 60, 160] },
  ],
} as const;

function museumChartSvg(): string {
  const W = 640;
  const H = 420;
  const left = 70;
  const right = W - 30;
  const top = 60;
  const bottom = 340;
  const max = 250;
  const x = (i: number) => left + 40 + (i * (right - left - 80)) / (MUSEUM_VISITORS.years.length - 1);
  const y = (v: number) => bottom - ((bottom - top) * v) / max;
  const grid = [0, 50, 100, 150, 200, 250]
    .map((v) => `<line x1="${left}" y1="${y(v)}" x2="${right}" y2="${y(v)}" stroke="#d9dde3"/><text x="${left - 8}" y="${y(v) + 4}" font-size="12" text-anchor="end" fill="#444">${v}</text>`)
    .join('');
  const years = MUSEUM_VISITORS.years.map((yr, i) => `<text x="${x(i)}" y="${bottom + 22}" font-size="13" text-anchor="middle" fill="#222">${yr}</text>`).join('');
  const lines = MUSEUM_VISITORS.series
    .map((s) => {
      const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
      const dots = s.values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${s.color}"/><text x="${x(i) + 8}" y="${y(v) - 6}" font-size="11" fill="${s.color}">${v}</text>`).join('');
      return `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="3"/>${dots}`;
    })
    .join('');
  const legend = MUSEUM_VISITORS.series.map((s, i) => `<rect x="${left + 10 + i * 180}" y="${H - 30}" width="14" height="14" fill="${s.color}"/><text x="${left + 30 + i * 180}" y="${H - 18}" font-size="13" fill="#222">${s.label}</text>`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Visitors to three museums in Calderbrook, 2010–2025">` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/><text x="${W / 2}" y="28" font-size="15" font-weight="bold" text-anchor="middle" fill="#111">Annual visitors to three museums in Calderbrook (thousands)</text>` +
    `${grid}<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#555"/><line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="#555"/>${years}${lines}${legend}</svg>`
  );
}

const MUSEUM_DESCRIPTION = [
  'Line graph, title "Annual visitors to three museums in Calderbrook (thousands)", years 2010, 2015, 2020, 2025.',
  ...MUSEUM_VISITORS.series.map((s) => `${s.label}: ${MUSEUM_VISITORS.years.map((yr, i) => `${yr} = ${s.values[i]}`).join(', ')}.`),
  'All three fall sharply in 2020 (temporary closures); by 2025 the Science Museum doubles its 2010 figure and becomes the most visited, the Art Gallery recovers but stays below its 2010 level, and the History Museum reaches its highest figure.',
].join(' ');

export const IELTS_FULL_01_CHART: IeltsFullImage = {
  key: 'ielts-full-01:museum-chart',
  placeholder_id: ieltsFullImageId(21),
  svg: museumChartSvg(),
  alt: { vi: 'Biểu đồ đường: lượng khách tới ba bảo tàng ở Calderbrook (2010–2025, nghìn lượt)', en: 'Line graph: annual visitors to three museums in Calderbrook, 2010–2025 (thousands)' },
};

// ----------------------------------------------------------------------------- Câu Writing + Speaking
export const IELTS_FULL_01_WS_ITEMS: readonly IeltsFullWsItem[] = [
  {
    key: 'ielts-full-01-w1-museums',
    section: 'writing_task1',
    topic: 'travel',
    difficulty: 'B2',
    content: {
      type: 'essay',
      stem: 'You should spend about 20 minutes on this task.\n\nThe graph below shows the number of visitors to three museums in the city of Calderbrook between 2010 and 2025.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.',
      task_type: 'ielts_task1_academic',
      word_limit: { min: 150 },
      time_limit_sec: 1200,
      rubric_code: 'grade_writing_ielts',
      image_asset_id: IELTS_FULL_01_CHART.placeholder_id,
      image_description: MUSEUM_DESCRIPTION,
      answer_key: { notes: 'Overview: a sharp dip for all three in 2020; Science Museum ends highest (doubling), Art Gallery falls from top place, History Museum doubles to its peak.' },
      tags: ['writing:task1', 'chart:line', 'ielts-full-01'],
    },
  },
  {
    key: 'ielts-full-01-w2-green-space',
    section: 'writing_task2',
    topic: 'health',
    difficulty: 'B2',
    content: {
      type: 'essay',
      stem: 'You should spend about 40 minutes on this task.\n\nIn many growing cities, land that could be used for new homes is kept as parks and other green spaces. Some people argue that this land should be used for housing, while others believe that green spaces are essential to city life.\n\nDiscuss both these views and give your own opinion.\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience.\n\nWrite at least 250 words.',
      task_type: 'ielts_task2',
      word_limit: { min: 250 },
      time_limit_sec: 2400,
      rubric_code: 'grade_writing_ielts',
      answer_key: { notes: 'Discuss both views (housing shortage, affordability vs health, climate, community) and give a clear, consistent opinion.' },
      tags: ['writing:task2', 'essay:discuss_both_views', 'ielts-full-01'],
    },
  },
  {
    key: 'ielts-full-01-s1-work-weather',
    section: 'speaking_part1',
    topic: 'education',
    difficulty: 'B1',
    content: {
      type: 'speaking',
      stem: 'Part 1 – Work or studies, and the weather. Answer each question in two or three sentences.',
      task_type: 'ielts_part1',
      prep_seconds: 0,
      response_seconds: 120,
      rubric_code: 'grade_speaking_ielts',
      questions: ['Do you work, or are you a student?', 'What do you enjoy most about your work or studies?', 'What kind of weather do you like best?', 'Does the weather ever change your plans for the day?'],
      tags: ['speaking:part1', 'ielts-full-01'],
    },
  },
  {
    key: 'ielts-full-01-s2-favourite-place',
    section: 'speaking_part2',
    topic: 'travel',
    difficulty: 'B2',
    content: {
      type: 'speaking',
      stem: 'Describe a place in your town or city where you like to spend time.',
      task_type: 'ielts_part2',
      prep_seconds: 60,
      response_seconds: 120,
      rubric_code: 'grade_speaking_ielts',
      cue_points: ['where it is', 'how often you go there', 'what you usually do there', 'and explain why you like spending time there'],
      tags: ['speaking:part2', 'ielts-full-01'],
    },
  },
  {
    key: 'ielts-full-01-s3-public-spaces',
    section: 'speaking_part3',
    topic: 'health',
    difficulty: 'B2',
    content: {
      type: 'speaking',
      stem: 'Part 3 – Public spaces in cities. Give extended answers with reasons and examples.',
      task_type: 'ielts_part3',
      prep_seconds: 0,
      response_seconds: 180,
      rubric_code: 'grade_speaking_ielts',
      questions: ['Why do some people prefer to spend their free time outdoors?', 'How could local governments make public spaces more attractive?', 'Do you think people will spend more or less time in public spaces in the future?'],
      tags: ['speaking:part3', 'ielts-full-01'],
    },
  },
];
