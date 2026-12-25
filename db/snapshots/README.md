# Bản chụp database dev

Bản sao database trên máy dev, kèm dữ liệu dùng thử (lượt làm đề, bài nộp, kết quả chấm, ghi âm).
Chỉ chứa tài khoản demo `@allingo.dev`; ghi âm là âm thanh do script kiểm thử tạo, không phải giọng người dùng.

> Repo này **công khai**. Không xuất database có người dùng thật vào đây (CLAUDE.md §9). `export.sh` tự dừng nếu
> thấy tài khoản không phải `@allingo.dev`.

Thường không cần bản chụp: `pnpm db:migrate && pnpm db:seed --set core,demo` đã dựng đủ cấu trúc và nội dung học.
Bản chụp chỉ thêm dữ liệu phát sinh khi dùng thử.

| Tệp trong `<ngày>/` | Nội dung |
| --- | --- |
| `allingo.sql.gz` | `pg_dump` cả 6 schema nghiệp vụ, `cms` và `drizzle` |
| `recordings.tar.gz` | Tệp ghi âm, giải nén vào `apps/api/.storage` |
| `SHA256SUMS` | Mã kiểm tra, `restore.sh` tự đối chiếu |

**Không có trong bản chụp:** phiên đăng nhập (`iam.sessions`), bộ nhớ đệm giọng đọc (`ai.tts_cache`), âm thanh TTS và
hoá đơn PDF trong `.storage`. Âm thanh tạo lại bằng `pnpm --filter @allingo/api seed:media` (cần khoá Azure Speech).

```bash
pnpm docker:up                                        # PostgreSQL phải đang chạy
bash db/snapshots/restore.sh db/snapshots/2026-12-25  # vào database "allingo" còn trống
bash db/snapshots/export.sh                           # tạo bản chụp mới theo ngày hôm nay
```

`restore.sh` không ghi đè: database đích đã có bảng thì dừng.
