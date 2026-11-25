# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/); phiên bản theo SemVer. Chi tiết từng gói: `git log`,
`docs/HANDOFF.md`, ADR trong `docs/adr/`.

## [1.0.0] – Ra mắt chính thức (chưa tag)

Bản chính thức đầu tiên (gộp toàn bộ phần của 0.9.0-beta – chưa từng phát hành): đủ tính năng học/luyện thi 4 chương trình,
B2B, vận hành. **Năm ra mắt miễn phí toàn bộ tính năng đến 30/11/2027** (ADR-0055), sau đó mở thu phí theo gói.

### Ra mắt 1.0
- **Năm ra mắt** (ADR-0055): cờ `ff.billing.launch_access` – mọi tài khoản dùng đủ tính năng Pro ở cả 4 chương trình, quota và
  credit mức Pro (5 000/tháng, chỉ cấp cho tài khoản đã xác minh); tắt đặt mua và báo giá B2B, tổ chức có 200 ghế miễn phí; web/app
  không còn nút mua, trang giá thành "Miễn phí toàn bộ tính năng đến …"; JLPT/HSK gắn nhãn "Nội dung đang hoàn thiện".
- **Bỏ beta**: không còn trang/link "Beta kín", phiên bản 1.0.0 cho web/API/CMS/mobile/bộ cài; văn bản pháp lý hiển thị bản
  chính thức (thêm điều khoản năm ra mắt, dữ liệu của app).
- **Trang giới thiệu IELTS, JLPT, HSK** thay "sắp ra mắt" (định dạng đề, FAQ, tuyên bố không liên kết).
- **Triển khai một VPS** (ADR-0056): `infra/vps` – Docker Compose, Caddy (HTTPS, Cloudflare), Garage S3 trên VPS, Postgres +
  wal-g, sao lưu restic ra B2/R2, script cài/triển khai/quay lại/khôi phục, CI `deploy-vps.yml`; runbook cho người không chuyên.
- **PWA và app**: PWA cài được trên Windows/macOS/Android/iOS (icon, ảnh chụp, liên kết app); app iOS/Android sẵn sàng nộp
  store (EAS, icon/splash, xoá tài khoản trong app, phiên bản tối thiểu); trang công khai xoá tài khoản.
- **Trang "Tải ứng dụng"** (`/download`): nhận diện thiết bị – nút cài PWA (Windows/macOS/Android) hoặc hướng dẫn Safari, tải APK
  Android (phiên bản, dung lượng, SHA-256 từ `/downloads/manifest.json`), link App Store/Google Play khi có; link ở header,
  footer, Cài đặt.
- **Triển khai Windows Server 2022** (ADR-0057, thay VPS làm chính): bộ `Allingo-Deploy-<version>.zip` – PowerShell
  `Install-AllingoPrereqs.ps1` (kiểm máy + cài WSL2/Ubuntu 24.04/Docker/Caddy, tác vụ giữ WSL chạy + watchdog),
  `Deploy-AllingoFirst.ps1` (hỏi thông tin, sinh secret, image GHCR hoặc build trên máy, khởi tạo DB, kiểm khói, bản ghi DNS),
  `Update-Allingo.ps1` (sao lưu trước, gộp env, lỗi → tự quay lại bản trước), script trạng thái/sao lưu/quay lại/đăng APK;
  CI `release-windows-server.yml` đính zip vào GitHub Release; runbook `deploy-windows-server.md`.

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
- Năm ra mắt không có doanh thu – theo dõi chi phí AI/Azure (S238); chưa có đặt lại mật khẩu (S240); văn bản pháp lý và nội dung
  JLPT/HSK chưa qua luật sư/người bản ngữ (S236, S237); dữ liệu ở VPS Singapore – Nghị định 53/2022 (S241).
- Chưa chạy với Azure/Cloudflare và credential thật; `terraform plan/apply` chưa chạy (chỉ `validate`).
- Nội dung đề và bản dịch ja/ko/th cần người biên soạn/duyệt; văn bản pháp lý (điều khoản, riêng tư, hoàn tiền, giọng nói, B2B) chờ
  luật sư; thang điểm là ước tính.
- E2E chưa là check bắt buộc; danh sách đầy đủ: `docs/SPEC-ISSUES.md`, `docs/HANDOFF.md` §5–6.
