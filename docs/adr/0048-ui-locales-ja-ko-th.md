# ADR-0048: Giao diện tiếng Nhật / Hàn / Thái – bản dịch nháp gộp fallback, noindex, công tắc bật/tắt

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-18
- **Nguồn:** Kế hoạch triển khai phần còn lại – Đợt 5; CLAUDE.md §3 (next-intl vi/en/ja/ko/th), §5.11 (fallback en rồi vi);
  FEATURE-STATUS #90

## Context
- Web chỉ có `vi.json`/`en.json` (3.999 khoá); `@allingo/i18n` khai báo `LOCALES = ['vi','en']`, Cài đặt hiển thị ja/ko/th "sắp có".
- Bản dịch do AI soạn chưa có người duyệt bản ngữ – không nên để máy tìm kiếm lập chỉ mục hay bật chắc chắn ở production.
- CMS (Payload), mẫu thông báo/email của API, cổng thanh toán chỉ có vi/en. Một số chỗ web gán cứng `locale === 'en' ? … : 'vi'`.
- `routing.ts` (code client) nhập từ `@allingo/i18n` – thêm 3 bộ thông điệp có thể kéo ~1 MB JSON vào bundle trình duyệt.

## Decision
1. **5 locale** `vi, en, ja, ko, th`; `ja/ko/th` là `DRAFT_LOCALES`. Thông điệp nháp được **gộp sâu** trên en rồi vi
   (`mergeMessages(vi, en, ja)`) → không bao giờ MISSING_MESSAGE; ba nhánh chỉ dành cho nhân viên (`admin`, `adminOps`,
   `contentTools` – `STAFF_ONLY_NAMESPACES`) không dịch, dùng bản en.
2. **Entry riêng** `@allingo/i18n/locales` (hằng số, `INTL_LOCALE`, `isDraftLocale`, `viOrEn` – không JSON) cho code client;
   `sideEffects: false`.
3. **Công tắc** `NEXT_PUBLIC_UI_LOCALES` (vd `vi,en`, inline lúc build) giới hạn locale của routing – tắt bản nháp ở production
   cho tới khi duyệt xong; trống → cả 5. Ngôn ngữ mặc định luôn bật.
4. **SEO**: trang marketing ở locale nháp `robots: noindex, follow`; sitemap + hreflang giữ vi/en (`SITE_LOCALES`); OG locale theo
   ngôn ngữ.
5. **Nội dung chỉ có vi/en** (CMS, cổng thanh toán, mẫu thông báo server): locale khác dùng **en** (`viOrEn`); webhook revalidate
   khi bản en đổi làm mới cả `/ja|ko|th…`; bài blog hiển thị ghi chú "đang xem bản ngôn ngữ khác". Định dạng số/tiền/ngày theo
   `INTL_LOCALE` (vi-VN, en-GB, ja-JP, ko-KR, th-TH; VND ở en giữ en-US như trước).
6. **Font**: không tải web font – `html:lang(ja|ko|th)` đổi `--font-sans` sang font hệ thống có đủ chữ (Hiragino/Yu Gothic/Noto
   Sans JP, Apple SD Gothic Neo/Malgun Gothic/Noto Sans KR, Thonburi/Leelawadee/Noto Sans Thai); Thái tăng line-height.
7. **Quy trình dịch**: chia theo nhánh thông điệp, AI dịch từ en (đối chiếu vi), kiểm cấu trúc bằng parser ICU của formatjs (biến,
   kiểu biến, nhánh plural/select, thẻ) trước khi gộp; test `packages/i18n/test/coverage.test.ts` giữ độ phủ + biến/nhánh.

## Alternatives considered
- Chỉ fallback ở runtime (`getMessageFallback`) – vẫn sinh lỗi MISSING_MESSAGE và hiển thị khoá khi thiếu; tải web font CJK/Thái –
  tăng LCP đáng kể; dịch cả trang quản trị – nhân viên dùng vi/en, tốn công duyệt.

## Consequences
- Trước khi bật cho người dùng thật cần người duyệt bản ngữ 3 ngôn ngữ (đặc biệt thuật ngữ thi cử, giọng văn, văn bản pháp lý
  nháp); khi duyệt xong bỏ locale khỏi `DRAFT_LOCALES` để mở lập chỉ mục + hreflang.
- Email/push/in-app do server dựng vẫn tiếng Anh cho người dùng ja/ko/th (mẫu vi/en); giải thích AI theo `explain_locale` riêng.
- Gói thông điệp server tăng ~750 KB (chỉ phía server; client nhận nhánh theo trang như trước).
