import {
  explained,
  hanzi,
  mcq,
  ordering,
  script,
  type CjkExplanation,
  type CjkGroup,
  type CjkQuestion,
  type CjkScriptSegment,
} from './types.js';

/**
 * HSK 3 – đề 01 tự biên soạn (80 câu, 90 phút): 听力 40 (第一部分 1–10 · 第二部分 11–20 判断对错 · 第三部分 21–30 · 第四部分 31–40),
 * 阅读 30 (第一部分 41–50 选择对应句子 · 第二部分 51–60 选词填空 · 第三部分 61–70), 书写 10 (第一部分 71–75 完成句子 · 第二部分
 * 76–80 看拼音写汉字). 第一部分 nghe của đề thật dùng tranh – đề mẫu thay bằng 3 lựa chọn chữ (A361). Tên người, địa danh hư cấu.
 */

const ONCE = { listen_policy: 'once' } as const;
const tag = (part: string) => [`hsk.${part}`];
const WOMAN = '女';
const MAN = '男';
const NARR = '录音';

const listening = (key: string, part: string, segments: readonly CjkScriptSegment[], q: CjkQuestion): CjkGroup => ({
  section_code: 'listening',
  group_key: key,
  part: `hsk.listening.${part}`,
  passage: { kind: 'audio_script', title: null, segments },
  questions: [{ ...q, content: { ...q.content, media: ONCE } }],
});

type Turn = readonly ['M1' | 'W1', string];
/** Hội thoại + câu hỏi của người dẫn ("问：…") */
const dialog = (turns: readonly Turn[], question: string) =>
  script(...turns.map(([s, t]) => [s, s === 'M1' ? MAN : WOMAN, t] as const), ['N', NARR, `问：${question}`]);

// 第一部分 – hội thoại ngắn, chọn câu đúng (thay tranh)
const P1: Array<[Turn[], string, string[], number, CjkExplanation]> = [
  [
    [
      ['W1', '你好，请问去火车站怎么走？'],
      ['M1', '一直往前走，到第二个路口往右拐就到了。'],
    ],
    '女的在做什么？',
    ['问路', '买票', '坐火车'],
    0,
    {
      vi: 'Đáp án A. Người nữ hỏi 「请问去火车站怎么走？」 (qǐngwèn qù huǒchēzhàn zěnme zǒu – xin hỏi đến ga tàu đi thế nào?), người nam chỉ đường 「往右拐就到了」 (rẽ phải là tới), nên cô ấy đang hỏi đường (问路). B (mua vé) và C (đi tàu) chỉ mượn từ 火车站 trong câu để gây nhiễu.',
      en: 'A. She asks how to get to the train station and he gives directions, so she is asking the way; buying tickets (B) and taking the train (C) only echo the word 火车站.',
    },
  ],
  [
    [
      ['M1', '你的手机怎么了？'],
      ['W1', '没电了，我忘了带充电器。'],
    ],
    '女的的手机怎么了？',
    ['坏了', '丢了', '没电了'],
    2,
    {
      vi: 'Đáp án C. Người nữ nói 「没电了，我忘了带充电器」 (méi diàn le, wǒ wàng le dài chōngdiànqì – hết pin rồi, tôi quên mang sạc). Điện thoại chỉ hết pin chứ không bị hỏng (A 坏了) hay bị mất (B 丢了).',
      en: 'C. She says the phone has run out of battery and she forgot her charger; it is neither broken (A) nor lost (B).',
    },
  ],
  [
    [
      ['W1', '这件衬衫有点儿小，有大一点儿的吗？'],
      ['M1', '有，你试试这件。'],
    ],
    '他们最可能在哪儿？',
    ['医院', '商店', '银行'],
    1,
    {
      vi: 'Đáp án B. Người nữ nói 「这件衬衫有点儿小，有大一点儿的吗？」 (chiếc áo sơ mi này hơi nhỏ, có cái to hơn không?) và người nam đáp 「你试试这件」 (chị thử cái này xem) – đây là cảnh mua quần áo ở cửa hàng (商店). Ở bệnh viện (A) hay ngân hàng (C) không có việc thử áo.',
      en: 'B. She says the shirt is a bit small and asks for a bigger one, and he lets her try another – a shopping scene; a hospital (A) or bank (C) does not fit.',
    },
  ],
  [
    [
      ['M1', '外面下雨了，你带伞了吗？'],
      ['W1', '没带，你能借我一把吗？'],
    ],
    '女的想要什么？',
    ['雨伞', '雨衣', '帽子'],
    0,
    {
      vi: 'Đáp án A. Người nam hỏi 「你带伞了吗？」 (cô có mang ô không?), người nữ đáp 「没带，你能借我一把吗？」 (không mang, anh cho tôi mượn một cái được không?). 一把 ở đây chỉ chiếc ô (伞 = 雨伞). Áo mưa (B 雨衣) và mũ (C 帽子) không được nhắc tới.',
      en: 'A. He asks whether she brought an umbrella; she says no and asks to borrow one (一把 refers to 伞). A raincoat (B) or hat (C) is never mentioned.',
    },
  ],
  [
    [
      ['W1', '我每天晚上都去公园跑步。'],
      ['M1', '怪不得你身体这么好。'],
    ],
    '女的晚上常常做什么？',
    ['散步', '跑步', '游泳'],
    1,
    {
      vi: 'Đáp án B. Người nữ nói 「我每天晚上都去公园跑步」 (wǒ měitiān wǎnshang dōu qù gōngyuán pǎobù – tối nào tôi cũng ra công viên chạy bộ). Chú ý A 散步 (sànbù – đi dạo) cũng có chữ 步 nên dễ nghe nhầm; C 游泳 (bơi) không được nói tới.',
      en: 'B. She goes running (跑步) in the park every evening; do not confuse it with 散步 "taking a walk" (A), and swimming (C) is not mentioned.',
    },
  ],
  [
    [
      ['M1', '服务员，我们要两碗米饭、一个鱼和一个鸡蛋汤。'],
      ['W1', '好的，请稍等。'],
    ],
    '男的在哪儿？',
    ['公司', '学校', '饭馆'],
    2,
    {
      vi: 'Đáp án C. Người nam gọi 「服务员」 (fúwùyuán – phục vụ) rồi gọi món 「两碗米饭、一个鱼和一个鸡蛋汤」 (hai bát cơm, một món cá và một bát canh trứng); người nữ đáp 「请稍等」 (xin chờ một chút). Đây là nhà hàng (饭馆), không phải công ty (A) hay trường học (B).',
      en: 'C. He calls the waiter and orders rice, fish and egg soup, so he is in a restaurant, not an office (A) or a school (B).',
    },
  ],
  [
    [
      ['W1', '你看，那只小猫在桌子下面睡觉呢。'],
      ['M1', '真可爱！'],
    ],
    '小猫在哪儿？',
    ['桌子上面', '桌子下面', '椅子旁边'],
    1,
    {
      vi: 'Đáp án B. Người nữ nói 「那只小猫在桌子下面睡觉呢」 (nà zhī xiǎo māo zài zhuōzi xiàmiàn shuìjiào ne – con mèo con kia đang ngủ dưới gầm bàn). A 桌子上面 (trên bàn) ngược với 下面 (dưới); C 椅子旁边 (cạnh ghế) không được nói tới.',
      en: 'B. She says the kitten is sleeping under the table (桌子下面); A means "on the table" and the chair (C) is not mentioned.',
    },
  ],
  [
    [
      ['M1', '今天的作业你写完了吗？'],
      ['W1', '还没有，数学题太难了。'],
    ],
    '女的觉得什么难？',
    ['数学题', '汉语', '历史'],
    0,
    {
      vi: 'Đáp án A. Khi được hỏi đã làm xong bài tập chưa, người nữ đáp 「还没有，数学题太难了」 (hái méiyǒu, shùxué tí tài nán le – chưa, bài toán khó quá). Tiếng Hán (B 汉语) và lịch sử (C 历史) không xuất hiện trong hội thoại.',
      en: 'A. She has not finished her homework because the maths problems are too hard; Chinese (B) and history (C) are not mentioned.',
    },
  ],
  [
    [
      ['W1', '我要去机场接我妹妹，她坐的飞机八点到。'],
      ['M1', '现在七点了，你快点儿走吧。'],
    ],
    '女的要去哪儿？',
    ['火车站', '机场', '妹妹家'],
    1,
    {
      vi: 'Đáp án B. Người nữ nói 「我要去机场接我妹妹」 (wǒ yào qù jīchǎng jiē wǒ mèimei – tôi phải ra sân bay đón em gái), vì máy bay của em 8 giờ đến. Cô ấy đi đón em chứ không đến nhà em (C 妹妹家); ga tàu (A 火车站) không được nhắc tới.',
      en: 'B. She is going to the airport to meet her sister, whose flight lands at eight; the station (A) and the home of her sister (C) are wrong.',
    },
  ],
  [
    [
      ['M1', '你在看什么书？'],
      ['W1', '一本关于中国历史的书，很有意思。'],
    ],
    '女的在看什么？',
    ['电视', '报纸', '历史书'],
    2,
    {
      vi: 'Đáp án C. Người nữ đáp 「一本关于中国历史的书，很有意思」 (yì běn guānyú Zhōngguó lìshǐ de shū – một cuốn sách về lịch sử Trung Quốc, rất thú vị), tức là sách lịch sử (历史书). Câu hỏi của người nam đã có 「看什么书」 nên không thể là xem TV (A) hay đọc báo (B).',
      en: 'C. She is reading a book about Chinese history; the question already contains 书, so TV (A) and newspapers (B) are ruled out.',
    },
  ],
];

// 第二部分 – nghe một câu, phán đoán ★ đúng/sai
const P2: Array<[string, string, boolean, CjkExplanation]> = [
  [
    '我妹妹今年十八岁，她比我小三岁。',
    '我今年二十一岁。',
    true,
    {
      vi: 'Đáp án: 对 (đúng). Câu nghe 「我妹妹今年十八岁，她比我小三岁」 (em gái tôi năm nay 18 tuổi, nhỏ hơn tôi 3 tuổi). Cấu trúc A 比 B 小 + số lượng: em gái nhỏ hơn "tôi" 3 tuổi, vậy tôi 18 + 3 = 21 tuổi, khớp với 「我今年二十一岁」.',
      en: 'True. The sister is 18 and three years younger than the speaker (比我小三岁), so the speaker is 21.',
    },
  ],
  [
    '这个周末我不想出去，我打算在家好好休息一下。',
    '他这个周末要去旅游。',
    false,
    {
      vi: 'Đáp án: 错 (sai). Người nói cho biết 「这个周末我不想出去，我打算在家好好休息一下」 (cuối tuần này tôi không muốn ra ngoài, định ở nhà nghỉ ngơi cho thật tốt). Ở nhà nghỉ ngơi trái với 「要去旅游」 (sẽ đi du lịch) trong câu ★.',
      en: 'False. He does not want to go out this weekend and plans to rest at home, so he is not travelling.',
    },
  ],
  [
    '我们公司离我家很近，走路只要十分钟，所以我每天走路上班。',
    '他每天坐公共汽车上班。',
    false,
    {
      vi: 'Đáp án: 错 (sai). Người nói: 「走路只要十分钟，所以我每天走路上班」 (đi bộ chỉ mất 10 phút, nên ngày nào tôi cũng đi bộ đi làm). 走路 (zǒulù – đi bộ) khác với 坐公共汽车 (zuò gōnggòng qìchē – đi xe buýt) trong câu ★.',
      en: 'False. The office is a ten-minute walk away, so he walks to work every day instead of taking the bus.',
    },
  ],
  [
    '小王的汉语说得非常好，因为他在北京住了五年。',
    '小王在北京住过。',
    true,
    {
      vi: 'Đáp án: 对 (đúng). Câu nghe 「因为他在北京住了五年」 (vì anh ấy đã sống ở Bắc Kinh năm năm). Động từ + 了 + thời lượng cho biết việc đã xảy ra, nên câu ★ 「小王在北京住过」 (Tiểu Vương từng sống ở Bắc Kinh; 过 = đã từng) là đúng.',
      en: 'True. Xiao Wang has lived in Beijing for five years (住了五年), so he has indeed lived there (住过).',
    },
  ],
  [
    '这家饭馆的菜很好吃，但是太贵了，我们很少来。',
    '他们经常来这家饭馆。',
    false,
    {
      vi: 'Đáp án: 错 (sai). Câu nghe 「这家饭馆的菜很好吃，但是太贵了，我们很少来」 (món ở quán này ngon nhưng đắt quá, chúng tôi ít khi đến). 很少 (hěn shǎo – rất ít khi) ngược nghĩa với 经常 (jīngcháng – thường xuyên) trong câu ★.',
      en: 'False. The food is good but too expensive, so they rarely (很少) come – the opposite of 经常 "often".',
    },
  ],
  [
    '明天上午有考试，我今天晚上要早点儿睡觉。',
    '明天上午有考试。',
    true,
    {
      vi: 'Đáp án: 对 (đúng). Câu nghe bắt đầu bằng 「明天上午有考试」 (sáng mai có bài thi), sau đó nói 「我今天晚上要早点儿睡觉」 (tối nay tôi phải ngủ sớm một chút). Câu ★ nhắc lại đúng thông tin đầu tiên nên là đúng.',
      en: 'True. The speaker says there is an exam tomorrow morning, which is why he will go to bed early tonight.',
    },
  ],
  [
    '我的电脑坏了，所以昨天晚上没有给你发电子邮件。',
    '他昨天给朋友发了电子邮件。',
    false,
    {
      vi: 'Đáp án: 错 (sai). Câu nghe 「我的电脑坏了，所以昨天晚上没有给你发电子邮件」 (máy tính của tôi hỏng nên tối qua tôi không gửi email cho bạn). Có 没有 (không) trước 发, nên câu ★ 「他昨天给朋友发了电子邮件」 (hôm qua anh ấy đã gửi email) là sai.',
      en: 'False. His computer broke, so he did NOT send the email last night (没有发).',
    },
  ],
  [
    '冬天的时候，这里经常下雪，天气非常冷。',
    '这里的冬天很冷。',
    true,
    {
      vi: 'Đáp án: 对 (đúng). Câu nghe 「冬天的时候，这里经常下雪，天气非常冷」 (vào mùa đông, ở đây thường có tuyết, trời rất lạnh). 非常冷 (rất lạnh) khớp với 很冷 trong câu ★ 「这里的冬天很冷」 (mùa đông ở đây rất lạnh).',
      en: 'True. It often snows here in winter and is very cold (非常冷), matching "winters here are cold".',
    },
  ],
  [
    '我本来想买那条红色的裙子，可是没有我穿的号了，就买了这条蓝色的。',
    '她买了一条红色的裙子。',
    false,
    {
      vi: 'Đáp án: 错 (sai). Người nói 「本来想买那条红色的裙子，可是没有我穿的号了，就买了这条蓝色的」 (vốn định mua chiếc váy đỏ nhưng hết cỡ của tôi, nên đã mua chiếc màu xanh). 本来 (běnlái – vốn định) báo hiệu dự định ban đầu đã thay đổi: cô ấy mua váy xanh, không phải váy đỏ.',
      en: 'False. She originally (本来) wanted the red skirt, but her size was sold out, so she bought the blue one.',
    },
  ],
  [
    '弟弟最近对音乐很感兴趣，每天放学回家都要练习一个小时钢琴。',
    '弟弟每天练习钢琴。',
    true,
    {
      vi: 'Đáp án: 对 (đúng). Câu nghe 「每天放学回家都要练习一个小时钢琴」 (ngày nào tan học về nhà cũng tập đàn piano một tiếng). Cấu trúc 每天…都 (ngày nào… cũng) xác nhận câu ★ 「弟弟每天练习钢琴」 (em trai tập piano mỗi ngày).',
      en: 'True. The younger brother practises the piano for an hour every day after school (每天…都).',
    },
  ],
];

// 第三部分 – hội thoại hai lượt + câu hỏi
const P3: Array<[Turn[], string, string[], number, CjkExplanation]> = [
  [
    [
      ['M1', '你昨天怎么没来上课？'],
      ['W1', '我感冒了，去医院看病了。'],
    ],
    '女的昨天为什么没来上课？',
    ['感冒了', '去旅游了', '起晚了'],
    0,
    {
      vi: 'Đáp án A. Người nữ trả lời 「我感冒了，去医院看病了」 (wǒ gǎnmào le, qù yīyuàn kàn bìng le – tôi bị cảm, đi bệnh viện khám bệnh). Đó là lý do nghỉ học. B 去旅游了 (đi du lịch) và C 起晚了 (dậy muộn) không được nhắc tới.',
      en: 'A. She missed class because she had a cold and went to see a doctor; travelling (B) and oversleeping (C) are not mentioned.',
    },
  ],
  [
    [
      ['W1', '这个电影几点开始？'],
      ['M1', '七点半。我们七点在电影院门口见吧。'],
    ],
    '他们几点见面？',
    ['七点半', '七点', '八点'],
    1,
    {
      vi: 'Đáp án B. Phim bắt đầu lúc 「七点半」 (7 giờ 30), nhưng người nam hẹn 「我们七点在电影院门口见吧」 (7 giờ mình gặp nhau ở cửa rạp chiếu phim nhé). Câu hỏi hỏi giờ gặp mặt (见面), không phải giờ phim chiếu, nên A 七点半 là bẫy; C 八点 không được nói.',
      en: 'B. The film starts at 7:30, but they agree to meet at the cinema entrance at 7:00; 7:30 (A) is the start time and a trap.',
    },
  ],
  [
    [
      ['M1', '你的新同事怎么样？'],
      ['W1', '她很热情，也很愿意帮助别人。'],
    ],
    '女的觉得新同事怎么样？',
    ['很安静', '很热情', '很聪明'],
    1,
    {
      vi: 'Đáp án B. Người nữ nói 「她很热情，也很愿意帮助别人」 (tā hěn rèqíng – cô ấy rất nhiệt tình, cũng rất sẵn lòng giúp đỡ người khác). A 很安静 (rất trầm lặng) và C 很聪明 (rất thông minh) đều không được nhắc tới.',
      en: 'B. She describes her new colleague as warm (热情) and willing to help others; quiet (A) and clever (C) are not said.',
    },
  ],
  [
    [
      ['W1', '先生，您要喝点儿什么？'],
      ['M1', '一杯咖啡，不要加糖。'],
    ],
    '男的要什么？',
    ['茶', '牛奶', '咖啡'],
    2,
    {
      vi: 'Đáp án C. Người nam gọi 「一杯咖啡，不要加糖」 (yì bēi kāfēi, bú yào jiā táng – một cốc cà phê, không cho đường). Trà (A 茶) và sữa (B 牛奶) không được gọi; chi tiết 不要加糖 chỉ là thông tin phụ.',
      en: 'C. He orders a cup of coffee without sugar; tea (A) and milk (B) are not ordered.',
    },
  ],
  [
    [
      ['M1', '从这儿到你家要多长时间？'],
      ['W1', '坐地铁大概要四十分钟。'],
    ],
    '女的怎么回家？',
    ['开车', '坐地铁', '骑自行车'],
    1,
    {
      vi: 'Đáp án B. Khi được hỏi từ đây về nhà mất bao lâu, người nữ đáp 「坐地铁大概要四十分钟」 (zuò dìtiě dàgài yào sìshí fēnzhōng – đi tàu điện ngầm khoảng 40 phút), cho thấy cô ấy về nhà bằng tàu điện ngầm. Lái xe (A) và đi xe đạp (C) không được nói.',
      en: 'B. She says the trip takes about forty minutes by subway, so that is how she gets home; driving (A) and cycling (C) are not mentioned.',
    },
  ],
  [
    [
      ['W1', '你的生日是几月几号？'],
      ['M1', '十月二十号，就是下个星期六。'],
    ],
    '男的生日是哪天？',
    ['十月二十号', '十月十二号', '十二月二十号'],
    0,
    {
      vi: 'Đáp án A. Người nam nói 「十月二十号，就是下个星期六」 (shí yuè èrshí hào – ngày 20 tháng 10, chính là thứ Bảy tuần sau). B 十月十二号 (12/10) và C 十二月二十号 (20/12) đảo vị trí 十 và 二 để gây nhầm; cần nghe kỹ 十月 + 二十号.',
      en: 'A. His birthday is October 20 (十月二十号); B (October 12) and C (December 20) swap the numbers to confuse you.',
    },
  ],
  [
    [
      ['M1', '你这次去上海是工作还是旅游？'],
      ['W1', '都不是，我去看我奶奶，她身体不太好。'],
    ],
    '女的为什么去上海？',
    ['工作', '旅游', '看奶奶'],
    2,
    {
      vi: 'Đáp án C. Người nam hỏi đi công tác hay du lịch, người nữ đáp 「都不是，我去看我奶奶，她身体不太好」 (đều không phải, tôi đi thăm bà nội, sức khỏe bà không tốt lắm). Cụm 都不是 loại cả A (công việc) lẫn B (du lịch).',
      en: 'C. She says it is neither work nor travel (都不是): she is visiting her grandmother, who is unwell.',
    },
  ],
  [
    [
      ['W1', '图书馆的书什么时候要还？'],
      ['M1', '两个星期以内，最晚下个月三号。'],
    ],
    '书最晚什么时候还？',
    ['这个月三号', '下个月三号', '两个月以后'],
    1,
    {
      vi: 'Đáp án B. Người nam nói 「两个星期以内，最晚下个月三号」 (trong vòng hai tuần, muộn nhất là ngày 3 tháng sau). Câu hỏi hỏi 最晚 (muộn nhất) nên chọn 下个月三号. A 这个月三号 sai tháng; C 两个月以后 (hai tháng sau) nhầm với 两个星期 (hai tuần).',
      en: 'B. Books must be returned within two weeks, at the latest by the 3rd of next month; A has the wrong month and C confuses weeks with months.',
    },
  ],
  [
    [
      ['M1', '你们家谁做饭？'],
      ['W1', '一般是我爸爸，他做的菜比我妈妈做的好吃。'],
    ],
    '女的家一般谁做饭？',
    ['爸爸', '妈妈', '女的自己'],
    0,
    {
      vi: 'Đáp án A. Người nữ đáp 「一般是我爸爸，他做的菜比我妈妈做的好吃」 (thường là bố tôi, món bố nấu ngon hơn món mẹ nấu). 妈妈 (B) chỉ xuất hiện trong phép so sánh với 比; người nữ (C) không nói mình nấu.',
      en: 'A. Usually her father cooks; the mother (B) only appears in the 比 comparison, and the woman herself (C) does not cook.',
    },
  ],
  [
    [
      ['W1', '你的行李箱怎么这么重？'],
      ['M1', '里面都是书，是给学生带的。'],
    ],
    '行李箱里有什么？',
    ['衣服', '水果', '书'],
    2,
    {
      vi: 'Đáp án C. Người nam giải thích 「里面都是书，是给学生带的」 (lǐmiàn dōu shì shū – bên trong toàn là sách, mang cho học sinh). Vì thế vali mới nặng. Quần áo (A 衣服) và hoa quả (B 水果) không được nhắc tới.',
      en: 'C. The suitcase is heavy because it is full of books for his students; clothes (A) and fruit (B) are not mentioned.',
    },
  ],
];

// 第四部分 – hội thoại 4 lượt + câu hỏi
const P4: Array<[Turn[], string, string[], number, CjkExplanation]> = [
  [
    [
      ['W1', '小李，明天的会议改到下午了。'],
      ['M1', '几点？'],
      ['W1', '下午两点，在三楼的会议室。'],
      ['M1', '好的，我知道了。'],
    ],
    '会议在什么时候？',
    ['明天上午', '明天下午', '今天下午'],
    1,
    {
      vi: 'Đáp án B. Người nữ báo 「明天的会议改到下午了」 (cuộc họp ngày mai đổi sang buổi chiều), rồi nói rõ 「下午两点，在三楼的会议室」 (2 giờ chiều, ở phòng họp tầng 3). 改到 (đổi sang) cho biết lịch cũ buổi sáng (A) không còn đúng; C 今天下午 sai ngày.',
      en: 'B. The meeting was moved (改到) to tomorrow afternoon at 2 pm; the original morning slot (A) no longer applies and C has the wrong day.',
    },
  ],
  [
    [
      ['M1', '你周末一般做什么？'],
      ['W1', '以前常常去爬山，最近工作太忙了，只能在家看看书。'],
      ['M1', '那这个周末跟我们一起去游泳吧？'],
      ['W1', '好啊。'],
    ],
    '女的最近周末常做什么？',
    ['爬山', '游泳', '在家看书'],
    2,
    {
      vi: 'Đáp án C. Người nữ nói 「以前常常去爬山，最近工作太忙了，只能在家看看书」 (trước đây hay đi leo núi, dạo này bận việc quá, chỉ có thể ở nhà đọc sách). 以前 (trước đây) loại A 爬山; B 游泳 chỉ là lời rủ của người nam cho cuối tuần này.',
      en: 'C. She used to (以前) go hiking, but recently she is too busy and just reads at home; swimming (B) is only an invitation for this weekend.',
    },
  ],
  [
    [
      ['W1', '你好，我想换一个房间。'],
      ['M1', '您的房间有什么问题吗？'],
      ['W1', '房间旁边就是电梯，晚上太吵了。'],
      ['M1', '好的，我给您换一个安静的。'],
    ],
    '女的为什么要换房间？',
    ['房间太小', '太吵了', '没有空调'],
    1,
    {
      vi: 'Đáp án B. Người nữ giải thích 「房间旁边就是电梯，晚上太吵了」 (ngay cạnh phòng là thang máy, buổi tối ồn quá). Người nam cũng hứa đổi 「一个安静的」 (một phòng yên tĩnh). Phòng nhỏ (A) và không có điều hòa (C) không được nhắc tới.',
      en: 'B. Her room is next to the lift and too noisy at night (太吵了); size (A) and air conditioning (C) are not mentioned.',
    },
  ],
  [
    [
      ['M1', '这双鞋多少钱？'],
      ['W1', '三百块，现在打八折。'],
      ['M1', '那就是二百四。我要了。'],
    ],
    '男的买鞋花了多少钱？',
    ['二百四十块', '三百块', '八十块'],
    0,
    {
      vi: 'Đáp án A. Giá gốc 「三百块」 (300 tệ), 「现在打八折」 (đang bán 80% giá, tức giảm 20%). 300 × 0,8 = 240, và người nam xác nhận 「那就是二百四。我要了」. B 三百块 là giá chưa giảm; C 八十块 là hiểu nhầm 八折 thành số tiền.',
      en: 'A. 打八折 means paying 80% of the price: 300 × 0.8 = 240 yuan; B is the original price and C misreads 八折.',
    },
  ],
  [
    [
      ['W1', '你的汉语说得真好，学了多长时间了？'],
      ['M1', '两年了。我每天都和中国朋友聊天。'],
      ['W1', '怪不得进步这么快。'],
    ],
    '男的是怎么学汉语的？',
    ['在中国上大学', '每天看中文电视', '每天和中国朋友聊天'],
    2,
    {
      vi: 'Đáp án C. Người nam nói 「两年了。我每天都和中国朋友聊天」 (hai năm rồi, ngày nào tôi cũng trò chuyện với bạn Trung Quốc), và người nữ kết luận 「怪不得进步这么快」 (thảo nào tiến bộ nhanh thế). Học đại học ở Trung Quốc (A) hay xem TV tiếng Trung (B) không được nói.',
      en: 'C. He has studied for two years by chatting with Chinese friends every day; studying in China (A) and watching Chinese TV (B) are not mentioned.',
    },
  ],
  [
    [
      ['M1', '喂，你到哪儿了？'],
      ['W1', '我在出租车上，路上车太多了，可能要晚到二十分钟。'],
      ['M1', '没关系，我们先点菜。'],
      ['W1', '好，你们先吃吧。'],
    ],
    '女的现在在哪儿？',
    ['饭馆', '出租车上', '家里'],
    1,
    {
      vi: 'Đáp án B. Người nữ nói 「我在出租车上，路上车太多了」 (tôi đang ở trên taxi, đường đông xe quá), có thể đến muộn 20 phút. A 饭馆 là nơi người nam đang chờ và gọi món (「我们先点菜」), không phải chỗ người nữ đang ở; C 家里 không đúng.',
      en: 'B. She says she is in a taxi stuck in traffic; the restaurant (A) is where the man is waiting, not where she is.',
    },
  ],
  [
    [
      ['W1', '你觉得这两个手机哪个好？'],
      ['M1', '黑色的那个更便宜，可是白色的照相更清楚。'],
      ['W1', '我经常照相，那我买白色的吧。'],
    ],
    '女的为什么买白色的手机？',
    ['照相更清楚', '更便宜', '颜色好看'],
    0,
    {
      vi: 'Đáp án A. Người nam so sánh 「黑色的那个更便宜，可是白色的照相更清楚」 (cái màu đen rẻ hơn, nhưng cái màu trắng chụp ảnh rõ hơn); người nữ chọn máy trắng vì 「我经常照相」 (tôi hay chụp ảnh). B 更便宜 là ưu điểm của máy đen; C (màu đẹp) không được nói.',
      en: 'A. She often takes photos and the white phone takes clearer pictures; being cheaper (B) describes the black one.',
    },
  ],
  [
    [
      ['M1', '明天我们去动物园，你想去吗？'],
      ['W1', '想去，可是听说明天要下雨。'],
      ['M1', '那我们下个星期再去吧。'],
      ['W1', '好的。'],
    ],
    '他们为什么明天不去动物园？',
    ['女的要上班', '动物园不开门', '明天要下雨'],
    2,
    {
      vi: 'Đáp án C. Người nữ nói 「想去，可是听说明天要下雨」 (muốn đi, nhưng nghe nói mai trời sẽ mưa), nên họ hẹn 「下个星期再去吧」 (tuần sau hãy đi). Người nữ không nói phải đi làm (A), và cũng không ai nói sở thú đóng cửa (B).',
      en: 'C. She wants to go but has heard it will rain tomorrow, so they postpone to next week; work (A) and the zoo being closed (B) are not mentioned.',
    },
  ],
  [
    [
      ['W1', '老师，这个字是什么意思？'],
      ['M1', '这是"认识"的"认"，意思是知道、明白。'],
      ['W1', '我知道了，谢谢老师。'],
      ['M1', '不客气，有问题随时问我。'],
    ],
    '他们最可能是什么关系？',
    ['老师和学生', '医生和病人', '丈夫和妻子'],
    0,
    {
      vi: 'Đáp án A. Người nữ gọi 「老师」 (thầy giáo) và hỏi nghĩa một chữ; người nam giảng 「这是"认识"的"认"」 và dặn 「有问题随时问我」 (có thắc mắc cứ hỏi tôi bất cứ lúc nào). Đây là quan hệ thầy – trò, không phải bác sĩ – bệnh nhân (B) hay vợ chồng (C).',
      en: 'A. She calls him 老师 and asks what a character means, and he explains it – teacher and student, not doctor and patient (B) or husband and wife (C).',
    },
  ],
  [
    [
      ['M1', '你搬家了吗？'],
      ['W1', '搬了，新家离公司很近，骑车只要十分钟。'],
      ['M1', '太好了，以后你可以多睡一会儿了。'],
      ['W1', '是啊，以前每天六点就得起床。'],
    ],
    '女的以前每天几点起床？',
    ['五点', '六点', '七点'],
    1,
    {
      vi: 'Đáp án B. Người nữ nói 「以前每天六点就得起床」 (trước đây ngày nào 6 giờ đã phải dậy); 就 nhấn mạnh việc dậy sớm. Giờ nhà mới gần công ty, đạp xe chỉ 10 phút nên có thể ngủ thêm. 五点 (A) và 七点 (C) không được nói tới.',
      en: 'B. She used to have to get up at six (六点就得起床); now her new home is close to work, so she can sleep longer.',
    },
  ],
];

const n = (i: number) => String(i).padStart(2, '0');
const LISTENING: CjkGroup[] = [
  ...P1.map(([turns, q, opts, c, ex], i) =>
    listening(
      `hsk3-01-l${n(i + 1)}`,
      'p1',
      dialog(turns, q),
      explained(mcq(`hsk3-01-l${n(i + 1)}`, q, opts, c, tag('listening.p1')), ex),
    ),
  ),
  ...P2.map(([heard, claim, ok, ex], i) =>
    listening(
      `hsk3-01-l${n(i + 11)}`,
      'p2',
      script(['N', NARR, heard]),
      explained(mcq(`hsk3-01-l${n(i + 11)}`, `★ ${claim}`, ['对', '错'], ok ? 0 : 1, tag('listening.p2')), ex),
    ),
  ),
  ...P3.map(([turns, q, opts, c, ex], i) =>
    listening(
      `hsk3-01-l${n(i + 21)}`,
      'p3',
      dialog(turns, q),
      explained(mcq(`hsk3-01-l${n(i + 21)}`, q, opts, c, tag('listening.p3')), ex),
    ),
  ),
  ...P4.map(([turns, q, opts, c, ex], i) =>
    listening(
      `hsk3-01-l${n(i + 31)}`,
      'p4',
      dialog(turns, q),
      explained(mcq(`hsk3-01-l${n(i + 31)}`, q, opts, c, tag('listening.p4')), ex),
    ),
  ),
];

// --------------------------------------------------------------------------- 阅读
/**
 * Nhóm chọn từ danh sách A–E dùng chung (đề thật: 6 lựa chọn kèm một câu ví dụ, mỗi lựa chọn dùng một lần) – mỗi câu là trắc
 * nghiệm với chính danh sách đó; tiêu đề nhóm ghi ở câu đầu. Phần tử thứ 4 (tuỳ chọn) của một mục thay danh sách riêng cho câu đó
 * khi một từ của danh sách chung cũng điền được vào câu (tránh hai đáp án vì mỗi câu chấm độc lập).
 */
function letterGroup(
  key: string,
  part: string,
  title: string,
  list: readonly string[],
  items: ReadonlyArray<readonly [string, number, CjkExplanation, (readonly string[])?]>,
  start: number,
): CjkGroup {
  return {
    section_code: 'reading',
    group_key: key,
    part: `hsk.reading.${part}`,
    questions: items.map(([stem, c, ex, own], i) =>
      explained(
        mcq(`hsk3-01-r${n(start + i)}`, i === 0 ? `${title}\n${stem}` : stem, own ?? list, c, tag(`reading.${part}`)),
        ex,
      ),
    ),
  };
}

const READING: CjkGroup[] = [
  letterGroup(
    'hsk3-01-r-match1',
    'p1',
    '第一部分（41–45）：选出与下列句子有关系的句子。',
    [
      '别着急，我帮你找找。是不是放在桌子上了？',
      '我也不知道，你问问王老师吧。',
      '当然可以，你想借哪本？',
      '太好了！我们一起去吧。',
      '谢谢你，我已经好多了。',
    ],
    [
      [
        '我的眼镜找不到了，你看见了吗？',
        0,
        {
          vi: 'Đáp án A. Câu 「我的眼镜找不到了，你看见了吗？」 (tôi không tìm thấy kính, bạn có thấy không?) nói về việc tìm đồ, nên khớp với A 「别着急，我帮你找找。是不是放在桌子上了？」 (đừng vội, để tôi tìm giúp, có phải để trên bàn không?). B 「我也不知道」 hợp với câu hỏi về phòng thi (câu 44) hơn.',
          en: 'A. Someone cannot find their glasses, and A offers to help look and suggests the table; B fits the exam-room question (44) better.',
        },
      ],
      [
        '听说你生病了，现在身体怎么样？',
        4,
        {
          vi: 'Đáp án E. Câu 「听说你生病了，现在身体怎么样？」 (nghe nói bạn bị ốm, giờ sức khỏe thế nào?) là lời hỏi thăm, nên đáp lại là E 「谢谢你，我已经好多了」 (cảm ơn bạn, tôi đỡ nhiều rồi). Cụm 好多了 (khá hơn nhiều) trả lời trực tiếp cho 身体怎么样.',
          en: 'E. Asked how they feel after being ill, the natural reply is thanks plus "I am much better now" (好多了).',
        },
      ],
      [
        '我能借你的书看看吗？',
        2,
        {
          vi: 'Đáp án C. Câu 「我能借你的书看看吗？」 (tôi mượn sách của bạn xem được không?) là lời xin phép, khớp với C 「当然可以，你想借哪本？」 (tất nhiên được, bạn muốn mượn cuốn nào?). Động từ 借 (jiè – mượn) xuất hiện ở cả hai câu, và 哪本 chỉ cuốn sách.',
          en: 'C. A request to borrow a book is answered with "of course, which one do you want to borrow?" – both sentences contain 借.',
        },
      ],
      [
        '明天下午的考试在哪个教室？',
        1,
        {
          vi: 'Đáp án B. Câu 「明天下午的考试在哪个教室？」 (bài thi chiều mai ở phòng học nào?) là câu hỏi thông tin, khớp với B 「我也不知道，你问问王老师吧」 (tôi cũng không biết, bạn hỏi thầy Vương xem). Người trả lời không biết nên chỉ người có thể biết là giáo viên.',
          en: 'B. To "which classroom is the exam in?", the reply is "I do not know either, ask Teacher Wang".',
        },
      ],
      [
        '这个周末有一个音乐会，你去吗？',
        3,
        {
          vi: 'Đáp án D. Câu 「这个周末有一个音乐会，你去吗？」 (cuối tuần này có buổi hòa nhạc, bạn đi không?) là lời rủ, khớp với D 「太好了！我们一起去吧」 (hay quá! chúng ta cùng đi nhé). Cụm 一起去 trả lời trực tiếp cho 你去吗.',
          en: 'D. An invitation to a concert is accepted with "great, let us go together" (一起去).',
        },
      ],
    ],
    1,
  ),
  letterGroup(
    'hsk3-01-r-match2',
    'p1',
    '第一部分（46–50）：选出与下列句子有关系的句子。',
    [
      '他每天早上都喝一杯牛奶。',
      '这个问题太简单了，我也会回答。',
      '那家超市的水果又新鲜又便宜。',
      '别担心，她一会儿就回来。',
      '我们坐地铁去吧，比坐出租车快。',
    ],
    [
      [
        '现在是下班时间，路上车很多。',
        4,
        {
          vi: 'Đáp án E. Câu 「现在是下班时间，路上车很多」 (bây giờ là giờ tan tầm, đường rất đông xe) dẫn tới đề nghị E 「我们坐地铁去吧，比坐出租车快」 (mình đi tàu điện ngầm đi, nhanh hơn taxi). Cấu trúc A 比 B + tính từ: tàu điện ngầm nhanh hơn vì không bị tắc đường.',
          en: 'E. It is rush hour with heavy traffic, so the subway is faster than a taxi (比坐出租车快).',
        },
      ],
      [
        '妈妈刚才出去买东西了。',
        3,
        {
          vi: 'Đáp án D. Câu 「妈妈刚才出去买东西了」 (mẹ vừa ra ngoài mua đồ) giải thích vì sao mẹ không có ở nhà, khớp với D 「别担心，她一会儿就回来」 (đừng lo, lát nữa mẹ về ngay). Đại từ 她 trong D chỉ 妈妈; 一会儿就 = một lát là… ngay.',
          en: 'D. Mum has just gone shopping, so "do not worry, she will be back soon" fits; 她 refers to 妈妈.',
        },
      ],
      [
        '我爷爷的身体非常健康。',
        0,
        {
          vi: 'Đáp án A. Câu 「我爷爷的身体非常健康」 (ông nội tôi rất khỏe mạnh) đi với A 「他每天早上都喝一杯牛奶」 (sáng nào ông cũng uống một cốc sữa) – thói quen giải thích vì sao ông khỏe. 他 trong A chỉ 爷爷 (nam giới), còn D dùng 她 (nữ giới).',
          en: 'A. Grandpa is very healthy and drinks a glass of milk every morning; 他 matches 爷爷, while D uses 她.',
        },
      ],
      [
        '我经常去那儿买苹果和香蕉。',
        2,
        {
          vi: 'Đáp án C. Câu 「我经常去那儿买苹果和香蕉」 (tôi hay đến đó mua táo và chuối) nói về hoa quả, khớp với C 「那家超市的水果又新鲜又便宜」 (hoa quả ở siêu thị đó vừa tươi vừa rẻ). 那儿 (chỗ đó) chính là 那家超市; cấu trúc 又…又… = vừa… vừa….',
          en: 'C. The speaker often buys apples and bananas there because that supermarket has fresh, cheap fruit (又…又…).',
        },
      ],
      [
        '老师，我知道答案！',
        1,
        {
          vi: 'Đáp án B. Câu 「老师，我知道答案！」 (thưa thầy, em biết đáp án!) là học sinh xung phong trả lời, khớp với B 「这个问题太简单了，我也会回答」 (câu hỏi này dễ quá, em cũng trả lời được). 答案 (đáp án) và 回答 (trả lời) cùng chủ đề hỏi – đáp.',
          en: 'B. A student who knows the answer matches "this question is too easy, I can answer it too".',
        },
      ],
    ],
    6,
  ),
  letterGroup(
    'hsk3-01-r-words1',
    'p2',
    '第二部分（51–55）：选词填空。',
    ['习惯', '安静', '检查', '一般', '终于'],
    [
      [
        '图书馆里很（　　），大家都在看书。',
        1,
        {
          vi: 'Đáp án B. Sau 很 cần một tính từ: 「图书馆里很安静，大家都在看书」 (thư viện rất yên tĩnh, mọi người đều đang đọc sách). 安静 (ānjìng – yên tĩnh) hợp với cảnh đọc sách. 习惯, 检查 là động từ; 终于 là phó từ; 很一般 (khá tầm thường) không hợp nghĩa.',
          en: 'B. After 很 an adjective is needed, and 安静 "quiet" fits a library where everyone is reading.',
        },
      ],
      [
        '我来中国一年了，已经（　　）这里的生活了。',
        0,
        {
          vi: 'Đáp án A. 「我来中国一年了，已经习惯这里的生活了」 (tôi đến Trung Quốc một năm rồi, đã quen với cuộc sống ở đây). 习惯 (xíguàn – quen với) là động từ mang tân ngữ 这里的生活; 已经…了 diễn tả sự thay đổi đã hoàn thành. Các từ khác không đi với tân ngữ 生活.',
          en: 'A. 习惯 "get used to" takes the object 这里的生活: after a year in China, the speaker is used to life here.',
        },
      ],
      [
        '考试结束以前，你要再（　　）一遍答案。',
        2,
        {
          vi: 'Đáp án C. 「考试结束以前，你要再检查一遍答案」 (trước khi hết giờ thi, bạn nên kiểm tra lại đáp án một lượt). 检查 (jiǎnchá – kiểm tra) là động từ, đứng sau phó từ 再 và trước bổ ngữ số lần 一遍, đi tự nhiên với 答案.',
          en: 'C. 检查 "check" fits between 再 and the frequency complement 一遍: check your answers once more before the exam ends.',
        },
      ],
      [
        '我们等了一个小时，他（　　）来了。',
        4,
        {
          vi: 'Đáp án E. 「我们等了一个小时，他终于来了」 (chúng tôi đợi một tiếng, cuối cùng anh ấy cũng đến). 终于 (zhōngyú – cuối cùng thì) là phó từ đứng trước động từ, dùng khi việc xảy ra sau thời gian chờ đợi lâu – khớp với 等了一个小时.',
          en: 'E. 终于 "finally" goes before the verb and suits something that happens after a long wait (an hour).',
        },
      ],
      [
        '我（　　）晚上十一点睡觉。',
        3,
        {
          vi: 'Đáp án D. 「我一般晚上十一点睡觉」 (tôi thường ngủ lúc 11 giờ đêm). 一般 (yìbān – thường thì) đứng trước trạng ngữ thời gian để nói thói quen. A 刚才 (gāngcái – vừa nãy) chỉ một lúc vừa qua, mâu thuẫn với thói quen 晚上十一点睡觉; E 终于 (cuối cùng) cần sự việc đã xảy ra, thường có 了; 安静, 检查 không hợp.',
          en: 'D. 一般 "usually" before the time phrase describes a habit; 刚才 "just now" (A) refers to one past moment, and 终于 (E) needs a completed event with 了.',
        },
        // Câu 55 dùng danh sách riêng: 习惯 (A chung, đáp án câu 52) cũng điền được (我习惯晚上十一点睡觉) → thay bằng 刚才
        ['刚才', '安静', '检查', '一般', '终于'],
      ],
    ],
    11,
  ),
  letterGroup(
    'hsk3-01-r-words2',
    'p2',
    '第二部分（56–60）：选词填空。',
    ['满意', '附近', '打扫', '认为', '简单'],
    [
      [
        '学校（　　）有一个很大的超市。',
        1,
        {
          vi: 'Đáp án B. 「学校附近有一个很大的超市」 (gần trường có một siêu thị rất lớn). 附近 (fùjìn – gần đó, lân cận) đứng sau danh từ nơi chốn 学校 tạo thành cụm chỉ vị trí, làm chủ ngữ cho câu tồn tại với 有. Các từ còn lại không ghép với 学校 để chỉ vị trí.',
          en: 'B. 附近 "nearby" after 学校 forms a location phrase for the existential 有: there is a big supermarket near the school.',
        },
      ],
      [
        '这道题很（　　），你一定会做。',
        4,
        {
          vi: 'Đáp án E. 「这道题很简单，你一定会做」 (bài này rất dễ, bạn chắc chắn làm được). Sau 很 cần tính từ, và vế sau 「你一定会做」 cho thấy bài dễ: 简单 (jiǎndān – đơn giản). 满意 cũng là tính từ nhưng chỉ cảm xúc của người, không tả một bài tập.',
          en: 'E. After 很 an adjective is needed; 简单 "easy" fits because the second clause says you can surely solve it.',
        },
      ],
      [
        '周末我要把房间（　　）干净。',
        2,
        {
          vi: 'Đáp án C. 「周末我要把房间打扫干净」 (cuối tuần tôi sẽ dọn phòng cho sạch). Câu chữ 把: chủ ngữ + 把 + tân ngữ 房间 + động từ + bổ ngữ kết quả; 打扫 (dǎsǎo – quét dọn) là động từ, 干净 (sạch) là kết quả của việc dọn.',
          en: 'C. In the 把 pattern (把 + object + verb + result), 打扫 "clean" plus the result 干净 means tidy the room up.',
        },
      ],
      [
        '你对这次考试的成绩（　　）吗？',
        0,
        {
          vi: 'Đáp án A. 「你对这次考试的成绩满意吗？」 (bạn có hài lòng với kết quả lần thi này không?). Mẫu 对 + đối tượng + 满意 (mǎnyì – hài lòng với…) rất hay gặp ở HSK 3. 认为 cần một mệnh đề phía sau nên không đứng ngay trước 吗.',
          en: 'A. The pattern 对 + something + 满意 means "satisfied with": are you satisfied with your exam results?',
        },
      ],
      [
        '我（　　）他说的话很有道理。',
        3,
        {
          vi: 'Đáp án D. 「我认为他说的话很有道理」 (tôi cho rằng lời anh ấy nói rất có lý). 认为 (rènwéi – cho rằng) là động từ mang cả một mệnh đề làm tân ngữ (他说的话很有道理) để nêu ý kiến. 满意 không mang mệnh đề như vậy.',
          en: 'D. 认为 "think, consider" takes a whole clause as its object to state an opinion.',
        },
      ],
    ],
    16,
  ),
];

// 第三部分 – đoạn ngắn + câu hỏi ★ (mỗi đoạn một nhóm)
const P3R: Array<[string, string, string[], number, CjkExplanation]> = [
  [
    '我叫李明，是一名大学生。我家在北京，大学在上海。每年放假的时候我都坐火车回家。',
    '李明的大学在哪儿？',
    ['北京', '上海', '天津'],
    1,
    {
      vi: 'Đáp án B. Đoạn văn viết 「我家在北京，大学在上海」 (nhà tôi ở Bắc Kinh, trường đại học ở Thượng Hải). Câu hỏi hỏi trường đại học nên chọn 上海. A 北京 là nơi nhà của Lý Minh – bẫy thường gặp; C 天津 không xuất hiện trong bài.',
      en: 'B. Li Ming is from Beijing, but his university is in Shanghai; Beijing (A) is his home town and Tianjin (C) is not mentioned.',
    },
  ],
  [
    '今天早上我起晚了，没吃早饭就去上班了。到了公司，我才发现忘带手机了。',
    '他今天早上：',
    ['忘带手机了', '吃了早饭', '起得很早'],
    0,
    {
      vi: 'Đáp án A. Đoạn văn: 「到了公司，我才发现忘带手机了」 (đến công ty tôi mới phát hiện quên mang điện thoại). B sai vì 「没吃早饭就去上班了」 (chưa ăn sáng đã đi làm); C sai vì 「今天早上我起晚了」 (sáng nay tôi dậy muộn).',
      en: 'A. He realised at the office that he had forgotten his phone; he skipped breakfast (not B) and got up late (not C).',
    },
  ],
  [
    '这个房子虽然不大，但是很干净，离地铁站也很近，我很喜欢。',
    '这个房子怎么样？',
    ['很大', '离地铁站很远', '很干净'],
    2,
    {
      vi: 'Đáp án C. Đoạn văn: 「这个房子虽然不大，但是很干净，离地铁站也很近」 (căn nhà này tuy không lớn nhưng rất sạch, cũng gần ga tàu điện ngầm). Cấu trúc 虽然…但是… (tuy… nhưng…). A 很大 trái với 不大; B 离地铁站很远 trái với 很近.',
      en: 'C. The flat is not big but very clean (虽然…但是…) and close to the subway, so A and B contradict the text.',
    },
  ],
  [
    '弟弟喜欢踢足球，每个星期六下午都和同学们去学校踢球，他踢得越来越好了。',
    '弟弟星期六下午常常做什么？',
    ['踢足球', '打篮球', '游泳'],
    0,
    {
      vi: 'Đáp án A. Đoạn văn: 「弟弟喜欢踢足球，每个星期六下午都和同学们去学校踢球」 (em trai thích đá bóng, chiều thứ Bảy nào cũng cùng các bạn đến trường đá bóng). 踢球 là cách nói tắt của 踢足球. Bóng rổ (B 打篮球) và bơi (C 游泳) không được nhắc tới.',
      en: 'A. Every Saturday afternoon the brother plays football (踢球) at school with classmates; basketball (B) and swimming (C) are not mentioned.',
    },
  ],
  [
    '最近天气变化很大，早上冷，中午热，很多人感冒了。大家要注意多穿衣服。',
    '这段话主要是说：',
    ['中午很冷', '要注意天气变化，多穿衣服', '不要穿太多衣服'],
    1,
    {
      vi: 'Đáp án B. Đoạn văn nói thời tiết thay đổi nhiều, 「早上冷，中午热」 (sáng lạnh, trưa nóng), nhiều người bị cảm, và kết luận 「大家要注意多穿衣服」 (mọi người phải chú ý mặc thêm áo). A sai vì buổi trưa nóng; C ngược với lời khuyên 多穿衣服.',
      en: 'B. The weather changes a lot and many people catch colds, so everyone should wear more clothes; noon is hot (not A) and C contradicts the advice.',
    },
  ],
  [
    '我和我丈夫都喜欢旅游。结婚以后，我们去过很多地方，最喜欢的是云南，那里的风景非常漂亮。',
    '他们最喜欢哪儿？',
    ['北京', '上海', '云南'],
    2,
    {
      vi: 'Đáp án C. Đoạn văn: 「我们去过很多地方，最喜欢的是云南，那里的风景非常漂亮」 (chúng tôi đã đi nhiều nơi, thích nhất là Vân Nam, phong cảnh ở đó rất đẹp). Cụm 最喜欢的是 + địa danh trả lời trực tiếp câu hỏi. Bắc Kinh (A) và Thượng Hải (B) không được nhắc tới.',
      en: 'C. Of all the places the couple has visited, they like Yunnan best for its beautiful scenery; A and B are not mentioned.',
    },
  ],
  [
    '小张刚来公司的时候，不认识人，也不太会做事。半年过去了，他已经是一个很不错的同事了，大家都愿意和他一起工作。',
    '现在小张：',
    ['还不认识同事', '工作做得不错', '想换工作'],
    1,
    {
      vi: 'Đáp án B. Đoạn văn: 「半年过去了，他已经是一个很不错的同事了，大家都愿意和他一起工作」 (nửa năm trôi qua, anh ấy đã là một đồng nghiệp rất tốt, ai cũng muốn làm cùng). A chỉ đúng lúc mới đến (刚来…的时候); C (muốn đổi việc) không được nhắc tới.',
      en: 'B. After six months Xiao Zhang has become a good colleague everyone likes working with; not knowing anyone (A) was only true when he first arrived.',
    },
  ],
  [
    '这家咖啡店的咖啡不太好喝，可是环境很好，很安静，所以很多学生喜欢来这儿学习。',
    '学生为什么喜欢这家咖啡店？',
    ['咖啡很好喝', '很便宜', '很安静'],
    2,
    {
      vi: 'Đáp án C. Đoạn văn: 「咖啡不太好喝，可是环境很好，很安静，所以很多学生喜欢来这儿学习」 (cà phê không ngon lắm, nhưng không gian tốt, rất yên tĩnh, nên nhiều sinh viên thích đến đây học). 所以 nối lý do 很安静 với kết quả. A trái với 不太好喝; B (rẻ) không được nhắc tới.',
      en: 'C. The coffee is not good, but the place is quiet, so (所以) students like to study there; A contradicts the text and price (B) is not mentioned.',
    },
  ],
  [
    '妈妈说，吃饭的时候不要看手机，应该一边吃饭一边跟家里人聊聊天。',
    '妈妈希望大家吃饭的时候：',
    ['跟家里人聊天', '看手机', '吃得快一点儿'],
    0,
    {
      vi: 'Đáp án A. Mẹ nói 「吃饭的时候不要看手机，应该一边吃饭一边跟家里人聊聊天」 (khi ăn đừng xem điện thoại, nên vừa ăn vừa trò chuyện với người nhà). Cấu trúc 一边…一边… (vừa… vừa…). B 看手机 bị 不要 phủ định; C (ăn nhanh) không được nói.',
      en: 'A. Mum says not to look at phones while eating but to chat with the family (一边…一边…); B is forbidden and C is not mentioned.',
    },
  ],
  [
    '我的邻居是一位八十岁的老人，她每天早上都去公园锻炼身体，所以看起来比别人年轻。',
    '关于邻居，可以知道：',
    ['今年七十岁', '身体不好', '每天去公园锻炼'],
    2,
    {
      vi: 'Đáp án C. Đoạn văn: 「她每天早上都去公园锻炼身体，所以看起来比别人年轻」 (sáng nào bà cũng ra công viên tập thể dục, nên trông trẻ hơn người khác). A sai vì bà 「八十岁」 (80 tuổi), không phải 70; B trái với việc tập luyện đều và trông trẻ.',
      en: 'C. The 80-year-old neighbour exercises in the park every morning; she is 80, not 70 (A), and looks young rather than unhealthy (B).',
    },
  ],
];
READING.push(
  ...P3R.map(([body, q, opts, c, ex], i): CjkGroup => ({
    section_code: 'reading',
    group_key: `hsk3-01-r-text${n(i + 1)}`,
    part: 'hsk.reading.p3',
    passage: { kind: 'reading_passage', title: null, body },
    questions: [explained(mcq(`hsk3-01-r${n(i + 21)}`, `★ ${q}`, opts, c, tag('reading.p3')), ex)],
  })),
);

// --------------------------------------------------------------------------- 书写
const single = (q: CjkQuestion, part: string): CjkGroup => ({
  section_code: 'writing',
  group_key: q.key,
  part: `hsk.writing.${part}`,
  questions: [q],
});
const ORDER_STEM = '完成句子：把词语排成一个句子。';
const WRITING: CjkGroup[] = [
  single(
    explained(
      ordering('hsk3-01-w01', ORDER_STEM, ['我', '已经', '把作业', '写完了'], [2, 0, 3, 1], tag('writing.p1')),
      {
        vi: 'Đáp án: 「我已经把作业写完了。」 (Wǒ yǐjīng bǎ zuòyè xiě wán le – Tôi đã làm xong bài tập rồi.) Câu chữ 把: chủ ngữ 我 + phó từ 已经 + 把 + tân ngữ 作业 + động từ 写 + bổ ngữ kết quả 完 + 了. Phó từ 已经 phải đứng TRƯỚC 把, không chen giữa 把 và động từ.',
        en: 'Wǒ yǐjīng bǎ zuòyè xiě wán le. 把 sentence: subject + adverb 已经 + 把 + object + verb + result complement 完 + 了; the adverb comes before 把.',
      },
    ),
    'p1',
  ),
  single(
    explained(
      ordering('hsk3-01-w02', ORDER_STEM, ['我的自行车', '被', '弟弟', '骑走了'], [1, 3, 0, 2], tag('writing.p1')),
      {
        vi: 'Đáp án: 「我的自行车被弟弟骑走了。」 (Wǒ de zìxíngchē bèi dìdi qí zǒu le – Xe đạp của tôi bị em trai đạp đi mất rồi.) Câu bị động chữ 被: đối tượng chịu tác động 我的自行车 + 被 + người thực hiện 弟弟 + động từ 骑 + bổ ngữ 走 + 了. Người thực hiện luôn đứng ngay sau 被.',
        en: 'Wǒ de zìxíngchē bèi dìdi qí zǒu le. Passive 被: receiver + 被 + agent + verb + complement 走 + 了 – my bike was ridden off by my brother.',
      },
    ),
    'p1',
  ),
  single(
    explained(
      ordering('hsk3-01-w03', ORDER_STEM, ['我', '最', '喜欢', '那个蓝色的'], [2, 3, 0, 1], tag('writing.p1')),
      {
        vi: 'Đáp án: 「我最喜欢那个蓝色的。」 (Wǒ zuì xǐhuan nà ge lánsè de – Tôi thích nhất cái màu xanh kia.) Chủ ngữ 我 + phó từ mức độ 最 + động từ 喜欢 + tân ngữ 那个蓝色的. 最 luôn đứng trước động từ/tính từ; cụm chữ 的 (蓝色的 = cái màu xanh) làm tân ngữ, danh từ chính được lược bỏ.',
        en: 'Wǒ zuì xǐhuan nà ge lánsè de. Subject + 最 + verb + object; 最 precedes the verb, and 那个蓝色的 is a 的-phrase used as the object.',
      },
    ),
    'p1',
  ),
  single(
    explained(ordering('hsk3-01-w04', ORDER_STEM, ['外面', '一直', '下着', '雨'], [3, 1, 0, 2], tag('writing.p1')), {
      vi: 'Đáp án: 「外面一直下着雨。」 (Wàimiàn yìzhí xià zhe yǔ – Bên ngoài trời cứ mưa mãi.) Câu tồn hiện: từ chỉ nơi chốn 外面 + phó từ 一直 + động từ 下 + trợ từ 着 (trạng thái kéo dài) + danh từ 雨. Phó từ 一直 (liên tục) đứng trước động từ, còn 雨 đứng sau 下着.',
      en: 'Wàimiàn yìzhí xià zhe yǔ. Place word + adverb 一直 + verb + 着 (continuing state) + noun: it has been raining outside the whole time.',
    }),
    'p1',
  ),
  single(
    explained(ordering('hsk3-01-w05', ORDER_STEM, ['每个', '同学', '都', '很热情'], [3, 2, 1, 0], tag('writing.p1')), {
      vi: 'Đáp án: 「每个同学都很热情。」 (Měi ge tóngxué dōu hěn rèqíng – Bạn học nào cũng rất nhiệt tình.) Cấu trúc 每 + lượng từ + danh từ + 都 + vị ngữ: 每个同学 làm chủ ngữ, phó từ 都 đi kèm 每 và đứng trước vị ngữ tính từ 很热情.',
      en: 'Měi ge tóngxué dōu hěn rèqíng. Pattern 每 + measure word + noun + 都 + predicate: every classmate is very warm.',
    }),
    'p1',
  ),
  single(
    explained(hanzi('hsk3-01-w06', '看拼音写汉字：没（　）系，别难过。', '关', 'guān', tag('writing.p2')), {
      vi: 'Đáp án: 关 (guān, thanh 1). 没关系 (méi guānxi) nghĩa là "không sao, không có gì"; 关 còn nghĩa là "đóng" (关门 – đóng cửa) và "liên quan". Chữ gồm hai nét chấm 丷 ở trên và chữ 天 ở dưới; đừng nhầm với 美 (měi – đẹp) có phần đầu tương tự.',
      en: 'Answer: 关 (guān, 1st tone), as in 没关系 "it does not matter"; it is written as two dots 丷 over 天.',
    }),
    'p2',
  ),
  single(
    explained(hanzi('hsk3-01-w07', '看拼音写汉字：我（　）天坐公共汽车去学校。', '每', 'měi', tag('writing.p2')), {
      vi: 'Đáp án: 每 (měi, thanh 3) – "mỗi", 每天 = mỗi ngày. Chữ có một nét phẩy và một nét ngang ngắn ở trên, phần dưới là 母 (mǔ – mẹ). Dễ nhầm với 母 (thiếu phần trên) và 海 (hǎi – biển, có thêm bộ 氵 bên trái).',
      en: 'Answer: 每 (měi, 3rd tone) "every", as in 每天; it is 母 with two strokes on top – compare 海 (hǎi) with the water radical.',
    }),
    'p2',
  ),
  single(
    explained(
      hanzi('hsk3-01-w08', '看拼音写汉字：这件衣服太（　）了，有便宜一点儿的吗？', '贵', 'guì', tag('writing.p2')),
      {
        vi: 'Đáp án: 贵 (guì, thanh 4) – "đắt", 太贵了 = đắt quá; trái nghĩa là 便宜 (piányi – rẻ). Chữ có bộ 贝 (bèi – vỏ sò, xưa dùng làm tiền) ở dưới nên liên quan đến tiền bạc. Đừng nhầm với 员 (yuán) cũng có 贝 ở dưới nhưng phía trên là 口.',
        en: 'Answer: 贵 (guì, 4th tone) "expensive", the opposite of 便宜; the 贝 "shell/money" component at the bottom hints at price.',
      },
    ),
    'p2',
  ),
  single(
    explained(hanzi('hsk3-01-w09', '看拼音写汉字：他是我最好的朋（　）。', '友', 'yǒu', tag('writing.p2')), {
      vi: 'Đáp án: 友 (yǒu, thanh 3) – "bạn", 朋友 (péngyou) = bạn bè; trong từ 朋友 chữ 友 đọc thanh nhẹ. Chữ gồm nét ngang và nét phẩy ở trên, chữ 又 (yòu) ở dưới. Dễ nhầm với 有 (yǒu – có) đồng âm và 反 (fǎn – ngược) có hình gần giống.',
      en: 'Answer: 友 (yǒu, 3rd tone; neutral tone in 朋友 péngyou) "friend"; do not confuse it with the homophone 有 "to have".',
    }),
    'p2',
  ),
  single(
    explained(hanzi('hsk3-01-w10', '看拼音写汉字：你（　）在在做什么？', '现', 'xiàn', tag('writing.p2')), {
      vi: 'Đáp án: 现 (xiàn, thanh 4) – 现在 (xiànzài) = bây giờ; câu 「你现在在做什么？」 = bây giờ bạn đang làm gì? (chữ 在 thứ hai chỉ hành động đang diễn ra). Chữ gồm bộ 王 (玉 – ngọc) bên trái và 见 (jiàn – thấy) bên phải gợi âm; dễ nhầm với 见.',
      en: 'Answer: 现 (xiàn, 4th tone), as in 现在 "now"; it combines 王 (jade) with 见 "see", which also hints at the sound.',
    }),
    'p2',
  ),
];

export const HSK3_01_GROUPS: readonly CjkGroup[] = [...LISTENING, ...READING, ...WRITING];
