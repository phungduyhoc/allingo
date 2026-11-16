/* eslint-disable no-console -- seed CLI in tiến độ ra stdout như các seed demo khác */
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { speakingContentSchema, type QuestionContent } from '@allingo/schemas';
import type { Db } from '../../src/client.js';
import { catalogSections, catalogTopics, catalogVideoSentences, catalogVideos } from '../../drizzle/schema/index.js';
import { ensureSeedMedia, loadSeededQuestions, upsertSeedQuestion, type SeedContext } from './seed-helpers.js';
import { OFFICE_PLANT_SVG } from './writing-demo.seed.js';

/**
 * C5/C6 – nội dung Speaking & Shadowing mẫu TỰ BIÊN SOẠN (source = 'human', tên riêng hư cấu – CLAUDE.md §10):
 * - Speaking: IELTS Part 1 ×2, Part 2 (cue card), Part 3; TOEIC Q1–2 (đọc to), Q3–4 (tả tranh – dùng lại tranh SVG của đề Writing),
 *   Q5–7 (phỏng vấn), Q8–10 (lịch hội thảo), Q11 (nêu ý kiến). Đề đứng riêng (không thuộc bộ đề).
 * - Shadowing: 3 bộ câu `catalog.videos.source = 'tts'` (không có video – audio mẫu sinh bằng TTS từng câu qua GET /tts).
 */

export const SPEAKING_DEMO_TEST_CODE = 'speaking-demo';
const PLANT_ALT = { vi: 'Một người phụ nữ đang tưới cây cạnh cửa sổ văn phòng', en: 'A woman watering a plant by an office window' };

interface SpeakingDemoItem {
  key: string;
  program: 'ielts' | 'toeic';
  section: string;
  topic?: string;
  difficulty: 'B1' | 'B2';
  content: QuestionContent;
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
      content: sp({ stem: 'Part 1 – Hometown. Answer each question in two or three sentences.', task_type: 'ielts_part1', prep_seconds: 0, response_seconds: 120, rubric_code: 'grade_speaking_ielts', questions: ['Where is your hometown?', 'What do you like most about living there?', 'Has your hometown changed much in recent years?'] }),
    },
    {
      key: 'speaking-demo-ielts-p1-free-time',
      program: 'ielts',
      section: 'speaking_part1',
      topic: 'health',
      difficulty: 'B1',
      content: sp({ stem: 'Part 1 – Free time. Answer each question in two or three sentences.', task_type: 'ielts_part1', prep_seconds: 0, response_seconds: 120, rubric_code: 'grade_speaking_ielts', questions: ['What do you usually do in your free time?', 'Do you prefer spending free time alone or with other people?', 'Is there a new hobby you would like to try?'] }),
    },
    {
      key: 'speaking-demo-ielts-p2-book',
      program: 'ielts',
      section: 'speaking_part2',
      topic: 'education',
      difficulty: 'B2',
      content: sp({ stem: 'Describe a book that you enjoyed reading.', task_type: 'ielts_part2', prep_seconds: 60, response_seconds: 120, rubric_code: 'grade_speaking_ielts', cue_points: ['what the book was', 'when you read it', 'what it was about', 'and explain why you enjoyed it'] }),
    },
    {
      key: 'speaking-demo-ielts-p3-reading',
      program: 'ielts',
      section: 'speaking_part3',
      topic: 'education',
      difficulty: 'B2',
      content: sp({ stem: 'Part 3 – Reading habits. Give extended answers with reasons and examples.', task_type: 'ielts_part3', prep_seconds: 0, response_seconds: 180, rubric_code: 'grade_speaking_ielts', questions: ['Why do some young people read less than their parents did?', 'Should schools make reading for pleasure part of the curriculum?', 'Will printed books disappear in the future?'] }),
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
      }),
    },
    {
      key: 'speaking-demo-toeic-q3-plant',
      program: 'toeic',
      section: 'speaking_q3_4',
      topic: 'office',
      difficulty: 'B1',
      content: sp({ stem: 'Describe the picture on your screen in as much detail as you can.', task_type: 'toeic_s_q3_4', prep_seconds: 45, response_seconds: 30, rubric_code: 'grade_speaking_toeic', image_asset_id: ids.plant, image_description: 'An office. A woman in a blue top stands next to a large window and pours water from a light-blue watering can into a potted plant on the floor. A desk with a computer monitor is on the left.' }),
    },
    {
      key: 'speaking-demo-toeic-q5-coffee',
      program: 'toeic',
      section: 'speaking_q5_7',
      topic: 'shopping',
      difficulty: 'B1',
      content: sp({ stem: 'Imagine that a marketing firm is doing research in your area. You have agreed to take part in a telephone interview about coffee shops.', task_type: 'toeic_s_q5_7', prep_seconds: 3, response_seconds: 30, rubric_code: 'grade_speaking_toeic', questions: ['How often do you go to a coffee shop, and who do you usually go with?', 'What do you usually order?', 'What would make you try a new coffee shop in your neighbourhood?'] }),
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
      }),
    },
    {
      key: 'speaking-demo-toeic-q11-hours',
      program: 'toeic',
      section: 'speaking_q11',
      topic: 'hr',
      difficulty: 'B2',
      content: sp({ stem: 'Some people think employees should be allowed to choose their own working hours. Do you agree or disagree? Give reasons or examples to support your opinion.', task_type: 'toeic_s_q11', prep_seconds: 45, response_seconds: 60, rubric_code: 'grade_speaking_toeic' }),
    },
  ];
}

/** Bộ câu shadowing (TTS) – tự biên soạn; `vi` là bản dịch tham khảo */
export const SHADOWING_SETS: ReadonlyArray<{ program: 'toeic' | 'ielts'; title: string; category: 'conversation' | 'mock_speaking'; level: string; voice: string; sentences: Array<{ text: string; vi: string }> }> = [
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

/** Ước lượng mốc câu (ms) khi chưa có audio thật – 380 ms/từ + 600 ms nghỉ */
function estimateTimings(sentences: ReadonlyArray<{ text: string }>): Array<{ start: number; end: number }> {
  let t = 0;
  return sentences.map((s) => {
    const dur = Math.max(1, s.text.split(/\s+/).length) * 380;
    const out = { start: t, end: t + dur };
    t += dur + 600;
    return out;
  });
}

export async function seedSpeakingDemo(db: Db, adminId: string): Promise<{ questions: number; shadowingSets: number }> {
  const plant = await ensureSeedMedia(db, { key: 'writing-demo:office-plant', kind: 'image', mimeType: 'image/svg+xml', createdBy: adminId, source: JSON.stringify({ type: 'svg', svg: OFFICE_PLANT_SVG, alt: PLANT_ALT }), metadata: { bucket: 'media', origin: 'cms', alt: PLANT_ALT } });
  const items = speakingDemoItems({ plant });
  const existing = await loadSeededQuestions(db, items.map((i) => i.key));
  const topics = await db.select({ id: catalogTopics.id, code: catalogTopics.code }).from(catalogTopics);
  for (const program of ['ielts', 'toeic'] as const) {
    const sections = await db.select({ id: catalogSections.id, code: catalogSections.code }).from(catalogSections).where(eq(catalogSections.programCode, program));
    const ctx: SeedContext = { adminId, sectionId: new Map(sections.map((s) => [s.code, s.id])), subskillId: new Map(), topicId: new Map(topics.map((t) => [t.code, t.id])) };
    for (const [i, it] of items.filter((x) => x.program === program).entries()) {
      await upsertSeedQuestion(db, ctx, existing, { key: it.key, number: i + 1, section: it.section, passageId: null, difficulty: it.difficulty, topic: it.topic, content: it.content, testCode: SPEAKING_DEMO_TEST_CODE, changeNote: 'seed demo – C5 speaking tasks', program });
    }
  }

  for (const set of SHADOWING_SETS) {
    const [prior] = await db
      .select({ id: catalogVideos.id })
      .from(catalogVideos)
      .where(and(eq(catalogVideos.programCode, set.program), eq(catalogVideos.source, 'tts'), eq(catalogVideos.title, set.title)))
      .limit(1);
    const timings = estimateTimings(set.sentences);
    const values = { programCode: set.program, youtubeId: null, source: 'tts', voice: set.voice, title: set.title, channel: 'Allingo', durationSec: Math.ceil(timings.at(-1)!.end / 1000), language: 'en', category: set.category, level: set.level, status: 'published' as const, submittedBy: adminId };
    let videoId: string;
    if (prior) {
      await db.update(catalogVideos).set(values).where(eq(catalogVideos.id, prior.id));
      videoId = prior.id;
    } else {
      const [row] = await db.insert(catalogVideos).values(values).returning({ id: catalogVideos.id });
      videoId = row!.id;
    }
    await db.delete(catalogVideoSentences).where(eq(catalogVideoSentences.videoId, videoId));
    await db.insert(catalogVideoSentences).values(set.sentences.map((s, i) => ({ videoId, sortOrder: i + 1, startMs: timings[i]!.start, endMs: timings[i]!.end, text: s.text, translations: { vi: s.vi } })));
  }
  console.log(`[seed:demo] ${SPEAKING_DEMO_TEST_CODE} questions=${items.length} shadowing_sets=${SHADOWING_SETS.length} (source=human)`);
  return { questions: items.length, shadowingSets: SHADOWING_SETS.length };
}
