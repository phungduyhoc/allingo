import { rubyToPlain } from '../../question/ruby.js';
import { explained, mcq, script, type CjkGroup, type CjkQuestion, type CjkScriptSegment } from './types.js';

/**
 * JLPT N3 – đề 01, phần 読解 (16 câu: 問題4 短文 4 · 問題5 中文 6 · 問題6 長文 4 · 問題7 情報検索 2) và 聴解 (28 câu: 問題1 課題理解 6
 * · 問題2 ポイント理解 6 · 問題3 概要理解 3 · 問題4 発話表現 4 · 問題5 即時応答 9). Tự biên soạn – tên người, công ty, địa danh hư
 * cấu; chữ Hán ngoài cấp N3 có chú âm `{chữ|đọc}` như đề thật (実家, 積極的, 抽選). 聴解: lựa chọn in trên đề ở mọi mondai (đề thật chỉ đọc ở 問題3–5 – A359); mỗi câu một lời thoại, nghe một lần ở Exam Mode.
 */

const R = (m: string) => [`jlpt.reading.m${m}`];
const L = (m: string) => [`jlpt.listening.m${m}`];
const ONCE = { listen_policy: 'once' } as const;

const reading = (
  key: string,
  part: string,
  title: string | null,
  body: string,
  questions: readonly CjkQuestion[],
): CjkGroup => ({
  section_code: 'reading',
  group_key: key,
  part,
  passage: { kind: 'reading_passage', title, body },
  questions,
});

const READING: CjkGroup[] = [
  // 問題4 内容理解（短文）
  reading(
    'jlpt-n3-01-r-memo',
    'jlpt.reading.m4',
    null,
    '山田さんへ\n　明日の会議の資料ですが、営業部の木村さんから、数字の確認がまだ届いていません。届いたら、すぐに直して、20部コピーしてください。会議は午後2時からなので、1時半までに会議室の机に置いておいてください。\n鈴木',
    [
      explained(
        mcq(
          'jlpt-n3-01-r01',
          '山田さんは、まず何をしなければなりませんか。',
          ['資料を20部コピーする', '木村さんからの確認を待つ', '会議室に資料を置く', '木村さんに数字を確認する'],
          1,
          R('4'),
        ),
        {
          vi: 'Đáp án B. Tờ nhắn viết 「数字の確認がまだ届いていません。届いたら、すぐに直して…」 (xác nhận số liệu từ anh Kimura vẫn chưa tới; khi tới thì sửa ngay…). Mọi việc đều bắt đầu sau 「届いたら」 (khi đã tới) nên việc đầu tiên là chờ xác nhận của Kimura. A và C là việc làm sau khi sửa xong; D sai vì Yamada không phải đi hỏi Kimura mà chỉ chờ Kimura gửi tới.',
          en: 'B. Everything starts "once it arrives" (届いたら), so Yamada must first wait for the confirmation from Kimura; copying (A) and placing the documents (C) come later, and he is not asked to check with Kimura himself (D).',
        },
      ),
    ],
  ),
  reading(
    'jlpt-n3-01-r-notice',
    'jlpt.reading.m4',
    null,
    'さくら台マンションの皆様へ\n　来週の水曜日、午前9時から午後3時まで、建物の水道工事を行います。工事の間は水が使えませんので、必要な水は前の日までにご用意ください。なお、エレベーターはいつもどおりお使いいただけます。\n管理事務所',
    [
      explained(
        mcq(
          'jlpt-n3-01-r02',
          'このお知らせで一番伝えたいことは何ですか。',
          [
            '水曜日はエレベーターが使えない',
            '工事は前の日に行われる',
            '水曜日の昼間は水が使えないので、準備してほしい',
            '管理事務所に水を取りに来てほしい',
          ],
          2,
          R('4'),
        ),
        {
          vi: 'Đáp án C. Thông báo nói 「工事の間は水が使えませんので、必要な水は前の日までにご用意ください」 (trong lúc thi công không dùng được nước, hãy chuẩn bị nước trước một ngày); thi công từ 9 giờ sáng đến 3 giờ chiều thứ Tư, tức ban ngày. A đảo nghĩa: thang máy 「いつもどおりお使いいただけます」 (vẫn dùng bình thường). B sai vì 「前の日」 là hạn chuẩn bị nước, không phải ngày thi công. D không được nhắc tới.',
          en: 'C. Water is cut off on Wednesday from 9:00 to 15:00, so residents should prepare water the day before; the elevator works as usual (A), the work is not the day before (B), and D is not mentioned.',
        },
      ),
    ],
  ),
  reading(
    'jlpt-n3-01-r-essay',
    'jlpt.reading.m4',
    null,
    '　最近、駅や電車の中で本を読む人が少なくなったと言われる。しかし、私の周りには、スマートフォンで小説を読んでいる人が意外に多い。紙の本を持っていないからといって、本を読まなくなったとは言えないのではないだろうか。',
    [
      explained(
        mcq(
          'jlpt-n3-01-r03',
          '筆者の考えに合うものはどれか。',
          [
            'スマートフォンで読書をする人もいるので、読書をする人が減ったとは言えない。',
            '駅で本を読む人が増えている。',
            '紙の本を読む人のほうが、よく勉強している。',
            'スマートフォンを使う人は本を読まない。',
          ],
          0,
          R('4'),
        ),
        {
          vi: 'Đáp án A. Tác giả thấy 「スマートフォンで小説を読んでいる人が意外に多い」 (người đọc tiểu thuyết trên điện thoại nhiều đến bất ngờ) và kết luận 「本を読まなくなったとは言えないのではないだろうか」 (chẳng phải không thể nói là người ta đã thôi đọc sách sao). B sai vì đầu bài nói người đọc sách ở ga 「少なくなった」 (ít đi). C không được nhắc tới; D trái với ý tác giả.',
          en: 'A. The writer notes that many people read novels on smartphones, so one cannot say people stopped reading; B contradicts "fewer readers at stations", C is not mentioned, and D is the opposite of the point.',
        },
      ),
    ],
  ),
  reading(
    'jlpt-n3-01-r-mail',
    'jlpt.reading.m4',
    null,
    '林さん\n　先日は、引っ越しを手伝ってくれて、本当にありがとう。おかげで、思っていたより早く片付けが終わりました。来月、新しい部屋で小さなパーティーをするつもりです。日にちが決まったら、また連絡します。よかったら来てください。\nエマ',
    [
      explained(
        mcq(
          'jlpt-n3-01-r04',
          'このメールで、エマさんが一番伝えたいことは何ですか。',
          [
            '引っ越しを手伝ってほしい',
            '片付けがまだ終わっていない',
            'パーティーの日にちを決めてほしい',
            '引っ越しを手伝ってくれたお礼と、パーティーへの誘い',
          ],
          3,
          R('4'),
        ),
        {
          vi: 'Đáp án D. Thư mở đầu bằng 「引っ越しを手伝ってくれて、本当にありがとう」 (cảm ơn bạn đã giúp chuyển nhà) và kết bằng 「よかったら来てください」 (nếu được thì hãy đến dự tiệc). Hai ý chính là lời cảm ơn và lời mời. A sai vì việc chuyển nhà đã xong; B trái với 「早く片付けが終わりました」 (dọn dẹp xong sớm); C sai vì Emma tự quyết ngày rồi báo lại (「日にちが決まったら、また連絡します」).',
          en: 'D. Emma thanks Hayashi for helping with the move and invites them to a party; the move and tidying are already done (A, B), and Emma will fix the date herself and get in touch (C).',
        },
      ),
    ],
  ),
  // 問題5 内容理解（中文）
  reading(
    'jlpt-n3-01-r-cooking',
    'jlpt.reading.m5',
    '料理を始めて変わったこと',
    [
      '　大学に入って一人暮らしを始めたとき、私は料理がまったくできなかった。毎日コンビニの弁当やカップラーメンばかり食べていたので、半年で体重が5キロも増えてしまった。それに、お金もずいぶんかかった。',
      '　そこで、簡単な料理から作ってみることにした。最初に作ったのは野菜いためだったが、塩を入れすぎて、とても食べられなかった。それでもあきらめずに、インターネットで作り方を調べたり、{実家|じっか}の母に電話で聞いたりしながら、少しずつ作れる料理を増やしていった。',
      '　自分で料理をするようになって一年たった今、体重は元にもどり、食費も前の半分ぐらいになった。しかし、一番うれしいのは、友だちを部屋に呼んで、一緒に食事ができるようになったことだ。料理は、人と人をつなげてくれるものだと思う。',
    ].join('\n'),
    [
      explained(
        mcq(
          'jlpt-n3-01-r05',
          '筆者が料理を始めたのはなぜか。',
          [
            '母に料理を習いたかったから',
            '体重が増えて、お金もかかったから',
            '友だちに料理を作りたかったから',
            '野菜いためが好きだったから',
          ],
          1,
          R('5'),
        ),
        {
          vi: 'Đáp án B. Đoạn 1 kể 「半年で体重が5キロも増えてしまった。それに、お金もずいぶんかかった」 (nửa năm tăng tới 5 kg, lại tốn khá nhiều tiền), rồi đoạn 2 mở bằng 「そこで」 (vì thế) và quyết định nấu ăn. A sai vì hỏi mẹ qua điện thoại là cách học sau khi đã bắt đầu. C là niềm vui có được về sau, không phải lý do. D không được nói tới.',
          en: 'B. Paragraph 1 says the writer gained 5 kg and spent a lot of money, and "そこで" (so) introduces the decision to cook; asking the mother (A) and inviting friends (C) came later, and D is not stated.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r06',
          '最初に作った野菜いためについて、正しいものはどれか。',
          [
            'インターネットで調べて作った',
            '母に教えてもらって作った',
            '塩が多すぎて、食べられなかった',
            'とてもおいしくできた',
          ],
          2,
          R('5'),
        ),
        {
          vi: 'Đáp án C. Bài viết 「最初に作ったのは野菜いためだったが、塩を入れすぎて、とても食べられなかった」 (món đầu tiên là rau xào nhưng cho quá nhiều muối, không ăn nổi). D đảo nghĩa. A và B là cách học được kể sau 「それでもあきらめずに」 (dù vậy vẫn không bỏ cuộc), tức sau lần thất bại đầu, nên không phải cách đã làm món rau xào đó.',
          en: 'C. The first stir-fry had too much salt and was inedible; D is the opposite, and looking things up online or asking the mother (A, B) came after that failure.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r07',
          '筆者が料理をして一番よかったと思っていることは何か。',
          [
            '体重が元にもどったこと',
            '食費が安くなったこと',
            '料理が上手になったこと',
            '友だちと一緒に食事ができるようになったこと',
          ],
          3,
          R('5'),
        ),
        {
          vi: 'Đáp án D. Đoạn cuối viết 「しかし、一番うれしいのは、友だちを部屋に呼んで、一緒に食事ができるようになったことだ」 (nhưng điều vui nhất là đã có thể mời bạn về phòng cùng ăn). A và B (cân nặng trở lại như cũ, tiền ăn giảm một nửa) có nhắc trong bài nhưng đứng trước 「しかし」, không phải điều 「一番」. C không được nói trực tiếp.',
          en: 'D. The writer says the happiest thing is being able to invite friends over to eat together; weight (A) and food costs (B) come before "しかし" as lesser benefits, and C is not stated.',
        },
      ),
    ],
  ),
  reading(
    'jlpt-n3-01-r-walking',
    'jlpt.reading.m5',
    '歩いて会社に行く',
    [
      '　私は去年から、電車に乗らずに、歩いて会社に通っている。家から会社までは約4キロ、歩くと50分ぐらいかかる。初めは健康のために始めたことだったが、続けているうちに、ほかにもいいことがあると気がついた。',
      '　まず、季節の変化を感じられるようになった。春には道の桜が咲き、秋には木の葉が赤や黄色に変わる。電車の中では、こんなことには気がつかなかった。',
      '　また、歩きながら、その日の仕事の順番を考えるようになった。会社に着くころには、何から始めればいいかが決まっているので、朝の仕事がずいぶん楽になった。',
      '　もちろん、雨の日や疲れている日は電車を使う。無理をしないことが、長く続けるこつだと思う。',
    ].join('\n'),
    [
      explained(
        mcq(
          'jlpt-n3-01-r08',
          '筆者が歩いて会社に行くようになったのは、初めは何のためだったか。',
          ['電車代を節約するため', '季節の変化を見るため', '仕事の順番を考えるため', '健康のため'],
          3,
          R('5'),
        ),
        {
          vi: 'Đáp án D. Đoạn 1 viết 「初めは健康のために始めたことだったが」 (lúc đầu là bắt đầu vì sức khỏe). B và C là những điều tốt tác giả chỉ nhận ra 「続けているうちに」 (trong lúc duy trì), không phải mục đích ban đầu. A (tiết kiệm tiền tàu) hoàn toàn không được nhắc tới.',
          en: 'D. The writer says it started "for health"; noticing the seasons (B) and planning work (C) were benefits found later, and saving train fare (A) is not mentioned.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r09',
          '「こんなこと」とは何か。',
          ['電車が混んでいること', '会社まで50分かかること', '季節によって道の景色が変わること', 'その日の仕事の順番'],
          2,
          R('5'),
        ),
        {
          vi: 'Đáp án C. 「こんなこと」 chỉ nội dung ngay trước nó: 「春には道の桜が咲き、秋には木の葉が赤や黄色に変わる」 (mùa xuân hoa anh đào nở dọc đường, mùa thu lá đổi đỏ vàng), tức cảnh vật thay đổi theo mùa – điều ngồi trên tàu không nhận ra. B (mất 50 phút) ở đoạn 1; D (thứ tự công việc) ở đoạn sau; A không được nhắc.',
          en: 'C. "こんなこと" refers to the preceding sentence about cherry blossoms in spring and autumn leaves, i.e. seasonal changes in the scenery; B and D appear elsewhere, and A is not mentioned.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r10',
          '筆者の考えに合うものはどれか。',
          [
            '無理をしないことが、長く続けるために大切だ',
            '雨の日でも必ず歩いたほうがいい',
            '電車に乗るのは体によくない',
            '朝は仕事をしないほうがいい',
          ],
          0,
          R('5'),
        ),
        {
          vi: 'Đáp án A. Câu kết là 「無理をしないことが、長く続けるこつだと思う」 (tôi nghĩ không cố quá sức là bí quyết để duy trì lâu dài). B trái với 「雨の日や疲れている日は電車を使う」 (ngày mưa, ngày mệt thì đi tàu). C không được nói; D hiểu sai ý 「朝の仕事がずいぶん楽になった」 (công việc buổi sáng nhẹ nhàng hẳn).',
          en: 'A. The writer concludes that not overdoing it is the key to keeping it up; B contradicts taking the train on rainy days, C is not stated, and D misreads the point about mornings becoming easier.',
        },
      ),
    ],
  ),
  // 問題6 内容理解（長文）
  reading(
    'jlpt-n3-01-r-akiya',
    'jlpt.reading.m6',
    '空き家を使った町づくり',
    [
      '　ある山の中の小さな町では、若い人が都会に出て行き、住む人のいない家、つまり空き家が年々増えていた。空き家は手入れをしないとすぐに古くなり、町の景色も悪くなる。町の人たちは、どうすればいいか長い間悩んでいた。',
      '　そこで町は、五年前、空き家を安く貸し出す取り組みを始めた。借りる人は、自分で家を直して住むことが条件だ。初めは「こんな不便な所に来る人はいないだろう」と言う人が多かった。ところが、実際に始めてみると、都会から家族で引っ越してくる人や、空き家を使ってカフェやパン屋を開く人が少しずつ現れた。',
      '　新しく来た人たちは、町の祭りにも{積極的|せっきょくてき}に参加している。祭りは、人が減ったために、一時はやめることも考えられていた。今では、町の古い住民と新しい住民が一緒に準備をしていて、以前よりにぎやかになったそうだ。',
      '　もちろん、問題がないわけではない。病院や店が少ないので、生活が不便だと感じて、町を出ていく人もいる。それでも、町の人たちは、空き家という「困ったもの」が、人と人が出会うきっかけになったことを喜んでいる。大切なのは、町にあるものを、新しい目で見直すことなのかもしれない。',
    ].join('\n'),
    [
      explained(
        mcq(
          'jlpt-n3-01-r11',
          '町の人たちが長い間悩んでいたことは何か。',
          ['祭りの準備をする人がいないこと', '空き家が増えていたこと', '都会から人が来すぎること', '病院が少ないこと'],
          1,
          R('6'),
        ),
        {
          vi: 'Đáp án B. Đoạn 1 viết 「空き家が年々増えていた」 (nhà bỏ trống tăng lên qua từng năm) rồi 「町の人たちは、どうすればいいか長い間悩んでいた」 (người dân lâu nay băn khoăn không biết phải làm sao). A: lễ hội từng tính dừng vì vắng người, nhưng đó không phải nỗi lo được nói ở đây. C ngược với thực tế (người trẻ bỏ lên thành phố). D là vấn đề nêu ở đoạn cuối, sau khi đã có chương trình.',
          en: 'B. The town worried for a long time about vacant houses increasing year by year; the festival (A) and the lack of hospitals (D) come up later, and C is the opposite of what happened.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r12',
          '空き家を借りる人の条件は何か。',
          ['家族で住むこと', 'カフェやパン屋を開くこと', '自分で家を直して住むこと', '祭りに参加すること'],
          2,
          R('6'),
        ),
        {
          vi: 'Đáp án C. Đoạn 2 nêu rõ 「借りる人は、自分で家を直して住むことが条件だ」 (người thuê có điều kiện là tự sửa nhà rồi ở). A và B là những gì một số người đã làm (cả nhà chuyển đến, mở quán cà phê hay tiệm bánh mì) chứ không phải điều kiện. D là việc người mới tự nguyện làm (「積極的に参加している」 – tham gia tích cực).',
          en: 'C. The stated condition is that renters repair the house themselves and live in it; moving as a family, opening a café or joining the festival (A, B, D) are things some newcomers chose to do.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r13',
          '町の祭りについて、正しいものはどれか。',
          [
            '古い住民と新しい住民が一緒に準備をして、にぎやかになった',
            '人が減ったので、今はやめてしまった',
            '新しい住民だけで準備をしている',
            '祭りのために空き家を貸すことにした',
          ],
          0,
          R('6'),
        ),
        {
          vi: 'Đáp án A. Đoạn 3 viết 「町の古い住民と新しい住民が一緒に準備をしていて、以前よりにぎやかになった」 (cư dân cũ và mới cùng chuẩn bị, nhộn nhịp hơn trước). B sai vì lễ hội chỉ 「一時はやめることも考えられていた」 (từng có lúc tính bỏ) chứ không bỏ. C sai vì có cả cư dân cũ. D không được nói: nhà trống được cho thuê để giải quyết chuyện nhà bỏ hoang.',
          en: 'A. Old and new residents now prepare the festival together and it is livelier; it was only once considered for cancellation (B), it is not run by newcomers alone (C), and D is not stated.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r14',
          'この文章で筆者が最も言いたいことは何か。',
          [
            '不便な町には住まないほうがいい',
            '空き家はすぐに壊したほうがいい',
            '都会の人は田舎に引っ越すべきだ',
            '町にあるものを新しい目で見直すことが大切だ',
          ],
          3,
          R('6'),
        ),
        {
          vi: 'Đáp án D. Câu cuối bài là kết luận của tác giả: 「大切なのは、町にあるものを、新しい目で見直すことなのかもしれない」 (điều quan trọng có lẽ là nhìn lại những gì thị trấn đang có bằng con mắt mới). A: bài có nói có người rời đi vì bất tiện nhưng không khuyên như vậy. B trái với ý tận dụng nhà trống. C không được nói tới.',
          en: 'D. The final sentence says what matters is looking at what the town already has with fresh eyes; the text does not advise avoiding inconvenient towns (A), tearing houses down (B), or that city people should move (C).',
        },
      ),
    ],
  ),
  // 問題7 情報検索
  reading(
    'jlpt-n3-01-r-classes',
    'jlpt.reading.m7',
    'みどり市市民センター　春の教室のご案内',
    [
      '① やさしい料理　　土曜日 10:00〜12:00（全4回）　3,000円（材料費は別）　市内に住んでいる人',
      '② 初めてのパソコン　　火曜日 19:00〜20:30（全6回）　4,500円　市内に住んでいるか、市内で働いている人',
      '③ 親子で英語　　日曜日 10:00〜11:00（全5回）　1組 2,500円　小学生とその親',
      '④ 朝のヨガ　　水曜日 7:00〜8:00（全8回）　4,000円　どなたでも',
      '・申し込みは、3月20日までに市民センターの受付か電話でお願いします。',
      '・申し込みが多い場合は、{抽選|ちゅうせん}になります。',
    ].join('\n'),
    [
      explained(
        mcq(
          'jlpt-n3-01-r15',
          'となりの市に住んでいて、みどり市の会社で働いているリンさんは、仕事が終わった夜に受けられる教室を探している。リンさんが申し込める教室はどれか。',
          ['①', '③', '④', '②'],
          3,
          R('7'),
        ),
        {
          vi: 'Đáp án D (②). Lin sống ở thành phố bên cạnh nhưng làm việc tại Midori và cần lớp buổi tối. Lớp ② học 「火曜日 19:00〜20:30」 và dành cho 「市内に住んでいるか、市内で働いている人」 (người sống hoặc làm việc trong thành phố) nên Lin đủ điều kiện. ① chỉ nhận người sống trong thành phố và học sáng thứ Bảy; ③ dành cho học sinh tiểu học và cha mẹ; ④ ai cũng học được nhưng lúc 7 giờ sáng.',
          en: 'D (②). The PC class is on Tuesday evenings and open to people who live or work in the city; ① is for residents only and in the morning, ③ is for parents with children, and ④ is early in the morning.',
        },
      ),
      explained(
        mcq(
          'jlpt-n3-01-r16',
          'みどり市に住んでいる森さんは、小学生の娘と二人で、土曜日か日曜日の教室に参加したい。一番安く参加できる教室はどれか。',
          ['① やさしい料理', '③ 親子で英語', '② 初めてのパソコン', '④ 朝のヨガ'],
          1,
          R('7'),
        ),
        {
          vi: 'Đáp án B (③). Lớp cuối tuần chỉ có ① (thứ Bảy) và ③ (Chủ nhật). ③ 「親子で英語」 dành cho 「小学生とその親」 và tính 「1組 2,500円」 (một cặp 2.500 yên), nên hai mẹ con chỉ trả 2.500 yên. ① đã 3,000円 lại chưa gồm tiền nguyên liệu (「材料費は別」) nên đắt hơn. ② học thứ Ba, ④ học thứ Tư nên không hợp lịch.',
          en: 'B (③). Only ① (Saturday) and ③ (Sunday) fit; ③ costs 2,500 yen per parent-child pair, while ① costs 3,000 yen plus materials, and ② and ④ are on weekdays.',
        },
      ),
    ],
  ),
];

// --------------------------------------------------------------------------- 聴解
/*
 * D8 – lời thoại 聴解 có furigana `{漢字|かな}` cho MỌI từ có chữ Hán (okurigana nằm ngoài ngoặc: `{食|た}べる`): transcript ở
 * Xem lại hiện chú âm theo tuỳ chọn người học, chép chính tả chấp nhận gõ chữ Hán HOẶC cách đọc kana. TTS, thân passage và
 * nội dung câu hỏi dùng bản thường (`rubyToPlain`) – văn bản thường không đổi (test so với ảnh chụp trước D8), khoá cache TTS
 * giữ nguyên. Câu hỏi/lựa chọn dùng chung chuỗi với lời thoại (問題4–5) được bỏ chú âm khi dựng câu.
 */
const listening = (key: string, part: string, segments: readonly CjkScriptSegment[], q: CjkQuestion): CjkGroup => ({
  section_code: 'listening',
  group_key: key,
  part,
  passage: { kind: 'audio_script', title: null, segments },
  questions: [{ ...q, content: { ...q.content, media: ONCE } }],
});
/** 問題1–3: 状況説明 + 質問（先に読む）→ 会話/話 → 質問をもう一度 */
const talk = (
  intro: string,
  question: string,
  ...turns: ReadonlyArray<readonly ['M1' | 'M2' | 'W1' | 'W2', string, string]>
) => script(['N', 'ナレーター', `${intro}${question}`], ...turns, ['N', 'ナレーター', question]);

const M = '男の人';
const W = '女の人';
const LISTENING: CjkGroup[] = [
  // 問題1 課題理解
  listening(
    'jlpt-n3-01-l01',
    'jlpt.listening.m1',
    talk(
      '{会社|かいしゃ}で{女|おんな}の{人|ひと}と{男|おとこ}の{人|ひと}が{話|はな}しています。',
      '{男|おとこ}の{人|ひと}はこのあとまず{何|なに}をしますか。',
      ['W1', W, '{田中|たなか}さん、{明日|あした}の{会議|かいぎ}の{準備|じゅんび}、お{願|ねが}いできる？'],
      ['M1', M, 'はい。{資料|しりょう}のコピーと、{会議室|かいぎしつ}の{予約|よやく}ですね。'],
      [
        'W1',
        W,
        '{会議室|かいぎしつ}はもう{予約|よやく}してあるの。それより、ABC{商事|しょうじ}の{山本|やまもと}さんに、{明日|あした}の{時間|じかん}を{確認|かくにん}してほしいんだけど。',
      ],
      ['M1', M, 'え、{時間|じかん}が{変|か}わるかもしれないんですか。'],
      [
        'W1',
        W,
        'うん、{午後|ごご}になるかもって{昨日|きのう}{言|い}ってたから。{時間|じかん}が{決|き}まらないと、{資料|しりょう}の{数|かず}も{決|き}められないでしょう。',
      ],
      ['M1', M, 'そうですね。じゃあ、すぐに{電話|でんわ}してみます。コピーはそのあとでいいですか。'],
      ['W1', W, 'ええ、お{願|ねが}い。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l01',
        '男の人はこのあとまず何をしますか。',
        ['資料をコピーする', '会議室を予約する', '山本さんに電話する', '資料の数を数える'],
        2,
        L('1'),
      ),
      {
        vi: 'Đáp án C. Lúc đầu 男の人 nghĩ việc của mình là 「資料のコピーと、会議室の予約」, nhưng 女の人 nói 「会議室はもう予約してあるの」 (phòng họp đã đặt rồi) và nhờ xác nhận giờ với anh Yamamoto. Câu quyết định của 男の人: 「すぐに電話してみます。コピーはそのあとでいいですか」 (tôi gọi ngay, photo để sau nhé) và cô đồng ý. A là việc làm sau; B đã xong; D không phải việc anh làm.',
        en: 'C. The woman says the room is already booked and asks him to confirm the time with Yamamoto; the man says he will call right away and copy afterward, so A comes later and B is already done.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l02',
    'jlpt.listening.m1',
    talk(
      '{大学|だいがく}で{男|おとこ}の{学生|がくせい}と{先生|せんせい}が{話|はな}しています。',
      '{学生|がくせい}はまず{何|なに}をしなければなりませんか。',
      ['M1', '学生', '{先生|せんせい}、レポートのことでちょっとよろしいですか。'],
      ['W1', '先生', 'はい、どうぞ。'],
      [
        'M1',
        '学生',
        '{来週|らいしゅう}までに{図書館|としょかん}で{本|ほん}を{借|か}りて、{書|か}き{始|はじ}めようと{思|おも}っているんですが。',
      ],
      [
        'W1',
        '先生',
        'その{前|まえ}に、テーマは{決|き}まりましたか。テーマが{決|き}まったら、まず{私|わたし}にメールで{送|おく}ってください。{私|わたし}がいいと{言|い}ってから、{本|ほん}を{探|さが}したほうがいいですよ。',
      ],
      ['M1', '学生', 'わかりました。テーマはだいたい{決|き}まっているので、{今日中|きょうじゅう}に{送|おく}ります。'],
      ['W1', '先生', 'はい、{待|ま}っていますね。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l02',
        '学生はまず何をしなければなりませんか。',
        ['テーマを先生にメールで送る', '図書館で本を借りる', 'レポートを書き始める', '先生の研究室に行く'],
        0,
        L('1'),
      ),
      {
        vi: 'Đáp án A. 男の学生 định 「図書館で本を借りて、書き始めよう」 (mượn sách ở thư viện rồi bắt đầu viết), nhưng 先生 (nữ) nói 「その前に…まず私にメールで送ってください」 (trước đó, hãy gửi chủ đề cho tôi qua email đã) và chỉ tìm sách sau khi cô đồng ý. Sinh viên đáp 「今日中に送ります」. B và C là kế hoạch ban đầu, làm sau; D không được nhắc.',
        en: 'A. The student planned to borrow books and start writing, but the teacher tells him to first email his topic and wait for her approval; B and C come later, and D is not mentioned.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l03',
    'jlpt.listening.m1',
    talk(
      '{家|いえ}で{女|おんな}の{人|ひと}と{男|おとこ}の{人|ひと}が{話|はな}しています。',
      '{男|おとこ}の{人|ひと}はこれから{何|なに}をしますか。',
      ['W1', W, 'お{客|きゃく}さん、{6時|ろくじ}に{来|く}るんだけど、まだ{準備|じゅんび}が{終|お}わってないの。'],
      ['M1', M, '{何|なに}か{手伝|てつだ}おうか。{飲|の}み{物|もの}を{買|か}いに{行|い}こうか。'],
      [
        'W1',
        W,
        '{飲|の}み{物|もの}は{昨日|きのう}{買|か}っておいたから{大丈夫|だいじょうぶ}。{料理|りょうり}は{私|わたし}がやるから、{玄関|げんかん}の{掃除|そうじ}をお{願|ねが}いできる？',
      ],
      ['M1', M, 'いいよ。あ、テーブルにお{皿|さら}を{並|なら}べるのは？'],
      ['W1', W, 'それは{料理|りょうり}ができてからでいいわ。'],
      ['M1', M, 'わかった。じゃあ、すぐやるね。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l03',
        '男の人はこれから何をしますか。',
        ['飲み物を買いに行く', '玄関を掃除する', '料理を作る', 'お皿を並べる'],
        1,
        L('1'),
      ),
      {
        vi: 'Đáp án B. 男の人 đề nghị đi mua đồ uống nhưng 女の人 nói 「飲み物は昨日買っておいたから大丈夫」 (đồ uống đã mua hôm qua rồi), rồi nhờ 「玄関の掃除をお願いできる？」 (dọn lối vào giúp được không). Bày đĩa thì 「料理ができてからでいいわ」 (để khi nấu xong), còn nấu ăn là việc của chính cô (「料理は私がやるから」). Vì vậy A, C, D đều sai.',
        en: 'B. The woman says the drinks were bought yesterday, she will cook herself, and the plates can wait until the food is ready, so she asks him to clean the entrance.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l04',
    'jlpt.listening.m1',
    talk(
      '{電話|でんわ}で{店|みせ}の{人|ひと}と{女|おんな}の{人|ひと}が{話|はな}しています。',
      '{女|おんな}の{人|ひと}は{店|みせ}に{何|なに}を{持|も}っていかなければなりませんか。',
      ['M1', '店の人', 'はい、ひかり{電気|でんき}でございます。'],
      [
        'W1',
        W,
        'あの、{先月|せんげつ}そちらで{買|か}った{掃除機|そうじき}が{動|うご}かなくなってしまって。{修理|しゅうり}をお{願|ねが}いしたいんですが。',
      ],
      [
        'M1',
        '店の人',
        '{申|もう}し{訳|わけ}ございません。お{買|か}い{上|あ}げのときのレシートか、{保証書|ほしょうしょ}はお{持|も}ちでしょうか。',
      ],
      ['W1', W, 'レシートはなくしてしまったんですが、{保証書|ほしょうしょ}はあります。'],
      [
        'M1',
        '店の人',
        'では、{保証書|ほしょうしょ}と{掃除機|そうじき}を{一緒|いっしょ}にお{持|も}ちください。{保証書|ほしょうしょ}があれば、{修理|しゅうり}は{無料|むりょう}です。',
      ],
      ['W1', W, '{箱|はこ}も{必要|ひつよう}ですか。'],
      ['M1', '店の人', 'いいえ、{箱|はこ}はなくても{大丈夫|だいじょうぶ}です。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l04',
        '女の人は店に何を持っていかなければなりませんか。',
        ['掃除機とレシート', '掃除機と保証書', '掃除機と箱', '保証書とレシート'],
        1,
        L('1'),
      ),
      {
        vi: 'Đáp án B. 女の人 nói 「レシートはなくしてしまったんですが、保証書はあります」 (tôi làm mất hóa đơn nhưng còn phiếu bảo hành), và 店の人 (nam) dặn 「保証書と掃除機を一緒にお持ちください」 (hãy mang phiếu bảo hành cùng máy hút bụi). A và D có hóa đơn – thứ cô đã làm mất. C sai vì 店の人 trả lời 「箱はなくても大丈夫です」 (không có hộp cũng được).',
        en: 'B. She lost the receipt but has the warranty, and the clerk tells her to bring the warranty with the vacuum; the box is not needed (C), and A and D include the lost receipt.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l05',
    'jlpt.listening.m1',
    talk(
      '{図書館|としょかん}で{男|おとこ}の{人|ひと}と{係|かかり}の{人|ひと}が{話|はな}しています。',
      '{男|おとこ}の{人|ひと}はこのあとまず{何|なに}をしますか。',
      ['M1', M, 'すみません、この{本|ほん}を{借|か}りたいんですが。'],
      [
        'W1',
        '係の人',
        'はい、カードをお{願|ねが}いします。……あ、このカードは{先月|せんげつ}で{期限|きげん}が{切|き}れていますね。',
      ],
      ['M1', M, 'え、そうですか。'],
      [
        'W1',
        '係の人',
        '{新|あたら}しいカードを{作|つく}りますので、あちらの{用紙|ようし}に{住所|じゅうしょ}と{名前|なまえ}を{書|か}いてください。そのあとで、{本|ほん}を{借|か}りることができます。',
      ],
      ['M1', M, 'わかりました。{住所|じゅうしょ}がわかるものも{必要|ひつよう}ですか。'],
      [
        'W1',
        '係の人',
        'いいえ、{前|まえ}に{登録|とうろく}してありますから、{用紙|ようし}だけで{大丈夫|だいじょうぶ}です。',
      ],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l05',
        '男の人はこのあとまず何をしますか。',
        ['本を借りる', '住所がわかるものを見せる', '本を返す', '用紙に住所と名前を書く'],
        3,
        L('1'),
      ),
      {
        vi: 'Đáp án D. 係の人 (nữ) báo thẻ đã hết hạn và nói 「あちらの用紙に住所と名前を書いてください。そのあとで、本を借りることができます」 (hãy ghi địa chỉ và tên vào tờ đơn kia, sau đó mới mượn được). A là việc làm sau. B sai vì khi 男の人 hỏi, cô trả lời 「用紙だけで大丈夫です」 (chỉ cần tờ đơn là được). C không được nhắc tới.',
        en: 'D. His card has expired, so he must first fill in the form with his address and name before borrowing (A); no proof of address is needed (B), and C is not mentioned.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l06',
    'jlpt.listening.m1',
    talk(
      '{旅行|りょこう}{会社|がいしゃ}で{女|おんな}の{人|ひと}と{店|みせ}の{人|ひと}が{話|はな}しています。',
      '{女|おんな}の{人|ひと}はいつまでに{何|なに}をしなければなりませんか。',
      ['M1', '店の人', 'こちらの{北海道|ほっかいどう}のツアーでよろしいですか。'],
      ['W1', W, 'はい。{友|とも}だちと{二人|ふたり}で{申|もう}し{込|こ}みたいんですが。'],
      [
        'M1',
        '店の人',
        'ありがとうございます。では、{今週|こんしゅう}の{金曜日|きんようび}までに、お{一人|ひとり}{一万円|いちまんえん}ずつ、{申込金|もうしこみきん}をお{支払|しはら}いください。{残|のこ}りは{出発|しゅっぱつ}の{二週間|にしゅうかん}{前|まえ}までで{結構|けっこう}です。',
      ],
      ['W1', W, '{友|とも}だちの{名前|なまえ}も{今|いま}、{必要|ひつよう}ですか。'],
      [
        'M1',
        '店の人',
        'お{名前|なまえ}は{申込金|もうしこみきん}をお{支払|しはら}いいただくときで{大丈夫|だいじょうぶ}です。',
      ],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l06',
        '女の人はいつまでに何をしなければなりませんか。',
        [
          '今週の金曜日までに申込金を払う',
          '今週の金曜日までに残りのお金を払う',
          '出発の二週間前までに申込金を払う',
          '今日、友だちの名前を教える',
        ],
        0,
        L('1'),
      ),
      {
        vi: 'Đáp án A. 店の人 (nam) nói 「今週の金曜日までに、お一人一万円ずつ、申込金をお支払いください」 (đến thứ Sáu tuần này, hãy trả tiền đặt chỗ 10.000 yên mỗi người). B sai vì phần còn lại trả 「出発の二週間前まで」 (trước ngày khởi hành hai tuần). C đảo hai mốc thời gian. D sai vì tên bạn chỉ cần lúc 「申込金をお支払いいただくとき」, không phải hôm nay.',
        en: "A. The clerk asks for a 10,000-yen deposit per person by this Friday; the balance is due two weeks before departure (B, C), and the friend's name can be given when paying the deposit (D).",
      },
    ),
  ),
  // 問題2 ポイント理解
  listening(
    'jlpt-n3-01-l07',
    'jlpt.listening.m2',
    talk(
      '{男|おとこ}の{人|ひと}と{女|おんな}の{人|ひと}が{話|はな}しています。',
      '{女|おんな}の{人|ひと}はどうして{引|ひ}っ{越|こ}しをしますか。',
      [
        'M1',
        M,
        '{来月|らいげつ}{引|ひ}っ{越|こ}すんだって？{今|いま}のアパート、{駅|えき}から{近|ちか}くて{便利|べんり}じゃない。',
      ],
      ['W1', W, 'うん、{便利|べんり}なのは{便利|べんり}なんだけど、{隣|となり}の{部屋|へや}の{音|おと}がうるさくて。'],
      ['M1', M, 'そうなんだ。{家賃|やちん}が{高|たか}いからかと{思|おも}った。'],
      [
        'W1',
        W,
        '{家賃|やちん}はそんなに{高|たか}くないの。{夜|よる}、なかなか{眠|ねむ}れないのが{一番|いちばん}{困|こま}るのよ。',
      ],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l07',
        '女の人はどうして引っ越しをしますか。',
        ['駅から遠いから', '家賃が高いから', '隣の部屋がうるさいから', '部屋が狭いから'],
        2,
        L('2'),
      ),
      {
        vi: 'Đáp án C. 女の人 nói 「隣の部屋の音がうるさくて」 (phòng bên cạnh ồn) và 「夜、なかなか眠れないのが一番困るのよ」 (khổ nhất là đêm khó ngủ). B là bẫy: 男の人 đoán vì tiền nhà đắt nhưng cô phủ nhận 「家賃はそんなに高くないの」. A đảo nghĩa vì căn hộ 「駅から近くて便利」 (gần ga, tiện); D không được nhắc tới.',
        en: 'C. The woman says the noise from next door keeps her from sleeping; she denies that the rent is high (B), the flat is close to the station (A), and room size (D) is not mentioned.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l08',
    'jlpt.listening.m2',
    talk(
      '{女|おんな}の{人|ひと}と{男|おとこ}の{人|ひと}が{話|はな}しています。',
      '{男|おとこ}の{人|ひと}は、{昨日|きのう}どうして{会社|かいしゃ}を{休|やす}みましたか。',
      ['W1', W, '{昨日|きのう}、{休|やす}んだみたいだけど、{風邪|かぜ}？'],
      [
        'M1',
        M,
        'いや、ぼくは{元気|げんき}なんだ。{実|じつ}は、{子|こ}どもが{急|きゅう}に{熱|ねつ}を{出|だ}してね。{妻|つま}も{仕事|しごと}を{休|やす}めなかったから、{病院|びょういん}に{連|つ}れて{行|い}ったんだ。',
      ],
      ['W1', W, 'そう、{大変|たいへん}だったね。お{子|こ}さんは{大丈夫|だいじょうぶ}？'],
      ['M1', M, 'うん、もうすっかりよくなったよ。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l08',
        '男の人は、昨日どうして会社を休みましたか。',
        ['風邪をひいたから', '子どもを病院に連れて行ったから', '妻が病気だったから', '自分が熱を出したから'],
        1,
        L('2'),
      ),
      {
        vi: 'Đáp án B. 女の人 hỏi có phải bị cảm không, 男の人 đáp 「いや、ぼくは元気なんだ」 (không, tôi khỏe) rồi giải thích 「子どもが急に熱を出してね…病院に連れて行ったんだ」 (con bị sốt đột ngột nên tôi đưa đi viện). A và D bị phủ nhận; C sai vì vợ không ốm mà chỉ 「仕事を休めなかった」 (không nghỉ làm được).',
        en: 'B. The man says he himself is fine; his child suddenly had a fever and, since his wife could not take time off, he took the child to the hospital.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l09',
    'jlpt.listening.m2',
    talk(
      '{店|みせ}で{女|おんな}の{人|ひと}と{店員|てんいん}が{話|はな}しています。',
      '{女|おんな}の{人|ひと}はどうしてこのかばんを{買|か}いませんか。',
      ['W1', W, 'このかばん、{色|いろ}もデザインもいいですね。'],
      ['M1', '店員', 'ありがとうございます。{今週|こんしゅう}はセールで、{二割引|にわりび}きになっております。'],
      [
        'W1',
        W,
        '{値段|ねだん}もちょうどいいんですけど……{思|おも}っていたより{重|おも}いですね。{毎日|まいにち}{持|も}って{歩|ある}くので、もう{少|すこ}し{軽|かる}いほうがいいんです。',
      ],
      ['M1', '店員', 'そうですか。では、こちらはいかがでしょう。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l09',
        '女の人はどうしてこのかばんを買いませんか。',
        ['重いから', '値段が高いから', '色が好きではないから', '小さいから'],
        0,
        L('2'),
      ),
      {
        vi: 'Đáp án A. 女の人 khen màu và kiểu dáng, giá cũng 「ちょうどいい」 (vừa phải), nhưng 「思っていたより重いですね…もう少し軽いほうがいいんです」 (nặng hơn tôi nghĩ, tôi muốn cái nhẹ hơn một chút) vì ngày nào cũng mang. B và C trái với lời khen về giá và màu; D không được nhắc tới.',
        en: 'A. She likes the color, design and price but finds the bag heavier than expected and wants a lighter one for daily use; B and C contradict her praise, and D is not mentioned.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l10',
    'jlpt.listening.m2',
    talk(
      '{男|おとこ}の{学生|がくせい}と{女|おんな}の{学生|がくせい}が{話|はな}しています。',
      '{男|おとこ}の{学生|がくせい}は、{何|なに}が{一番|いちばん}{大変|たいへん}だと{言|い}っていますか。',
      ['W1', '女の学生', 'アルバイト、どう？レストランだったよね。'],
      ['M1', '男の学生', 'うん、{仕事|しごと}はもう{慣|な}れたんだけど。'],
      ['W1', '女の学生', '{立|た}ちっぱなしで{疲|つか}れるんじゃない？'],
      [
        'M1',
        '男の学生',
        'それはそうなんだけど、それより、{家|いえ}から{遠|とお}くて、{帰|かえ}りが{夜|よる}{遅|おそ}くなるのが{一番|いちばん}{大変|たいへん}なんだ。{次|つぎ}の{日|ひ}の{授業|じゅぎょう}が{一時間目|いちじかんめ}だと、つらいよ。',
      ],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l10',
        '男の学生は、何が一番大変だと言っていますか。',
        ['仕事に慣れないこと', '帰りが夜遅くなること', 'ずっと立っていること', '授業が多いこと'],
        1,
        L('2'),
      ),
      {
        vi: 'Đáp án B. 女の学生 đoán đứng suốt sẽ mệt, 男の学生 thừa nhận 「それはそうなんだけど」 nhưng nói 「それより、家から遠くて、帰りが夜遅くなるのが一番大変なんだ」 (hơn thế, xa nhà nên về khuya mới là vất vả nhất). C là bẫy: có thật nhưng không phải 「一番」. A sai vì 「仕事はもう慣れた」 (đã quen việc); D không được nói.',
        en: 'B. He admits standing is tiring, but says getting home late at night because it is far is the hardest part; he is already used to the work (A), and D is not mentioned.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l11',
    'jlpt.listening.m2',
    talk(
      '{女|おんな}の{人|ひと}と{男|おとこ}の{人|ひと}が{話|はな}しています。',
      '{男|おとこ}の{人|ひと}は{週末|しゅうまつ}、{何|なに}をしましたか。',
      ['W1', W, '{週末|しゅうまつ}、どこか{行|い}った？{山|やま}に{行|い}くって{言|い}ってたよね。'],
      ['M1', M, 'それが、{雨|あめ}で{行|い}けなくなっちゃってさ。'],
      ['W1', W, '{残念|ざんねん}。じゃあ、{家|いえ}でゆっくりしてたの？'],
      [
        'M1',
        M,
        'ううん、せっかくだから、{前|まえ}から{見|み}たかった{映画|えいが}を{見|み}に{行|い}ったんだ。{思|おも}っていたよりずっと{面白|おもしろ}かったよ。',
      ],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l11',
        '男の人は週末、何をしましたか。',
        ['家でゆっくりした', '山に行った', '友だちの家に行った', '映画を見に行った'],
        3,
        L('2'),
      ),
      {
        vi: 'Đáp án D. 男の人 định đi núi nhưng 「雨で行けなくなっちゃって」 (vì mưa nên không đi được). Khi 女の人 hỏi có ở nhà nghỉ ngơi không, anh đáp 「ううん…前から見たかった映画を見に行ったんだ」 (không, tôi đi xem bộ phim muốn xem từ lâu). B là bẫy “định làm nhưng đổi”; A bị phủ nhận bằng 「ううん」; C không được nhắc.',
        en: 'D. His mountain trip was cancelled by rain, and instead of staying home he went to see a film he had long wanted to see; B was only the original plan and A is denied.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l12',
    'jlpt.listening.m2',
    talk(
      'テレビで{女|おんな}の{人|ひと}が{話|はな}しています。',
      '{女|おんな}の{人|ひと}は、この{町|まち}の{何|なに}が{一番|いちばん}{人気|にんき}があると{言|い}っていますか。',
      [
        'W1',
        W,
        'こちらの{町|まち}は{温泉|おんせん}で{有名|ゆうめい}ですが、{最近|さいきん}、{観光客|かんこうきゃく}に{一番|いちばん}{人気|にんき}があるのは、{駅前|えきまえ}の{朝市|あさいち}です。{地元|じもと}の{魚|さかな}や{野菜|やさい}がとても{安|やす}く{買|か}えるうえに、その{場|ば}で{料理|りょうり}して{食|た}べることもできるんです。{温泉|おんせん}に{入|はい}ったあと、{朝市|あさいち}に{寄|よ}る{人|ひと}も{多|おお}いんですよ。',
      ],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l12',
        '女の人は、この町の何が一番人気があると言っていますか。',
        ['温泉', '駅前の朝市', '魚料理のレストラン', '野菜畑'],
        1,
        L('2'),
      ),
      {
        vi: 'Đáp án B. 女の人 nói 「こちらの町は温泉で有名ですが、最近、観光客に一番人気があるのは、駅前の朝市です」 (thị trấn nổi tiếng về suối nước nóng, nhưng gần đây thứ khách du lịch thích nhất là chợ sáng trước ga). A là bẫy: suối nước nóng chỉ là thứ 「有名」, không phải 「一番人気」. C, D chỉ mượn từ 「魚」「野菜」 – hàng bán ở chợ.',
        en: 'B. She says the town is famous for hot springs, but the morning market in front of the station is now the most popular with tourists; A is the distractor, and C and D just echo the fish and vegetables.',
      },
    ),
  ),
  // 問題3 概要理解（質問は話のあと）
  listening(
    'jlpt-n3-01-l13',
    'jlpt.listening.m3',
    script(
      ['N', 'ナレーター', 'ラジオで{男|おとこ}の{人|ひと}が{話|はな}しています。'],
      [
        'M1',
        M,
        '{皆|みな}さんは、{一日|いちにち}に{何時間|なんじかん}ぐらい{座|すわ}っていますか。{仕事|しごと}や{勉強|べんきょう}で、{長|なが}い{時間|じかん}{座|すわ}ったままの{人|ひと}も{多|おお}いと{思|おも}います。しかし、{長|なが}く{座|すわ}り{続|つづ}けると、{体|からだ}の{血|ち}の{流|なが}れが{悪|わる}くなり、{健康|けんこう}によくないと{言|い}われています。{一時間|いちじかん}に{一回|いっかい}は{立|た}ち{上|あ}がって、{少|すこ}し{歩|ある}いたり、{体|からだ}を{伸|の}ばしたりするといいでしょう。ほんの{数分|すうふん}でも、{体|からだ}はずいぶん{楽|らく}になりますよ。',
      ],
      ['N', 'ナレーター', '{男|おとこ}の{人|ひと}は{何|なに}について{話|はな}していますか。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l13',
        '男の人は何について話していますか。',
        [
          '仕事を早く終わらせる方法',
          '長く座り続けることの問題と、その対策',
          '毎日歩く時間を増やす方法',
          'よく眠るための方法',
        ],
        1,
        L('3'),
      ),
      {
        vi: 'Đáp án B. 男の人 nói 「長く座り続けると、体の血の流れが悪くなり、健康によくない」 (ngồi lâu làm máu lưu thông kém, hại sức khỏe), rồi khuyên 「一時間に一回は立ち上がって…」 (mỗi giờ đứng dậy một lần). Bài gồm cả vấn đề lẫn cách khắc phục. C bám vào chi tiết 「少し歩いたり」 (đi lại một chút), không phải tăng thời gian đi bộ mỗi ngày; A, D không được nói.',
        en: 'B. He explains that sitting for a long time harms blood flow and suggests standing up once an hour, so the talk covers the problem and its remedy; C only echoes "walk a little", and A and D are not discussed.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l14',
    'jlpt.listening.m3',
    script(
      ['N', 'ナレーター', '{会社|かいしゃ}の{会議|かいぎ}で{女|おんな}の{人|ひと}が{話|はな}しています。'],
      [
        'W1',
        W,
        '{来月|らいげつ}から、{会議|かいぎ}の{資料|しりょう}は{紙|かみ}ではなく、パソコンで{見|み}ることにします。これまでは{毎回|まいかい}たくさんコピーをしていて、{紙代|かみだい}も、{準備|じゅんび}の{時間|じかん}もかかっていました。{資料|しりょう}は{前|まえ}の{日|ひ}までに{共有|きょうゆう}フォルダに{入|い}れておきますので、{会議|かいぎ}にはパソコンを{持|も}ってきてください。パソコンがない{人|ひと}には、{総務部|そうむぶ}で{貸|か}し{出|だ}します。',
      ],
      ['N', 'ナレーター', '{女|おんな}の{人|ひと}が{一番|いちばん}{伝|つた}えたいことは{何|なん}ですか。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l14',
        '女の人が一番伝えたいことは何ですか。',
        [
          '総務部でパソコンを買うこと',
          '会議の時間を短くすること',
          '会議の資料を紙からパソコンに変えること',
          'コピーの機械が新しくなること',
        ],
        2,
        L('3'),
      ),
      {
        vi: 'Đáp án C. 女の人 mở đầu: 「来月から、会議の資料は紙ではなく、パソコンで見ることにします」 (từ tháng sau tài liệu họp sẽ xem trên máy tính thay vì giấy); phần sau chỉ là lý do (tốn giấy, tốn thời gian photo) và cách làm. A sai vì 総務部 chỉ 「貸し出します」 (cho mượn), không mua. B và D không được nhắc tới.',
        en: 'C. She announces that meeting materials will move from paper to computers next month and explains why; General Affairs only lends PCs (A), and B and D are not mentioned.',
      },
    ),
  ),
  listening(
    'jlpt-n3-01-l15',
    'jlpt.listening.m3',
    script(
      ['N', 'ナレーター', '{留学生|りゅうがくせい}が、{日本|にほん}の{生活|せいかつ}について{話|はな}しています。'],
      [
        'W1',
        '留学生',
        '{日本|にほん}に{来|き}たばかりのころは、ごみの{出|だ}し{方|かた}が{分|わ}からなくて、よく{困|こま}りました。{燃|も}えるごみ、{燃|も}えないごみ、プラスチックなど、{種類|しゅるい}によって{出|だ}す{日|ひ}が{違|ちが}うんです。{最初|さいしょ}は{面倒|めんどう}だと{思|おも}いましたが、{町|まち}がとてもきれいなのは、みんながきちんと{分|わ}けて{出|だ}しているからだと{分|わ}かりました。{今|いま}では、{国|くに}に{帰|かえ}っても{分|わ}けて{出|だ}したいと{思|おも}っています。',
      ],
      ['N', 'ナレーター', '{留学生|りゅうがくせい}は、ごみの{出|だ}し{方|かた}についてどう{思|おも}っていますか。'],
    ),
    explained(
      mcq(
        'jlpt-n3-01-l15',
        '留学生は、ごみの出し方についてどう思っていますか。',
        [
          '最初は面倒だと思ったが、今はいいことだと思っている',
          '面倒なので、やめたほうがいい',
          '国のほうがきちんとしている',
          '町がきれいでないのは、ごみを分けないからだ',
        ],
        0,
        L('3'),
      ),
      {
        vi: 'Đáp án A. 留学生 (nữ) nói 「最初は面倒だと思いましたが」 (lúc đầu thấy phiền) nhưng nhận ra phố sạch là nhờ mọi người phân loại rác, và 「今では、国に帰っても分けて出したいと思っています」 (giờ về nước cũng muốn phân loại). B chỉ đúng với cảm nghĩ ban đầu; C không được nói; D đảo nghĩa vì phố 「とてもきれい」 (rất sạch).',
        en: 'A. She first found sorting troublesome but now wants to keep doing it even back home because it keeps the town clean; B was only her first impression, C is not said, and D reverses the point.',
      },
    ),
  ),
  // 問題4 発話表現
  ...(
    [
      [
        'jlpt-n3-01-l16',
        '{友|とも}だちの{家|いえ}に{遊|あそ}びに{来|き}ました。{帰|かえ}るとき、{何|なん}と{言|い}いますか。',
        ['お{邪魔|じゃま}しました。', 'いただきます。', 'お{待|ま}たせしました。'],
        0,
        {
          vi: 'Đáp án A. Tình huống là 「帰るとき」 (lúc ra về) sau khi đến chơi nhà bạn. Câu chào khi rời nhà người khác là 「お邪魔しました」 (đã làm phiền bạn rồi). B 「いただきます」 là câu nói trước khi ăn; C 「お待たせしました」 dùng khi đã để người khác chờ – đều không hợp lúc ra về.',
          en: "A. When leaving someone's home you say お邪魔しました; いただきます is said before eating, and お待たせしました when you have kept someone waiting.",
        },
      ],
      [
        'jlpt-n3-01-l17',
        '{店|みせ}で、もう{少|すこ}し{大|おお}きいサイズの{服|ふく}を{見|み}たいです。{店員|てんいん}に{何|なん}と{言|い}いますか。',
        [
          'もう{少|すこ}し{大|おお}きくなりましたか。',
          'もう{少|すこ}し{大|おお}きいのを{見|み}せていただけますか。',
          'もう{少|すこ}し{大|おお}きいのを{見|み}せてあげましょうか。',
        ],
        1,
        {
          vi: 'Đáp án B. Muốn nhờ nhân viên cho xem cỡ lớn hơn, dùng mẫu nhờ vả lịch sự 「〜ていただけますか」: 「もう少し大きいのを見せていただけますか」 (có thể cho tôi xem cái lớn hơn một chút không). C 「見せてあげましょうか」 là câu đề nghị giúp của người bán – sai vai; A 「大きくなりましたか」 (đã lớn hơn chưa) hỏi về sự thay đổi, không phải lời nhờ.',
          en: 'B. 見せていただけますか politely asks the clerk to show you something; C is what the clerk would offer (wrong role), and A asks whether something has become bigger.',
        },
      ],
      [
        'jlpt-n3-01-l18',
        '{会議|かいぎ}に{遅|おく}れそうです。{上司|じょうし}に{電話|でんわ}で{何|なん}と{言|い}いますか。',
        [
          '{十分|じゅっぷん}ほど{早|はや}く{来|き}てください。',
          '{十分|じゅっぷん}ほど{遅|おく}れてもらえますか。',
          '{申|もう}し{訳|わけ}ありません、{十分|じゅっぷん}ほど{遅|おく}れそうです。',
        ],
        2,
        {
          vi: 'Đáp án C. Gọi cho cấp trên khi sắp trễ họp thì phải xin lỗi và báo tình hình: 「申し訳ありません、十分ほど遅れそうです」 (xin lỗi, có lẽ tôi sẽ trễ khoảng 10 phút). A bảo cấp trên đến sớm – vô lý; B 「遅れてもらえますか」 lại nhờ cấp trên đến trễ, đảo vai người bị trễ.',
          en: 'C. You apologize and say you will probably be about ten minutes late; A tells the boss to come early, and B asks the boss to be late instead.',
        },
      ],
      [
        'jlpt-n3-01-l19',
        '{先生|せんせい}の{荷物|にもつ}が{重|おも}そうです。{何|なん}と{言|い}いますか。',
        ['お{持|も}ちしましょうか。', '{持|も}ってくださいませんか。', 'お{持|も}ちになりますか。'],
        0,
        {
          vi: 'Đáp án A. Thấy hành lý của thầy/cô có vẻ nặng, mình đề nghị mang giúp bằng khiêm nhường ngữ 「お持ちしましょうか」 (để em mang giúp nhé). B 「持ってくださいませんか」 là nhờ thầy/cô mang – ngược vai; C 「お持ちになりますか」 là tôn kính ngữ hỏi thầy/cô có tự mang không, không phải lời đề nghị giúp.',
          en: 'A. お持ちしましょうか is the humble offer to carry it for the teacher; B asks the teacher to carry something, and C only asks, in honorific form, whether the teacher will carry it.',
        },
      ],
    ] as const
  ).map(([key, situation, options, correct, explanation]) =>
    listening(
      key,
      'jlpt.listening.m4',
      script(
        ['N', 'ナレーター', `${situation}`],
        ...options.map((o, i) => ['M1', `${i + 1}`, `${i + 1}、${o}`] as const),
      ),
      // Câu hỏi giữ văn bản thường như trước D8 (chú âm chỉ ở lời thoại)
      explained(mcq(key, rubyToPlain(situation), options.map(rubyToPlain), correct, L('4')), explanation),
    ),
  ),
  // 問題5 即時応答
  ...(
    [
      [
        'jlpt-n3-01-l20',
        'M1',
        '{明日|あした}の{飲|の}み{会|かい}、{行|い}ける？',
        ['うん、{行|い}くつもり。', 'うん、{行|い}ってきたよ。', 'うん、{行|い}かなかったよ。'],
        0,
        {
          vi: 'Đáp án A. 男の人 hỏi 「明日の飲み会、行ける？」 (buổi nhậu ngày mai đi được không) – chuyện tương lai. 「うん、行くつもり」 (ừ, định đi) khớp cả thì lẫn ý. B 「行ってきたよ」 (đi về rồi) và C 「行かなかったよ」 (đã không đi) đều ở thì quá khứ, không hợp với 「明日」.',
          en: 'A. He asks about tomorrow\'s party, so "I plan to go" fits; B and C are in the past tense.',
        },
      ],
      [
        'jlpt-n3-01-l21',
        'W1',
        'このペン、ちょっと{借|か}りてもいい？',
        ['ええ、{借|か}りましたよ。', 'どうぞ、{使|つか}って。', 'ありがとう、{助|たす}かった。'],
        1,
        {
          vi: 'Đáp án B. 女の人 xin phép 「このペン、ちょっと借りてもいい？」 (mượn cái bút này một chút được không). Người cho mượn đáp 「どうぞ、使って」 (cứ dùng đi). A 「借りましたよ」 (tôi đã mượn rồi) sai vai; C 「ありがとう、助かった」 là câu của người được giúp, không phải của người cho mượn.',
          en: 'B. She asks to borrow the pen, so the lender replies "go ahead, use it"; A and C are lines for the borrower, not the lender.',
        },
      ],
      [
        'jlpt-n3-01-l22',
        'M1',
        '{今日|きょう}は{暑|あつ}いですね。',
        ['いいえ、どういたしまして。', 'ええ、{本当|ほんとう}に{暑|あつ}いですね。', 'はい、{暑|あつ}くしてください。'],
        1,
        {
          vi: 'Đáp án B. 男の人 bắt chuyện về thời tiết 「今日は暑いですね」 (hôm nay nóng nhỉ); cách đáp tự nhiên là đồng tình 「ええ、本当に暑いですね」 (vâng, nóng thật). A 「どういたしまして」 dùng để đáp lời cảm ơn; C 「暑くしてください」 (hãy làm cho nóng lên) vô nghĩa trong tình huống này.',
          en: 'B. He makes small talk about the heat, and agreeing is natural; A answers a thank-you, and C ("please make it hot") makes no sense.',
        },
      ],
      [
        'jlpt-n3-01-l23',
        'W1',
        '{田中|たなか}さん、もう{帰|かえ}っちゃった？',
        ['うん、さっき{帰|かえ}ったよ。', 'うん、これから{帰|かえ}ってきたよ。', 'ううん、{帰|かえ}ってもいいよ。'],
        0,
        {
          vi: 'Đáp án A. 女の人 hỏi 「田中さん、もう帰っちゃった？」 (anh Tanaka về mất rồi à). 「うん、さっき帰ったよ」 (ừ, vừa về lúc nãy) trả lời đúng. B ghép 「これから」 (từ giờ) với quá khứ 「帰ってきた」 nên mâu thuẫn; C 「帰ってもいいよ」 (về cũng được) là lời cho phép, không trả lời câu hỏi.',
          en: 'A. She asks whether Tanaka has already left, and "yes, he left a moment ago" answers it; B mixes future and past, and C gives permission instead.',
        },
      ],
      [
        'jlpt-n3-01-l24',
        'M1',
        '{駅|えき}までどのぐらいかかりますか。',
        [
          '{駅|えき}の{前|まえ}です。',
          '{三百円|さんびゃくえん}ぐらいです。',
          '{歩|ある}いて{十分|じゅっぷん}ぐらいです。',
        ],
        2,
        {
          vi: 'Đáp án C. 男の人 hỏi 「駅までどのぐらいかかりますか」 (đến ga mất bao lâu) – hỏi thời gian. 「歩いて十分ぐらいです」 (đi bộ khoảng 10 phút) là câu đúng. A 「駅の前です」 trả lời vị trí; B 「三百円ぐらいです」 trả lời giá tiền – bẫy vì 「かかる」 cũng dùng cho tiền.',
          en: 'C. He asks how long it takes to get to the station, so "about ten minutes on foot" fits; A gives a location and B a price (かかる can also mean cost).',
        },
      ],
      [
        'jlpt-n3-01-l25',
        'W1',
        'すみません、この{席|せき}、{空|あ}いていますか。',
        ['いいえ、{座|すわ}ってください。', 'ええ、どうぞ。', 'はい、{空|あ}いてしまいました。'],
        1,
        {
          vi: 'Đáp án B. 女の人 hỏi 「すみません、この席、空いていますか」 (ghế này còn trống không). Ghế trống thì đáp 「ええ、どうぞ」 (vâng, mời ngồi). A mâu thuẫn: 「いいえ」 (không trống) mà lại mời ngồi; C 「空いてしまいました」 dùng 「〜てしまう」 (lỡ mất) nghe như tiếc nuối, không tự nhiên và không phải lời mời.',
          en: 'B. To "is this seat free?", "yes, please go ahead" is natural; A says no yet offers the seat, and C uses an odd regretful form.',
        },
      ],
      [
        'jlpt-n3-01-l26',
        'M1',
        '{昨日|きのう}のテスト、どうだった？',
        ['{思|おも}ったより{簡単|かんたん}だったよ。', '{明日|あした}がんばるよ。', 'テストを{受|う}けたいな。'],
        0,
        {
          vi: 'Đáp án A. 男の人 hỏi 「昨日のテスト、どうだった？」 (bài kiểm tra hôm qua thế nào) – hỏi cảm nhận về việc đã qua. 「思ったより簡単だったよ」 (dễ hơn mình nghĩ) trả lời đúng. B 「明日がんばるよ」 nói về ngày mai; C 「テストを受けたいな」 (muốn đi thi) không khớp vì bài đã thi xong.',
          en: 'A. He asks how yesterday\'s test went, and "easier than I thought" answers it; B and C talk about the future.',
        },
      ],
      [
        'jlpt-n3-01-l27',
        'W1',
        '{手伝|てつだ}いましょうか。',
        [
          'はい、{手伝|てつだ}ってあげます。',
          'ありがとうございます。じゃあ、お{願|ねが}いします。',
          'いいえ、{手伝|てつだ}ってください。',
        ],
        1,
        {
          vi: 'Đáp án B. 女の人 đề nghị 「手伝いましょうか」 (để tôi giúp nhé). Nhận lời thì cảm ơn và nhờ: 「ありがとうございます。じゃあ、お願いします」. A 「手伝ってあげます」 (tôi sẽ giúp cho) là lời của người giúp – sai vai; C mâu thuẫn: 「いいえ」 (không) rồi lại 「手伝ってください」 (hãy giúp tôi).',
          en: "B. She offers help, and accepting with thanks fits; A is the helper's line, and C contradicts itself (no / please help).",
        },
      ],
      [
        'jlpt-n3-01-l28',
        'M1',
        '{窓|まど}、{閉|し}めてもいいですか。',
        ['ええ、{閉|し}まっています。', 'いいえ、{閉|し}めましょう。', 'ええ、どうぞ。'],
        2,
        {
          vi: 'Đáp án C. 男の人 xin phép 「窓、閉めてもいいですか」 (tôi đóng cửa sổ được không). Đồng ý thì đáp 「ええ、どうぞ」 (vâng, xin cứ tự nhiên). A 「閉まっています」 (đang đóng) chỉ mô tả trạng thái, không phải lời cho phép; B mâu thuẫn: 「いいえ」 (không) mà lại 「閉めましょう」 (đóng đi nào).',
          en: 'C. He asks permission to close the window, and "yes, go ahead" grants it; A only describes a state, and B contradicts itself.',
        },
      ],
    ] as const
  ).map(([key, speaker, line, options, correct, explanation]) =>
    listening(
      key,
      'jlpt.listening.m5',
      script(
        [speaker, speaker === 'M1' ? M : W, line],
        ...options.map((o, i) => [speaker === 'M1' ? 'W1' : 'M1', `${i + 1}`, `${i + 1}、${o}`] as const),
      ),
      explained(
        mcq(key, '音声を聞いて、最もよい返事を選んでください。', options.map(rubyToPlain), correct, L('5')),
        explanation,
      ),
    ),
  ),
];

export const JLPT_N3_01_READING: readonly CjkGroup[] = READING;
export const JLPT_N3_01_LISTENING: readonly CjkGroup[] = LISTENING;
