# Danh mục chức năng Allingo – trạng thái

Cập nhật 25/11/2026, theo mã trên nhánh `feat/release-1.0-launch-free` (bản 1.0). Bản Excel lọc được theo nhóm / trạng thái: [`FEATURE-STATUS.xlsx`](./FEATURE-STATUS.xlsx) (cùng dữ liệu).

- **Đã làm xong**: có mã + kiểm thử trong repo. Cột ghi chú nêu điều kiện còn thiếu để chạy thật (credential, dữ liệu, kiểm chứng) nếu có.
- **Chưa làm**: chưa có mã (hoặc mới có khung). Cột ghi chú nêu nội dung cần có để làm.
- Nguồn: sprint S1–S12 và backlog B/C và Đợt 0–2 (`docs/HANDOFF.md`), ADR (`docs/adr/`), việc vận hành T1–T12 (HANDOFF §5b), vấn đề spec S… (`docs/SPEC-ISSUES.md`), 9 operation trong `docs/spec/allingo-openapi.yaml` chưa triển khai (`pnpm api:diff`: 229/238).

## Tổng hợp

| Nhóm | Đã làm xong | Chưa làm | Tổng |
| --- | ---: | ---: | ---: |
| A. Tài khoản, đăng nhập & bảo mật | 11 | 0 | 11 |
| B. Chương trình, nội dung & CMS | 14 | 1 | 15 |
| C. Làm bài thi & luyện tập | 9 | 0 | 9 |
| D. Trợ lý AI | 7 | 0 | 7 |
| E. Writing, Speaking & phát âm | 9 | 1 | 10 |
| F. Học tập cá nhân hoá | 8 | 0 | 8 |
| G. Gói, thanh toán & credit | 7 | 0 | 7 |
| H. Tăng trưởng, thông báo & beta | 4 | 0 | 4 |
| I. Quản trị, vận hành & hạ tầng | 11 | 3 | 14 |
| J. B2B – trường / trung tâm | 5 | 0 | 5 |
| K. Mở rộng chương trình & nền tảng | 6 | 0 | 6 |
| L. Phát hành (GATE-2) | 1 | 3 | 4 |
| **Tổng** | **92** | **8** | **100** |

## A. Tài khoản, đăng nhập & bảo mật

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 1 | Đăng ký / đăng nhập email + mật khẩu (Argon2id, ≥ 12 ký tự, chặn mật khẩu đã lộ) | Mọi chương trình | ✅ Đã làm xong | S1, S12 |  |
| 2 | Đăng nhập Google / Apple / Facebook (jose + JWKS), liên kết tài khoản | Mọi chương trình | ✅ Đã làm xong | S1, ADR-0022 | Chạy thật cần: client ID/secret OAuth của 3 nhà cung cấp, redirect URI theo domain staging/production (T2). |
| 3 | OTP email / SMS / Zalo (6 số, 5 phút, sai 5 lần khoá 30 phút) | Mọi chương trình | ✅ Đã làm xong | S1 | Đã có (Đợt 6): gửi thật qua eSMS (SMS brandname, mẫu không dấu) và Zalo ZNS (token OA tự làm mới, lưu mã hoá ops.provider_tokens); Zalo lỗi → gửi lại qua SMS; kênh chưa cấu hình → 503 otp_delivery_failed. Chạy thật cần: tài khoản eSMS + brandname/mẫu đã duyệt, Zalo OA + mẫu ZNS (T2, runbook credentials). |
| 4 | Khách (guest) làm bài ngay + ghép tiến độ khi đăng ký | Mọi chương trình | ✅ Đã làm xong | S1 |  |
| 5 | Phiên JWT 15 phút + refresh xoay vòng, thu hồi tức thời, phát hiện dùng lại refresh | Web + API | ✅ Đã làm xong | S1 |  |
| 6 | MFA TOTP + mã khôi phục, step-up cho khu vực admin | Admin | ✅ Đã làm xong | S12 |  |
| 7 | Đồng ý điều khoản theo phiên bản, banner cookie (từ chối mặc định) | Web | ✅ Đã làm xong | S1, S10 | Chạy thật cần: luật sư duyệt văn bản điều khoản / riêng tư / hoàn tiền (T6). |
| 8 | Xoá tài khoản (DELETE /me, purge ≤ 72 giờ, đăng ký purger theo module) | Mọi chương trình | ✅ Đã làm xong | S1, C4–C6 |  |
| 9 | Rate limit, khoá đăng nhập, Turnstile, CSRF theo Origin, CSP nonce | Web + API | ✅ Đã làm xong | S1, S11 | Chạy thật cần: site key Cloudflare Turnstile. |
| 10 | Phân quyền vai trò (learner / editor / teacher / admin / superadmin) | Admin | ✅ Đã làm xong | S1, B6 |  |
| 11 | Đồng ý riêng cho xử lý giọng nói (ghi âm) | Speaking / Shadowing | ✅ Đã làm xong | S180, Đợt 1 (1.7) | Kiểm ở POST /uploads/presign (ghi âm) → 403 consent_required theo đúng phiên bản VOICE_CONSENT_VERSION; hộp thoại đồng ý trước khi ghi. Chạy thật cần: luật sư duyệt văn bản đồng ý (đang gắn nhãn bản nháp, T6). |

## B. Chương trình, nội dung & CMS

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 12 | Registry đa chương trình (TOEIC/IELTS/JLPT/HSK), cờ ra mắt, trang "sắp ra mắt" + danh sách chờ, bộ chọn chương trình | Mọi chương trình | ✅ Đã làm xong | C1, ADR-0038 |  |
| 13 | Vòng đời nội dung: soạn → AI kiểm tra → duyệt 2 lớp → phát hành; phiên bản câu hỏi | CMS + API | ✅ Đã làm xong | S2, ADR-0024 |  |
| 14 | CMS Payload: câu hỏi, đề, passage nhiều văn bản, trình dựng đề kéo thả, xem trước, kiểm tra đề | CMS | ✅ Đã làm xong | S2, B5, C2, C3 | Chạy thật cần: chạy Payload migration trên staging/production (T11). |
| 15 | 12 dạng câu TOEIC + 14 dạng câu IELTS Reading/Listening, chấm partial credit | TOEIC, IELTS | ✅ Đã làm xong | S1, C2 |  |
| 16 | Media: presign upload, ffmpeg mp3/webp, waveform, URL ký 10 phút, TTS có cache | Mọi chương trình | ✅ Đã làm xong | S2, ADR-0025 | Chạy thật cần: S3/R2/MinIO thật + Azure TTS (T2, T3); `seed:media` cho audio/ảnh đề mẫu. |
| 17 | Tìm kiếm câu hỏi (Meilisearch, dự phòng PostgreSQL) | Luyện tập, admin | ✅ Đã làm xong | S2 | Đợt 6 (S140): xếp hạng words → exactness → typo → … → published_at:desc, PG dự phòng xếp theo bậc + trigram, bộ truy vấn chuẩn chạy trên Meilisearch thật (CI có service riêng). Chạy thật cần: Meilisearch trên staging + reindex. |
| 18 | Công cụ sản xuất nội dung: kiểm tra tự động, lọc trùng (pg_trgm + embedding), nhập Excel, AI soạn nháp cả đề theo blueprint, hàng chờ duyệt | CMS + admin | ✅ Đã làm xong | B2, ADR-0037 | Còn hạn chế: nhập Excel mới hỗ trợ mcq_single; đề Listening do AI soạn chưa có audio; ngưỡng lọc trùng đặt theo mock; chưa đồng bộ ngược catalog → CMS. |
| 19 | AI sinh câu hỏi trong CMS (draft, source = ai) | CMS | ✅ Đã làm xong | S5 | Chạy thật cần: khoá model AI thật. |
| 20 | Bài học (lessons): xem nội dung từng bước | Mọi chương trình | ✅ Đã làm xong | S0, Đợt 1 (1.2) | Kho bài học mới là dữ liệu mẫu. |
| 21 | Hoàn thành từng bước bài học + tiến độ bài học | Mọi chương trình | ✅ Đã làm xong | Đợt 1 (1.2) | Bước teach/check/drill/practice/ai_grade, chấm bước check ở server, lesson.completed → lộ trình tự xong task + XP. Còn lại: bước practice/drill/ai_grade đang tự báo xong – chưa chạy lượt luyện theo câu của bước (S196); nội dung bài học thật (T4). |
| 22 | Đề mẫu tự biên soạn: TOEIC Reading/Listening/L&R full, mini, drill; IELTS Reading Academic, Listening, đề dạng câu; Writing/Speaking lẻ; TOEIC S&W full | TOEIC, IELTS | ✅ Đã làm xong | S3, S4, C2–C7 |  |
| 23 | Kho nội dung đủ cho beta (≥ 3.000 câu, ≥ 10 đề full, 30 mini, 60 drill) | TOEIC (ưu tiên), IELTS | ⬜ Chưa làm | T4 | Cần có: đội biên soạn + biên tập (AI soạn nháp → duyệt 2 lớp), rà ngẫu nhiên chống sao chép đề ETS/IDP/BC, audio TTS/thu âm, ảnh tự vẽ. |
| 24 | Từ điển TOEIC Anh–Việt (1.750 mục) + bộ từ TOEIC 600 | TOEIC | ✅ Đã làm xong | S6, S10 |  |
| 25 | Bộ từ của tôi (tạo bộ từ, dán danh sách từ) | Mọi chương trình | ✅ Đã làm xong | Đợt 1 (1.1) | Free 3 bộ × 100 từ, Pro 50 bộ × 500 từ; nghĩa tra từ điển (từ lạ = mục nháp, không gọi AI); xoá theo yêu cầu xoá tài khoản. Còn lại: đổi tên / xoá bộ / thêm bớt từ chưa có trong spec (S195). |
| 26 | Website marketing + blog (Payload, ISR, SEO, JSON-LD, sitemap), trang TOEIC/IELTS/JLPT/HSK, bảng giá | Web | ✅ Đã làm xong | S10 |  |

## C. Làm bài thi & luyện tập

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 27 | Exam Mode TOEIC Reading: đồng hồ, cảnh báo 10/5/1 phút, nháp offline IndexedDB, khôi phục, chế độ tập trung, cỡ chữ | TOEIC | ✅ Đã làm xong | S3 |  |
| 28 | Exam Mode TOEIC Listening: phát một lần liên tục, không tua, gia hạn URL audio | TOEIC | ✅ Đã làm xong | S4 | Chạy thật cần: thử tay trên Safari/Firefox (mới kiểm Chromium). |
| 29 | Luyện theo Part (practice / drill / luyện tính giờ), từ khoá, đề mini tự sinh | TOEIC, IELTS | ✅ Đã làm xong | S3, S4 |  |
| 30 | Chấm + quy đổi điểm TOEIC L&R (ước tính), chẩn đoán theo quy tắc, xem lại (lọc sai/đánh dấu, transcript) | TOEIC | ✅ Đã làm xong | S3, S4 |  |
| 31 | IELTS Reading & Listening định dạng máy tính: đánh số 1–40, đồng hồ theo kỹ năng, nghe một lần, đọc trước / xem lại, band | IELTS | ✅ Đã làm xong | C3, ADR-0039, Đợt 2 | Kịch bản Listening mẫu viết dài thêm ở Đợt 2 (~3.100 từ, ~21–23 phút lời thoại – S172); audio thật cần chạy lại seed:media. |
| 32 | Đề TOEIC Speaking (11 câu) & Writing (8 câu) đầy đủ: Exam Mode theo bước, chấm từng câu, quy đổi 0–200 + mức năng lực | TOEIC | ✅ Đã làm xong | C7, ADR-0042, Đợt 1 (1.6) | Đợt 1: chấm lại câu lỗi kỹ thuật (≤ 3 lần/đề, S190), đọc câu hỏi Q5–10 bằng TTS (S191), cắt ghi âm theo thời gian nói (S194). Chạy thật cần: khoá AI + Azure Speech. |
| 33 | Đề IELTS đầy đủ 4 kỹ năng (L + R + W + S trong một lượt, band tổng) | IELTS | ✅ Đã làm xong | Đợt 2, ADR-0044 | Listening → Reading theo đồng hồ kỹ năng, Writing (Task 1 + 2 một bước 60′) → Speaking Part 1–3 theo bước; band Writing (Task 2 × 2), Speaking (trung bình tiêu chí), band tổng – ước tính (A332). Đề mẫu `ielts-full-01`. Còn lại: Speaking dạng phỏng vấn hỏi từng câu (S201); chạy thật cần khoá AI + Azure Speech. |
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
| 42 | Hội thoại giọng nói thời gian thực với AI (voice realtime) | Speaking | ✅ Đã làm xong | Đợt 5, ADR-0049, OpenAPI /ai/realtime/*, /webhooks/livekit | Đã có: phòng WebRTC LiveKit + agent `allingo-voice` (LiveKit Agents + Gemini Live), prompt `realtime_tutor` (6 kịch bản), consent + Exam Mode + quota `voice_minutes` (Free 5 / Pro 60 phút/tháng), webhook tính phút, web Speaking → Hội thoại với AI (phòng giả lập ở dev). Chạy thật cần: dự án LiveKit (Cloud/tự host) + webhook, khoá Google AI có Live API, triển khai tiến trình `start:voice-agent`, thử thủ công chất lượng hội thoại (T2/T3). |

## E. Writing, Speaking & phát âm

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 43 | Chấm Writing AI: IELTS Task 1 (Academic/GT), Task 2; TOEIC Q1–8 – band/điểm, lỗi tô sáng, bài mẫu | IELTS, TOEIC | ✅ Đã làm xong | C4, ADR-0040 | Chạy thật cần: eval với bài có band giáo viên (T5); giá TOEIC theo câu cần chốt (S178). |
| 44 | Upgrade your phrasing (tự sửa câu, lộ gợi ý khi sửa đạt) | IELTS, TOEIC | ✅ Đã làm xong | C4 |  |
| 45 | Chấm Speaking AI: IELTS Part 1–3, TOEIC Q1–11 – ghi âm web, STT, phát âm mức âm vị, band/điểm | IELTS, TOEIC | ✅ Đã làm xong | C5, ADR-0041 | Chạy thật cần: khoá Azure Speech mới + ffmpeg trên API/worker; hiệu chỉnh band phát âm bằng ghi âm có điểm giáo viên (T5). |
| 46 | Shadowing theo bộ câu (TTS) + chấm phát âm từng từ / âm | IELTS, TOEIC | ✅ Đã làm xong | C6 | Chấm đồng bộ – cần đo p95 trên Azure thật (S185). |
| 47 | Chép chính tả từ audio Listening, so khớp từng từ | TOEIC, IELTS | ✅ Đã làm xong | C6 |  |
| 48 | Shadowing theo video YouTube + dịch phụ đề | Mọi chương trình | ✅ Đã làm xong | Đợt 1 (1.8), ADR-0016 | Chỉ nhúng (youtube-nocookie) + phụ đề người dùng dán (WebVTT/SRT có mốc), ≤ 10 phút; dịch phụ đề là job (quota video_translate Free 3/ngày, Pro 30/ngày). Chạy thật cần: YOUTUBE_API_KEY (dev giả lập). Còn lại: màn biên tập duyệt video người dán vào thư viện chung (S198). |
| 49 | Speaking ngẫu hứng (quay đề theo Part / chủ đề) | IELTS, TOEIC | ✅ Đã làm xong | Đợt 1 (1.4) | 30 đề tự biên soạn (IELTS Part 1–3, TOEIC Q11), 8 nhóm chủ đề, khung gợi ý + cụm từ; chấm qua grade_speaking (kind impromptu). Nội dung thật cần biên soạn thêm (T4). |
| 50 | Dàn ý (outline) khi nộp Writing | IELTS, TOEIC | ✅ Đã làm xong | S176, Đợt 1 (1.5) | Cột learn.submissions.outline (migration 0015), dàn ý vào prompt chấm trong khối <user_input> riêng (chỉ nhận xét, không chấm dàn ý). |
| 51 | Nghe/nói JLPT, HSK: luyện nói JLPT (chỉ luyện tập), đề HSKK Sơ/Trung cấp theo bước, shadowing / chép chính tả / lời thoại tiếng Nhật, Trung | JLPT, HSK | ✅ Đã làm xong | D8, ADR-0054, S184 | Locale chấm theo chương trình, "nghi sai thanh" tiếng Trung, chép chính tả theo chữ (gõ kana được), furigana lời thoại JLPT; 12 bài nói N3, 4 bộ shadowing, HSKK 27 + 14 câu + 22 câu luyện. Chạy thật cần: người bản ngữ duyệt nội dung trước khi bật cờ ff.grading.speaking_cjk ở production (S231); điểm HSKK là ước tính (S232); trọng âm cao độ tiếng Nhật không chấm (S233); HSKK Cao cấp chưa có (S234). |
| 52 | Viết tay chữ Hán (bảng vẽ nhận dạng nét) | JLPT, HSK | ⬜ Chưa làm | S209 | Đã có (Đợt 4): chấm HSK Writing AI (HSK 4 đặt câu, HSK 5 đoạn văn – grade_writing_hsk), viết chữ Hán bằng bộ gõ (tự chấm). Cần có: bảng viết tay (canvas) + mô hình/dịch vụ nhận dạng nét. |

## F. Học tập cá nhân hoá

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 53 | Onboarding 4 bước + bài chẩn đoán thích ứng | TOEIC, IELTS | ✅ Đã làm xong | S9, C1 |  |
| 54 | Lộ trình đến ngày thi: tự sinh, task tự hoàn thành, check-in, AI đề xuất điều chỉnh | TOEIC, IELTS | ✅ Đã làm xong | S9, ADR-0031/0032 |  |
| 55 | Từ vựng FSRS-5 + optimizer, ôn thẻ | Mọi chương trình | ✅ Đã làm xong | S10, ADR-0033 |  |
| 56 | Sổ lỗi (gộp theo câu, làm lại câu sai, đánh dấu đã hiểu) | TOEIC, IELTS | ✅ Đã làm xong | S10 |  |
| 57 | Thống kê & dashboard (điểm, độ chính xác theo Part, percentile, dự báo) | TOEIC, IELTS | ✅ Đã làm xong | S10, Đợt 1 (1.6) | Điểm TOEIC Speaking/Writing 0–200 hiện riêng (không trộn thang L&R, S192). |
| 58 | XP, chuỗi ngày, huy hiệu | Mọi chương trình | ✅ Đã làm xong | S9 |  |
| 59 | Nhắc học (push / email theo giờ người học) | Mọi chương trình | ✅ Đã làm xong | S9 | Chạy thật cần: khoá VAPID, SMTP thật; mới kiểm bằng giả lập. |
| 60 | Đồng bộ lộ trình với Google Calendar | Mọi chương trình | ✅ Đã làm xong | Đợt 5, ADR-0047, OpenAPI /integrations/google-calendar* | Đã có: OAuth code + state JWT, scope `calendar.app.created` (lịch phụ "Allingo"), token mã hoá AES-256-GCM, đồng bộ chênh lệch 21 ngày (Free: tuần hiện tại), job sau thay đổi lộ trình + hằng đêm, ngắt kết nối/xoá tài khoản xoá lịch; Cài đặt → Tích hợp. Chạy thật cần: Google Cloud project bật Calendar API, màn đồng ý OAuth + URI chuyển hướng, có thể phải qua xác minh của Google (T2). |

## G. Gói, thanh toán & credit

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 61 | Gói Free / Pro theo chương trình, subscription, entitlement gating, quota ngày/tháng | Mọi chương trình | ✅ Đã làm xong | S7, ADR-0029 |  |
| 62 | Thanh toán VNPay / MoMo / ZaloPay (webhook-first, idempotent, đối soát) | Web | ✅ Đã làm xong | S7 | Chạy thật cần: hợp đồng + merchant key sandbox/production 3 cổng, mẫu sao kê thật để đối soát (T2). |
| 63 | Credit AI: ledger append-only, gói credit, trừ cùng giao dịch, hoàn credit khi lỗi | Mọi chương trình | ✅ Đã làm xong | S5, S7 |  |
| 64 | Hoá đơn điện tử MISA | Web | ✅ Đã làm xong | S8, ADR-0030 | Chạy thật cần: tài khoản MISA meInvoice; kế toán xác nhận quy trình huỷ/điều chỉnh khi hoàn tiền (S90, T6). |
| 65 | Khuyến mãi, mã giảm giá, dùng thử Pro | Web | ✅ Đã làm xong | S8 |  |
| 66 | Giới thiệu bạn bè (referral) thưởng credit | Web | ✅ Đã làm xong | S8 |  |
| 67 | Admin sửa gói / giá / quota / bảng credit không cần deploy | Admin | ✅ Đã làm xong | Đợt 1 (1.3) | GET/PUT /admin/plans: đổi giá tạo dòng giá mới (hẹn giờ được), quyền gói, quota, bảng credit theo tác vụ; một transaction + audit (lý do bắt buộc); xoá cache qua Redis pub/sub. Còn lại: tạo gói mới / huỷ giá hẹn (S197). |

## H. Tăng trưởng, thông báo & beta

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 68 | Thông báo đa kênh (in-app, email, Web Push, SMS/Zalo) + tuỳ chọn nhận | Mọi chương trình | ✅ Đã làm xong | S8 | Đợt 6: SMS/Zalo gửi thật (OTP), push app mobile qua Expo. Chạy thật cần: SMTP, Zalo ZNS, eSMS, VAPID, EAS projectId + APNs/FCM (T2). |
| 69 | Beta gate, mời theo lô, Pro trial cho tester | Web | ✅ Đã làm xong | S12 |  |
| 70 | Khảo sát onboarding / NPS, góp ý, báo lỗi câu (đồng bộ CMS), ticket hỗ trợ SLA 24 giờ | Web + admin | ✅ Đã làm xong | S12 |  |
| 71 | Analytics sau đồng ý cookie (PostHog), phễu, `pnpm report:beta` | Web + API | ✅ Đã làm xong | S10, S12 | Chạy thật cần: key PostHog; đối chiếu số liệu ±2 % với dữ liệu thật. |

## I. Quản trị, vận hành & hạ tầng

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 72 | Trang admin (người dùng, nội dung, AI, hệ thống/DLQ, audit, beta, góp ý, hỗ trợ, billing) | Admin | ✅ Đã làm xong | S12 |  |
| 73 | Feature flag / kill-switch (UI ẩn, API 503 < 60 giây) | Toàn hệ thống | ✅ Đã làm xong | S11 |  |
| 74 | Quan sát: OTel, log pino che PII, metrics, Grafana + 18 alert có runbook, Sentry | Vận hành | ✅ Đã làm xong | S11, ADR-0034 | Chạy thật cần: Slack webhook, Sentry DSN, Grafana/Prometheus trên staging. |
| 75 | Outbox giao theo consumer, retry, dead-letter + replay | API | ✅ Đã làm xong | B7, ADR-0036 |  |
| 76 | Realtime Socket.IO từ worker và nhiều replica API (bus Redis pub/sub) | API + worker | ✅ Đã làm xong | S177, Đợt 1 (1.9), ADR-0043 | Web giữ polling dự phòng khi mất kết nối. |
| 77 | Bảo mật CI (gitleaks, Semgrep), pentest-1, migration guard | CI | ✅ Đã làm xong | S11 |  |
| 78 | Lưu giữ & xoá dữ liệu (90/365 ngày, ghi âm bucket riêng), runbook PITR | Vận hành | ✅ Đã làm xong | S11, S12, C4–C6 |  |
| 79 | CI GitHub 5 job | CI | ✅ Đã làm xong | S11 | Đợt 6: ngân sách JS theo route trong job Integration, service Meilisearch cho test xếp hạng, actionlint sạch; script branch protection + environments (`infra/scripts/github-protect.sh`, dry-run), runbook release. Còn lại: push các nhánh, E2E bắt buộc sau ≥ 3 lượt xanh, tag v0.9.0-beta (T1). |
| 80 | Kiểm credential & kết nối nhà cung cấp (`pnpm ops:check`) + luật cấu hình staging/production | Vận hành | ✅ Đã làm xong | Đợt 6 (T2) | 28 mục chỉ đọc (DB vai trò NOBYPASSRLS, Redis noeviction, R2, Meilisearch, OAuth, SMTP/eSMS/ZNS/Expo, AI, Speech, LiveKit, VNPay/MoMo/ZaloPay, MISA, PostHog, Sentry, OTel, YouTube) + ~28 luật cấu hình; job opscheck chạy trước migration production. Chạy thật cần: credential (runbook credentials). |
| 81 | Staging / production trên cloud (Terraform theo ADR-0023) | Hạ tầng | ⬜ Chưa làm | T3 | Đã có (Đợt 6): Terraform dev/staging/production (main.tf chung) – fmt + validate đạt; production HA Postgres, Redis Standard, ≥ 2 replica; deploy-production (đẩy image đã chạy staging, preflight ops:check, canary 10–50 %, 2 lần duyệt, rollback tự động); job opscheck. Cần có: ADR-0023 chấp thuận, tài khoản Azure + ngân sách (staging ≈ 115–200, production ≈ 700–1.100 USD/tháng), domain, terraform apply. |
| 82 | Kiểm thử tải 5.000 người đồng thời / 30 phút trên staging | Hạ tầng | ⬜ Chưa làm | S11, T3 | Cần có: staging thật; script k6 đã có (`tests/load/exam-day.js`), runbook load-test (VM tạm trong VNet staging + seed-big). |
| 83 | Hiệu năng mobile: Lighthouse Performance ≥ 85 (dashboard) | Web | ⬜ Chưa làm | S6, T9 | Đã có (Đợt 6): ngân sách JS theo route chặn ở CI (`route-js.mjs`; dashboard 312,7 → 305,6 KB gzip), Lighthouse CI trang công khai staging. Cần có: staging thật để đo Lighthouse; giảm Zod ở client (~60 KB gzip), precompile ICU (S225). |
| 84 | Bật RLS cho 3 bảng billing có org_id | API + DB | ✅ Đã làm xong | Đợt 3, S124, ADR-0045 | Chạy thật cần: API staging/production chạy bằng vai trò `allingo_app` (NOBYPASSRLS) – integration test B2B đã chạy bằng vai trò này. |
| 85 | Triển khai production một máy chủ: Windows Server 2022 + WSL2 (chính) hoặc VPS Linux (dự phòng) – Compose, Caddy, Garage S3, sao lưu wal-g/restic | Hạ tầng | ✅ Đã làm xong | ADR-0056, ADR-0057 | Bộ Allingo-Deploy-<version>.zip: Install-AllingoPrereqs / Deploy-AllingoFirst / Update-Allingo (PowerShell), watchdog + keepalive WSL, Caddy cho Windows, CI release-windows-server. Chạy thử -TestMode trên Windows 11 đạt (deploy 9/9 kiểm khói, update ép lỗi → tự rollback, watchdog bật lại sau wsl --terminate); bộ VPS chạy thử cục bộ đạt. Chạy thật cần: máy Windows Server 2022, tên miền + Cloudflare, Gmail App Password, kho B2/R2, tag v1.0.0 (deploy-windows-server.md); WSL2 chưa phải nền production chính thức của Microsoft – theo dõi 2–4 tuần đầu. |

## J. B2B – trường / trung tâm

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 86 | Tổ chức (trường / trung tâm / doanh nghiệp) | B2B | ✅ Đã làm xong | Đợt 3, ADR-0045 | Chạy thật cần: SMTP thật để gửi email lời mời; API chạy bằng `allingo_app` (RLS). |
| 87 | Lớp học + thêm học viên / cấp seat | B2B | ✅ Đã làm xong | Đợt 3, ADR-0045 | Seat do admin Allingo cấp tay (`POST /admin/orgs/{id}/seats`); chưa có chuyển lớp / xoá khỏi lớp (S202); hợp đồng/hoá đơn B2B ở Đợt 6 (S204). |
| 88 | Giao bài (đề / bài học / Writing / Speaking) kèm hạn | B2B | ✅ Đã làm xong | Đợt 3, ADR-0045 | Chưa có: sửa/xoá bài giao, giao cho nhóm học viên (S202); chấm AI dùng credit cá nhân (quỹ tổ chức chia cho thành viên – S203). |
| 89 | Báo cáo lớp (tiến độ, điểm ước tính, hoàn thành bài giao) | B2B | ✅ Đã làm xong | Đợt 3, ADR-0045 | Đọc DB chính theo lớp (≤ 366 ngày); báo cáo cấp tổ chức + replica khi có tổ chức lớn (S205). |
| 90 | Bán gói B2B (hợp đồng, seat, hoá đơn tổ chức) | B2B | ✅ Đã làm xong | Đợt 6, ADR-0052, S204 | Đã có: báo giá ghế (bậc chiết khấu) → quản trị tổ chức chấp thuận kèm MST + phiên bản điều khoản (hợp đồng điện tử, PDF) → chuyển khoản do nhân viên xác nhận hoặc cổng online → ghế + gia hạn quyền học viên + hoá đơn theo MST; job báo giá gia hạn 30 ngày trước hạn. Chạy thật cần: bảng giá B2B chính thức (A396), tài khoản nhận chuyển khoản, văn bản điều khoản B2B đã duyệt (T6), MISA thật. |

## K. Mở rộng chương trình & nền tảng

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 91 | JLPT (N5–N1): đề, dạng câu, thang điểm | JLPT | ✅ Đã làm xong | Đợt 4, ADR-0046 | Chạy thật cần: người duyệt bản ngữ tiếng Nhật cho đề N3 trước khi bật cờ production (A360); đề các cấp N5/N4/N2/N1 chưa có (S210); TTS ja-JP cần khoá Azure; điểm quy đổi tuyến tính là ước tính (S206). |
| 92 | HSK (1–9): đề, dạng câu, thang điểm | HSK | ✅ Đã làm xong | Đợt 4, ADR-0046 | Chạy thật cần: người duyệt bản ngữ tiếng Trung (A360); đề HSK 1–2, 4–6 chưa có (S210); HSK 7–9 / HSK 3.0 chưa quy đổi (S207); viết chữ bằng bộ gõ, chưa có bảng viết tay (S209). |
| 93 | Giao diện tiếng Nhật / Hàn / Thái | Web, Mobile | ✅ Đã làm xong | Đợt 5, ADR-0048 | Đã có: 3.270 chuỗi/ngôn ngữ (bản dịch nháp AI, kiểm cấu trúc ICU), gộp fallback en → vi, Intl theo locale, font hệ thống theo ngôn ngữ, noindex + công tắc `NEXT_PUBLIC_UI_LOCALES`. Chạy thật cần: người duyệt bản ngữ 3 ngôn ngữ; email/push/in-app và nội dung CMS vẫn vi/en (S219). |
| 94 | PWA: cài đặt, offline (đề đã xem), Web Push | Web | ✅ Đã làm xong | S6 | Push thật cần thiết bị + VAPID; app mobile dùng Expo push (Đợt 6). |
| 95 | Ứng dụng mobile (iOS / Android) | Mobile | ✅ Đã làm xong | Đợt 5–6, ADR-0018, ADR-0050, S216 | Đã có (MVP): `apps/mobile` Expo SDK 58 – đăng nhập bearer (refresh trong kho an toàn), Hôm nay, Luyện tập (mcq_single + audio, kết quả, xem lại), Ôn từ FSRS, Speaking (ghi âm → chấm AI), Tài khoản, hàng đợi ngoại tuyến cho ôn từ/đáp án; Đợt 6: thông báo đẩy qua Expo (`/me/push-tokens`, mở đúng màn khi chạm, gỡ token khi đăng xuất); Jest + `expo export` Android. Chưa có: cache đọc ngoại tuyến, dạng câu khác. Chạy thật cần: tài khoản Expo/EAS (projectId, APNs/FCM), Apple Developer, Google Play, thiết bị thử. |
| 96 | PWA cài được (Windows/macOS/Android/iOS) + app iOS/Android sẵn sàng nộp store | Web, Mobile | ✅ Đã làm xong | R4 | Trang Tải ứng dụng /download (nút cài PWA theo thiết bị, APK Android từ /downloads/manifest.json, link App Store/Google Play). Icon + ảnh chụp manifest, liên kết app (AASA/assetlinks), xoá tài khoản trong app + trang công khai, phiên bản tối thiểu (ff.app.min_version), EAS 3 profile. Chạy thật cần: tài khoản Apple/Google cá nhân, EAS, closed testing 12 người × 14 ngày (mobile-release.md); chưa có đặt lại mật khẩu (S240). |

## L. Phát hành (GATE-2)

| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |
| ---: | --- | --- | --- | --- | --- |
| 97 | Eval AI thật + báo cáo GATE-1 số liệu thật | AI | ⬜ Chưa làm | S2, S5, T5 | Cần có: khoá model thật, 30–50 bài Writing có band giáo viên, 20–30 ghi âm có điểm, LLM giám khảo. |
| 98 | Pháp lý: điều khoản, riêng tư, hoàn tiền, xử lý giọng nói | Toàn hệ thống | ⬜ Chưa làm | T6, ADR-0055 | Đã có (1.0): văn bản hiển thị bản chính thức theo quyết định chủ dự án (LEGAL_DOCS_STATUS=published) + điều khoản năm ra mắt, dữ liệu của app. Cần có: luật sư duyệt (S131, S236) và ý kiến về Nghị định 53/2022 (S241). |
| 99 | Ra mắt chính thức 1.0 – năm ra mắt miễn phí toàn bộ tính năng (thay beta kín) | Toàn hệ thống | ✅ Đã làm xong | ADR-0055, R1–R4 | Cờ ff.billing.launch_access đến 30/11/2027: mọi tài khoản dùng đủ tính năng Pro, credit/quota mức Pro; tắt checkout + báo giá B2B; mở 4 chương trình (JLPT/HSK "đang hoàn thiện"). Bỏ qua beta kín/GATE-2 theo quyết định chủ dự án (S239). |
| 100 | Chốt phát hành 1.0: kiểm thử tổng, bộ cài Windows 1.0.0, tag v1.0.0, triển khai máy chủ thật | Repo | ⬜ Chưa làm | HANDOFF §5a, ADR-0057 | Đã có: phiên bản 1.0.0, CHANGELOG [1.0.0], runbook release/deploy-windows-server/deploy-vps/mobile-release, bộ cài dùng thử 1.0.0, bộ triển khai Allingo-Deploy-1.0.0.zip. Cần có: push commit mới + tag v1.0.0 (chờ chủ dự án duyệt), máy Windows Server 2022 + tên miền, chạy Install → Deploy (T2/T3). |
