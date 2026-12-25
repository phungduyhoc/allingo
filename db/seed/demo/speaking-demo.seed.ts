/* eslint-disable no-console -- seed CLI in tiến độ ra stdout như các seed demo khác */
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import {
  CJK_SHADOWING_SETS,
  JLPT_SPEAKING_N3,
  jlptRetellAudioKey,
  jlptSpeakingContent,
  speakingContentSchema,
  unitCount,
  type QuestionContent,
} from '@allingo/schemas';
import type { Db } from '../../src/client.js';
import { catalogSections, catalogTopics, catalogVideoSentences, catalogVideos } from '../../drizzle/schema/index.js';
import { jlptRetellTtsSource } from './cjk-tests.seed.js';
import { ensureSeedMedia, loadSeededQuestions, upsertSeedQuestion, type SeedContext } from './seed-helpers.js';
import { OFFICE_PLANT_SVG } from './writing-demo.seed.js';

/**
 * C5/C6 – nội dung Speaking & Shadowing mẫu TỰ BIÊN SOẠN (source = 'human', tên riêng hư cấu – CLAUDE.md §10):
 * - Speaking: IELTS Part 1 ×2, Part 2 (cue card), Part 3; TOEIC Q1–2 (đọc to), Q3–4 (tả tranh – dùng lại tranh SVG của đề Writing),
 *   Q5–7 (phỏng vấn), Q8–10 (lịch hội thảo), Q11 (nêu ý kiến). Đề đứng riêng (không thuộc bộ đề).
 * - D8: luyện nói JLPT N3 – 12 bài (đọc to ×4, tự giới thiệu ×2, tình huống ×4, nghe rồi kể lại ×2 – audio đoạn nghe TTS ja-JP
 *   qua `seed:media`) ở phần thi `speaking` chỉ luyện tập (level = null), ngân hàng luyện (không thuộc đề nào).
 * - Shadowing: 3 bộ câu tiếng Anh + (D8) 4 bộ tiếng Nhật/Trung `catalog.videos.source = 'tts'` (không có video – audio mẫu sinh
 *   bằng TTS từng câu qua GET /tts theo giọng của bộ câu).
 */

export const SPEAKING_DEMO_TEST_CODE = 'speaking-demo';
const PLANT_ALT = { vi: 'Một người phụ nữ đang tưới cây cạnh cửa sổ văn phòng', en: 'A woman watering a plant by an office window' };

interface SpeakingDemoItem {
  key: string;
  program: 'ielts' | 'toeic' | 'jlpt';
  section: string;
  topic?: string;
  difficulty: 'B1' | 'B2' | 'N3';
  content: QuestionContent;
}

/**
 * D8 – 12 bài luyện nói JLPT N3 (packages/schemas content/cjk/jlpt-speaking.ts): giữ chú âm trong đề, đoạn đọc, ý, tình huống, bài
 * mẫu; bài kể lại có `listen_text` (bí mật) + audio TTS (`retellAudio`: khoá seed → asset id). Cấp N3 qua difficulty_target.
 */
export function jlptSpeakingDemoItems(retellAudio: ReadonlyMap<string, string> = new Map()): SpeakingDemoItem[] {
  return JLPT_SPEAKING_N3.map((src) => {
    const audio = retellAudio.get(jlptRetellAudioKey(src));
    return { key: src.key, program: 'jlpt', section: 'speaking', difficulty: src.level, content: speakingContentSchema.parse(jlptSpeakingContent(src, audio ? { audio_asset_id: audio } : {})) };
  });
}

export function speakingDemoItems(ids: { plant: string }): SpeakingDemoItem[] {
  const sp = (c: Omit<z.input<typeof speakingContentSchema>, 'type'>): QuestionContent => speakingContentSchema.parse({ type: 'speaking', ...c });
  return [
    {
      key: 'speaking-demo-ielts-p1-hometown',
      program: 'ielts',
      section: 'speaking_part1',
      topic: 'travel',
      difficulty: 'B1',
      content: sp({
        stem: 'Part 1 – Hometown. Answer each question in two or three sentences.', task_type: 'ielts_part1', prep_seconds: 0, response_seconds: 120, rubric_code: 'grade_speaking_ielts', questions: ['Where is your hometown?', 'What do you like most about living there?', 'Has your hometown changed much in recent years?'],
        explanation: {
          vi: 'Yêu cầu: IELTS Speaking Part 1 – chủ đề quê hương: quê bạn ở đâu, bạn thích nhất điều gì khi sống ở đó, quê bạn có thay đổi nhiều những năm gần đây không (mỗi câu 2–3 câu, khoảng 2 phút).\nCách làm:\n1. Câu 1: tên + vị trí + một đặc điểm: "My hometown is Hue, a city in central Vietnam famous for its old citadel."\n2. Câu 2: chọn MỘT điều cụ thể (món ăn, nhịp sống chậm, con người) và giải thích vì sao.\n3. Câu 3: dùng hiện tại hoàn thành: "It has changed a lot. Many new roads have been built." rồi nêu cảm nhận.\nTiêu chí chấm cần chú ý: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nLỗi thường gặp: trả lời một câu cụt; dùng quá khứ đơn thay vì hiện tại hoàn thành ở câu 3; liệt kê địa danh mà không giải thích.\nCụm từ hữu ích: I was born and raised in… (Tôi sinh ra và lớn lên ở…); It’s well known for… (Nơi đó nổi tiếng về…); the pace of life (nhịp sống); over the past few years (vài năm qua).',
          en: 'Task: Part 1 – hometown: where it is, what you like most about it, and whether it has changed recently (two or three sentences each).\nHow to do it:\n1. Give the name, location and one key feature.\n2. Choose ONE thing you like and explain why.\n3. Use the present perfect for change: "Many new roads have been built."\nScoring focus: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nCommon mistakes: one-sentence answers; past simple instead of present perfect; lists of places.\nUseful phrases: I was born and raised in…; It’s well known for…; the pace of life.',
        },
      }),
    },
    {
      key: 'speaking-demo-ielts-p1-free-time',
      program: 'ielts',
      section: 'speaking_part1',
      topic: 'health',
      difficulty: 'B1',
      content: sp({
        stem: 'Part 1 – Free time. Answer each question in two or three sentences.', task_type: 'ielts_part1', prep_seconds: 0, response_seconds: 120, rubric_code: 'grade_speaking_ielts', questions: ['What do you usually do in your free time?', 'Do you prefer spending free time alone or with other people?', 'Is there a new hobby you would like to try?'],
        explanation: {
          vi: 'Yêu cầu: IELTS Speaking Part 1 – chủ đề thời gian rảnh: bạn thường làm gì lúc rảnh, thích ở một mình hay với người khác, có sở thích mới nào muốn thử không (mỗi câu 2–3 câu).\nCách làm:\n1. Câu 1: hoạt động cụ thể + tần suất + lý do: "I usually play badminton with my colleagues twice a week, because it keeps me fit."\n2. Câu 2: chọn một bên và giải thích; nếu nói "It depends" thì nêu rõ phụ thuộc vào điều gì.\n3. Câu 3: dùng "I’d love to try… / I’ve always wanted to…" + lý do, ví dụ học vẽ màu nước để giảm căng thẳng.\nTiêu chí chấm cần chú ý: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nLỗi thường gặp: lặp "relax" liên tục; dùng "play" cho mọi hoạt động ("play shopping"); nói "It depends" rồi dừng; sai cấu trúc "prefer A to B".\nCụm từ hữu ích: unwind (thư giãn); recharge my batteries (nạp lại năng lượng); prefer A to B (thích A hơn B); take up a new hobby (bắt đầu một sở thích mới).',
          en: 'Task: Part 1 – free time: what you usually do, whether you prefer company or being alone, and a new hobby you would like to try (two or three sentences each).\nHow to do it:\n1. Give a specific activity, how often and why.\n2. Choose one side and explain; if you say "It depends", say on what.\n3. Use "I’d love to try…" or "I’ve always wanted to…" with a reason.\nScoring focus: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nCommon mistakes: repeating "relax"; "play" for every activity; stopping after "It depends"; "prefer A than B".\nUseful phrases: unwind; recharge my batteries; prefer A to B; take up a new hobby.',
        },
      }),
    },
    {
      key: 'speaking-demo-ielts-p2-book',
      program: 'ielts',
      section: 'speaking_part2',
      topic: 'education',
      difficulty: 'B2',
      content: sp({
        stem: 'Describe a book that you enjoyed reading.', task_type: 'ielts_part2', prep_seconds: 60, response_seconds: 120, rubric_code: 'grade_speaking_ielts', cue_points: ['what the book was', 'when you read it', 'what it was about', 'and explain why you enjoyed it'],
        explanation: {
          vi: 'Yêu cầu: IELTS Speaking Part 2 – tả một cuốn sách bạn thích đọc: sách gì, đọc khi nào, nội dung về gì, và vì sao thích (1 phút chuẩn bị, nói tới 2 phút).\nCách làm:\n1. Trong 1 phút chuẩn bị, ghi từ khoá: tên sách và tác giả, thời điểm đọc, 2–3 ý nội dung, 2 lý do.\n2. Mở: "I’d like to talk about…, a novel by…, which I read last summer." Tóm tắt ngắn, không kể từng chương.\n3. Dành khoảng một nửa thời gian cho phần "why": bài học rút ra, nhân vật bạn đồng cảm, sách đã thay đổi suy nghĩ của bạn thế nào.\nTiêu chí chấm cần chú ý: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nLỗi thường gặp: kể cốt truyện quá dài, hết giờ trước phần lý do; trộn thì lộn xộn; lặp "interesting".\nCụm từ hữu ích: a page-turner (sách cuốn hút); The story revolves around… (Câu chuyện xoay quanh…); It made me realise that… (Nó khiến tôi nhận ra…); I couldn’t put it down (Tôi đọc không rời tay).',
          en: 'Task: Part 2 – describe a book you enjoyed: what it was, when you read it, what it was about and why you enjoyed it (1 min prep, up to 2 min).\nHow to do it:\n1. Note keywords for each cue point.\n2. Introduce the book and summarise it briefly.\n3. Spend about half your time on why: the lesson, a character you relate to, how it changed you.\nScoring focus: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nCommon mistakes: retelling the whole plot; mixed tenses; overusing "interesting".\nUseful phrases: a page-turner; The story revolves around…; I couldn’t put it down.',
        },
      }),
    },
    {
      key: 'speaking-demo-ielts-p3-reading',
      program: 'ielts',
      section: 'speaking_part3',
      topic: 'education',
      difficulty: 'B2',
      content: sp({
        stem: 'Part 3 – Reading habits. Give extended answers with reasons and examples.', task_type: 'ielts_part3', prep_seconds: 0, response_seconds: 180, rubric_code: 'grade_speaking_ielts', questions: ['Why do some young people read less than their parents did?', 'Should schools make reading for pleasure part of the curriculum?', 'Will printed books disappear in the future?'],
        explanation: {
          vi: 'Yêu cầu: IELTS Speaking Part 3 – thảo luận thói quen đọc: vì sao một số người trẻ đọc ít hơn cha mẹ họ, trường học có nên đưa việc đọc vì sở thích vào chương trình không, sách in có biến mất trong tương lai không (khoảng 3 phút).\nCách làm:\n1. Mỗi câu theo khung: ý chính → giải thích → ví dụ → câu kết. Câu 1: nêu nguyên nhân (mạng xã hội, video ngắn, lịch học thêm dày).\n2. Câu 2: nêu lập trường + cách làm (giờ đọc tự chọn, câu lạc bộ sách) và một rủi ro (ép đọc làm mất hứng thú).\n3. Câu 3 là dự đoán: dùng "It’s likely that…", so sánh sách điện tử với sách giấy.\nTiêu chí chấm cần chú ý: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nLỗi thường gặp: trả lời ngắn như Part 1; chỉ kể chuyện bản thân thay vì xu hướng xã hội; khẳng định tuyệt đối.\nCụm từ hữu ích: a short attention span (khả năng tập trung ngắn); screen time (thời gian dùng màn hình); foster a love of reading (nuôi dưỡng tình yêu đọc sách).',
          en: 'Task: Part 3 – reading habits: why some young people read less than their parents, whether schools should include reading for pleasure, and whether printed books will disappear.\nHow to do it:\n1. Structure each answer: idea → explanation → example.\n2. For question 2, state a position, how it could work and one risk.\n3. For question 3, predict with hedging ("It’s likely that…") and compare e-books with print.\nScoring focus: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation.\nCommon mistakes: short answers; only personal stories; absolute predictions.\nUseful phrases: a short attention span; screen time; foster a love of reading.',
        },
      }),
    },
    {
      key: 'speaking-demo-toeic-q1-library',
      program: 'toeic',
      section: 'speaking_q1_2',
      topic: 'office',
      difficulty: 'B1',
      content: sp({
        stem: 'Read the text on the screen aloud.',
        task_type: 'toeic_s_q1_2',
        prep_seconds: 45,
        response_seconds: 45,
        rubric_code: 'grade_speaking_toeic',
        reading_text: 'Welcome to the Harbourview Community Library. Our opening hours have changed this month. From Monday to Friday, we are open from nine in the morning until eight in the evening, and on Saturdays from ten until four. Please remember that study rooms must be booked online at least one day in advance.',
        explanation: {
          vi: 'Yêu cầu: TOEIC Speaking Q1–2 – đọc to thông báo của thư viện cộng đồng Harbourview về giờ mở cửa mới (45 giây chuẩn bị, 45 giây đọc).\nCách làm:\n1. Đánh dấu chỗ ngắt: sau "this month", sau "From Monday to Friday", trước "and on Saturdays", sau "Please remember".\n2. Các mốc giờ là thông tin chính: nhấn "nine", "eight", "ten", "four"; trong câu liệt kê giờ, lên giọng nhẹ ở vế đầu và xuống giọng ở vế cuối.\n3. Câu cuối là lời nhắc: đọc chậm, nhấn "booked online" và "one day in advance".\nTiêu chí chấm cần chú ý: phát âm; ngữ điệu và trọng âm.\nLỗi thường gặp: nuốt âm cuối "changed" /tʃeɪndʒd/, "booked" /bʊkt/; đọc âm h trong "hours" (h câm); "library" đọc thành /lai-be-ri/ (đúng /ˈlaɪbrəri/); nhấn sai "advance" (đúng ad-VANCE).\nCụm từ hữu ích: opening hours (giờ mở cửa); must be booked online (phải đặt trực tuyến); at least one day in advance (trước ít nhất một ngày).',
          en: 'Task: Read aloud a notice about the Harbourview Community Library’s new opening hours (45 s prep, 45 s reading).\nHow to do it:\n1. Mark pauses, e.g. after "this month" and before "and on Saturdays".\n2. Stress the times (nine, eight, ten, four); rise on the first part of the list and fall at the end.\n3. Read the final reminder slowly, stressing "booked online" and "one day in advance".\nScoring focus: pronunciation; intonation and stress.\nCommon mistakes: dropped endings in "changed", "booked"; pronouncing the h in "hours"; "library" with an extra syllable; stressing "ADvance".\nUseful phrases: opening hours; at least one day in advance.',
        },
      }),
    },
    {
      key: 'speaking-demo-toeic-q3-plant',
      program: 'toeic',
      section: 'speaking_q3_4',
      topic: 'office',
      difficulty: 'B1',
      content: sp({
        stem: 'Describe the picture on your screen in as much detail as you can.', task_type: 'toeic_s_q3_4', prep_seconds: 45, response_seconds: 30, rubric_code: 'grade_speaking_toeic', image_asset_id: ids.plant, image_description: 'An office. A woman in a blue top stands next to a large window and pours water from a light-blue watering can into a potted plant on the floor. A desk with a computer monitor is on the left.',
        explanation: {
          vi: 'Yêu cầu: TOEIC Speaking Q3–4 – miêu tả bức tranh người phụ nữ tưới cây trong văn phòng (45 giây chuẩn bị, 30 giây nói).\nCách làm:\n1. Câu mở: "This picture was taken in an office."\n2. Tả nhân vật chính bằng hiện tại tiếp diễn: người phụ nữ áo xanh đứng cạnh cửa sổ lớn, đang dùng bình tưới xanh nhạt tưới chậu cây đặt trên sàn.\n3. Tả phần còn lại: bên trái có bàn với màn hình máy tính; kết bằng suy đoán: "She seems to be taking care of the office plants."\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc.\nLỗi thường gặp: nói một câu rồi im lặng; thiếu "is" ("She watering…"); nhầm "on the left / on the right"; gọi cây là "flower" dù tranh không có hoa.\nCụm từ hữu ích: water a potted plant (tưới chậu cây); a watering can (bình tưới); on the left side of the picture (bên trái bức tranh); next to a large window (cạnh cửa sổ lớn).',
          en: 'Task: Describe a woman watering a plant in an office (45 s prep, 30 s speaking).\nHow to do it:\n1. Open with the setting: "This picture was taken in an office."\n2. Use the present continuous for the main person: a woman in blue by a large window, watering a potted plant on the floor.\n3. Add the desk and monitor on the left, then a guess.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion.\nCommon mistakes: stopping after one sentence; "She watering"; mixing up left and right.\nUseful phrases: water a potted plant; a watering can; on the left side of the picture.',
        },
      }),
    },
    {
      key: 'speaking-demo-toeic-q5-coffee',
      program: 'toeic',
      section: 'speaking_q5_7',
      topic: 'shopping',
      difficulty: 'B1',
      content: sp({
        stem: 'Imagine that a marketing firm is doing research in your area. You have agreed to take part in a telephone interview about coffee shops.', task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 30, rubric_code: 'grade_speaking_toeic', questions: ['How often do you go to a coffee shop, and who do you usually go with?', 'What do you usually order?', 'What would make you try a new coffee shop in your neighbourhood?'],
        explanation: {
          vi: 'Yêu cầu: TOEIC Speaking Q5–7 – phỏng vấn qua điện thoại về quán cà phê, 3 câu: bạn đi quán bao lâu một lần và đi với ai; bạn thường gọi gì; điều gì khiến bạn thử một quán mới gần nhà (3 giây chuẩn bị mỗi câu).\nCách làm:\n1. Câu 1: đủ hai ý tần suất + người đi cùng: "I go to a coffee shop about three times a week, usually with my coworkers."\n2. Câu 2: món cụ thể + lý do: "I usually order an iced milk coffee because it’s refreshing."\n3. Câu 3: nêu 1–2 yếu tố (khuyến mãi khai trương, chỗ yên tĩnh có Wi-Fi, bạn bè giới thiệu), giải thích và tóm lại.\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, mức độ liên quan và đầy đủ.\nLỗi thường gặp: quên ý "who" ở câu 1; dùng thì tiếp diễn cho thói quen; câu 3 chỉ nói "cheap price" mà không giải thích.\nCụm từ hữu ích: a regular customer (khách quen); a cozy atmosphere (không gian ấm cúng); If a new café opened nearby, I would… (Nếu có quán mới gần nhà, tôi sẽ…).',
          en: 'Task: Q5–7 phone interview about coffee shops: how often you go and with whom, what you order, and what would make you try a new café nearby (3 s prep each; the last answer is longer).\nHow to do it:\n1. Answer both parts of question 1.\n2. Name a drink and give a short reason.\n3. Give one or two factors (opening offers, a quiet place with Wi-Fi) and explain them.\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion, relevance and completeness.\nCommon mistakes: forgetting "who"; present continuous for habits; reasons without explanation.\nUseful phrases: a regular customer; If a new café opened nearby, I would…',
        },
      }),
    },
    {
      key: 'speaking-demo-toeic-q8-conference',
      program: 'toeic',
      section: 'speaking_q8_10',
      topic: 'business',
      difficulty: 'B1',
      content: sp({
        stem: 'Respond to the questions using the information provided. You are the conference organiser; a participant is calling you.',
        task_type: 'toeic_s_q8_10',
        prep_seconds: 45,
        response_seconds: 30,
        rubric_code: 'grade_speaking_toeic',
        info_text: 'Northwind Retail Forum – Saturday 14 June – Silverleaf Hotel\n9:00 Registration and coffee\n9:30 Keynote: "Shopping habits after 2025" – Dr. Mai Le\n11:00 Workshop: Social media for small shops – Kevin Hale\n12:30 Lunch (included)\n14:00 Panel: Delivery and logistics – cancelled\n15:00 Workshop: Customer loyalty programmes – Thu Nguyen\nRegistration fee: $45 (members $30)',
        questions: ['What time does the forum start, and where is it held?', 'I heard there is a panel on delivery in the afternoon. Is that right?', 'Could you tell me about the workshops that are planned?'],
        explanation: {
          vi: 'Yêu cầu: TOEIC Speaking Q8–10 – bạn là người tổ chức Diễn đàn Bán lẻ Northwind (thứ Bảy 14/6, khách sạn Silverleaf), trả lời 3 câu hỏi dựa vào lịch: giờ bắt đầu và địa điểm; chiều có tọa đàm về giao hàng không; các workshop dự kiến.\nCách làm:\n1. Câu 1: "The forum starts at 9 a.m. with registration and coffee, at the Silverleaf Hotel."\n2. Câu 2 là câu bẫy: tọa đàm "Delivery and logistics" lúc 14:00 ĐÃ BỊ HUỶ – "I’m sorry, but that panel has been cancelled."\n3. Câu 3 kể đủ hai workshop theo thứ tự: 11:00 "Social media for small shops" (Kevin Hale) và 15:00 "Customer loyalty programmes" (Thu Nguyen).\nTiêu chí chấm cần chú ý: phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, độ chính xác và đầy đủ thông tin.\nLỗi thường gặp: lấy 9:30 (keynote) làm giờ bắt đầu; trả lời "Yes" cho tọa đàm đã huỷ; tính keynote vào danh sách workshop.\nCụm từ hữu ích: It’s held at… (Được tổ chức tại…); I’m afraid that session has been cancelled (Tôi e là phiên đó đã huỷ); led by… (do… phụ trách).',
          en: 'Task: Q8–10 – as organiser of the Northwind Retail Forum (Saturday 14 June, Silverleaf Hotel), answer three questions from the schedule.\nHow to do it:\n1. Start time and venue: 9 a.m., Silverleaf Hotel.\n2. Correct the caller: the 2 p.m. delivery and logistics panel has been cancelled.\n3. List both workshops in order: 11:00 social media for small shops (Kevin Hale); 15:00 customer loyalty programmes (Thu Nguyen).\nScoring focus: pronunciation, intonation and stress, grammar, vocabulary, cohesion, accurate and complete information.\nCommon mistakes: 9:30 as the start; confirming the cancelled panel; counting the keynote.\nUseful phrases: I’m afraid that session has been cancelled; led by…',
        },
      }),
    },
    {
      key: 'speaking-demo-toeic-q11-hours',
      program: 'toeic',
      section: 'speaking_q11',
      topic: 'hr',
      difficulty: 'B2',
      content: sp({
        stem: 'Some people think employees should be allowed to choose their own working hours. Do you agree or disagree? Give reasons or examples to support your opinion.', task_type: 'toeic_s_q11', prep_seconds: 45, response_seconds: 60, rubric_code: 'grade_speaking_toeic',
        explanation: {
          vi: 'Yêu cầu: TOEIC Speaking Q11 – nêu ý kiến đồng ý hay không với quan điểm "nhân viên nên được tự chọn giờ làm việc", kèm lý do và ví dụ (45 giây chuẩn bị, 60 giây nói).\nCách làm:\n1. Câu đầu nêu rõ lập trường: "I agree that employees should be allowed to choose their own working hours."\n2. Hai lý do, mỗi lý do một ví dụ: làm việc vào giờ năng suất nhất (người thiết kế tập trung tốt nhất lúc sáng sớm); cân bằng gia đình, tránh giờ cao điểm (cha mẹ đưa đón con). Nếu không đồng ý: khó sắp xếp họp nhóm.\n3. Có thể nêu điều kiện (giữ "core hours" chung) rồi kết luận trước khi hết giờ.\nTiêu chí chấm cần chú ý (thang 0–5): phát âm, ngữ điệu – trọng âm, ngữ pháp, từ vựng, mạch lạc, mức độ phát triển và liên quan của ý.\nLỗi thường gặp: không nêu lập trường; lạc sang làm việc từ xa; thiếu ví dụ cụ thể.\nCụm từ hữu ích: flexitime (giờ làm linh hoạt); rush-hour traffic (giao thông giờ cao điểm); core hours (khung giờ bắt buộc chung); In conclusion,… (Tóm lại…).',
          en: 'Task: Q11 – agree or disagree that employees should choose their own working hours, with reasons and examples (45 s prep, 60 s).\nHow to do it:\n1. State your position first.\n2. Give two reasons with examples: working at your most productive time; family needs and avoiding rush hour. (Disagree: harder to schedule meetings.)\n3. Add a condition such as core hours, then conclude in time.\nScoring focus (0–5): pronunciation, intonation and stress, grammar, vocabulary, cohesion, development of ideas.\nCommon mistakes: no clear position; drifting into remote work; no examples.\nUseful phrases: flexitime; rush-hour traffic; core hours.',
        },
      }),
    },
  ];
}

/** Bộ câu shadowing (TTS) – D8: thêm `language` (en | ja | zh) và `reading` của câu (ja: chú âm `{漢字|かな}`; zh: pinyin) */
export interface ShadowingSetSeed {
  program: 'toeic' | 'ielts' | 'jlpt' | 'hsk';
  title: string;
  /** catalog.video_category (enum) – bộ câu hội thoại tự biên soạn đều là `conversation` */
  category: 'conversation' | 'mock_speaking';
  level: string;
  /** Giọng Azure Neural – tiền tố locale quyết định locale chấm phát âm (shadowing.service) */
  voice: string;
  language: 'en' | 'ja' | 'zh';
  sentences: Array<{ text: string; vi: string; reading?: string }>;
}

/** Bộ câu shadowing tiếng Anh (TTS) – tự biên soạn; `vi` là bản dịch tham khảo */
const EN_SHADOWING_SETS: ReadonlyArray<Omit<ShadowingSetSeed, 'language' | 'program'> & { program: 'toeic' | 'ielts' }> = [
  {
    program: 'toeic',
    title: 'Office small talk – Monday morning',
    category: 'conversation',
    level: 'A2',
    voice: 'en-US-JennyNeural',
    sentences: [
      { text: 'Good morning! Did you have a nice weekend?', vi: 'Chào buổi sáng! Cuối tuần của bạn vui chứ?' },
      { text: 'I visited my parents and helped them in the garden.', vi: 'Tôi về thăm bố mẹ và phụ họ làm vườn.' },
      { text: 'The printer on the third floor is out of paper again.', vi: 'Máy in ở tầng ba lại hết giấy rồi.' },
      { text: 'Could you send me the sales report before lunch?', vi: 'Bạn gửi tôi báo cáo bán hàng trước giờ trưa được không?' },
      { text: 'Our team meeting has been moved to two thirty.', vi: 'Cuộc họp nhóm đã dời sang hai giờ ba mươi.' },
      { text: 'Let me know if you need any help with the presentation.', vi: 'Cần giúp gì cho bài thuyết trình thì báo tôi nhé.' },
    ],
  },
  {
    program: 'toeic',
    title: 'At the hotel front desk',
    category: 'conversation',
    level: 'B1',
    voice: 'en-GB-SoniaNeural',
    sentences: [
      { text: 'I have a reservation under the name Hale for three nights.', vi: 'Tôi có đặt phòng tên Hale cho ba đêm.' },
      { text: 'Breakfast is served from six thirty until ten in the main restaurant.', vi: 'Bữa sáng phục vụ từ sáu giờ rưỡi đến mười giờ ở nhà hàng chính.' },
      { text: 'Would you prefer a room with a view of the harbour?', vi: 'Quý khách có muốn phòng nhìn ra cảng không?' },
      { text: 'The airport shuttle leaves every forty minutes from the main entrance.', vi: 'Xe đưa đón sân bay chạy 40 phút một chuyến từ cửa chính.' },
      { text: 'Please sign here and keep this card for your records.', vi: 'Xin ký vào đây và giữ thẻ này để đối chiếu.' },
    ],
  },
  {
    program: 'ielts',
    title: 'Talking about where you live',
    category: 'mock_speaking',
    level: 'B2',
    voice: 'en-GB-RyanNeural',
    sentences: [
      { text: 'I live in a fairly small coastal town in the south of the country.', vi: 'Tôi sống ở một thị trấn ven biển khá nhỏ ở miền nam.' },
      { text: 'What I like most is that everything is within walking distance.', vi: 'Điều tôi thích nhất là đi bộ là tới được mọi nơi.' },
      { text: 'Over the past few years, a lot of new cafés and hotels have opened.', vi: 'Vài năm qua, nhiều quán cà phê và khách sạn mới đã mở.' },
      { text: 'To be honest, the traffic in summer can be quite frustrating.', vi: 'Thật lòng mà nói, giao thông mùa hè khá bực mình.' },
      { text: 'I would definitely recommend it to anyone who enjoys a slower pace of life.', vi: 'Tôi chắc chắn sẽ giới thiệu nơi này cho ai thích nhịp sống chậm.' },
      { text: 'Hopefully the town will keep its character as it continues to grow.', vi: 'Mong rằng thị trấn giữ được nét riêng khi tiếp tục phát triển.' },
    ],
  },
];

/**
 * Mọi bộ câu shadowing seed demo: 3 bộ tiếng Anh (giữ nguyên) + D8: 4 bộ tiếng Nhật/Trung (content/cjk/shadowing-cjk.ts) – tên bộ
 * câu tiếng Việt (catalog.videos.title một ngôn ngữ, người học chủ yếu người Việt), `reading` của câu, bản dịch vi. Chủ đề nội dung
 * (daily-conversation, workplace, travel) không phải giá trị enum video_category → `conversation`.
 */
export const SHADOWING_SETS: readonly ShadowingSetSeed[] = [
  ...EN_SHADOWING_SETS.map((s) => ({ ...s, language: 'en' as const })),
  ...CJK_SHADOWING_SETS.map((s) => ({ program: s.program, title: s.title.vi, category: 'conversation' as const, level: s.level, voice: s.voice, language: s.language, sentences: s.sentences.map((x) => ({ text: x.text, vi: x.vi, reading: x.reading })) })),
];

/** Ước lượng mốc câu (ms) khi chưa có audio thật – tiếng Anh 380 ms/từ; D8: tiếng Nhật/Trung 230 ms/chữ (unitCount) – + 600 ms nghỉ */
export function estimateTimings(sentences: ReadonlyArray<{ text: string }>, language: ShadowingSetSeed['language'] = 'en'): Array<{ start: number; end: number }> {
  let t = 0;
  return sentences.map((s) => {
    const dur = language === 'en' ? Math.max(1, s.text.split(/\s+/).length) * 380 : Math.max(1, unitCount(s.text)) * 230;
    const out = { start: t, end: t + dur };
    t += dur + 600;
    return out;
  });
}

export async function seedSpeakingDemo(db: Db, adminId: string): Promise<{ questions: number; shadowingSets: number }> {
  const plant = await ensureSeedMedia(db, { key: 'writing-demo:office-plant', kind: 'image', mimeType: 'image/svg+xml', createdBy: adminId, source: JSON.stringify({ type: 'svg', svg: OFFICE_PLANT_SVG, alt: PLANT_ALT }), metadata: { bucket: 'media', origin: 'cms', alt: PLANT_ALT } });
  // D8: audio đoạn nghe của bài kể lại JLPT – asset TTS ja-JP (seed:media sinh; transcript có chú âm cho trang kết quả sau này)
  const retellAudio = new Map<string, string>();
  for (const src of JLPT_SPEAKING_N3) {
    const tts = jlptRetellTtsSource(src);
    if (!tts) continue;
    const key = jlptRetellAudioKey(src);
    retellAudio.set(key, await ensureSeedMedia(db, { key, kind: 'audio', mimeType: 'audio/mpeg', createdBy: adminId, source: JSON.stringify(tts), metadata: { bucket: 'media', origin: 'tts', locale: 'ja-JP' }, transcript: tts.segments.map((s) => ({ speaker: 'ナレーター', text: s.text, ...(s.ruby ? { ruby: s.ruby } : {}) })) }));
  }
  const items = [...speakingDemoItems({ plant }), ...jlptSpeakingDemoItems(retellAudio)];
  const existing = await loadSeededQuestions(db, items.map((i) => i.key));
  const topics = await db.select({ id: catalogTopics.id, code: catalogTopics.code }).from(catalogTopics);
  for (const program of ['ielts', 'toeic', 'jlpt'] as const) {
    // D8: JLPT – chỉ phần thi `speaking` (level = null); các phần khác của JLPT theo cấp do cjk-tests.seed seed
    const sections = await db.select({ id: catalogSections.id, code: catalogSections.code }).from(catalogSections).where(eq(catalogSections.programCode, program));
    const ctx: SeedContext = { adminId, sectionId: new Map(sections.map((s) => [s.code, s.id])), subskillId: new Map(), topicId: new Map(topics.map((t) => [t.code, t.id])) };
    for (const [i, it] of items.filter((x) => x.program === program).entries()) {
      await upsertSeedQuestion(db, ctx, existing, { key: it.key, number: i + 1, section: it.section, passageId: null, difficulty: it.difficulty, topic: it.topic, content: it.content, testCode: SPEAKING_DEMO_TEST_CODE, changeNote: program === 'jlpt' ? 'seed demo – D8 JLPT speaking practice' : 'seed demo – C5 speaking tasks', program });
    }
  }

  for (const set of SHADOWING_SETS) {
    const [prior] = await db
      .select({ id: catalogVideos.id })
      .from(catalogVideos)
      .where(and(eq(catalogVideos.programCode, set.program), eq(catalogVideos.source, 'tts'), eq(catalogVideos.title, set.title)))
      .limit(1);
    const timings = estimateTimings(set.sentences, set.language);
    const values = { programCode: set.program, youtubeId: null, source: 'tts', voice: set.voice, title: set.title, channel: 'Allingo', durationSec: Math.ceil(timings.at(-1)!.end / 1000), language: set.language, category: set.category, level: set.level, status: 'published' as const, submittedBy: adminId };
    let videoId: string;
    if (prior) {
      await db.update(catalogVideos).set(values).where(eq(catalogVideos.id, prior.id));
      videoId = prior.id;
    } else {
      const [row] = await db.insert(catalogVideos).values(values).returning({ id: catalogVideos.id });
      videoId = row!.id;
    }
    await db.delete(catalogVideoSentences).where(eq(catalogVideoSentences.videoId, videoId));
    // D8: TTS/chấm phát âm dùng `text` (không chú âm – nội dung đảm bảo rubyToPlain(reading) = text); `reading` chỉ để hiển thị
    await db.insert(catalogVideoSentences).values(set.sentences.map((s, i) => ({ videoId, sortOrder: i + 1, startMs: timings[i]!.start, endMs: timings[i]!.end, text: s.text, reading: s.reading ?? null, translations: { vi: s.vi } })));
  }
  const jlpt = items.filter((i) => i.program === 'jlpt').length;
  console.log(`[seed:demo] ${SPEAKING_DEMO_TEST_CODE} questions=${items.length} (jlpt=${jlpt}) shadowing_sets=${SHADOWING_SETS.length} (source=human)`);
  return { questions: items.length, shadowingSets: SHADOWING_SETS.length };
}
