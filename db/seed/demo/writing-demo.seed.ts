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

/** Nguồn media cho seed:media (apps/api/src/seed-media.ts) */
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
        explanation: {
          vi: 'Yêu cầu: IELTS Academic Task 1 – tóm tắt biểu đồ cột về phương tiện chính đi làm của người lao động ở Norbridge (% số người) năm 2005, 2015 và 2025; tối thiểu 150 từ, khoảng 20 phút.\nCách làm:\n1. Mở bài paraphrase: "The bar chart compares the proportions of Norbridge workers who commuted by car, bus or bicycle."\n2. Overview: ô tô giảm đều, xe đạp tăng hơn gấp ba, xe buýt gần như ổn định; ô tô vẫn phổ biến nhất nhưng khoảng cách với xe đạp thu hẹp.\n3. Chi tiết theo phương tiện: ô tô 58% → 49% → 37%; xe đạp 8% → 14% → 27%; xe buýt 22% → 26% → 24%.\nTiêu chí chấm cần chú ý: Task Achievement, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nLỗi thường gặp: thiếu overview; mô tả từng năm thay vì từng xu hướng; nhầm "percent" với "percentage point"; viết "number" khi biểu đồ cho phần trăm.\nCụm từ hữu ích: the proportion of workers who… (tỉ lệ người lao động…); fall steadily (giảm đều); more than triple (tăng hơn gấp ba); narrow the gap (thu hẹp khoảng cách).',
          en: 'Task: Academic Task 1 – summarise a bar chart of how Norbridge workers commuted (% of workers) in 2005, 2015 and 2025; 150+ words, about 20 minutes.\nHow to do it:\n1. Paraphrase the question.\n2. Overview: car use falls steadily, cycling more than triples, bus use stays roughly stable.\n3. Details by mode: car 58% → 49% → 37%; bicycle 8% → 14% → 27%; bus 22% → 26% → 24%.\nScoring focus: Task Achievement, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nCommon mistakes: no overview; year-by-year listing; "number" instead of "proportion".\nUseful phrases: fall steadily; more than triple; narrow the gap.',
        },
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
        explanation: {
          vi: 'Yêu cầu: IELTS General Task 1 – viết thư bán trang trọng cho chủ nhà (mở đầu "Dear Mr Calloway,") vì hệ thống sưởi trong căn hộ mới thuê đã hỏng: mô tả sự cố, nói nó ảnh hưởng đến bạn thế nào, bạn muốn chủ nhà làm gì; tối thiểu 150 từ, khoảng 20 phút.\nCách làm:\n1. Câu mở nêu mục đích: "I am writing to let you know that the heating has stopped working."\n2. Mỗi gạch đầu dòng một đoạn: sự cố (từ khi nào, lò sưởi không bật); ảnh hưởng (phòng lạnh, khó ngủ); yêu cầu (cử thợ sửa trong tuần, cho mượn máy sưởi điện).\n3. Kết: "I look forward to hearing from you. Yours sincerely," + họ tên.\nTiêu chí chấm cần chú ý: Task Achievement (đủ 3 ý, giọng bán trang trọng), Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nLỗi thường gặp: bỏ sót một gạch đầu dòng; giọng quá suồng sã hoặc gay gắt; kết "Yours faithfully" dù biết tên người nhận.\nCụm từ hữu ích: has stopped working (đã hỏng); I would be grateful if you could… (Tôi rất biết ơn nếu ông có thể…).',
          en: 'Task: General Task 1 – a semi-formal letter to your landlord ("Dear Mr Calloway,") about the broken heating in your new flat: the problem, how it affects you, what you want done; 150+ words, about 20 minutes.\nHow to do it:\n1. State the purpose first.\n2. One paragraph per bullet: the problem; the effect; the request (repair this week, a temporary heater).\n3. Close with "Yours sincerely,".\nScoring focus: Task Achievement, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nCommon mistakes: a missing bullet; the wrong tone; "Yours faithfully" with a named reader.\nUseful phrases: has stopped working; I would be grateful if you could…',
        },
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
        explanation: {
          vi: 'Yêu cầu: IELTS Task 2 dạng "Discuss both views and give your own opinion": có nên BẮT BUỘC sinh viên đại học làm công việc cộng đồng không lương như một phần của chương trình học, hay nên hoàn toàn tự nguyện? Tối thiểu 250 từ, khoảng 40 phút.\nCách làm:\n1. Mở bài: paraphrase hai quan điểm và nêu ý kiến, ví dụ: nên khuyến khích bằng tín chỉ chứ không bắt buộc.\n2. Thân bài 1 – bắt buộc: rèn kỹ năng mềm và ý thức xã hội, có kinh nghiệm cho CV, giúp cộng đồng (dạy học miễn phí, dọn rác bãi biển). Thân bài 2 – tự nguyện: sinh viên đã chịu áp lực học và làm thêm; lao động ép buộc mất ý nghĩa và kém chất lượng.\n3. Kết bài nhắc lại ý kiến.\nTiêu chí chấm cần chú ý: Task Response, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nLỗi thường gặp: nhầm với thực tập có lương; bàn lệch một phía; không nêu ý kiến.\nCụm từ hữu ích: compulsory (bắt buộc); voluntary work (việc tình nguyện); a sense of civic responsibility (ý thức trách nhiệm công dân).',
          en: 'Task: Task 2 "discuss both views and give your opinion": should university students have to do unpaid community work for their degree, or should it be voluntary? 250+ words, about 40 minutes.\nHow to do it:\n1. Paraphrase both views and state your opinion.\n2. Body 1 (compulsory): soft skills, civic responsibility, CV experience. Body 2 (voluntary): students already study and work part-time; forced work loses meaning.\n3. Conclude consistently.\nScoring focus: Task Response, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nCommon mistakes: treating it as a paid internship; one-sided discussion; no opinion.\nUseful phrases: compulsory; voluntary work.',
        },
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
        explanation: {
          vi: 'Yêu cầu: IELTS Task 2 dạng "Do the advantages outweigh the disadvantages?": ngày càng nhiều thành phố cấm ô tô cá nhân vào khu trung tâm – lợi có lớn hơn hại không? Tối thiểu 250 từ, khoảng 40 phút.\nCách làm:\n1. Mở bài: paraphrase chính sách và trả lời thẳng câu hỏi.\n2. Một đoạn về lợi ích (không khí sạch hơn, bớt ồn, an toàn cho người đi bộ, cửa hàng đông khách hơn), một đoạn về bất lợi (người già, người khuyết tật khó tiếp cận, giao hàng khó); phía nặng hơn cần phát triển kỹ hơn.\n3. Kết bài khẳng định phía nào nặng hơn và vì sao.\nTiêu chí chấm cần chú ý: Task Response (trả lời trực tiếp "outweigh"), Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nLỗi thường gặp: liệt kê ưu nhược mà không cân đo; viết về cấm xe toàn thành phố thay vì khu trung tâm; bịa số liệu.\nCụm từ hữu ích: a pedestrianised zone (khu dành cho người đi bộ); On balance, the benefits outweigh the drawbacks (Xét tổng thể, lợi nhiều hơn hại).',
          en: 'Task: Task 2 "advantages outweigh disadvantages?": more cities ban private cars from their centres – is this mainly positive? 250+ words, about 40 minutes.\nHow to do it:\n1. Paraphrase and answer the question directly.\n2. One paragraph on benefits (cleaner air, safer streets, busier shops), one on drawbacks (access for older and disabled people, deliveries); develop the stronger side more.\n3. Confirm which side weighs more and why.\nScoring focus: Task Response, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy.\nCommon mistakes: listing without weighing; a city-wide ban; invented statistics.\nUseful phrases: On balance, the benefits outweigh the drawbacks.',
        },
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
        explanation: {
          vi: 'Yêu cầu: TOEIC Writing Q1–5 – viết MỘT câu tả tranh người phụ nữ trong văn phòng, dùng "water" và "plant" (được đổi dạng, đổi thứ tự; khoảng 96 giây).\nCách làm:\n1. Hành động chính: người phụ nữ áo xanh đứng cạnh cửa sổ lớn, dùng bình tưới màu xanh nhạt tưới chậu cây đặt trên sàn; bên trái là bàn có màn hình máy tính.\n2. "water" ở đây dùng làm ĐỘNG TỪ (tưới): "is watering"; "plant" là danh từ đếm được, cần mạo từ: "a plant / the potted plant".\n3. Thêm cụm chỉ vị trí đúng tranh: "A woman is watering a plant next to the office window."\nTiêu chí chấm cần chú ý (thang 0–3): ngữ pháp và mức độ liên quan đến tranh.\nLỗi thường gặp: dùng "water" như danh từ khiến câu thiếu động từ ("A woman water plant"); thiếu "is" trước V-ing; viết "plan" thay vì "plant"; tả sai vị trí (cây đặt trên bàn).\nCụm từ hữu ích: water a plant (tưới cây); a watering can (bình tưới); a potted plant (chậu cây); next to the window (cạnh cửa sổ).',
          en: 'Task: Write ONE sentence about the woman in the office using "water" and "plant" (about 96 seconds).\nHow to do it:\n1. Main action: a woman in blue by a large window pouring water from a watering can into a potted plant on the floor.\n2. Use "water" as a verb ("is watering"); "plant" needs an article.\n3. Add a correct location: "…next to the office window."\nScoring focus (0–3): grammar and relevance to the picture.\nCommon mistakes: "water" as a noun leaving no verb; missing "is"; "plan" for "plant"; wrong location.\nUseful phrases: water a plant; a watering can; a potted plant.',
        },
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
        explanation: {
          vi: 'Yêu cầu: TOEIC Writing Q1–5 – viết MỘT câu tả tranh hai công nhân với thùng hàng, dùng "carry" và "into" (khoảng 96 giây).\nCách làm:\n1. Hành động chính: hai công nhân áo cam cùng nhấc một thùng các-tông lớn về phía thùng sau đang mở của xe tải giao hàng màu trắng.\n2. "carry" chia "are carrying" (chủ ngữ số nhiều); "into" là giới từ chỉ chuyển động vào bên trong, theo sau là danh từ: "into the truck".\n3. Ghép câu: "Two workers are carrying a large box into the delivery truck."\nTiêu chí chấm cần chú ý (thang 0–3): ngữ pháp và mức độ liên quan đến tranh.\nLỗi thường gặp: "is carrying" với chủ ngữ số nhiều; dùng "in" thay "into"; viết sai "carring"; đặt "into" sai chỗ ("carrying into a box the truck"); nói "a car" thay vì "a truck".\nCụm từ hữu ích: carry a box together (cùng khiêng thùng); load boxes into a truck (chất hàng lên xe); a delivery truck (xe tải giao hàng); a cardboard box (thùng các-tông).',
          en: 'Task: Write ONE sentence about the two workers using "carry" and "into" (about 96 seconds).\nHow to do it:\n1. Main action: two workers in orange lifting a large cardboard box towards the open back of a white delivery truck.\n2. Use "are carrying" for a plural subject; "into" shows movement inside and takes a noun.\n3. Combine: "Two workers are carrying a large box into the delivery truck."\nScoring focus (0–3): grammar and relevance to the picture.\nCommon mistakes: "is carrying"; "in" instead of "into"; "carring"; misplaced "into".\nUseful phrases: carry a box together; load boxes into a truck; a cardboard box.',
        },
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
        explanation: {
          vi: 'Yêu cầu: TOEIC Writing Q6–7 – trả lời e-mail của quản lý văn phòng Daniel Hale về ngày đào tạo nhân viên (thứ Sáu cuối tháng sau; sáng có workshop ngắn, chiều có hoạt động nhóm) với vai nhân viên Brightline Supplies: đặt HAI câu hỏi và đề xuất MỘT chủ đề workshop (10 phút).\nCách làm:\n1. Mở: "Dear Daniel, Thank you for organising the training day."\n2. Hai câu hỏi bám nội dung thư: "What time will the workshops start and finish?"; "Will the team activity take place outdoors?"\n3. Một đề xuất có lý do: "I would like to suggest a workshop on time management, because many of us handle several orders at once." Kết thư lịch sự.\nTiêu chí chấm cần chú ý (thang 0–4): làm đủ yêu cầu, chất lượng và sự đa dạng của câu, từ vựng, tổ chức thư.\nLỗi thường gặp: câu hỏi thiếu trợ động từ ("When the workshops start?"); hỏi lại ngày tổ chức (thư đã nói); chỉ nêu tên chủ đề mà không giải thích.\nCụm từ hữu ích: I was wondering whether… (Tôi muốn hỏi liệu…); I would like to suggest… (Tôi muốn đề xuất…).',
          en: 'Task: Reply to office manager Daniel Hale about the staff training day (last Friday of next month; morning workshops, afternoon team activity) as a Brightline Supplies employee: ask TWO questions and suggest ONE workshop topic (10 minutes).\nHow to do it:\n1. Greet him and thank him.\n2. Ask two specific questions, e.g. workshop times; whether the activity is outdoors.\n3. Suggest one topic with a reason, then close politely.\nScoring focus (0–4): all tasks completed, sentence quality and variety, vocabulary, organisation.\nCommon mistakes: questions without auxiliaries; asking about the date; no reason for the topic.\nUseful phrases: I was wondering whether…; I would like to suggest…',
        },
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
        explanation: {
          vi: 'Yêu cầu: TOEIC Writing Q8 – bài luận nêu ý kiến (tối thiểu 300 từ, 30 phút): cho nhân viên làm 4 ngày dài hơn mỗi tuần thay vì 5 ngày bình thường có phải ý tưởng tốt không?\nCách làm:\n1. Mở bài nêu rõ lập trường: "I believe a four-day week is a good idea for most office workers."\n2. Thân bài 2–3 đoạn, mỗi đoạn một lý do + ví dụ: thêm một ngày nghỉ giúp hồi sức, giảm kiệt sức; bớt một ngày đi lại nên tiết kiệm thời gian và tiền xăng. Thừa nhận một hạn chế (ngày làm 10 tiếng dễ mệt) rồi nêu cách khắc phục.\n3. Kết bài tóm lại lập trường; để 3–5 phút soát lỗi và đếm từ.\nTiêu chí chấm cần chú ý (thang 0–5): ý kiến được hỗ trợ bằng lý do và ví dụ, tổ chức bài, ngữ pháp, từ vựng.\nLỗi thường gặp: hiểu nhầm thành "làm ít giờ hơn" (đề nói 4 ngày DÀI HƠN); dưới 300 từ; ví dụ không cụ thể.\nCụm từ hữu ích: a compressed work week (tuần làm việc dồn ngày); avoid burnout (tránh kiệt sức); boost productivity (tăng năng suất).',
          en: 'Task: Opinion essay (300+ words, 30 minutes): is it a good idea to let employees work four longer days instead of five regular days?\nHow to do it:\n1. State your position in the introduction.\n2. Two or three body paragraphs with a reason and an example each: an extra day to recover; one less commute. Admit one drawback (tiring ten-hour days) and answer it.\n3. Conclude and keep time to proofread.\nScoring focus (0–5): supported opinion, organisation, grammar, vocabulary.\nCommon mistakes: reading it as fewer total hours; under 300 words; vague examples.\nUseful phrases: a compressed work week; avoid burnout; boost productivity.',
        },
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
        explanation: {
          vi: 'Yêu cầu: HSK 4 – 用词造句: viết MỘT câu tiếng Trung có dùng từ "打扫" (dǎsǎo – quét dọn), phù hợp tình huống: sáng Chủ nhật, Tiểu Minh dọn phòng của mình ở nhà (2 phút).\nCách làm:\n1. Xác định ai – khi nào – làm gì: 小明 – 星期天上午 – 打扫房间. Trạng ngữ thời gian đứng đầu câu hoặc ngay sau chủ ngữ, không đặt cuối câu.\n2. Chọn khung câu chắc chắn: "小明正在打扫自己的房间。" hoặc nâng cấp bằng câu 把 + bổ ngữ trạng thái: "小明把房间打扫得干干净净。"\n3. Soát từng chữ Hán (chữ 扫 bộ 扌 hay viết sai), dùng dấu "，。" của tiếng Trung, câu chỉ có một ý.\nTiêu chí chấm cần chú ý (thang 0–3): dùng 打扫 đúng nghĩa và từ loại, ngữ pháp – trật tự từ, chữ Hán đúng, câu liên quan đến tình huống.\nLỗi thường gặp: trật tự kiểu tiếng Việt ("小明打扫房间星期天上午"); câu 把 thiếu thành phần sau động từ ("小明把房间打扫。"); nhầm 打扫 với 收拾 rồi bỏ mất từ bắt buộc; chỉ chép lại từ cho sẵn.\nCụm từ hữu ích: 打扫房间 (dọn phòng); 打扫得很干净 (dọn rất sạch); 正在… (đang…); 把…打扫干净 (dọn… cho sạch); 收拾东西 (thu dọn đồ đạc).',
          en: 'Task: HSK 4 sentence writing – write ONE Chinese sentence using 打扫 (dǎsǎo, to clean) for the scene: on Sunday morning Xiao Ming tidies his room at home (2 minutes).\nHow to do it:\n1. Who – when – what: 小明 – 星期天上午 – 打扫房间; time words go at the start or right after the subject.\n2. Use a safe pattern (小明正在打扫自己的房间。) or a 把 sentence with a complement (小明把房间打扫得干干净净。).\n3. Check every character and use Chinese punctuation.\nScoring focus (0–3): correct use of 打扫, grammar and word order, correct characters, relevance.\nCommon mistakes: time phrase at the end; 把 sentence with a bare verb; replacing 打扫 with 收拾.\nUseful phrases: 打扫房间; 打扫得很干净; 把…打扫干净.',
        },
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
        explanation: {
          vi: 'Yêu cầu: HSK 4 – 用词造句: viết MỘT câu dùng "准备" (zhǔnbèi – chuẩn bị), phù hợp tình huống: ngày mai có bài thi tiếng Trung, buổi tối cô ấy vẫn ở thư viện đọc sách (2 phút).\nCách làm:\n1. Ý chính: 她 – 在图书馆 – 准备考试. Ở đây "准备" là động từ + tân ngữ (准备考试 = ôn, chuẩn bị cho kỳ thi), không phải nghĩa "dự định" (准备 + động từ).\n2. Khung câu: chủ ngữ + thời gian + 在 + nơi chốn + 准备 + tân ngữ: "她晚上在图书馆准备明天的汉语考试。"\n3. Thêm trạng từ cho tự nhiên: 正在 (đang), 认真 (chăm chỉ), 还 (vẫn); soát chữ 备 và dấu "。".\nTiêu chí chấm cần chú ý (thang 0–3): dùng 准备 đúng nghĩa và từ loại, ngữ pháp – trật tự từ, chữ Hán đúng, câu liên quan đến tình huống.\nLỗi thường gặp: đặt "在图书馆" sau động từ như tiếng Việt ("她准备考试在图书馆"); thiếu 的 trong định ngữ ("明天的汉语考试"); nhầm 准备 với 准确 (chính xác); viết sai chữ 备.\nCụm từ hữu ích: 准备考试 (ôn thi); 为考试做准备 (chuẩn bị cho kỳ thi); 认真复习 (ôn tập chăm chỉ); 在图书馆看书 (đọc sách ở thư viện); 还在… (vẫn còn đang…).',
          en: 'Task: HSK 4 sentence writing – write ONE sentence using 准备 (zhǔnbèi, to prepare) for the scene: she has a Chinese exam tomorrow and is still reading in the library tonight (2 minutes).\nHow to do it:\n1. Core idea: 她 – 在图书馆 – 准备考试 (准备 + object = prepare for, not "plan to").\n2. Pattern: subject + time + 在 + place + 准备 + object: 她晚上在图书馆准备明天的汉语考试。\n3. Add 正在 / 认真 / 还 for naturalness; check 备 and the full stop.\nScoring focus (0–3): correct use of 准备, grammar and word order, correct characters, relevance.\nCommon mistakes: 在图书馆 after the verb; missing 的; confusing 准备 with 准确.\nUseful phrases: 准备考试; 为考试做准备; 认真复习.',
        },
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
        explanation: {
          vi: 'Yêu cầu: HSK 5 – viết đoạn văn khoảng 80 chữ Hán, dùng ĐỦ năm từ 周末 (cuối tuần), 朋友 (bạn bè), 公园 (công viên), 放松 (thư giãn), 天气 (thời tiết), thứ tự tuỳ ý (15 phút).\nCách làm:\n1. Chọn một câu chuyện liền mạch nối cả 5 từ: cuối tuần thời tiết đẹp → hẹn bạn đi công viên → làm gì ở đó → cảm thấy thư giãn.\n2. Viết 4–5 câu theo trình tự thời gian – sự việc – chi tiết – cảm nghĩ; dùng từ nối như 因为…所以…, 以后.\n3. Đánh dấu từng từ đã dùng; giữ khoảng 80 chữ (chấp nhận 60–120); soát chữ sai và dấu "，。".\nTiêu chí chấm cần chú ý (thang 0–5): dùng đủ và đúng 5 từ, mạch lạc, ngữ pháp đa dạng và chính xác, chữ Hán đúng, độ dài.\nLỗi thường gặp: quên một từ (hay sót 放松 hoặc 天气); đặt 放松 sai chỗ (nên dùng "让我很放松"); các câu rời rạc như liệt kê; dịch từng chữ từ tiếng Việt.\nCụm từ hữu ích: 天气特别好 (thời tiết rất đẹp); 约朋友去公园 (hẹn bạn đi công viên); 散步、拍照 (đi dạo, chụp ảnh); 让我觉得很放松 (khiến tôi thấy rất thư giãn).',
          en: 'Task: HSK 5 short essay – about 80 characters using ALL five words 周末, 朋友, 公园, 放松, 天气 in any order (15 minutes).\nHow to do it:\n1. Build one connected story: nice weekend weather → friends → the park → feeling relaxed.\n2. Write 4–5 sentences with linkers such as 因为…所以….\n3. Tick off each word; keep to about 80 characters (60–120 accepted).\nScoring focus (0–5): all five words used correctly, coherence, accurate grammar, correct characters, length.\nCommon mistakes: a missing word (often 放松 or 天气); misplaced 放松; disconnected sentences.\nUseful phrases: 天气特别好; 约朋友去公园; 让我觉得很放松.',
        },
        tags: ['writing:hsk5_essay'],
      }),
    },
  ];
}

/**
 * Demo: learner_pro (Pro TOEIC) nhận thêm quyền Pro IELTS (entitlement `promo`, không hết hạn) để thử chấm Writing IELTS.
 * Cấp ĐỦ tính năng của gói ielts_pro_monthly – EntitlementService coi người có entitlement là Pro và không gộp tính năng Free.
 * D8: cùng cách cho JLPT (jlpt_pro_yearly) và HSK (hsk_pro_yearly) – thử luyện nói JLPT, HSKK, shadowing/phát âm CJK (A439).
 */
async function grantDemoPro(db: Db, userId: string, programCode: string, planCode: string): Promise<void> {
  const [plan] = await db
    .select({ features: billingPlans.features })
    .from(billingPlans)
    .where(eq(billingPlans.code, planCode))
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
        programCode,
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
  if (proUserId) {
    await grantDemoPro(db, proUserId, 'ielts', 'ielts_pro_monthly');
    await grantDemoPro(db, proUserId, 'jlpt', 'jlpt_pro_yearly');
    await grantDemoPro(db, proUserId, 'hsk', 'hsk_pro_yearly');
  }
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
