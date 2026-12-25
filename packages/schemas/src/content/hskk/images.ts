import type { HskkImage } from './types.js';

/**
 * D8 – tranh "看图说话" (nhìn tranh nói) của HSKK Trung cấp: 4 cảnh sinh hoạt thường ngày TỰ VẼ bằng SVG 480×320 (cùng cách vẽ
 * với TOEIC_SW_IMAGES – helper chép lại cục bộ, không import chéo). Mỗi tranh có nhiều người làm những việc khác nhau để người
 * học tả được ai / ở đâu / đang làm gì. `picture.description` của câu hỏi phải khớp đúng những gì tranh vẽ (gửi prompt chấm).
 */

const SKIN = '#e8b98f';
const SKIN_DARK = '#c98f63';
const HAIR = '#4a2f22';
const HAIR_BLACK = '#2a1a12';
const HAIR_GREY = '#d9d9d9';

const svg = (label: string, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" width="480" height="320" role="img" aria-label="${label}">${body}</svg>`;
/** Người lớn: đầu r16 tại (x, y), thân 32×58 bắt đầu ở y+18 */
const person = (x: number, y: number, shirt: string, skin = SKIN, hair = HAIR) =>
  `<circle cx="${x}" cy="${y}" r="16" fill="${skin}"/><path d="M${x - 16} ${y - 4} C${x - 16} ${y - 22} ${x + 16} ${y - 22} ${x + 16} ${y - 4}" fill="${hair}"/><rect x="${x - 16}" y="${y + 18}" width="32" height="58" rx="8" fill="${shirt}"/>`;
/** Trẻ em: đầu r11 tại (x, y), thân 22×40 bắt đầu ở y+12 */
const child = (x: number, y: number, shirt: string, skin = SKIN, hair = HAIR) =>
  `<circle cx="${x}" cy="${y}" r="11" fill="${skin}"/><path d="M${x - 11} ${y - 3} C${x - 11} ${y - 15} ${x + 11} ${y - 15} ${x + 11} ${y - 3}" fill="${hair}"/><rect x="${x - 11}" y="${y + 12}" width="22" height="40" rx="6" fill="${shirt}"/>`;
/** Tóc dài hai bên mặt (vẽ SAU person) */
const longHair = (x: number, y: number, color: string) =>
  `<rect x="${x - 18}" y="${y - 6}" width="6" height="28" rx="3" fill="${color}"/><rect x="${x + 12}" y="${y - 6}" width="6" height="28" rx="3" fill="${color}"/>`;
/** Hai chân đứng từ `top` xuống `bottom` */
const legs = (x: number, top: number, bottom: number, color: string, w = 12) =>
  `<rect x="${x - w - 2}" y="${top}" width="${w}" height="${bottom - top}" fill="${color}"/><rect x="${x + 2}" y="${top}" width="${w}" height="${bottom - top}" fill="${color}"/>`;
/** Tay / chân dạng nét */
const limb = (x1: number, y1: number, x2: number, y2: number, color = SKIN, w = 7) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
/** Cái bánh sủi cảo (nửa vầng trăng) đặt đáy ở (x, y) */
const dumpling = (x: number, y: number) => `<path d="M${x - 10} ${y} Q${x} ${y - 16} ${x + 10} ${y} Z" fill="#fffdf6" stroke="#a8916a" stroke-width="1.5"/>`;
/** Mái hiên sọc của sạp hàng: từ x0 rộng 210 */
const awning = (x0: number, color: string) =>
  `<path d="M${x0 + 12} 56 L${x0 + 222} 56 L${x0 + 234} 92 L${x0} 92 Z" fill="${color}"/>${[0, 1, 2, 3, 4].map((i) => `<path d="M${x0 + 33 + i * 42} 56 L${x0 + 54 + i * 42} 56 L${x0 + 56 + i * 42} 92 L${x0 + 35 + i * 42} 92 Z" fill="#ffffff"/>`).join('')}`;
const BOOK_COLORS = ['#d94b4b', '#1f4e79', '#e0a526', '#3c8d5a', '#8e6bb0', '#e07b2d', '#5b7fb5'];
/** Một ngăn sách: n cuốn, đáy sách ở y = base */
const bookRow = (x0: number, base: number, n: number, offset: number) =>
  Array.from({ length: n }, (_, i) => {
    const h = 32 + ((i + offset) % 3) * 4;
    return `<rect x="${x0 + i * 15}" y="${base - h}" width="13" height="${h}" fill="${BOOK_COLORS[(i + offset) % BOOK_COLORS.length]}"/>`;
  }).join('');

export const HSKK_IMAGES: Readonly<Record<string, HskkImage>> = {
  'hskk:family-dumplings': {
    alt: {
      vi: 'Gia đình bốn người gói sủi cảo trong bếp: bà cán vỏ bánh, mẹ gói bánh, cậu bé xếp bánh vào đĩa, bố đứng cạnh bếp nấu nồi nước đang bốc hơi',
      en: 'A family of four making dumplings in a kitchen: grandmother rolls the wrappers, mother wraps, a boy puts dumplings on a plate, father stands by the steaming pot',
    },
    svg: svg(
      'A family of four making dumplings together in a kitchen',
      `<rect width="480" height="320" fill="#fbf3e6"/><rect y="262" width="480" height="58" fill="#d8c3a0"/>` +
        `<rect x="30" y="28" width="120" height="84" fill="#cfe6f7" stroke="#8a6d4b" stroke-width="5"/><line x1="90" y1="28" x2="90" y2="112" stroke="#8a6d4b" stroke-width="4"/><line x1="30" y1="70" x2="150" y2="70" stroke="#8a6d4b" stroke-width="4"/>` +
        // bếp + nồi bốc hơi
        `<rect x="392" y="176" width="80" height="86" fill="#9aa3ad"/><rect x="392" y="170" width="80" height="8" fill="#5a6470"/><circle cx="410" cy="192" r="5" fill="#5a6470"/><circle cx="428" cy="192" r="5" fill="#5a6470"/><rect x="402" y="210" width="60" height="42" fill="#7a8490"/>` +
        `<rect x="404" y="138" width="56" height="32" rx="6" fill="#5a6470"/><rect x="398" y="134" width="68" height="6" rx="3" fill="#7a8490"/><path d="M418 128 C412 116 424 108 418 94 M432 128 C426 116 438 108 432 94 M446 128 C440 116 452 108 446 94" stroke="#c9ced3" stroke-width="3" fill="none"/>` +
        // bố cầm muôi bên bếp
        `${person(360, 106, '#1f4e79')}${legs(360, 182, 262, '#2f3b4c')}${limb(374, 134, 402, 126)}<line x1="402" y1="126" x2="424" y2="142" stroke="#8a6534" stroke-width="4"/>` +
        // bà (tóc bạc, búi), mẹ (tóc dài), cậu bé – sau bàn
        `${person(110, 132, '#8e6bb0', SKIN, HAIR_GREY)}<circle cx="110" cy="112" r="7" fill="${HAIR_GREY}"/>${person(195, 128, '#d94b4b', SKIN, HAIR_BLACK)}${longHair(195, 128, HAIR_BLACK)}${child(292, 160, '#3c8d5a')}` +
        `<rect x="50" y="200" width="290" height="14" rx="3" fill="#9b7448"/><rect x="64" y="214" width="10" height="48" fill="#7a5a3a"/><rect x="316" y="214" width="10" height="48" fill="#7a5a3a"/>` +
        // bà cán vỏ bánh
        `<ellipse cx="112" cy="196" rx="24" ry="5" fill="#fffdf6" stroke="#a8916a"/>${limb(97, 156, 94, 186)}${limb(123, 156, 130, 186)}<rect x="86" y="183" width="52" height="8" rx="4" fill="#a8743a"/>` +
        // bát nhân bánh
        `<path d="M136 186 Q152 208 168 186 Z" fill="#ffffff" stroke="#999"/><ellipse cx="152" cy="186" rx="16" ry="4" fill="#b5542f"/>` +
        // mẹ gói bánh + bánh đã gói
        `${limb(182, 152, 186, 188)}${limb(208, 152, 206, 188)}${dumpling(196, 190)}${dumpling(232, 200)}${dumpling(254, 200)}` +
        // cậu bé xếp bánh vào đĩa
        `<ellipse cx="292" cy="199" rx="34" ry="6" fill="#ffffff" stroke="#999"/>${dumpling(276, 198)}${dumpling(296, 198)}${limb(300, 178, 310, 188, SKIN, 5)}${dumpling(314, 190)}`,
    ),
  },
  'hskk:park-morning': {
    alt: {
      vi: 'Công viên buổi sáng lúc mặt trời mọc: một cô gái chạy bộ, một ông cụ dắt chó đi dạo, hai đứa trẻ thả diều trên bãi cỏ',
      en: 'A park at sunrise: a young woman jogging, an old man walking his dog, and two children flying a kite on the grass',
    },
    svg: svg(
      'People jogging, walking a dog and flying a kite in a park in the morning',
      `<rect width="480" height="320" fill="#e3f1fb"/><circle cx="190" cy="206" r="40" fill="#fbe7a6"/><circle cx="190" cy="206" r="28" fill="#f6c445"/>` +
        `<rect y="214" width="480" height="106" fill="#9ccc7a"/><path d="M0 296 C140 262 300 262 480 278 L480 300 C300 286 140 288 0 320 Z" fill="#e3d6b8"/>` +
        `<rect x="28" y="120" width="16" height="110" fill="#7a5a3a"/><circle cx="36" cy="104" r="40" fill="#3c8d5a"/>` +
        // cô gái chạy bộ (tóc đuôi ngựa)
        `${person(120, 150, '#d94b4b', SKIN, HAIR_BLACK)}<path d="M106 142 C90 140 88 158 98 164" stroke="${HAIR_BLACK}" stroke-width="6" fill="none"/>` +
        `${limb(114, 224, 100, 262, '#2f3b4c', 11)}${limb(126, 224, 146, 254, '#2f3b4c', 11)}${limb(106, 178, 94, 200)}${limb(134, 178, 150, 190)}` +
        // ông cụ tóc bạc dắt chó
        `${person(255, 146, '#5b7fb5', SKIN, HAIR_GREY)}${legs(255, 222, 264, '#555')}${limb(270, 176, 286, 198)}<path d="M286 198 C310 206 336 214 354 228" stroke="#8a5a2b" stroke-width="2" fill="none"/>` +
        `<ellipse cx="338" cy="236" rx="22" ry="11" fill="#c8a26b"/><circle cx="360" cy="226" r="10" fill="#c8a26b"/><path d="M362 216 L370 210 L368 222 Z" fill="#8a6534"/><circle cx="364" cy="224" r="2" fill="#222"/>` +
        `${[322, 332, 344, 354].map((x) => `<rect x="${x}" y="242" width="5" height="18" fill="#c8a26b"/>`).join('')}<path d="M317 232 C308 226 308 216 312 212" stroke="#c8a26b" stroke-width="4" fill="none"/>` +
        // hai đứa trẻ thả diều
        `${child(402, 186, '#3c8d5a')}${legs(402, 238, 264, '#1f4e79', 8)}${limb(410, 200, 418, 176, SKIN, 5)}` +
        `${child(446, 190, '#8e6bb0', SKIN, HAIR_BLACK)}<circle cx="433" cy="188" r="5" fill="${HAIR_BLACK}"/><circle cx="459" cy="188" r="5" fill="${HAIR_BLACK}"/>${legs(446, 242, 264, '#d17a9e', 8)}${limb(436, 206, 430, 186, SKIN, 5)}` +
        `<line x1="418" y1="176" x2="430" y2="88" stroke="#555" stroke-width="1.5"/><path d="M430 34 L450 60 L430 88 L410 60 Z" fill="#f2d23c" stroke="#b58a1d" stroke-width="2"/><path d="M430 88 C412 96 404 108 390 112" stroke="#d94b4b" stroke-width="2" fill="none"/>`,
    ),
  },
  'hskk:library-study': {
    alt: {
      vi: 'Thư viện: một người đàn ông lấy sách trên giá, một cô gái đọc sách ở bàn dài, một chàng trai viết vào vở bên máy tính xách tay; đồng hồ chỉ 3 giờ',
      en: 'A library: a man takes a book from a shelf, a girl reads at a long table, a young man writes notes next to a laptop; the clock shows three',
    },
    svg: svg(
      'Three people reading and studying in a library',
      `<rect width="480" height="320" fill="#f4efe6"/><rect y="262" width="480" height="58" fill="#c9b28f"/>` +
        // giá sách
        `<rect x="20" y="30" width="130" height="232" fill="#8a6d4b"/>${[0, 1, 2, 3].map((r) => `<rect x="26" y="${36 + r * 56}" width="118" height="50" fill="#6b4f35"/>${bookRow(30, 86 + r * 56, r === 0 ? 6 : 7, r)}<rect x="26" y="${86 + r * 56}" width="118" height="6" fill="#8a6d4b"/>`).join('')}` +
        // người đàn ông rút một cuốn sách đỏ
        `${person(184, 104, '#3c8d5a', SKIN_DARK, '#222')}${legs(184, 180, 262, '#2f3b4c')}${limb(170, 130, 146, 80, SKIN_DARK)}<rect x="134" y="56" width="14" height="28" fill="#d94b4b" stroke="#7a2a2a"/>` +
        // đồng hồ 3 giờ + cửa sổ
        `<circle cx="300" cy="62" r="22" fill="#ffffff" stroke="#555" stroke-width="3"/><line x1="300" y1="62" x2="314" y2="62" stroke="#222" stroke-width="3"/><line x1="300" y1="62" x2="300" y2="45" stroke="#222" stroke-width="2"/><circle cx="300" cy="62" r="2" fill="#222"/>` +
        `<rect x="370" y="30" width="90" height="90" fill="#cfe6f7" stroke="#8a6d4b" stroke-width="5"/><line x1="415" y1="30" x2="415" y2="120" stroke="#8a6d4b" stroke-width="4"/><line x1="370" y1="75" x2="460" y2="75" stroke="#8a6d4b" stroke-width="4"/>` +
        // cô gái đọc sách, chàng trai viết bài – sau bàn dài
        `${person(272, 146, '#d17a9e', SKIN, HAIR_BLACK)}${longHair(272, 146, HAIR_BLACK)}${person(392, 146, '#5b7fb5', SKIN_DARK, '#222')}` +
        `<rect x="220" y="208" width="250" height="14" rx="3" fill="#9b7448"/><rect x="234" y="222" width="10" height="40" fill="#7a5a3a"/><rect x="446" y="222" width="10" height="40" fill="#7a5a3a"/>` +
        `<path d="M246 198 L271 203 L296 198 L296 208 L271 211 L246 208 Z" fill="#ffffff" stroke="#888"/><line x1="271" y1="203" x2="271" y2="211" stroke="#888"/>${limb(258, 172, 252, 202)}${limb(286, 172, 292, 202)}` +
        `<rect x="364" y="201" width="34" height="8" fill="#ffffff" stroke="#888"/><line x1="392" y1="188" x2="386" y2="202" stroke="#1f4e79" stroke-width="3"/>${limb(380, 172, 388, 196, SKIN_DARK)}${limb(404, 172, 414, 200, SKIN_DARK)}` +
        `<path d="M418 203 L452 203 L458 172 L424 172 Z" fill="#9aa3ad"/><rect x="412" y="203" width="48" height="5" fill="#555"/>`,
    ),
  },
  'hskk:market-shopping': {
    alt: {
      vi: 'Chợ có sạp rau và sạp hoa quả: người bán rau cân cà chua, người bán hoa quả đưa túi cam cho một ông cụ, người mẹ xách giỏ rau dắt con trai đang chỉ vào hoa quả',
      en: 'A market with a vegetable stall and a fruit stall: a seller weighs tomatoes, another hands a bag of fruit to an old man, a mother with a basket holds her son, who points at the fruit',
    },
    svg: svg(
      'Shoppers and sellers at a vegetable stall and a fruit stall in a market',
      `<rect width="480" height="320" fill="#fdf6e9"/><rect y="250" width="480" height="70" fill="#cdbb9a"/>` +
        // sạp rau (trái)
        `${awning(10, '#3c8d5a')}<rect x="26" y="92" width="7" height="158" fill="#7a5a3a"/><rect x="222" y="92" width="7" height="158" fill="#7a5a3a"/>` +
        `${person(118, 118, '#f2d23c', SKIN, HAIR_BLACK)}${longHair(118, 118, HAIR_BLACK)}<rect x="106" y="146" width="24" height="44" rx="4" fill="#ffffff"/>` +
        `<rect x="34" y="180" width="188" height="16" fill="#9b7448"/><rect x="42" y="196" width="172" height="54" fill="#b98a5a"/>` +
        `${[50, 66, 82].map((x) => `<circle cx="${x}" cy="172" r="8" fill="#d23b2a"/>`).join('')}${[58, 74].map((x) => `<circle cx="${x}" cy="158" r="8" fill="#d23b2a"/>`).join('')}` +
        `<circle cx="178" cy="168" r="12" fill="#9ccc7a" stroke="#3c8d5a" stroke-width="2"/><circle cx="204" cy="168" r="12" fill="#9ccc7a" stroke="#3c8d5a" stroke-width="2"/>` +
        `<rect x="114" y="172" width="26" height="8" fill="#5a6470"/><rect x="110" y="166" width="34" height="6" rx="2" fill="#9aa3ad"/><circle cx="127" cy="159" r="7" fill="#d23b2a"/>${limb(104, 150, 116, 164)}${limb(132, 150, 138, 164)}` +
        // sạp hoa quả (phải)
        `${awning(236, '#e07b2d')}<rect x="252" y="92" width="7" height="158" fill="#7a5a3a"/><rect x="448" y="92" width="7" height="158" fill="#7a5a3a"/>` +
        `${person(352, 118, '#5b7fb5', SKIN_DARK, '#222')}<rect x="258" y="180" width="188" height="16" fill="#9b7448"/><rect x="266" y="196" width="172" height="54" fill="#b98a5a"/>` +
        `${[274, 290, 306].map((x) => `<circle cx="${x}" cy="172" r="8" fill="#c0392b"/>`).join('')}<circle cx="282" cy="158" r="8" fill="#c0392b"/><circle cx="298" cy="158" r="8" fill="#c0392b"/>` +
        `${[384, 400].map((x) => `<circle cx="${x}" cy="172" r="8" fill="#f29b1d"/>`).join('')}<path d="M378 158 C386 148 404 148 412 158" stroke="#f2d23c" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M378 150 C386 140 404 140 412 150" stroke="#f2d23c" stroke-width="8" fill="none" stroke-linecap="round"/>` +
        `${limb(366, 148, 410, 160, SKIN_DARK)}<path d="M404 158 L428 158 L432 190 L400 190 Z" fill="#f6f1e2" stroke="#999"/><circle cx="410" cy="160" r="5" fill="#f29b1d"/><circle cx="421" cy="160" r="5" fill="#f29b1d"/>` +
        // ông cụ nhận túi hoa quả
        `${person(452, 150, '#8a5a2b', SKIN, HAIR_GREY)}${legs(452, 226, 250, '#555')}${limb(438, 180, 430, 176)}` +
        // người mẹ xách giỏ, dắt con trai
        `${person(240, 150, '#d94b4b', SKIN, HAIR_BLACK)}${longHair(240, 150, HAIR_BLACK)}${legs(240, 226, 250, '#2f3b4c')}` +
        `<path d="M200 198 L226 198 L222 218 L204 218 Z" fill="#c9a26b" stroke="#8a6534"/><path d="M204 198 C206 184 220 184 222 198" stroke="#8a6534" stroke-width="3" fill="none"/><circle cx="209" cy="196" r="6" fill="#3c8d5a"/><circle cx="218" cy="195" r="5" fill="#d23b2a"/>${limb(228, 178, 214, 190)}` +
        `${child(290, 182, '#3c8d5a')}${legs(290, 234, 250, '#1f4e79', 8)}${limb(256, 204, 281, 206, SKIN, 5)}${limb(300, 198, 314, 178, SKIN, 5)}`,
    ),
  },
};
