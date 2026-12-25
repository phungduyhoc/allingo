# Bộ sinh danh mục chức năng

Nguồn dữ liệu duy nhất của `docs/FEATURE-STATUS.md` và `docs/FEATURE-STATUS.xlsx`.

- Sửa trạng thái / ghi chú trong `features_data.py` (`DONE` = Đã làm xong, `TODO` = Chưa làm; mục `TODO` bắt buộc có ghi chú "Cần có: …").
- Sinh lại (Python ≥ 3.10 + `openpyxl`): `python docs/tools/feature-status/build_features.py docs`.
- Excel dùng công thức `COUNTIFS` (sheet "Tổng hợp"), đặt tự tính khi mở; cột Trạng thái có danh sách chọn.
- Cập nhật cuối mỗi đợt triển khai (kế hoạch đã duyệt) cùng HANDOFF.
