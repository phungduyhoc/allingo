import type { CjkShadowingSet } from './speaking-types.js';

/**
 * D8 – 4 bộ shadowing tiếng Nhật (N3) / tiếng Trung (HSK 3) tự biên soạn, mỗi bộ 8 câu nói tự nhiên. ja: `reading` là câu có ruby
 * `{漢字|かな}` trên mọi từ có kanji (rubyToPlain(reading) === text); zh: `reading` là pinyin có dấu thanh của cả câu, tách theo
 * từ, 一/不 ghi theo biến điệu như giáo trình HSK. Giọng Azure Neural: tiền tố locale quyết định locale chấm phát âm.
 */
export const CJK_SHADOWING_SETS: CjkShadowingSet[] = [
  {
    key: 'cjk-shadow-ja-daily-conversation',
    program: 'jlpt',
    language: 'ja',
    voice: 'ja-JP-NanamiNeural',
    level: 'N3',
    title: { vi: 'Hội thoại hằng ngày – chào hỏi và rủ rê', en: 'Everyday conversation – greetings and invitations' },
    category: 'daily-conversation',
    sentences: [
      {
        text: 'おはようございます。今日はいい天気ですね。',
        reading: 'おはようございます。{今日|きょう}はいい{天気|てんき}ですね。',
        vi: 'Chào buổi sáng. Hôm nay trời đẹp nhỉ.',
      },
      {
        text: '週末はどこかへ出かけましたか。',
        reading: '{週末|しゅうまつ}はどこかへ{出|で}かけましたか。',
        vi: 'Cuối tuần bạn có đi đâu chơi không?',
      },
      {
        text: '駅前に新しいパン屋ができたそうですよ。',
        reading: '{駅前|えきまえ}に{新|あたら}しいパン{屋|や}ができたそうですよ。',
        vi: 'Nghe nói trước ga mới mở một tiệm bánh mì đấy.',
      },
      {
        text: 'よかったら、今度一緒に行きませんか。',
        reading: 'よかったら、{今度|こんど}{一緒|いっしょ}に{行|い}きませんか。',
        vi: 'Nếu được thì lần tới mình cùng đi nhé?',
      },
      {
        text: '最近、寒くなってきましたね。',
        reading: '{最近|さいきん}、{寒|さむ}くなってきましたね。',
        vi: 'Dạo này trời bắt đầu lạnh rồi nhỉ.',
      },
      {
        text: '風邪をひかないように気をつけてください。',
        reading: '{風邪|かぜ}をひかないように{気|き}をつけてください。',
        vi: 'Bạn nhớ giữ gìn kẻo bị cảm nhé.',
      },
      {
        text: 'すみません、もう一度言っていただけますか。',
        reading: 'すみません、もう{一度|いちど}{言|い}っていただけますか。',
        vi: 'Xin lỗi, bạn có thể nói lại một lần nữa được không?',
      },
      {
        text: 'じゃあ、また明日。気をつけて帰ってね。',
        reading: 'じゃあ、また{明日|あした}。{気|き}をつけて{帰|かえ}ってね。',
        vi: 'Vậy mai gặp lại nhé. Về cẩn thận nha.',
      },
    ],
  },
  {
    key: 'cjk-shadow-ja-workplace',
    program: 'jlpt',
    language: 'ja',
    voice: 'ja-JP-KeitaNeural',
    level: 'N3',
    title: { vi: 'Nơi làm việc – báo cáo, xin phép và gọi điện', en: 'At work – reports, requests and phone calls' },
    category: 'workplace',
    sentences: [
      {
        text: 'お疲れさまです。会議の資料ができました。',
        reading: 'お{疲|つか}れさまです。{会議|かいぎ}の{資料|しりょう}ができました。',
        vi: 'Anh/chị vất vả rồi ạ. Tài liệu cuộc họp đã xong rồi ạ.',
      },
      {
        text: 'お時間のあるときに、確認していただけますか。',
        reading: 'お{時間|じかん}のあるときに、{確認|かくにん}していただけますか。',
        vi: 'Khi nào anh/chị có thời gian, xem lại giúp em được không ạ?',
      },
      {
        text: '明日の打ち合わせは何時からでしたか。',
        reading: '{明日|あした}の{打|う}ち{合|あ}わせは{何時|なんじ}からでしたか。',
        vi: 'Buổi họp bàn ngày mai bắt đầu lúc mấy giờ ấy ạ?',
      },
      {
        text: '電車が止まっているので、十分ほど遅れそうです。',
        reading: '{電車|でんしゃ}が{止|と}まっているので、{十分|じゅっぷん}ほど{遅|おく}れそうです。',
        vi: 'Tàu đang dừng nên chắc em sẽ đến muộn khoảng mười phút.',
      },
      {
        text: '田中はただいま席を外しております。',
        reading: '{田中|たなか}はただいま{席|せき}を{外|はず}しております。',
        vi: 'Anh Tanaka hiện không có ở chỗ ngồi ạ (nói với khách, không dùng さん cho người cùng công ty).',
      },
      {
        text: '戻りましたら、こちらからお電話いたします。',
        reading: '{戻|もど}りましたら、こちらからお{電話|でんわ}いたします。',
        vi: 'Khi anh ấy quay lại, bên tôi sẽ gọi điện lại cho quý khách.',
      },
      {
        text: 'この件について、少しご相談したいことがあります。',
        reading: 'この{件|けん}について、{少|すこ}しご{相談|そうだん}したいことがあります。',
        vi: 'Về việc này, em có chút chuyện muốn xin ý kiến anh/chị.',
      },
      {
        text: '今日はお先に失礼します。',
        reading: '{今日|きょう}はお{先|さき}に{失礼|しつれい}します。',
        vi: 'Hôm nay em xin phép về trước ạ.',
      },
    ],
  },
  {
    key: 'cjk-shadow-zh-daily-conversation',
    program: 'hsk',
    language: 'zh',
    voice: 'zh-CN-XiaoxiaoNeural',
    level: '3',
    title: { vi: 'Hội thoại hằng ngày – sinh hoạt và thời tiết', en: 'Everyday conversation – routines and weather' },
    category: 'daily-conversation',
    sentences: [
      {
        text: '你今天早上几点起床的？',
        reading: 'Nǐ jīntiān zǎoshang jǐ diǎn qǐchuáng de?',
        vi: 'Sáng nay bạn dậy lúc mấy giờ?',
      },
      {
        text: '我昨天晚上看电视看到很晚。',
        reading: 'Wǒ zuótiān wǎnshang kàn diànshì kàn dào hěn wǎn.',
        vi: 'Tối qua tôi xem tivi đến tận khuya.',
      },
      {
        text: '周末你想去哪儿玩？',
        reading: 'Zhōumò nǐ xiǎng qù nǎr wán?',
        vi: 'Cuối tuần bạn muốn đi đâu chơi?',
      },
      {
        text: '我们一起去公园跑步吧。',
        reading: 'Wǒmen yìqǐ qù gōngyuán pǎobù ba.',
        vi: 'Chúng mình cùng ra công viên chạy bộ nhé.',
      },
      {
        text: '外面下雨了，别忘了带伞。',
        reading: 'Wàimiàn xià yǔ le, bié wàng le dài sǎn.',
        vi: 'Ngoài trời mưa rồi, đừng quên mang ô nhé.',
      },
      {
        text: '这个菜有点儿甜，你喜欢吗？',
        reading: 'Zhège cài yǒudiǎnr tián, nǐ xǐhuan ma?',
        vi: 'Món này hơi ngọt, bạn có thích không?',
      },
      {
        text: '我最近工作很忙，没有时间休息。',
        reading: 'Wǒ zuìjìn gōngzuò hěn máng, méiyǒu shíjiān xiūxi.',
        vi: 'Dạo này tôi bận việc lắm, không có thời gian nghỉ ngơi.',
      },
      {
        text: '你的汉语说得越来越好了！',
        reading: 'Nǐ de Hànyǔ shuō de yuè lái yuè hǎo le!',
        vi: 'Tiếng Trung của bạn ngày càng giỏi rồi!',
      },
    ],
  },
  {
    key: 'cjk-shadow-zh-travel',
    program: 'hsk',
    language: 'zh',
    voice: 'zh-CN-YunxiNeural',
    level: '3',
    title: { vi: 'Du lịch – hỏi đường, mua vé và khách sạn', en: 'Travel – directions, tickets and hotels' },
    category: 'travel',
    sentences: [
      {
        text: '请问，火车站怎么走？',
        reading: 'Qǐngwèn, huǒchēzhàn zěnme zǒu?',
        vi: 'Xin hỏi, đến ga tàu hỏa đi đường nào?',
      },
      {
        text: '从这儿一直往前走，就到了。',
        reading: 'Cóng zhèr yìzhí wǎng qián zǒu, jiù dào le.',
        vi: 'Từ đây cứ đi thẳng về phía trước là đến.',
      },
      {
        text: '我想买两张去上海的票。',
        reading: 'Wǒ xiǎng mǎi liǎng zhāng qù Shànghǎi de piào.',
        vi: 'Tôi muốn mua hai vé đi Thượng Hải.',
      },
      {
        text: '我们的飞机几点起飞？',
        reading: 'Wǒmen de fēijī jǐ diǎn qǐfēi?',
        vi: 'Máy bay của chúng ta mấy giờ cất cánh?',
      },
      {
        text: '这家宾馆离机场很近，非常方便。',
        reading: 'Zhè jiā bīnguǎn lí jīchǎng hěn jìn, fēicháng fāngbiàn.',
        vi: 'Khách sạn này gần sân bay, rất tiện.',
      },
      {
        text: '我的行李箱太重了，你能帮我一下吗？',
        reading: 'Wǒ de xínglixiāng tài zhòng le, nǐ néng bāng wǒ yíxià ma?',
        vi: 'Vali của tôi nặng quá, bạn giúp tôi một chút được không?',
      },
      {
        text: '服务员，请给我们一张地图。',
        reading: 'Fúwùyuán, qǐng gěi wǒmen yì zhāng dìtú.',
        vi: 'Anh/chị phục vụ ơi, cho chúng tôi xin một tấm bản đồ.',
      },
      {
        text: '这里真漂亮，我们一起照张相吧！',
        reading: 'Zhèlǐ zhēn piàoliang, wǒmen yìqǐ zhào zhāng xiàng ba!',
        vi: 'Ở đây đẹp quá, chúng mình cùng chụp một tấm ảnh nhé!',
      },
    ],
  },
];
