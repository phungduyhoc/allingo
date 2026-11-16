# ADR-0043: Bus realtime qua Redis pub/sub – sự kiện từ worker và mọi replica API tới Socket.IO

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-16
- **Nguồn:** Kế hoạch Đợt 1 (gói 1.9); SPEC-ISSUES S177 (realtime từ worker), S193 (hợp nhất điểm S&W khi job ở worker);
  CLAUDE.md §5.5 (tác vụ > 2 s là job, realtime qua Socket.IO); nối tiếp ADR-0010/0011 (job BullMQ, outbox)

## Context
- `RealtimeGateway.emitToUser()` phát thẳng tới `server.to('user:<id>')` – chỉ socket kết nối vào CHÍNH process đó nhận.
- Job chấm Writing/Speaking/S&W, lộ trình, thông báo chạy ở **worker** (`src/worker.ts`, không có Socket.IO server) → sự kiện
  `submission.graded`, `attempt.graded`, `plan.updated`… không tới client; web dựa vào polling dự phòng (2 → 5 → 15 s).
- Khi API chạy nhiều replica, sự kiện phát ở replica A không tới người dùng đang nối replica B.
- Cần: chỉ đẩy server → client theo room người dùng; không cần phát sự kiện client → server qua cụm, không cần room động khác.

## Decision
1. **Bus Redis pub/sub trong `RealtimeGateway`** (không thêm `@socket.io/redis-adapter`/`redis-emitter`): mọi `emitToUser` publish
   `{u, e, p}` lên kênh `<QUEUE_PREFIX>:rt:emit` (kết nối Redis sẵn có); mỗi process có Socket.IO server subscribe kênh và giao tới
   room `user:<u>` của process mình. Worker cũng nạp gateway (không có server) → chỉ publish.
2. **Không phát trùng**: khi subscriber của process đã sẵn sàng và Redis khoẻ → CHỈ publish (process tự nhận lại qua subscriber);
   Redis mất / chưa subscribe xong / publish lỗi → phát thẳng tới socket cục bộ như trước (suy giảm có chủ đích).
3. Tin hỏng (không phải JSON, thiếu `u`/`e`) bị bỏ qua có log cảnh báo; payload là dữ liệu sự kiện đã có (không thêm PII).
4. Web giữ polling dự phòng (mạng chập chờn, Redis mất) – realtime chỉ làm nhanh hơn, không phải nguồn sự thật.

## Consequences
- Kết quả chấm/lộ trình từ worker tới client ngay (đóng S177, S193); chạy nhiều replica API không mất sự kiện.
- Thêm 1 kết nối Redis subscriber mỗi process (API và worker) – cùng mô hình `ff:invalidate` (FeatureFlagService) và
  `cfg:invalidate` (ConfigBus, Đợt 1).
- Mỗi sự kiện đi qua Redis (độ trễ thêm ~1 ms trong cùng vùng); khối lượng nhỏ (sự kiện theo người dùng, không phát rộng).
- Nếu sau này cần room động/phát client → cụm, chuyển sang `@socket.io/redis-adapter` (ADR mới) – giao diện `emitToUser` giữ nguyên.

## Kiểm chứng
- `apps/api/test/integration/d1-realtime-bus.test.ts`: emitToUser → Redis → giao room đúng một lần; tin publish trực tiếp (như
  worker) tới client; tin hỏng bỏ qua.
