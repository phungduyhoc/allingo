import type { HskkItemSource, HskkLevel, HskkPart } from './types.js';

/**
 * D8 – ngân hàng luyện tập HSKK tự biên soạn (22 câu lẻ, không trùng câu với hai đề đầy đủ):
 * 听后重复 ×10 (5 Sơ cấp + 5 Trung cấp) · 听后回答 ×6 (Sơ cấp) · 回答问题 ×4 (2 Sơ cấp + 2 Trung cấp) · 看图说话 ×2 (Trung cấp,
 * tranh `hskk:library-study` và `hskk:market-shopping`). `question_number` = thứ tự trong cùng dạng + cấp độ (1..n);
 * khoá `hskk-practice-<dạng kebab>-<nn>` đánh số liên tục trong mỗi dạng. Pinyin ghi thanh gốc (一 yī, 不 bù).
 */

const B: HskkLevel = 'hskk_beginner';
const I: HskkLevel = 'hskk_intermediate';
const pad = (n: number) => String(n).padStart(2, '0');
const slug = (part: HskkPart) => part.replace(/_/g, '-');

const counters = new Map<string, number>();
/** Khoá theo dạng (đếm liên tục trong dạng) + số câu theo dạng/cấp độ */
const ids = (part: HskkPart, level: HskkLevel) => {
  const k = (counters.get(part) ?? 0) + 1;
  const n = (counters.get(`${part}:${level}`) ?? 0) + 1;
  counters.set(part, k);
  counters.set(`${part}:${level}`, n);
  return { key: `hskk-practice-${slug(part)}-${pad(k)}`, question_number: n };
};

const repeat = (level: HskkLevel, topic: string, text: string, pinyin: string, vi: string, en: string): HskkItemSource => ({
  ...ids('repeat', level),
  level,
  part: 'repeat',
  topic,
  listen_text: text,
  listen_pinyin: pinyin,
  model_answer: text,
  model_answer_pinyin: pinyin,
  explanation: { vi, en },
});

const listenAnswer = (topic: string, q: readonly [string, string], a: readonly [string, string], vi: string, en: string): HskkItemSource => ({
  ...ids('listen_answer', B),
  level: B,
  part: 'listen_answer',
  topic,
  listen_text: q[0],
  listen_pinyin: q[1],
  model_answer: a[0],
  model_answer_pinyin: a[1],
  explanation: { vi, en },
});

const answerQuestion = (level: HskkLevel, topic: string, q: readonly [string, string], a: readonly [string, string], vi: string, en: string): HskkItemSource => ({
  ...ids('answer_question', level),
  level,
  part: 'answer_question',
  topic,
  question_text: q[0],
  question_pinyin: q[1],
  model_answer: a[0],
  model_answer_pinyin: a[1],
  explanation: { vi, en },
});

const describePicture = (topic: string, image: string, description: string, a: readonly [string, string], vi: string, en: string): HskkItemSource => ({
  ...ids('describe_picture', I),
  level: I,
  part: 'describe_picture',
  topic,
  picture: { image, description },
  model_answer: a[0],
  model_answer_pinyin: a[1],
  explanation: { vi, en },
});

export const HSKK_PRACTICE: HskkItemSource[] = [
  // 听后重复 – Sơ cấp
  repeat(B, 'work', '我姐姐在医院工作。', 'Wǒ jiějie zài yīyuàn gōngzuò.', '在 + nơi chốn đứng trước 工作. 姐姐 jiějie: thanh 3 + thanh nhẹ, j đọc gần "ch" mềm; 医院 yīyuàn – ü tròn môi trong yuàn.', '在 + place before 工作; jiějie is 3rd + neutral tone.'),
  repeat(B, 'time', '你明天几点来？', 'Nǐ míngtiān jǐ diǎn lái?', 'Câu hỏi giờ với 几点, thời gian đứng trước động từ 来. 你 nǐ và 几 jǐ thanh 3; 点 diǎn thanh 3 – cả cụm 几点 khi nói thành jí diǎn.', 'Time question with 几点 before the verb; 几点 is said jí diǎn.'),
  repeat(B, 'belongings', '桌子上有三本书。', 'Zhuōzi shàng yǒu sān běn shū.', 'Câu tồn tại: nơi chốn + 有 + số + lượng từ + vật. Lượng từ của sách là 本 běn; 三 sān (s đầu lưỡi) khác 山 shān; 书 shū uốn lưỡi.', 'Place + 有 + number + 本 + noun; sān (flat s) vs shū (retroflex).'),
  repeat(B, 'travel', '我想去中国旅游。', 'Wǒ xiǎng qù Zhōngguó lǚyóu.', '想 + động từ chỉ mong muốn. 去 qù có ü (môi tròn), không đọc thành "cu"; 旅游 lǚyóu: thanh 3 + thanh 2; 中国 Zhōngguó uốn lưỡi zh.', '想 + verb; rounded ü in qù and lǚ.'),
  repeat(B, 'meeting', '他们在学校门口等你呢。', 'Tāmen zài xuéxiào ménkǒu děng nǐ ne.', '在 + nơi chốn + động từ + 呢 diễn tả việc đang diễn ra. 门口 ménkǒu: thanh 2 + thanh 3; 等 děng có âm cuối -ng; 呢 đọc nhẹ.', 'Ongoing action with 在 + place + verb + 呢; děng ends in -ng.'),
  // 听后重复 – Trung cấp
  repeat(I, 'study', '我把作业忘在宿舍了，只好明天再交。', 'Wǒ bǎ zuòyè wàng zài sùshè le, zhǐhǎo míngtiān zài jiāo.', 'Câu 把 + động từ + 在 + nơi chốn (忘在宿舍). 只好 = đành phải; 再 zài (lại, sau đó) khác 在 về nghĩa dù cùng âm; 宿舍 sùshè: s phẳng rồi sh uốn lưỡi.', '把 + verb + 在 + place; 只好 = have no choice but; sùshè has s then sh.'),
  repeat(I, 'books', '那本小说被同学借走了，我还没看完呢。', 'Nà běn xiǎoshuō bèi tóngxué jièzǒu le, wǒ hái méi kànwán ne.', 'Bị động 被 + người + động từ + bổ ngữ (借走了), vế sau 还没…呢 = vẫn chưa…. 小说 xiǎoshuō: thanh 3 + thanh 1; 借 jiè thanh 4.', 'Passive with complement 借走了; 还没…呢 = not yet.'),
  repeat(I, 'food', '这家饭馆的菜比那家便宜，而且味道也不错。', 'Zhè jiā fànguǎn de cài bǐ nà jiā piányi, érqiě wèidào yě bùcuò.', 'So sánh 比 + tính từ và từ nối 而且 (hơn nữa). Lượng từ của nhà hàng là 家; 便宜 piányi (宜 đọc nhẹ); 而且 érqiě – er cuộn lưỡi.', '比 comparison plus 而且; 家 is the measure word for restaurants.'),
  repeat(I, 'sports', '随着天气越来越热，去游泳的人也多起来了。', 'Suízhe tiānqì yuè lái yuè rè, qù yóuyǒng de rén yě duō qǐlái le.', '随着… (cùng với…) + 越来越 + tính từ; bổ ngữ xu hướng 多起来了 = bắt đầu đông lên. 热 rè: r Hán ngữ gần "r" uốn nhẹ, không đọc "dê"/"giê".', '随着 + 越来越; 多起来了 = becoming more; r in 热 is not a Vietnamese d/gi.'),
  repeat(I, 'language-learning', '只要每天坚持练习，你的口语就一定会提高。', 'Zhǐyào měitiān jiānchí liànxí, nǐ de kǒuyǔ jiù yīdìng huì tígāo.', '只要…就… (chỉ cần…thì…). 坚持 jiānchí (kiên trì), 练习 liànxí; khi nói 一定 đọc yídìng; 口语 kǒuyǔ là hai thanh 3 – kǒu đọc gần thanh 2.', '只要…就…; 一定 is said yídìng; 口语 kǒuyǔ has third-tone sandhi.'),

  // 听后回答 – Sơ cấp
  listenAnswer(
    'work',
    ['你是做什么工作的？', 'Nǐ shì zuò shénme gōngzuò de?'],
    ['我在一家公司工作，每天都很忙。', 'Wǒ zài yī jiā gōngsī gōngzuò, měitiān dōu hěn máng.'],
    'Hỏi nghề nghiệp với 是…的. Trả lời bằng nghề (我是老师/学生) hoặc nơi làm (我在…工作) rồi thêm một chi tiết. Lỗi: đặt nơi làm việc sau 工作 (我工作在公司 – sai); quên lượng từ 家 trước 公司. Cụm hữu ích: 我是…, 我在一家…工作, 每天都很忙, 我还没有工作.',
    'State your job or workplace (在一家公司工作) and add one detail; 在 + place comes before 工作.',
  ),
  listenAnswer(
    'colors',
    ['你喜欢什么颜色？', 'Nǐ xǐhuan shénme yánsè?'],
    ['我最喜欢蓝色，我的很多衣服都是蓝色的。', 'Wǒ zuì xǐhuan lánsè, wǒ de hěn duō yīfu dōu shì lánsè de.'],
    'Hỏi sở thích về màu sắc. Nêu màu cụ thể với 最喜欢 rồi thêm một ví dụ. Lỗi: đặt 都 sai chỗ (都我的衣服 – sai, 都 đứng trước động từ); đọc 颜色 yánsè thành "dán xơ". Cụm hữu ích: 我最喜欢…色, …都是…的, 我觉得…很好看.',
    'Name a colour with 最喜欢 and add an example; 都 goes right before the verb.',
  ),
  listenAnswer(
    'daily-routine',
    ['你一般几点吃晚饭？', 'Nǐ yībān jǐ diǎn chī wǎnfàn?'],
    ['我一般晚上七点左右吃晚饭。', 'Wǒ yībān wǎnshang qī diǎn zuǒyòu chī wǎnfàn.'],
    'Hỏi thói quen về giờ giấc. Giờ (晚上七点左右) đứng trước động từ 吃. 左右 = khoảng, đứng SAU con số. Lỗi: nói 左右七点 hoặc đặt giờ cuối câu như tiếng Việt. Cụm hữu ích: 一般, …点左右, 有时候早一点, 有时候晚一点.',
    'Clock time comes before the verb; 左右 "about" follows the number.',
  ),
  listenAnswer(
    'cooking',
    ['你会做饭吗？', 'Nǐ huì zuò fàn ma?'],
    ['会，我会做几个简单的越南菜。', 'Huì, wǒ huì zuò jǐ gè jiǎndān de Yuènán cài.'],
    'Câu hỏi 会…吗 (biết… không). Trả lời ngắn 会/不会 rồi nói rõ hơn. 几个 ở đây nghĩa là "vài"; định ngữ 简单的 đứng trước danh từ (không nói 菜越南简单). Lỗi: trả lời 是 thay cho 会. Cụm hữu ích: 会一点, 不太会, 我会做…, 简单的….',
    'Answer 会/不会 (not 是) and expand; modifiers such as 简单的 go before the noun.',
  ),
  listenAnswer(
    'plans',
    ['这个星期六你有空吗？', 'Zhège xīngqīliù nǐ yǒu kòng ma?'],
    ['星期六上午我有事，下午有空。', 'Xīngqīliù shàngwǔ wǒ yǒu shì, xiàwǔ yǒu kòng.'],
    'Hỏi lịch rảnh. Trả lời theo từng buổi: thời gian + 我 + 有事/有空. 空 trong 有空 đọc kòng (thanh 4), khác 空 kōng (trống không). Lỗi: phủ định thành 不有空 (phải là 没有空/没空). Cụm hữu ích: 有空, 没空, 有事, 什么时候都可以.',
    'Answer by time of day: 上午有事，下午有空; negate with 没空, not 不有空.',
  ),
  listenAnswer(
    'transport',
    ['你常常坐出租车吗？', 'Nǐ chángcháng zuò chūzūchē ma?'],
    ['不常坐，我一般骑自行车或者坐公共汽车。', 'Bù cháng zuò, wǒ yībān qí zìxíngchē huòzhě zuò gōnggòng qìchē.'],
    'Câu hỏi 吗 về thói quen. Trả lời 常坐/不常坐 rồi nêu cách đi thường dùng, nối hai lựa chọn bằng 或者 (câu trần thuật dùng 或者, không dùng 还是). Lỗi: dùng 坐 cho xe đạp (phải là 骑自行车). Cụm hữu ích: 不常…, 一般…, 骑自行车, 坐地铁.',
    'Use 骑 for bicycles and 坐 for buses or taxis; join options with 或者 in statements.',
  ),

  // 回答问题 – Sơ cấp
  answerQuestion(
    B,
    'friends',
    ['你最好的朋友是谁？请介绍一下。', 'Nǐ zuì hǎo de péngyou shì shéi? Qǐng jièshào yīxià.'],
    [
      '我最好的朋友叫李明，他是我的大学同学。我们认识已经三年了。李明个子很高，很喜欢笑，对人很热情。他学习非常好，常常帮助我学习汉语。周末的时候，我们常常一起去图书馆看书，或者去公园散步。有这样的好朋友，我真的很高兴。',
      'Wǒ zuì hǎo de péngyou jiào Lǐ Míng, tā shì wǒ de dàxué tóngxué. Wǒmen rènshi yǐjīng sān nián le. Lǐ Míng gèzi hěn gāo, hěn xǐhuan xiào, duì rén hěn rèqíng. Tā xuéxí fēicháng hǎo, chángcháng bāngzhù wǒ xuéxí Hànyǔ. Zhōumò de shíhou, wǒmen chángcháng yīqǐ qù túshūguǎn kàn shū, huòzhě qù gōngyuán sànbù. Yǒu zhèyàng de hǎo péngyou, wǒ zhēn de hěn gāoxìng.',
    ],
    'Đề yêu cầu giới thiệu một người bạn, khoảng 1,5 phút. Dàn ý: (1) bạn tên gì, quen thế nào (我最好的朋友叫…); (2) ngoại hình và tính cách; (3) việc hai người thường làm cùng nhau; (4) câu kết nêu cảm nghĩ. Lỗi thường gặp: dùng 是 trước tính từ (他是很高 – sai, phải 他个子很高); đặt thời lượng sai chỗ (我们认识三年已经 – sai). Cụm hữu ích: 我们认识…年了, 个子很高, 对人很热情, 常常帮助我.',
    'Introduce a friend: name and how you met → looks and personality → what you do together → closing feeling. Say 个子很高 (no 是) and 认识…年了 for duration.',
  ),
  answerQuestion(
    B,
    'sports',
    ['你喜欢做什么运动？为什么？', 'Nǐ xǐhuan zuò shénme yùndòng? Wèishénme?'],
    [
      '我最喜欢的运动是游泳。我从十岁就开始学游泳了。为什么喜欢游泳呢？第一，游泳对身体很好，游完以后我觉得很舒服。第二，夏天天气很热，在水里很凉快。现在我每个星期游两次，每次一个小时。我觉得游泳是一个很好的运动。',
      'Wǒ zuì xǐhuan de yùndòng shì yóuyǒng. Wǒ cóng shí suì jiù kāishǐ xué yóuyǒng le. Wèishénme xǐhuan yóuyǒng ne? Dì-yī, yóuyǒng duì shēntǐ hěn hǎo, yóuwán yǐhòu wǒ juéde hěn shūfu. Dì-èr, xiàtiān tiānqì hěn rè, zài shuǐ lǐ hěn liángkuai. Xiànzài wǒ měi gè xīngqī yóu liǎng cì, měi cì yī gè xiǎoshí. Wǒ juéde yóuyǒng shì yī gè hěn hǎo de yùndòng.',
    ],
    'Đề hỏi sở thích + lý do. Dàn ý: (1) nêu môn thể thao (我最喜欢的运动是…); (2) bắt đầu từ khi nào; (3) hai lý do với 第一…第二…; (4) tần suất và câu kết. Lỗi thường gặp: đặt tần suất trước động từ (我两次每个星期游 – sai, phải 每个星期游两次); dùng 对 sai (游泳好对身体 – phải 游泳对身体很好). Cụm hữu ích: 对身体很好, 第一…第二…, 每个星期…次, 每次…个小时.',
    'Name the sport → when you started → two reasons with 第一/第二 → how often, then close. Frequency follows the verb (游两次) and 对身体很好 comes before the adjective.',
  ),

  // 回答问题 – Trung cấp
  answerQuestion(
    I,
    'work-study',
    ['你觉得大学生应该一边上学一边打工吗？为什么？', 'Nǐ juéde dàxuéshēng yīnggāi yībiān shàngxué yībiān dǎgōng ma? Wèishénme?'],
    [
      '我觉得大学生可以一边上学一边打工，但是不能影响学习。首先，打工可以让学生了解社会，学到很多书上没有的东西，比如怎么和别人沟通，怎么安排时间。其次，自己挣一些钱，可以减少父母的压力，也会更明白挣钱不容易。不过，如果打工的时间太长，学生就会很累，上课的时候没有精神，成绩也可能会变差。所以我认为，大学生最好在周末或者假期打工，每个星期不要超过十个小时。',
      'Wǒ juéde dàxuéshēng kěyǐ yībiān shàngxué yībiān dǎgōng, dànshì bù néng yǐngxiǎng xuéxí. Shǒuxiān, dǎgōng kěyǐ ràng xuésheng liǎojiě shèhuì, xuédào hěn duō shū shàng méiyǒu de dōngxi, bǐrú zěnme hé biérén gōutōng, zěnme ānpái shíjiān. Qícì, zìjǐ zhèng yīxiē qián, kěyǐ jiǎnshǎo fùmǔ de yālì, yě huì gèng míngbai zhèng qián bù róngyì. Bùguò, rúguǒ dǎgōng de shíjiān tài cháng, xuésheng jiù huì hěn lèi, shàngkè de shíhou méiyǒu jīngshen, chéngjì yě kěnéng huì biàn chà. Suǒyǐ wǒ rènwéi, dàxuéshēng zuìhǎo zài zhōumò huòzhě jiàqī dǎgōng, měi gè xīngqī bùyào chāoguò shí gè xiǎoshí.',
    ],
    'Đề nêu quan điểm về vấn đề hai mặt, khoảng 2 phút. Dàn ý: (1) quan điểm có điều kiện (可以…，但是…); (2) hai lợi ích (首先…其次…); (3) mặt hạn chế (不过，如果…就…); (4) kết luận và đề xuất cụ thể (所以我认为…最好…). Lỗi thường gặp: dùng 让 thiếu tân ngữ (打工可以让了解社会 – thiếu 学生); đặt 不要 sau động từ. Cụm hữu ích: 了解社会, 减少…的压力, 不过, 最好…, 不要超过….',
    'Take a conditional position (可以…但是…) → two benefits (首先/其次) → a drawback (不过，如果…就…) → a concrete suggestion (最好…). 让 needs an object: 让学生了解社会.',
  ),
  answerQuestion(
    I,
    'places',
    ['请介绍一个你常去的地方，说说你为什么喜欢那里。', 'Qǐng jièshào yī gè nǐ cháng qù de dìfang, shuōshuo nǐ wèishénme xǐhuan nàlǐ.'],
    [
      '我想介绍一下我家附近的一家小咖啡馆，我差不多每个周末都会去那里。这家咖啡馆不太大，但是非常安静，里面放着很多书，客人可以随便看，也可以自己带书去。我喜欢那里有三个原因。第一，咖啡的味道很好，价格也不贵。第二，老板是一个热情的阿姨，她总是记得我喜欢喝什么。第三，那里的音乐很轻松，我常常一边喝咖啡一边复习汉语，学习效果比在家里好得多。对我来说，那里就像我的第二个家。',
      'Wǒ xiǎng jièshào yīxià wǒ jiā fùjìn de yī jiā xiǎo kāfēiguǎn, wǒ chàbuduō měi gè zhōumò dōu huì qù nàlǐ. Zhè jiā kāfēiguǎn bù tài dà, dànshì fēicháng ānjìng, lǐmiàn fàngzhe hěn duō shū, kèrén kěyǐ suíbiàn kàn, yě kěyǐ zìjǐ dài shū qù. Wǒ xǐhuan nàlǐ yǒu sān gè yuányīn. Dì-yī, kāfēi de wèidào hěn hǎo, jiàgé yě bù guì. Dì-èr, lǎobǎn shì yī gè rèqíng de āyí, tā zǒngshì jìde wǒ xǐhuan hē shénme. Dì-sān, nàlǐ de yīnyuè hěn qīngsōng, wǒ chángcháng yībiān hē kāfēi yībiān fùxí Hànyǔ, xuéxí xiàoguǒ bǐ zài jiā lǐ hǎo de duō. Duì wǒ lái shuō, nàlǐ jiù xiàng wǒ de dì-èr gè jiā.',
    ],
    'Đề giới thiệu một nơi quen thuộc. Dàn ý: (1) nơi đó là gì, ở đâu, bạn đến thường xuyên thế nào; (2) tả ngắn không gian (…着…); (3) ba lý do với 第一/第二/第三; (4) câu kết hình ảnh (就像我的第二个家). Lỗi thường gặp: đặt định ngữ sau danh từ theo tiếng Việt (咖啡馆小 – phải 小咖啡馆); câu 比 dùng 很 (比在家里很好 – sai, phải 好得多). Cụm hữu ích: 差不多每个…都…, 里面放着…, 比…好得多, 对我来说….',
    'Say what and where the place is and how often you go → describe it (…着…) → three reasons (第一/第二/第三) → a closing image. Use 比…好得多, never 比…很好.',
  ),

  // 看图说话 – Trung cấp
  describePicture(
    'library',
    'hskk:library-study',
    '图书馆里，左边有一个很大的书架，上面放着很多书。一个穿绿衣服的男人站在书架旁边，正伸手从书架上拿一本红色的书。右边有一张长桌子：一个穿粉红色衣服、长头发的女孩正在看一本打开的书；她旁边穿蓝衣服的男孩面前放着本子，他正在写字，旁边还有一台笔记本电脑。墙上的钟是三点，右上方有一扇窗户。',
    [
      '这张图片上是一个图书馆。左边有一个很大的书架，上面放着各种各样的书。一个穿绿衣服的男人站在书架旁边，正在找书，他好像找到了自己想看的那本。右边有一张长桌子，一个女孩子正在安静地看书，看得很认真。她旁边的男孩子一边看电脑一边写笔记，可能在准备考试。墙上的钟是三点，应该是下午。我觉得图书馆是一个学习的好地方，因为那里很安静，大家都在认真学习，自己也会更想学习。',
      'Zhè zhāng túpiàn shàng shì yī gè túshūguǎn. Zuǒbian yǒu yī gè hěn dà de shūjià, shàngmiàn fàngzhe gèzhǒng-gèyàng de shū. Yī gè chuān lǜ yīfu de nánrén zhàn zài shūjià pángbiān, zhèngzài zhǎo shū, tā hǎoxiàng zhǎodàole zìjǐ xiǎng kàn de nà běn. Yòubian yǒu yī zhāng cháng zhuōzi, yī gè nǚháizi zhèngzài ānjìng de kàn shū, kàn de hěn rènzhēn. Tā pángbiān de nánháizi yībiān kàn diànnǎo yībiān xiě bǐjì, kěnéng zài zhǔnbèi kǎoshì. Qiáng shàng de zhōng shì sān diǎn, yīnggāi shì xiàwǔ. Wǒ juéde túshūguǎn shì yī gè xuéxí de hǎo dìfang, yīnwèi nàlǐ hěn ānjìng, dàjiā dōu zài rènzhēn xuéxí, zìjǐ yě huì gèng xiǎng xuéxí.',
    ],
    'Đề nhìn tranh nói, khoảng 2 phút. Dàn ý: (1) nói tranh vẽ ở đâu (这张图片上是…); (2) tả theo vị trí 左边/右边/旁边: người, quần áo, hành động (正在…, 一边…一边…); (3) suy đoán hợp lý từ chi tiết (钟是三点 → 应该是下午; 写笔记 → 可能在准备考试); (4) cảm nghĩ về nơi đó. Lỗi thường gặp: lượng từ sai (一个桌子 – nên 一张桌子; 一个书 – phải 一本书); bổ ngữ mức độ thiếu 得 (看很认真 – phải 看得很认真). Cụm hữu ích: 各种各样的…, 好像…, 看得很认真, 可能在….',
    'Setting → people by position with 正在 / 一边…一边… → inferences from details (the clock, the notes) → your opinion. Watch measure words (一张桌子, 一本书) and the 得 complement (看得很认真).',
  ),
  describePicture(
    'market',
    'hskk:market-shopping',
    '市场里有两个小摊。左边是菜摊，桌子上有西红柿和白菜，一个穿黄衣服、系着白围裙的女人正在用秤称西红柿。右边是水果摊，有苹果、橘子和香蕉，一个穿蓝衣服的男人正把一袋水果递给一位白头发的老爷爷。中间一位穿红衣服的妈妈手里提着装着菜的篮子，拉着一个穿绿衣服的小男孩，小男孩用手指着右边的水果。',
    [
      '这张图片上是一个热闹的市场。左边是一个卖菜的小摊，桌子上有西红柿和白菜，卖菜的阿姨正在称西红柿。右边是一个水果摊，有苹果、橘子和香蕉，看起来都很新鲜。卖水果的叔叔正把一袋水果交给一位老爷爷。中间有一位妈妈，她手里提着一个篮子，篮子里放着刚买的菜。她的孩子拉着她的手，用手指着右边的水果，可能想让妈妈给他买。我觉得在这样的市场买东西很方便，东西又新鲜又便宜，还能和卖东西的人聊聊天。',
      'Zhè zhāng túpiàn shàng shì yī gè rènao de shìchǎng. Zuǒbian shì yī gè mài cài de xiǎotān, zhuōzi shàng yǒu xīhóngshì hé báicài, mài cài de āyí zhèngzài chēng xīhóngshì. Yòubian shì yī gè shuǐguǒ tān, yǒu píngguǒ, júzi hé xiāngjiāo, kàn qǐlái dōu hěn xīnxiān. Mài shuǐguǒ de shūshu zhèng bǎ yī dài shuǐguǒ jiāo gěi yī wèi lǎo yéye. Zhōngjiān yǒu yī wèi māma, tā shǒu lǐ tízhe yī gè lánzi, lánzi lǐ fàngzhe gāng mǎi de cài. Tā de háizi lāzhe tā de shǒu, yòng shǒu zhǐzhe yòubian de shuǐguǒ, kěnéng xiǎng ràng māma gěi tā mǎi. Wǒ juéde zài zhèyàng de shìchǎng mǎi dōngxi hěn fāngbiàn, dōngxi yòu xīnxiān yòu piányi, hái néng hé mài dōngxi de rén liáoliao tiān.',
    ],
    'Đề nhìn tranh nói về cảnh mua bán. Dàn ý: (1) câu mở – nơi chốn và không khí (热闹的市场); (2) tả hai sạp và người bán (卖菜的阿姨, 卖水果的叔叔) – dùng 把 cho động tác trao đồ (把一袋水果交给…); (3) tả người mua ở giữa và suy đoán ý của em bé (可能想…); (4) cảm nghĩ về việc đi chợ. Lỗi thường gặp: nhầm 买 mǎi (mua) với 卖 mài (bán) – sai thanh là đổi nghĩa; thiếu lượng từ 袋/位 (一袋水果, 一位老爷爷). Cụm hữu ích: 卖…的, 看起来很新鲜, 把…交给…, 又…又….',
    'Open with the place and atmosphere → the two stalls and sellers (卖菜的 / 卖水果的), using 把…交给… → the shoppers in the middle and a guess about the child → your opinion. Keep 买 mǎi (buy) and 卖 mài (sell) apart.',
  ),
];
