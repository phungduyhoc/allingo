import type { HskkItemSource, HskkTestSource } from './types.js';

/**
 * D8 – HSKK Trung cấp (中级) – đề 01 tự biên soạn, 14 câu: 听后重复 1–10 · 看图说话 11–12 · 回答问题 13–14.
 * Ngữ pháp / từ vựng ≈ HSK 3–4 (把, 被, 比, 越来越, 虽然…但是, 一边…一边, bổ ngữ). Tranh: HSKK_IMAGES (images.ts) – đề này dùng
 * `hskk:park-morning` và `hskk:family-dumplings`; ngân hàng luyện tập dùng hai tranh còn lại. Pinyin ghi thanh gốc (一 yī, 不 bù).
 */

const L = 'hskk_intermediate' as const;
const key = (n: number) => `hskk-i01-q${String(n).padStart(2, '0')}`;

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

const describePicture = (n: number, topic: string, image: string, description: string, a: readonly [string, string], vi: string, en: string): HskkItemSource => ({
  key: key(n),
  level: L,
  part: 'describe_picture',
  question_number: n,
  topic,
  picture: { image, description },
  model_answer: a[0],
  model_answer_pinyin: a[1],
  explanation: { vi, en },
});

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

export const HSKK_INTERMEDIATE_01: HskkTestSource = {
  code: 'hskk-intermediate-01',
  level: L,
  title: { vi: 'HSKK Trung cấp – Đề 01', en: 'HSKK Intermediate – Test 01' },
  items: [
    // 听后重复 1–10
    repeat(1, 'home', '请你把桌子上的杯子拿给我。', 'Qǐng nǐ bǎ zhuōzi shàng de bēizi ná gěi wǒ.', 'Câu chữ 把: 把 + tân ngữ + động từ + bổ ngữ (拿给我). Giữ đủ cụm 桌子上的杯子; 杯子 bēizi (b không bật hơi), 拿 ná thanh 2; 给我 gěi wǒ hai thanh 3 – nói gěi gần thanh 2.', '把 + object + verb + 给我; keep the whole phrase 桌子上的杯子.'),
    repeat(2, 'family', '我的自行车昨天被弟弟骑坏了。', 'Wǒ de zìxíngchē zuótiān bèi dìdi qíhuài le.', 'Câu bị động 被 + người làm + động từ + kết quả (骑坏了). Chú ý 自行车 zìxíngchē có ba âm khác nhau z – x – ch; 坏 huài thanh 4; thời gian 昨天 đứng trước 被.', 'Passive 被 + doer + verb + result (骑坏了); z, x, ch in zìxíngchē.'),
    repeat(3, 'weather', '今天比昨天冷多了，你多穿点衣服吧。', 'Jīntiān bǐ zuótiān lěng duō le, nǐ duō chuān diǎn yīfu ba.', 'So sánh 比 + tính từ + 多了; không dùng 很 trong câu 比 (比昨天很冷 – sai). 冷 lěng có âm cuối -ng; 穿 chuān uốn lưỡi; 多穿点 = mặc thêm.', '比 + adjective + 多了, never 很 in a 比 sentence; 多穿点 means wear more.'),
    repeat(4, 'travel', '来这个城市旅游的人越来越多了。', 'Lái zhège chéngshì lǚyóu de rén yuè lái yuè duō le.', '越来越 + tính từ chỉ thay đổi dần. Chủ ngữ dài 来这个城市旅游的人 – nói liền, không ngắt sau 城市; 旅游 lǚyóu tròn môi ở ü; 城市 chéngshì uốn lưỡi cả hai âm.', '越来越 + adjective; say the long subject 来这个城市旅游的人 as one chunk.'),
    repeat(5, 'daily-life', '虽然外面下着大雨，但是他还是准时到了。', 'Suīrán wàimiàn xiàzhe dà yǔ, dànshì tā háishi zhǔnshí dào le.', '虽然…但是… (tuy…nhưng…) – giữ đủ cả hai vế; 下着 diễn tả mưa đang rơi. 还是 háishi = vẫn; 准时 zhǔnshí uốn lưỡi zh, sh.', 'Keep both halves of 虽然…但是…; 下着 = it is raining; 还是 = still.'),
    repeat(6, 'study', '她喜欢一边听音乐一边做作业。', 'Tā xǐhuan yībiān tīng yīnyuè yībiān zuò zuòyè.', '一边…一边… nối hai hành động cùng lúc, mỗi 一边 đứng ngay trước động từ. Khi nói 一边 đọc yìbiān; 音乐 yīnyuè (ü trong yuè), 作业 zuòyè.', 'Each 一边 comes right before its verb; said yìbiān; ü in yuè.'),
    repeat(7, 'study', '这个问题太难了，我想了半天也没想出来。', 'Zhège wèntí tài nán le, wǒ xiǎngle bàntiān yě méi xiǎng chūlái.', 'Bổ ngữ xu hướng 想出来 (nghĩ ra) và thời lượng 想了半天 (nghĩ mãi). Phủ định kết quả dùng 没, không dùng 不; 问题 wèntí, 半天 bàntiān thanh 4 + thanh 1.', 'Directional complement 想出来, negated with 没; 想了半天 = thought for ages.'),
    repeat(8, 'school', '老师说得太快了，我有的地方没听懂。', 'Lǎoshī shuō de tài kuài le, wǒ yǒude dìfang méi tīngdǒng.', 'Bổ ngữ mức độ 说得太快了 và bổ ngữ kết quả 没听懂. 得 de đọc nhẹ; 有的地方 = có chỗ; 懂 dǒng thanh 3, đừng đọc thành thanh 4.', 'Degree complement 说得太快 + result complement 没听懂; light 得.'),
    repeat(9, 'leisure', '如果明天不下雨，我们就去爬山。', 'Rúguǒ míngtiān bù xià yǔ, wǒmen jiù qù pá shān.', '如果…就… (nếu…thì…), 就 đứng sau chủ ngữ của vế sau. Khi nói, 不 trước thanh 4 đọc thanh 2 (bú xià); 爬山 pá shān: thanh 2 + thanh 1.', '如果…就…, with 就 after the second subject; 不下雨 is said bú xià yǔ.'),
    repeat(10, 'transport', '因为路上车太多，所以我比平时晚到了二十分钟。', 'Yīnwèi lùshang chē tài duō, suǒyǐ wǒ bǐ píngshí wǎn dàole èrshí fēnzhōng.', '因为…所以… kèm so sánh 比平时晚到了 + thời lượng (二十分钟 đứng sau động từ). 平时 píngshí; 二十 èrshí – er cuộn lưỡi; 所以 suǒyǐ hai thanh 3.', '因为…所以… plus 比平时晚到了 + amount; er in 二十 is a curled r.'),

    // 看图说话 11–12
    describePicture(
      11,
      'park',
      'hskk:park-morning',
      '早上的公园，太阳刚出来，天很蓝。左边有一棵大树。一个穿红衣服、扎着马尾的年轻女人正在跑步。中间一位白头发的老爷爷穿着蓝衣服，用绳子牵着一只小狗散步，小狗走在他前面。右边草地上有两个孩子在放风筝：穿绿衣服的男孩手里拉着风筝线，穿紫衣服、扎两个小辫子的女孩用手指着风筝。风筝是黄色的，飞得很高。',
      [
        '这张图片上是早上的公园。太阳刚刚出来，天很蓝，天气非常好。图片左边有一个年轻的女孩子，她穿着红色的衣服，正在跑步，看起来很有精神。中间有一位老爷爷，他头发已经白了，正带着自己的小狗散步。右边的草地上，两个孩子正在放风筝，风筝飞得很高，他们玩得非常开心。我觉得早上去公园锻炼身体是一个好习惯，因为早上的空气比较新鲜，运动以后，一整天都会觉得很舒服。',
        'Zhè zhāng túpiàn shàng shì zǎoshang de gōngyuán. Tàiyáng gānggāng chūlái, tiān hěn lán, tiānqì fēicháng hǎo. Túpiàn zuǒbian yǒu yī gè niánqīng de nǚháizi, tā chuānzhe hóngsè de yīfu, zhèngzài pǎobù, kàn qǐlái hěn yǒu jīngshen. Zhōngjiān yǒu yī wèi lǎo yéye, tā tóufa yǐjīng bái le, zhèng dàizhe zìjǐ de xiǎogǒu sànbù. Yòubian de cǎodì shàng, liǎng gè háizi zhèngzài fàng fēngzheng, fēngzheng fēi de hěn gāo, tāmen wán de fēicháng kāixīn. Wǒ juéde zǎoshang qù gōngyuán duànliàn shēntǐ shì yī gè hǎo xíguàn, yīnwèi zǎoshang de kōngqì bǐjiào xīnxiān, yùndòng yǐhòu, yī zhěng tiān dōu huì juéde hěn shūfu.',
      ],
      'Đề nhìn tranh nói, khoảng 2 phút. Dàn ý: (1) câu mở – tranh vẽ ở đâu, lúc nào (这张图片上是…); (2) tả từng nhóm người theo vị trí 左边/中间/右边: ai, mặc gì, đang làm gì (正在…, …着); (3) một suy đoán hợp lý (看起来…, 可能…); (4) nêu ý kiến hoặc liên hệ bản thân. Lỗi thường gặp: chỉ liệt kê đồ vật mà thiếu động từ; bịa chi tiết trái với tranh; đặt từ chỉ vị trí sau động từ theo kiểu tiếng Việt ("chạy ở bên trái"). Cụm hữu ích: 左边有…, 正在跑步/散步/放风筝, 看起来很有精神, 我觉得…是一个好习惯.',
      'Describe the picture in about 2 minutes: setting → people by position (左边/中间/右边) with 正在/着 → a reasonable guess → your opinion. Do not just list objects or invent details. Useful: 正在放风筝, 看起来很有精神, 我觉得…是一个好习惯.',
    ),
    describePicture(
      12,
      'family',
      'hskk:family-dumplings',
      '厨房里，一家四口正在包饺子。桌子左边白头发、穿紫衣服的奶奶在做饺子皮；桌子上有一碗饺子馅；中间穿红衣服、长头发的妈妈正在包饺子；桌子右边穿绿衣服的小男孩把包好的饺子放在盘子里。最右边穿蓝衣服的爸爸站在炉子旁边，手里拿着勺子，锅里冒着热气。左上方有一扇窗户。',
      [
        '这张图片上，一家四口正在厨房里包饺子。左边的奶奶头发白了，她正在做饺子皮，桌子上还有一碗饺子馅。中间的妈妈穿着红色的衣服，正在认真地包饺子。桌子右边的小男孩把包好的饺子放在盘子里。爸爸站在炉子旁边，锅里的水已经开了，他准备煮饺子。我想今天可能是周末或者节日，所以全家人一起做饭。我觉得和家人一起包饺子虽然有点累，但是非常有意思，大家一边包一边聊天，特别开心。',
        'Zhè zhāng túpiàn shàng, yī jiā sì kǒu zhèngzài chúfáng lǐ bāo jiǎozi. Zuǒbian de nǎinai tóufa bái le, tā zhèngzài zuò jiǎozi pí, zhuōzi shàng hái yǒu yī wǎn jiǎozi xiàn. Zhōngjiān de māma chuānzhe hóngsè de yīfu, zhèngzài rènzhēn de bāo jiǎozi. Zhuōzi yòubian de xiǎo nánhái bǎ bāohǎo de jiǎozi fàng zài pánzi lǐ. Bàba zhàn zài lúzi pángbiān, guō lǐ de shuǐ yǐjīng kāi le, tā zhǔnbèi zhǔ jiǎozi. Wǒ xiǎng jīntiān kěnéng shì zhōumò huòzhě jiérì, suǒyǐ quán jiā rén yīqǐ zuò fàn. Wǒ juéde hé jiārén yīqǐ bāo jiǎozi suīrán yǒudiǎn lèi, dànshì fēicháng yǒu yìsi, dàjiā yībiān bāo yībiān liáotiān, tèbié kāixīn.',
      ],
      'Đề nhìn tranh nói về một hoạt động gia đình. Dàn ý: (1) giới thiệu cảnh chung (一家四口正在…); (2) tả lần lượt từng người và việc họ làm, dùng 把 khi có động tác xử lý đồ vật (把饺子放在盘子里); (3) suy đoán lý do (可能是周末或者节日); (4) cảm nghĩ với 虽然…但是…. Lỗi thường gặp: nói 一个家人 thay cho 一家人/一家四口; câu 把 thiếu phần sau động từ (把饺子放 – thiếu 在盘子里); quên 着 khi tả trạng thái (穿着红色的衣服). Cụm hữu ích: 包饺子, 把…放在…, 准备…, 一边…一边….',
      'Set the scene (一家四口正在包饺子) → each person and action, using 把 for handling objects → a guess about the occasion → your feeling with 虽然…但是…. A 把 sentence needs something after the verb (放在盘子里).',
    ),

    // 回答问题 13–14
    answerQuestion(
      13,
      'education',
      ['你觉得在网上学习好还是在教室里学习好？为什么？', 'Nǐ juéde zài wǎngshàng xuéxí hǎo háishi zài jiàoshì lǐ xuéxí hǎo? Wèishénme?'],
      [
        '我觉得这两种学习方式各有优点，但是对我来说，在教室里学习更好。首先，在教室里可以和老师、同学面对面地交流，遇到问题的时候马上就能问老师。其次，教室里的环境比较安静，我不容易被手机影响，学得也更认真。当然，在网上学习也很方便，不用花时间坐车，时间也更自由，而且一个视频可以看好几遍。总的来说，如果有机会，我还是更愿意去教室上课，网上学习可以帮助我复习。',
        'Wǒ juéde zhè liǎng zhǒng xuéxí fāngshì gè yǒu yōudiǎn, dànshì duì wǒ lái shuō, zài jiàoshì lǐ xuéxí gèng hǎo. Shǒuxiān, zài jiàoshì lǐ kěyǐ hé lǎoshī, tóngxué miànduìmiàn de jiāoliú, yùdào wèntí de shíhou mǎshàng jiù néng wèn lǎoshī. Qícì, jiàoshì lǐ de huánjìng bǐjiào ānjìng, wǒ bù róngyì bèi shǒujī yǐngxiǎng, xué de yě gèng rènzhēn. Dāngrán, zài wǎngshàng xuéxí yě hěn fāngbiàn, bùyòng huā shíjiān zuò chē, shíjiān yě gèng zìyóu, érqiě yī gè shìpín kěyǐ kàn hǎo jǐ biàn. Zǒng de lái shuō, rúguǒ yǒu jīhuì, wǒ háishi gèng yuànyì qù jiàoshì shàngkè, wǎngshàng xuéxí kěyǐ bāngzhù wǒ fùxí.',
      ],
      'Đề nêu quan điểm, nói khoảng 2 phút. Dàn ý: (1) trả lời thẳng – chọn cách nào (对我来说…更好); (2) lý do thứ nhất (首先…); (3) lý do thứ hai và thừa nhận mặt tốt của cách còn lại (其次… / 当然…也…); (4) kết luận (总的来说…). Lỗi thường gặp: chỉ nói "cả hai đều tốt" mà không chọn; nhầm 还是 (câu hỏi lựa chọn) với 或者 (câu trần thuật); nói 我不容易被手机影响 thành 我被手机不容易影响 (sai vị trí phó từ). Cụm hữu ích: 各有优点, 对我来说, 首先/其次, 当然…也…, 总的来说.',
      'Give a clear choice first, then two reasons (首先/其次), acknowledge the other side (当然…也…) and conclude (总的来说). Do not confuse 还是 (questions) with 或者 (statements).',
    ),
    answerQuestion(
      14,
      'travel',
      ['请说说一次让你印象很深的旅行。', 'Qǐng shuōshuo yī cì ràng nǐ yìnxiàng hěn shēn de lǚxíng.'],
      [
        '我很喜欢旅行。让我印象最深的一次旅行是去年夏天和两个好朋友去海边。我们坐了六个小时的火车才到那里。第一天，我们一起在海边游泳、拍照，晚上还吃了很多海鲜，又新鲜又便宜。第二天早上，我们五点就起床去看日出，虽然有点累，但是太阳从海上慢慢升起来的时候，大家都高兴得叫了起来。这次旅行让我明白，和好朋友在一起，去什么地方都很开心。我希望以后还有机会再去一次。',
        'Wǒ hěn xǐhuan lǚxíng. Ràng wǒ yìnxiàng zuì shēn de yī cì lǚxíng shì qùnián xiàtiān hé liǎng gè hǎo péngyou qù hǎibiān. Wǒmen zuòle liù gè xiǎoshí de huǒchē cái dào nàlǐ. Dì-yī tiān, wǒmen yīqǐ zài hǎibiān yóuyǒng, pāizhào, wǎnshang hái chīle hěn duō hǎixiān, yòu xīnxiān yòu piányi. Dì-èr tiān zǎoshang, wǒmen wǔ diǎn jiù qǐchuáng qù kàn rìchū, suīrán yǒudiǎn lèi, dànshì tàiyáng cóng hǎi shàng mànmàn shēng qǐlái de shíhou, dàjiā dōu gāoxìng de jiàole qǐlái. Zhè cì lǚxíng ràng wǒ míngbai, hé hǎo péngyou zài yīqǐ, qù shénme dìfang dōu hěn kāixīn. Wǒ xīwàng yǐhòu hái yǒu jīhuì zài qù yī cì.',
      ],
      'Đề kể một trải nghiệm. Dàn ý: (1) giới thiệu chuyến đi – khi nào, đi đâu, với ai; (2) kể 2 sự việc theo thứ tự (第一天… 第二天…); (3) chi tiết đáng nhớ nhất và cảm xúc lúc đó; (4) điều rút ra hoặc mong muốn. Dùng 了 cho việc đã xảy ra, 才/就 để nhấn thời gian. Lỗi thường gặp: đặt thời gian sau động từ (我们起床五点 – sai); dùng 很 trước động từ (我很去旅行 – sai); quên lượng từ (六个小时). Cụm hữu ích: 让我印象最深的是…, 坐了…个小时的火车, 虽然…但是…, 这次旅行让我明白….',
      'Tell the story: when/where/with whom → two events in order (第一天/第二天) → the most memorable moment and feeling → what you learned. Use 了 for completed actions and keep time words before the verb.',
    ),
  ],
};
