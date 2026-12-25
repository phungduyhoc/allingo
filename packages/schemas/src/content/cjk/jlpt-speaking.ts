import type { JlptSpeakingSource } from './speaking-types.js';

/**
 * D8 – 12 bài luyện nói JLPT N3 tự biên soạn (JLPT thật không thi nói – đây là bài luyện tập): 音読 ×4 · 自己紹介 ×2 · 場面会話 ×4
 * · 聞いて話す ×2. Mọi từ có kanji đều chú âm `{漢字|かな}`, okurigana để ngoài ngoặc (`{食|た}べる`). Tên nhân vật hư cấu; chờ
 * người bản ngữ duyệt (A360).
 */

const READ_ALOUD = '{次|つぎ}の{文章|ぶんしょう}を{声|こえ}に{出|だ}して{読|よ}んでください。';

/** read_aloud: bài mẫu chính là đoạn cần đọc */
const readAloud = (
  nn: string,
  topic: string,
  title: JlptSpeakingSource['title'],
  text: string,
  explanation: JlptSpeakingSource['explanation'],
): JlptSpeakingSource => ({
  key: `jlpt-n3-speak-read-${nn}`,
  level: 'N3',
  task: 'read_aloud',
  topic,
  title,
  instruction: READ_ALOUD,
  reading_text: text,
  prep_sec: 30,
  response_sec: 45,
  model_answer: text,
  explanation,
});

export const JLPT_SPEAKING_N3: JlptSpeakingSource[] = [
  // ── 音読 (read_aloud) ──────────────────────────────────────────────────────────────────────────────────────────────
  readAloud(
    '01',
    'daily-life',
    { vi: 'Đọc to – Buổi sáng đi làm', en: 'Read aloud – My morning commute' },
    '{私|わたし}は{毎朝|まいあさ}{七時|しちじ}に{起|お}きて、{駅|えき}まで{歩|ある}いて{行|い}きます。{電車|でんしゃ}はいつも{混|こ}んでいますが、{本|ほん}を{読|よ}む{時間|じかん}があるので、{通勤|つうきん}はあまり{嫌|いや}ではありません。{週末|しゅうまつ}は{近所|きんじょ}の{公園|こうえん}でゆっくり{散歩|さんぽ}するのが{楽|たの}しみです。',
    {
      vi: 'Đánh giá phát âm (trường âm, âm ngắt っ, âm mũi ん), chỗ ngắt nghỉ và độ trôi chảy khi đọc to. Cách đọc: ngắt nhẹ ở dấu 、, ngắt dài hơn ở 。; đọc liền cả cụm như 歩いて行きます, いつも混んでいますが. Lỗi hay gặp của người Việt: đọc 通勤 thành “tsukin” (mất trường âm つう), đọc 七時 thành “nanaji” (đúng là しちじ), nhấn mạnh từng âm tiết như tiếng Việt. Giữ cao độ đều, hạ giọng tự nhiên ở cuối câu ます/です.',
      en: 'Assesses pronunciation (long vowels, small っ, ん), pausing and fluency. Pause briefly at 、 and longer at 。; keep つう in 通勤 long and read 七時 as しちじ.',
    },
  ),
  readAloud(
    '02',
    'work-notice',
    { vi: 'Đọc to – Thông báo đặt phòng họp', en: 'Read aloud – Meeting room booking notice' },
    '{来週|らいしゅう}の{月曜日|げつようび}から、{会議室|かいぎしつ}の{予約|よやく}{方法|ほうほう}が{変|か}わります。これからは{紙|かみ}に{書|か}くのではなく、{社内|しゃない}のシステムで{予約|よやく}してください。{分|わ}からないことがあれば、{総務課|そうむか}の{山本|やまもと}さんに{聞|き}いてください。',
    {
      vi: 'Đánh giá khả năng đọc rõ một thông báo nơi công sở: tốc độ vừa phải, ngắt đúng chỗ, đọc chuẩn từ Hán–Nhật. Chú ý 会議室 (かいぎしつ – し gần như vô thanh), 予約方法 (よやくほうほう – hai trường âm ほう), 総務課 (そうむか). Cụm “紙に書くのではなく” là chỗ nhấn ý, đọc chậm và rõ. Lỗi hay gặp: rút ほう thành ほ, đọc しゃない thành “sanai”, ngắt giữa từ ghép (会議|室). Mẹo: nghe giọng mẫu trước rồi đánh dấu chỗ ngắt.',
      en: 'Assesses clear delivery of a workplace notice: keep both long vowels in 予約方法, devoice し in 会議室 lightly and do not split compounds.',
    },
  ),
  readAloud(
    '03',
    'hobby-cooking',
    { vi: 'Đọc to – Tôi bắt đầu học nấu ăn', en: 'Read aloud – Learning to cook' },
    '{最近|さいきん}、{料理|りょうり}を{習|なら}い{始|はじ}めました。{初|はじ}めは{野菜|やさい}を{切|き}るのにも{時間|じかん}がかかりましたが、{今|いま}では{簡単|かんたん}な{料理|りょうり}なら{三十分|さんじゅっぷん}ぐらいで{作|つく}れます。{来月|らいげつ}は{友|とも}だちを{家|いえ}に{呼|よ}んで、{自分|じぶん}で{作|つく}った{料理|りょうり}を{食|た}べてもらうつもりです。',
    {
      vi: 'Đánh giá nhịp đọc theo mora trong đoạn kể chuyện có nhiều động từ ghép (習い始めました, 作れます, 食べてもらう). Chú ý âm ngắt trong 三十分 (さんじゅっぷん) và 作った (つくった), trường âm trong 料理 (りょうり – đừng đọc “riori”). Người Việt hay đọc つ thành “chư” và bỏ trường âm. Mỗi kana là một phách; っ và trường âm cũng chiếm trọn một phách, không nuốt mất.',
      en: 'Assesses mora timing in a personal narrative: hold the small っ in 三十分 and 作った, keep the long vowel in 料理 and pronounce つ as “tsu”, not “chu”.',
    },
  ),
  readAloud(
    '04',
    'part-time-job',
    { vi: 'Đọc to – Công việc làm thêm ở nhà hàng', en: 'Read aloud – My part-time job' },
    '{私|わたし}は{週|しゅう}に{三回|さんかい}、{駅前|えきまえ}のレストランでアルバイトをしています。{最初|さいしょ}は{敬語|けいご}が{難|むずか}しくて、お{客様|きゃくさま}と{話|はな}すときはいつも{緊張|きんちょう}していました。でも、{店長|てんちょう}や{先輩|せんぱい}が{丁寧|ていねい}に{教|おし}えてくれたので、{今|いま}は{楽|たの}しく{働|はたら}いています。',
    {
      vi: 'Đánh giá phát âm âm ghép (拗音) và chỗ chuyển ý: 緊張 (きんちょう), お客様 (おきゃくさま), 店長 (てんちょう), 丁寧 (ていねい – người Nhật thường đọc gần “tê-nê”). Ngừng rõ sau “でも、” vì đó là chỗ đổi ý. Lỗi hay gặp: lẫn ちょう với “chô” ngắn, đọc 難しくて quá nhanh thành “muzukashite”, đọc rời từng chữ Hán. Mẹo: shadowing từng câu ba lần rồi mới đọc cả đoạn.',
      en: 'Assesses contracted sounds (きゃ, ちょう) and the pause at the turn “でも、”. Articulate 難しくて fully and keep ちょう long. Shadow each sentence three times before reading the whole passage.',
    },
  ),

  // ── 自己紹介 (self_intro) ──────────────────────────────────────────────────────────────────────────────────────────
  {
    key: 'jlpt-n3-speak-intro-01',
    level: 'N3',
    task: 'self_intro',
    topic: 'new-workplace',
    title: { vi: 'Giới thiệu bản thân – Ngày đầu ở công ty mới', en: 'Self-introduction – First day at a new company' },
    instruction:
      '{新|あたら}しい{職場|しょくば}で、{同僚|どうりょう}の{前|まえ}で{自己紹介|じこしょうかい}をしてください。',
    points: [
      '{名前|なまえ}と{出身|しゅっしん}',
      '{前|まえ}の{仕事|しごと}の{経験|けいけん}',
      'この{会社|かいしゃ}で{担当|たんとう}する{仕事|しごと}',
      '{趣味|しゅみ}や{休|やす}みの{日|ひ}の{過|す}ごし{方|かた}',
      '{最後|さいご}のあいさつ',
    ],
    prep_sec: 30,
    response_sec: 60,
    model_answer:
      'はじめまして。グエン・ミン・アンと{申|もう}します。ベトナムのハノイから{参|まい}りました。ベトナムでは{三年間|さんねんかん}、IT{企業|きぎょう}でエンジニアとして{働|はたら}いていました。こちらでは{開発部|かいはつぶ}で、スマートフォンのアプリの{開発|かいはつ}を{担当|たんとう}いたします。{日本語|にほんご}はまだ{勉強中|べんきょうちゅう}なので、いろいろ{質問|しつもん}させていただくかもしれません。{趣味|しゅみ}は{写真|しゃしん}を{撮|と}ることで、{休|やす}みの{日|ひ}はよくカメラを{持|も}って{町|まち}を{歩|ある}いています。{一日|いちにち}も{早|はや}く{仕事|しごと}に{慣|な}れるように{頑張|がんば}りますので、どうぞよろしくお{願|ねが}いいたします。',
    explanation: {
      vi: 'Đánh giá giới thiệu bản thân trang trọng ở nơi làm việc: đủ 5 ý, đúng thứ tự, dùng khiêm nhường ngữ phù hợp. Dàn ý: chào → tên (〜と申します) → quê (〜から参りました) → kinh nghiệm → việc phụ trách → sở thích → câu kết. Nói về mình dùng 申します, 参りました, いたします; không thêm さん sau tên mình. Lỗi hay gặp của người Việt: lặp 私は ở mọi câu; dịch thẳng “Tôi tên là…” thành 私の名前は〜です (đúng ngữ pháp nhưng kém tự nhiên khi chào đồng nghiệp); quên câu よろしくお願いいたします. Mẫu hữu ích: 〜として働いていました, 〜を担当いたします, 一日も早く〜ように頑張ります.',
      en: 'Assesses a formal workplace self-introduction covering all five points with humble forms (申します, 参りました, いたします). Avoid repeating 私は and always close with よろしくお願いいたします.',
    },
  },
  {
    key: 'jlpt-n3-speak-intro-02',
    level: 'N3',
    task: 'self_intro',
    topic: 'homestay',
    title: { vi: 'Giới thiệu bản thân – Gặp gia đình homestay', en: 'Self-introduction – Meeting a host family' },
    instruction: 'ホームステイ{先|さき}の{家族|かぞく}に、{自己紹介|じこしょうかい}をしてください。',
    points: [
      '{名前|なまえ}と{呼|よ}んでほしい{名前|なまえ}',
      '{出身|しゅっしん}と{家族|かぞく}',
      '{日本|にほん}に{来|き}た{目的|もくてき}',
      '{好|す}きな{食|た}べ{物|もの}と{苦手|にがて}な{食|た}べ{物|もの}',
      'ホストファミリーと{一緒|いっしょ}にしたいこと',
    ],
    prep_sec: 30,
    response_sec: 60,
    model_answer:
      'はじめまして。チャン・ティ・タオです。{今日|きょう}からお{世話|せわ}になります。タオと{呼|よ}んでください。ベトナムのダナンから{来|き}ました。{家族|かぞく}は{両親|りょうしん}と{弟|おとうと}が{一人|ひとり}います。{日本|にほん}の{大学|だいがく}で{半年間|はんとしかん}、{日本語|にほんご}と{日本|にほん}の{文化|ぶんか}を{勉強|べんきょう}するために{来|き}ました。{日本|にほん}の{料理|りょうり}は{何|なん}でも{好|す}きですが、{納豆|なっとう}だけはまだ{少|すこ}し{苦手|にがて}です。{料理|りょうり}をするのが{好|す}きなので、ぜひ{一緒|いっしょ}に{料理|りょうり}を{作|つく}りたいです。ベトナム{料理|りょうり}も{作|つく}りますね。{分|わ}からないことがたくさんあると{思|おも}いますが、どうぞよろしくお{願|ねが}いします。',
    explanation: {
      vi: 'Đánh giá giới thiệu bản thân thân thiện nhưng lịch sự với gia đình chủ nhà: dùng thể です/ます, không cần khiêm nhường ngữ nặng như ở công ty. Dàn ý: chào + お世話になります → tên và tên muốn được gọi → quê, gia đình → mục đích sang Nhật → món thích / chưa quen → điều muốn cùng làm → câu kết. Nói “まだ少し苦手です” thay vì “嫌いです” để mềm mại, nhất là khi nói về món ăn của chủ nhà. Lỗi hay gặp: quên trợ từ が trong 弟が一人います; dùng sai thì (勉強するために来ます thay vì 来ました). Mẫu hữu ích: 〜と呼んでください, 〜するために来ました, ぜひ一緒に〜たいです.',
      en: 'Assesses a warm but polite self-introduction to a host family in です/ます form. Soften dislikes with まだ少し苦手です and say what you would like to do together.',
    },
  },

  // ── 場面会話 (situational) ─────────────────────────────────────────────────────────────────────────────────────────
  {
    key: 'jlpt-n3-speak-situation-01',
    level: 'N3',
    task: 'situational',
    topic: 'ask-permission-boss',
    title: { vi: 'Tình huống – Xin sếp nghỉ buổi chiều', en: 'Situation – Asking your manager for an afternoon off' },
    instruction: '{上司|じょうし}に{丁寧|ていねい}にお{願|ねが}いしてください。',
    situation:
      '{来週|らいしゅう}の{金曜日|きんようび}、{市役所|しやくしょ}で{在留|ざいりゅう}カードの{手続|てつづ}きをしなければなりません。{窓口|まどぐち}は{平日|へいじつ}しか{開|あ}いていないので、{午後|ごご}から{休|やす}みを{取|と}りたいです。',
    listener: '{上司|じょうし}（{田中|たなか}{部長|ぶちょう}）',
    prep_sec: 30,
    response_sec: 45,
    model_answer:
      '{田中|たなか}{部長|ぶちょう}、{今|いま}ちょっとよろしいでしょうか。{実|じつ}は、{来週|らいしゅう}の{金曜日|きんようび}に{市役所|しやくしょ}で{在留|ざいりゅう}カードの{手続|てつづ}きをしなければならないんです。{窓口|まどぐち}が{平日|へいじつ}しか{開|あ}いていないので、{午後|ごご}からお{休|やす}みをいただいてもよろしいでしょうか。{急|いそ}ぎの{仕事|しごと}は{午前中|ごぜんちゅう}に{終|お}わらせておきます。ご{迷惑|めいわく}をおかけしますが、よろしくお{願|ねが}いいたします。',
    explanation: {
      vi: 'Đánh giá khả năng xin phép cấp trên: mở lời, nêu lý do, đưa đề nghị cụ thể, cam kết xử lý công việc, kết lịch sự. Dàn ý: gọi + xin thời gian (今ちょっとよろしいでしょうか) → 実は〜んです (lý do) → お休みをいただいてもよろしいでしょうか → phương án cho công việc → ご迷惑をおかけしますが、よろしくお願いいたします. Dùng khiêm nhường ngữ cho hành động của mình (いただく, いたす). Lỗi hay gặp của người Việt: dùng 〜てください với sếp (nghe như ra lệnh); chỉ nói 休んでもいいですか (quá thường); lẫn tôn kính ngữ và khiêm nhường ngữ (部長が申しました ✗ → おっしゃいました).',
      en: 'Assesses asking a superior for permission: get attention, explain with 実は〜んです, request with お休みをいただいてもよろしいでしょうか, offer a plan for your work and close politely. Never use 〜てください to a boss.',
    },
  },
  {
    key: 'jlpt-n3-speak-situation-02',
    level: 'N3',
    task: 'situational',
    topic: 'apologize-customer',
    title: {
      vi: 'Tình huống – Xin lỗi khách vì mang nhầm món',
      en: 'Situation – Apologising to a customer for a wrong dish',
    },
    instruction: 'お{客様|きゃくさま}に{謝|あやま}って、これからの{対応|たいおう}を{説明|せつめい}してください。',
    situation:
      'あなたはレストランの{店員|てんいん}です。お{客様|きゃくさま}が{注文|ちゅうもん}したものと{違|ちが}う{料理|りょうり}を{運|はこ}んでしまいました。{正|ただ}しい{料理|りょうり}ができるまで、{十分|じゅっぷん}ぐらいかかります。',
    listener: 'お{客様|きゃくさま}',
    prep_sec: 30,
    response_sec: 45,
    model_answer:
      '{大変|たいへん}{申|もう}し{訳|わけ}ございません。こちらはご{注文|ちゅうもん}のお{料理|りょうり}ではございませんでした。{私|わたくし}の{確認|かくにん}{不足|ぶそく}です。すぐにご{注文|ちゅうもん}のお{料理|りょうり}をお{作|つく}りいたしますが、{十分|じゅっぷん}ほどお{時間|じかん}をいただいてもよろしいでしょうか。お{待|ま}たせしてしまいますので、よろしければお{飲|の}み{物|もの}をサービスさせていただきます。{本当|ほんとう}に{申|もう}し{訳|わけ}ございませんでした。',
    explanation: {
      vi: 'Đánh giá xin lỗi khách bằng ngôn ngữ phục vụ (接客敬語): nhận lỗi → giải thích ngắn → phương án và thời gian chờ → bù đắp (nếu có) → xin lỗi lần nữa. Dùng 大変申し訳ございません, ございます, お〜いたします, 〜ていただいてもよろしいでしょうか; xưng 私（わたくし）. Lỗi hay gặp: dùng ごめんなさい hoặc chỉ すみません với khách (quá nhẹ, thân mật); đổ lỗi cho bếp; quên báo thời gian chờ. Mẫu hữu ích: 確認不足でした, すぐにお持ちいたします, 少々お待ちいただけますでしょうか, よろしければ〜させていただきます.',
      en: 'Assesses a customer-service apology: admit the mistake, give the fix and waiting time, apologise again. Use 申し訳ございません and humble forms; ごめんなさい is too casual for customers.',
    },
  },
  {
    key: 'jlpt-n3-speak-situation-03',
    level: 'N3',
    task: 'situational',
    topic: 'decline-invitation',
    title: {
      vi: 'Tình huống – Từ chối lời rủ xem phim của bạn',
      en: 'Situation – Turning down a friend’s movie invitation',
    },
    instruction: '{友|とも}だちに{断|ことわ}って、{別|べつ}の{日|ひ}を{提案|ていあん}してください。',
    situation:
      '{友|とも}だちの{健太|けんた}さんから、{今週|こんしゅう}の{土曜日|どようび}に{映画|えいが}を{見|み}に{行|い}こうと{誘|さそ}われました。でも、その{日|ひ}は{一日中|いちにちじゅう}アルバイトがあります。{日曜日|にちようび}の{午後|ごご}なら{空|あ}いています。',
    listener: '{友|とも}だち（{健太|けんた}さん）',
    prep_sec: 30,
    response_sec: 45,
    model_answer:
      '{健太|けんた}、{誘|さそ}ってくれてありがとう。すごく{行|い}きたいんだけど、{土曜日|どようび}は{一日中|いちにちじゅう}バイトが{入|はい}ってて、{行|い}けないんだ。ごめんね。{日曜日|にちようび}の{午後|ごご}なら{空|あ}いてるんだけど、どうかな。もし{日曜|にちよう}が{無理|むり}だったら、{来週|らいしゅう}の{金曜日|きんようび}の{夜|よる}でもいいよ。{見|み}たかった{映画|えいが}だから、{楽|たの}しみにしてるね。',
    explanation: {
      vi: 'Đánh giá từ chối lời mời của bạn một cách khéo léo bằng thể thường (タメ口): cảm ơn → tiếc → lý do → xin lỗi → đề nghị ngày khác. Dùng 〜んだけど, 〜てて (rút gọn của 〜ていて), どうかな, 〜でもいいよ. Lỗi hay gặp của người Việt: nói thẳng 行きません / いいえ (nghe lạnh lùng); trộn です/ます với thể thường trong cùng một lượt nói; không đưa phương án thay thế khiến bạn tưởng mình không muốn đi. Mẫu hữu ích: 誘ってくれてありがとう, 行きたいんだけど〜, 〜なら空いてるんだけど、どうかな.',
      en: 'Assesses declining a friend’s invitation in casual speech: thank, give a reason with 〜んだけど, apologise and propose another day. Avoid a blunt 行きません and do not mix です/ます with plain forms.',
    },
  },
  {
    key: 'jlpt-n3-speak-situation-04',
    level: 'N3',
    task: 'situational',
    topic: 'lost-item-station',
    title: {
      vi: 'Tình huống – Nhờ nhân viên nhà ga tìm túi bỏ quên',
      en: 'Situation – Asking station staff about a lost bag',
    },
    instruction: '{駅員|えきいん}さんに{事情|じじょう}を{説明|せつめい}して、{助|たす}けを{頼|たの}んでください。',
    situation:
      '{電車|でんしゃ}を{降|お}りたあとで、{車内|しゃない}にかばんを{忘|わす}れたことに{気|き}がつきました。{黒|くろ}くて{小|ちい}さいリュックで、{中|なか}に{財布|さいふ}が{入|はい}っています。',
    listener: '{駅員|えきいん}',
    prep_sec: 30,
    response_sec: 45,
    model_answer:
      'すみません、ちょっとよろしいですか。{今|いま}{降|お}りた{電車|でんしゃ}の{中|なか}に、かばんを{忘|わす}れてしまったんです。{十時|じゅうじ}{十五分|じゅうごふん}ごろにこの{駅|えき}に{着|つ}いた{電車|でんしゃ}で、{前|まえ}から{三両目|さんりょうめ}に{乗|の}っていました。{黒|くろ}くて{小|ちい}さいリュックで、{中|なか}に{財布|さいふ}と{手帳|てちょう}が{入|はい}っています。{調|しら}べていただけないでしょうか。',
    explanation: {
      vi: 'Đánh giá nhờ người lạ giúp bằng thể lịch sự (丁寧語) kèm mô tả cụ thể: lúc nào, chuyến nào, toa nào, đồ vật trông ra sao, bên trong có gì. Mở đầu bằng すみません、ちょっとよろしいですか; nhờ bằng 〜ていただけないでしょうか hoặc 〜ていただけると助かります. Lỗi hay gặp của người Việt: vào thẳng vấn đề không có câu mở đầu; mô tả mơ hồ (chỉ nói “túi màu đen”); lặp 〜てください nhiều lần nghe như ra lệnh. Mẫu hữu ích: 〜を忘れてしまったんです, 〜ごろに着いた電車で, 前から〜両目, 見つかったらご連絡いただけますか.',
      en: 'Assesses asking station staff for help in polite Japanese with concrete details (time, train car, item, contents). Open with すみません and make the request with 〜ていただけないでしょうか.',
    },
  },

  // ── 聞いて話す (retell) ────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: 'jlpt-n3-speak-retell-01',
    level: 'N3',
    task: 'retell',
    topic: 'story-hiking',
    title: { vi: 'Nghe và kể lại – Lần đầu leo núi một mình', en: 'Listen and retell – A first solo hike' },
    instruction: '{話|はなし}を{聞|き}いて、その{内容|ないよう}を{自分|じぶん}の{言葉|ことば}で{話|はな}してください。',
    listen_text:
      '{先週|せんしゅう}の{日曜日|にちようび}、{山田|やまだ}さんは{初|はじ}めて{一人|ひとり}で{山|やま}に{登|のぼ}りました。{天気|てんき}は{良|よ}かったのですが、{途中|とちゅう}で{道|みち}を{間違|まちが}えてしまいました。{困|こま}っていると、{犬|いぬ}を{連|つ}れたおじいさんが{正|ただ}しい{道|みち}を{教|おし}えてくれました。{山|やま}の{上|うえ}から{見|み}た{景色|けしき}はとてもきれいで、{山田|やまだ}さんは{次|つぎ}は{家族|かぞく}と{来|き}たいと{思|おも}いました。',
    prep_sec: 20,
    response_sec: 60,
    model_answer:
      '{山田|やまだ}さんは{先週|せんしゅう}の{日曜日|にちようび}に、{初|はじ}めて{一人|ひとり}で{山登|やまのぼ}りをしました。{天気|てんき}はよかったんですが、{途中|とちゅう}で{道|みち}が{分|わ}からなくなってしまったそうです。そのとき、{犬|いぬ}の{散歩|さんぽ}をしていたおじいさんが{道|みち}を{教|おし}えてくれました。{山|やま}の{上|うえ}からの{景色|けしき}がとてもきれいだったので、{山田|やまだ}さんは{今度|こんど}は{家族|かぞく}と{一緒|いっしょ}に{来|き}たいと{思|おも}ったそうです。',
    explanation: {
      vi: 'Đánh giá nghe hiểu và kể lại: đủ ý chính (ai, khi nào, chuyện gì xảy ra, ai giúp, kết thúc), đúng trình tự thời gian, dùng lời của mình. Dàn ý: bối cảnh → sự cố (lạc đường) → được giúp → cảm nghĩ và dự định. Dùng 〜そうです để báo lại điều nghe được, giữ thì quá khứ nhất quán. Lỗi hay gặp của người Việt: cố thuộc nguyên văn rồi bỏ dở giữa chừng; bỏ chi tiết “lần đầu, một mình”; nói 教えてもらいました và 教えてくれました lẫn lộn chủ ngữ. Mẫu hữu ích: 〜ていると、〜が〜てくれました, 今度は〜たいと思ったそうです.',
      en: 'Assesses listening comprehension and retelling: cover who, when, the problem, the help and the ending in order, in your own words, using 〜そうです for reported content.',
    },
  },
  {
    key: 'jlpt-n3-speak-retell-02',
    level: 'N3',
    task: 'retell',
    topic: 'announcement-library',
    title: { vi: 'Nghe và kể lại – Thông báo của thư viện', en: 'Listen and retell – A library announcement' },
    instruction:
      'お{知|し}らせを{聞|き}いて、{内容|ないよう}を{友|とも}だちに{伝|つた}えるように{話|はな}してください。',
    listen_text:
      '{市立|しりつ}{図書館|としょかん}からのお{知|し}らせです。{来月|らいげつ}の{一日|ついたち}から{十日|とおか}まで、{建物|たてもの}の{工事|こうじ}のため、{図書館|としょかん}はお{休|やす}みになります。その{間|あいだ}、{本|ほん}の{返却|へんきゃく}は{入口|いりぐち}の{横|よこ}にある{返却|へんきゃく}ポストをご{利用|りよう}ください。また、{十一日|じゅういちにち}からは、{開館|かいかん}{時間|じかん}が{夜|よる}{八時|はちじ}まで{延|の}びます。',
    prep_sec: 20,
    response_sec: 60,
    model_answer:
      '{市立|しりつ}{図書館|としょかん}のお{知|し}らせだったよ。{来月|らいげつ}の{一日|ついたち}から{十日|とおか}までは、{工事|こうじ}があるから{図書館|としょかん}が{休|やす}みになるんだって。その{間|あいだ}に{本|ほん}を{返|かえ}したいときは、{入口|いりぐち}の{横|よこ}の{返却|へんきゃく}ポストに{入|い}れればいいそうだよ。それから、{十一日|じゅういちにち}からは{夜|よる}の{八時|はちじ}まで{開|あ}いているんだって。',
    explanation: {
      vi: 'Đánh giá truyền đạt lại thông báo cho bạn: nắm chính xác thông tin số (ngày, giờ) và việc cần làm. Dàn ý: nguồn thông báo → thời gian đóng cửa và lý do → cách trả sách trong thời gian đó → giờ mở cửa mới. Vì nói với bạn nên dùng thể thường với 〜んだって / 〜そうだよ. Chú ý cách đọc ngày: 一日（ついたち）, 十日（とおか）, 十一日（じゅういちにち）. Lỗi hay gặp của người Việt: đọc 一日 thành いちにち khi chỉ ngày mùng 1; quên 〜そうだ / 〜って nên nghe như chính mình thông báo; bỏ sót giờ mở cửa mới.',
      en: 'Assesses relaying an announcement to a friend: dates (一日 = ついたち, 十日 = とおか), the reason, how to return books and the new hours, using casual reported speech (〜んだって, 〜そうだよ).',
    },
  },
];
