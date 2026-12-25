import type { HskkItemSource, HskkTestSource } from './types.js';

/**
 * D8 – HSKK Sơ cấp (初级) – đề 01 tự biên soạn, 27 câu: 听后重复 1–15 · 听后回答 16–25 · 回答问题 26–27.
 * Từ vựng ≈ HSK 1–2, câu ngắn đời thường; tên người hư cấu. Pinyin ghi thanh gốc theo từ điển (一 yī, 不 bù, không ghi biến
 * điệu – phần giải thích nhắc cách đọc biến điệu khi cần); không dùng 儿化 để pinyin khớp từng chữ.
 */

const L = 'hskk_beginner' as const;
const key = (n: number) => `hskk-b01-q${String(n).padStart(2, '0')}`;

/** 听后重复: model_answer = listen_text */
const repeat = (n: number, topic: string, text: string, pinyin: string, vi: string, en: string): HskkItemSource => ({
  key: key(n),
  level: L,
  part: 'repeat',
  question_number: n,
  topic,
  listen_text: text,
  listen_pinyin: pinyin,
  model_answer: text,
  model_answer_pinyin: pinyin,
  explanation: { vi, en },
});

/** 听后回答: câu hỏi nghe + câu trả lời mẫu một câu */
const listenAnswer = (n: number, topic: string, q: readonly [string, string], a: readonly [string, string], vi: string, en: string): HskkItemSource => ({
  key: key(n),
  level: L,
  part: 'listen_answer',
  question_number: n,
  topic,
  listen_text: q[0],
  listen_pinyin: q[1],
  model_answer: a[0],
  model_answer_pinyin: a[1],
  explanation: { vi, en },
});

/** 回答问题: câu hỏi hiện trên màn hình + bài mẫu ~1,5 phút */
const answerQuestion = (n: number, topic: string, q: readonly [string, string], a: readonly [string, string], vi: string, en: string): HskkItemSource => ({
  key: key(n),
  level: L,
  part: 'answer_question',
  question_number: n,
  topic,
  question_text: q[0],
  question_pinyin: q[1],
  model_answer: a[0],
  model_answer_pinyin: a[1],
  explanation: { vi, en },
});

export const HSKK_BEGINNER_01: HskkTestSource = {
  code: 'hskk-beginner-01',
  level: L,
  title: { vi: 'HSKK Sơ cấp – Đề 01', en: 'HSKK Beginner – Test 01' },
  items: [
    // 听后重复 1–15
    repeat(1, 'self-introduction', '我是越南人。', 'Wǒ shì Yuènán rén.', 'Câu giới thiệu với 是. Chú ý 是 shì uốn lưỡi (không đọc thành "xư"), 越南 Yuènán là thanh 4 + thanh 2; nói liền 越南人 như một từ.', 'Retroflex sh in 是 shì; 越南 Yuènán is 4th + 2nd tone.'),
    repeat(2, 'family', '我家有四口人。', 'Wǒ jiā yǒu sì kǒu rén.', 'Câu 有 nói số người trong nhà với lượng từ 口 kǒu (thanh 3) – người Việt hay bỏ mất 口. 四 sì (s đầu lưỡi, thanh 4) khác 十 shí.', 'Keep the measure word 口 kǒu; 四 sì (flat s) is not 十 shí.'),
    repeat(3, 'location', '他的书在桌子上。', 'Tā de shū zài zhuōzi shàng.', 'Câu 在 chỉ vị trí: vật + 在 + nơi chốn + 上 (không nói 在上桌子 theo kiểu "ở trên bàn"). 书 shū và 桌 zhuō uốn lưỡi, 子 đọc nhẹ.', 'Location: thing + 在 + place + 上; retroflex shū and zhuō, neutral 子.'),
    repeat(4, 'weather', '今天天气很好。', 'Jīntiān tiānqì hěn hǎo.', 'Câu tính từ dùng 很, không thêm 是. 很好 là hai thanh 3 liền nhau – khi nói, 很 đọc gần thanh 2 (hén hǎo); 天气 tiānqì: thanh 1 + thanh 4.', 'Adjective predicate with 很 (no 是); say 很好 as hén hǎo (third-tone sandhi).'),
    repeat(5, 'shopping', '我昨天去商店了。', 'Wǒ zuótiān qù shāngdiàn le.', 'Từ thời gian 昨天 đứng TRƯỚC động từ (khác tiếng Việt "hôm qua tôi đi…" đặt cuối). 了 cuối câu đọc nhẹ; 商店 shāngdiàn: âm cuối -ng rồi -n.', 'Time word before the verb; light final 了; shāngdiàn ends in -ng then -n.'),
    repeat(6, 'food-drink', '你想喝茶吗？', 'Nǐ xiǎng hē chá ma?', 'Câu hỏi 吗 với 想 "muốn". Thanh 3 – 1 – 2 ở 想喝茶 (xiǎng hē chá); 茶 chá uốn lưỡi, bật hơi; 吗 đọc nhẹ, không lên giọng như tiếng Việt.', 'A 吗 question with 想; tones 3-1-2 on 想喝茶, light 吗.'),
    repeat(7, 'shopping', '我要买两个苹果。', 'Wǒ yào mǎi liǎng gè píngguǒ.', '要 + động từ chỉ ý định; trước lượng từ dùng 两 liǎng, không nói 二个. 买 mǎi thanh 3 (≠ 卖 mài thanh 4); 苹果 píngguǒ: thanh 2 + thanh 3.', '要 + verb; 两个 not 二个; 买 mǎi (3rd) vs 卖 mài (4th).'),
    repeat(8, 'school', '明天上午我们有课。', 'Míngtiān shàngwǔ wǒmen yǒu kè.', 'Thời gian 明天上午 đặt đầu câu, trước động từ 有. 上午 shàngwǔ: thanh 4 + thanh 3; 课 kè là âm k bật hơi, không đọc thành "kh" tiếng Việt.', 'Time phrase first; aspirated k in 课 kè, not a Vietnamese "kh".'),
    repeat(9, 'belongings', '你的手机呢？', 'Nǐ de shǒujī ne?', 'Câu hỏi tỉnh lược 呢 = "…đâu rồi?". 手机 shǒujī: thanh 3 + thanh 1, sh uốn lưỡi; 呢 ne đọc nhẹ và ngắn.', 'Elliptical 呢 question "where is…?"; shǒujī is 3rd + 1st tone.'),
    repeat(10, 'work', '妈妈在饭店工作。', 'Māma zài fàndiàn gōngzuò.', '在 + nơi làm việc đứng trước động từ 工作 (tiếng Việt nói "làm việc ở nhà hàng"). 饭店 fàndiàn là hai thanh 4; zuò không bật hơi.', '在 + place comes before 工作; fàndiàn is two 4th tones.'),
    repeat(11, 'daily-routine', '我每天七点起床。', 'Wǒ měitiān qī diǎn qǐchuáng.', 'Cụm thời gian 每天七点 đứng trước 起床. Phân biệt 七 qī (thanh 1) với 起 qǐ (thanh 3); 床 chuáng uốn lưỡi, có âm cuối -ng.', 'Time before the verb; qī (1st) vs qǐ (3rd); retroflex chuáng.'),
    repeat(12, 'food', '这个菜太好吃了。', 'Zhège cài tài hǎochī le.', 'Mẫu cảm thán 太…了 "…quá". 菜 cài là âm "ts" bật hơi, đừng đọc thành "chài"; 好吃 hǎochī: thanh 3 + thanh 1; 个 trong 这个 đọc nhẹ.', '太…了 exclamation; c in 菜 cài is an aspirated ts, not ch.'),
    repeat(13, 'leisure', '我们一起去看电影吧。', 'Wǒmen yīqǐ qù kàn diànyǐng ba.', 'Rủ rê với 一起…吧. Khi nói, 一 trước thanh 3 đọc thanh 4 (yìqǐ); 电影 diànyǐng: âm cuối -n rồi -ng; 吧 nhẹ, hạ giọng.', '一起…吧 suggestion; 一 before a 3rd tone is said yì; diànyǐng has -n then -ng.'),
    repeat(14, 'directions', '医院离学校不远。', 'Yīyuàn lí xuéxiào bù yuǎn.', '离 "cách" + nơi chốn + 远/近. 不 trước thanh 3 giữ thanh 4 (bù yuǎn); ü trong yuàn, xué, yuǎn phải tròn môi; 离 lí khác 里 lǐ.', '离 + place + 远; rounded ü in yuàn, xué, yuǎn.'),
    repeat(15, 'study', '我已经学了一年汉语。', 'Wǒ yǐjīng xuéle yī nián Hànyǔ.', 'Thời lượng 一年 đứng giữa 学了 và tân ngữ 汉语. 已经 yǐjīng: thanh 3 + thanh 1; khi nói 一年 đọc yì nián; 汉语 Hànyǔ: thanh 4 + thanh 3.', 'Duration sits between 学了 and the object; 一年 is said yì nián.'),

    // 听后回答 16–25
    listenAnswer(
      16,
      'self-introduction',
      ['你叫什么名字？', 'Nǐ jiào shénme míngzi?'],
      ['我叫安娜，很高兴认识你。', 'Wǒ jiào Ānnà, hěn gāoxìng rènshi nǐ.'],
      'Nghe câu hỏi tên. Trả lời trọn câu bằng 我叫… rồi thêm một câu xã giao cho tự nhiên. Lỗi hay gặp: thêm 是 sau 叫 (我叫是… – sai) hoặc trả lời chỉ một từ. Cụm hữu ích: 我叫… (wǒ jiào…), 很高兴认识你 (rất vui được biết bạn), 你可以叫我… (bạn có thể gọi tôi là…).',
      'Answer with 我叫… plus a polite phrase such as 很高兴认识你; never add 是 after 叫.',
    ),
    listenAnswer(
      17,
      'transport',
      ['你每天怎么去学校？', 'Nǐ měitiān zěnme qù xuéxiào?'],
      ['我每天坐公共汽车去学校。', 'Wǒ měitiān zuò gōnggòng qìchē qù xuéxiào.'],
      'Câu hỏi 怎么 về phương tiện. Trật tự trả lời: chủ ngữ + thời gian + 坐/骑 + phương tiện + 去 + nơi chốn. Người Việt hay đặt phương tiện ở cuối ("đi học bằng xe buýt") hoặc quên 去. Cụm hữu ích: 坐公共汽车, 坐地铁, 骑自行车, 走路去.',
      'Means of transport goes before 去 + place: 坐公共汽车去学校; do not put it at the end.',
    ),
    listenAnswer(
      18,
      'food',
      ['你喜欢吃什么水果？', 'Nǐ xǐhuan chī shénme shuǐguǒ?'],
      ['我喜欢吃西瓜，因为西瓜很甜。', 'Wǒ xǐhuan chī xīguā, yīnwèi xīguā hěn tián.'],
      'Hỏi sở thích bằng 什么 + danh từ: thay 什么水果 bằng tên quả cụ thể và thêm lý do với 因为. Lỗi: thêm 吗 vào câu đã có 什么; đọc 水果 shuǐguǒ thiếu uốn lưỡi. Cụm hữu ích: 我最喜欢…, 因为…很甜/很好吃, 我不太喜欢….',
      'Replace 什么水果 with a fruit and add a reason with 因为; no 吗 in a 什么 question.',
    ),
    listenAnswer(
      19,
      'time',
      ['现在几点了？', 'Xiànzài jǐ diǎn le?'],
      ['现在是下午三点半。', 'Xiànzài shì xiàwǔ sān diǎn bàn.'],
      'Hỏi giờ. Buổi (上午/下午/晚上) đứng TRƯỚC giờ, ngược tiếng Việt "ba giờ rưỡi chiều". Lỗi: nói 二点 thay vì 两点, quên 半 khi muốn nói "rưỡi". Cụm hữu ích: …点半, …点一刻, 差五分…点 (… giờ kém năm).',
      'Say the part of the day before the hour (下午三点半); use 两点, not 二点.',
    ),
    listenAnswer(
      20,
      'family',
      ['你有哥哥或者姐姐吗？', 'Nǐ yǒu gēge huòzhě jiějie ma?'],
      ['我没有哥哥，但是有一个姐姐。', 'Wǒ méiyǒu gēge, dànshì yǒu yī gè jiějie.'],
      'Câu hỏi có/không với 或者…吗: nói rõ có ai, không có ai. Phủ định của 有 luôn là 没有 (不有 – sai); nhớ lượng từ 个 trước 姐姐. Cụm hữu ích: 我有一个…, 我没有…, 但是…, 我是独生女/独生子 (tôi là con một).',
      'Negate 有 with 没有, never 不有; keep 个 before 姐姐.',
    ),
    listenAnswer(
      21,
      'hobbies',
      ['你周末常常做什么？', 'Nǐ zhōumò chángcháng zuò shénme?'],
      ['周末我常常和朋友去打篮球。', 'Zhōumò wǒ chángcháng hé péngyou qù dǎ lánqiú.'],
      'Hỏi hoạt động cuối tuần. Trật tự: thời gian + chủ ngữ + 常常 + 和 ai + hoạt động; 和朋友 đứng trước động từ, không đặt cuối câu như "đi chơi bóng rổ với bạn". Cụm hữu ích: 打篮球, 踢足球, 在家休息, 有时候….',
      '和 + person comes before the verb; 常常 sits right after the subject.',
    ),
    listenAnswer(
      22,
      'dates',
      ['你的生日是几月几号？', 'Nǐ de shēngrì shì jǐ yuè jǐ hào?'],
      ['我的生日是十月八号。', 'Wǒ de shēngrì shì shí yuè bā hào.'],
      'Hỏi ngày sinh. Tiếng Trung nói THÁNG trước NGÀY (十月八号), ngược tiếng Việt "ngày 8 tháng 10". Lỗi: nói 八号十月; nhầm 十 shí với 四 sì. Cụm hữu ích: 我的生日是…月…号, 我是…年出生的.',
      'Month before day: 十月八号; keep 十 shí and 四 sì apart.',
    ),
    listenAnswer(
      23,
      'meals',
      ['你今天早上吃了什么？', 'Nǐ jīntiān zǎoshang chīle shénme?'],
      ['我今天早上吃了一个鸡蛋，还喝了一杯牛奶。', 'Wǒ jīntiān zǎoshang chīle yī gè jīdàn, hái hēle yī bēi niúnǎi.'],
      'Hỏi việc đã làm với 了: giữ 了 sau động từ và dùng số + lượng từ (一个鸡蛋, 一杯牛奶). Lỗi: bỏ lượng từ (一鸡蛋); phủ định bằng 不 thay vì 没 (我今天没吃早饭). Cụm hữu ích: 吃了…, 还喝了…, 我没吃早饭.',
      'Keep 了 after the verb and use number + measure word; negate with 没.',
    ),
    listenAnswer(
      24,
      'study',
      ['你觉得汉语难吗？', 'Nǐ juéde Hànyǔ nán ma?'],
      ['我觉得说汉语不太难，写汉字比较难。', 'Wǒ juéde shuō Hànyǔ bù tài nán, xiě Hànzì bǐjiào nán.'],
      'Hỏi ý kiến với 觉得…吗. Mở đầu bằng 我觉得… và so sánh hai mặt bằng 不太…, 比较…. Lỗi: thêm 是 trước tính từ (汉语是难 – sai); đọc 难 nán (thanh 2) thành thanh 4 như "nạn". Cụm hữu ích: 我觉得…, 不太难, 比较难, 有点….',
      'Start with 我觉得…, contrast with 不太… / 比较…; no 是 before adjectives.',
    ),
    listenAnswer(
      25,
      'directions',
      ['你住的地方离这里远吗？', 'Nǐ zhù de dìfang lí zhèlǐ yuǎn ma?'],
      ['不太远，走路十分钟就到了。', 'Bù tài yuǎn, zǒulù shí fēnzhōng jiù dào le.'],
      'Hỏi khoảng cách với 离…远吗: trả lời ngắn rồi thêm thời gian đi lại (走路/坐车 + thời lượng + 就到了). Lỗi: dùng 从 thay 离 (从这里远 – sai), quên 分钟 sau số. Cụm hữu ích: 不太远, 很近, 走路…分钟就到了, 坐车要…分钟.',
      'Answer briefly, then add travel time: 走路十分钟就到了; distance uses 离, not 从.',
    ),

    // 回答问题 26–27
    answerQuestion(
      26,
      'family',
      ['请介绍一下你的家人。', 'Qǐng jièshào yīxià nǐ de jiārén.'],
      [
        '我家有五口人：爷爷、爸爸、妈妈、妹妹和我。我爸爸是医生，他的工作很忙，但是周末常常和我们一起去公园。我妈妈是老师，她做的菜非常好吃。我妹妹今年八岁，她很喜欢唱歌和跳舞。我爷爷每天早上都去跑步，身体很好。我很爱我的家人，我们在一起的时候很快乐。',
        'Wǒ jiā yǒu wǔ kǒu rén: yéye, bàba, māma, mèimei hé wǒ. Wǒ bàba shì yīshēng, tā de gōngzuò hěn máng, dànshì zhōumò chángcháng hé wǒmen yīqǐ qù gōngyuán. Wǒ māma shì lǎoshī, tā zuò de cài fēicháng hǎochī. Wǒ mèimei jīnnián bā suì, tā hěn xǐhuan chànggē hé tiàowǔ. Wǒ yéye měitiān zǎoshang dōu qù pǎobù, shēntǐ hěn hǎo. Wǒ hěn ài wǒ de jiārén, wǒmen zài yīqǐ de shíhou hěn kuàilè.',
      ],
      'Đề yêu cầu giới thiệu gia đình, nói khoảng 1,5 phút. Dàn ý: (1) mở đầu – nhà có mấy người (我家有…口人); (2) nói về 2–3 người: nghề nghiệp, tính cách, sở thích; (3) thêm một hoạt động chung của cả nhà; (4) kết bằng tình cảm với gia đình. Lỗi thường gặp của người Việt: bỏ lượng từ 口 hoặc nói 二口人; thêm 是 trước tính từ (我爸爸是很忙 – sai); kéo dài thanh 3 của 我/有/很 như dấu hỏi/ngã. Cụm hữu ích: 我家有…口人, …是医生/老师, 他/她很喜欢…, 我们在一起的时候很快乐.',
      'Introduce your family in about 1.5 minutes: how many people → 2–3 members (job, personality, hobby) → a shared activity → a closing feeling. Keep the measure word 口 and avoid 是 before adjectives. Useful: 我家有…口人, 他很喜欢…, 我很爱我的家人.',
    ),
    answerQuestion(
      27,
      'daily-routine',
      ['请说说你每天的生活。', 'Qǐng shuōshuo nǐ měitiān de shēnghuó.'],
      [
        '我是大学生，我每天的生活很简单。早上我六点半起床，吃完早饭就去学校上课。中午我和同学一起在学校吃饭，下午去图书馆看书。晚上回家以后，我先做作业，然后看半个小时电视。我一般十一点睡觉。我很喜欢这样的生活。',
        'Wǒ shì dàxuéshēng, wǒ měitiān de shēnghuó hěn jiǎndān. Zǎoshang wǒ liù diǎn bàn qǐchuáng, chīwán zǎofàn jiù qù xuéxiào shàngkè. Zhōngwǔ wǒ hé tóngxué yīqǐ zài xuéxiào chī fàn, xiàwǔ qù túshūguǎn kàn shū. Wǎnshang huí jiā yǐhòu, wǒ xiān zuò zuòyè, ránhòu kàn bàn gè xiǎoshí diànshì. Wǒ yībān shíyī diǎn shuìjiào. Wǒ hěn xǐhuan zhèyàng de shēnghuó.',
      ],
      'Đề yêu cầu kể một ngày bình thường của bạn. Dàn ý theo thời gian: (1) một câu giới thiệu bản thân; (2) buổi sáng; (3) buổi trưa – chiều; (4) buổi tối và câu kết nêu cảm nhận. Nối ý bằng 先…然后…, …以后, 就. Lỗi thường gặp: đặt giờ sau động từ (起床六点 – sai, phải 六点起床); thêm 了 sau mọi động từ khi kể thói quen hằng ngày. Cụm hữu ích: 早上…点起床, 吃完早饭就…, 晚上回家以后…, 我一般…点睡觉.',
      'Describe a normal day in time order: who you are → morning → noon/afternoon → evening and a closing comment, linked with 先…然后…, …以后. Put clock times before the verb and do not add 了 to habitual actions.',
    ),
  ],
};
