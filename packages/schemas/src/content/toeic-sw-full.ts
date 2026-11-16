import type { z } from 'zod';
import type { essayContentSchema, speakingContentSchema } from '../question/content.js';

/**
 * C7 – đề TOEIC Speaking và Writing ĐẦY ĐỦ mẫu: "Speaking – Đề 01" (11 câu) và "Writing – Đề 01" (8 câu). Nội dung TỰ BIÊN SOẠN
 * (source = 'human'), tên người/công ty/địa danh hư cấu, tranh SVG tự vẽ – KHÔNG sao chép đề ETS (CLAUDE.md §10). Dùng chung seed
 * demo (db/seed/demo/toeic-sw-full.seed.ts) và API giả lập của web. `image` = khoá ảnh trong TOEIC_SW_IMAGES (seed đổi thành
 * media asset id). `image_description` chỉ cho AI chấm – không trả người học (toPublicContent).
 */

export interface ToeicSwImage {
  svg: string;
  alt: { vi: string; en: string };
}

export interface ToeicSwFullItem {
  key: string;
  section: string;
  topic: string;
  difficulty: 'A2' | 'B1' | 'B2';
  image?: string;
  content: Omit<z.input<typeof speakingContentSchema>, 'image_asset_id'> | Omit<z.input<typeof essayContentSchema>, 'image_asset_id'>;
}

export interface ToeicSwFullSet {
  code: string;
  title: { vi: string; en: string };
  duration_sec: number;
  items: ToeicSwFullItem[];
}

const svg = (label: string, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" width="480" height="320" role="img" aria-label="${label}">${body}</svg>`;
const person = (x: number, y: number, shirt: string, skin = '#e8b98f', hair = '#4a2f22') =>
  `<circle cx="${x}" cy="${y}" r="16" fill="${skin}"/><path d="M${x - 16} ${y - 4} C${x - 16} ${y - 22} ${x + 16} ${y - 22} ${x + 16} ${y - 4}" fill="${hair}"/><rect x="${x - 16}" y="${y + 18}" width="32" height="58" rx="8" fill="${shirt}"/>`;

export const TOEIC_SW_IMAGES: Readonly<Record<string, ToeicSwImage>> = {
  'toeic-sw:market': {
    alt: { vi: 'Quầy trái cây ở chợ ngoài trời', en: 'A fruit stall at an outdoor market' },
    svg: svg(
      'A fruit stall at an outdoor market',
      `<rect width="480" height="320" fill="#eaf4fb"/><rect y="250" width="480" height="70" fill="#cdbb9a"/>` +
        `<path d="M60 70 L420 70 L440 110 L40 110 Z" fill="#d94b4b"/>${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<path d="M${60 + i * 40} 70 L${80 + i * 40} 70 L${84 + i * 40} 110 L${64 + i * 40} 110 Z" fill="#ffffff"/>`).join('')}` +
        `<rect x="70" y="110" width="8" height="140" fill="#7a5a3a"/><rect x="402" y="110" width="8" height="140" fill="#7a5a3a"/>` +
        `${person(170, 140, '#3c8d5a')}<rect x="60" y="190" width="360" height="20" fill="#9b7448"/><rect x="70" y="210" width="12" height="40" fill="#7a5a3a"/><rect x="398" y="210" width="12" height="40" fill="#7a5a3a"/>` +
        `${[0, 1, 2, 3, 4].map((i) => `<circle cx="${90 + i * 18}" cy="182" r="9" fill="#d23b2a"/>`).join('')}${[0, 1, 2, 3, 4].map((i) => `<circle cx="${210 + i * 18}" cy="182" r="9" fill="#f29b1d"/>`).join('')}` +
        `<path d="M320 178 C330 160 360 160 372 176" stroke="#f2d23c" stroke-width="10" fill="none"/><rect x="100" y="150" width="34" height="18" fill="#fff" stroke="#333"/><rect x="226" y="150" width="34" height="18" fill="#fff" stroke="#333"/>` +
        `${person(300, 150, '#6a5acd', '#c98f63', '#222')}<rect x="250" y="190" width="36" height="34" fill="#d9c29a" stroke="#8a6534"/><path d="M316 200 L346 200 L340 236 L322 236 Z" fill="#b97a3d"/>`,
    ),
  },
  'toeic-sw:meeting': {
    alt: { vi: 'Ba đồng nghiệp họp quanh bàn, màn hình hiển thị biểu đồ', en: 'Three colleagues in a meeting room looking at a chart on a screen' },
    svg: svg(
      'Three colleagues in a meeting room looking at a chart on a screen',
      `<rect width="480" height="320" fill="#f3f1ec"/><rect x="40" y="30" width="200" height="120" fill="#2f3b4c"/><rect x="50" y="40" width="180" height="100" fill="#ffffff"/>` +
        `<rect x="70" y="100" width="24" height="30" fill="#1f4e79"/><rect x="110" y="80" width="24" height="50" fill="#1f4e79"/><rect x="150" y="60" width="24" height="70" fill="#1f4e79"/><rect x="190" y="70" width="24" height="60" fill="#e0a526"/>` +
        `<rect x="330" y="30" width="120" height="140" fill="#cfe6f7" stroke="#7a8a99" stroke-width="4"/><line x1="390" y1="30" x2="390" y2="170" stroke="#7a8a99" stroke-width="4"/>` +
        `${person(120, 175, '#5b7fb5')}<path d="M136 205 L180 160" stroke="#e8b98f" stroke-width="8"/>${person(250, 175, '#c0504d', '#c98f63', '#222')}${person(370, 185, '#3c8d5a', '#e8b98f', '#8a5a2b')}` +
        `<ellipse cx="250" cy="265" rx="200" ry="34" fill="#8a6d4b"/><rect x="225" y="236" width="50" height="22" fill="#333d48"/><rect x="230" y="232" width="40" height="6" fill="#9aa3ad"/>` +
        `<rect x="350" y="240" width="16" height="18" fill="#ffffff" stroke="#555"/><rect x="30" y="230" width="26" height="40" fill="#b5542f"/><path d="M43 230 C30 200 34 190 40 180 M43 230 C50 200 56 192 62 186" stroke="#3c8d5a" stroke-width="5" fill="none"/>`,
    ),
  },
  'toeic-sw:park-bench': {
    alt: { vi: 'Một người đàn ông ngồi ghế đá công viên đọc báo', en: 'A man reading a newspaper on a park bench' },
    svg: svg(
      'A man reading a newspaper on a park bench',
      `<rect width="480" height="320" fill="#e6f2e0"/><rect y="250" width="480" height="70" fill="#8fbf6a"/><rect x="380" y="90" width="20" height="170" fill="#7a5a3a"/><circle cx="390" cy="80" r="60" fill="#3c8d5a"/>` +
        `<rect x="120" y="200" width="200" height="12" fill="#8a6d4b"/><rect x="120" y="170" width="200" height="10" fill="#8a6d4b"/><rect x="130" y="212" width="10" height="40" fill="#555"/><rect x="300" y="212" width="10" height="40" fill="#555"/>` +
        `${person(210, 140, '#1f4e79')}<rect x="194" y="194" width="14" height="54" fill="#2f3b4c"/><rect x="212" y="194" width="14" height="54" fill="#2f3b4c"/>` +
        `<rect x="168" y="150" width="84" height="56" fill="#f8f8f2" stroke="#999"/><line x1="210" y1="150" x2="210" y2="206" stroke="#999"/>${[0, 1, 2, 3].map((i) => `<line x1="176" y1="${162 + i * 10}" x2="204" y2="${162 + i * 10}" stroke="#bbb" stroke-width="3"/>`).join('')}`,
    ),
  },
  'toeic-sw:cafe-laptop': {
    alt: { vi: 'Một người phụ nữ làm việc trên máy tính xách tay trong quán cà phê', en: 'A woman working on a laptop in a café' },
    svg: svg(
      'A woman working on a laptop in a café',
      `<rect width="480" height="320" fill="#f6eee3"/><rect x="40" y="40" width="160" height="110" fill="#cfe6f7" stroke="#8a6d4b" stroke-width="5"/><rect x="300" y="50" width="140" height="20" fill="#8a6d4b"/>` +
        `${[0, 1, 2].map((i) => `<rect x="${310 + i * 44}" y="20" width="26" height="30" fill="#b5542f"/>`).join('')}` +
        `${person(240, 150, '#d17a9e', '#e8b98f', '#2a1a12')}<rect x="150" y="225" width="200" height="14" fill="#6b4f35"/><rect x="240" y="239" width="16" height="60" fill="#6b4f35"/>` +
        `<path d="M200 225 L240 225 L250 192 L210 192 Z" fill="#9aa3ad"/><rect x="196" y="222" width="60" height="5" fill="#555"/><path d="M256 200 L222 214" stroke="#e8b98f" stroke-width="7"/>` +
        `<rect x="300" y="200" width="24" height="25" rx="3" fill="#ffffff" stroke="#555"/><path d="M324 206 C334 206 334 218 324 218" stroke="#555" stroke-width="3" fill="none"/><path d="M306 194 C308 186 314 186 312 178" stroke="#bbb" stroke-width="2" fill="none"/>`,
    ),
  },
  'toeic-sw:bus-stop': {
    alt: { vi: 'Mọi người đứng chờ ở trạm xe buýt, xe buýt đang đến', en: 'People waiting at a bus stop as a bus approaches' },
    svg: svg(
      'People waiting at a bus stop as a bus approaches',
      `<rect width="480" height="320" fill="#e9eef3"/><rect y="250" width="480" height="70" fill="#7d858e"/><rect y="244" width="480" height="8" fill="#c9ced3"/>` +
        `<rect x="40" y="90" width="190" height="10" fill="#4a5a6a"/><rect x="40" y="100" width="6" height="146" fill="#4a5a6a"/><rect x="224" y="100" width="6" height="146" fill="#4a5a6a"/><rect x="50" y="104" width="170" height="80" fill="#cfe6f7" opacity="0.6"/>` +
        `<rect x="250" y="70" width="6" height="176" fill="#555"/><rect x="236" y="70" width="34" height="34" rx="17" fill="#1f4e79"/><text x="253" y="93" font-size="16" text-anchor="middle" fill="#fff">B</text>` +
        `${person(90, 160, '#e07b2d')}${person(140, 165, '#5b7fb5', '#c98f63', '#222')}${person(190, 160, '#3c8d5a', '#e8b98f', '#8a5a2b')}` +
        `<rect x="300" y="140" width="190" height="96" rx="12" fill="#e0a526"/><rect x="315" y="156" width="40" height="34" fill="#cfe6f7"/><rect x="365" y="156" width="40" height="34" fill="#cfe6f7"/><rect x="415" y="156" width="40" height="34" fill="#cfe6f7"/>` +
        `<circle cx="340" cy="240" r="16" fill="#222"/><circle cx="450" cy="240" r="16" fill="#222"/>`,
    ),
  },
  'toeic-sw:chef': {
    alt: { vi: 'Một đầu bếp khuấy nồi súp lớn trong bếp nhà hàng', en: 'A chef stirring a large pot in a restaurant kitchen' },
    svg: svg(
      'A chef stirring a large pot in a restaurant kitchen',
      `<rect width="480" height="320" fill="#f1f3f4"/>${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${i * 80}" y="0" width="80" height="120" fill="none" stroke="#d6dadd"/>`).join('')}<rect x="40" y="200" width="400" height="120" fill="#9aa3ad"/><rect x="40" y="196" width="400" height="8" fill="#c9ced3"/>` +
        `<rect x="120" y="140" width="110" height="60" rx="6" fill="#5a6470"/><ellipse cx="175" cy="140" rx="55" ry="10" fill="#7a8490"/><path d="M150 132 C158 110 166 110 160 90 M190 132 C198 112 204 108 198 92" stroke="#ccc" stroke-width="3" fill="none"/>` +
        `${person(300, 110, '#ffffff', '#e8b98f', '#4a2f22')}<rect x="284" y="60" width="32" height="26" rx="8" fill="#ffffff" stroke="#bbb"/><path d="M284 150 L220 150" stroke="#e8b98f" stroke-width="8"/><path d="M222 150 L190 128" stroke="#8a6534" stroke-width="5"/>` +
        `<rect x="360" y="150" width="60" height="44" fill="#ffffff" stroke="#bbb"/>${[0, 1, 2].map((i) => `<circle cx="${372 + i * 18}" cy="172" r="7" fill="#d23b2a"/>`).join('')}`,
    ),
  },
  'toeic-sw:bicycle-repair': {
    alt: { vi: 'Một người đàn ông quỳ sửa bánh xe đạp', en: 'A man kneeling to repair a bicycle wheel' },
    svg: svg(
      'A man kneeling to repair a bicycle wheel',
      `<rect width="480" height="320" fill="#eef1f4"/><rect y="250" width="480" height="70" fill="#b9b2a4"/>` +
        `<circle cx="300" cy="200" r="48" fill="none" stroke="#222" stroke-width="8"/><circle cx="420" cy="200" r="48" fill="none" stroke="#222" stroke-width="8"/><circle cx="300" cy="200" r="5" fill="#555"/>` +
        `${[0, 1, 2, 3].map((i) => `<line x1="300" y1="200" x2="${300 + 44 * Math.cos((i * Math.PI) / 4)}" y2="${200 + 44 * Math.sin((i * Math.PI) / 4)}" stroke="#777" stroke-width="2"/>`).join('')}` +
        `<path d="M300 200 L350 140 L410 140 L420 200 M350 140 L360 200 L300 200" stroke="#c0504d" stroke-width="7" fill="none"/><rect x="398" y="124" width="28" height="8" fill="#333"/><rect x="340" y="128" width="26" height="8" fill="#333"/>` +
        `${person(200, 150, '#1f4e79')}<rect x="186" y="226" width="40" height="24" fill="#2f3b4c"/><path d="M216 180 L262 196" stroke="#e8b98f" stroke-width="8"/><path d="M262 196 L284 204" stroke="#888" stroke-width="5"/>` +
        `<rect x="110" y="236" width="50" height="16" fill="#e0a526"/><path d="M120 236 L126 226 L144 226 L150 236" stroke="#333" stroke-width="3" fill="none"/>`,
    ),
  },
};

const SPEAKING_RUBRIC = 'grade_speaking_toeic';
const WRITING_RUBRIC = 'grade_writing_toeic';

const READ_ALOUD = 'Read the text on the screen aloud. You will have 45 seconds to prepare. Then you will have 45 seconds to read the text aloud.';
const DESCRIBE = 'Describe the picture on your screen in as much detail as you can. You will have 45 seconds to prepare. Then you will have 30 seconds to speak about the picture.';
const INTERVIEW = 'Imagine that a community magazine is writing an article about how people use public parks. You have agreed to answer some questions in a telephone interview. You will have 3 seconds to prepare after you hear each question.';
const INFO_DIRECTIONS = 'You will answer three questions based on the information provided. You will have 45 seconds to read the information before the questions begin. You will have 3 seconds to prepare after each question.';
const FORUM_INFO = [
  'Brightwater Regional Business Forum',
  'Hallam Conference Centre, Room 3 · Thursday, June 12',
  '',
  '9:00 a.m.   Registration and coffee',
  '9:30 a.m.   Opening talk: Growing a small business – Dana Ortiz, Ortiz Bakeries',
  '10:30 a.m.  Workshop: Online marketing on a small budget – Felix Grant',
  '12:00 p.m.  Lunch (included with registration)',
  '1:30 p.m.   Panel discussion: Finding and keeping good staff',
  '3:00 p.m.   Workshop: Managing cash flow – Mei Lin Torres (CANCELLED)',
  '4:00 p.m.   Closing remarks',
  '',
  'Registration: $45 (members of the Brightwater Business Club: $30)',
].join('\n');
const OPINION = 'Give your opinion about a specific topic. Be sure to say as much as you can in the time allowed. You will have 45 seconds to prepare. Then you will have 60 seconds to speak.';

export const TOEIC_SPEAKING_FULL_01: ToeicSwFullSet = {
  code: 'toeic-speaking-full-01',
  title: { vi: 'TOEIC Speaking – Đề đầy đủ 01', en: 'TOEIC Speaking – Full test 01' },
  duration_sec: 1200,
  items: [
    {
      key: 'toeic-speaking-full-01-q1',
      section: 'speaking_q1_2',
      topic: 'travel',
      difficulty: 'B1',
      content: {
        type: 'speaking', stem: READ_ALOUD, task_type: 'toeic_s_q1_2', prep_seconds: 45, response_seconds: 45, rubric_code: SPEAKING_RUBRIC, question_number: 1,
        reading_text: 'Attention, passengers on the eleven fifteen express to Port Halden. Because of scheduled track maintenance, this train will now depart from platform six instead of platform two. Refreshments are available in the main hall, and staff members in green jackets can help you with heavy luggage. We apologise for any inconvenience, and thank you for travelling with Coastline Rail.',
        tags: ['speaking:q1_2', 'announcement'],
      },
    },
    {
      key: 'toeic-speaking-full-01-q2',
      section: 'speaking_q1_2',
      topic: 'travel',
      difficulty: 'B1',
      content: {
        type: 'speaking', stem: READ_ALOUD, task_type: 'toeic_s_q1_2', prep_seconds: 45, response_seconds: 45, rubric_code: SPEAKING_RUBRIC, question_number: 2,
        reading_text: 'Are you looking for a relaxing weekend away? Willowmere Lodge offers comfortable rooms, a heated indoor pool, and guided walks through the surrounding hills. Our restaurant serves fresh, locally grown food every evening. Book two nights before the end of May, and your third night is free. Call us today, or visit our website to reserve your stay.',
        tags: ['speaking:q1_2', 'advertisement'],
      },
    },
    {
      key: 'toeic-speaking-full-01-q3',
      section: 'speaking_q3_4',
      topic: 'shopping',
      difficulty: 'B1',
      image: 'toeic-sw:market',
      content: {
        type: 'speaking', stem: DESCRIBE, task_type: 'toeic_s_q3_4', prep_seconds: 45, response_seconds: 30, rubric_code: SPEAKING_RUBRIC, question_number: 3,
        image_description: 'An outdoor market on a sunny day. A fruit stall has a red-and-white striped awning on two wooden posts. Red apples, oranges and a bunch of bananas are on a wooden table, with small white price signs. A vendor in a green shirt stands behind the table. On the right, a woman in a purple top holds a paper bag; a cardboard box of fruit sits on the table edge.',
        tags: ['speaking:q3_4'],
      },
    },
    {
      key: 'toeic-speaking-full-01-q4',
      section: 'speaking_q3_4',
      topic: 'office',
      difficulty: 'B1',
      image: 'toeic-sw:meeting',
      content: {
        type: 'speaking', stem: DESCRIBE, task_type: 'toeic_s_q3_4', prep_seconds: 45, response_seconds: 30, rubric_code: SPEAKING_RUBRIC, question_number: 4,
        image_description: 'A meeting room. Three colleagues sit around an oval wooden table. On the left, a man in a blue shirt points at a wall screen that shows a bar chart. In the middle, a woman in a red top sits behind a laptop. On the right, a man in a green shirt sits near a coffee cup. There is a potted plant in the corner and a window on the right.',
        tags: ['speaking:q3_4'],
      },
    },
    {
      key: 'toeic-speaking-full-01-q5',
      section: 'speaking_q5_7',
      topic: 'health',
      difficulty: 'A2',
      content: { type: 'speaking', stem: INTERVIEW, task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 5, questions: ['How often do you visit a park, and who do you usually go with?'], tags: ['speaking:q5_7'] },
    },
    {
      key: 'toeic-speaking-full-01-q6',
      section: 'speaking_q5_7',
      topic: 'health',
      difficulty: 'A2',
      content: { type: 'speaking', stem: INTERVIEW, task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 6, questions: ['What do you usually do when you spend time at a park?'], tags: ['speaking:q5_7'] },
    },
    {
      key: 'toeic-speaking-full-01-q7',
      section: 'speaking_q5_7',
      topic: 'health',
      difficulty: 'B1',
      content: { type: 'speaking', stem: INTERVIEW, task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 30, rubric_code: SPEAKING_RUBRIC, question_number: 7, questions: ['What is one change that would make the parks in your area more enjoyable? Why?'], tags: ['speaking:q5_7'] },
    },
    {
      key: 'toeic-speaking-full-01-q8',
      section: 'speaking_q8_10',
      topic: 'business',
      difficulty: 'B1',
      content: { type: 'speaking', stem: INFO_DIRECTIONS, task_type: 'toeic_s_q8_10', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 8, info_text: FORUM_INFO, questions: ['Hi, I am thinking of going to the business forum. What time does it start, and where is it being held?'], answer_key: { model_answer: 'The forum starts at 9 a.m. with registration and coffee, and it is being held in Room 3 at the Hallam Conference Centre.' }, tags: ['speaking:q8_10'] },
    },
    {
      key: 'toeic-speaking-full-01-q9',
      section: 'speaking_q8_10',
      topic: 'business',
      difficulty: 'B1',
      content: { type: 'speaking', stem: INFO_DIRECTIONS, task_type: 'toeic_s_q8_10', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 9, info_text: FORUM_INFO, questions: ['I heard the workshop on online marketing is in the afternoon. Is that right?'], answer_key: { model_answer: 'Actually, no. The online marketing workshop with Felix Grant is in the morning, at 10:30.' }, tags: ['speaking:q8_10'] },
    },
    {
      key: 'toeic-speaking-full-01-q10',
      section: 'speaking_q8_10',
      topic: 'business',
      difficulty: 'B1',
      content: { type: 'speaking', stem: INFO_DIRECTIONS, task_type: 'toeic_s_q8_10', prep_seconds: 3, response_seconds: 30, rubric_code: SPEAKING_RUBRIC, question_number: 10, info_text: FORUM_INFO, questions: ['I can only come after lunch. Could you tell me about all the sessions in the afternoon?'], answer_key: { model_answer: 'At 1:30 there is a panel discussion on finding and keeping good staff. The cash flow workshop at 3:00 has been cancelled, and the forum ends with closing remarks at 4:00.' }, tags: ['speaking:q8_10'] },
    },
    {
      key: 'toeic-speaking-full-01-q11',
      section: 'speaking_q11',
      topic: 'office',
      difficulty: 'B2',
      content: { type: 'speaking', stem: OPINION, task_type: 'toeic_s_q11', prep_seconds: 45, response_seconds: 60, rubric_code: SPEAKING_RUBRIC, question_number: 11, questions: ['Do you agree or disagree with the following statement? Employees learn more from working on a team than from working alone. Use specific reasons and examples to support your opinion.'], tags: ['speaking:q11'] },
    },
  ],
};

const PICTURE = 'Write ONE sentence that is based on the picture. Use the TWO words or phrases shown below the picture. You may change the forms of the words and use them in any order.';
const EMAIL = (role: string) => `Read the e-mail below. Respond to the e-mail as if you are ${role}.`;

const picture = (n: number, image: string, keywords: [string, string], description: string, model: string, topic: string): ToeicSwFullItem => ({
  key: `toeic-writing-full-01-q${n}`,
  section: 'writing_q1_5',
  topic,
  difficulty: 'B1',
  image,
  content: { type: 'essay', stem: PICTURE, task_type: 'toeic_w_q1_5', word_limit: { min: 4, max: 40 }, time_limit_sec: 96, rubric_code: WRITING_RUBRIC, question_number: n, keywords, image_description: description, answer_key: { model_answer: model }, tags: ['writing:q1_5'] },
});

export const TOEIC_WRITING_FULL_01: ToeicSwFullSet = {
  code: 'toeic-writing-full-01',
  title: { vi: 'TOEIC Writing – Đề đầy đủ 01', en: 'TOEIC Writing – Full test 01' },
  duration_sec: 3600,
  items: [
    picture(1, 'toeic-sw:park-bench', ['newspaper', 'while'], 'A park. A man in a blue shirt sits on a wooden bench and holds an open newspaper in front of him. A large tree stands on the right; the grass is green.', 'A man is reading a newspaper while he sits on a park bench.', 'travel'),
    picture(2, 'toeic-sw:cafe-laptop', ['laptop', 'next to'], 'A café with a window and shelves of jars. A woman in a pink top sits at a small wooden table and types on a silver laptop. A cup of hot coffee is next to the laptop.', 'The woman is working on her laptop next to a cup of coffee.', 'office'),
    picture(3, 'toeic-sw:bus-stop', ['wait', 'because'], 'A street. Three people stand under a bus shelter beside a round bus-stop sign. A yellow bus is arriving from the right.', 'Three people are waiting at the bus stop because they need to get to work.', 'travel'),
    picture(4, 'toeic-sw:chef', ['stir', 'pot'], 'A restaurant kitchen with tiled walls. A chef in a white uniform and white hat stirs a large steaming pot on the stove with a wooden spoon. A tray of tomatoes is on the counter.', 'The chef is stirring soup in a large pot.', 'business'),
    picture(5, 'toeic-sw:bicycle-repair', ['repair', 'so that'], 'Outdoors on a paved area. A man in a blue shirt kneels next to a red bicycle and works on the front wheel with a tool. A yellow toolbox is on the ground beside him.', 'The man is repairing his bicycle so that he can ride it to work tomorrow.', 'logistics'),
    {
      key: 'toeic-writing-full-01-q6',
      section: 'writing_q6_7',
      topic: 'hr',
      difficulty: 'B1',
      content: {
        type: 'essay', stem: EMAIL('a volunteer for the festival'), task_type: 'toeic_w_q6_7', word_limit: { min: 50, max: 250 }, time_limit_sec: 600, rubric_code: WRITING_RUBRIC, question_number: 6,
        request_text: 'From: Marcus Lee, Volunteer Coordinator, Riverside Arts Festival\nTo: Festival volunteers\nSubject: Volunteering at this year’s festival\n\nThank you for signing up to volunteer at the Riverside Arts Festival, which runs from July 18 to July 20. We need help with ticket sales, setting up the stages, and guiding visitors around the site. Please let me know which days you are available and which tasks interest you most.\n\nBest regards,\nMarcus Lee',
        bullets: ['give TWO pieces of information about when you are available', 'ask ONE question about the volunteer work'],
        tags: ['writing:email'],
      },
    },
    {
      key: 'toeic-writing-full-01-q7',
      section: 'writing_q6_7',
      topic: 'office',
      difficulty: 'B1',
      content: {
        type: 'essay', stem: EMAIL('a tenant of the building'), task_type: 'toeic_w_q6_7', word_limit: { min: 50, max: 250 }, time_limit_sec: 600, rubric_code: WRITING_RUBRIC, question_number: 7,
        request_text: 'From: Ellen Shaw, Building Manager, Corley Tower\nTo: All tenants\nSubject: Lobby renovation\n\nDear tenants,\n\nNext month we will begin renovating the main lobby of Corley Tower. The work will take about three weeks. During this time, the front entrance will be closed, and visitors will need to use the side door on Pine Street. We would like to hear your ideas before the work begins.\n\nEllen Shaw',
        bullets: ['make TWO suggestions for the new lobby', 'describe ONE concern you have about the renovation period'],
        tags: ['writing:email'],
      },
    },
    {
      key: 'toeic-writing-full-01-q8',
      section: 'writing_q8',
      topic: 'finance',
      difficulty: 'B2',
      content: {
        type: 'essay',
        stem: 'Some people prefer to live close to their workplace, even if housing there is more expensive. Others prefer to live farther away, where housing is cheaper, and travel to work every day. Which do you prefer? Give reasons or examples to support your opinion.\n\nWrite at least 300 words.',
        task_type: 'toeic_w_q8', word_limit: { min: 300 }, time_limit_sec: 1800, rubric_code: WRITING_RUBRIC, question_number: 8, tags: ['writing:q8'],
      },
    },
  ],
};

export const TOEIC_SW_FULL_SETS: readonly ToeicSwFullSet[] = [TOEIC_SPEAKING_FULL_01, TOEIC_WRITING_FULL_01];
