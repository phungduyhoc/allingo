import { explained, mcq, type CjkGroup } from './types.js';

/**
 * JLPT N3 – đề 01, phần 言語知識: 文字・語彙 (35 câu: 問題1 漢字読み 8 · 問題2 表記 6 · 問題3 文脈規定 11 · 問題4 言い換え類義 5
 * · 問題5 用法 5) và 文法 (23 câu: 問題1 文法形式の判断 13 · 問題2 文の組み立て 5 · 問題3 文章の文法 5). Tự biên soạn – chữ được
 * kiểm tra đánh dấu **đậm** (đề thật gạch chân), không chú âm.
 */

const V1 = ['jlpt.vocab.m1', 'kanji_reading'];
const V2 = ['jlpt.vocab.m2', 'orthography'];
const V3 = ['jlpt.vocab.m3', 'context'];
const V4 = ['jlpt.vocab.m4', 'paraphrase'];
const V5 = ['jlpt.vocab.m5', 'usage'];
const G1 = ['jlpt.grammar.m1', 'grammar_form'];
const G2 = ['jlpt.grammar.m2', 'sentence_composition'];
const G3 = ['jlpt.grammar.m3', 'text_grammar'];

const single = (section: string, part: string, q: ReturnType<typeof mcq>): CjkGroup => ({
  section_code: section,
  group_key: q.key,
  part,
  questions: [q],
});

const vocab = [
  // 問題1 漢字読み
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(
      mcq(
        'jlpt-n3-01-v01',
        '駅の近くに新しい**図書館**ができた。',
        ['としょかん', 'としょうかん', 'ずしょかん', 'ずしょうかん'],
        0,
        V1,
      ),
      {
        vi: 'Đáp án A. 図書館 đọc là としょかん (thư viện): 図 ở đây đọc と (như 図書), 書 đọc しょ ngắn, không kéo dài. B và D sai vì kéo dài thành しょう; C và D sai vì đọc 図 là ず (cách đọc trong 地図).',
        en: 'A. 図書館 (library) is read としょかん: 図 = と and 書 = しょ with a short vowel; the others lengthen しょ or misread 図 as ず.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(mcq('jlpt-n3-01-v02', 'このスープは少し**味**がうすい。', ['いろ', 'あじ', 'におい', 'かたち'], 1, V1), {
      vi: 'Đáp án B. 味 đọc kun là あじ (vị, mùi vị): 味がうすい = vị nhạt. A いろ là 色 (màu sắc), C におい là 匂い (mùi), D かたち là 形 (hình dạng); cả ba là từ khác, không phải cách đọc của 味.',
      en: 'B. 味 is read あじ (taste); 味がうすい means bland. いろ (色), におい (匂い) and かたち (形) are different words.',
    }),
  ),
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(
      mcq(
        'jlpt-n3-01-v03',
        '毎朝、公園の周りを**散歩**しています。',
        ['さんぽう', 'さんぼ', 'さんぽ', 'さっぽ'],
        2,
        V1,
      ),
      {
        vi: 'Đáp án C. 散歩 (tán bộ – đi dạo) đọc さんぽ: 歩 đứng sau ん chuyển thành âm bán đục ぽ, nguyên âm ngắn. A sai vì kéo dài thành ぽう; B sai vì dùng âm đục ぼ; D sai vì thêm âm ngắt っ.',
        en: 'C. 散歩 (a walk) is さんぽ: 歩 becomes ぽ after ん, with a short vowel. The others lengthen it, voice it as ぼ, or add a small っ.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(
      mcq(
        'jlpt-n3-01-v04',
        '会議の**資料**をコピーしておいてください。',
        ['しりょ', 'しりょう', 'じりょう', 'じりょ'],
        1,
        V1,
      ),
      {
        vi: 'Đáp án B. 資料 (tư liệu – tài liệu) đọc しりょう: 資 đọc し không đục, 料 đọc りょう có trường âm (như 料理 りょうり). A và D thiếu trường âm; C và D đọc đục 資 thành じ.',
        en: 'B. 資料 (documents) is しりょう: 資 = し (unvoiced) and 料 = りょう with a long vowel, as in 料理.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(
      mcq(
        'jlpt-n3-01-v05',
        '先週、国の友だちに手紙を**送**りました。',
        ['かえり', 'おくり', 'とおり', 'まもり'],
        1,
        V1,
      ),
      {
        vi: 'Đáp án B. 送る đọc kun là おくる (gửi), nên 送りました = おくりました (đã gửi thư). A かえり là của 帰る (trở về), C とおり là của 通る (đi qua), D まもり là của 守る (bảo vệ).',
        en: 'B. 送る is read おくる (to send). かえる is 帰る, とおる is 通る and まもる is 守る.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(
      mcq(
        'jlpt-n3-01-v06',
        '道が**混**んでいて、約束の時間に遅れた。',
        ['ならんで', 'すんで', 'こんで', 'せんで'],
        2,
        V1,
      ),
      {
        vi: 'Đáp án C. 混む đọc kun là こむ (đông, tắc nghẽn): 道が混んでいて = đường bị tắc. A ならんで là của 並ぶ (xếp hàng), B すんで là của 住む/済む (sống/xong); D せんで không phải cách đọc nào của 混.',
        en: 'C. 混む is read こむ (to be crowded); 道が混んでいる means the roads are jammed. ならぶ is 並ぶ and すむ is 住む/済む.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(
      mcq('jlpt-n3-01-v07', '私は彼の意見に**賛成**です。', ['さんせ', 'ざんせい', 'さんせい', 'さんぜい'], 2, V1),
      {
        vi: 'Đáp án C. 賛成 (tán thành – đồng ý) đọc さんせい: 賛 là さん không đục, 成 là せい có trường âm い. A thiếu い ở cuối; B đọc đục 賛 thành ざん; D đọc đục 成 thành ぜい.',
        en: 'C. 賛成 (agreement) is さんせい: 賛 = さん and 成 = せい, both unvoiced, with a long せい.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m1',
    explained(
      mcq(
        'jlpt-n3-01-v08',
        'この川は**深**いので、泳がないでください。',
        ['あさい', 'くらい', 'ひろい', 'ふかい'],
        3,
        V1,
      ),
      {
        vi: 'Đáp án D. 深い đọc kun là ふかい (sâu): sông sâu nên đừng bơi. A あさい là 浅い (nông) – nghĩa ngược lại; B くらい là 暗い (tối); C ひろい là 広い (rộng).',
        en: 'D. 深い is read ふかい (deep). あさい (浅い) is its opposite; くらい is 暗い and ひろい is 広い.',
      },
    ),
  ),
  // 問題2 表記
  single(
    'vocab',
    'jlpt.vocab.m2',
    explained(
      mcq(
        'jlpt-n3-01-v09',
        '毎日**れんしゅう**すれば、きっと上手になりますよ。',
        ['連習', '練習', '練集', '連集'],
        1,
        V2,
      ),
      {
        vi: 'Đáp án B. れんしゅう (luyện tập) viết 練習: 練 (luyện – rèn) + 習 (tập – học). A và D dùng 連 (liên – nối tiếp) cũng đọc れん nhưng sai nghĩa; C và D dùng 集 (tập – tụ tập) cũng đọc しゅう nhưng sai chữ.',
        en: 'B. れんしゅう is 練習 (練 = train, 習 = learn). 連 and 集 share the readings れん and しゅう but mean "link" and "gather".',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m2',
    explained(
      mcq(
        'jlpt-n3-01-v10',
        '明日の天気をインターネットで**しらべて**みます。',
        ['査べて', '検べて', '調べて', '探べて'],
        2,
        V2,
      ),
      {
        vi: 'Đáp án C. しらべる (tra cứu, tìm hiểu) viết 調べる với chữ 調 (điều), như trong 調査. 査 và 検 chỉ xuất hiện với âm on trong 調査, 検査, không có cách viết 〜べる; 探 đọc là さがす (tìm kiếm).',
        en: 'C. しらべる (to look up) is written 調べる. 査 and 検 appear in 調査 and 検査 but never as しらべる; 探 is さがす.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m2',
    explained(
      mcq(
        'jlpt-n3-01-v11',
        'この部屋は**せまい**ですが、駅から近くて便利です。',
        ['細い', '浅い', '低い', '狭い'],
        3,
        V2,
      ),
      {
        vi: 'Đáp án D. せまい (chật, hẹp) viết 狭い: phòng chật nhưng gần ga nên tiện. A 細い đọc ほそい (mảnh, thon), B 浅い đọc あさい (nông), C 低い đọc ひくい (thấp); đều gợi ý "nhỏ" nhưng là từ khác.',
        en: 'D. せまい (small, cramped) is 狭い. 細い is ほそい (thin), 浅い is あさい (shallow) and 低い is ひくい (low).',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m2',
    explained(mcq('jlpt-n3-01-v12', '駅の機械で**きっぷ**を買います。', ['切付', '切符', '切府', '切苻'], 1, V2), {
      vi: 'Đáp án B. きっぷ (vé) viết 切符: 符 (phù – phiếu, dấu hiệu) đọc ふ, sau っ chuyển thành ぷ. 付, 府, 苻 có hình gần giống và cũng đọc ふ nhưng không tạo thành từ "vé"; chú ý bộ trúc ⺮ trên đầu chữ 符.',
      en: 'B. きっぷ (ticket) is 切符. 付, 府 and 苻 look similar and are also read ふ, but only 符 (with the bamboo radical) forms this word.',
    }),
  ),
  single(
    'vocab',
    'jlpt.vocab.m2',
    explained(mcq('jlpt-n3-01-v13', '来週の**よてい**を教えてください。', ['予定', '予底', '預定', '余定'], 0, V2), {
      vi: 'Đáp án A. よてい (dự định, lịch trình) viết 予定: 予 (dự – trước) + 定 (định). B dùng 底 (để – đáy) cũng đọc てい; C dùng 預 (dự – gửi, như 預ける) và D dùng 余 (dư) cũng đọc よ, nhưng đều sai nghĩa.',
      en: 'A. よてい (schedule) is 予定. 底 (bottom), 預 (deposit) and 余 (surplus) share a reading but do not form this word.',
    }),
  ),
  single(
    'vocab',
    'jlpt.vocab.m2',
    explained(
      mcq(
        'jlpt-n3-01-v14',
        '試験の結果は、メールで**しらせます**。',
        ['告らせます', '示らせます', '報らせます', '知らせます'],
        3,
        V2,
      ),
      {
        vi: 'Đáp án D. しらせる (thông báo, cho biết) bắt nguồn từ 知る (biết) nên viết 知らせる. A 告 đọc つげる, B 示 đọc しめす; C 報 thường dùng trong 報告 (báo cáo), cách viết chuẩn với okurigana らせる là 知らせる.',
        en: 'D. しらせる (to inform) comes from 知る, so it is written 知らせる. 告 is つげる, 示 is しめす, and 報 is not the standard spelling.',
      },
    ),
  ),
  // 問題3 文脈規定
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v15',
        '雨が降りそうなので、かさを（　　）出かけた。',
        ['もって', 'かして', 'ひろって', 'わたして'],
        0,
        V3,
      ),
      {
        vi: 'Đáp án A. かさをもって出かける (持つ – cầm, mang) = mang ô theo khi ra ngoài, hợp với lý do "trời sắp mưa". B かして (cho mượn), C ひろって (nhặt lên), D わたして (đưa cho ai) đều cần người nhận hoặc hoàn cảnh khác, không hợp mạch câu.',
        en: 'A. かさをもって出かける means leaving with an umbrella because rain looks likely. Lending, picking up or handing over do not fit.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq('jlpt-n3-01-v16', '毎日運動しているので、最近体の（　　）がいい。', ['様子', '態度', '調子', '景色'], 2, V3),
      {
        vi: 'Đáp án C. 調子 (điều tử) chỉ tình trạng, phong độ; 体の調子がいい = cơ thể khoẻ, trạng thái tốt, hợp với "vì tập thể dục mỗi ngày". A 様子 là dáng vẻ, tình hình nhìn từ bên ngoài; B 態度 là thái độ; D 景色 là phong cảnh.',
        en: 'C. 体の調子がいい means being in good physical condition. 様子 (appearance), 態度 (attitude) and 景色 (scenery) do not collocate here.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v17',
        '部屋が暗いので、電気を（　　）ください。',
        ['きって', 'あけて', 'おこして', 'つけて'],
        3,
        V3,
      ),
      {
        vi: 'Đáp án D. 電気をつける = bật đèn, hợp với lý do "phòng tối". A 電気をきる (tắt điện) ngược nghĩa; B あける dùng cho cửa, hộp (mở ra); C おこす là đánh thức, dựng dậy, không đi với 電気.',
        en: 'D. 電気をつける means to turn on the light, which suits a dark room. きる would switch it off; あける and おこす do not collocate with 電気.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v18',
        '道に迷ったので、交番で道を（　　）。',
        ['たずねた', 'しらべた', 'さがした', 'おしえた'],
        0,
        V3,
      ),
      {
        vi: 'Đáp án A. 道をたずねる (尋ねる) = hỏi đường, hợp với "bị lạc nên đến đồn cảnh sát". B しらべる là tự tra cứu; C さがす là tìm kiếm (đồ vật, người); D おしえる là chỉ cho người khác – sai chiều vì người bị lạc là người đi hỏi.',
        en: 'A. 道をたずねる means to ask the way. The lost person asks, so おしえる (to tell) is the wrong direction; しらべる and さがす mean look up and search.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v19',
        '熱があるので、今日は会社を（　　）ことにした。',
        ['やめる', '休む', '止める', '欠ける'],
        1,
        V3,
      ),
      {
        vi: 'Đáp án B. 会社を休む = nghỉ làm (tạm thời), hợp với "hôm nay bị sốt". A やめる (và C 止める khi đọc là やめる) nghĩa là nghỉ hẳn, bỏ việc – quá mức so với một cơn sốt; D 欠ける (bị thiếu, sứt mẻ) là tự động từ, không nhận 会社を.',
        en: 'B. 会社を休む means taking a day off work. やめる/止める would mean quitting for good, and 欠ける is intransitive (to be missing).',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq('jlpt-n3-01-v20', '彼は約束を必ず（　　）人です。', ['ふせぐ', 'すくう', 'まもる', 'たもつ'], 2, V3),
      {
        vi: 'Đáp án C. 約束をまもる (守る) = giữ lời hứa – kết hợp cố định. A ふせぐ (防ぐ) là phòng tránh; B すくう (救う) là cứu giúp; D たもつ (保つ) là duy trì nhiệt độ, trạng thái…, không đi với 約束.',
        en: 'C. 約束をまもる is the set phrase for keeping a promise. ふせぐ (prevent), すくう (rescue) and たもつ (maintain) do not take 約束.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v21',
        'このレストランはいつも（　　）いて、予約が取りにくい。',
        ['すいて', 'こんで', 'あいて', 'ひらいて'],
        1,
        V3,
      ),
      {
        vi: 'Đáp án B. こんでいる (混んでいる) = đông khách, vì vậy khó đặt chỗ. A すいて (vắng) và C あいて (còn trống) mang nghĩa ngược lại, mâu thuẫn với "khó đặt chỗ"; D ひらいて (mở ra) không diễn tả mức độ đông.',
        en: 'B. こんでいる (crowded) explains why reservations are hard to get. すいている and あいている mean the opposite.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq('jlpt-n3-01-v22', '会議の時間が三時から四時に（　　）になった。', ['交換', '移動', '返事', '変更'], 3, V3),
      {
        vi: 'Đáp án D. 変更 (biến canh – thay đổi) dùng khi đổi giờ, đổi lịch: 三時から四時に変更になった = được đổi từ 3 giờ sang 4 giờ. A 交換 là trao đổi (đồ vật); B 移動 là di chuyển vị trí; C 返事 là trả lời.',
        en: 'D. 変更 (change) is used for rescheduling a time. 交換 (exchange), 移動 (moving) and 返事 (reply) do not fit.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v23',
        '寝る前にコーヒーを飲むと、（　　）眠れなくなる。',
        ['なかなか', 'ずっと', 'さっき', 'やっと'],
        0,
        V3,
      ),
      {
        vi: 'Đáp án A. なかなか + phủ định = mãi mà không…, khó mà…: なかなか眠れない = trằn trọc mãi không ngủ được. D やっと (cuối cùng cũng) đi với kết quả mong đợi; B ずっと (suốt) không tự nhiên với 〜なくなる; C さっき (lúc nãy) chỉ quá khứ, mâu thuẫn với câu nói về thói quen chung 〜と、〜なくなる.',
        en: 'A. なかなか with a negative means "not easily": なかなか眠れない = cannot fall asleep easily. やっと and ずっと do not fit, and さっき (a moment ago) clashes with this general statement.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v24',
        '料理に塩を（　　）すぎて、からくなってしまった。',
        ['出し', '入れ', '置き', '付け'],
        1,
        V3,
      ),
      {
        vi: 'Đáp án B. 塩を入れる = cho muối vào món ăn; 入れすぎて = cho quá nhiều nên bị mặn (からい). A 出す là lấy ra; C 置く là đặt, để; D 付ける dùng khi chấm hoặc phết lên bề mặt, không phải cách nói thông thường khi nêm muối vào món.',
        en: 'B. 塩を入れる means to add salt; 入れすぎる means adding too much, hence the salty taste. 出す, 置く and 付ける do not fit.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m3',
    explained(
      mcq(
        'jlpt-n3-01-v25',
        '新しいパソコンの使い方に、やっと（　　）きた。',
        ['あきて', 'わすれて', 'なれて', 'つかれて'],
        2,
        V3,
      ),
      {
        vi: 'Đáp án C. 〜になれる (慣れる) = quen với…; やっとなれてきた = cuối cùng cũng dần quen cách dùng máy tính mới. A あきて (chán) và D つかれて (mệt) mang nghĩa tiêu cực, không hợp với やっと (điều mong đợi); B わすれる cần trợ từ を chứ không phải に.',
        en: 'C. 〜になれる means to get used to; やっと signals a hoped-for result. あきる and つかれる are negative, and わすれる takes を, not に.',
      },
    ),
  ),
  // 問題4 言い換え類義
  single(
    'vocab',
    'jlpt.vocab.m4',
    explained(
      mcq(
        'jlpt-n3-01-v26',
        '父は**たいてい**七時に家に帰ります。',
        ['必ず', 'ときどき', 'ほとんどいつも', 'たまに'],
        2,
        V4,
      ),
      {
        vi: 'Đáp án C. たいてい = thường thường, hầu như lúc nào cũng, nên tương đương ほとんどいつも. A 必ず (nhất định, luôn luôn không trừ lần nào) quá tuyệt đối; B ときどき (thỉnh thoảng) và D たまに (hiếm khi) chỉ tần suất thấp hơn nhiều.',
        en: 'C. たいてい means usually, i.e. ほとんどいつも. 必ず is too absolute; ときどき and たまに are much less frequent.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m4',
    explained(
      mcq('jlpt-n3-01-v27', '彼女は**うつくしい**声で歌った。', ['大きな', 'きれいな', '低い', '高い'], 1, V4),
      {
        vi: 'Đáp án B. うつくしい (美しい – đẹp) gần nghĩa nhất với きれいな (đẹp, trong trẻo) khi nói về giọng hát. A 大きな (to), C 低い (trầm), D 高い (cao) chỉ âm lượng hoặc cao độ, không phải vẻ đẹp của giọng.',
        en: 'B. うつくしい (beautiful) is closest to きれいな. 大きな, 低い and 高い describe volume or pitch, not beauty.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m4',
    explained(
      mcq(
        'jlpt-n3-01-v28',
        '試験が終わって、**ほっとした**。',
        ['びっくりした', 'がっかりした', 'いらいらした', '安心した'],
        3,
        V4,
      ),
      {
        vi: 'Đáp án D. ほっとする = thở phào, nhẹ nhõm, đồng nghĩa với 安心する (an tâm) – hợp với cảm giác sau khi thi xong. A びっくりする là giật mình, B がっかりする là thất vọng, C いらいらする là bực bội, sốt ruột.',
        en: 'D. ほっとする means to feel relieved, the same as 安心する. びっくり (surprised), がっかり (disappointed) and いらいら (irritated) differ.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m4',
    explained(
      mcq('jlpt-n3-01-v29', '今の仕事は**きつい**。', ['たいへんだ', '簡単だ', '楽しい', 'つまらない'], 0, V4),
      {
        vi: 'Đáp án A. きつい khi nói về công việc nghĩa là vất vả, nặng nhọc, tương đương たいへんだ. B 簡単だ (đơn giản) và C 楽しい (vui) mang nghĩa ngược lại; D つまらない là nhàm chán, không phải vất vả.',
        en: 'A. きつい here means hard or demanding, like たいへんだ. 簡単だ and 楽しい are the opposite, and つまらない means boring.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m4',
    explained(
      mcq(
        'jlpt-n3-01-v30',
        '明日の会議は**中止**になった。',
        ['早く終わった', '遅れて始まった', '行われないことになった', '場所が変わった'],
        2,
        V4,
      ),
      {
        vi: 'Đáp án C. 中止 (trung chỉ) = huỷ bỏ, không tổ chức nữa, tức là 行われないことになった. A (kết thúc sớm) và B (bắt đầu muộn) nghĩa là cuộc họp vẫn diễn ra; D (đổi địa điểm) là thay đổi, không phải 中止.',
        en: 'C. 中止 means cancellation, so the meeting will not be held. Ending early, starting late or changing the venue all mean it still takes place.',
      },
    ),
  ),
  // 問題5 用法
  single(
    'vocab',
    'jlpt.vocab.m5',
    explained(
      mcq(
        'jlpt-n3-01-v31',
        'つぎの言葉の使い方として最もよいものを選びなさい。\n**まぜる**',
        [
          '電車がまぜていて、座れなかった。',
          '友だちと意見をまぜて、楽しかった。',
          '卵と砂糖をよくまぜてください。',
          '古い服をまぜて、新しい服を買った。',
        ],
        2,
        V5,
      ),
      {
        vi: 'Đáp án C. まぜる (混ぜる) = trộn, khuấy các thứ vào nhau: 卵と砂糖をよくまぜる = trộn đều trứng với đường. A phải là 混んでいて (đông người); B nên dùng 交換して (trao đổi ý kiến); D nên là 捨てて hoặc 売って (vứt/bán đồ cũ).',
        en: 'C. まぜる means to mix ingredients together. A needs 混んで (crowded), B needs 交換して (exchange) and D needs something like 捨てて (throw away).',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m5',
    explained(
      mcq(
        'jlpt-n3-01-v32',
        'つぎの言葉の使い方として最もよいものを選びなさい。\n**たまる**',
        [
          '毎月少しずつお金がたまって、旅行に行けた。',
          '電車の時間にたまって、急いで走った。',
          '雨がたまったので、かさをさした。',
          '窓をたまって、部屋を明るくした。',
        ],
        0,
        V5,
      ),
      {
        vi: 'Đáp án A. たまる (貯まる/溜まる) = dồn lại, tích lại dần: お金がたまる = để dành được tiền. B phải là 間に合う (kịp giờ); C nên là 降ってきた (mưa bắt đầu rơi) – 雨がたまる chỉ nước mưa đọng lại; D phải là 開けて (mở cửa sổ).',
        en: 'A. たまる means to accumulate, as with savings. B needs 間に合う, C needs 降ってきた, and D needs 開けて.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m5',
    explained(
      mcq(
        'jlpt-n3-01-v33',
        'つぎの言葉の使い方として最もよいものを選びなさい。\n**さっぱり**',
        [
          '雨がさっぱり降っている。',
          '彼はもうすぐさっぱり来ます。',
          '今日はさっぱり暑いですね。',
          '説明を聞いたが、さっぱりわからなかった。',
        ],
        3,
        V5,
      ),
      {
        vi: 'Đáp án D. さっぱり + phủ định = hoàn toàn không…: さっぱりわからなかった = chẳng hiểu gì cả. A nên dùng ざあざあ (mưa xối xả); B thừa さっぱり, chỉ cần もうすぐ来ます; C nên dùng とても (rất) – さっぱり không dùng để nhấn mạnh mức độ trong câu khẳng định.',
        en: 'D. さっぱり with a negative means "not at all": さっぱりわからない = have no idea. A needs ざあざあ, C needs とても, and B does not need it at all.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m5',
    explained(
      mcq(
        'jlpt-n3-01-v34',
        'つぎの言葉の使い方として最もよいものを選びなさい。\n**おくれる**',
        [
          '友だちに手紙をおくれた。',
          '事故があって、電車が十分おくれた。',
          'この料理は少しおくれて塩を入れる。',
          '駅までおくれて歩いた。',
        ],
        1,
        V5,
      ),
      {
        vi: 'Đáp án B. おくれる (遅れる) = bị trễ, chậm so với giờ quy định: 電車が十分おくれた = tàu trễ mười phút. A phải là 送った (おくった – đã gửi), dễ nhầm vì cùng âm おく; C nên là あとで (sau đó); D nên là ゆっくり (thong thả).',
        en: 'B. おくれる (遅れる) means to be late: the train was ten minutes late. A confuses it with 送る (おくった); C and D need あとで and ゆっくり.',
      },
    ),
  ),
  single(
    'vocab',
    'jlpt.vocab.m5',
    explained(
      mcq(
        'jlpt-n3-01-v35',
        'つぎの言葉の使い方として最もよいものを選びなさい。\n**ぴったり**',
        [
          '今日はぴったり寒いですね。',
          '彼はぴったり大きな声で笑った。',
          '新しい靴のサイズが足にぴったりだ。',
          '道がぴったり混んでいる。',
        ],
        2,
        V5,
      ),
      {
        vi: 'Đáp án C. ぴったり = vừa khít, vừa vặn: 靴のサイズが足にぴったりだ = cỡ giày vừa khít chân. A và D dùng ぴったり như "rất", phải là とても/すごく; B nên là 急に (bỗng nhiên) – ぴったり không chỉ mức độ hay cách cười.',
        en: 'C. ぴったり means a perfect fit: the shoes fit exactly. In A, B and D it is misused as an intensifier; とても or 急に would fit there.',
      },
    ),
  ),
];

const STAR = '★に入る最もよいものを選びなさい。\n';

const grammar: CjkGroup[] = [
  // 問題1 文法形式の判断
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g01',
        '雨が降っている（　　）、試合は予定どおり行われた。',
        ['のに', 'ので', 'から', 'ために'],
        0,
        G1,
      ),
      {
        vi: 'Đáp án A. Thể thường + のに = "vậy mà, thế mà", nối hai vế trái với dự đoán: trời đang mưa vậy mà trận đấu vẫn diễn ra theo lịch. B ので và C から chỉ nguyên nhân – mưa không thể là lý do để trận đấu vẫn diễn ra; D ために chỉ mục đích/nguyên nhân, cũng sai.',
        en: 'A. のに links contrasting clauses ("even though"): it was raining, yet the match went ahead. ので, から and ために express reason or purpose.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq('jlpt-n3-01-g02', 'このパソコンは古い（　　）、まだよく動く。', ['から', 'ので', 'けれど', 'ため'], 2, G1),
      {
        vi: 'Đáp án C. Aい + けれど = "tuy… nhưng…", nối hai vế đối lập: máy tính cũ nhưng vẫn chạy tốt. A から, B ので, D ため đều chỉ nguyên nhân; nói "vì cũ nên vẫn chạy tốt" là phi lý.',
        en: 'C. けれど means "although": the PC is old but still runs well. から, ので and ため give a reason, which makes no sense here.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g03',
        '弟にケーキを食べ（　　）、とても悔しかった。',
        ['させて', 'られて', 'させられて', 'させてもらって'],
        1,
        G1,
      ),
      {
        vi: 'Đáp án B. 食べられる ở đây là bị động "chịu thiệt" (迷惑の受身): 弟にケーキを食べられた = bị em trai ăn mất bánh, nên rất tức (悔しい). A させて (bắt/cho em ăn) và D させてもらって (được em cho ăn) không gây tức; C させられて (bị em ép ăn) không hợp với 悔しい.',
        en: 'B. 食べられる is the adversative passive: my brother ate my cake, which annoyed me. Causative or causative-passive forms do not fit 悔しかった.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g04',
        '明日は試験なので、早く起き（　　）なりません。',
        ['なければ', 'なくても', 'ないで', 'なくて'],
        0,
        G1,
      ),
      {
        vi: 'Đáp án A. 〜なければなりません (Vない bỏ い + ければ) = phải…: mai thi nên phải dậy sớm. B なくても phải đi với いい (không… cũng được); D thiếu は – phải là なくてはなりません mới đúng; C ないで không nối với なりません.',
        en: 'A. 〜なければなりません means "must": I must get up early. なくても needs いい, なくて lacks は (なくては), and ないで does not form this pattern.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g05',
        '兄は医者になる（　　）、毎日遅くまで勉強している。',
        ['ばかりに', 'ために', 'くせに', 'わりに'],
        1,
        G1,
      ),
      {
        vi: 'Đáp án B. Vる + ために = để (chỉ mục đích): anh trai học đến khuya mỗi ngày để trở thành bác sĩ. A ばかりに = chỉ vì… mà (dẫn tới kết quả xấu); C くせに = vậy mà (hàm ý chê trách); D わりに = so với… thì; cả ba không diễn tả mục đích.',
        en: 'B. Vる + ために expresses purpose: he studies late to become a doctor. ばかりに (bad result), くせに (criticism) and わりに (considering) do not fit.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq('jlpt-n3-01-g06', '子どもの（　　）、よくこの川で遊んだものだ。', ['うち', 'あいだ', 'ころ', 'まえ'], 2, G1),
      {
        vi: 'Đáp án C. Nの + ころ = hồi, thời…: 子どものころ = hồi còn nhỏ, đi cùng 〜たものだ (hồi tưởng thói quen trong quá khứ). A うち thường đi với に (子どものうちに – nhân lúc còn nhỏ); B あいだ chỉ một khoảng liên tục, không tự nhiên ở đây; D まえ là "trước mặt đứa trẻ".',
        en: 'C. 子どものころ means "when I was a child", matching the nostalgic 〜たものだ. 子どものまえ would mean "in front of a child".',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g07',
        '空が暗くなってきた。もうすぐ雨が降り（　　）だ。',
        ['よう', 'らしい', 'みたい', 'そう'],
        3,
        G1,
      ),
      {
        vi: 'Đáp án D. Vます (bỏ ます) + そうだ = có vẻ sắp…, dựa trên điều quan sát được: trời tối dần, sắp mưa. Chỉ そう nối được với 降り; A よう, B らしい, C みたい đều phải đi với thể thường 降る (降るようだ, 降るらしい, 降るみたいだ).',
        en: 'D. The masu-stem 降り + そうだ means "it looks like it will rain". よう, らしい and みたい need the plain form 降る.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(mcq('jlpt-n3-01-g08', '何度電話して（　　）、彼は出なかった。', ['は', 'も', 'から', 'まで'], 1, G1), {
      vi: 'Đáp án B. 何度/いくら + Vて + も = dù… bao nhiêu lần cũng (không)…: gọi bao nhiêu lần anh ấy cũng không nghe máy. A は, C から, D まで không tạo được nghĩa nhượng bộ đi cùng 何度.',
      en: 'B. 何度〜ても means "no matter how many times": however often I called, he did not answer. The other particles do not form this concession.',
    }),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g09',
        '子どものころ、毎週母に部屋の掃除を（　　）、いやだった。',
        ['させられて', 'させて', 'してもらって', 'してあげて'],
        0,
        G1,
      ),
      {
        vi: 'Đáp án A. させられる là thể sai khiến bị động: 母に掃除をさせられた = bị mẹ bắt dọn phòng, nên thấy khó chịu (いやだった). B させて là mình bắt mẹ dọn; C してもらって là được mẹ dọn giúp – mang ý biết ơn, mâu thuẫn với いやだった; D してあげて là mình dọn giúp mẹ.',
        en: 'A. The causative-passive させられる means being made to do something: my mother made me clean my room. させて and してあげて reverse the roles, and してもらって (a favour received) clashes with いやだった.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq('jlpt-n3-01-g10', 'この本は難しすぎて、私（　　）読めません。', ['には', 'では', 'へ', 'とは'], 0, G1),
      {
        vi: 'Đáp án A. Nには + động từ khả năng = đối với N thì (không) thể…: 私には読めません = với tôi thì không đọc nổi; には đánh dấu người có/không có năng lực. B では nêu nơi chốn, phương tiện; C へ chỉ hướng di chuyển; D とは dùng để định nghĩa, so sánh – đều không đánh dấu chủ thể khả năng.',
        en: 'A. には marks who has (or lacks) the ability with potential verbs: 私には読めない = it is beyond me. では, へ and とは cannot mark the person who is able.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g11',
        '先生が（　　）ことを、ノートに書いておきましょう。',
        ['申した', 'うかがった', 'おっしゃった', 'いただいた'],
        2,
        G1,
      ),
      {
        vi: 'Đáp án C. おっしゃる là tôn kính ngữ của 言う, dùng cho hành động của 先生: 先生がおっしゃったこと = điều thầy đã nói. A 申す là khiêm nhường ngữ của 言う (chỉ dùng cho mình); B うかがう là khiêm nhường của 聞く/訪ねる; D いただく là khiêm nhường của もらう/食べる.',
        en: 'C. おっしゃる is the honorific form of 言う, used for the teacher. 申す, うかがう and いただく are humble forms for the speaker.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq('jlpt-n3-01-g12', '雨がや（　　）、出かけましょう。', ['まないと', 'んでも', 'んだら', 'んだのに'], 2, G1),
      {
        vi: 'Đáp án C. Vた + ら = khi/nếu… (xong) thì…, cho phép vế sau là lời rủ rê ましょう: 雨がやんだら出かけましょう = tạnh mưa rồi thì mình đi nhé. A 〜ないと không đi với vế ý chí ましょう; B やんでも (dù có tạnh) và D やんだのに (vậy mà đã tạnh) sai nghĩa.',
        en: 'C. 〜たら can be followed by a suggestion: once the rain stops, let us go out. と cannot precede ましょう, and ても/のに give the wrong meaning.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m1',
    explained(
      mcq(
        'jlpt-n3-01-g13',
        'この料理は作り方さえ知っていれば、だれ（　　）作れます。',
        ['でも', 'にも', 'とも', 'しか'],
        0,
        G1,
      ),
      {
        vi: 'Đáp án A. Từ nghi vấn + でも = bất cứ…: だれでも作れます = ai cũng nấu được. B にも, C とも, D しか thường đi với phủ định (だれにも作れない – không ai làm được; しか〜ない – chỉ…), mâu thuẫn với động từ khẳng định 作れます.',
        en: 'A. だれでも means "anyone": anyone can cook it. にも, とも and しか normally require a negative verb.',
      },
    ),
  ),
  // 問題2 文の組み立て（★の位置に入る語）
  single(
    'grammar',
    'jlpt.grammar.m2',
    explained(
      mcq('jlpt-n3-01-g14', `${STAR}私は ＿＿ ＿＿ ★ ＿＿ 好きです。`, ['本を', '読む', 'のが', '寝る前に'], 1, G2),
      {
        vi: 'Đáp án B. Câu đúng: 私は 寝る前に 本を 読む のが 好きです (Tôi thích đọc sách trước khi ngủ). 寝る前に bổ nghĩa cho 読む, 本を là tân ngữ của 読む, のが danh từ hoá cả cụm trước 好き; ô ★ (vị trí thứ 3) là 読む.',
        en: 'B. Order: 寝る前に / 本を / 読む / のが 好きです. The third slot (★) is 読む.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m2',
    explained(
      mcq(
        'jlpt-n3-01-g15',
        `${STAR}＿＿ ＿＿ ★ ＿＿ 、ここでもう少し待ちましょう。`,
        ['まで', '雨が', 'この', 'やむ'],
        3,
        G2,
      ),
      {
        vi: 'Đáp án D. Câu đúng: この 雨が やむ まで、ここでもう少し待ちましょう (Hãy đợi ở đây thêm chút nữa cho đến khi cơn mưa này tạnh). この phải đứng ngay trước danh từ 雨, 雨が là chủ ngữ của やむ, Vる + まで = cho đến khi nên まで đứng sát dấu phẩy; ô ★ (vị trí thứ 3) là やむ.',
        en: 'D. Order: この / 雨が / やむ / まで. この must precede 雨, and Vる + まで ("until") closes the clause, so ★ (third slot) is やむ.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m2',
    explained(
      mcq(
        'jlpt-n3-01-g16',
        `${STAR}田中さんは いつも ＿＿ ★ ＿＿ ＿＿ です。`,
        ['好かれている', '人', 'みんなに', '明るくて'],
        2,
        G2,
      ),
      {
        vi: 'Đáp án C. Câu đúng: 田中さんは いつも 明るくて みんなに 好かれている 人 です (Anh Tanaka là người lúc nào cũng vui vẻ, được mọi người yêu mến). Chỉ danh từ 人 đứng được trước です, 好かれている bổ nghĩa cho 人, tác nhân bị động みんなに đứng ngay trước 好かれている; ô ★ (vị trí thứ 2) là みんなに.',
        en: 'C. Order: 明るくて / みんなに / 好かれている / 人 です. Only 人 can precede です, 好かれている modifies it, and the agent みんなに comes right before, so ★ (second slot) is みんなに.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m2',
    explained(
      mcq(
        'jlpt-n3-01-g17',
        `${STAR}この問題は ＿＿ ★ ＿＿ ＿＿ わからなかった。`,
        ['いくら', '答えが', '難しくて', '考えても'],
        0,
        G2,
      ),
      {
        vi: 'Đáp án A. Câu đúng: この問題は 難しくて いくら 考えても 答えが わからなかった (Bài này khó, nghĩ mãi vẫn không ra đáp án). いくら〜ても = dù… bao nhiêu đi nữa, nên いくら đứng ngay trước 考えても, còn 答えが đi liền với わからなかった; ô ★ (vị trí thứ 2) là いくら.',
        en: 'A. Order: 難しくて / いくら / 考えても / 答えが. いくら pairs with 〜ても and 答えが goes with わからなかった, so ★ (second slot) is いくら.',
      },
    ),
  ),
  single(
    'grammar',
    'jlpt.grammar.m2',
    explained(
      mcq(
        'jlpt-n3-01-g18',
        `${STAR}急いで ＿＿ ＿＿ ★ ＿＿ 、電車はもう出たあとだった。`,
        ['のに', '走って', '駅に', '着いた'],
        3,
        G2,
      ),
      {
        vi: 'Đáp án D. Câu đúng: 急いで 走って 駅に 着いた のに、電車はもう出たあとだった (Đã vội chạy đến ga vậy mà tàu đã chạy mất). 急いで đi liền với 走って, のに nối sau thể thường 着いた và đứng cuối vế; ô ★ (vị trí thứ 3) là 着いた.',
        en: 'D. Order: 走って / 駅に / 着いた / のに. のに follows the plain form 着いた at the end of the clause, so ★ is 着いた.',
      },
    ),
  ),
];

/** 問題3 文章の文法 – 留学生の作文（空欄（１）〜（５）） */
const ASAICHI_BODY = [
  '日曜日の朝',
  '　私は毎週日曜日の朝、近くの公園で開かれている「朝市」に行きます。朝市では、近くの農家の人たちが、自分の畑でとれた野菜や果物を売って（１）。',
  '　初めて行ったときは、日本語がまだ上手ではなかったので、何を買えばいいのか分かりませんでした。（２）、店のおばあさんが、野菜の名前や料理の仕方をゆっくり教えてくれました。',
  '　それから、私は自然に毎週朝市に通う（３）。今では、おばあさんと話すのが楽しみの一つです。先週は、おばあさんに教えてもらった料理を作って、友だちに（４）。友だちはとても喜んでくれました。',
  '　朝市は、新鮮な野菜が買える（５）、町の人と知り合える大切な場所だと思います。',
].join('\n');

grammar.push({
  section_code: 'grammar',
  group_key: 'jlpt-n3-01-g-asaichi',
  part: 'jlpt.grammar.m3',
  passage: { kind: 'reading_passage', title: '日曜日の朝', body: ASAICHI_BODY },
  questions: [
    explained(
      mcq('jlpt-n3-01-g19', '（１）に入る最もよいものはどれか。', ['います', 'みます', 'おきます', 'あります'], 0, G3),
      {
        vi: 'Đáp án A. Vて + います diễn tả hành động diễn ra thường xuyên: ở chợ sáng, nông dân bán rau quả hái từ ruộng nhà. B 〜てみます là thử làm; C 〜ておきます là làm sẵn; D 〜てあります chỉ trạng thái kết quả, đối tượng đi với が và không nêu người làm, nên không hợp với 農家の人たちが…を売って.',
        en: 'A. 〜ています describes a habitual action: farmers sell their produce at the market. 〜てみる (try), 〜ておく (prepare) and 〜てある (resulting state) do not fit.',
      },
    ),
    explained(
      mcq('jlpt-n3-01-g20', '（２）に入る最もよいものはどれか。', ['つまり', 'すると', 'たとえば', 'なぜなら'], 1, G3),
      {
        vi: 'Đáp án B. すると = thế rồi, ngay lúc đó (sự việc tiếp theo xảy ra): người viết không biết nên mua gì, thế rồi bà cụ bán hàng chậm rãi chỉ cho. A つまり (tức là) để tóm lại; C たとえば (ví dụ) để nêu ví dụ; D なぜなら (bởi vì) để nêu lý do – đều không hợp mạch kể chuyện.',
        en: 'B. すると introduces what happened next: I did not know what to buy, and then the old lady helped me. つまり, たとえば and なぜなら do not fit the narrative.',
      },
    ),
    explained(
      mcq(
        'jlpt-n3-01-g21',
        '（３）に入る最もよいものはどれか。',
        ['ことにしました', 'ようになりました', 'ところでした', 'はずでした'],
        1,
        G3,
      ),
      {
        vi: 'Đáp án B. Vる + ようになる = dần dần trở nên…, chỉ sự thay đổi thói quen diễn ra tự nhiên, khớp với từ 自然に trong câu. A ことにしました là quyết định có chủ ý – mâu thuẫn với 自然に; C ところでした (suýt nữa thì) và D はずでした (lẽ ra) sai nghĩa.',
        en: 'B. 〜ようになる describes a gradual change, matching 自然に. ことにする is a deliberate decision; ところだった and はずだった do not fit.',
      },
    ),
    explained(
      mcq(
        'jlpt-n3-01-g22',
        '（４）に入る最もよいものはどれか。',
        ['いただきました', 'めしあがりました', 'ごちそうしました', 'ごちそうになりました'],
        2,
        G3,
      ),
      {
        vi: 'Đáp án C. ごちそうする = đãi (ai) ăn: tôi nấu món bà cụ dạy rồi đãi bạn, nên bạn rất vui (喜んでくれました). D ごちそうになる là được người khác đãi – ngược chiều; A いただく là khiêm nhường "nhận/ăn"; B めしあがる là tôn kính "ăn" dành cho người khác, không dùng cho hành động của mình.',
        en: 'C. ごちそうする means to treat someone to a meal: I cooked for my friends. ごちそうになる is being treated; いただく and めしあがる are polite verbs for eating.',
      },
    ),
    explained(
      mcq('jlpt-n3-01-g23', '（５）に入る最もよいものはどれか。', ['しか', 'ばかりで', 'だけで', 'だけでなく'], 3, G3),
      {
        vi: 'Đáp án D. 〜だけでなく = không chỉ… mà còn…: chợ sáng không chỉ là nơi mua được rau tươi mà còn là nơi quen biết người trong phố. A しか cần động từ phủ định; B ばかりで và C だけで (chỉ cần… là) không tạo ý bổ sung "mà còn".',
        en: 'D. 〜だけでなく means "not only": the market offers fresh vegetables and a place to meet people. しか needs a negative, and ばかりで/だけで lack the additive sense.',
      },
    ),
  ],
});

export const JLPT_N3_01_LANGUAGE: readonly CjkGroup[] = [...vocab, ...grammar];
