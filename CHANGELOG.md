# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/); phiên bản theo SemVer. Chi tiết từng gói: `git log`,
`docs/HANDOFF.md`, ADR trong `docs/adr/`.

## [0.9.0-beta] – chưa phát hành

Bản beta đầu tiên: đủ tính năng học/luyện thi 4 chương trình, B2B, thanh toán, vận hành. Chưa chạy với hạ tầng và nhà cung cấp
thật (xem "Đã biết").

### Thêm
- **Luyện thi**: TOEIC L&R + S&W đầy đủ; IELTS 4 kỹ năng trong một đề (computer-delivered, band ước tính); JLPT N3 và HSK 3 (quy đổi
  điểm theo cấp, chú âm furigana/pinyin); 14 dạng câu IELTS; Exam Mode khoá gia sư AI.
- **AI**: giải thích song ngữ, gia sư, chấm Writing/Speaking theo rubric, chấm phát âm (Azure Speech), hội thoại giọng nói thời gian
  thực (LiveKit + Gemini Live) với hạn mức phút; mọi lời gọi qua AI Gateway, prompt có phiên bản + eval.
- **Học**: lộ trình thích ứng tới ngày thi, bài học từng bước, từ vựng FSRS + bộ từ của tôi, shadowing YouTube, chép chính tả, sổ
  lỗi, đồng bộ lộ trình sang Google Calendar.
- **B2B**: tổ chức, lớp, lời mời, ghế học viên (RLS theo tổ chức), giao bài + báo cáo lớp; **bán gói B2B** bằng báo giá – chấp
  thuận kèm MST (hợp đồng điện tử), chuyển khoản/cổng online, ghế + hoá đơn theo MST tự động, báo giá gia hạn trước khi hết hạn.
- **Thanh toán**: VNPay/MoMo/ZaloPay (webhook-first), subscription + credit, khuyến mãi, referral, hoá đơn điện tử MISA.
- **Nền tảng**: giao diện vi/en (+ ja/ko/th bản nháp, tắt mặc định), PWA, app mobile Expo (đăng nhập, luyện tập, ôn từ, Speaking,
  ngoại tuyến, **thông báo đẩy**), OTP qua email/**SMS eSMS**/**Zalo ZNS** (dự phòng SMS).
- **Vận hành**: Terraform dev/staging/**production** (Azure Container Apps), deploy staging + **production canary** (2 lần duyệt,
  rollback tự động), `pnpm ops:check` kiểm credential/kết nối 28 nhà cung cấp + luật cấu hình, OpenTelemetry/Prometheus/Grafana,
  Lighthouse CI, ngân sách JS theo route, xếp hạng tìm kiếm Meilisearch, k6 "ngày thi".

- **Bộ cài dùng thử Windows** (`infra/windows`, ADR-0053): `Allingo-Setup-<ver>.exe` nhập distro WSL2 chứa sẵn API/worker/web +
  PostgreSQL/Valkey/Mailpit và dữ liệu demo, chạy offline với nhà cung cấp giả lập; âm thanh thật bằng khoá Azure Speech + "Tạo lại
  âm thanh đề"; biến `LOG_FORMAT` (auto | pretty | json) cho API; `seed:media` chạy được trong image runtime (`start:seed-media`).

- **Giải thích của tác giả cho mọi câu** (D7): JLPT N3 102 câu, HSK 3 80 câu, hướng dẫn làm bài 44 đề nói/viết (TOEIC S&W, IELTS
  W/S, HSK viết); hiện ở luyện tập, **Review** (`ReviewItem.author_explanation`) và trang kết quả bài viết/nói
  (`Submission.author_explanation` / `author_model_answer`, ẩn khi đang thi); test chặn `db/test/content-explanations.test.ts`.

- **AI thật với Claude** (D7): model mặc định Claude Sonnet 5.5 / Haiku 5.5 (Sonnet 4.5 ngừng 30/11/2026), gọi không thinking; JSON Schema
  đầu ra của task gửi tới model (trước đây thiếu – model tự đặt tên khoá); nâng `max_tokens` cho đầu ra tiếng Việt; chạy thử thật
  giải thích câu + chấm IELTS Writing thành công.
- **Chỉ cần khoá Claude cho mọi tính năng AI dạng chữ** (D7): tóm tắt bài làm, gợi ý diễn đạt, dịch, bộ lọc nội dung (Haiku 5.5) và
  kiểm câu AI sinh (Sonnet 5.5) có Claude làm dự phòng cuối; hội thoại giọng nói vẫn cần Gemini. AI kiểm câu không còn tốn lượt gọi
  model với câu đã xuất bản.

- **Nghe/nói tiếng Nhật, tiếng Trung** (D8, ADR-0054): luyện nói JLPT N3 (đọc to, tự giới thiệu, tình huống, nghe rồi kể lại – AI
  chấm 0–5, chỉ luyện tập); đề HSKK Sơ cấp/Trung cấp theo bước (nghe một lần, quy đổi 0–100 ước tính) + ngân hàng luyện; shadowing
  tiếng Nhật/Trung có furigana/pinyin; chấm phát âm đúng ngôn ngữ, "có thể sai thanh" cho tiếng Trung; chép chính tả JLPT/HSK chấm
  theo chữ (gõ kana được); lời thoại Xem lại có furigana. Sau cờ `ff.grading.speaking_cjk` (tắt ở production chờ duyệt bản ngữ).

### Đã biết (trước GA)
- Chưa chạy với Azure/Cloudflare và credential thật; `terraform plan/apply` chưa chạy (chỉ `validate`).
- Nội dung đề và bản dịch ja/ko/th cần người biên soạn/duyệt; văn bản pháp lý (điều khoản, riêng tư, hoàn tiền, giọng nói, B2B) chờ
  luật sư; thang điểm là ước tính.
- E2E chưa là check bắt buộc; danh sách đầy đủ: `docs/SPEC-ISSUES.md`, `docs/HANDOFF.md` §5–6.
