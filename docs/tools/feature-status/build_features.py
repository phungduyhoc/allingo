"""Sinh docs/FEATURE-STATUS.md và docs/FEATURE-STATUS.xlsx từ features_data.py."""
import collections
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

sys.path.insert(0, str(Path(__file__).parent))
from features_data import DONE, GROUPS, ROWS, TODO  # noqa: E402

out_dir = Path(sys.argv[1])
DATE = "16/11/2026"
BRANCH = "feat/shared-d1-realtime-bus"
BRANCH_NOTE = "sau Đợt 1"
group_name = dict(GROUPS)
label = {k: f"{k}. {v}" for k, v in GROUPS}

# ----------------------------------------------------------------------------- kiểm dữ liệu
assert all(r[0] in group_name for r in ROWS), "nhóm lạ"
assert all(r[3] in (DONE, TODO) for r in ROWS), "trạng thái lạ"
assert all(r[5].strip() for r in ROWS if r[3] == TODO), "mục chưa làm thiếu ghi chú"
counts = collections.OrderedDict((k, {DONE: 0, TODO: 0}) for k, _ in GROUPS)
for r in ROWS:
    counts[r[0]][r[3]] += 1
total_done = sum(c[DONE] for c in counts.values())
total_todo = sum(c[TODO] for c in counts.values())
print("rows", len(ROWS), "done", total_done, "todo", total_todo)

# ----------------------------------------------------------------------------- Markdown
esc = lambda s: s.replace("|", "\\|")
icon = {DONE: "✅ Đã làm xong", TODO: "⬜ Chưa làm"}
md = [
    "# Danh mục chức năng Allingo – trạng thái",
    "",
    f"Cập nhật {DATE}, theo mã trên nhánh `{BRANCH}` ({BRANCH_NOTE}). Bản Excel lọc được theo nhóm / trạng thái: [`FEATURE-STATUS.xlsx`](./FEATURE-STATUS.xlsx) (cùng dữ liệu).",
    "",
    "- **Đã làm xong**: có mã + kiểm thử trong repo. Cột ghi chú nêu điều kiện còn thiếu để chạy thật (credential, dữ liệu, kiểm chứng) nếu có.",
    "- **Chưa làm**: chưa có mã (hoặc mới có khung). Cột ghi chú nêu nội dung cần có để làm.",
    "- Nguồn: sprint S1–S12 và backlog B/C và Đợt 0–1 (`docs/HANDOFF.md`), ADR (`docs/adr/`), việc vận hành T1–T12 (HANDOFF §5b), vấn đề spec S… (`docs/SPEC-ISSUES.md`), 9 operation trong `docs/spec/allingo-openapi.yaml` chưa triển khai (`pnpm api:diff`: 229/238).",
    "",
    "## Tổng hợp",
    "",
    "| Nhóm | Đã làm xong | Chưa làm | Tổng |",
    "| --- | ---: | ---: | ---: |",
]
for k, c in counts.items():
    md.append(f"| {label[k]} | {c[DONE]} | {c[TODO]} | {c[DONE] + c[TODO]} |")
md.append(f"| **Tổng** | **{total_done}** | **{total_todo}** | **{len(ROWS)}** |")
md.append("")
n = 0
for k, name in GROUPS:
    md += [f"## {label[k]}", "", "| # | Chức năng | Phạm vi | Trạng thái | Nguồn | Ghi chú – việc cần làm / điều kiện chạy thật |", "| ---: | --- | --- | --- | --- | --- |"]
    for r in ROWS:
        if r[0] != k:
            continue
        n += 1
        md.append(f"| {n} | {esc(r[1])} | {esc(r[2])} | {icon[r[3]]} | {esc(r[4])} | {esc(r[5])} |")
    md.append("")
(out_dir / "FEATURE-STATUS.md").write_text("\n".join(md), encoding="utf-8")

# ----------------------------------------------------------------------------- Excel
FONT = "Arial"
thin = Side(style="thin", color="D0D5DD")
border = Border(left=thin, right=thin, top=thin, bottom=thin)
head_fill = PatternFill("solid", fgColor="1F3A5F")
head_font = Font(name=FONT, bold=True, color="FFFFFF", size=10)
body_font = Font(name=FONT, size=10)
wrap = Alignment(wrap_text=True, vertical="top")

wb = Workbook()
ws = wb.active
ws.title = "Danh mục"
headers = ["STT", "Nhóm", "Chức năng", "Phạm vi", "Trạng thái", "Nguồn / tài liệu", "Ghi chú – việc cần làm / điều kiện chạy thật"]
widths = [6, 30, 60, 22, 16, 30, 80]
ws.append(headers)
for i, w in enumerate(widths, start=1):
    ws.column_dimensions[get_column_letter(i)].width = w
for c in ws[1]:
    c.font, c.fill, c.alignment, c.border = head_font, head_fill, Alignment(wrap_text=True, vertical="center"), border
ws.row_dimensions[1].height = 30
n = 0
for k, _ in GROUPS:
    for r in ROWS:
        if r[0] != k:
            continue
        n += 1
        ws.append([n, label[k], r[1], r[2], r[3], r[4], r[5]])
last = ws.max_row
for row in ws.iter_rows(min_row=2, max_row=last):
    for c in row:
        c.font, c.alignment, c.border = body_font, wrap, border
    row[0].alignment = Alignment(horizontal="right", vertical="top")
ws.freeze_panes = "C2"
ws.auto_filter.ref = f"A1:G{last}"
status_range = f"E2:E{last}"
ws.conditional_formatting.add(status_range, CellIsRule(operator="equal", formula=[f'"{DONE}"'], fill=PatternFill("solid", fgColor="D9F2E3"), font=Font(name=FONT, size=10, color="0B6B3A", bold=True)))
ws.conditional_formatting.add(status_range, CellIsRule(operator="equal", formula=[f'"{TODO}"'], fill=PatternFill("solid", fgColor="FFF1CC"), font=Font(name=FONT, size=10, color="8A5A00", bold=True)))
dv = DataValidation(type="list", formula1=f'"{DONE},{TODO}"', allow_blank=False, showErrorMessage=True, errorTitle="Trạng thái", error=f"Chọn {DONE} hoặc {TODO}")
ws.add_data_validation(dv)
dv.add(status_range)
ws.sheet_view.zoomScale = 100

# Tổng hợp (công thức – tự cập nhật khi đổi trạng thái ở sheet Danh mục)
ts = wb.create_sheet("Tổng hợp", 0)
ts["A1"] = "Danh mục chức năng Allingo – tổng hợp trạng thái"
ts["A1"].font = Font(name=FONT, bold=True, size=14, color="1F3A5F")
ts["A2"] = f"Cập nhật {DATE} theo mã trên nhánh {BRANCH} ({BRANCH_NOTE}). Đổi trạng thái ở cột E của sheet \"Danh mục\" (danh sách chọn) – bảng dưới tự tính."
ts["A3"] = f"{DONE}: có mã + kiểm thử trong repo (ghi chú nêu điều kiện để chạy thật nếu còn thiếu). {TODO}: ghi chú nêu nội dung cần có để làm."
for cell in ("A2", "A3"):
    ts[cell].font = Font(name=FONT, size=10, italic=True, color="555555")
hdr = ["Nhóm", DONE, TODO, "Tổng", "Tỷ lệ xong"]
for i, h in enumerate(hdr, start=1):
    c = ts.cell(row=5, column=i, value=h)
    c.font, c.fill, c.alignment, c.border = head_font, head_fill, Alignment(horizontal="center", vertical="center", wrap_text=True), border
ref_g = f"'Danh mục'!$B$2:$B${last}"
ref_s = f"'Danh mục'!$E$2:$E${last}"
row = 6
for k, _ in GROUPS:
    ts.cell(row=row, column=1, value=label[k])
    ts.cell(row=row, column=2, value=f'=COUNTIFS({ref_g},$A{row},{ref_s},$B$5)')
    ts.cell(row=row, column=3, value=f'=COUNTIFS({ref_g},$A{row},{ref_s},$C$5)')
    ts.cell(row=row, column=4, value=f"=B{row}+C{row}")
    ts.cell(row=row, column=5, value=f"=IF(D{row}=0,0,B{row}/D{row})")
    row += 1
first, end = 6, row - 1
ts.cell(row=row, column=1, value="Tổng")
for col in (2, 3, 4):
    L = get_column_letter(col)
    ts.cell(row=row, column=col, value=f"=SUM({L}{first}:{L}{end})")
ts.cell(row=row, column=5, value=f"=IF(D{row}=0,0,B{row}/D{row})")
for r_ in range(first, row + 1):
    for col in range(1, 6):
        c = ts.cell(row=r_, column=col)
        c.font = Font(name=FONT, size=10, bold=(r_ == row))
        c.border = border
        c.alignment = Alignment(horizontal="left" if col == 1 else "right", vertical="center")
    ts.cell(row=r_, column=5).number_format = "0%"
ts.cell(row=row + 2, column=1, value="Nguồn: docs/HANDOFF.md (sprint S1–S12, backlog B/C, Đợt 0–1, việc T1–T12), docs/adr, docs/SPEC-ISSUES.md, docs/spec/allingo-openapi.yaml (9 operation chưa triển khai – pnpm api:diff 229/238).").font = Font(name=FONT, size=9, italic=True, color="777777")
for col, w in zip("ABCDE", (44, 14, 12, 10, 12)):
    ts.column_dimensions[col].width = w
ts.freeze_panes = "A6"
wb.calculation.fullCalcOnLoad = True
wb.save(out_dir / "FEATURE-STATUS.xlsx")
print("written", out_dir)
