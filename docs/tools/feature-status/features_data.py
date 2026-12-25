"""Danh mục chức năng Allingo – nguồn dữ liệu duy nhất cho docs/FEATURE-STATUS.md và docs/FEATURE-STATUS.xlsx.

Trạng thái: DONE = Đã làm xong (có mã + kiểm thử trong repo), TODO = Chưa làm.
Ghi chú: với DONE – điều kiện để chạy thật (credential, dữ liệu, kiểm chứng còn thiếu) nếu có; với TODO – nội dung cần có để làm.
"""

DONE = "Đã làm xong"
TODO = "Chưa làm"

GROUPS = [
    ("A", "Tài khoản, đăng nhập & bảo mật"),
    ("B", "Chương trình, nội dung & CMS"),
    ("C", "Làm bài thi & luyện tập"),
    ("D", "Trợ lý AI"),
    ("E", "Writing, Speaking & phát âm"),
    ("F", "Học tập cá nhân hoá"),
    ("G", "Gói, thanh toán & credit"),
    ("H", "Tăng trưởng, thông báo & beta"),
    ("I", "Quản trị, vận hành & hạ tầng"),
    ("J", "B2B – trường / trung tâm"),
    ("K", "Mở rộng chương trình & nền tảng"),
    ("L", "Phát hành (GATE-2)"),
]

# (nhóm, chức năng, phạm vi, trạng thái, nguồn, ghi chú)
ROWS = [
    # A
    ("A", "Đăng ký / đăng nhập email + mật khẩu (Argon2id, ≥ 12 ký tự, chặn mật khẩu đã lộ)", "Mọi chương trình", DONE, "S1, S12", ""),
    ("A", "Đăng nhập Google / Apple / Facebook (jose + JWKS), liên kết tài khoản", "Mọi chương trình", DONE, "S1, ADR-0022", "Chạy thật cần: client ID/secret OAuth của 3 nhà cung cấp, redirect URI theo domain staging/production (T2)."),
    ("A", "OTP email / SMS / Zalo (6 số, 5 phút, sai 5 lần khoá 30 phút)", "Mọi chương trình", DONE, "S1", "Đã có (Đợt 6): gửi thật qua eSMS (SMS brandname, mẫu không dấu) và Zalo ZNS (token OA tự làm mới, lưu mã hoá ops.provider_tokens); Zalo lỗi → gửi lại qua SMS; kênh chưa cấu hình → 503 otp_delivery_failed. Chạy thật cần: tài khoản eSMS + brandname/mẫu đã duyệt, Zalo OA + mẫu ZNS (T2, runbook credentials)."),
    ("A", "Khách (guest) làm bài ngay + ghép tiến độ khi đăng ký", "Mọi chương trình", DONE, "S1", ""),
    ("A", "Phiên JWT 15 phút + refresh xoay vòng, thu hồi tức thời, phát hiện dùng lại refresh", "Web + API", DONE, "S1", ""),
    ("A", "MFA TOTP + mã khôi phục, step-up cho khu vực admin", "Admin", DONE, "S12", ""),
    ("A", "Đồng ý điều khoản theo phiên bản, banner cookie (từ chối mặc định)", "Web", DONE, "S1, S10", "Chạy thật cần: luật sư duyệt văn bản điều khoản / riêng tư / hoàn tiền (T6)."),
    ("A", "Xoá tài khoản (DELETE /me, purge ≤ 72 giờ, đăng ký purger theo module)", "Mọi chương trình", DONE, "S1, C4–C6", ""),
    ("A", "Rate limit, khoá đăng nhập, Turnstile, CSRF theo Origin, CSP nonce", "Web + API", DONE, "S1, S11", "Chạy thật cần: site key Cloudflare Turnstile."),
    ("A", "Phân quyền vai trò (learner / editor / teacher / admin / superadmin)", "Admin", DONE, "S1, B6", ""),
    ("A", "Đồng ý riêng cho xử lý giọng nói (ghi âm)", "Speaking / Shadowing", DONE, "S180, Đợt 1 (1.7)", "Kiểm ở POST /uploads/presign (ghi âm) → 403 consent_required theo đúng phiên bản VOICE_CONSENT_VERSION; hộp thoại đồng ý trước khi ghi. Chạy thật cần: luật sư duyệt văn bản đồng ý (đang gắn nhãn bản nháp, T6)."),
    # B
    ("B", "Registry đa chương trình (TOEIC/IELTS/JLPT/HSK), cờ ra mắt, trang \"sắp ra mắt\" + danh sách chờ, bộ chọn chương trình", "Mọi chương trình", DONE, "C1, ADR-0038", ""),
    ("B", "Vòng đời nội dung: soạn → AI kiểm tra → duyệt 2 lớp → phát hành; phiên bản câu hỏi", "CMS + API", DONE, "S2, ADR-0024", ""),
    ("B", "CMS Payload: câu hỏi, đề, passage nhiều văn bản, trình dựng đề kéo thả, xem trước, kiểm tra đề", "CMS", DONE, "S2, B5, C2, C3", "Chạy thật cần: chạy Payload migration trên staging/production (T11)."),
    ("B", "12 dạng câu TOEIC + 14 dạng câu IELTS Reading/Listening, chấm partial credit", "TOEIC, IELTS", DONE, "S1, C2", ""),
    ("B", "Media: presign upload, ffmpeg mp3/webp, waveform, URL ký 10 phút, TTS có cache", "Mọi chương trình", DONE, "S2, ADR-0025", "Chạy thật cần: S3/R2/MinIO thật + Azure TTS (T2, T3); `seed:media` cho audio/ảnh đề mẫu."),
    ("B", "Tìm kiếm câu hỏi (Meilisearch, dự phòng PostgreSQL)", "Luyện tập, admin", DONE, "S2", "Đợt 6 (S140): xếp hạng words → exactness → typo → … → published_at:desc, PG dự phòng xếp theo bậc + trigram, bộ truy vấn chuẩn chạy trên Meilisearch thật (CI có service riêng). Chạy thật cần: Meilisearch trên staging + reindex."),
    ("B", "Công cụ sản xuất nội dung: kiểm tra tự động, lọc trùng (pg_trgm + embedding), nhập Excel, AI soạn nháp cả đề theo blueprint, hàng chờ duyệt", "CMS + admin", DONE, "B2, ADR-0037", "Còn hạn chế: nhập Excel mới hỗ trợ mcq_single; đề Listening do AI soạn chưa có audio; ngưỡng lọc trùng đặt theo mock; chưa đồng bộ ngược catalog → CMS."),
    ("B", "AI sinh câu hỏi trong CMS (draft, source = ai)", "CMS", DONE, "S5", "Chạy thật cần: khoá model AI thật."),
    ("B", "Bài học (lessons): xem nội dung từng bước", "Mọi chương trình", DONE, "S0, Đợt 1 (1.2)", "Kho bài học mới là dữ liệu mẫu."),
    ("B", "Hoàn thành từng bước bài học + tiến độ bài học", "Mọi chương trình", DONE, "Đợt 1 (1.2)", "Bước teach/check/drill/practice/ai_grade, chấm bước check ở server, lesson.completed → lộ trình tự xong task + XP. Còn lại: bước practice/drill/ai_grade đang tự báo xong – chưa chạy lượt luyện theo câu của bước (S196); nội dung bài học thật (T4)."),
    ("B", "Đề mẫu tự biên soạn: TOEIC Reading/Listening/L&R full, mini, drill; IELTS Reading Academic, Listening, đề dạng câu; Writing/Speaking lẻ; TOEIC S&W full", "TOEIC, IELTS", DONE, "S3, S4, C2–C7", ""),
    ("B", "Kho nội dung đủ cho beta (≥ 3.000 câu, ≥ 10 đề full, 30 mini, 60 drill)", "TOEIC (ưu tiên), IELTS", TODO, "T4", "Cần có: đội biên soạn + biên tập (AI soạn nháp → duyệt 2 lớp), rà ngẫu nhiên chống sao chép đề ETS/IDP/BC, audio TTS/thu âm, ảnh tự vẽ."),
    ("B", "Từ điển TOEIC Anh–Việt (1.750 mục) + bộ từ TOEIC 600", "TOEIC", DONE, "S6, S10", ""),
    ("B", "Bộ từ của tôi (tạo bộ từ, dán danh sách từ)", "Mọi chương trình", DONE, "Đợt 1 (1.1)", "Free 3 bộ × 100 từ, Pro 50 bộ × 500 từ; nghĩa tra từ điển (từ lạ = mục nháp, không gọi AI); xoá theo yêu cầu xoá tài khoản. Còn lại: đổi tên / xoá bộ / thêm bớt từ chưa có trong spec (S195)."),
    ("B", "Website marketing + blog (Payload, ISR, SEO, JSON-LD, sitemap), trang TOEIC/IELTS/JLPT/HSK, bảng giá", "Web", DONE, "S10", ""),
    # C
    ("C", "Exam Mode TOEIC Reading: đồng hồ, cảnh báo 10/5/1 phút, nháp offline IndexedDB, khôi phục, chế độ tập trung, cỡ chữ", "TOEIC", DONE, "S3", ""),
    ("C", "Exam Mode TOEIC Listening: phát một lần liên tục, không tua, gia hạn URL audio", "TOEIC", DONE, "S4", "Chạy thật cần: thử tay trên Safari/Firefox (mới kiểm Chromium)."),
    ("C", "Luyện theo Part (practice / drill / luyện tính giờ), từ khoá, đề mini tự sinh", "TOEIC, IELTS", DONE, "S3, S4", ""),
    ("C", "Chấm + quy đổi điểm TOEIC L&R (ước tính), chẩn đoán theo quy tắc, xem lại (lọc sai/đánh dấu, transcript)", "TOEIC", DONE, "S3, S4", ""),
    ("C", "IELTS Reading & Listening định dạng máy tính: đánh số 1–40, đồng hồ theo kỹ năng, nghe một lần, đọc trước / xem lại, band", "IELTS", DONE, "C3, ADR-0039, Đợt 2", "Kịch bản Listening mẫu viết dài thêm ở Đợt 2 (~3.100 từ, ~21–23 phút lời thoại – S172); audio thật cần chạy lại seed:media."),
    ("C", "Đề TOEIC Speaking (11 câu) & Writing (8 câu) đầy đủ: Exam Mode theo bước, chấm từng câu, quy đổi 0–200 + mức năng lực", "TOEIC", DONE, "C7, ADR-0042, Đợt 1 (1.6)", "Đợt 1: chấm lại câu lỗi kỹ thuật (≤ 3 lần/đề, S190), đọc câu hỏi Q5–10 bằng TTS (S191), cắt ghi âm theo thời gian nói (S194). Chạy thật cần: khoá AI + Azure Speech."),
    ("C", "Đề IELTS đầy đủ 4 kỹ năng (L + R + W + S trong một lượt, band tổng)", "IELTS", DONE, "Đợt 2, ADR-0044", "Listening → Reading theo đồng hồ kỹ năng, Writing (Task 1 + 2 một bước 60′) → Speaking Part 1–3 theo bước; band Writing (Task 2 × 2), Speaking (trung bình tiêu chí), band tổng – ước tính (A332). Đề mẫu `ielts-full-01`. Còn lại: Speaking dạng phỏng vấn hỏi từng câu (S201); chạy thật cần khoá AI + Azure Speech."),
    ("C", "Khoá trợ giúp AI / sổ lỗi khi đang thi (Exam Mode lock)", "Mọi chương trình", DONE, "S6, ADR-0028", ""),
    ("C", "Ghi chú theo câu, đánh dấu câu", "Mọi chương trình", DONE, "S6", ""),
    # D
    ("D", "AI Gateway: định tuyến model, fallback, circuit breaker, Zod repair, chi phí, Langfuse, metering", "Toàn hệ thống", DONE, "S5, ADR-0026", "Chạy thật cần: khoá Gemini / Claude / OpenAI, Langfuse (T2)."),
    ("D", "Giải thích AI song ngữ từng câu (SSE, cache, đánh giá 👍/👎)", "TOEIC, IELTS", DONE, "S5", "Chạy thật cần: eval thật đạt ≥ 4/5 (T5), eval 157 dòng IELTS (S169)."),
    ("D", "Gia sư AI theo ngữ cảnh (threads SSE, guard chống prompt injection)", "TOEIC, IELTS", DONE, "S6", ""),
    ("D", "Chẩn đoán AI sau bài + tóm tắt sau mỗi 3 bài", "TOEIC, IELTS", DONE, "S5", ""),
    ("D", "Tra từ / dịch câu khi bôi đen", "Mọi chương trình", DONE, "S6", ""),
    ("D", "Eval AI (Promptfoo), chặn kích hoạt prompt chưa eval", "Admin", DONE, "S5", "Chạy thật cần: chạy eval với model thật + LLM giám khảo (T5)."),
    ("D", "Hội thoại giọng nói thời gian thực với AI (voice realtime)", "Speaking", DONE, "Đợt 5, ADR-0049, OpenAPI /ai/realtime/*, /webhooks/livekit", "Đã có: phòng WebRTC LiveKit + agent `allingo-voice` (LiveKit Agents + Gemini Live), prompt `realtime_tutor` (6 kịch bản), consent + Exam Mode + quota `voice_minutes` (Free 5 / Pro 60 phút/tháng), webhook tính phút, web Speaking → Hội thoại với AI (phòng giả lập ở dev). Chạy thật cần: dự án LiveKit (Cloud/tự host) + webhook, khoá Google AI có Live API, triển khai tiến trình `start:voice-agent`, thử thủ công chất lượng hội thoại (T2/T3)."),
    # E
    ("E", "Chấm Writing AI: IELTS Task 1 (Academic/GT), Task 2; TOEIC Q1–8 – band/điểm, lỗi tô sáng, bài mẫu", "IELTS, TOEIC", DONE, "C4, ADR-0040", "Chạy thật cần: eval với bài có band giáo viên (T5); giá TOEIC theo câu cần chốt (S178)."),
    ("E", "Upgrade your phrasing (tự sửa câu, lộ gợi ý khi sửa đạt)", "IELTS, TOEIC", DONE, "C4", ""),
    ("E", "Chấm Speaking AI: IELTS Part 1–3, TOEIC Q1–11 – ghi âm web, STT, phát âm mức âm vị, band/điểm", "IELTS, TOEIC", DONE, "C5, ADR-0041", "Chạy thật cần: khoá Azure Speech mới + ffmpeg trên API/worker; hiệu chỉnh band phát âm bằng ghi âm có điểm giáo viên (T5)."),
    ("E", "Shadowing theo bộ câu (TTS) + chấm phát âm từng từ / âm", "IELTS, TOEIC", DONE, "C6", "Chấm đồng bộ – cần đo p95 trên Azure thật (S185)."),
    ("E", "Chép chính tả từ audio Listening, so khớp từng từ", "TOEIC, IELTS", DONE, "C6", ""),
    ("E", "Shadowing theo video YouTube + dịch phụ đề", "Mọi chương trình", DONE, "Đợt 1 (1.8), ADR-0016", "Chỉ nhúng (youtube-nocookie) + phụ đề người dùng dán (WebVTT/SRT có mốc), ≤ 10 phút; dịch phụ đề là job (quota video_translate Free 3/ngày, Pro 30/ngày). Chạy thật cần: YOUTUBE_API_KEY (dev giả lập). Còn lại: màn biên tập duyệt video người dán vào thư viện chung (S198)."),
    ("E", "Speaking ngẫu hứng (quay đề theo Part / chủ đề)", "IELTS, TOEIC", DONE, "Đợt 1 (1.4)", "30 đề tự biên soạn (IELTS Part 1–3, TOEIC Q11), 8 nhóm chủ đề, khung gợi ý + cụm từ; chấm qua grade_speaking (kind impromptu). Nội dung thật cần biên soạn thêm (T4)."),
    ("E", "Dàn ý (outline) khi nộp Writing", "IELTS, TOEIC", DONE, "S176, Đợt 1 (1.5)", "Cột learn.submissions.outline (migration 0015), dàn ý vào prompt chấm trong khối <user_input> riêng (chỉ nhận xét, không chấm dàn ý)."),
    ("E", "Nghe/nói JLPT, HSK: luyện nói JLPT (chỉ luyện tập), đề HSKK Sơ/Trung cấp theo bước, shadowing / chép chính tả / lời thoại tiếng Nhật, Trung", "JLPT, HSK", DONE, "D8, ADR-0054, S184", "Locale chấm theo chương trình, \"nghi sai thanh\" tiếng Trung, chép chính tả theo chữ (gõ kana được), furigana lời thoại JLPT; 12 bài nói N3, 4 bộ shadowing, HSKK 27 + 14 câu + 22 câu luyện. Chạy thật cần: người bản ngữ duyệt nội dung trước khi bật cờ ff.grading.speaking_cjk ở production (S231); điểm HSKK là ước tính (S232); trọng âm cao độ tiếng Nhật không chấm (S233); HSKK Cao cấp chưa có (S234)."),
    ("E", "Viết tay chữ Hán (bảng vẽ nhận dạng nét)", "JLPT, HSK", TODO, "S209", "Đã có (Đợt 4): chấm HSK Writing AI (HSK 4 đặt câu, HSK 5 đoạn văn – grade_writing_hsk), viết chữ Hán bằng bộ gõ (tự chấm). Cần có: bảng viết tay (canvas) + mô hình/dịch vụ nhận dạng nét."),
    # F
    ("F", "Onboarding 4 bước + bài chẩn đoán thích ứng", "TOEIC, IELTS", DONE, "S9, C1", ""),
    ("F", "Lộ trình đến ngày thi: tự sinh, task tự hoàn thành, check-in, AI đề xuất điều chỉnh", "TOEIC, IELTS", DONE, "S9, ADR-0031/0032", ""),
    ("F", "Từ vựng FSRS-5 + optimizer, ôn thẻ", "Mọi chương trình", DONE, "S10, ADR-0033", ""),
    ("F", "Sổ lỗi (gộp theo câu, làm lại câu sai, đánh dấu đã hiểu)", "TOEIC, IELTS", DONE, "S10", ""),
    ("F", "Thống kê & dashboard (điểm, độ chính xác theo Part, percentile, dự báo)", "TOEIC, IELTS", DONE, "S10, Đợt 1 (1.6)", "Điểm TOEIC Speaking/Writing 0–200 hiện riêng (không trộn thang L&R, S192)."),
    ("F", "XP, chuỗi ngày, huy hiệu", "Mọi chương trình", DONE, "S9", ""),
    ("F", "Nhắc học (push / email theo giờ người học)", "Mọi chương trình", DONE, "S9", "Chạy thật cần: khoá VAPID, SMTP thật; mới kiểm bằng giả lập."),
    ("F", "Đồng bộ lộ trình với Google Calendar", "Mọi chương trình", DONE, "Đợt 5, ADR-0047, OpenAPI /integrations/google-calendar*", "Đã có: OAuth code + state JWT, scope `calendar.app.created` (lịch phụ \"Allingo\"), token mã hoá AES-256-GCM, đồng bộ chênh lệch 21 ngày (Free: tuần hiện tại), job sau thay đổi lộ trình + hằng đêm, ngắt kết nối/xoá tài khoản xoá lịch; Cài đặt → Tích hợp. Chạy thật cần: Google Cloud project bật Calendar API, màn đồng ý OAuth + URI chuyển hướng, có thể phải qua xác minh của Google (T2)."),
    # G
    ("G", "Gói Free / Pro theo chương trình, subscription, entitlement gating, quota ngày/tháng", "Mọi chương trình", DONE, "S7, ADR-0029", ""),
    ("G", "Thanh toán VNPay / MoMo / ZaloPay (webhook-first, idempotent, đối soát)", "Web", DONE, "S7", "Chạy thật cần: hợp đồng + merchant key sandbox/production 3 cổng, mẫu sao kê thật để đối soát (T2)."),
    ("G", "Credit AI: ledger append-only, gói credit, trừ cùng giao dịch, hoàn credit khi lỗi", "Mọi chương trình", DONE, "S5, S7", ""),
    ("G", "Hoá đơn điện tử MISA", "Web", DONE, "S8, ADR-0030", "Chạy thật cần: tài khoản MISA meInvoice; kế toán xác nhận quy trình huỷ/điều chỉnh khi hoàn tiền (S90, T6)."),
    ("G", "Khuyến mãi, mã giảm giá, dùng thử Pro", "Web", DONE, "S8", ""),
    ("G", "Giới thiệu bạn bè (referral) thưởng credit", "Web", DONE, "S8", ""),
    ("G", "Admin sửa gói / giá / quota / bảng credit không cần deploy", "Admin", DONE, "Đợt 1 (1.3)", "GET/PUT /admin/plans: đổi giá tạo dòng giá mới (hẹn giờ được), quyền gói, quota, bảng credit theo tác vụ; một transaction + audit (lý do bắt buộc); xoá cache qua Redis pub/sub. Còn lại: tạo gói mới / huỷ giá hẹn (S197)."),
    # H
    ("H", "Thông báo đa kênh (in-app, email, Web Push, SMS/Zalo) + tuỳ chọn nhận", "Mọi chương trình", DONE, "S8", "Đợt 6: SMS/Zalo gửi thật (OTP), push app mobile qua Expo. Chạy thật cần: SMTP, Zalo ZNS, eSMS, VAPID, EAS projectId + APNs/FCM (T2)."),
    ("H", "Beta gate, mời theo lô, Pro trial cho tester", "Web", DONE, "S12", ""),
    ("H", "Khảo sát onboarding / NPS, góp ý, báo lỗi câu (đồng bộ CMS), ticket hỗ trợ SLA 24 giờ", "Web + admin", DONE, "S12", ""),
    ("H", "Analytics sau đồng ý cookie (PostHog), phễu, `pnpm report:beta`", "Web + API", DONE, "S10, S12", "Chạy thật cần: key PostHog; đối chiếu số liệu ±2 % với dữ liệu thật."),
    # I
    ("I", "Trang admin (người dùng, nội dung, AI, hệ thống/DLQ, audit, beta, góp ý, hỗ trợ, billing)", "Admin", DONE, "S12", ""),
    ("I", "Feature flag / kill-switch (UI ẩn, API 503 < 60 giây)", "Toàn hệ thống", DONE, "S11", ""),
    ("I", "Quan sát: OTel, log pino che PII, metrics, Grafana + 18 alert có runbook, Sentry", "Vận hành", DONE, "S11, ADR-0034", "Chạy thật cần: Slack webhook, Sentry DSN, Grafana/Prometheus trên staging."),
    ("I", "Outbox giao theo consumer, retry, dead-letter + replay", "API", DONE, "B7, ADR-0036", ""),
    ("I", "Realtime Socket.IO từ worker và nhiều replica API (bus Redis pub/sub)", "API + worker", DONE, "S177, Đợt 1 (1.9), ADR-0043", "Web giữ polling dự phòng khi mất kết nối."),
    ("I", "Bảo mật CI (gitleaks, Semgrep), pentest-1, migration guard", "CI", DONE, "S11", ""),
    ("I", "Lưu giữ & xoá dữ liệu (90/365 ngày, ghi âm bucket riêng), runbook PITR", "Vận hành", DONE, "S11, S12, C4–C6", ""),
    ("I", "CI GitHub 5 job", "CI", DONE, "S11", "Đợt 6: ngân sách JS theo route trong job Integration, service Meilisearch cho test xếp hạng, actionlint sạch; script branch protection + environments (`infra/scripts/github-protect.sh`, dry-run), runbook release. Còn lại: push các nhánh, E2E bắt buộc sau ≥ 3 lượt xanh, tag v0.9.0-beta (T1)."),
    ("I", "Kiểm credential & kết nối nhà cung cấp (`pnpm ops:check`) + luật cấu hình staging/production", "Vận hành", DONE, "Đợt 6 (T2)", "28 mục chỉ đọc (DB vai trò NOBYPASSRLS, Redis noeviction, R2, Meilisearch, OAuth, SMTP/eSMS/ZNS/Expo, AI, Speech, LiveKit, VNPay/MoMo/ZaloPay, MISA, PostHog, Sentry, OTel, YouTube) + ~28 luật cấu hình; job opscheck chạy trước migration production. Chạy thật cần: credential (runbook credentials)."),
    ("I", "Staging / production trên cloud (Terraform theo ADR-0023)", "Hạ tầng", TODO, "T3", "Đã có (Đợt 6): Terraform dev/staging/production (main.tf chung) – fmt + validate đạt; production HA Postgres, Redis Standard, ≥ 2 replica; deploy-production (đẩy image đã chạy staging, preflight ops:check, canary 10–50 %, 2 lần duyệt, rollback tự động); job opscheck. Cần có: ADR-0023 chấp thuận, tài khoản Azure + ngân sách (staging ≈ 115–200, production ≈ 700–1.100 USD/tháng), domain, terraform apply."),
    ("I", "Kiểm thử tải 5.000 người đồng thời / 30 phút trên staging", "Hạ tầng", TODO, "S11, T3", "Cần có: staging thật; script k6 đã có (`tests/load/exam-day.js`), runbook load-test (VM tạm trong VNet staging + seed-big)."),
    ("I", "Hiệu năng mobile: Lighthouse Performance ≥ 85 (dashboard)", "Web", TODO, "S6, T9", "Đã có (Đợt 6): ngân sách JS theo route chặn ở CI (`route-js.mjs`; dashboard 312,7 → 305,6 KB gzip), Lighthouse CI trang công khai staging. Cần có: staging thật để đo Lighthouse; giảm Zod ở client (~60 KB gzip), precompile ICU (S225)."),
    ("I", "Bật RLS cho 3 bảng billing có org_id", "API + DB", DONE, "Đợt 3, S124, ADR-0045", "Chạy thật cần: API staging/production chạy bằng vai trò `allingo_app` (NOBYPASSRLS) – integration test B2B đã chạy bằng vai trò này."),
    ("I", "Triển khai production một máy chủ: Windows Server 2022 + WSL2 (chính) hoặc VPS Linux (dự phòng) – Compose, Caddy, Garage S3, sao lưu wal-g/restic", "Hạ tầng", DONE, "ADR-0056, ADR-0057", "Bộ Allingo-Deploy-<version>.zip: Install-AllingoPrereqs / Deploy-AllingoFirst / Update-Allingo (PowerShell), watchdog + keepalive WSL, Caddy cho Windows, CI release-windows-server. Chạy thử -TestMode trên Windows 11 đạt (deploy 9/9 kiểm khói, update ép lỗi → tự rollback, watchdog bật lại sau wsl --terminate); bộ VPS chạy thử cục bộ đạt. Chạy thật cần: máy Windows Server 2022, tên miền + Cloudflare, Gmail App Password, kho B2/R2, tag v1.0.0 (deploy-windows-server.md); WSL2 chưa phải nền production chính thức của Microsoft – theo dõi 2–4 tuần đầu."),
    # J
    ("J", "Tổ chức (trường / trung tâm / doanh nghiệp)", "B2B", DONE, "Đợt 3, ADR-0045", "Chạy thật cần: SMTP thật để gửi email lời mời; API chạy bằng `allingo_app` (RLS)."),
    ("J", "Lớp học + thêm học viên / cấp seat", "B2B", DONE, "Đợt 3, ADR-0045", "Seat do admin Allingo cấp tay (`POST /admin/orgs/{id}/seats`); chưa có chuyển lớp / xoá khỏi lớp (S202); hợp đồng/hoá đơn B2B ở Đợt 6 (S204)."),
    ("J", "Giao bài (đề / bài học / Writing / Speaking) kèm hạn", "B2B", DONE, "Đợt 3, ADR-0045", "Chưa có: sửa/xoá bài giao, giao cho nhóm học viên (S202); chấm AI dùng credit cá nhân (quỹ tổ chức chia cho thành viên – S203)."),
    ("J", "Báo cáo lớp (tiến độ, điểm ước tính, hoàn thành bài giao)", "B2B", DONE, "Đợt 3, ADR-0045", "Đọc DB chính theo lớp (≤ 366 ngày); báo cáo cấp tổ chức + replica khi có tổ chức lớn (S205)."),
    ("J", "Bán gói B2B (hợp đồng, seat, hoá đơn tổ chức)", "B2B", DONE, "Đợt 6, ADR-0052, S204", "Đã có: báo giá ghế (bậc chiết khấu) → quản trị tổ chức chấp thuận kèm MST + phiên bản điều khoản (hợp đồng điện tử, PDF) → chuyển khoản do nhân viên xác nhận hoặc cổng online → ghế + gia hạn quyền học viên + hoá đơn theo MST; job báo giá gia hạn 30 ngày trước hạn. Chạy thật cần: bảng giá B2B chính thức (A396), tài khoản nhận chuyển khoản, văn bản điều khoản B2B đã duyệt (T6), MISA thật."),
    # K
    ("K", "JLPT (N5–N1): đề, dạng câu, thang điểm", "JLPT", DONE, "Đợt 4, ADR-0046", "Chạy thật cần: người duyệt bản ngữ tiếng Nhật cho đề N3 trước khi bật cờ production (A360); đề các cấp N5/N4/N2/N1 chưa có (S210); TTS ja-JP cần khoá Azure; điểm quy đổi tuyến tính là ước tính (S206)."),
    ("K", "HSK (1–9): đề, dạng câu, thang điểm", "HSK", DONE, "Đợt 4, ADR-0046", "Chạy thật cần: người duyệt bản ngữ tiếng Trung (A360); đề HSK 1–2, 4–6 chưa có (S210); HSK 7–9 / HSK 3.0 chưa quy đổi (S207); viết chữ bằng bộ gõ, chưa có bảng viết tay (S209)."),
    ("K", "Giao diện tiếng Nhật / Hàn / Thái", "Web, Mobile", DONE, "Đợt 5, ADR-0048", "Đã có: 3.270 chuỗi/ngôn ngữ (bản dịch nháp AI, kiểm cấu trúc ICU), gộp fallback en → vi, Intl theo locale, font hệ thống theo ngôn ngữ, noindex + công tắc `NEXT_PUBLIC_UI_LOCALES`. Chạy thật cần: người duyệt bản ngữ 3 ngôn ngữ; email/push/in-app và nội dung CMS vẫn vi/en (S219)."),
    ("K", "PWA: cài đặt, offline (đề đã xem), Web Push", "Web", DONE, "S6", "Push thật cần thiết bị + VAPID; app mobile dùng Expo push (Đợt 6)."),
    ("K", "Ứng dụng mobile (iOS / Android)", "Mobile", DONE, "Đợt 5–6, ADR-0018, ADR-0050, S216", "Đã có (MVP): `apps/mobile` Expo SDK 58 – đăng nhập bearer (refresh trong kho an toàn), Hôm nay, Luyện tập (mcq_single + audio, kết quả, xem lại), Ôn từ FSRS, Speaking (ghi âm → chấm AI), Tài khoản, hàng đợi ngoại tuyến cho ôn từ/đáp án; Đợt 6: thông báo đẩy qua Expo (`/me/push-tokens`, mở đúng màn khi chạm, gỡ token khi đăng xuất); Jest + `expo export` Android. Chưa có: cache đọc ngoại tuyến, dạng câu khác. Chạy thật cần: tài khoản Expo/EAS (projectId, APNs/FCM), Apple Developer, Google Play, thiết bị thử."),
    ("K", "PWA cài được (Windows/macOS/Android/iOS) + app iOS/Android sẵn sàng nộp store", "Web, Mobile", DONE, "R4", "Trang Tải ứng dụng /download (nút cài PWA theo thiết bị, APK Android từ /downloads/manifest.json, link App Store/Google Play). Icon + ảnh chụp manifest, liên kết app (AASA/assetlinks), xoá tài khoản trong app + trang công khai, phiên bản tối thiểu (ff.app.min_version), EAS 3 profile. Chạy thật cần: tài khoản Apple/Google cá nhân, EAS, closed testing 12 người × 14 ngày (mobile-release.md); chưa có đặt lại mật khẩu (S240)."),
    # L
    ("L", "Eval AI thật + báo cáo GATE-1 số liệu thật", "AI", TODO, "S2, S5, T5", "Cần có: khoá model thật, 30–50 bài Writing có band giáo viên, 20–30 ghi âm có điểm, LLM giám khảo."),
    ("L", "Pháp lý: điều khoản, riêng tư, hoàn tiền, xử lý giọng nói", "Toàn hệ thống", TODO, "T6, ADR-0055", "Đã có (1.0): văn bản hiển thị bản chính thức theo quyết định chủ dự án (LEGAL_DOCS_STATUS=published) + điều khoản năm ra mắt, dữ liệu của app. Cần có: luật sư duyệt (S131, S236) và ý kiến về Nghị định 53/2022 (S241)."),
    ("L", "Ra mắt chính thức 1.0 – năm ra mắt miễn phí toàn bộ tính năng (thay beta kín)", "Toàn hệ thống", DONE, "ADR-0055, R1–R4", "Cờ ff.billing.launch_access đến 30/11/2027: mọi tài khoản dùng đủ tính năng Pro, credit/quota mức Pro; tắt checkout + báo giá B2B; mở 4 chương trình (JLPT/HSK \"đang hoàn thiện\"). Bỏ qua beta kín/GATE-2 theo quyết định chủ dự án (S239)."),
    ("L", "Chốt phát hành 1.0: kiểm thử tổng, bộ cài Windows 1.0.0, tag v1.0.0, triển khai máy chủ thật", "Repo", TODO, "HANDOFF §5a, ADR-0057", "Đã có: phiên bản 1.0.0, CHANGELOG [1.0.0], runbook release/deploy-windows-server/deploy-vps/mobile-release, bộ cài dùng thử 1.0.0, bộ triển khai Allingo-Deploy-1.0.0.zip. Cần có: push commit mới + tag v1.0.0 (chờ chủ dự án duyệt), máy Windows Server 2022 + tên miền, chạy Install → Deploy (T2/T3)."),
]
