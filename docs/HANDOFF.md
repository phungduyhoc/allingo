# HANDOFF — Sprint 1 → 12, backlog tính năng B6 · B7 · B5 · B2 · C1 · C2 · C3 · C4 · C5 · C6 · C7 và Đợt 0 → Đợt 6 (18/11/2026)

Bàn giao sau phiên Claude Code chạy lần lượt Sprint 1–12 theo `docs/prompts/ALLINGO-SPRINT-PROMPTS.md`, rồi backlog tính năng (chủ dự án: **xây đủ tính năng trước, thu phí/thương mại hoá làm sau cùng**), rồi kế hoạch triển khai phần còn lại theo đợt (Đợt 0–6, danh mục `docs/FEATURE-STATUS.md`). Đọc cùng `README.md`, `CLAUDE.md`, `docs/ASSUMPTIONS.md` (A1–A400), `docs/SPEC-ISSUES.md` (S1–S227), ADR 0001–0052, `CHANGELOG.md`, `docs/runbooks/release.md`, `docs/gates/GATE-2-report.md`, `docs/FEATURE-STATUS.md`. Bàn giao Sprint 0 xem lịch sử git của tệp này (`git log -p docs/HANDOFF.md`).

Mọi kiểm tra dưới đây chạy trong phiên cloud: Postgres 16 + pgvector, Valkey/Redis cục bộ, không Docker, không Meilisearch/MinIO/Azure/khoá AI/cổng thanh toán thật (A1, A25). Quy trình cài trên máy mới đã chạy thử trên bản clone sạch (A214).

## 0. Chuyển máy – đọc trước khi mở phiên mới (09/11/2026; cập nhật 19/11/2026 – bộ cài Windows, giải thích tác giả D7)

**Gộp vào `main` + bản chụp database (25/12/2026).** Chủ dự án yêu cầu đưa mọi bản mới nhất, database và dữ liệu dùng thử lên `main`.
- `main` nhận toàn bộ nhánh `feat/release-1.0-launch-free` (Đợt 0 → 6, D7, D8, ra mắt 1.0, VPS, Windows Server, trang Tải ứng dụng).
- `db/snapshots/2026-12-25/`: `pg_dump` database dev + 23 tệp ghi âm thử; `export.sh` / `restore.sh`, cách dùng ở `db/snapshots/README.md` (A526).
- Repo công khai: chỉ dữ liệu tài khoản demo. Không xuất phiên đăng nhập, bộ nhớ đệm TTS, âm thanh TTS, hoá đơn PDF.
- Chưa tag `v1.0.0`.

**D7 – giải thích của tác giả (19/11/2026).** Chủ dự án chạy thử thấy nhiều câu chưa có giải thích rõ.
- Nhánh `feat/content-d7-author-explanations`, nối tiếp `feat/infra-windows-demo-installer`, chưa push.
- Rà dữ liệu demo:
  - TOEIC 216/216 câu đã có giải thích (4 câu quá ngắn);
  - IELTS 39/40;
  - **JLPT 0/102, HSK 0/80**;
  - đề nói/viết chưa có hướng dẫn.
- Thêm nữa, **Review và trang kết quả bài viết/nói không hiện giải thích của tác giả**: API bỏ trường này qua `toPublicContent`.
- Đã làm:
  - OpenAPI 1.1.0-d7: `ReviewItem.author_explanation`, `Submission.author_explanation` / `author_model_answer` (A408: ẩn khi đang thi).
  - Web: khối "Giải thích của tác giả" ở Review; "Hướng dẫn làm bài / Bài mẫu của tác giả" ở `/submissions/[id]`; i18n 5 ngôn ngữ.
  - Nội dung: helper `explained()` (`packages/schemas/src/content/cjk/types.ts`), giải thích JLPT 102 + HSK 80, hướng dẫn 44 đề nói/viết, flow chart IELTS demo, viết lại 4 câu TOEIC ngắn.
  - Sửa 6 câu có hai đáp án hợp lý: JLPT v23, g09, g10, g15, g16; HSK r15.
  - Test chặn `db/test/content-explanations.test.ts`; integration: review, submission, ẩn khi đang thi (c7).
- Còn chờ người duyệt bản ngữ: A407, S229.
- Sau khi merge: `pnpm db:seed --set core,demo` (cập nhật nội dung tại chỗ theo `seed_key`), `pnpm client:gen`.

**D7 – AI thật với Claude (19/11/2026).** Chủ dự án cấp khoá Anthropic, đặt trong `D:\Allingo\allingo.env`; khoá không vào chat hay log.
- Nhánh `fix/ai-gateway-d7-claude-5-5` (nối tiếp nhánh D7 nội dung).
- Đã sửa:
  - model Claude mặc định → `claude-sonnet-5-5` / `claude-haiku-5-5`; gọi `reasoning: 'none'`; bảng giá mới (A409);
  - **JSON Schema đầu ra tới model qua system prompt.** Trước đây không model nào nhận schema, lỗi chỉ lộ khi chạy AI thật;
  - `max_tokens` của 9 task trong `allingo-prompts.yaml` (A410);
  - Claude làm fallback cuối cho 5 task văn bản vốn chỉ có Gemini/OpenAI (summarize_attempt, upgrade_phrasing, segment_translate,
    guard_classify: Haiku 5.5; check_question: Sonnet 5.5), nâng `max_tokens`, `timeout_ms` dịch 30 s (A411);
  - `ai-check` kiểm trạng thái câu trước khi gọi model (câu đã xuất bản → 409 không tốn token).
- Chạy thật trên API dev (`AI_PROVIDER=live`, chỉ khoá Claude):
  - giải thích câu TOEIC: Haiku 5.5, 7,2 s, $0,0014, phải repair 1 lần vì quá `maxLength`;
  - chấm IELTS Writing Task 2: Sonnet 5.5, 22,6 s, band 6.5 + nhận xét tiếng Việt + 6 lỗi + bài mẫu, $0,043;
  - 5 task mới có Claude: guard 0,9–1,3 s (chặn đúng câu ngoài phạm vi), dịch 1,0 s, upgrade_phrasing 1,3 s (fixed / not_yet đúng),
    tóm tắt 5,6 s (1 lần repair), check_question Sonnet 11,9 s $0,028; mỗi lượt Haiku ≤ $0,001.
- Còn lại (S230):
  - eval với bài có điểm giáo viên (T5);
  - `realtime_tutor` (hội thoại giọng nói) vẫn cần khoá Gemini;
  - check_question nên dùng model khác họ với model sinh câu khi lên bản thật.
- Sau khi merge: `pnpm schemas:gen-ai` (đã chạy), `pnpm db:seed --set core` (route `max_tokens`, fallback, `timeout_ms`, giá).

**Bản 1.0 – Ra mắt chính thức + VPS + app (20–22/11/2026).** Chủ dự án: bỏ beta, ra mắt 1.0, năm đầu miễn phí toàn bộ tính
năng (đến 30/11/2027), sau đó thu phí; triển khai một VPS Contabo Singapore; phát hành PWA + app iOS/Android (tài khoản cá nhân).
ADR-0055, ADR-0056, A442–A499, S236–S241.
- Nhánh `feat/release-1.0-launch-free` (nối tiếp `feat/speech-d8-cjk-speaking`), **đã push tới 5b0a273** (22/11), chưa tag.
  Commit:
  - 179e4c1 phiên bản 1.0.0 + ADR-0055; d0597b3 server năm ra mắt; 5d8e4a0 web/mobile/pháp lý + trang IELTS/JLPT/HSK;
  - db15231 bộ triển khai VPS (`infra/vps`); c21da6a sửa sau chạy thử (checksum S3, reindex, staging Azure theo biến);
  - ddeabf0 PWA + app sẵn sàng store.
- Đã kiểm: chạy thử bộ VPS cục bộ (`DOMAIN=localtest.me`) – first-run, S3 ký + CORS, deploy/rollback, backup → restore khớp
  180 bảng; test unit/integration/E2E các phần mới xanh (số liệu trong từng commit).
- **Chủ dự án tự làm** (runbook `deploy-vps.md`, `backup-restore-vps.md`, `mobile-release.md`):
  - thuê VPS Contabo 12 GB, mua tên miền, Cloudflare (proxy, SSL Full strict, tắt Always Use HTTPS);
  - Gmail App Password, khoá Claude + Azure Speech, kho B2/R2; environment `production-vps` trên GitHub; lưu bản sao `env/`
    ngoài VPS;
  - Apple Developer + Google Play Console (cá nhân): bắt đầu closed testing 12 người × 14 ngày sớm; EAS init/credentials;
  - hỏi luật sư: văn bản pháp lý (S236) và Nghị định 53/2022 (S241).
- Sau khi merge: production là DB mới → `first-run.sh` (seed core bật đúng cờ). DB đã có sẵn thì bật/tắt cờ qua `PUT /admin/flags`.

**Windows Server 2022 + trang Tải ứng dụng (25/11/2026).** Chủ dự án đổi máy chủ production sang **Windows Server 2022**
(thay VPS Linux, `infra/vps` giữ làm dự phòng), nền Linux **WSL2**, gói nhỏ tải phần mềm khi cài; Windows/macOS dùng PWA + trang
tải app. Kế hoạch đã duyệt, ADR-0057, A500–A525.
- Commit (sau 5b0a273, **chưa push**): cffec37 trang `/[locale]/download`; bc35aec bộ `infra/windows-server` + CI
  `release-windows-server.yml` + runbook `deploy-windows-server.md`; commit tài liệu này.
- Bộ triển khai: `bash infra/windows-server/build-kit.sh --version 1.0.0` → `dist/windows-server/Allingo-Deploy-1.0.0.zip`
  (gitignore; bản chép ra Windows ở `D:\Projects\Claude\Projects\Allingo\dist\windows-server\`). Trong zip: `scripts\`
  (Install-AllingoPrereqs, Deploy-AllingoFirst, Update-Allingo, Get-AllingoStatus, Backup/Rollback, Publish-AllingoApk,
  watchdog), `kit\` (infra/vps + override Windows), `release.json` (phiên bản ghim + SHA-256), `HUONG-DAN.md`, `CHECKSUMS.sha256`.
- Đã kiểm trên máy Windows 11 (`-TestMode`, distro `Allingo-Test`, `DOMAIN=localtest.me`, Caddy 8080/8443): cài WSL distro +
  Docker + Caddy, deploy lần đầu 9/9 kiểm khói, update lên bản thử, update ép lỗi → tự rollback, Rollback-Allingo, watchdog bật
  lại sau `wsl --terminate` (12 s, email cảnh báo + đã ổn); Pester 40/40, PSScriptAnalyzer 0, shellcheck, actionlint.
  Sự cố khi thử: Docker của distro thử xoá `docker0` của distro `Ubuntu` (chung network namespace) – đã khôi phục, TestMode dùng
  bridge riêng (A518).
- **Chưa kiểm được**: bật tính năng Windows / service Caddy / Firewall / Event Log / tác vụ chạy khi không đăng nhập trên
  Server 2022 thật qua nhiều lần khởi động lại, Let's Encrypt thật qua Cloudflare, pull GHCR, `-ImageSource build` trên máy
  chủ, sao lưu B2/R2, workflow CI thật.
- **Deploy thật cần tag `v1.0.0` trên GitHub**: `-ImageSource build` clone mã nguồn theo tag (kiểm đúng commit trong
  `release.json`); `-ImageSource ghcr` cần CI đã build image. Đặt repo variable `DEPLOY_TARGET=windows-server` (tag chỉ build
  image một lần, bỏ job SSH lên VPS) và `VPS_DOMAIN` = tên miền (image web nhúng `NEXT_PUBLIC_*` đúng tên miền).
- **Chủ dự án tự làm** (runbook `deploy-windows-server.md`): Windows Update + bật ảo hoá, NAT cổng 80/443 vào máy; PowerShell
  admin chạy Install → Deploy; Cloudflare 5 bản ghi A (Proxied), SSL Full (strict), tắt Always Use HTTPS; chép
  `secrets-backup` ra ngoài máy chủ, cấu hình B2/R2; theo dõi WSL 2–4 tuần đầu (tắt thường xuyên → chuyển Hyper-V/VPS).
- Dọn tay trên máy dev: `E:\AllingoServerTest` (1,7 GB, distro thử đã gỡ); image build thử trong distro `Ubuntu`.

**D8 – Nghe/nói tiếng Nhật, tiếng Trung (19/11/2026).** Chủ dự án chọn: HSK làm đề HSKK đầy đủ, JLPT làm shadowing + bài nói ngắn.
Kế hoạch đã duyệt, ADR-0054, A412–A441, S231–S235.
- Nhánh `feat/speech-d8-cjk-speaking` (nối tiếp `fix/ai-gateway-d7-claude-5-5`), chưa push. Commit theo giai đoạn:
  - G0 spike Azure (29e78ce): zh-CN trả âm tiết pinyin có số thanh; ja-JP không có tên âm vị, không đo trọng âm cao độ;
  - G1 lõi CJK (5f361c6): locale theo chương trình, đơn vị chữ, "nghi sai thanh", prosody chỉ en-US;
  - G2 chép chính tả + lời thoại (941e12d): chấm theo chữ, gõ kana được, furigana lời thoại JLPT;
  - G3 prompt (be5dac7): `grade_speaking_jlpt`, `grade_speaking_hskk` + eval kiểm khói 12 bài mỗi prompt;
  - nội dung (5c66387, fa7fa24): 12 bài nói JLPT N3, 4 bộ shadowing ja/zh, HSKK 27 + 14 + 22 câu, 4 tranh SVG;
  - G4 luyện nói JLPT (7d01c25): `practice_only` / `practice_skills`, cờ `ff.grading.speaking_cjk`;
  - G5 HSKK (708fa40 backend, af41862 web): đề theo bước, nghe một lần ép ở server, quy đổi 0–100 ước tính.
- Chạy thật trên API dev (Claude Sonnet 5.5 + Azure Speech, ghi âm sinh bằng TTS):
  - HSKK nhắc lại đúng 4/4, bỏ nửa câu 1/4, nghe trả lời 4/4, trả lời câu hỏi quá ngắn 3/10, nhìn tranh 7/10;
  - JLPT tình huống nói trống không với cấp trên 1/5 (AI chỉ đúng lỗi kính ngữ); shadowing ja/zh chấm được, zh có tones;
  - chi phí mỗi câu $0,012–0,031, 6–20 s → ước tính đề HSKK Sơ cấp ~$0,35, Trung cấp ~$0,25.
- Sửa sau chạy thật:
  - chỉ báo thanh điệu khi có văn bản mẫu (A440 – nói tự do bị báo nhầm 14 âm tiết);
  - prompt JLPT coi điểm 0 của kana đơn lẻ là nhiễu (A441);
  - tài khoản demo `learner_pro` có Pro JLPT/HSK (A439 – gói Pro tính theo chương trình, trước đây 403).
- Còn lại:
  - người bản ngữ duyệt nội dung trước khi bật cờ ở production (S231);
  - đọc to tiếng Nhật: nhận dạng PA lệch với giọng TTS (S233), cần thử ghi âm người thật;
  - điểm HSKK/JLPT chưa hiệu chỉnh bằng bài có điểm giáo viên (S232, T5);
  - HSKK Cao cấp (S234); ruby/HSKK trên mobile (S235).
- Sau khi merge: `pnpm db:seed --set core,demo`, `pnpm --filter @allingo/api seed:media` (audio HSKK/JLPT mới, Azure).

**Bộ cài dùng thử Windows (19/11/2026).** Chủ dự án yêu cầu "bản setup app trên Windows để cài và dùng thử".
- Nhánh `feat/infra-windows-demo-installer`, nối tiếp `chore/release-d6-beta`, chưa push. ADR-0053, A401–A405, S228.
- `bash infra/windows/build.sh` dựng `dist/windows/Allingo-Setup-0.9.0-beta.exe` (278 MB, gitignore; bản chép ra Windows ở `D:\Projects\Claude\Projects\Allingo\dist\windows\`). Bộ cài này:
  - nhập distro WSL2 `Allingo` (Alpine) gồm API/worker/web, PostgreSQL 18 + pgvector, Valkey, Mailpit và dữ liệu demo seed sẵn;
  - chạy mock mọi nhà cung cấp, offline;
  - dùng cổng 3100/4100/8125.
- `Allingo.exe` khởi động ẩn và mở cửa sổ ứng dụng Edge. Tham số: `/stop`, `/mail`, `/logs`.
- Biến mới `LOG_FORMAT` (auto | pretty | json) cho API, có unit test trong `s11-observability`.
- Kiểm trên máy dev:
  - cài im lặng 16–19 giây;
  - mở lần đầu 9 giây;
  - đăng nhập learner_pro, làm câu Part 5 có giải thích;
  - OTP email tới Mailpit;
  - `/stop` 4 giây, mở lại vẫn còn dữ liệu;
  - gỡ cài sạch (distro, thư mục, shortcut, registry).
- Sự cố gặp khi build:
  - binary SWC musl trong cache pnpm store của BuildKit bị cắt cụt (60 MiB thay vì 98 MB), sửa bằng `docker builder prune --filter type=exec.cachemount`;
  - `next build` trong RUN của BuildKit chết "Bus error" trên máy này, nên web được build bằng `docker run` trên stage `deps` (`infra/windows/README.md`).
- Âm thanh: bản cài mặc định TTS mock, nên nút loa và đề Listening im lặng. Chủ dự án chọn dùng Azure Speech thật:
  - điền khoá vào `allingo.env` rồi khởi động lại;
  - sinh lại audio đề bằng Start Menu › "Tạo lại âm thanh đề (Azure)" (`allingo media` → `node dist/seed-media.js --force`);
  - script `seed:media` chuyển từ `apps/api/scripts` vào `apps/api/src`, thêm `start:seed-media` (dùng được cho staging).
- Chưa làm: ký số (SmartScreen sẽ cảnh báo), nâng cấp giữ dữ liệu, CI chạy test trên PG18.

**Kế hoạch phần còn lại (16/11/2026).** Chủ dự án đã duyệt kế hoạch 7 đợt cho 29 chức năng "Chưa làm" của `docs/FEATURE-STATUS.md`: Đợt 0 dọn nợ nhỏ → Đợt 1 tính năng lẻ không cần nhà cung cấp mới → Đợt 2 IELTS đủ 4 kỹ năng trong một đề → Đợt 3 B2B → Đợt 4 JLPT/HSK → Đợt 5 tích hợp & nền tảng (Google Calendar, voice realtime – chốt nhà cung cấp khi tới, giao diện ja/ko/th, app Expo) → Đợt 6 vận hành & phát hành (cần đầu vào bên ngoài). Quyết định đã chốt: YouTube **chỉ nhúng + người dùng tự dán phụ đề** (giữ ADR-0016); **chưa push** – mỗi gói một nhánh cục bộ `feat/<module>-<slug>` xếp chồng lên nhánh trước; sau mỗi đợt dừng lại để chủ dự án duyệt.

**Đợt 6 (18/11/2026) – vận hành & phát hành.** Chủ dự án duyệt Đợt 5 rồi cho làm tiếp. Bảy nhánh cục bộ nối tiếp `feat/mobile-d5-expo-app` (chưa push/PR – merge theo thứ tự, xem `docs/runbooks/release.md` §1):

| Nhánh | Commit | Nội dung |
| --- | --- | --- |
| `feat/ops-d6-provider-check` | `59500ad` | T2: OTP gửi thật qua eSMS (SMS brandname, mẫu không dấu) và Zalo ZNS (token OA tự làm mới, lưu mã hoá `ops.provider_tokens` – migration 0019, khoá advisory, refresh token dùng một lần), Zalo lỗi → gửi lại qua SMS, kênh chưa cấu hình/nhà cung cấp lỗi → 503 `otp_delivery_failed`; `pnpm ops:check` – 28 mục kiểm credential/kết nối chỉ đọc + ~28 luật cấu hình staging/production (`--json`, mã thoát ≠ 0 khi LỖI); runbook `credentials`, `secrets`; Redis dev `noeviction` (S222) |
| `feat/infra-d6-production` | `773ada8` | T3: Terraform `envs/production` (Postgres HA GP_Standard_D2ds_v5, PITR 35 ngày geo, Redis Standard C1, ≥ 2 replica), `main.tf` giống hệt giữa các env (`validate.sh` chặn lệch), job ACA `opscheck`; `deploy-production.yml` (image đã chạy staging → plan/apply → preflight ops:check → migrate [duyệt 1] → canary 10/25/50 % → promote [duyệt 2] → smoke → rollback tự động); runbook `deploy-production`, `load-test`; ADR-0051 |
| `feat/web-d6-perf` | `8c826d0` | T9: ngân sách JS theo route (`apps/web/scripts/route-js.mjs --check`, `perf-budget.json`) chặn ở CI; Lighthouse CI trang công khai staging (`lighthouse.yml`); tải lười hộp thoại MFA step-up / đồng ý giọng nói / khảo sát / bắt đầu đề – dashboard 312,7 → 305,6 KB gzip; `docs/perf/report-D6.md` |
| `feat/catalog-d6-search-ranking` | `a3cf244` | T10 (S140): Meilisearch `rankingRules` words → exactness → typo → proximity → attribute → sort → `published_at:desc`; PG dự phòng xếp theo bậc (nguyên từ / tiền tố / trigram) + ngày phát hành; bộ truy vấn chuẩn chạy trên Meilisearch thật (CI thêm service) |
| `feat/growth-d6-mobile-push` | `fe6bbb8` | S216: migration 0020 `ops.mobile_push_tokens`, `POST/DELETE /me/push-tokens`, gửi Expo push (lô 100, `DeviceNotRegistered` → xoá token), app bật thông báo ở Tài khoản, chạm thông báo mở đúng màn, gỡ token khi đăng xuất |
| `feat/billing-d6-b2b-sales` | `d214ddc` | S204: migration 0021 `billing.b2b_quotes` (RLS), báo giá ghế theo bậc chiết khấu → org_admin chấp thuận kèm MST + phiên bản điều khoản (hợp đồng điện tử, PDF) → cổng online hoặc chuyển khoản do nhân viên xác nhận (`POST /admin/orders/{id}/confirm-transfer`) → ghế + gia hạn quyền học viên + hoá đơn theo MST; job `b2b.quotes` (hết hạn, báo giá gia hạn 30 ngày trước hạn); web: tab Thanh toán của tổ chức + hộp thoại báo giá trong admin; ADR-0052, runbook `b2b-sales` |
| `chore/release-d6-beta` | (commit cuối đợt) | #25: `CHANGELOG.md` 0.9.0-beta, runbook `release` (PR xếp chồng, cấu hình repo, staging → beta → production), `infra/scripts/github-protect.sh` (branch protection + environments, mặc định dry-run), danh mục chức năng 88/97, tài liệu cuối đợt |

ADR-0051–0052, A380–A400, S220–S227 (đóng S140, S204, S216; S221–S223 xử lý trong đợt). Migration 0019–0021 (112 bảng, 9 policy RLS). OpenAPI 1.1.0-d6 (232 đường dẫn / 273 operation). **Sau khi merge:** `pnpm i`, `pnpm docker:up` (tạo lại container Redis để áp `noeviction` + `restart: unless-stopped`), `pnpm db:migrate` (0019–0021), `pnpm db:seed --set core` (giá ghế `b2b_seat`), `pnpm --filter @allingo/api search:reindex` (áp `rankingRules` mới). CMS: không có migration Payload mới từ Đợt 1 (`d1_lesson_step_types` là cuối) – T11 chỉ còn `payload migrate` trên staging. **Chạy thật cần:** credential theo `docs/runbooks/credentials.md` tới khi `pnpm ops:check` hết LỖI (eSMS brandname + mẫu, Zalo OA + mẫu ZNS, EAS projectId + APNs/FCM …), ADR-0023 được duyệt + tài khoản Azure + ngân sách (staging ≈ 115–200, production ≈ 700–1.100 USD/tháng) + domain, bảng giá B2B chính thức + tài khoản nhận chuyển khoản + điều khoản B2B đã duyệt (A396, S227). **Tiếp theo – cần chủ dự án quyết:** push các nhánh xếp chồng + mở PR, chạy `github-protect.sh`, sửa số liệu `CLAUDE.md`, bootstrap staging (runbook `release`).

**Đợt 5 (18/11/2026) – tích hợp & nền tảng.** Chủ dự án duyệt Đợt 4, chốt nhà cung cấp voice **LiveKit + Gemini Live**. Bốn nhánh cục bộ nối tiếp `feat/web-d4-jlpt-hsk` (chưa push/PR – merge theo thứ tự):

| Nhánh | Commit | Nội dung |
| --- | --- | --- |
| `feat/growth-d5-google-calendar` | `91c421a` | Migration 0017 `iam.user_integrations` (token AES-256-GCM – `SecretBox` dùng chung MFA); OAuth code + state JWT, scope `calendar.app.created` (lịch phụ "Allingo"), URI callback web không theo locale; đồng bộ chênh lệch 21 ngày (Free: tuần hiện tại), job `calendar.sync` (kết nối, đồng bộ ngay, outbox lộ trình trễ 30″, hằng đêm), thu hồi → revoked + thông báo, ngắt kết nối/xoá tài khoản xoá lịch; Cài đặt → Tích hợp; ADR-0047 |
| `feat/i18n-d5-ja-ko-th` | `879adaa` | Giao diện ja/ko/th: 3.270 chuỗi/ngôn ngữ (bản nháp AI, kiểm cấu trúc ICU bằng parser formatjs), gộp fallback en → vi, entry `@allingo/i18n/locales` cho client, công tắc `NEXT_PUBLIC_UI_LOCALES`, noindex + sitemap/hreflang chỉ vi/en, CMS/cổng thanh toán dùng en, Intl theo locale, font theo `:lang`; sửa a11y nút đáp án câu mẫu trang chủ; ADR-0048 |
| `feat/learning-d5-voice-realtime` | `b6a81fe` | Migration 0018 `learn.voice_sessions`; `POST /ai/realtime/token` (consent → Exam Mode → gate → phút còn lại → kịch bản → một phiên mở), token LiveKit tự ký, webhook ký sha256, tính phút `voice_minutes` (Free 5 / Pro 60/tháng), quét quá hạn; prompt `realtime_tutor` (17 prompt) qua `AiGatewayService.realtimeConfig` + chi phí `recordRealtimeUsage`; agent `src/voice-agent.ts` (LiveKit Agents 1.9.5 + Gemini Live); web Speaking → Hội thoại với AI (livekit-client, phòng giả lập ở dev); ADR-0049 |
| `feat/mobile-d5-expo-app` | `0dbe084` (+ commit tài liệu) | `apps/mobile` Expo SDK 58: đăng nhập bearer (refresh trong SecureStore), Hôm nay, Luyện tập mcq_single + xem lại, Ôn từ FSRS, Speaking ghi âm → chấm, Tài khoản, hàng đợi ngoại tuyến idempotent; Jest + `expo export`; ADR-0050 |

ADR-0047–0050, A368–A379, S212–S219. Migration 0017, 0018 (109 bảng). **Sau khi merge:** `pnpm i` (thêm `@livekit/agents`, `livekit-client`, Expo), `pnpm db:migrate`, `pnpm db:seed --set core` (prompt + route `realtime_tutor`, quota `voice_minutes`, cờ `ff.ai.voice_realtime`). **Chạy thật cần:** Google Cloud project + màn đồng ý OAuth + URI `${WEB}/api/integrations/google-calendar/callback` (có thể phải qua xác minh Google – S213); dự án LiveKit + webhook `/v1/webhooks/livekit` + khoá Google AI có Live API + tiến trình `start:voice-agent`; người duyệt bản ngữ ja/ko/th (đặt `NEXT_PUBLIC_UI_LOCALES=vi,en` ở production tới khi duyệt xong); tài khoản Expo/EAS, Apple Developer, Google Play cho app. **Tiếp theo: Đợt 6 – vận hành & phát hành** (sau khi chủ dự án duyệt Đợt 5).

**Đợt 4 (17/11/2026) – JLPT & HSK.** Chủ dự án duyệt Đợt 3 rồi cho làm tiếp. Năm nhánh cục bộ nối tiếp `feat/web-d3-b2b` (chưa push/PR – merge theo thứ tự):

| Nhánh | Commit | Nội dung |
| --- | --- | --- |
| `feat/scoring-d4-jlpt-hsk` | `75b19f7` | `@allingo/scoring` jlpt-hsk: quy đổi theo cấp đề (JLPT N1–N3 ba phần × 60 sàn 19, N4–N5 gộp kiến thức + đọc 0–120 sàn 38; điểm đỗ theo cấp; HSK cấp 1–2 /200 đỗ 120, 3–6 /300 đỗ 180), `scoreByProgram.level`, registry `implemented: true`; seed core sửa thang HSK 'hsk3' → points (cả DDL spec) + thời lượng/số câu phần thi JLPT N3, HSK 1–6; OpenAPI 1.1.0-d4 |
| `feat/schemas-d4-ruby-types` | `bc6951f` | Chú âm `{chữ|đọc}` (ruby web + nút Furigana/Pinyin, AI nhận dạng ngoặc); handwriting gõ bộ gõ tự chấm, chữ đích không còn lộ trong nội dung công khai; dictation tiếng Nhật/Trung theo ký tự; renderer ordering / dictation / handwriting |
| `feat/catalog-d4-jlpt-hsk-content` | `95c2fcf` | Đề JLPT N3 đầy đủ 102 câu + mini 17, HSK 3 đầy đủ 80 câu + mini 14 (tự biên soạn, đúng cấu trúc mondai/phần); seed demo theo cấp + bật cờ JLPT/HSK; `seed:media` giọng ja-JP / zh-CN; web mock; integration `d4-jlpt-hsk` |
| `feat/grading-d4-hsk-writing` | `4fa3e68` | Prompt `grade_writing_hsk` (16 prompt): HSK 4 đặt câu 0–3, HSK 5 đoạn ~80 chữ 0–5, đếm theo chữ, trần số chữ; nhiệm vụ + seed demo + mock; eval kiểm khói 12 bài; `WritingTasksService.get` hết cứng ielts/toeic |
| `feat/web-d4-jlpt-hsk` | `83a6489` (+ commit tài liệu) | Thẻ điểm JLPT/HSK (tổng, phần, vạch điểm sàn, đạt/chưa đạt), biểu đồ điểm theo thang chương trình, Exam Mode bắt buộc chỉ cho đề bước TOEIC/IELTS, nút "Mở danh sách câu" đạt WCAG 2.5.3; furigana trong đoạn đọc N3; E2E `jlpt-hsk.spec.ts` |

ADR-0046, A354–A367, S206–S211. Không migration. **Sau khi merge:** `pnpm db:seed --set core` (thang HSK, kích thước phần thi, `handwriting` tự chấm, prompt + model route `grade_writing_hsk`), `pnpm db:seed --set demo` (4 đề JLPT/HSK, 3 đề viết HSK, cờ JLPT/HSK), `pnpm --filter @allingo/api seed:media` (TTS tiếng Nhật/Trung – cần `SPEECH_PROVIDER=azure` + khoá; mock sinh audio im lặng), `pnpm eval:build`. **Trước khi bật cờ JLPT/HSK trên production:** người duyệt bản ngữ tiếng Nhật/Trung rà đề N3 / HSK 3 (A360). **Tiếp theo: Đợt 5 – tích hợp & nền tảng** (sau khi chủ dự án duyệt Đợt 4).

**Đợt 3 (17/11/2026) – B2B: trường / trung tâm.** Chủ dự án duyệt Đợt 2 rồi cho làm tiếp. Bốn nhánh cục bộ nối tiếp `feat/web-d2-ielts-full` (chưa push/PR – merge theo thứ tự):

| Nhánh | Commit | Nội dung |
| --- | --- | --- |
| `feat/db-d3-b2b-rls` | `b979c87` | Migration 0016: `iam.org_invites` (token băm sha256, một lời mời chờ/email/tổ chức, RLS), RLS + policy 3 bảng billing có `org_id` (S124), index B2B; gói `b2b_seat` (seed core, không bán lẻ); `bootTestApp({ appRole: true })` – integration test chạy bằng `allingo_app` (RLS thật); org_admin không còn trong STAFF (A341) |
| `feat/b2b-d3-orgs` | `6db0b5c` | OpenAPI 1.1.0-d3 (tag B2B đủ response/lỗi); `OrgAccessService` (404 người ngoài, 403 sai vai trò/lớp, mọi truy vấn trong `withRls`); tổ chức, thành viên, lời mời (email + in-app, chấp nhận đúng email, kiểm seat `FOR UPDATE`), lớp; seat = subscription `b2b_seat`, quyền học viên `source = org`; quỹ credit tổ chức + chia cho thành viên; admin `GET /admin/orgs`, `POST /admin/orgs/{id}/seats` (audit) |
| `feat/b2b-d3-assignments` | `44685ef` | Giao bài (đề full/luyện, bài học, Writing/Speaking lẻ – kiểm đã phát hành, đúng loại, cùng chương trình), thông báo `b2b.assignment_new`, tự hoàn thành từ `attempt.graded` / `submission.graded` / `lesson.completed`, `GET /me/assignments`, báo cáo lớp JSON + CSV (BOM, CRLF) |
| `feat/web-d3-b2b` | (commit cuối đợt) | `/org` (tổ chức của tôi + tạo), `/org/{orgId}` (lớp, thành viên + lời mời, seat & chia credit), `/org/{orgId}/classes/{classId}` (mời học viên, giao bài, báo cáo + tải CSV), `/assignments` + thẻ trên "Hôm nay", `/org-invites/{token}`, tab "Tổ chức" ở admin billing (cấp seat), biểu tượng header + liên kết Cài đặt; i18n `b2b` vi/en, thông báo b2b dịch ở web; mock + E2E `b2b.spec.ts`; seed demo 30 seat + 2 bài giao; tài liệu cuối đợt |

ADR-0045, A341–A353, S202–S205 (đóng S124/T8). **Sau khi merge:** `pnpm db:migrate` (0016), `pnpm db:seed --set core` (gói `b2b_seat`), `pnpm db:seed --set demo` (30 seat + 2 bài giao cho "Trung tâm Ngoại ngữ ABC (demo)"); API staging/production **bắt buộc chạy bằng vai trò `allingo_app`** (owner `allingo` bỏ qua RLS); SMTP thật để gửi email lời mời. **Tiếp theo: Đợt 4 – JLPT & HSK** (sau khi chủ dự án duyệt Đợt 3).

**Đợt 2 (17/11/2026) – IELTS đủ 4 kỹ năng trong một đề.** Chủ dự án duyệt Đợt 1 rồi cho làm tiếp. Ba nhánh cục bộ nối tiếp `feat/shared-d1-realtime-bus` (chưa push/PR – merge theo thứ tự):

| Nhánh | Commit | Nội dung |
| --- | --- | --- |
| `feat/catalog-d2-ielts-full-content` | `412a96f` | Đề `ielts-full-01` (dùng lại câu L/R của hai đề C3 + Writing Task 1 biểu đồ đường tự vẽ + Task 2 + Speaking Part 1–3); kịch bản `ielts-listening-01` dài thêm ~80 % (S172); seed core Speaking Part 1/3 = 1 câu |
| `feat/test-engine-d2-ielts-full` | `848afe1` | Cơ chế bước dùng chung (`kind` toeic_sw / ielts_ws, `after_skills`), `IeltsFullService` (mở đề, nộp L/R + W/S, hợp nhất band, chấm lại), band Writing/Speaking/overall (`@allingo/scoring`), đánh số L/R riêng, xem lại L/R ngay khi nộp; OpenAPI 1.1.0-d2 |
| `feat/web-d2-ielts-full` | (commit cuối đợt) | `IeltsFullRunner` (Listening → Reading từng màn, "Kết thúc …" thay nộp bài) → `SwExamRunner` cho Writing/Speaking (Task/Part, thẻ gợi ý Part 2, dừng nói sớm), trang kết quả 4 band + band tổng; đề có W/S chỉ Exam Mode; mock + E2E; tài liệu cuối đợt |

ADR-0044, A331–A340, S199–S201 (đóng S172). Không migration. **Sau khi merge:** `pnpm db:seed --set core` (question_count Speaking), `pnpm db:seed --set demo` (`ielts-full-01`), `pnpm --filter @allingo/api seed:media` (audio Listening sinh lại theo kịch bản mới + ảnh biểu đồ). **Tiếp theo: Đợt 3 – B2B** (sau khi chủ dự án duyệt Đợt 2).

**Đợt 0 + Đợt 1 (16/11/2026).** Chuỗi nhánh cục bộ nối tiếp `feat/test-engine-c7-toeic-sw` (mỗi nhánh một commit, chưa push/PR – merge theo đúng thứ tự):

| Nhánh | Commit | Nội dung |
| --- | --- | --- |
| `chore/repo-d0-cleanup` | `820982d` | Danh mục chức năng `.md` + `.xlsx` (bộ sinh `docs/tools/feature-status`); S171, S173; turbo race `@allingo/api-client`; `billing-s7` chập chờn; `.env.example` |
| `feat/learning-d1-vocab-lists` | `43609bc` | 1.1 Bộ từ của tôi `POST /vocab/lists` (Free 3 × 100 từ, Pro 50 × 500); sửa rò bộ từ riêng vào lộ trình/danh sách chung; purger |
| `feat/learning-d1-lessons` | `e9513a3` | 1.2 Bài học từng bước: `GET /lessons(/{id})` về module learning đúng spec, `POST /lessons/{id}/steps/{n}/complete`, bước check chấm ở server, `lesson.completed` → lộ trình + XP 30 (S103); Payload migration `d1_lesson_step_types` |
| `feat/admin-d1-plans` | `e9d22b8` | 1.3 `GET/PUT /admin/plans`: giá (dòng mới, hẹn giờ), quyền gói, quota, bảng credit; một transaction + audit; `ConfigBus` (Redis pub/sub xoá cache quota/task registry/entitlement) |
| `feat/grading-d1-impromptu` | `012cdf7` | 1.4 Speaking ngẫu hứng `POST /impromptu/draw` (IELTS Part 1–3, TOEIC Q11; 8 nhóm chủ đề, khung gợi ý), nộp kind `impromptu`; 30 đề tự biên soạn |
| `feat/grading-d1-outline` | `d4c59e7` | 1.5 Dàn ý Writing: migration 0015 `learn.submissions.outline`, dàn ý vào prompt chấm (khối `<user_input>` thứ hai), ô dàn ý + thẻ kết quả (S176) |
| `feat/test-engine-d1-sw-finish` | `86b7c0b` | 1.6 S&W: `POST /attempts/{id}/regrade` (S190), pha nghe câu hỏi TTS Q5–10 (S191), điểm 0–200 trong `GET /me/stats` + dashboard (S192), cắt ghi âm theo thời gian nói (S194) |
| `feat/grading-d1-voice-consent` | `fa9452a` | 1.7 Đồng ý xử lý giọng nói: presign ghi âm → 403 `consent_required` theo `VOICE_CONSENT_VERSION`, hộp thoại đồng ý trên web (S180) |
| `feat/speech-d1-youtube` | `aeca202` | 1.8 Shadowing YouTube: `POST /videos` (link + phụ đề WebVTT/SRT dán), `POST /videos/{id}/translate` (job, quota `video_translate`), iframe youtube-nocookie phát theo câu |
| `feat/shared-d1-realtime-bus` | `2f5649a` | 1.9 Bus realtime Redis pub/sub – sự kiện từ worker và mọi replica API tới Socket.IO (ADR-0043, S177, S193) + commit tài liệu cuối đợt |

ADR-0043, A307–A330, S195–S198; đóng S103, S171, S173, S176, S177, S180, S183 (chế độ ngẫu hứng), S190–S194. OpenAPI `1.1.0-d1` 229/238 operation. **Sau khi merge:** `pnpm db:migrate` (0015), `pnpm db:seed --set core` (quota `video_translate`, prompt chấm Writing có dàn ý), `pnpm db:seed --set demo` (bài học 6 bước, 30 đề ngẫu hứng, đồng ý giọng nói cho tài khoản demo), CMS `pnpm payload migrate` (`d1_lesson_step_types`), đặt `YOUTUBE_API_KEY` (trống = giả lập metadata) và `VOICE_CONSENT_VERSION` (mặc định `2026-11`) trên staging/production. **Tiếp theo: Đợt 2 – IELTS đủ 4 kỹ năng trong một đề** (sau khi chủ dự án duyệt Đợt 1).

**C7 (16/11/2026).** Đề TOEIC Speaking (11 câu, 20 phút) và Writing (8 câu, 60 phút) đầy đủ ở Exam Mode theo bước, chấm từng câu bất đồng bộ, quy đổi 0–200 + mức năng lực (ước tính) làm trên nhánh `feat/test-engine-c7-toeic-sw` – tách từ `feat/speech-c5-c6` (ba nhánh C4 → C5/C6 → C7 nối tiếp, chưa push/PR – chờ chủ dự án duyệt, merge theo thứ tự): ADR-0042, A296–A306, S188–S194, không migration (dùng `learn.submissions.attempt_id` sẵn có). Sau khi merge: `pnpm db:seed --set demo` (2 đề `toeic-speaking-full-01`, `toeic-writing-full-01`) + `pnpm --filter @allingo/api seed:media` (7 tranh SVG). Tiếp theo: #25 chốt backlog.

**C5 + C6 (16/11/2026).** Speaking chấm AI (IELTS Part 1–3, TOEIC Q1–11), shadowing và chép chính tả làm trên nhánh `feat/speech-c5-c6` – tách từ `feat/grading-c4-writing` (cả hai nhánh chưa push/PR, chờ chủ dự án duyệt; merge C4 trước): ADR-0041, A282–A295, S180–S187, migration 0014 (`catalog.videos.source`/`voice`, `youtube_id` nullable). Tiếp theo: C7 (đề TOEIC Speaking & Writing đầy đủ). Sau khi merge: `pnpm db:migrate`, `pnpm db:seed --set demo` (9 đề Speaking + 3 bộ câu shadowing tự biên soạn); API/worker cần `ffmpeg` để chuyển ghi âm sang WAV 16 kHz khi dùng Azure (`SPEECH_PROVIDER=azure` + khoá mới – xem bước 3 bên dưới).

**C4 (16/11/2026).** Writing chấm AI (IELTS Task 1 Academic/General, Task 2; TOEIC Q1–5/Q6–7/Q8) làm trên nhánh `feat/grading-c4-writing` (máy WSL, chưa push/PR – chờ chủ dự án duyệt): ADR-0040, A268–A281, S174–S179, migration 0013 (`learn.submissions.expires_at`). Tiếp theo: C5 + C6 (Speaking, phát âm, shadowing, chép chính tả). Sau khi merge: chạy `pnpm db:migrate`, `pnpm db:seed --set core` (quota `phrasing_fix`), `pnpm db:seed --set demo` + `pnpm --filter @allingo/api seed:media` (đề Writing mẫu + ảnh SVG).

**Trạng thái.** Nhánh `main` trên GitHub `phungduyhoc/allingo` chứa toàn bộ việc đã làm. Backlog đã xong: B6, B7, B5, B2, C1, C2, **C3** (bảng "Backlog tính năng" ở mục 1). C3 (IELTS Reading & Listening – ADR-0039, A258–A267, S171–S173) làm trên máy mới (WSL2 Ubuntu), merge qua PR #1 (rebase) ngày 09/11/2026: CI xanh mọi job trừ Docker build (lỗi có sẵn từ trước – đã sửa ở PR kế tiếp: `pnpm install --prefer-offline` thay `--offline` trong 3 Dockerfile vì cache mount không nằm trong cache layer GHA). Tiếp theo: C4.

**Máy dev Windows (09/11/2026).** Mã nguồn ở `~/allingo` trong Ubuntu (đĩa WSL đã chuyển sang `E:\WSL\Ubuntu`). Docker Desktop không cài được (component store Windows hỏng, lỗi 14098) → dùng **Docker Engine + compose plugin cài trong Ubuntu** (`pnpm docker:up` như cũ; container không tự khởi động lại khi WSL khởi động lại → chạy lại `pnpm docker:up`). Ổ C: gần đầy: chạy nhiều build/test/E2E song song làm `C:\pagefile.sys` phình ~7 GB → C: hết chỗ → WSL sập; chạy kiểm thử tuần tự (`--concurrency=1`) và chuyển pagefile sang ổ khác.

**CI GitHub.** Commit `6739e72` và `f0debf8` xanh đủ 5 job (E2E lần đầu đạt hết: 148 pass, 22 skip, 0 fail). Commit C1 + C2 (`6ad840e..7869d7a`): Lint · Typecheck · Unit và Observability đã xanh trên `7869d7a`; lượt chạy đó bị huỷ giữa chừng khi push commit bàn giao này (CI `cancel-in-progress`), nên lượt CI của commit bàn giao kiểm lại toàn bộ C1 + C2 → mở tab Actions kiểm tra trước khi làm tiếp; nếu đỏ thì sửa trước khi bắt đầu C3.

**Tiếp tục trên máy mới.**
1. Cài Git, GitHub CLI `gh`, Node 22 LTS (`.nvmrc`), pnpm 10.28.0 (`corepack enable && corepack prepare pnpm@10.28.0 --activate`), Docker Desktop, ffmpeg. Windows: làm trong WSL2 Ubuntu, đặt mã nguồn trong thư mục nhà của Ubuntu.
2. `gh auth login && gh repo clone phungduyhoc/allingo && cd allingo`, rồi chạy các lệnh ở mục 4.
3. Tạo `.env` từ `.env.example` (tệp `.env` không có trong Git). Khoá Azure Speech: tạo khoá mới trên Azure (khoá cũ đã lộ trong hội thoại) rồi tự điền.
4. Cài Claude Code, đăng nhập cùng tài khoản claude.ai, chạy `claude` trong thư mục repo. Câu lệnh mở đầu gợi ý:
   > Đọc CLAUDE.md, docs/HANDOFF.md (mục 0 và 5), docs/ASSUMPTIONS.md, docs/SPEC-ISSUES.md, ADR-0036 → 0038. Kiểm tra CI của commit mới nhất trên main, rồi làm đầu mục C3 theo phạm vi ở HANDOFF mục 5: lập kế hoạch và task list, triển khai hết phạm vi, kiểm thử một lượt ở cuối, commit theo Conventional Commits.
5. Tuỳ chọn cá nhân (không thuộc repo): thêm "Luôn trả lời bằng tiếng Việt" vào `~/.claude/CLAUDE.md` của máy mới.

**Số liệu trong `CLAUDE.md` đã lệch – chờ chủ dự án duyệt rồi mới sửa.** Mục 2: DDL nay 112 bảng (đang ghi 97; Đợt 6 thêm `ops.provider_tokens`, `ops.mobile_push_tokens`, `billing.b2b_quotes`); OpenAPI 232 đường dẫn / 273 operation sau Đợt 6 (đang ghi 100 đường dẫn); registry 17 prompt (đang ghi 14 – thêm `generate_item_set` ở B2, `grade_writing_hsk` ở Đợt 4, `realtime_tutor` ở Đợt 5).

**Quy ước làm việc rút ra trong phiên (giữ khi làm tiếp).**
- Sửa `db/` hoặc `packages/*` → build lại dist (`pnpm --filter './packages/*' --filter @allingo/db build`) trước khi chạy API hoặc typecheck web. `@allingo/schemas` là ESM nhiều entry, web import theo đường dẫn con.
- Turbo: `@allingo/api-client` – `typecheck`/`lint`/`test` phụ thuộc `build` của chính gói (`packages/api-client/turbo.json`, Đợt 0) nên hết race khi chạy song song; `build` có `inputs` gồm spec OpenAPI (Đợt 3) – trước đó turbo phát lại dist cũ khi spec đổi vì `src/generated/` bị gitignore. Endpoint mới trên web cần `pnpm --filter @allingo/api-client build` sau `pnpm client:gen`; khoá i18n mới cần `pnpm --filter @allingo/i18n build` trước E2E.
- Lint `apps/api` (typescript-eslint có kiểu) cần ~2,9 GB heap → script `lint` chạy eslint với `--max-old-space-size=4096` (Đợt 1); máy dev ≥ 6 GB RAM cho WSL.
- Bảng/cột mới: migration Drizzle + `docs/spec/allingo-schema.sql` (`pnpm db:diff`). Endpoint mới: sửa YAML trước, rồi `pnpm api:openapi && pnpm api:diff`, `pnpm client:gen`. CMS production không push schema → `payload migrate:create`.
- Integration test không phụ thuộc `.env` (CI không có): tự đặt `JOBS_INLINE`, TTL cache… trong `beforeAll`. DB test dùng chung giữa các tệp → không giả định bảng/cache trống.
- BullMQ jobId không chứa `:` → dùng `jobIdFor()`. Không `console.log` trong API. UI không chuỗi cứng; chạy `node apps/web/scripts/i18n-scopes.mjs` khi thêm namespace/trang.
- Đa chương trình: dùng registry `@allingo/schemas/program` + `scoreByProgram()` của `@allingo/scoring`, không so sánh cứng `'toeic'`. Cờ ra mắt `ff.catalog.program.<code>` (seed core: IELTS/JLPT/HSK tắt; bật bằng `PUT /admin/flags/{key}` với tài khoản admin).
- E2E: máy không có chromium headless shell → `E2E_CHROME_CHANNEL=chrome`; mô phỏng font CI bằng `FONTCONFIG_FILE=$PWD/apps/web/e2e/fonts/ci-like.conf CI=1`; webServer mock cố định cổng 3000 → tạm dừng web dev trước khi chạy. CI dùng `E2E_CHROME_CHANNEL=chromium` (headless shell luôn từ chối quyền thông báo).
- Semgrep chặn CI: ngoại lệ chỉ bằng `// nosemgrep: <rule-id> – <lý do>` theo `docs/security/semgrep-exclusions.md`.
- Nội dung mẫu tự biên soạn (`source = 'human' | 'ai'`), tên riêng hư cấu; không sao chép đề ETS/IDP/British Council/JLPT/Hanban.

## 1. Nghiệm thu theo sprint

### Sprint 1 — IAM đầy đủ, 12 dạng câu, IaC

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Đăng nhập Google thật → tạo user, ghép khách, lần 2 không trùng | ĐẠT (mock) / CHƯA (Google thật) | Luồng đầy đủ qua `MockOAuthProvider` (cùng đường mã `jose` + JWKS); cần `GOOGLE_CLIENT_ID` của anh để thử thật |
| 2 | OTP email, sai 5 lần → khoá 30 phút | ĐẠT | Integration + E2E (`e2e/auth.spec.ts`); Mailpit thay bằng mailer memory trong phiên |
| 3 | `DELETE /me` → purge ẩn danh hoá, ledger còn | ĐẠT | `PURGE_DELAY_MINUTES`; từ S2 xoá cả tệp ảnh người học (`PersonalDataRegistry`) |
| 4 | Refresh token dùng lại → thu hồi toàn bộ phiên + audit | ĐẠT | Thu hồi commit ở transaction riêng; access token bị chặn ngay (denylist Redis, fallback DB) |
| 5 | ≥ 36 test schemas, `grade()` đúng fixture | ĐẠT | `packages/schemas` 242 test (12 dạng × ≥ 3 fixture) |
| 6 | `terraform validate` + `deploy-staging` tới bước build image | CHƯA | Phiên không có terraform/Docker; `infra/terraform/scripts/validate.sh` + job `terraform-validate` trong `preview.yml` chạy ở lần push đầu |
| 7 | `api:diff` nhóm Auth/Me, `db:diff` | ĐẠT | |

### Sprint 2 — Catalog & CMS workflow, media, tìm kiếm, PoC → GATE-1

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Editor → AI kiểm tra → teacher review1 → admin review2 → `GET /practice/questions`; reject review1 có ghi chú | ĐẠT | Integration + E2E thật CMS→API→web (`e2e/practice.spec.ts`). Reject → `rejected` (bắt buộc ghi chú); "cần sửa" → `draft` kèm ghi chú (ADR-0024) |
| 2 | Sửa câu published → v2; attempt cũ review vẫn v1 | ĐẠT | Phiên bản chờ duyệt không ảnh hưởng người học tới khi phát hành |
| 3 | Import 50 câu có 2 trùng → báo 2 dòng, nhập 48 | ĐẠT | Trùng trong lô + trùng catalog (pg_trgm ≥ 0,85) |
| 4 | Audio 5 MB → `ready`, duration, waveform, URL ký 10 phút | ĐẠT | Driver `fs` (không MinIO); job `media.process` qua BullMQ; S3 driver chỉ typecheck |
| 5 | Tìm "invoice" trong Meilisearch; draft không xuất hiện; index không có `answer_key` | ĐẠT một phần | Kiểm chứng với `PgSearchProvider`; adapter Meilisearch chưa chạy với server thật (A25) |
| 6 | `GATE-1-report.md` có số liệu thật | CHƯA | Harness PoC-W/PoC-P xong, chỉ có số chạy mock. Cần: 30–50 bài Writing có band giáo viên, 20–30 ghi âm có điểm, khoá Gemini/Claude/Azure |
| 7 | `api:diff`, `db:diff` xanh; ≥ 25 ca test mới | ĐẠT | ~ 60 ca mới (schemas content 10, CMS 3, API workflow 8, media 33…) |

### Sprint 3 — Test Engine TOEIC Reading & Exam Mode

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Đề 100 câu, tắt mạng giữa chừng, tải lại: không mất câu, đồng hồ đúng | ĐẠT | Playwright `exam-offline.spec.ts`: offline giữa bài → vẫn trả lời (banner) → online → tải lại → đúng câu đang xem và đáp án, đồng hồ theo `expires_at` server; thêm bước đóng tab khi offline, mở lại khôi phục từ IndexedDB. `exam-layout.spec.ts` chạy trên đề Reading full 100 câu thật. Mất mạng mô phỏng bằng `context.setOffline` (chưa thử wifi thật 2 phút) |
| 2 | Hết giờ tự nộp; nộp 2 lần cùng kết quả; `PUT /answers` sau hạn + 31 s → 409 | ĐẠT | Integration `test-engine-s3.test.ts` |
| 3 | Breakdown Part 5/6/7, ước tính thang điểm, review lọc "câu sai" | ĐẠT (API) | Đề `toeic-reading-full-01` trả đúng hết → 495, by_section 30/16/54 |
| 4 | k6 1.000 VU, p95 `PUT /answers` < 150 ms | CHƯA | Máy phiên 2 CPU dùng chung (API + PG + Redis cùng máy): 229–261 req/s, p97,5 ≈ 360 ms ở 50 kết nối, 0 lỗi, không deadlock. Script k6 `tests/load/attempt-flow.js` để chạy trên staging (A38) |
| 5 | `api:diff`, `db:diff` xanh; Playwright luồng thi trong CI | ĐẠT cục bộ | E2E 18/18 ở cả mock và API thật (4 bỏ qua có chủ đích: CMS ×2, ảnh màn hình ×2); job E2E trong CI chạy với mock – chờ push để thấy lần chạy đầu |

### Sprint 4 — Listening Part 1–4, practice & drill, quy đổi điểm L&R

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Đề L&R 200 câu: Listening phát liên tục một lần, không tua; sau nộp xem transcript, nghe lại từng câu | ĐẠT | `e2e/listening.spec.ts`: không thanh tua/`controls`, ←/→ và click không đổi `currentTime`, `pause()`/tua từ ngoài bị trả lại; tải lại → "Tiếp tục nghe" không lùi; hết Listening → Reading; Review có transcript tô dòng đang phát |
| 2 | Practice Part 3: tua, đổi tốc độ, lặp; đáp án hiện ngay | ĐẠT | Tua ±5 s, 0,75/1/1,25, lặp câu/nhóm |
| 3 | Mini 60 câu sinh ngẫu nhiên hợp lệ cấu trúc, lặp lại được bằng `seed` | ĐẠT | `generateMiniTest` (mulberry32): 100 seed đều hợp lệ; `POST /admin/test-sets/generate` + CLI; seed demo có `toeic-mini-lr-01/02` |
| 4 | Điểm L/R/Tổng + khoảng ước tính, test bảng quy đổi | ĐẠT | Thang tự xây dựng, luôn ghi "ước tính"; ±25 mỗi kỹ năng |
| 5 | Chrome/Safari/Firefox phát được audio | ĐẠT một phần | Chrome 153 (Playwright) phát MP3/WAV + SVG đúng; Safari/Firefox không có trong phiên – cần thử tay (mã đã mở khoá nhóm `<audio>` trong cùng cú bấm cho Safari) |
| 6 | `api:diff`, `db:diff` xanh; Playwright Listening chạy trong CI với audio mock | ĐẠT cục bộ | E2E 28/28 (mock và API thật); CI chờ push |

Audio đề Listening 01 hiện là MP3 im lặng đúng thời lượng (TTS mock): chạy `pnpm --filter @allingo/api seed:media --force` với `SPEECH_PROVIDER=azure` + khoá để có giọng thật (A54). Đo tải đề 200 câu: 188 req/s, `PUT /answers` p97,5 340 ms, 0 lỗi; sửa deadlock khi nhiều người nộp cùng lúc (S35).

### Sprint 5 — AI Gateway production, Explain, Diagnose, Summary, Metering & Quota

Phiên không có khoá AI/Langfuse thật – mọi kiểm chứng chạy với provider giả lập (MockProvider, `MockLanguageModelV4`).

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Tắt key Gemini → fallback theo `model_routes`, `fallback_used=true`; 5 lỗi → breaker mở, tự đóng sau 60 s | ĐẠT (mock) | Breaker theo provider, half-open, log cảnh báo |
| 2 | Eval `explain_mcq` ≥ 4/5 lưu `GET /admin/eval-runs`; kích hoạt prompt chưa eval → 409 | ĐẠT một phần | 409 `eval_required` ĐẠT; eval 179 câu chạy được nhưng với mock (`mock=true, passed=false`) – cần khoá thật + LLM giám khảo |
| 3 | Free: explain lần 11 → 429 còn 0; 00:00 giờ VN reset; `usage_counters` chốt đúng | ĐẠT | Đồng hồ giả lập; sửa lỗi chốt đêm mất số ngày hôm trước |
| 4 | Sinh 10 câu Part 5 "logistics" → 10 draft `source=ai`, có check, câu trùng bị gắn cờ | ĐẠT (mock) | Embedding mock không mang ngữ nghĩa – ngưỡng 0,92 cần đo với embedding thật |
| 5 | Dashboard chi phí AI khớp Langfuse ±1 % | CHƯA KIỂM CHỨNG | Cùng nguồn `cost_usd`; cần Langfuse thật |
| 6 | `api:diff`, `db:diff` xanh; không `console.log`; không PII trong trace | ĐẠT | Migration 0003; user_id băm |
| Web | Review → Explain SSE → 👍; chẩn đoán AI Pro; hạn mức + CTA | ĐẠT | E2E API thật 40/40, mock 42/42; sửa SSE thiếu header CORS (trình duyệt chặn) |

Chi phí ước tính ≈ 1,0 USD / 1.000 explain (Gemini 2.5 Flash, token ước lượng) – có thể 1,7–1,9 USD với đầu ra tiếng Việt dài và token "thinking"; cần đo thật. Sửa lỗi nghiêm trọng: adapter AI SDK 7 từ chối message `system` (adapter thật sẽ hỏng ngay khi có khoá).

### Sprint 6 — Tutor chat SSE, tra từ, ghi chú, PWA

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Review hỏi "Vì sao đáp án C sai?" → stream đúng câu, có trích dẫn; xin đáp án đề đang thi → 403 | ĐẠT (AI mock) | `e2e/tutor.spec.ts` mock + API thật; ma trận khoá Exam Mode 4 trạng thái × 13 endpoint |
| 2 | Prompt injection bị guard từ chối, `status=refused`, không gọi model chính | ĐẠT | Luật guard cục bộ + guard model; guard lỗi → chặn (fail-closed) |
| 3 | Tra "invoice" < 200 ms (cache); câu dài dịch AI, lần 2 cache hit | ĐẠT | Từ điển tự biên soạn 1.750 mục, phủ 98,5 % từ nội dung ngân hàng demo |
| 4 | Thêm 5 từ vào SRS từ passage; ghi chú hiện lại ở Review | ĐẠT | `e2e/dictionary.spec.ts`, `e2e/notes.spec.ts` |
| 5 | Cài PWA; tắt mạng → trang offline + đề đã xem; nhận push thử | ĐẠT một phần | Installable (Lighthouse 11.7), offline + đề đã xem ĐẠT trên bản production; push: Chrome headless không cấp subscription thật → kiểm bằng PushManager giả + CDP `deliverPushMessage`; push thật cần thiết bị |
| 6 | Lighthouse PWA installable, Performance ≥ 85, Accessibility ≥ 95 (`/toeic/dashboard`) | CHƯA (mobile) | Desktop: Perf 97, A11y 100; mobile: Perf 74–76 (TBT 1,2–1,6 s trên máy 2 vCPU dùng chung), A11y 100. Cần giảm JS client (giới hạn messages next-intl, dashboard RSC) – TODO T9 |
| 7 | `api:diff`, `db:diff` xanh | ĐẠT | Migration 0004 |

Phát hiện và sửa thêm: CMS production lỗi 500 khi tạo câu (schema `cms` thiếu cột mới vì production không push) → migration Payload ban đầu `apps/cms/migrations` + bước `payload migrate` trong runbook deploy.

### Sprint 7 — Billing: đơn hàng, 3 cổng thanh toán, subscription & entitlement gating

Phiên không có credential sandbox và không ra được mạng cổng: VNPay 2.1.0, MoMo AIO v2, ZaloPay v2 viết theo tài liệu chính thức, kiểm bằng vector chữ ký tính độc lập (openssl) + HTTP giả lập; luồng đầu-cuối chạy với `MockPaymentProvider` (trang thanh toán giả có nút paid/failed/cancelled/paid-drop).

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Mua Pro tháng qua VNPay/MoMo/ZaloPay sandbox → webhook → quyền < 5 s, credit tháng, ledger 2 dòng đúng `balance_after` | ĐẠT (mock + IPN tự ký) / CHƯA (sandbox thật) | E2E `checkout.spec.ts` mock + API thật; cần credential sandbox + tunnel https (`PAYMENT_CALLBACK_BASE_URL`) – runbook payments §2 |
| 2 | Gửi lại webhook 3 lần → 1 payment; sai chữ ký → 400 + audit | ĐẠT | Cả 3 webhook đồng thời (`Promise.all`) chỉ cấp 1 lần |
| 3 | Pending 31′ → expired; mất webhook → `payment.reconcile` cấp quyền | ĐẠT | `paid-drop` E2E |
| 4 | Free đề full lần 3/tháng → 429 đúng envelope; Pro không giới hạn | ĐẠT | Ma trận plan × feature qua `FeatureGateService` + `packages/config/entitlements.ts` |
| 5 | Huỷ subscription → giữ quyền tới hết kỳ → job hạ Free + thông báo | ĐẠT | Nhắc 7/3/1 ngày mỗi mốc một lần |
| 6 | Đối soát 20 giao dịch không lệch; báo cáo CSV | ĐẠT (giả lập) | Mẫu CSV sao kê tự định nghĩa – cần đối chiếu mẫu thật từng cổng |
| 7 | `api:diff`, `db:diff` xanh; không secret; ≥ 40 ca mới | ĐẠT | 66 ca mới |

### Sprint 8 — Hoá đơn điện tử, khuyến mãi, referral, thông báo đa kênh

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Mua gói → hoá đơn trong 60 s (sandbox nhà cung cấp), PDF tải được, email PDF; hoàn tiền → huỷ | ĐẠT (mock) / CHƯA (MISA thật) | ADR-0030 Proposed: MISA meInvoice mặc định. **Cần kế toán xác nhận** xử lý hoàn tiền (NĐ 123/2020, NĐ 70/2025 thường yêu cầu điều chỉnh/thay thế, không huỷ – S90) và thuế suất mặc định |
| 2 | `WELCOME20` 20 % user mới, lần 2 bị từ chối; trial 7 ngày một lần | ĐẠT | Không vượt `max_uses` khi đặt đồng thời |
| 3 | A giới thiệu B: joined → started → upgraded, thưởng đúng; B thứ 21/tháng không thưởng; cùng fingerprint không thưởng | ĐẠT (API) | Web gửi `X-Device-Fingerprint` – API đã được bổ sung header CORS ở Sprint 10 |
| 4 | Tắt email marketing → không nhận email tuần; push không gửi trong giờ yên lặng | ĐẠT | Giờ yên lặng theo giờ VN |
| 5 | Admin cấp 100 credit kèm lý do → ledger `admin_adjust`, audit có admin id | ĐẠT | E2E `admin-billing.spec.ts` |
| 6 | `api:diff`, `db:diff` xanh; dead-letter hoá đơn trong admin | ĐẠT | Trang admin billing 10 tab |

Web Sprint 7–8: bảng giá thật, checkout, kết quả thanh toán (polling + Socket.IO), lịch sử đơn/hoá đơn, sổ credit, huỷ gói, banner hết hạn, giới thiệu bạn bè + ảnh OG, chuông thông báo realtime, trang quản lý thông báo theo token, admin billing. Unit 200, E2E mock 86/86, API thật 81/82 (1 ca push chập chờn khi máy tải nặng).

### Sprint 9 — Diagnostic v1, lộ trình học (study plan), gamification

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Onboarding + chẩn đoán → plan 8 tuần, tuần cuối có full test, phút/tuần đúng cài đặt | ĐẠT (API) | Chẩn đoán thích ứng 61 câu dựng từ ngân hàng đề 01 (trùng đề full 01 – A131); PlanGenerator thuần, property test 5 × 500 ca |
| 2 | Drill từ task → task done, XP, streak; bỏ 3 ngày → expired, streak 0 (Pro đóng băng 1 ngày) | ĐẠT | Đồng hồ giả lập, theo múi giờ người học |
| 3 | Check-in "tuần này bận, chỉ 2 giờ" → đề xuất giảm tải hợp lệ, áp dụng, lịch sử; đề xuất sai bị từ chối | ĐẠT (AI mock) | Cần eval `plan_adjust_v1` với model thật |
| 4 | Nhắc học đúng 19:00 giờ người học; đã học → không nhắc | ĐẠT (giả lập) | Nhắc giữ chuỗi 20:00; push thật cần thiết bị |
| 5 | Huy hiệu "7 ngày liên tiếp" đúng ngày thứ 7 + in-app | ĐẠT | |
| 6 | `api:diff`, `db:diff` xanh; property test 500 ca | ĐẠT | Migration 0006, ADR-0031/0032 |
| Web | Onboarding 4 bước, plan kéo thả, Hôm nay, check-in, huy hiệu | ĐẠT | Unit 235; E2E S9 10/10 mock (desktop + mobile), 5/5 API thật; phát hiện `POST /submit` 500 khi truyền Date vào SQL thô (đã sửa ở API) |

### Sprint 10 — FSRS từ vựng, sổ lỗi, thống kê & dashboard, marketing & blog

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Thêm 20 từ → hôm nay 10 thẻ mới (Free); Again quay lại trong phiên; "Good → hôm sau"; mô phỏng 7 ngày khớp ts-fsrs | ĐẠT (có điều chỉnh) | FSRS-5 chuẩn: thẻ mới Good → 3 ngày (Again rồi Good → 1 ngày) – giữ thuật toán, đề xuất sửa tiêu chí (S120); 11 bộ TOEIC 600 từ |
| 2 | Sai 8 câu → 8 mục sổ lỗi, "làm lại 10 câu sai" đúng câu; đã hiểu → khỏi `review_errors` | ĐẠT (API) | Phân loại theo luật |
| 3 | Dashboard điểm, độ chính xác theo Part, percentile; `GET /me/stats` p95 < 300 ms (50 attempt) | ĐẠT (API) | Replica READ ONLY + cache 1 giờ |
| 4 | Blog Payload → web ≤ 5 phút (ISR + webhook), JSON-LD, OG, sitemap | ĐẠT (thành phần) | Web: ISR 300 s, `/api/revalidate` kiểm HMAC (đúng/sai/quá hạn → 200/401/401), sitemap + hreflang, JSON-LD, OG động; luồng đầu-cuối xuất bản từ admin CMS → webhook chưa thử tay |
| 5 | PostHog chỉ nhận sau đồng ý cookie; phễu 7 sự kiện | ĐẠT (sink giả) | Banner đồng ý; trước đồng ý không có request sự kiện (E2E); server phát 4 sự kiện còn lại; cần key PostHog thật |
| 6 | Lighthouse mobile landing ≥ 90/95/95/95; `api:diff`, `db:diff` | ĐẠT | Landing mobile Perf 96–100, A11y/BP/SEO 100 (trước tối ưu 79); dashboard mobile 75–77 (mục tiêu ≥ 85 – T9); web unit 281, E2E mock 58/58, API thật 55/57 (2 ca chập chờn) |

### Sprint 11 — Observability, hiệu năng, bảo mật, vận hành

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | Grafana 6 dashboard có dữ liệu; tắt Redis → alert Slack < 2′, link runbook; bật lại → resolve | ĐẠT một phần | Dashboard/alert as code, 71 biểu thức chạy trên dữ liệu :4000; diễn tập alert bằng Prometheus + Alertmanager thật (webhook giả thay Slack): kill Redis → cảnh báo 88 s, resolve 111 s. Stack compose Grafana/Loki/Tempo chưa chạy (không Docker) |
| 2 | k6 5.000 VU/30′ đạt ngưỡng; báo cáo trước/sau | CHƯA (staging) | Máy phiên ≈ 1.500 VU thời gian thực: p95 PUT /answers 50 ms, submit 116 ms, review 49 ms, lỗi 0 % (trước: timeout, 8,3 % lỗi) – `docs/perf/report-S11.md`; sửa deadlock pool (Critical) |
| 3 | Log không email/phone/token | ĐẠT | Test redaction + log trong lượt tải |
| 4 | ZAP baseline 0 high; 10 kịch bản pentest tay đã vá + test hồi quy; CSP không lỗi | ĐẠT | ZAP cục bộ 0 High/Medium/Low; vá XSS ghi chú (High), quota race, khoá đăng nhập, CSRF; web: CSP nonce + `strict-dynamic`, bản production 0 vi phạm CSP trên landing → exam → kết quả → review/giải thích, listening, checkout, blog, 17 trang app (`e2e/csp.spec.ts`); 3 bảng billing có `org_id` chưa bật RLS (Medium, S124) |
| 5 | Restore PITR về 10′ trước < 60′; runbook ghi thời gian thật | ĐẠT (cục bộ) | RTO kỹ thuật 3,2 s, RPO 0 trên PG cục bộ; quy trình có người ước 15–25′; Azure đo trên staging |
| 6 | Kill-switch `ff.ai.explain` → UI ẩn, API 503 i18n < 60 s | ĐẠT | Pub/sub tới các replica; web làm mới cờ 30 s + khi focus, 503 → notice + toast i18n và làm mới cờ ngay (`e2e/flags.spec.ts`, API thật); thêm kill-switch `ff.ai.diagnose` (A213) |
| 7 | lint/typecheck/test xanh, CI có security jobs, diff xanh | ĐẠT | 905 test (không tính web); gitleaks, audit high, Semgrep, Trivy, ZAP nightly, migration guard |

**Giao diện Sprint 11.** Cờ tính năng phía client (SSR + làm mới 30 s, `FeatureGate`), xử lý 429/503 (toast đếm ngược, `login_locked`), chính sách mật khẩu ≥ 12, telemetry Sentry Envelope tự viết (lỗi, phiên crash-free, Web Vitals, che PII, `traceparent`), message i18n theo trang (HTML dashboard 142 → 68 KB), ESLint `no-jsx-literal-text`, axe WCAG 2.1 AA luồng thi bằng bàn phím: 0 vi phạm serious/critical. Lighthouse dashboard mobile: trung vị **86** khi máy rảnh (trước 78–81), **82** khi máy chia tải với API/CMS (trước 73–76); CLS 0, A11y 100, BP 100 – đo lại trên staging (S141). Web unit 339, E2E mock 130 (12 skip chỉ chạy thật), E2E API thật 130 (12 skip).

### Sprint 12 — Beta kín, admin & vận hành, phân tích, GATE-2

Phiên không có người dùng/SMTP/PostHog/Sentry thật: cơ chế đã xây đủ, KPI chỉ có từ seed `beta-demo` (giả lập). Báo cáo GATE-2: `docs/gates/GATE-2-report.md` (kết luận **chưa đủ điều kiện**).

| # | Tiêu chí | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| 1 | 300 lời mời theo đợt; không mã → không vào app; tester nhận Pro trial + credit | ĐẠT (cơ chế) | Gate `ff.growth.beta_gate` (403 `beta_required`), mời theo lô 50/ngày, mã dùng một lần → trial 60 ngày + 2.000 credit; chưa gửi email thật |
| 2 | Góp ý kèm trace_id + ảnh; báo lỗi câu vào CMS; ticket trả lời từ admin, người dùng nhận email/in-app | ĐẠT | Content reports đồng bộ hai chiều API ↔ CMS; ticket SLA 24 giờ, credit bù; web: nút Góp ý (ảnh dán/chọn, trace_id gần nhất), Báo lỗi câu ở Xem lại/Practice, `/support` hội thoại 2 chiều; E2E API thật luồng tester đầy đủ |
| 3 | Admin khoá tài khoản → thu hồi phiên ≤ 60 s; impersonate chỉ đọc có audit; DLQ replay | ĐẠT | Integration test |
| 4 | `pnpm report:beta` đủ KPI, khớp PostHog/DB ±2 % | ĐẠT một phần | Chạy ra số từ dữ liệu giả lập (`docs/gates/beta-weekly-2026-W45.md`); đối chiếu PostHog cần key thật |
| 5 | 2 tuần beta: SLO, crash-free ≥ 99,5 %, không lỗi chặn học > 48 giờ; i18n 0 chuỗi cứng; a11y luồng thi | CHƯA (beta) / ĐẠT (i18n, a11y) | Cần beta thật cho SLO/crash-free; lint i18n `no-jsx-literal-text` xanh, axe luồng thi 0 serious/critical (giao diện S11) |
| 6 | GATE-2 report số liệu thật, đề xuất GĐ2, checklist; tag `v0.9.0-beta`; CI xanh | CHƯA | Báo cáo bản kỹ thuật đã có; tag sau khi CI GitHub xanh |

Bổ sung bảo mật: MFA TOTP step-up cho admin (RFC 6238), mật khẩu ≥ 12 ký tự + danh sách mật khẩu lộ, `InternalTokenGuard` hằng thời gian, OpenAPI đủ path params, override GHSA.

**Giao diện Sprint 12.** `/beta` (đổi mã `ALG-XXXX-XXXX`, xử lý 403 `beta_required` toàn cục), onboarding beta 5 câu + hướng dẫn 60 s, thẻ NPS ngày 7/14, góp ý, báo lỗi câu, trung tâm hỗ trợ, `/settings/security` (TOTP, mã khôi phục, step-up toàn cục cho `/admin/*`), `/admin` 8 mục (beta, góp ý, nội dung, hỗ trợ, người dùng, AI, hệ thống/DLQ, audit) có hộp xác nhận thao tác phá huỷ, `/legal/*` từ `/legal/policies` (nhãn bản nháp chờ luật sư), chân trang có tuyên bố không liên kết ETS, KPI sau mini một kỹ năng (S142). axe 0 serious/critical trên trang/hộp thoại S12 và 14 màn admin; không tràn ở 360 px. Giả định A216–A222; vấn đề API S144–S153.

### Backlog tính năng sau Sprint 12 (09/11/2026)

| Đầu mục | Nội dung chính | Tài liệu |
| --- | --- | --- |
| Đợt 2 – IELTS đủ 4 kỹ năng | Một lượt Exam Mode Listening → Reading (đồng hồ kỹ năng C3) → Writing Task 1 + 2 (một bước 60′) → Speaking Part 1–3 (bước C7, `kind = ielts_ws`); bước đầu bắt đầu khi kết thúc Reading hoặc hết giờ Reading, L/R khoá; nộp: L/R chấm ngay, mỗi Task/Part một bài chấm AI → band Writing (Task 2 × 2), Speaking (trung bình tiêu chí), band tổng = `scaled_score`; chỉ Exam Mode, quyền + credit + kill-switch như bài chấm lẻ; đánh số L/R riêng 1–40; xem lại L/R ngay khi nộp; đề `ielts-full-01`; kịch bản Listening dài thêm (S172) | ADR-0044, A331–A340, S199–S201 |
| Đợt 1 – tính năng lẻ (kế hoạch phần còn lại) | 1.1 Bộ từ của tôi (`POST /vocab/lists`, hạn mức Free/Pro, sửa rò bộ từ riêng); 1.2 bài học từng bước (`GET /lessons(/{id})` đúng spec ở module learning, `POST …/steps/{n}/complete`, bước check chấm ở server, `lesson.completed` → lộ trình + XP, Payload migration loại bước); 1.3 `GET/PUT /admin/plans` (giá/quyền/quota/credit, audit, `ConfigBus`); 1.4 Speaking ngẫu hứng (`POST /impromptu/draw`, 30 đề); 1.5 dàn ý Writing (migration 0015, prompt chấm); 1.6 S&W: chấm lại câu lỗi kỹ thuật, nghe câu hỏi TTS Q5–10, điểm 0–200 trong thống kê, cắt ghi âm theo thời gian nói; 1.7 đồng ý xử lý giọng nói (403 `consent_required`); 1.8 shadowing YouTube nhúng + phụ đề dán + dịch phụ đề (job, quota `video_translate`); 1.9 bus realtime Redis (worker → Socket.IO) | ADR-0043, A307–A330, S195–S198 |
| C7 – Đề TOEIC Speaking & Writing đầy đủ | Đề Speaking 11 câu (20 phút) và Writing 8 câu (60 phút) ở Exam Mode theo BƯỚC (`toeicSwPlan`/`toeicSwWindows` dùng chung web/server; Speaking đọc thông tin → chuẩn bị → tự ghi âm đúng thời gian nói, Writing Q1–5 chung 8 phút; chỉ đi tiếp – sự kiện `step_start`, 409 `section_locked` khi bước khoá); mở đề: chỉ Exam Mode, kill-switch chấm, quyền grade_*, đủ credit; nộp → bài chấm từng câu (`AttemptGradingService`, `learn.submissions.attempt_id`, credit theo câu) → hợp nhất qua sự kiện submission.graded → 0–200 + mức năng lực (ước tính; không ghi scaled_score L&R); kết quả theo dõi khi đang chấm; câu của đề không vào luyện lẻ; `image_description` không lộ qua GET /attempts; web runner + trang kết quả; 2 đề mẫu tự biên soạn (7 tranh SVG) | ADR-0042, A296–A306, S188–S194 |
| C5 + C6 – Speaking, shadowing, chép chính tả | `SpeechProvider` thêm STT (`transcribe`) + phát âm mức âm vị; `SpeechAnalysisService` (WAV 16 kHz, cắt ≤ 28 s, gộp điểm theo thời lượng); `SPEAKING_TASKS` (IELTS Part 1–3 cue card + chuẩn bị 60 s; TOEIC Q1–2/3–4/5–7/8–10/11) + `GET /programs/{p}/speaking-tasks`, `/speaking-tasks/{id}`; `POST /submissions` kind speaking (kill-switch `ff.grading.speaking`, Exam Mode, quyền `grade_speaking`, ghi âm đủ dài/đã tải/chưa dùng, credit, quota) → job `grade.speaking` (band Pronunciation do server đặt từ PA, credit cùng transaction, lỗi `no_speech`/`unsupported_audio`/`speech_failed` hoàn quota); shadowing bộ câu TTS (`catalog.videos.source = tts`, migration 0014), `POST /shadowing/score` + `/pronunciation/score` đồng bộ, điểm cao nhất mỗi câu; chép chính tả từ audio Listening đã phát hành (`GET /programs/{p}/dictation-items`, `POST /dictation/check`, `diffDictation` dùng chung web/server); web: `useRecorder`/`RecorderPanel` (đếm ngược chuẩn bị, giới hạn thời gian, nghe lại), `/[program]/speaking|shadowing|dictation`, kết quả Speaking trong `/submissions/[id]` (ghi âm URL ký 10 phút, điểm từng từ/âm vị, transcript); 9 đề + 3 bộ câu tự biên soạn | ADR-0041, A282–A295, S180–S187 |
| C4 – Writing chấm AI | Đề Writing theo nhiệm vụ (`WRITING_TASKS`: IELTS T1 Academic/GT, T2; TOEIC Q1–5/6–7/8; nội dung essay thêm mô tả ảnh, từ khoá, e-mail, gạch đầu dòng) + `GET /programs/{p}/writing-tasks`, `/writing-tasks/{id}`; `POST /submissions` (Idempotency-Key, kill-switch `ff.grading.writing`, Exam Mode 403, quyền `grade_writing`, số từ nhận chấm, credit, quota) → job `grade.writing` → `AiGateway` (credit trừ cùng transaction kết quả; lỗi → `failed`, không trừ, hoàn quota) → Socket.IO `submission.graded`; server tính lại band (trần too_short/off_topic, hạ confidence), định vị lỗi `(quote, occurrence)`; Upgrade your phrasing (gate `phrasing_fix`, bản sửa ẩn tới khi `fixed`/lần 3); redo + `previous_overall`; lịch sử `GET /me/submissions`; `expires_at` 90/365 ngày + purger xoá tài khoản; bộ sinh Zod giải `$ref` (S174); web `/[program]/writing`, trình soạn (đếm từ cùng quy tắc server, đồng hồ, nháp), `/submissions/[id]` (band 4 tiêu chí tên chính thức + giải nghĩa, bài tô lỗi, tự sửa, bài mẫu tô cụm); 8 đề mẫu tự biên soạn | ADR-0040, A268–A281, S174–S179 |
| B6 – nợ kỹ thuật S12 | 403 `mfa_required` kèm `details.enrolled` (S144); OpenAPI required + Zod admin (S145); NPS chỉ cho beta tester (S146); gửi mời theo lô/đã chọn (S147); link báo lỗi câu về trang xem lại (S148); gộp mẫu thông báo (S149); `/feedback` miễn beta gate (S150); seed superadmin (S151); 404 thật cho route sai dạng (S152); runbook SMTP (S153); tách `@allingo/schemas` thành ESM nhiều entry, `sideEffects:false` (S141) | A224–A233, S155–S157 |
| B7 – độ bền | Outbox giao theo từng consumer, lấy việc `FOR UPDATE SKIP LOCKED` + lease, retry backoff, dead-letter `ops.jobs_deadletter` + replay (S26, migration 0010) | ADR-0036 |
| B5 – Part 7 đa đoạn, CMS | `catalog.passage_parts` (S24), tab văn bản Part 7 (tablist WAI-ARIA), trình dựng bộ đề kéo thả theo blueprint trong CMS (A26, `test_sets.metadata` – S30), passage nhiều văn bản đồng bộ catalog (migration 0011, Payload `b5_passage_parts_blueprint`) | ADR-0037 |
| B2 – công cụ sản xuất nội dung | Kiểm tra tự động câu hỏi; lọc trùng pg_trgm + embedding; nhập Excel (dry-run → xác nhận, bộ đọc xlsx tự viết bằng `node:zlib`); AI soạn nháp cả đề theo blueprint (prompt `generate_item_set`, job `content.draft_test`); hàng chờ duyệt (lọc, duyệt hàng loạt, phân công, phím tắt) | ADR-0037, A234–A241, S158–S162 |
| C1 – khu học đa chương trình | Registry chương trình `@allingo/schemas/program`; `scoreByProgram()` (TOEIC giữ nguyên, IELTS band); `iam.users.active_program` (migration 0012); `GET /programs` có `status` (`available` khi cờ ra mắt bật và có đề phát hành); route `/[program]/…` giữ URL `/toeic/…`; trang "sắp ra mắt" + danh sách chờ; mã chương trình sai → 404 thật; bộ chọn chương trình ở khu học, Cài đặt, onboarding | ADR-0038, A242–A257 |
| C3 – IELTS Reading & Listening hoàn chỉnh | Band Listening / Reading Academic / Reading GT tách bảng (unit test mốc biên), overall chỉ khi đủ 4 kỹ năng; đánh số "Questions 1–40" theo mục (`numberMarks`, S167) + điều hướng theo số, tổng quan theo mục; đồng hồ theo kỹ năng + khoá section (409 `section_locked`), tự nộp; `exam_format ielts_cbt`: Listening liên tục theo part, đọc trước 30 s, xem lại 2 phút, nghe một lần ràng buộc cả ở server (S170); kết quả: thẻ band, đúng /40, theo dạng câu và passage/part; xem lại: transcript có mốc + `evidence_segments`; sổ lỗi/thống kê/chẩn đoán/lộ trình theo band; kiểm tra đề IELTS (`runTestSetChecks`) ở API + CMS (khung đề, Academic/GT, migration `c3_ielts_module`); S168 làm mới `/programs`; S169 eval 157 dòng IELTS; đề tự biên soạn `ielts-reading-academic-01`, `ielts-listening-01` (seed demo bật cờ IELTS, mock web cùng nội dung) | ADR-0039, A258–A267, S171–S173 |
| C2 – 14 dạng câu IELTS R/L | Matching headings/information/features/sentence endings; completion sentence/summary/note/table/flow-chart/form; short answer; diagram/plan/map labelling; summary word bank; TFNG/YNNG; MCQ chọn hai. Chuẩn hoá đáp án gõ + giới hạn số từ + chính tả Anh/Mỹ, chấm theo mục; renderer a11y; xem trước CMS (migration enum Payload `c2_ielts_question_types`); đề mẫu `ielts-question-types-demo` 18 câu; explain/tutor/check_question nhiều mục; sửa lộ đáp án `fill_blank` khi làm bài (S163) | ADR-0038, S163–S170 |

## 2. Đã làm

**Sprint 1.** `iam`: OAuth Google/Apple/Facebook tự triển khai bằng `jose` + JWKS (ADR-0022, không Better Auth), liên kết tài khoản cần mật khẩu/xác nhận (409 `link_required`), OTP email/SMS/Zalo (HMAC trong Redis, 5′, 5 lần sai khoá 30′, 3 yêu cầu/15′), thu hồi phiên tức thời, phát hiện tái sử dụng refresh, consents theo `POLICY_VERSION`, Turnstile, `DELETE /me` + job `iam.purge`, RBAC admin cấp vai trò. `packages/schemas`: đủ 12 dạng câu + `grade()` partial credit + JSON Schema. Web: đăng nhập mã email, nút Google, đồng ý điều khoản, trang Điều khoản/Chính sách. Infra: Dockerfile api/web/cms, Terraform phương án B (ADR-0023 Proposed), deploy-staging, runbooks.

**Sprint 2.** Catalog là nguồn sự thật vòng đời nội dung (ADR-0024): máy trạng thái dùng chung API/CMS, `content_reviews` (ai_check/review1/review2), nguyên tắc 4 mắt, phiên bản chờ duyệt, outbox `content.published/retired`; `/admin/questions*`, `/internal/content/*`; CMS đồng bộ mọi lần lưu, báo trùng khi import; tìm kiếm `SearchProvider` (Meilisearch → fallback PG), `search:reindex`; trang Luyện tập theo Part + từ khoá. Media (ADR-0025): presign + PUT trực tiếp, `media.process` (ffmpeg mp3/webp, waveform 200 điểm, thumbnail 320 px), driver `fs` dev/test, TTS có cache, `/uploads/presign`, migration 0002 (`media_assets.status/metadata`). PoC GATE-1: harness `eval/poc` + `docs/poc/GATE-1-report.md` (mock).

**Sprint 3.** Practice/drill hiện đáp án + giải thích ngay (exam không bao giờ), chẩn đoán theo quy tắc sau nộp (`diagnoseAttempt`), lọc review sai/đánh dấu/Part, lọc lịch sử trạng thái/khoảng ngày, sự kiện phiên mở rộng, tối ưu `saveAnswers` (≈ 2× thông lượng), đề **TOEIC Reading đầy đủ 01** (100 câu tự biên soạn, 19 nhóm đoạn văn, 75 phút) + 3 bộ luyện Part 5/6/7. Giao diện Exam Mode: thanh Part + lưới câu, Part 6–7 đoạn văn | câu hỏi kéo đổi tỉ lệ (mobile xếp dọc, thu gọn đoạn văn), chế độ tập trung, 3 cỡ chữ, cảnh báo 10′/5′/1′ (toast + `aria-live`), nháp IndexedDB (fallback bộ nhớ) đồng bộ khi có mạng, khôi phục câu đang xem; practice phản hồi ngay và khoá câu đã kiểm tra; kết quả có khối chẩn đoán (Part/kỹ năng yếu, gợi ý luyện → trang Luyện tập chọn sẵn); xem lại lọc Tất cả/Sai/Đánh dấu + Part, nút câu sai tiếp theo/trước. Sửa 2 lỗi phát hiện với dữ liệu thật: tiêu đề đề full tràn ngang mobile, màn kết quả hiện "+0 XP".

**Sprint 4.** Đề **TOEIC Listening đầy đủ 01** (100 câu tự biên soạn, 23 hội thoại/bài nói, 6 ảnh SVG tự vẽ, script nhiều giọng us/uk/au/ca) + 4 bộ luyện, đề **L&R 200 câu/120 phút**, 2 đề mini tự sinh; script `seed:media` sinh TTS theo segment + ghép ffmpeg + transcript có mốc thời gian. API: không lộ transcript khi làm bài, `GET /attempts/{id}/media` gia hạn URL, `timed_drill`, nguồn câu luyện (chưa làm → sai gần đây, giữ nhóm), sinh đề mini, `audio_plays`, ảnh SVG nội dung (chặn SVG chủ động), điểm L/R/Tổng + `by_skill`, thống kê câu cập nhật khi nộp. Web: chuỗi phát Exam Mode, player luyện tập, gia hạn URL, transcript Review, kết quả L/R/Tổng. CMS: trường `listen_policy`/`pause_ms`.

**Sprint 5.** AI Gateway mức sản xuất (timeout/retry jitter, circuit breaker, fallback, chi phí theo bảng giá, OTel + Langfuse – ADR-0026), `JobsService` chạy inline khi không có worker (ADR-0027), giải thích AI stream SSE + cache + đánh giá 👍/👎, chẩn đoán AI trên màn kết quả (Pro, 10 credit), metering/quota; CMS sinh câu hỏi bằng AI (draft `source = ai`); bộ eval explain 179 câu. Web: giải thích stream, phân tích AI (Free thấy thẻ khoá + CTA).

**Sprint 6.** Gia sư AI theo ngữ cảnh (threads SSE, ContextBuilder cắt ngân sách token, khoá Exam Mode – ADR-0028, guard trước model), tra từ < 200 ms + từ điển TOEIC Anh–Việt tự biên soạn 1.750 mục, SRS/ghi chú, Web Push. Web: panel gia sư, tra từ khi bôi đen, ghi chú.

**Sprint 7–8.** Thanh toán webhook-first VNPay/MoMo/ZaloPay + mock (ADR-0029), gating `FEATURE_GATES` dùng chung, credit ledger append-only, đối soát; hoá đơn điện tử MISA + mock (ADR-0030), khuyến mãi, referral, thông báo đa kênh. Web: bảng giá, checkout, đơn hàng/hoá đơn, giới thiệu bạn, admin billing.

**Sprint 9.** Chẩn đoán thích ứng, lộ trình đến ngày thi (`@allingo/planner`, ADR-0031/0032), task tự hoàn thành qua `attempt.graded`. Web: onboarding 4 bước, chẩn đoán, lộ trình tuần, Hôm nay.

**Sprint 10.** FSRS-5 + optimizer (ADR-0033), bộ từ TOEIC 600, sổ lỗi, stats/forecast; CMS marketing (pages/posts/redirects, revalidate ký HMAC). Web: ôn thẻ, sổ lỗi, dashboard/thống kê, landing/blog SEO, cookie consent.

**Sprint 11.** Quan sát (redaction PII, trace_id, metrics RED/BullMQ/DB, Sentry không SDK), rate limit + khoá đăng nhập, CSRF theo Origin, migration guard, độ phủ partition, stack quan sát as code + 18 alert có runbook, job bảo mật CI, pentest-1, diễn tập PITR, tối ưu tải (deadlock pool – Critical, N+1) – ADR-0034. Web: CSP nonce, cờ tính năng/kill-switch UI, 429/503, telemetry, i18n theo trang, axe.

**Sprint 12.** Beta gate + mời theo lô + Pro trial, khảo sát onboarding/NPS, góp ý, báo lỗi câu (đồng bộ CMS), ticket hỗ trợ SLA 24 giờ, admin (người dùng, nội dung, AI, hệ thống, DLQ, audit), MFA TOTP step-up, mật khẩu ≥ 12 + danh sách lộ, sự kiện analytics + `pnpm report:beta`, seed `beta-demo` giả lập (ADR-0035), báo cáo GATE-2 bản kỹ thuật. Web: xem mục giao diện Sprint 12 ở bảng nghiệm thu.

**Sửa lỗi quan trọng phát hiện trong phiên.** `QueueService.enqueue` luôn thất bại âm thầm vì jobId chứa `:` (BullMQ ≥ 5) → `jobIdFor()`; Postgres jsonb đổi thứ tự khoá làm so sánh nội dung sai → so sánh chuẩn hoá; `@allingo/db` dist nhúng kiểu cũ → luôn build lại sau khi sửa schema; SSE thiếu header CORS làm trình duyệt chặn explain/gia sư (S6); CMS production thiếu migration Payload (S6); deadlock pool kết nối dưới tải (S11); `POST /submit` 500 khi truyền Date vào SQL thô (S11); `seed:media` không dựng được context và thoát im lặng, `db:migrate` không đọc `.env`, compose dev thiếu bucket hoá đơn (phát hiện khi chạy thử cài máy mới). Sau Sprint 12: cài sạch (CI, Docker) không có `node_modules/.bin/esbuild` nên bản build thiếu service worker (PWA offline/push hỏng) → esbuild thành devDependency trực tiếp của web, `build-sw` dừng hẳn khi thiếu; E2E Web Push đỏ vì chromium headless shell luôn từ chối quyền thông báo → CI chạy Chromium đầy đủ; quét axe khi hộp thoại đang fade báo tương phản giả → chờ animation xong.

## 3. Số liệu kiểm thử (lần chạy cuối, 18/11/2026 – sau Đợt 6, máy Windows WSL2 + Docker Engine)

| Bộ | Kết quả |
| --- | --- |
| `pnpm install --frozen-lockfile` | lockfile khớp |
| `pnpm turbo run lint typecheck` | **31/31** task xanh (concurrency 1) |
| api (unit + integration Postgres/Redis thật) | **687/687** (90 tệp, 408 s, integration tuần tự). Đợt 6 thêm unit `d6-otp-providers` (eSMS/ZNS với server giả, chuẩn hoá số, dự phòng SMS, lỗi token), `d6-provider-check` (luật cấu hình, runner, mã thoát), `d6-search-ranking`, `d6-mobile-push` (lô 100, DeviceNotRegistered, chọn sender theo `EXPO_PUSH_MODE`), `d6-b2b-sales` (bậc chiết khấu, tổng tiền, MST, nội dung chuyển khoản) và integration `d6-provider-tokens` (token Zalo OA mã hoá, làm mới đồng thời một lần, reseed khi đổi bootstrap), `d6-search-ranking` (bộ truy vấn chuẩn – PG + Meilisearch thật), `d6-mobile-push` (đăng ký/huỷ token, đổi người dùng trên máy, gửi + xoá token hỏng, xoá tài khoản), `d6-b2b-sales` (báo giá → chấp thuận kèm MST → chuyển khoản → ghế + quyền học viên + hoá đơn, sai tiền/trùng mã, học viên 403, gia hạn, chạy bằng `allingo_app`). Sửa trong lượt: số mẫu thông báo (22) và policy RLS (9) trong test cũ, bộ lập lịch billing có job `b2b.quotes`; `c3-ielts-rl` chập chờn khi DB test dùng chung tích > 50 đề IELTS (id ngẫu nhiên) → đọc hết các trang theo `next_cursor` |
| web unit | 432 |
| schemas / db / cms | 751 / 101 (bảng 112) / 85 |
| scoring / planner / fsrs / api-client / i18n | 169 / 28 / 10 / 8 / 8 |
| mobile (Jest jest-expo) | 11 (Đợt 6 thêm `push.test.ts` 4 ca: quyền + token theo projectId EAS, không tự hỏi quyền khi mở app, API lỗi, đường dẫn thông báo → màn app) |
| **Tổng unit + integration** | **2.290** |
| Ngân sách JS theo route (`route-js.mjs --check`, build production) | 9/9 route trong ngân sách: dashboard 306,0 KB gzip (ngân sách 312), Hôm nay 308,2, làm bài 328,9, trang chủ 262,2 |
| E2E mock sau Đợt 6 (1 luồng, chromium + mobile) | 10 spec – `b2b-sales` (mới), `b2b`, `admin-billing`, `notifications`, `practice`, `dashboard`, `mfa`, `speaking`, `auth`, `checkout`: **50 pass, 4 skip, 0 đỏ** (12,7 phút) |
| Terraform | `infra/terraform/scripts/validate.sh` (Terraform 1.13 trong Docker): fmt + validate dev/staging/production đạt; `main.tf` giống hệt giữa các env |
| `ops:check` (dev) | chạy được với `.env` dev; phát hiện Redis dev `allkeys-lru` (S222 – đã sửa) |
| `github-protect.sh` (dry-run) | 1 lệnh branch protection (4 check bắt buộc), 4 environment, 6 deployment-branch-policy. Sửa trong lượt: dry-run in lặp `[dry-run]` trước mỗi tham số, không in policy nhánh |
| Sau Đợt 5 (lần chạy trước) | api 630, web 432, schemas 751, db 101, cms 85, scoring 169, mobile 7 – tổng 2.229; lint + typecheck 31/31; E2E `integrations`/`locales`/`voice-live` + 12 spec hồi quy (1 luồng) xanh |
| Sau Đợt 4 (lần chạy trước) | api 599, web 428, schemas 751, db 101, cms 85, scoring 169 – tổng 2.179; E2E `jlpt-hsk.spec.ts` 4/4 + spec liên quan 60 pass |
| Sau Đợt 3 (lần chạy trước) | api 594, web 425, schemas 732, db 101, cms 85, scoring 162 – tổng 2.145; E2E `b2b.spec.ts` 4/4 + spec liên quan 28 pass |
| Sau Đợt 2 (lần chạy trước) | api 591, web 421, schemas 728, db 101, cms 85, scoring 162 – tổng 2.134; E2E `ielts-full4.spec.ts` + spec liên quan chromium + mobile xanh |
| Sau Đợt 1 (lần chạy trước) | api 588, web 418, schemas 721, scoring 155 – tổng 2.114; E2E mock các luồng Đợt 1 chromium + mobile 72 ca (63 pass, 5 skip, 4 đỏ ở lượt chung → sửa i18n bảng giá + chạy lại riêng xanh) |
| Seed sau Đợt 1 | `db:seed --set core,demo` chạy lại được (idempotent): +30 đề ngẫu hứng (`impromptu-demo`), bài học Part 5 sáu bước, đồng ý giọng nói của tài khoản demo |
| Sau C7 (lần chạy trước) | api 564, web 413, schemas 715, scoring 155 – tổng 2.079 |
| E2E mock sau C7 | `toeic-sw.spec.ts` 4 ca (Writing 8 câu theo bước → kết quả 0–200; Speaking 11 câu tự ghi âm với đồng hồ rút gọn `mock.sw_fast`; Free bị chặn; axe + tràn ngang) chromium + mobile 8/8; spec liên quan (speaking, writing, guest-flow, exam-layout, listening, programs, ielts-full, practice, a11y, dashboard) chromium 34 pass / 1 skip / 1 đỏ khi chạy song song lúc máy quá tải (`speaking.spec` IELTS Part 2 – chạy lại riêng 2/2 xanh). Sửa trong lượt: runner Speaking gọi bắt đầu ghi âm lặp mỗi tick đồng hồ (ghi âm chỉ còn vài trăm ms) → giữ callback qua ref, ghi âm một lần |
| Seed demo sau C7 | `db:seed --set demo` thêm 2 đề `toeic-speaking-full-01`, `toeic-writing-full-01` (19 câu, kiểm cấu trúc đề full) |
| Sau C5 + C6 (lần chạy trước) | api 562, web 411, schemas 710, scoring 153 – tổng 2.068 |
| E2E mock sau C5 + C6 | `speaking.spec.ts` 6 ca (IELTS Part 2 ghi âm → band + phát âm, TOEIC Free → CTA, shadowing, chép chính tả, axe + tràn ngang + MISSING_MESSAGE, lối vào) chromium + mobile 12/12 – micro giả Chromium (`--use-fake-device-for-media-stream`); spec liên quan (writing, practice, flags, s12-pages, a11y, errors) chromium 18 pass / 2 skip. Chưa chạy: E2E toàn bộ, E2E API thật cho Speaking |
| Seed demo sau C5 + C6 | `db:seed --set demo` chạy lại được (idempotent): 9 đề Speaking, 3 bộ câu shadowing / 17 câu (`source = tts`) |
| Sau C4 (lần chạy trước) | api 550, web 409, schemas 704, scoring 151 – tổng 2.046; E2E `writing.spec.ts` chromium + mobile 6/6 |
| Sau C3 (lần chạy trước) | api 533, web 405, schemas 687, scoring 140 – tổng 1.997 |
| Sau C1 + C2 | api 514, web 382, schemas 657, cms 74, scoring 42 – tổng 1.816 |
| E2E mock cục bộ sau C3 (chromium: ielts-full, ielts-question-types, programs, listening, exam-layout) | 15/15 pass; luồng Web của C3 chạy thêm chromium + mobile các spec liên quan 18/18. Chưa chạy: E2E toàn bộ, E2E API thật cho `ielts-full.spec.ts` |
| E2E mock trên CI GitHub (commit `6739e72`, trước C1/C2) | 148 pass, 22 skip, 0 fail |
| E2E mock cục bộ mô phỏng CI sau C1/C2 | lượt toàn bộ 166 pass, 24 skip, 2 fail (onboarding, a11y admin – lỗi do C1, đã sửa); chạy lại chromium 91 pass / 5 skip, mobile các spec liên quan 14 pass / 3 skip |
| E2E API thật sau C1/C2 (programs, ielts-question-types, onboarding, content-tools, cms-builder) | chromium 16/16 pass; mobile 2 pass, 3 skip (test đổi cờ toàn cục chỉ chạy desktop) |
| E2E API thật toàn bộ (Sprint 12, 168 ca) | 147 pass, 21 skip có chủ đích, 0 fail – 38,8 phút |
| `db:diff` | 112 bảng, 264 index, 9 policy khớp spec (Đợt 6: 0019 `ops.provider_tokens`, 0020 `ops.mobile_push_tokens`, 0021 `billing.b2b_quotes` + RLS. Đợt 5: 0017 `iam.user_integrations`, 0018 `learn.voice_sessions`. Đợt 3: 0016 `iam.org_invites` + RLS 3 bảng billing + index B2B; Đợt 1: 0015 `learn.submissions.outline`) |
| `api:diff` | **273/273** operation đã triển khai, 0 lệch hợp đồng (Đợt 6: OpenAPI 1.1.0-d6 – 503 `otp_delivery_failed`, `/me/push-tokens` (+ `{tokenId}`), báo giá B2B của tổ chức (danh sách, chi tiết, chấp thuận, PDF), admin báo giá (lập, gửi, huỷ) + xác nhận chuyển khoản; 232 đường dẫn. Đợt 5: OpenAPI 1.1.0-d5 – Google Calendar GET/POST/DELETE + authorize + sync, `/ai/realtime/token` đầy đủ + `…/sessions/{id}/end`, `/me/voice-sessions`, `/webhooks/livekit`; 222 đường dẫn. Đợt 4: OpenAPI 1.1.0-d4 – mô tả `AttemptResult.scale` JLPT/HSK, `task_type` hsk_w_sentence/hsk_w_essay, `keywords` tối đa 5. Đợt 3: OpenAPI 1.1.0-d3 – tag B2B: tổ chức, thành viên, lời mời, lớp, giao bài, `/me/assignments`, báo cáo lớp JSON/CSV, chia credit, admin tổ chức + seat; chưa làm 3: Google Calendar (2), voice realtime token (1). Đợt 2: OpenAPI 1.1.0-d2 – `ToeicSwFormat.kind` ielts_ws + `after_skills`, `ToeicSwStep.skill`, `IeltsWsResult`, `AttemptResult.ielts_ws`. Đợt 1: OpenAPI 1.1.0-d1 – `POST /vocab/lists`, `GET /lessons(/{id})` đúng spec, `POST /lessons/{id}/steps/{n}/complete`, `GET/PUT /admin/plans`, `POST /impromptu/draw`, `POST /attempts/{id}/regrade`, `POST /videos`, `POST /videos/{id}/translate`; `Submission.outline`, `Stats.sw_history/sw_latest`, mã lỗi `consent_required`). |
| `i18n-scopes --check` | khớp |
| Cài máy mới (bản clone sạch) | install → build → migrate → seed core+demo → seed:media → API đăng nhập + 15 đề (A214) |

## 4. Cách chạy

```bash
pnpm i
cp .env.example .env                                   # mặc định AI/thanh toán/giọng nói giả lập
pnpm docker:up                                         # postgres, redis, meilisearch, minio (+ bucket media/recordings/invoices), mailpit
pnpm --filter './packages/*' --filter @allingo/db build
pnpm db:migrate
pnpm db:seed --set core,demo                           # + beta-demo: dữ liệu beta GIẢ LẬP cho report:beta (chặn production); demo có đề ielts-question-types-demo – IELTS hiện "sắp ra mắt" tới khi bật cờ ff.catalog.program.ielts
pnpm --filter @allingo/api seed:media                  # audio Listening + ảnh Part 1 (cần ffmpeg)
pnpm --filter @allingo/cms exec tsx scripts/seed-cms.ts
pnpm dev                                               # web :3000, api :4000 (/docs), cms :3001/admin, worker
pnpm lint && pnpm typecheck && pnpm test && pnpm db:diff && pnpm api:openapi && pnpm api:diff
E2E_REAL_API=1 E2E_CMS_URL=http://localhost:3001 pnpm --filter @allingo/web test:e2e
pnpm report:beta                                       # báo cáo beta tuần (Markdown)
# Đợt 5 – voice realtime thật: docker compose -f infra/docker/compose.dev.yml --profile voice up -d livekit
#   LIVEKIT_URL=ws://localhost:7880 LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=secret + GOOGLE_GENERATIVE_AI_API_KEY
pnpm --filter @allingo/api dev:voice-agent              # agent allingo-voice (LiveKit Agents + Gemini Live)
pnpm --filter @allingo/api voice:smoke                  # kiểm khói: nạp thư viện LiveKit + DI agent (không cần LiveKit)
pnpm --filter @allingo/mobile start                     # app Expo (EXPO_PUBLIC_API_URL=http://<ip>:4000/v1)
pnpm --filter @allingo/mobile export:check              # Metro đóng gói JS Android
k6 run tests/load/exam-day.js                          # trên staging (5.000 VU / 30 phút) – runbook load-test
pnpm ops:check                                         # Đợt 6: kiểm credential/kết nối nhà cung cấp + luật cấu hình (--json)
node apps/web/scripts/route-js.mjs --check             # ngân sách JS theo route (sau pnpm --filter @allingo/web build)
bash infra/terraform/scripts/validate.sh               # terraform fmt + validate dev/staging/production
infra/scripts/github-protect.sh <owner/repo> <reviewers>   # xem trước branch protection + environments (APPLY=1 để áp dụng – cần đồng ý)
```

Windows: chạy trong WSL2 (Ubuntu), mã nguồn đặt trong thư mục nhà của Ubuntu. Tài khoản demo mật khẩu `Allingo@2026`: `learner_free@`, `learner_pro@`, `teacher@`, `admin@`, `org_admin@allingo.dev`.

## 5. Việc còn lại

### 5a. Backlog tính năng – làm tiếp theo thứ tự (thu phí/thương mại hoá để sau cùng)

Theo kế hoạch đã duyệt (16/11/2026) – chi tiết từng gói trong danh mục `docs/FEATURE-STATUS.md` (cột "Cần có"); sau mỗi đợt dừng lại để chủ dự án duyệt.

| # | Đầu mục | Phạm vi |
| --- | --- | --- |
| ~~Đợt 5~~ | Tích hợp & nền tảng – **xong 18/11/2026** | Google Calendar, voice realtime (LiveKit + Gemini Live), giao diện ja/ko/th (bản nháp), app Expo MVP – còn lại xem (11) dưới |
| ~~Đợt 6~~ | Vận hành & phát hành – **phần trong repo xong 18/11/2026** | OTP SMS/Zalo thật + `ops:check` (T2), Terraform production + deploy canary (T3), ngân sách JS + Lighthouse CI (T9), xếp hạng tìm kiếm (T10), push app mobile, bán gói B2B (S204), chuẩn bị phát hành – còn lại cần đầu vào bên ngoài: mục 5b, (12) dưới |
| #25 | Chốt backlog | Đã làm (Đợt 6): kiểm thử tổng, `docs/HANDOFF.md` + `docs/FEATURE-STATUS.*`, `CHANGELOG.md`, runbook `release`, script `github-protect.sh`. Còn (cần đồng ý): push + PR các nhánh xếp chồng, sửa số liệu `CLAUDE.md`, bộ cài Windows cập nhật, E2E bắt buộc sau ≥ 3 lượt xanh liên tiếp, áp branch protection, tag `v0.9.0-beta` |

**Dọn nhỏ đã biết.** (1) Nhập Excel mới hỗ trợ `mcq_single`; đề Listening do AI soạn chưa có audio; ngưỡng lọc trùng embedding đang đặt theo mock; chưa đồng bộ ngược catalog → CMS (B2). (2) Trước khi bật model thật cho IELTS: chạy eval `explain_mcq_ielts_v1` (157 dòng, S169) với model thật. (3) C3: kịch bản `ielts-listening-01` ngắn hơn đề thật (S172 – Đợt 2); E2E API thật cho `ielts-full.spec.ts` chưa chạy (Listening exam bỏ qua khi API thật vì audio seed dài). (4) C4: giá TOEIC Writing theo câu cần chốt spec (S178); cấp lẻ entitlement làm mất quyền Free (S179); eval Writing với model thật chưa chạy (cần bài có band giáo viên – T5); E2E `writing.spec.ts` mới chạy mock. (5) C5/C6: chưa thử với Azure Speech thật (mock STT trả transcript cố định – A291; cần khoá mới + ghi âm thật + band giáo viên để hiệu chỉnh `paToIeltsBand`); E2E `speaking.spec.ts` mới chạy mock; shadowing đồng bộ cần đo p95 (S185); bài nói dài tốn 5–7 lượt REST (S186); JLPT/HSK Speaking chưa hỗ trợ (S184); giá TOEIC Speaking theo câu (S187). (6) C7: E2E `toeic-sw.spec.ts` chạy mock với đồng hồ rút gọn (`mock.sw_fast`) – đồng hồ thật và API thật chỉ kiểm ở integration test; mock chấm theo luật, không có bài chấm chi tiết. (8) Đợt 2: Speaking trong đề 4 kỹ năng là một ghi âm/Part, chưa phỏng vấn hỏi từng câu (S201); công thức gộp band W/S là ước tính chờ chốt chuyên môn (S199); tên `toeic_sw`/`ToeicSwFormat` dùng chung cho IELTS – đổi tên khi nâng major API (S200); kịch bản Listening ~21–23′ lời thoại (đề thật ~30′ gồm cả khoảng dừng); E2E `ielts-full4.spec.ts` chạy mock với đồng hồ rút gọn (`mock.sw_fast`) – đồng hồ thật và API thật kiểm ở integration test. (7) Đợt 1: bộ từ tự tạo chưa đổi tên/xoá/thêm bớt từ (S195); bước practice/drill/ai_grade của bài học tự báo xong, chưa chạy lượt luyện theo câu của bước (S196); `PUT /admin/plans` chưa tạo gói mới / huỷ giá hẹn (S197); chưa có màn biên tập duyệt video YouTube người dán vào thư viện chung (S198); `YOUTUBE_API_KEY` trống = metadata giả lập (tiêu đề người dán, độ dài theo mốc phụ đề cuối) – chưa thử YouTube Data API thật; văn bản đồng ý giọng nói vẫn là bản nháp chờ luật sư (T6). (9) Đợt 3: chưa có xoá khỏi lớp / chuyển lớp / sửa-xoá bài giao / giao cho nhóm (S202); quỹ credit tổ chức chỉ chia cho thành viên, chưa trừ thẳng khi chấm bài được giao (S203); seat cấp tay bởi admin Allingo (S204); báo cáo đọc DB chính, chưa có báo cáo cấp tổ chức (S205); `learner_free@allingo.dev` là học viên lớp demo nhưng không nhận quyền theo seat (A352); E2E `b2b.spec.ts` chạy mock – RLS/seat/quyền thật kiểm ở integration test `d3-b2b-*`. (10) Đợt 4: điểm JLPT/HSK quy đổi tuyến tính (S206); HSK 7–9 / HSK 3.0 chưa hỗ trợ (S207); JLPT 聴解 in lựa chọn ở mọi mondai (S208); chưa có bảng viết tay (S209); chỉ có đề JLPT N3 / HSK 3 (S210); eval HSK Writing là bộ kiểm khói (S211); Speaking JLPT/HSK vẫn chưa có (S184); E2E `jlpt-hsk.spec.ts` chạy mock (audio demo), luồng API thật kiểm ở integration `d4-*`. (11) Đợt 5: Calendar chưa thử với Google thật (giả lập trong process), xác minh OAuth của Google (S213); voice realtime chưa chạy với LiveKit + Gemini thật – E2E dùng phòng giả lập, agent chỉ kiểm khói nạp thư viện + DI (`pnpm --filter @allingo/api voice:smoke`), cần thử thủ công độ trễ/ngắt lời/chất lượng và đối chiếu chi phí thực (A374, S215); bản dịch ja/ko/th là nháp AI chờ người duyệt, email/push/in-app + CMS vẫn vi/en (S219); app mobile chưa có push (S216), cache đọc ngoại tuyến (S217), dạng câu khác mcq_single, chưa kiểm trên thiết bị (S218). (12) Đợt 6: OTP eSMS/ZNS chưa thử với tài khoản thật (A380/A381); job `opscheck` staging còn `continue-on-error` (S224); dashboard vẫn > 300 KB gzip – còn Zod ở client, ICU (S225); push Expo chưa đọc biên nhận, chưa thử máy thật, `extra.eas.projectId` trống (S226); B2B chưa đối soát sao kê tự động, PDF báo giá không dấu, hoàn tiền chưa thu hồi ghế (S227); Terraform mới `validate`, chưa `plan/apply` (S223). Đã xử lý ở Đợt 0–1: turbo race `@allingo/api-client`, `billing-s7` chập chờn, S171, S173, S176, S177, S180, S190–S194.

### 5b. Hạ tầng, credential, vận hành

| # | Việc | Khi nào |
| --- | --- | --- |
| T1 | CI GitHub 5 job; E2E vẫn `continue-on-error` (đã xanh đủ trên `6739e72`, `f0debf8`). Security – Semgrep theo chính sách `docs/security/semgrep-exclusions.md` (A223/S154). Đợt 6: ngân sách JS theo route trong job Integration, service Meilisearch, actionlint sạch; `infra/scripts/github-protect.sh` (4 check bắt buộc, linear history, environments staging/production). Tiếp: push, áp script, E2E bắt buộc, tag `v0.9.0-beta` (runbook `release`) | Khi được đồng ý push + CI xanh liên tiếp |
| T2 | Credential thật: OAuth Google/Apple/Facebook (+ Google Calendar – S213), VNPay/MoMo/ZaloPay sandbox, MISA, khoá AI (Gemini/Claude/OpenAI; Gemini Live cho voice), LiveKit (URL/key/secret + webhook), Azure Speech, PostHog, Sentry, SMTP/Zalo ZNS/eSMS, Expo/EAS + Apple Developer + Google Play (app). Đợt 6: OTP SMS/Zalo đã gọi API thật; danh sách biến + cách lấy từng credential ở `docs/runbooks/credentials.md`; kiểm bằng `pnpm ops:check` | Tuần 1–2 trước beta |
| T3 | Staging theo ADR-0023 (Terraform), Payload `migrate`, Meilisearch/MinIO/R2 thật; k6 5.000 VU/30′ (runbook `load-test`); SLO 2 tuần. Đợt 6: Terraform production + `deploy-production.yml` canary (ADR-0051) sẵn sàng, `validate` đạt – chưa `plan/apply` | Tuần 1–3 |
| T4 | Nội dung: ≥ 3.000 câu, ≥ 10 đề full, 30 mini, 60 drill (AI nháp + duyệt 2 lớp), rà ngẫu nhiên không sao chép | Tuần 1–6 |
| T5 | Eval AI thật (explain ≥ 4/5, guard recall ≥ 98 %), GATE-1 số liệu thật (Writing/Speaking có điểm giáo viên) | Tuần 2 / trước GĐ2 |
| T6 | Pháp lý: luật sư duyệt điều khoản/riêng tư/hoàn tiền/xử lý giọng nói; kế toán xác nhận huỷ/điều chỉnh hoá đơn khi hoàn tiền (S90) | Tuần 3–4 |
| T7 | Beta kín thật 300 người, 2 tuần; điền lại `GATE-2-report.md` bằng số thật | Tuần 5–6 |
| T8 | ~~Bật RLS 3 bảng billing có `org_id` (S124)~~ – xong ở Đợt 3 (ADR-0045); còn lại: API staging/production chạy bằng vai trò `allingo_app` | Lần triển khai đầu |
| T9 | Hiệu năng: tree-shake `@allingo/schemas` (S141, B6); Đợt 6: ngân sách JS theo route chặn ở CI, Lighthouse CI staging, tải lười hộp thoại. Còn: Zod khỏi client, precompile ICU, RSC dashboard, đo Lighthouse mobile trên staging (S225) | GĐ2 |
| T10 | ~~Xếp hạng tìm kiếm (S140)~~ – xong ở Đợt 6; còn `search:reindex` trên staging. Outbox retry + dead-letter (S26) đã xong ở B7 | Lần triển khai đầu |
| T11 | Staging/production chạy Payload migration `b5_passage_parts_blueprint`, `c2_ielts_question_types` (CMS dev đang push schema, enum C2 thêm tay – A256) và `pnpm db:seed --set core` để cập nhật prompt đã sửa ở C2. Đợt 6 kiểm: migration Payload cuối là `d1_lesson_step_types`, không có thay đổi CMS sau Đợt 1 | Lần triển khai đầu |
| T12 | Theo dõi GHSA bắc cầu đã override (hạn 30/11/2026, Renovate) | 30/11/2026 |

## 6. Rủi ro & lưu ý

- **Chưa có hạ tầng/credential thật**: Meilisearch, MinIO/R2, Azure Speech, OAuth, cổng thanh toán, MISA, AI thật, Terraform chưa chạy với môi trường thật — adapter đều có test với mock/fake; lần chạy thật đầu tiên có thể lộ lỗi cấu hình.
- **Số liệu beta trong báo cáo là giả lập** (`beta-demo`), chỉ để kiểm công cụ đo; không dùng để ra quyết định GATE-2.
- **Thang điểm 5–495 và band IELTS là ước tính** do Allingo tự xây dựng, không phải bảng ETS/IELTS chính thức — giao diện luôn ghi "ước tính".
- **E2E chưa chặn merge** (`continue-on-error`): lỗi giao diện có thể lọt nếu không xem kết quả job E2E.
- **DB dev cục bộ của phiên cloud có dữ liệu thử thừa** (khách E2E, waitlist, cache giải thích, câu nháp `toeic-ai-draft-*`) — máy mới seed lại từ đầu nên không bị ảnh hưởng.
- **Đề demo** tự biên soạn (`source = human`), tên riêng hư cấu, tên miền `.example`; trước khi bán cần biên tập viên rà soát.
- **ffmpeg bắt buộc** cho worker và `seed:media`; thiếu ffmpeg thì test media tự skip — CI đã cài.
- **`INTERNAL_API_TOKEN`, `AUTH_SECRET`, `MFA_ENCRYPTION_KEY`, `PAYLOAD_SECRET`**: đặt riêng trên staging/prod (Key Vault), không dùng giá trị dev.
- **Hoá đơn khi hoàn tiền**: đang huỷ hoá đơn; quy định thường yêu cầu điều chỉnh/thay thế — chờ kế toán (S90).
- **Voice realtime tốn chi phí theo phút** (Gemini Live + LiveKit): hạn mức Free 5 / Pro 60 phút là ước tính (A371/A374) – theo dõi `ai_tasks` (task `realtime_tutor`) và hoá đơn nhà cung cấp sau beta; tắt nhanh bằng `ff.ai.voice_realtime`.
- **Nhánh xếp chồng rất dài chưa push** (C4 → Đợt 6: 39 nhánh, 56 commit so với main): CI GitHub chưa kiểm phần này; nên push + mở PR sớm (runbook `release` §1) để lộ xung đột/khác biệt môi trường CI.
- **Chi phí production** (≈ 700–1.100 USD/tháng theo A386) chỉ phát sinh khi `terraform apply` – workflow production cần 2 lần duyệt; không chạy khi chưa có ngân sách + ADR-0023.
- **Chuyển khoản B2B xác nhận tay**: nhân viên đối chiếu sao kê rồi nhập mã giao dịch – sai số tiền bị chặn (`amount_mismatch`), trùng mã bị chặn (`reference_used`), nhưng chưa có đối soát tự động (S227).
- **Bản dịch ja/ko/th là nháp AI**: không bật cho người dùng thật trước khi người bản ngữ duyệt (`NEXT_PUBLIC_UI_LOCALES=vi,en`).
