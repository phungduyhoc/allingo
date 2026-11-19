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
      explanation: {
        vi: 'Yêu cầu: IELTS Academic Task 1 – tóm tắt biểu đồ đường về lượng khách hằng năm (nghìn lượt) tới ba bảo tàng ở Calderbrook, 2010–2025; tối thiểu 150 từ, khoảng 20 phút.\nCách làm:\n1. Mở bài diễn đạt lại đề, không chép nguyên văn.\n2. Overview: cả ba cùng giảm mạnh năm 2020; đến 2025 Science Museum đứng đầu (gấp đôi năm 2010), Art Gallery mất vị trí cao nhất, History Museum tăng gấp đôi lên mức đỉnh.\n3. Hai đoạn chi tiết có số liệu: Art Gallery 200 → 110 (2020) → 175, vẫn dưới mức 2010; Science Museum 120 → 95 → 240 và History Museum 80 → 60 → 160.\nTiêu chí chấm cần chú ý: Task Achievement (overview, số liệu chính xác), Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nLỗi thường gặp: thiếu overview; liệt kê số theo năm mà không so sánh; quên đơn vị "thousand"; tự thêm nguyên nhân (biểu đồ không nêu lý do năm 2020 giảm).\nCụm từ hữu ích: experience a sharp drop (giảm mạnh); recover to (hồi phục lên); double (tăng gấp đôi); overtake (vượt qua).',
        en: 'Task: Academic Task 1 – summarise a line graph of annual visitors (thousands) to three Calderbrook museums, 2010–2025; 150+ words, about 20 minutes.\nHow to do it:\n1. Paraphrase the question.\n2. Overview: all three dip sharply in 2020; by 2025 the Science Museum leads (double its 2010 figure), the Art Gallery loses top place and the History Museum doubles to its peak.\n3. Details: Art Gallery 200 → 110 → 175; Science 120 → 95 → 240; History 80 → 60 → 160.\nScoring focus: Task Achievement, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nCommon mistakes: no overview; year-by-year listing; inventing causes.\nUseful phrases: a sharp drop; recover to; overtake.',
      },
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
      explanation: {
        vi: 'Yêu cầu: IELTS Task 2 dạng "Discuss both views and give your own opinion": ở các thành phố đang lớn nhanh, đất trống nên dùng để xây nhà ở hay giữ làm công viên, không gian xanh? Tối thiểu 250 từ, khoảng 40 phút.\nCách làm:\n1. Mở bài: paraphrase đề và nêu rõ quan điểm, ví dụ: nhà ở cấp bách nhưng không gian xanh là thiết yếu, nên xây cao tầng thay vì lấy đất công viên.\n2. Thân bài 1 – xây nhà: thiếu nhà ở, giá nhà và tiền thuê tăng. Thân bài 2 – giữ không gian xanh: sức khoẻ thể chất và tinh thần, giảm nóng và ngập (khí hậu), gắn kết cộng đồng; mỗi đoạn có ví dụ.\n3. Kết bài nhắc lại quan điểm.\nTiêu chí chấm cần chú ý: Task Response (đủ hai quan điểm, ý kiến rõ ràng xuyên suốt), Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nLỗi thường gặp: chỉ bàn một phía; không nêu ý kiến hoặc đổi ý ở kết bài; ví dụ chung chung.\nCụm từ hữu ích: housing shortage (thiếu nhà ở); affordable housing (nhà ở vừa túi tiền); mental well-being (sức khoẻ tinh thần).',
        en: 'Task: Task 2 "discuss both views and give your opinion": should land in growing cities be used for housing or kept as green space? 250+ words, about 40 minutes.\nHow to do it:\n1. Paraphrase and state your position, e.g. build upwards instead of using parks.\n2. Body 1: housing shortage, rising prices and rents. Body 2: health, cooling and flood control, community life.\n3. Conclude with the same opinion.\nScoring focus: Task Response, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nCommon mistakes: one side only; no clear or a changing opinion; vague examples.\nUseful phrases: housing shortage; affordable housing; mental well-being.',
      },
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
      explanation: {
        vi: 'Yêu cầu: IELTS Speaking Part 1 – trả lời 4 câu hỏi ngắn về công việc/học tập và thời tiết, mỗi câu 2–3 câu (tổng khoảng 2 phút).\nCách làm:\n1. Câu 1–2: trả lời thẳng rồi thêm lý do/ví dụ: "I’m a third-year accounting student. What I enjoy most is group projects, because I learn a lot from my classmates."\n2. Câu 3: nêu loại thời tiết bạn thích (mát, nắng nhẹ) và vì sao.\n3. Câu 4: kể một ví dụ thật bằng quá khứ đơn, ví dụ trận mưa lớn khiến bạn hoãn chuyến đi chơi.\nTiêu chí chấm cần chú ý: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nLỗi thường gặp: trả lời một chữ ("Student"); học thuộc đoạn dài nghe máy móc; sai thì khi kể ví dụ quá khứ.\nCụm từ hữu ích: I’m currently studying… (Hiện tôi đang học…); What I enjoy most is… (Điều tôi thích nhất là…); mild weather (thời tiết ôn hoà); a heavy downpour (mưa như trút); put off my plans (hoãn kế hoạch).',
        en: 'Task: Part 1 – four short questions on work or studies and the weather; two or three sentences each (about 2 minutes).\nHow to do it:\n1. Questions 1–2: answer directly, then add a reason or example.\n2. Question 3: name the weather you like and say why.\n3. Question 4: give a real past example, e.g. heavy rain made you postpone a trip.\nScoring focus: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nCommon mistakes: one-word answers; memorised speeches; wrong past tenses.\nUseful phrases: What I enjoy most is…; a heavy downpour; put off my plans.',
      },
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
      explanation: {
        vi: 'Yêu cầu: IELTS Speaking Part 2 (cue card) – tả một nơi trong thị trấn/thành phố bạn thích dành thời gian: ở đâu, bao lâu đến một lần, thường làm gì và vì sao thích (1 phút chuẩn bị, nói tới 2 phút).\nCách làm:\n1. Trong 1 phút chuẩn bị, ghi 3–4 từ khoá cho mỗi gợi ý, không viết câu.\n2. Nói theo thứ tự gợi ý: nơi đó (ví dụ quán cà phê sách, công viên ven hồ) và vị trí; tần suất; hoạt động cụ thể.\n3. Dành nhiều thời gian nhất cho phần "why": cảm giác, một kỷ niệm, so sánh với nơi khác; nói liên tục đến khi giám khảo dừng.\nTiêu chí chấm cần chú ý: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nLỗi thường gặp: nói dưới 1 phút; bỏ gợi ý cuối "explain why"; chỉ liệt kê, thiếu miêu tả; lẫn hiện tại đơn (thói quen) với quá khứ (kỷ niệm).\nCụm từ hữu ích: It’s located near… (Nó nằm gần…); a great place to unwind (nơi tuyệt vời để thư giãn); What I love most about it is… (Điều tôi thích nhất là…).',
        en: 'Task: Part 2 – describe a place in your town or city where you like to spend time: where it is, how often you go, what you do and why you like it (1 min prep, up to 2 min).\nHow to do it:\n1. Note 3–4 keywords per cue point.\n2. Follow the cue order: place and location, frequency, activities.\n3. Spend the most time on "why": feelings, a memory, a comparison.\nScoring focus: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nCommon mistakes: under one minute; skipping "why"; listing without description; mixed tenses.\nUseful phrases: It’s located near…; a great place to unwind.',
      },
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
      explanation: {
        vi: 'Yêu cầu: IELTS Speaking Part 3 – thảo luận về không gian công cộng: vì sao một số người thích dành thời gian rảnh ngoài trời; chính quyền có thể làm không gian công cộng hấp dẫn hơn thế nào; tương lai người ta sẽ ở đó nhiều hơn hay ít hơn (khoảng 3 phút).\nCách làm:\n1. Mỗi câu theo khung: ý chính → giải thích → ví dụ (phố đi bộ, công viên ven sông) → câu kết.\n2. Câu 2 đưa 2 biện pháp cụ thể: thêm cây xanh và ghế, chiếu sáng an toàn buổi tối, sự kiện cuối tuần miễn phí.\n3. Câu 3 là dự đoán: cân nhắc hai chiều (làm việc từ xa, giải trí trên mạng vs. nhu cầu rời xa màn hình) rồi chốt quan điểm.\nTiêu chí chấm cần chú ý: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nLỗi thường gặp: trả lời ngắn như Part 1; chỉ kể chuyện bản thân thay vì xu hướng chung; không dùng thì tương lai cho dự đoán.\nCụm từ hữu ích: get away from screens (rời xa màn hình); pedestrian zones (phố đi bộ); I’d imagine that… (Tôi đoán rằng…).',
        en: 'Task: Part 3 – public spaces: why some people prefer free time outdoors, how local governments could make public spaces more attractive, and whether people will use them more or less in future (about 3 minutes).\nHow to do it:\n1. Structure each answer: idea → explanation → example → conclusion.\n2. Give two concrete measures: more trees and seating, safe lighting, free events.\n3. Weigh both sides before predicting.\nScoring focus: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nCommon mistakes: Part 1-length answers; only personal stories; no future forms.\nUseful phrases: get away from screens; pedestrian zones; I’d imagine that…',
      },
      tags: ['speaking:part3', 'ielts-full-01'],
    },
  },
];
