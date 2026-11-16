# Danh mục chức năng Allingo – trạng thái

Cập nhật 16/11/2026, theo mã trên nhánh `chore/repo-d0-cleanup` (sau C7). Bản Excel lọc được theo nhóm / trạng thái: [`FEATURE-STATUS.xlsx`](./FEATURE-STATUS.xlsx) (cùng dữ liệu).

- **Đã làm xong**: có mã + kiểm thử trong repo. Cột ghi chú nêu điều kiện còn thiếu để chạy thật (credential, dữ liệu, kiểm chứng) nếu có.
- **Chưa làm**: chưa có mã (hoặc mới có khung). Cột ghi chú nêu nội dung cần có để làm.
- Nguồn: sprint S1–S12 và backlog B/C (`docs/HANDOFF.md`), ADR (`docs/adr/`), việc vận hành T1–T12 (HANDOFF §5b), vấn đề spec S… (`docs/SPEC-ISSUES.md`), 15 operation trong `docs/spec/allingo-openapi.yaml` chưa triển khai (`pnpm api:diff`: 221/236).

## Tổng hợp

| Nhóm | Đã làm xong | Chưa làm | Tổng |
| --- | ---: | ---: | ---: |
| A. Tài khoản, đăng nhập & bảo mật | 10 | 1 | 11 |
| B. Chương trình, nội dung & CMS | 12 | 3 | 15 |
| C. Làm bài thi & luyện tập | 8 | 1 | 9 |
| D. Trợ lý AI | 6 | 1 | 7 |
| E. Writing, Speaking & phát âm | 5 | 4 | 9 |
| F. Học tập cá nhân hoá | 7 | 1 | 8 |
| G. Gói, thanh toán & credit | 6 | 1 | 7 |
| H. Tăng trưởng, thông báo & beta | 4 | 0 | 4 |
| I. Quản trị, vận hành & hạ tầng | 7 | 4 | 11 |
| J. B2B – trường / trung tâm | 0 | 5 | 5 |
| K. Mở rộng chương trình & nền tảng | 1 | 4 | 5 |
| L. Phát hành (GATE-2) | 0 | 4 | 4 |
| **Tổng** | **66** | **29** | **95** |

## A. Tài khoản, đăng nhập & bảo mật

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 1 | Đăng ký / đăng nhập email + mật khẩu (Argon2id, ≥ 12 ký tự, chặn mật khẩu đã lộ) | Mọi chương trình | ✅ Đã làm xong | S1, S12 |  |
| 2 | Đăng nhập Google / Apple / Facebook (jose + JWKS), liên kết tài khoản | Mọi chương trình | ✅ Đã làm xong | S1, ADR-0022 | Chạy thật cần: client ID/secret OAuth của 3 nhà cung cấp, redirect URI theo domain staging/production (T2). |
| 3 | OTP email / SMS / Zalo (6 số, 5 phút, sai 5 lần khoá 30 phút) | Mọi chương trình | ✅ Đã làm xong | S1 | Chạy thật cần: SMTP, eSMS (SMS) và Zalo ZNS (mẫu tin đã duyệt) – hiện dùng provider giả lập (T2). |
| 4 | Khách (guest) làm bài ngay + ghép tiến độ khi đăng ký | Mọi chương trình | ✅ Đã làm xong | S1 |  |
| 5 | Phiên JWT 15 phút + refresh xoay vòng, thu hồi tức thời, phát hiện dùng lại refresh | Web + API | ✅ Đã làm xong | S1 |  |
| 6 | MFA TOTP + mã khôi phục, step-up cho khu vực admin | Admin | ✅ Đã làm xong | S12 |  |
| 7 | Đồng ý điều khoản theo phiên bản, banner cookie (từ chối mặc định) | Web | ✅ Đã làm xong | S1, S10 | Chạy thật cần: luật sư duyệt văn bản điều khoản / riêng tư / hoàn tiền (T6). |
| 8 | Xoá tài khoản (DELETE /me, purge ≤ 72 giờ, đăng ký purger theo module) | Mọi chương trình | ✅ Đã làm xong | S1, C4–C6 |  |
| 9 | Rate limit, khoá đăng nhập, Turnstile, CSRF theo Origin, CSP nonce | Web + API | ✅ Đã làm xong | S1, S11 | Chạy thật cần: site key Cloudflare Turnstile. |
| 10 | Phân quyền vai trò (learner / editor / teacher / admin / superadmin) | Admin | ✅ Đã làm xong | S1, B6 |  |
| 11 | Đồng ý riêng cho xử lý giọng nói (ghi âm) | Speaking / Shadowing | ⬜ Chưa làm | S180 | Cần có: loại consent `voice_processing` trong iam.consents, kiểm ở POST /uploads/presign (kind recording), hộp thoại đồng ý trên web, văn bản pháp lý được luật sư duyệt. |

## B. Chương trình, nội dung & CMS

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 12 | Registry đa chương trình (TOEIC/IELTS/JLPT/HSK), cờ ra mắt, trang "sắp ra mắt" + danh sách chờ, bộ chọn chương trình | Mọi chương trình | ✅ Đã làm xong | C1, ADR-0038 |  |
| 13 | Vòng đời nội dung: soạn → AI kiểm tra → duyệt 2 lớp → phát hành; phiên bản câu hỏi | CMS + API | ✅ Đã làm xong | S2, ADR-0024 |  |
| 14 | CMS Payload: câu hỏi, đề, passage nhiều văn bản, trình dựng đề kéo thả, xem trước, kiểm tra đề | CMS | ✅ Đã làm xong | S2, B5, C2, C3 | Chạy thật cần: chạy Payload migration trên staging/production (T11). |
| 15 | 12 dạng câu TOEIC + 14 dạng câu IELTS Reading/Listening, chấm partial credit | TOEIC, IELTS | ✅ Đã làm xong | S1, C2 |  |
| 16 | Media: presign upload, ffmpeg mp3/webp, waveform, URL ký 10 phút, TTS có cache | Mọi chương trình | ✅ Đã làm xong | S2, ADR-0025 | Chạy thật cần: S3/R2/MinIO thật + Azure TTS (T2, T3); `seed:media` cho audio/ảnh đề mẫu. |
| 17 | Tìm kiếm câu hỏi (Meilisearch, dự phòng PostgreSQL) | Luyện tập, admin | ✅ Đã làm xong | S2 | Chạy thật cần: Meilisearch thật (mới kiểm với PG); xếp hạng kết quả tìm kiếm chưa làm (S140, T10). |
| 18 | Công cụ sản xuất nội dung: kiểm tra tự động, lọc trùng (pg_trgm + embedding), nhập Excel, AI soạn nháp cả đề theo blueprint, hàng chờ duyệt | CMS + admin | ✅ Đã làm xong | B2, ADR-0037 | Còn hạn chế: nhập Excel mới hỗ trợ mcq_single; đề Listening do AI soạn chưa có audio; ngưỡng lọc trùng đặt theo mock; chưa đồng bộ ngược catalog → CMS. |
| 19 | AI sinh câu hỏi trong CMS (draft, source = ai) | CMS | ✅ Đã làm xong | S5 | Chạy thật cần: khoá model AI thật. |
| 20 | Bài học (lessons): xem nội dung từng bước | Mọi chương trình | ✅ Đã làm xong | S0 | Kho bài học mới là dữ liệu mẫu. |
| 21 | Hoàn thành từng bước bài học + tiến độ bài học | Mọi chương trình | ⬜ Chưa làm | OpenAPI POST /lessons/{id}/steps/{n}/complete | Cần có: endpoint (DDL đã có catalog.lesson_steps, learn.lesson_progress), chấm câu kiểm tra của bước, nối task `lesson` của lộ trình, UI thanh tiến độ, nội dung bài học thật. |
| 22 | Đề mẫu tự biên soạn: TOEIC Reading/Listening/L&R full, mini, drill; IELTS Reading Academic, Listening, đề dạng câu; Writing/Speaking lẻ; TOEIC S&W full | TOEIC, IELTS | ✅ Đã làm xong | S3, S4, C2–C7 |  |
| 23 | Kho nội dung đủ cho beta (≥ 3.000 câu, ≥ 10 đề full, 30 mini, 60 drill) | TOEIC (ưu tiên), IELTS | ⬜ Chưa làm | T4 | Cần có: đội biên soạn + biên tập (AI soạn nháp → duyệt 2 lớp), rà ngẫu nhiên chống sao chép đề ETS/IDP/BC, audio TTS/thu âm, ảnh tự vẽ. |
| 24 | Từ điển TOEIC Anh–Việt (1.750 mục) + bộ từ TOEIC 600 | TOEIC | ✅ Đã làm xong | S6, S10 |  |
| 25 | Bộ từ của tôi (tạo bộ từ, dán danh sách từ) | Mọi chương trình | ⬜ Chưa làm | OpenAPI POST /vocab/lists | Cần có: endpoint (DDL catalog.vocab_lists), tra nghĩa tự động qua từ điển + segment_translate, giới hạn Free/Pro, UI tạo/sửa/xoá bộ từ, nối ôn FSRS. |
| 26 | Website marketing + blog (Payload, ISR, SEO, JSON-LD, sitemap), trang TOEIC/IELTS/JLPT/HSK, bảng giá | Web | ✅ Đã làm xong | S10 |  |

## C. Làm bài thi & luyện tập

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 27 | Exam Mode TOEIC Reading: đồng hồ, cảnh báo 10/5/1 phút, nháp offline IndexedDB, khôi phục, chế độ tập trung, cỡ chữ | TOEIC | ✅ Đã làm xong | S3 |  |
| 28 | Exam Mode TOEIC Listening: phát một lần liên tục, không tua, gia hạn URL audio | TOEIC | ✅ Đã làm xong | S4 | Chạy thật cần: thử tay trên Safari/Firefox (mới kiểm Chromium). |
| 29 | Luyện theo Part (practice / drill / luyện tính giờ), từ khoá, đề mini tự sinh | TOEIC, IELTS | ✅ Đã làm xong | S3, S4 | IELTS: đề mini tự sinh còn đếm câu catalog thay vì mục (S171). |
| 30 | Chấm + quy đổi điểm TOEIC L&R (ước tính), chẩn đoán theo quy tắc, xem lại (lọc sai/đánh dấu, transcript) | TOEIC | ✅ Đã làm xong | S3, S4 |  |
| 31 | IELTS Reading & Listening định dạng máy tính: đánh số 1–40, đồng hồ theo kỹ năng, nghe một lần, đọc trước / xem lại, band | IELTS | ✅ Đã làm xong | C3, ADR-0039 | Kịch bản đề Listening mẫu ngắn hơn đề thật (S172). |
| 32 | Đề TOEIC Speaking (11 câu) & Writing (8 câu) đầy đủ: Exam Mode theo bước, chấm từng câu, quy đổi 0–200 + mức năng lực | TOEIC | ✅ Đã làm xong | C7, ADR-0042 | Còn thiếu: chấm lại câu lỗi kỹ thuật (S190), câu hỏi Q5–10 bằng audio (S191). |
| 33 | Đề IELTS đầy đủ 4 kỹ năng (L + R + W + S trong một lượt, band tổng) | IELTS | ⬜ Chưa làm | C3 (band tổng mới tính khi đủ 4 kỹ năng) | Cần có: luồng Exam Mode cho Writing Task 1+2 (60 phút) và Speaking Part 1–3 trong cùng đề (mở rộng cơ chế bước của C7), hợp nhất band 4 kỹ năng, đề mẫu đủ 4 kỹ năng. |
| 34 | Khoá trợ giúp AI / sổ lỗi khi đang thi (Exam Mode lock) | Mọi chương trình | ✅ Đã làm xong | S6, ADR-0028 |  |
| 35 | Ghi chú theo câu, đánh dấu câu | Mọi chương trình | ✅ Đã làm xong | S6 |  |

## D. Trợ lý AI

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 36 | AI Gateway: định tuyến model, fallback, circuit breaker, Zod repair, chi phí, Langfuse, metering | Toàn hệ thống | ✅ Đã làm xong | S5, ADR-0026 | Chạy thật cần: khoá Gemini / Claude / OpenAI, Langfuse (T2). |
| 37 | Giải thích AI song ngữ từng câu (SSE, cache, đánh giá 👍/👎) | TOEIC, IELTS | ✅ Đã làm xong | S5 | Chạy thật cần: eval thật đạt ≥ 4/5 (T5), eval 157 dòng IELTS (S169). |
| 38 | Gia sư AI theo ngữ cảnh (threads SSE, guard chống prompt injection) | TOEIC, IELTS | ✅ Đã làm xong | S6 |  |
| 39 | Chẩn đoán AI sau bài + tóm tắt sau mỗi 3 bài | TOEIC, IELTS | ✅ Đã làm xong | S5 |  |
| 40 | Tra từ / dịch câu khi bôi đen | Mọi chương trình | ✅ Đã làm xong | S6 |  |
| 41 | Eval AI (Promptfoo), chặn kích hoạt prompt chưa eval | Admin | ✅ Đã làm xong | S5 | Chạy thật cần: chạy eval với model thật + LLM giám khảo (T5). |
| 42 | Hội thoại giọng nói thời gian thực với AI (voice realtime) | Speaking | ⬜ Chưa làm | OpenAPI POST /ai/realtime/token | Cần có: LiveKit (cloud hoặc tự host), kịch bản hội thoại + prompt, hạn mức phút `voice_minutes` theo gói, client WebRTC trên web, ghi log chi phí, consent giọng nói (S180), ADR mới. |

## E. Writing, Speaking & phát âm

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 43 | Chấm Writing AI: IELTS Task 1 (Academic/GT), Task 2; TOEIC Q1–8 – band/điểm, lỗi tô sáng, bài mẫu | IELTS, TOEIC | ✅ Đã làm xong | C4, ADR-0040 | Chạy thật cần: eval với bài có band giáo viên (T5); giá TOEIC theo câu cần chốt (S178). |
| 44 | Upgrade your phrasing (tự sửa câu, lộ gợi ý khi sửa đạt) | IELTS, TOEIC | ✅ Đã làm xong | C4 |  |
| 45 | Chấm Speaking AI: IELTS Part 1–3, TOEIC Q1–11 – ghi âm web, STT, phát âm mức âm vị, band/điểm | IELTS, TOEIC | ✅ Đã làm xong | C5, ADR-0041 | Chạy thật cần: khoá Azure Speech mới + ffmpeg trên API/worker; hiệu chỉnh band phát âm bằng ghi âm có điểm giáo viên (T5). |
| 46 | Shadowing theo bộ câu (TTS) + chấm phát âm từng từ / âm | IELTS, TOEIC | ✅ Đã làm xong | C6 | Chấm đồng bộ – cần đo p95 trên Azure thật (S185). |
| 47 | Chép chính tả từ audio Listening, so khớp từng từ | TOEIC, IELTS | ✅ Đã làm xong | C6 |  |
| 48 | Shadowing theo video YouTube + dịch phụ đề | Mọi chương trình | ⬜ Chưa làm | OpenAPI POST /videos, POST /videos/{id}/translate; S182 | Cần có: chính sách bản quyền nội dung bên thứ ba, lấy phụ đề / STT, tách câu bất đồng bộ (job), dịch câu (segment_translate), quota Free 3 video/ngày, kiểm duyệt video. |
| 49 | Speaking ngẫu hứng (quay đề theo Part / chủ đề) | IELTS, TOEIC | ⬜ Chưa làm | OpenAPI POST /impromptu/draw; S183 | Cần có: ngân hàng chủ đề theo Part + khung gợi ý, endpoint quay đề, UI, chấm qua grade_speaking (submission kind impromptu đã có trong DDL). |
| 50 | Dàn ý (outline) khi nộp Writing | IELTS, TOEIC | ⬜ Chưa làm | S176 | Cần có: cột `outline` (migration), biến prompt chấm, ô dàn ý trên trình soạn. |
| 51 | Speaking / Writing JLPT, HSK (thanh điệu, pitch accent, viết tay chữ Hán) | JLPT, HSK | ⬜ Chưa làm | S184 | Cần có: locale Speech theo chương trình, chấm thanh điệu (zh) / pitch accent (ja), dạng câu viết tay (schema handwriting đã có), prompt chấm riêng. |

## F. Học tập cá nhân hoá

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 52 | Onboarding 4 bước + bài chẩn đoán thích ứng | TOEIC, IELTS | ✅ Đã làm xong | S9, C1 |  |
| 53 | Lộ trình đến ngày thi: tự sinh, task tự hoàn thành, check-in, AI đề xuất điều chỉnh | TOEIC, IELTS | ✅ Đã làm xong | S9, ADR-0031/0032 |  |
| 54 | Từ vựng FSRS-5 + optimizer, ôn thẻ | Mọi chương trình | ✅ Đã làm xong | S10, ADR-0033 |  |
| 55 | Sổ lỗi (gộp theo câu, làm lại câu sai, đánh dấu đã hiểu) | TOEIC, IELTS | ✅ Đã làm xong | S10 |  |
| 56 | Thống kê & dashboard (điểm, độ chính xác theo Part, percentile, dự báo) | TOEIC, IELTS | ✅ Đã làm xong | S10 | Chưa vẽ điểm TOEIC Speaking/Writing 0–200 (S192). |
| 57 | XP, chuỗi ngày, huy hiệu | Mọi chương trình | ✅ Đã làm xong | S9 |  |
| 58 | Nhắc học (push / email theo giờ người học) | Mọi chương trình | ✅ Đã làm xong | S9 | Chạy thật cần: khoá VAPID, SMTP thật; mới kiểm bằng giả lập. |
| 59 | Đồng bộ lộ trình với Google Calendar | Mọi chương trình | ⬜ Chưa làm | OpenAPI POST/DELETE /integrations/google-calendar | Cần có: OAuth Google Calendar (scope calendar.events), bảng lưu token mã hoá (chưa có trong DDL – migration), job đồng bộ 3 tuần + xoá lịch, UI kết nối trong Cài đặt. |

## G. Gói, thanh toán & credit

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 60 | Gói Free / Pro theo chương trình, subscription, entitlement gating, quota ngày/tháng | Mọi chương trình | ✅ Đã làm xong | S7, ADR-0029 |  |
| 61 | Thanh toán VNPay / MoMo / ZaloPay (webhook-first, idempotent, đối soát) | Web | ✅ Đã làm xong | S7 | Chạy thật cần: hợp đồng + merchant key sandbox/production 3 cổng, mẫu sao kê thật để đối soát (T2). |
| 62 | Credit AI: ledger append-only, gói credit, trừ cùng giao dịch, hoàn credit khi lỗi | Mọi chương trình | ✅ Đã làm xong | S5, S7 |  |
| 63 | Hoá đơn điện tử MISA | Web | ✅ Đã làm xong | S8, ADR-0030 | Chạy thật cần: tài khoản MISA meInvoice; kế toán xác nhận quy trình huỷ/điều chỉnh khi hoàn tiền (S90, T6). |
| 64 | Khuyến mãi, mã giảm giá, dùng thử Pro | Web | ✅ Đã làm xong | S8 |  |
| 65 | Giới thiệu bạn bè (referral) thưởng credit | Web | ✅ Đã làm xong | S8 |  |
| 66 | Admin sửa gói / giá / quota / bảng credit không cần deploy | Admin | ⬜ Chưa làm | OpenAPI PUT /admin/plans | Cần có: endpoint + validation Zod, audit, xoá cache entitlement/quota, UI trong admin billing, quy tắc áp giá mới cho subscription đang chạy. |

## H. Tăng trưởng, thông báo & beta

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 67 | Thông báo đa kênh (in-app, email, Web Push, SMS/Zalo) + tuỳ chọn nhận | Mọi chương trình | ✅ Đã làm xong | S8 | Chạy thật cần: SMTP, Zalo ZNS, eSMS, VAPID (T2). |
| 68 | Beta gate, mời theo lô, Pro trial cho tester | Web | ✅ Đã làm xong | S12 |  |
| 69 | Khảo sát onboarding / NPS, góp ý, báo lỗi câu (đồng bộ CMS), ticket hỗ trợ SLA 24 giờ | Web + admin | ✅ Đã làm xong | S12 |  |
| 70 | Analytics sau đồng ý cookie (PostHog), phễu, `pnpm report:beta` | Web + API | ✅ Đã làm xong | S10, S12 | Chạy thật cần: key PostHog; đối chiếu số liệu ±2 % với dữ liệu thật. |

## I. Quản trị, vận hành & hạ tầng

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 71 | Trang admin (người dùng, nội dung, AI, hệ thống/DLQ, audit, beta, góp ý, hỗ trợ, billing) | Admin | ✅ Đã làm xong | S12 |  |
| 72 | Feature flag / kill-switch (UI ẩn, API 503 < 60 giây) | Toàn hệ thống | ✅ Đã làm xong | S11 |  |
| 73 | Quan sát: OTel, log pino che PII, metrics, Grafana + 18 alert có runbook, Sentry | Vận hành | ✅ Đã làm xong | S11, ADR-0034 | Chạy thật cần: Slack webhook, Sentry DSN, Grafana/Prometheus trên staging. |
| 74 | Outbox giao theo consumer, retry, dead-letter + replay | API | ✅ Đã làm xong | B7, ADR-0036 |  |
| 75 | Bảo mật CI (gitleaks, Semgrep), pentest-1, migration guard | CI | ✅ Đã làm xong | S11 |  |
| 76 | Lưu giữ & xoá dữ liệu (90/365 ngày, ghi âm bucket riêng), runbook PITR | Vận hành | ✅ Đã làm xong | S11, S12, C4–C6 |  |
| 77 | CI GitHub 5 job | CI | ✅ Đã làm xong | S11 | Còn lại: E2E bắt buộc, branch protection, tag v0.9.0-beta (T1). |
| 78 | Staging / production trên cloud (Terraform theo ADR-0023) | Hạ tầng | ⬜ Chưa làm | T3 | Cần có: tài khoản cloud + ngân sách, Terraform apply, secrets manager, domain + TLS, PostgreSQL/Redis/S3/Meilisearch được quản lý, pipeline deploy, Payload migrate. |
| 79 | Kiểm thử tải 5.000 người đồng thời / 30 phút trên staging | Hạ tầng | ⬜ Chưa làm | S11, T3 | Cần có: staging thật; script k6 đã có (`tests/load/exam-day.js`). |
| 80 | Hiệu năng mobile: Lighthouse Performance ≥ 85 (dashboard) | Web | ⬜ Chưa làm | S6, T9 | Đã xong: tách entry @allingo/schemas, `sideEffects: false` (S141). Cần có: giảm JS client của dashboard (giới hạn messages next-intl theo trang, chuyển phần tĩnh sang RSC), đo lại Lighthouse mobile trên staging (hiện 74–77). |
| 81 | Bật RLS cho 3 bảng billing có org_id | API + DB | ⬜ Chưa làm | S124, T8 | Cần có: policy RLS + SET LOCAL app.org_id trong giao dịch billing, test RLS; làm trước khi bán B2B. |

## J. B2B – trường / trung tâm

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 82 | Tổ chức (trường / trung tâm / doanh nghiệp) | B2B | ⬜ Chưa làm | OpenAPI POST /orgs | Cần có: module b2b (hiện chỉ khung), bảng iam.organizations đã có trong DDL, vai trò org_admin, RLS theo org_id (CLAUDE.md §5.10). |
| 83 | Lớp học + thêm học viên / cấp seat | B2B | ⬜ Chưa làm | OpenAPI /orgs/{id}/classes, POST /classes/{id}/members | Cần có: endpoint (DDL iam.classes, iam.org_memberships đã có), mời qua email, quản lý seat gắn hợp đồng/hoá đơn B2B. |
| 84 | Giao bài (đề / bài học / Writing / Speaking) kèm hạn | B2B | ⬜ Chưa làm | OpenAPI POST /classes/{id}/assignments | Cần có: endpoint (DDL learn.assignments đã có), thông báo cho học viên, trạng thái nộp, chấm AI tính credit của tổ chức. |
| 85 | Báo cáo lớp (tiến độ, điểm ước tính, hoàn thành bài giao) | B2B | ⬜ Chưa làm | OpenAPI GET /classes/{id}/report | Cần có: truy vấn tổng hợp (analytics đọc replica), xuất CSV, dashboard giáo viên trên web. |
| 86 | Bán gói B2B (hợp đồng, seat, hoá đơn tổ chức) | B2B | ⬜ Chưa làm | PRD (B2B) | Cần có: bảng giá B2B, luồng báo giá / hợp đồng, hoá đơn theo tổ chức, credit chung của tổ chức, RLS (T8). |

## K. Mở rộng chương trình & nền tảng

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 87 | JLPT (N5–N1): đề, dạng câu, thang điểm | JLPT | ⬜ Chưa làm | Registry GĐ3 (scale implemented = false) | Cần có: dạng câu từ vựng/ngữ pháp/đọc/nghe tiếng Nhật, furigana, thang quy đổi (0–180, mỗi phần 0–60), đề mẫu tự biên soạn, TTS giọng Nhật, bật cờ ra mắt. |
| 88 | HSK (1–9): đề, dạng câu, thang điểm | HSK | ⬜ Chưa làm | Registry GĐ3 (scale implemented = false) | Cần có: chữ Hán + pinyin, dạng câu nghe/đọc/viết (viết tay), thang điểm theo cấp, đề mẫu tự biên soạn, TTS giọng Trung, bật cờ ra mắt. |
| 89 | Giao diện tiếng Nhật / Hàn / Thái | Web | ⬜ Chưa làm | CLAUDE.md §3 (next-intl vi/en/ja/ko/th) | Cần có: dịch messages vi/en (hiện chỉ có vi.json, en.json) sang ja/ko/th, kiểm i18n scopes, nội dung đa ngôn ngữ JSONB, người duyệt bản dịch. |
| 90 | PWA: cài đặt, offline (đề đã xem), Web Push | Web | ✅ Đã làm xong | S6 | Push thật cần thiết bị + VAPID. |
| 91 | Ứng dụng mobile (iOS / Android) | Mobile | ⬜ Chưa làm | CLAUDE.md §4 (apps/mobile – GĐ4), ADR-0018 (Expo – Accepted) | Đã có: ADR-0018 chọn Expo dùng chung packages/*, không IAP năm đầu; API nhận bearer + `X-Client: mobile` (refresh trong body). Cần có: scaffold `apps/mobile`, màn chính (dashboard, làm đề, xem lại, ôn từ, ghi âm), push Expo (APNs/FCM), offline, CI build app, tài khoản Apple Developer + Google Play. |

## L. Phát hành (GATE-2)

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 92 | Eval AI thật + báo cáo GATE-1 số liệu thật | AI | ⬜ Chưa làm | S2, S5, T5 | Cần có: khoá model thật, 30–50 bài Writing có band giáo viên, 20–30 ghi âm có điểm, LLM giám khảo. |
| 93 | Pháp lý: điều khoản, riêng tư, hoàn tiền, xử lý giọng nói | Toàn hệ thống | ⬜ Chưa làm | T6 | Cần có: luật sư duyệt các văn bản `/legal/*` (đang gắn nhãn bản nháp). |
| 94 | Beta kín 300 người / 2 tuần + GATE-2 số liệu thật | Toàn hệ thống | ⬜ Chưa làm | S12, T7 | Cần có: staging/production (T3), credential thật (T2), nội dung đủ (T4), đo SLO / crash-free ≥ 99,5 %. |
| 95 | Chốt backlog (#25): kiểm thử tổng, cập nhật danh mục, sửa số liệu CLAUDE.md, bộ cài Windows, tag v0.9.0-beta | Repo | ⬜ Chưa làm | HANDOFF §5a | Cần có: merge các nhánh C4 → C5/C6 → C7, CI xanh liên tiếp, chủ dự án duyệt sửa số liệu CLAUDE.md. |
