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
        explanation: {
          vi: 'Yêu cầu: Đọc to thông báo nhà ga: chuyến tàu nhanh 11:15 đi Port Halden đổi sang sân ga số 6 (45 giây chuẩn bị, 45 giây đọc).\nCách làm:\n1. Lúc chuẩn bị, đánh dấu chỗ ngắt: sau "Attention", sau "Port Halden", trước "instead of platform two".\n2. Nhấn thông tin mới: "platform six", "platform two", "green jackets", "heavy luggage"; đọc rõ giờ "eleven fifteen".\n3. Giữ giọng thông báo chậm, rõ; xuống giọng ở cuối mỗi câu.\nTiêu chí chấm cần chú ý: phát âm; ngữ điệu và trọng âm (nhấn từ khoá, ngắt đúng cụm).\nLỗi thường gặp: nuốt âm cuối (passengers, jackets, scheduled); sai trọng âm MAIN-te-nance, a-POL-o-gise, in-con-VEN-ience; đọc một hơi không ngắt.\nCụm từ hữu ích: scheduled track maintenance (bảo trì đường ray theo lịch); depart from platform six (khởi hành từ sân ga 6); refreshments (đồ ăn uống nhẹ); apologise for any inconvenience (xin lỗi vì sự bất tiện).',
          en: 'Task: Read aloud a station announcement: the 11:15 express to Port Halden now leaves from platform six (45 s prep, 45 s reading).\nHow to do it:\n1. Mark pauses: after "Attention", after "Port Halden", before "instead of platform two".\n2. Stress the new information: "six", "two", "green jackets", "heavy luggage".\n3. Speak slowly, falling at each full stop.\nScoring focus: pronunciation; intonation and stress.\nCommon mistakes: dropped final sounds (passengers, jackets); wrong stress in MAINtenance, aPOLogise, inconVENience.\nUseful phrases: scheduled track maintenance; apologise for any inconvenience.',
        },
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
        explanation: {
          vi: 'Yêu cầu: Đọc to quảng cáo nhà nghỉ Willowmere Lodge (45 giây chuẩn bị, 45 giây đọc).\nCách làm:\n1. Câu mở là câu hỏi Yes/No "Are you looking for…?" → lên giọng ở "weekend away?".\n2. Câu liệt kê "comfortable rooms, a heated indoor pool, and guided walks…": lên giọng nhẹ ở hai mục đầu, xuống giọng ở mục cuối.\n3. Nhấn ưu đãi "two nights", "end of May", "third night is free"; câu kêu gọi cuối đọc dứt khoát, hào hứng.\nTiêu chí chấm cần chú ý: phát âm; ngữ điệu và trọng âm (câu hỏi, câu liệt kê, từ mang thông tin chính).\nLỗi thường gặp: "Lodge" thiếu âm /dʒ/ cuối; "comfortable" đọc đủ 4 âm tiết (nên /ˈkʌmftəbl/); sai trọng âm "surrounding" (sur-ROUND-ing); "third" đọc /θ/ thành /t/.\nCụm từ hữu ích: a relaxing weekend away (kỳ nghỉ cuối tuần thư giãn); a heated indoor pool (hồ bơi trong nhà có sưởi); locally grown food (thực phẩm trồng tại địa phương); reserve your stay (đặt chỗ lưu trú).',
          en: 'Task: Read aloud an advertisement for Willowmere Lodge (45 s prep, 45 s reading).\nHow to do it:\n1. Use rising intonation on the opening Yes/No question ("…weekend away?").\n2. In the list "rooms, pool, and guided walks", rise on the first items and fall on the last.\n3. Stress the offer ("third night is free") and end with an energetic call to action.\nScoring focus: pronunciation; intonation and stress.\nCommon mistakes: missing final /dʒ/ in "Lodge"; four syllables in "comfortable"; wrong stress in "surROUNDing"; /t/ for /θ/ in "third".\nUseful phrases: a heated indoor pool; locally grown food; reserve your stay.',
        },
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
        explanation: {
          vi: 'Yêu cầu: Miêu tả chi tiết bức tranh quầy trái cây ở chợ ngoài trời (45 giây chuẩn bị, 30 giây nói).\nCách làm:\n1. Câu mở: "This picture was taken at an outdoor market on a sunny day."\n2. Tả từ trung tâm ra hai bên: người bán áo xanh lá đứng sau bàn gỗ bày táo đỏ, cam, một nải chuối và bảng giá nhỏ; bên phải, một phụ nữ áo tím cầm túi giấy, cạnh thùng các-tông đựng trái cây.\n3. Thêm chi tiết nền (mái che sọc đỏ trắng trên hai cột gỗ) và kết bằng suy đoán: "It looks like she is buying some fruit."\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc.\nLỗi thường gặp: chỉ liệt kê danh từ không thành câu; không dùng hiện tại tiếp diễn ("is standing", "is holding"); quên mạo từ; dừng lâu để tìm từ.\nCụm từ hữu ích: a striped awning (mái che sọc); a bunch of bananas (một nải chuối); a fruit vendor (người bán trái cây); in the background (phía sau).',
          en: 'Task: Describe a fruit stall at an outdoor market (45 s prep, 30 s speaking).\nHow to do it:\n1. Open with the setting: "This picture was taken at an outdoor market."\n2. Centre, then sides: a vendor in green behind apples, oranges and bananas; on the right, a woman in purple with a paper bag.\n3. Add the striped awning and end with a guess.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion.\nCommon mistakes: listing nouns without sentences; no present continuous; missing articles.\nUseful phrases: a striped awning; a bunch of bananas; a fruit vendor.',
        },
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
        explanation: {
          vi: 'Yêu cầu: Miêu tả bức tranh ba đồng nghiệp họp trong phòng họp (45 giây chuẩn bị, 30 giây nói).\nCách làm:\n1. Câu mở: "This is a picture of a business meeting in a meeting room."\n2. Tả từng người từ trái sang phải: người đàn ông áo xanh dương chỉ vào màn hình có biểu đồ cột; người phụ nữ áo đỏ ngồi sau máy tính xách tay; người đàn ông áo xanh lá ngồi cạnh tách cà phê.\n3. Thêm bàn gỗ bầu dục, chậu cây ở góc, cửa sổ bên phải; kết bằng suy đoán: "They seem to be discussing the sales figures."\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc.\nLỗi thường gặp: "point the screen" (thiếu "at"); nói "a chart" chung chung thay vì "a bar chart"; dùng "he" cho mọi người – nên nói "the man on the left", "the woman in the middle".\nCụm từ hữu ích: point at the screen (chỉ vào màn hình); a bar chart (biểu đồ cột); sit around an oval table (ngồi quanh bàn bầu dục); a potted plant (chậu cây).',
          en: 'Task: Describe three colleagues in a meeting room (45 s prep, 30 s speaking).\nHow to do it:\n1. Open with the setting: "This is a business meeting."\n2. Go from left to right: a man in blue pointing at a bar chart, a woman in red behind a laptop, a man in green next to a coffee cup.\n3. Add the oval table, plant and window, then a guess about the topic.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion.\nCommon mistakes: "point the screen"; vague "a chart"; unclear "he/she".\nUseful phrases: point at the screen; a bar chart; sit around an oval table.',
        },
        tags: ['speaking:q3_4'],
      },
    },
    {
      key: 'toeic-speaking-full-01-q5',
      section: 'speaking_q5_7',
      topic: 'health',
      difficulty: 'A2',
      content: {
        type: 'speaking', stem: INTERVIEW, task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 5, questions: ['How often do you visit a park, and who do you usually go with?'], tags: ['speaking:q5_7'],
        explanation: {
          vi: 'Yêu cầu: Trả lời câu hỏi phỏng vấn qua điện thoại của tạp chí cộng đồng về công viên: bạn đến công viên bao lâu một lần và thường đi với ai (3 giây chuẩn bị, 15 giây trả lời).\nCách làm:\n1. Trả lời đủ HAI ý ngay câu đầu – tần suất + người đi cùng: "I go to the park about twice a week, usually with my younger sister."\n2. Thêm một chi tiết ngắn về thời điểm hoặc lý do: "We usually go early in the morning, before work."\n3. Không mở bài dài – 15 giây chỉ đủ cho 2–3 câu.\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, mức độ liên quan và đầy đủ của nội dung.\nLỗi thường gặp: chỉ trả lời một ý (quên "who"); dùng thì tiếp diễn cho thói quen ("I am going…") thay vì hiện tại đơn; đặt trạng từ tần suất sai chỗ ("I go usually").\nCụm từ hữu ích: once/twice a week (một/hai lần mỗi tuần); every weekend (mỗi cuối tuần); with my family / my colleagues (với gia đình / đồng nghiệp); early in the morning (sáng sớm).',
          en: 'Task: Answer a phone-interview question about parks: how often you go and who you go with (3 s prep, 15 s).\nHow to do it:\n1. Answer both parts in the first sentence: "I go about twice a week, usually with my sister."\n2. Add one short detail: when or why you go.\n3. Skip long introductions – 15 seconds is only two or three sentences.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion, relevance and completeness.\nCommon mistakes: answering only "how often"; present continuous for habits; "I go usually".\nUseful phrases: twice a week; every weekend; with my family; early in the morning.',
        },
      },
    },
    {
      key: 'toeic-speaking-full-01-q6',
      section: 'speaking_q5_7',
      topic: 'health',
      difficulty: 'A2',
      content: {
        type: 'speaking', stem: INTERVIEW, task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 6, questions: ['What do you usually do when you spend time at a park?'], tags: ['speaking:q5_7'],
        explanation: {
          vi: 'Yêu cầu: Câu phỏng vấn thứ hai về công viên: bạn thường làm gì khi ở công viên (3 giây chuẩn bị, 15 giây trả lời).\nCách làm:\n1. Nêu ngay 1–2 hoạt động cụ thể: "I usually go jogging around the lake and then do some stretching."\n2. Thêm lý do hoặc cảm nhận ngắn: "It helps me feel relaxed before a busy day."\n3. Giữ thống nhất với câu 5 (cùng người đi, cùng thời điểm) để câu trả lời tự nhiên.\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, mức độ liên quan và đầy đủ của nội dung.\nLỗi thường gặp: liệt kê nhiều hoạt động mà không thành câu hoàn chỉnh; sai cấu trúc "go + V-ing" ("go to jogging"); dùng "play" cho mọi hoạt động ("play exercise").\nCụm từ hữu ích: go jogging / go for a walk (chạy bộ / đi dạo); do some exercise (tập thể dục); have a picnic (đi picnic); sit on a bench and read (ngồi ghế đá đọc sách); get some fresh air (hít thở không khí trong lành).',
          en: 'Task: Say what you usually do at a park (3 s prep, 15 s).\nHow to do it:\n1. Name one or two specific activities: "I usually go jogging around the lake."\n2. Add a short reason: "It helps me relax before a busy day."\n3. Stay consistent with your answer to question 5.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion, relevance and completeness.\nCommon mistakes: a list of activities without full sentences; "go to jogging"; "play exercise".\nUseful phrases: go for a walk; do some exercise; have a picnic; get some fresh air.',
        },
      },
    },
    {
      key: 'toeic-speaking-full-01-q7',
      section: 'speaking_q5_7',
      topic: 'health',
      difficulty: 'B1',
      content: {
        type: 'speaking', stem: INTERVIEW, task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 30, rubric_code: SPEAKING_RUBRIC, question_number: 7, questions: ['What is one change that would make the parks in your area more enjoyable? Why?'], tags: ['speaking:q5_7'],
        explanation: {
          vi: 'Yêu cầu: Đề xuất MỘT thay đổi giúp công viên nơi bạn sống dễ chịu hơn và giải thích vì sao (3 giây chuẩn bị, 30 giây trả lời).\nCách làm:\n1. Nêu đề xuất rõ ràng ở câu đầu: "I think the parks in my area need more shade trees and benches."\n2. Giải thích 1–2 lý do: "In summer it is very hot, so elderly people cannot sit outside for long."\n3. Nêu kết quả mong đợi rồi kết: "If there were more trees, more families would spend time there."\nTiêu chí chấm cần chú ý: như câu 5–6, cộng thêm việc phát triển ý (lý do, ví dụ) đủ cho 30 giây.\nLỗi thường gặp: kể nhiều thay đổi mà không giải thích cái nào (đề chỉ hỏi ONE change); quên trả lời "Why?"; sai câu điều kiện ("If there are more trees, people would…").\nCụm từ hữu ích: It would be great if… (Sẽ thật tốt nếu…); more shade / seating / lighting (thêm bóng mát / ghế ngồi / đèn); public restrooms (nhà vệ sinh công cộng); The main reason is that… (Lý do chính là…); As a result,… (Nhờ vậy,…).',
          en: 'Task: Suggest ONE change that would make local parks more enjoyable and explain why (3 s prep, 30 s).\nHow to do it:\n1. State the change first: "The parks in my area need more shade trees and benches."\n2. Give one or two reasons: "It is very hot in summer, so older people cannot sit outside for long."\n3. Finish with the result: "If there were more trees, more families would go there."\nScoring focus: as in questions 5–6, plus enough development for 30 seconds.\nCommon mistakes: several changes with no reasons; forgetting "Why?"; mixed conditionals.\nUseful phrases: It would be great if…; more seating and lighting; The main reason is that…',
        },
      },
    },
    {
      key: 'toeic-speaking-full-01-q8',
      section: 'speaking_q8_10',
      topic: 'business',
      difficulty: 'B1',
      content: {
        type: 'speaking', stem: INFO_DIRECTIONS, task_type: 'toeic_s_q8_10', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 8, info_text: FORUM_INFO, questions: ['Hi, I am thinking of going to the business forum. What time does it start, and where is it being held?'], answer_key: { model_answer: 'The forum starts at 9 a.m. with registration and coffee, and it is being held in Room 3 at the Hallam Conference Centre.' }, tags: ['speaking:q8_10'],
        explanation: {
          vi: 'Yêu cầu: Dựa vào lịch Diễn đàn Doanh nghiệp vùng Brightwater, cho người gọi biết diễn đàn bắt đầu lúc mấy giờ và tổ chức ở đâu (45 giây đọc thông tin, 3 giây chuẩn bị, 15 giây trả lời).\nCách làm:\n1. Trong 45 giây đọc, nắm khung chính: địa điểm (Hallam Conference Centre, Room 3), ngày (Thursday, June 12), giờ bắt đầu 9:00, phí và phiên bị huỷ.\n2. Trả lời đủ hai ý bằng câu hoàn chỉnh: "The forum starts at 9 a.m. with registration and coffee, and it will be held in Room 3 at the Hallam Conference Centre."\n3. Còn thời gian thì thêm ngày "on Thursday, June 12".\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, độ chính xác thông tin.\nLỗi thường gặp: đọc nguyên dạng ghi chú; lấy 9:30 (bài nói mở đầu) làm giờ bắt đầu; quên "Room 3".\nCụm từ hữu ích: It starts at… (Bắt đầu lúc…); It will be held in… (Sẽ được tổ chức tại…); registration (đăng ký).',
          en: 'Task: Using the Brightwater Business Forum schedule, tell the caller when the forum starts and where it is held (45 s reading, 3 s prep, 15 s).\nHow to do it:\n1. While reading, note the venue, date, 9:00 start, fees and the cancelled session.\n2. Answer both parts in full sentences: "It starts at 9 a.m. with registration and coffee, in Room 3 at the Hallam Conference Centre."\n3. Add the date if time allows.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion, accuracy.\nCommon mistakes: reading the notes word for word; 9:30 as the start; no room number.\nUseful phrases: It starts at…; It will be held in…',
        },
      },
    },
    {
      key: 'toeic-speaking-full-01-q9',
      section: 'speaking_q8_10',
      topic: 'business',
      difficulty: 'B1',
      content: {
        type: 'speaking', stem: INFO_DIRECTIONS, task_type: 'toeic_s_q8_10', prep_seconds: 3, response_seconds: 15, rubric_code: SPEAKING_RUBRIC, question_number: 9, info_text: FORUM_INFO, questions: ['I heard the workshop on online marketing is in the afternoon. Is that right?'], answer_key: { model_answer: 'Actually, no. The online marketing workshop with Felix Grant is in the morning, at 10:30.' }, tags: ['speaking:q8_10'],
        explanation: {
          vi: 'Yêu cầu: Người gọi nghe nói workshop tiếp thị trực tuyến diễn ra buổi chiều – bạn phải xác nhận hoặc sửa thông tin (3 giây chuẩn bị, 15 giây trả lời).\nCách làm:\n1. Đây là câu "thông tin sai": đối chiếu bảng – workshop "Online marketing on a small budget" của Felix Grant lúc 10:30 sáng, không phải buổi chiều.\n2. Sửa lịch sự: "Actually, I’m afraid that’s not right. The online marketing workshop is in the morning, at 10:30."\n3. Bổ sung chi tiết hữu ích: diễn giả Felix Grant và chủ đề "on a small budget".\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, độ chính xác thông tin.\nLỗi thường gặp: chỉ nói "No" rồi dừng; trả lời "Yes" theo phản xạ; nhầm với panel lúc 1:30 p.m. hoặc với workshop quản lý dòng tiền (đã huỷ).\nCụm từ hữu ích: Actually,… (Thật ra thì…); I’m afraid that’s not quite right (Tôi e là chưa đúng); It’s scheduled for… (Được xếp lịch vào…); led by… (do… phụ trách).',
          en: 'Task: The caller thinks the online marketing workshop is in the afternoon – correct the information (3 s prep, 15 s).\nHow to do it:\n1. Check the schedule: Felix Grant’s workshop "Online marketing on a small budget" is at 10:30 a.m.\n2. Correct politely: "Actually, I’m afraid that’s not right. It’s in the morning, at 10:30."\n3. Add the speaker’s name and the topic.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion, accuracy of information.\nCommon mistakes: a bare "No"; saying "Yes" by reflex; confusing it with the 1:30 panel.\nUseful phrases: I’m afraid that’s not quite right; It’s scheduled for…',
        },
      },
    },
    {
      key: 'toeic-speaking-full-01-q10',
      section: 'speaking_q8_10',
      topic: 'business',
      difficulty: 'B1',
      content: {
        type: 'speaking', stem: INFO_DIRECTIONS, task_type: 'toeic_s_q8_10', prep_seconds: 3, response_seconds: 30, rubric_code: SPEAKING_RUBRIC, question_number: 10, info_text: FORUM_INFO, questions: ['I can only come after lunch. Could you tell me about all the sessions in the afternoon?'], answer_key: { model_answer: 'At 1:30 there is a panel discussion on finding and keeping good staff. The cash flow workshop at 3:00 has been cancelled, and the forum ends with closing remarks at 4:00.' }, tags: ['speaking:q8_10'],
        explanation: {
          vi: 'Yêu cầu: Người gọi chỉ đến được sau bữa trưa – hãy kể TẤT CẢ các phiên buổi chiều (3 giây chuẩn bị, 30 giây trả lời).\nCách làm:\n1. Lọc các mục sau bữa trưa 12:00: 1:30 panel, 3:00 workshop, 4:00 bế mạc.\n2. Nói theo trình tự thời gian, có từ nối: "At 1:30 there is a panel discussion on finding and keeping good staff. The workshop on managing cash flow at 3:00 has been cancelled. Finally, the forum ends with closing remarks at 4:00."\n3. Nhấn rõ chữ "cancelled" vì người gọi cần thông tin này.\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, độ chính xác và đầy đủ thông tin.\nLỗi thường gặp: bỏ sót phiên bị huỷ hoặc nói như nó vẫn diễn ra; kể cả phiên buổi sáng; đọc giờ máy móc ("one three zero").\nCụm từ hữu ích: has been cancelled (đã bị huỷ); a panel discussion on… (tọa đàm về…); closing remarks (phát biểu bế mạc); finally (cuối cùng).',
          en: 'Task: The caller can only come after lunch – describe ALL the afternoon sessions (3 s prep, 30 s).\nHow to do it:\n1. Pick out the items after 12:00: 1:30, 3:00 and 4:00.\n2. Go in time order: "At 1:30 there is a panel on finding and keeping good staff. The 3:00 cash-flow workshop has been cancelled. Finally, there are closing remarks at 4:00."\n3. Stress "cancelled" clearly.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion, accurate and complete information.\nCommon mistakes: missing the cancellation; adding morning sessions.\nUseful phrases: has been cancelled; closing remarks.',
        },
      },
    },
    {
      key: 'toeic-speaking-full-01-q11',
      section: 'speaking_q11',
      topic: 'office',
      difficulty: 'B2',
      content: {
        type: 'speaking', stem: OPINION, task_type: 'toeic_s_q11', prep_seconds: 45, response_seconds: 60, rubric_code: SPEAKING_RUBRIC, question_number: 11, questions: ['Do you agree or disagree with the following statement? Employees learn more from working on a team than from working alone. Use specific reasons and examples to support your opinion.'], tags: ['speaking:q11'],
        explanation: {
          vi: 'Yêu cầu: Nêu ý kiến đồng ý hay không với nhận định "Nhân viên học được nhiều hơn khi làm việc nhóm so với làm một mình", có lý do và ví dụ (45 giây chuẩn bị, 60 giây nói).\nCách làm:\n1. Câu đầu nêu rõ lập trường: "I agree that employees learn more from working on a team."\n2. Hai lý do, mỗi lý do một ví dụ: học kỹ năng từ đồng nghiệp giỏi hơn (nhân viên mới học dùng phần mềm từ trưởng nhóm); nhận góp ý nhanh nên sửa lỗi sớm. Nếu không đồng ý: làm một mình rèn khả năng tự giải quyết vấn đề.\n3. Một câu kết nhắc lại ý kiến; khi chuẩn bị chỉ ghi từ khoá.\nTiêu chí chấm cần chú ý (thang 0–5): phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, mức độ phát triển và liên quan của ý.\nLỗi thường gặp: lập trường nước đôi; lý do chung chung không có ví dụ; hết giờ khi chưa kết luận.\nCụm từ hữu ích: From my experience,… (Theo kinh nghiệm của tôi…); share knowledge (chia sẻ kiến thức); get feedback from colleagues (nhận góp ý từ đồng nghiệp).',
          en: 'Task: Agree or disagree that employees learn more from teamwork than from working alone, with reasons and examples (45 s prep, 60 s).\nHow to do it:\n1. State your position first.\n2. Give two reasons with examples: learning from experienced colleagues; quick feedback that catches mistakes. (Disagree: working alone builds problem-solving.)\n3. End with a one-sentence conclusion.\nScoring focus (0–5): pronunciation, intonation and stress, grammar, vocabulary, cohesion, development of ideas.\nCommon mistakes: no clear position; reasons without examples; running out of time.\nUseful phrases: From my experience,…; get feedback from colleagues.',
        },
      },
    },
  ],
};

const PICTURE = 'Write ONE sentence that is based on the picture. Use the TWO words or phrases shown below the picture. You may change the forms of the words and use them in any order.';
const EMAIL = (role: string) => `Read the e-mail below. Respond to the e-mail as if you are ${role}.`;

/** `explanation` = hướng dẫn của tác giả (cách làm, lỗi thường gặp) – chỉ trả người học sau khi nộp */
const picture = (n: number, image: string, keywords: [string, string], description: string, model: string, topic: string, explanation: { vi: string; en: string }): ToeicSwFullItem => ({
  key: `toeic-writing-full-01-q${n}`,
  section: 'writing_q1_5',
  topic,
  difficulty: 'B1',
  image,
  content: { type: 'essay', stem: PICTURE, task_type: 'toeic_w_q1_5', word_limit: { min: 4, max: 40 }, time_limit_sec: 96, rubric_code: WRITING_RUBRIC, question_number: n, keywords, image_description: description, answer_key: { model_answer: model }, explanation, tags: ['writing:q1_5'] },
});

export const TOEIC_WRITING_FULL_01: ToeicSwFullSet = {
  code: 'toeic-writing-full-01',
  title: { vi: 'TOEIC Writing – Đề đầy đủ 01', en: 'TOEIC Writing – Full test 01' },
  duration_sec: 3600,
  items: [
    picture(1, 'toeic-sw:park-bench', ['newspaper', 'while'], 'A park. A man in a blue shirt sits on a wooden bench and holds an open newspaper in front of him. A large tree stands on the right; the grass is green.', 'A man is reading a newspaper while he sits on a park bench.', 'travel', {
      vi: 'Yêu cầu: Viết MỘT câu tả tranh người đàn ông ngồi ghế công viên, dùng đủ hai từ "newspaper" và "while" (được đổi dạng; khoảng 96 giây).\nCách làm:\n1. Xác định chủ thể và hành động: người đàn ông áo xanh – đang đọc tờ báo mở rộng – ngồi trên ghế gỗ, cạnh một cây lớn.\n2. "while" là liên từ nối hai hành động cùng lúc → sau nó là mệnh đề hoặc V-ing: "A man is reading a newspaper while (he is) sitting on a park bench."\n3. Đọc lại: đủ 2 từ, đúng chính tả, động từ chia đúng, có dấu chấm câu.\nTiêu chí chấm cần chú ý (thang 0–3): ngữ pháp và mức độ liên quan đến tranh; thiếu một từ bắt buộc hoặc câu không khớp tranh bị trừ nặng.\nLỗi thường gặp: dùng "while" như giới từ ("while the bench"); viết hai câu tách rời; thiếu mạo từ ("reading newspaper"); thêm chi tiết không có trong tranh.\nCụm từ hữu ích: read a newspaper (đọc báo); sit on a park bench (ngồi ghế công viên); while + mệnh đề / V-ing (trong khi…).',
      en: 'Task: Write ONE sentence about the man on the park bench using "newspaper" and "while" (about 96 seconds per sentence).\nHow to do it:\n1. Identify the subject and action: a man in blue reading an open newspaper on a wooden bench.\n2. "while" links two actions happening at the same time and needs a clause or -ing form: "…while (he is) sitting on a bench."\n3. Check both words and the spelling.\nScoring focus (0–3): grammar and relevance to the picture.\nCommon mistakes: "while" used as a preposition; two separate sentences; "reading newspaper" without an article.\nUseful phrases: read a newspaper; sit on a park bench; while + clause.',
    }),
    picture(2, 'toeic-sw:cafe-laptop', ['laptop', 'next to'], 'A café with a window and shelves of jars. A woman in a pink top sits at a small wooden table and types on a silver laptop. A cup of hot coffee is next to the laptop.', 'The woman is working on her laptop next to a cup of coffee.', 'office', {
      vi: 'Yêu cầu: Viết MỘT câu về tranh người phụ nữ làm việc trong quán cà phê, dùng "laptop" và "next to".\nCách làm:\n1. Quan sát hành động và vị trí: cô ấy mặc áo hồng, ngồi ở bàn gỗ nhỏ, đang gõ trên chiếc laptop màu bạc; tách cà phê nóng đặt ngay cạnh laptop.\n2. "next to" là giới từ chỉ vị trí → theo sau là cụm danh từ: "next to the laptop" hoặc "next to a cup of coffee".\n3. Ghép câu: "The woman is working on her laptop next to a cup of coffee." hoặc "A cup of coffee is next to the woman’s laptop."\nTiêu chí chấm cần chú ý (thang 0–3): ngữ pháp và mức độ liên quan đến tranh.\nLỗi thường gặp: viết "next" thiếu "to"; đặt động từ sau "next to"; sai giới từ "work in a laptop" (đúng: "work on a laptop"); quên mạo từ "a/the".\nCụm từ hữu ích: work on a laptop (làm việc trên máy tính xách tay); type on the keyboard (gõ phím); a cup of hot coffee (một tách cà phê nóng); sit at a table (ngồi ở bàn).',
      en: 'Task: Write ONE sentence about the woman in the café using "laptop" and "next to".\nHow to do it:\n1. Look at the action and positions: a woman in pink typing on a silver laptop; a cup of hot coffee beside it.\n2. "next to" is a preposition and must be followed by a noun phrase.\n3. Combine: "The woman is working on her laptop next to a cup of coffee."\nScoring focus (0–3): grammar and relevance to the picture.\nCommon mistakes: "next" without "to"; a verb after "next to"; "work in a laptop"; missing articles.\nUseful phrases: work on a laptop; type on the keyboard; a cup of hot coffee.',
    }),
    picture(3, 'toeic-sw:bus-stop', ['wait', 'because'], 'A street. Three people stand under a bus shelter beside a round bus-stop sign. A yellow bus is arriving from the right.', 'Three people are waiting at the bus stop because they need to get to work.', 'travel', {
      vi: 'Yêu cầu: Viết MỘT câu về tranh trạm xe buýt, dùng "wait" và "because".\nCách làm:\n1. Hành động chính: ba người đứng dưới mái che cạnh biển báo trạm xe buýt hình tròn; một xe buýt vàng đang đến từ bên phải.\n2. "wait" là động từ → "are waiting (for the bus)"; "because" phải nối với một MỆNH ĐỀ đầy đủ (chủ ngữ + động từ), khác "because of + danh từ".\n3. Lý do có thể suy đoán nhưng phải hợp lý với tranh: "Three people are waiting at the bus stop because they want to catch the bus that is coming."\nTiêu chí chấm cần chú ý (thang 0–3): ngữ pháp và mức độ liên quan đến tranh.\nLỗi thường gặp: "wait the bus" (thiếu "for"); "because the bus" (thiếu động từ); để vế "Because…" đứng riêng thành câu cụt; "three people is waiting".\nCụm từ hữu ích: wait for the bus (chờ xe buýt); at the bus stop / under the shelter (ở trạm / dưới mái che); the bus is arriving (xe buýt đang đến); because + S + V (vì…).',
      en: 'Task: Write ONE sentence about the bus stop using "wait" and "because".\nHow to do it:\n1. Main action: three people under a bus shelter; a yellow bus arriving from the right.\n2. Use "are waiting (for the bus)"; "because" needs a full clause (subject + verb), unlike "because of + noun".\n3. Give a reason that fits the picture: "…because they want to catch the bus that is coming."\nScoring focus (0–3): grammar and relevance to the picture.\nCommon mistakes: "wait the bus"; "because the bus"; a "Because…" fragment; "three people is".\nUseful phrases: wait for the bus; at the bus stop; the bus is arriving.',
    }),
    picture(4, 'toeic-sw:chef', ['stir', 'pot'], 'A restaurant kitchen with tiled walls. A chef in a white uniform and white hat stirs a large steaming pot on the stove with a wooden spoon. A tray of tomatoes is on the counter.', 'The chef is stirring soup in a large pot.', 'business', {
      vi: 'Yêu cầu: Viết MỘT câu về tranh đầu bếp trong bếp nhà hàng, dùng "stir" và "pot".\nCách làm:\n1. Hành động chính: đầu bếp mặc đồng phục và đội mũ trắng đang dùng thìa gỗ khuấy một nồi lớn bốc hơi trên bếp; trên quầy có khay cà chua.\n2. "stir" đổi dạng thành "is stirring" (gấp đôi r trước -ing); "pot" là danh từ đếm được, cần mạo từ: "a large pot".\n3. Có thể thêm chi tiết đúng tranh: "The chef is stirring soup in a large pot with a wooden spoon."\nTiêu chí chấm cần chú ý (thang 0–3): ngữ pháp và mức độ liên quan đến tranh.\nLỗi thường gặp: viết "stiring" (thiếu r); "stir pot" thiếu mạo từ; nhầm "pot" với "pan"/"bowl"; thêm chi tiết không có trong tranh (khách đang ăn, người phụ bếp).\nCụm từ hữu ích: stir something with a wooden spoon (khuấy bằng thìa gỗ); a steaming pot (nồi bốc hơi); on the stove (trên bếp); in a restaurant kitchen (trong bếp nhà hàng).',
      en: 'Task: Write ONE sentence about the chef using "stir" and "pot".\nHow to do it:\n1. Main action: a chef in white stirring a large steaming pot on the stove with a wooden spoon.\n2. Change "stir" to "is stirring" (double the r); "pot" is countable and needs an article.\n3. Add a true detail if you like: "…with a wooden spoon."\nScoring focus (0–3): grammar and relevance to the picture.\nCommon mistakes: "stiring"; "stir pot" without an article; calling it a pan or bowl; inventing details.\nUseful phrases: stir with a wooden spoon; a steaming pot; on the stove.',
    }),
    picture(5, 'toeic-sw:bicycle-repair', ['repair', 'so that'], 'Outdoors on a paved area. A man in a blue shirt kneels next to a red bicycle and works on the front wheel with a tool. A yellow toolbox is on the ground beside him.', 'The man is repairing his bicycle so that he can ride it to work tomorrow.', 'logistics', {
      vi: 'Yêu cầu: Viết MỘT câu về tranh người đàn ông sửa xe đạp, dùng "repair" và "so that".\nCách làm:\n1. Hành động chính: người đàn ông áo xanh quỳ cạnh chiếc xe đạp đỏ, dùng dụng cụ sửa bánh trước; hộp đồ nghề màu vàng đặt trên đất bên cạnh.\n2. "so that" chỉ MỤC ĐÍCH, theo sau là mệnh đề, thường có "can/could/will": "… so that he can ride it again."\n3. Ghép câu: "The man is repairing the front wheel of his bicycle so that he can ride it to work tomorrow."\nTiêu chí chấm cần chú ý (thang 0–3): ngữ pháp và mức độ liên quan đến tranh.\nLỗi thường gặp: hiểu "so that" như "so" (vì vậy); viết "so that to ride" hoặc thiếu chủ ngữ sau "so that"; thêm giới từ thừa ("repair for the bike"); viết sai "bycicle".\nCụm từ hữu ích: repair / fix a bicycle (sửa xe đạp); the front wheel (bánh trước); kneel next to (quỳ cạnh); a toolbox (hộp đồ nghề); so that + S + can + V (để mà…).',
      en: 'Task: Write ONE sentence about the man and his bicycle using "repair" and "so that".\nHow to do it:\n1. Main action: a man in blue kneeling beside a red bicycle, working on the front wheel; a yellow toolbox nearby.\n2. "so that" expresses purpose and is followed by a clause, usually with can/could/will.\n3. Combine: "The man is repairing his bicycle so that he can ride it to work tomorrow."\nScoring focus (0–3): grammar and relevance to the picture.\nCommon mistakes: "so that" used like "so"; "so that to ride"; "repair for the bike"; "bycicle".\nUseful phrases: repair the front wheel; kneel next to; so that + subject + can + verb.',
    }),
    {
      key: 'toeic-writing-full-01-q6',
      section: 'writing_q6_7',
      topic: 'hr',
      difficulty: 'B1',
      content: {
        type: 'essay', stem: EMAIL('a volunteer for the festival'), task_type: 'toeic_w_q6_7', word_limit: { min: 50, max: 250 }, time_limit_sec: 600, rubric_code: WRITING_RUBRIC, question_number: 6,
        request_text: 'From: Marcus Lee, Volunteer Coordinator, Riverside Arts Festival\nTo: Festival volunteers\nSubject: Volunteering at this year’s festival\n\nThank you for signing up to volunteer at the Riverside Arts Festival, which runs from July 18 to July 20. We need help with ticket sales, setting up the stages, and guiding visitors around the site. Please let me know which days you are available and which tasks interest you most.\n\nBest regards,\nMarcus Lee',
        bullets: ['give TWO pieces of information about when you are available', 'ask ONE question about the volunteer work'],
        explanation: {
          vi: 'Yêu cầu: Trả lời e-mail của Marcus Lee (điều phối tình nguyện viên Lễ hội Nghệ thuật Riverside, 18–20/7) với vai tình nguyện viên: nêu HAI thông tin về thời gian bạn rảnh và hỏi MỘT câu về công việc (10 phút).\nCách làm:\n1. Mở thư: "Dear Mr. Lee, Thank you for your e-mail about the festival."\n2. Hai thông tin về lịch, gắn với ngày lễ hội: "I am available all day on July 18. On July 19, I can only help in the afternoon." Có thể nói việc bạn thích (bán vé, dựng sân khấu, hướng dẫn khách).\n3. Một câu hỏi rõ ràng: "Will volunteers receive any training?" Kết: "Best regards, [tên]".\nTiêu chí chấm cần chú ý (thang 0–4): làm đủ yêu cầu, chất lượng và sự đa dạng của câu, từ vựng, tổ chức thư.\nLỗi thường gặp: chỉ đưa một thông tin về lịch; hỏi lại điều thư đã nói (ngày diễn ra); thiếu lời chào/kết.\nCụm từ hữu ích: I am available on… (Tôi rảnh vào…); I would be happy to help with… (Tôi sẵn lòng giúp…); I was wondering if… (Tôi muốn hỏi liệu…).',
          en: 'Task: Reply to Marcus Lee, volunteer coordinator of the Riverside Arts Festival (July 18–20): give TWO pieces of information about your availability and ask ONE question (10 minutes).\nHow to do it:\n1. Greet him and thank him.\n2. Give two availability details tied to the dates, e.g. all day on July 18; only the afternoon of July 19.\n3. Ask one clear question, e.g. about training, then close politely.\nScoring focus (0–4): all tasks completed, sentence quality and variety, vocabulary, organisation.\nCommon mistakes: one availability detail only; asking about information already given; no greeting or closing.\nUseful phrases: I am available on…; I was wondering if…',
        },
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
        explanation: {
          vi: 'Yêu cầu: Trả lời e-mail của quản lý toà nhà Ellen Shaw về việc cải tạo sảnh Corley Tower (khoảng 3 tuần, cửa chính đóng, khách đi cửa hông phố Pine) với vai người thuê: đưa HAI gợi ý cho sảnh mới và nêu MỘT mối lo trong thời gian thi công (10 phút).\nCách làm:\n1. Mở: "Dear Ms. Shaw, Thank you for letting us know about the renovation."\n2. Hai gợi ý cụ thể: "I suggest adding more seating for visitors." / "It would be helpful to install a digital directory of the companies."\n3. Một mối lo gắn với thư: khách có thể không tìm thấy cửa hông phố Pine → đề nghị đặt biển chỉ dẫn. Kết thư lịch sự.\nTiêu chí chấm cần chú ý (thang 0–4): làm đủ yêu cầu, chất lượng và sự đa dạng của câu, từ vựng, tổ chức thư.\nLỗi thường gặp: chỉ một gợi ý; mối lo không liên quan đến giai đoạn cải tạo; gợi ý chung chung ("make it beautiful").\nCụm từ hữu ích: I would like to suggest… (Tôi muốn đề xuất…); I am concerned that… (Tôi lo rằng…); clear signs directing visitors to… (biển chỉ dẫn khách tới…).',
          en: 'Task: Reply to building manager Ellen Shaw about the three-week lobby renovation at Corley Tower (front entrance closed, side door on Pine Street): make TWO suggestions and describe ONE concern (10 minutes).\nHow to do it:\n1. Greet her and thank her for the notice.\n2. Make two concrete suggestions, e.g. more seating, a digital directory.\n3. Describe one concern linked to the e-mail, e.g. visitors missing the Pine Street door, and ask for signs.\nScoring focus (0–4): all tasks completed, sentence quality and variety, vocabulary, organisation.\nCommon mistakes: one suggestion only; a concern unrelated to the works.\nUseful phrases: I would like to suggest…; I am concerned that…',
        },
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
        explanation: {
          vi: 'Yêu cầu: Viết bài luận nêu ý kiến (tối thiểu 300 từ, 30 phút): bạn thích sống gần nơi làm việc dù nhà đắt hơn, hay sống xa hơn nơi nhà rẻ hơn và đi làm hằng ngày?\nCách làm:\n1. Mở bài: giới thiệu hai lựa chọn và nêu rõ lựa chọn của bạn, ví dụ "I prefer to live close to my workplace, even if the rent is higher."\n2. Thân bài 2 đoạn, mỗi đoạn một lý do + ví dụ: tiết kiệm thời gian (đi 1 giờ mỗi chiều là mất 10 giờ mỗi tuần); tiền xăng và căng thẳng vì kẹt xe bù lại phần tiền nhà. Có thể thừa nhận ưu điểm phía kia rồi phản bác.\n3. Kết bài nhắc lại lập trường; dành 3–5 phút cuối soát lỗi và đếm từ.\nTiêu chí chấm cần chú ý (thang 0–5): ý kiến được hỗ trợ bằng lý do và ví dụ, tổ chức bài, ngữ pháp, từ vựng.\nLỗi thường gặp: dưới 300 từ; kể ưu nhược cả hai mà không chọn bên; ví dụ chung chung.\nCụm từ hữu ích: a long commute (quãng đường đi làm dài); housing costs (chi phí nhà ở); work-life balance (cân bằng công việc – cuộc sống); Although…, I believe… (Mặc dù…, tôi tin rằng…).',
          en: 'Task: Opinion essay (300+ words, 30 minutes): live near work in expensive housing, or farther away in cheaper housing and commute every day?\nHow to do it:\n1. Present both options and state your choice.\n2. Two body paragraphs with a reason and a concrete example each: time saved (an hour each way is ten hours a week); travel costs and stress offset higher rent. Acknowledge the other side, then answer it.\n3. Conclude; keep 3–5 minutes to proofread.\nScoring focus (0–5): supported opinion, organisation, grammar, vocabulary.\nCommon mistakes: under 300 words; no clear choice; vague examples.\nUseful phrases: a long commute; housing costs; work-life balance.',
        },
      },
    },
  ],
};

export const TOEIC_SW_FULL_SETS: readonly ToeicSwFullSet[] = [TOEIC_SPEAKING_FULL_01, TOEIC_WRITING_FULL_01];
