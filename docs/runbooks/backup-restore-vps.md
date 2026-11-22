# Runbook: sao lưu & khôi phục trên VPS (ADR-0056)

Áp dụng cho production một VPS (`infra/vps`). Bản Azure (PITR managed) giữ ở [restore.md](./restore.md). Lệnh chạy trong
`/opt/allingo/infra/vps` bằng người dùng `deploy`.

## 1. Chính sách

| Dữ liệu | Cách | Tần suất | Giữ | Nơi |
| --- | --- | --- | --- | --- |
| PostgreSQL (toàn bộ) | `pg_dump -Fc` + tệp đếm dòng cùng snapshot | 02:30 hằng ngày | 3 ngày trên VPS; restic 7 ngày/4 tuần/6 tháng | `backups/pg` → B2/R2 |
| PostgreSQL (PITR) | wal-g: base backup hằng ngày + đẩy WAL liên tục (≤ 5 phút) | liên tục | 7 base backup (`WALG_RETAIN_FULL`) | B2/R2 `walg/` (mã hoá libsodium) |
| Object storage Garage (ghi âm, media, hoá đơn) | snapshot metadata + thư mục data | hằng ngày | như restic | B2/R2 `restic/` |
| Media CMS, chứng chỉ Caddy, Valkey (RDB/AOF), `env/` | tệp | hằng ngày | như restic | B2/R2 `restic/` (mã hoá) |
| Meilisearch | **không** sao lưu – dựng lại bằng `scripts/dc.sh run --rm tools search-reindex` | – | – | – |

**RPO**: ≤ 5 phút khi bật wal-g; 24 giờ nếu chỉ có dump. **RTO**: 30–60 phút khôi phục trên cùng VPS; 2–4 giờ khi phải dựng
VPS mới (§6). Diễn tập `restore.sh --drill` **mỗi tháng** (ghi kết quả vào `state/history.log` – script tự ghi) và diễn tập dựng
máy mới **mỗi quý**.

Mọi bản sao lưu ngoài máy đều **mã hoá phía VPS** (restic: `RESTIC_PASSWORD`; wal-g: `WALG_LIBSODIUM_KEY`). Hai khoá này nằm
trong `env/backup.env` và `env/.secrets` → **phải có bản sao ngoài VPS** (trình quản lý mật khẩu của chủ dự án). Mất VPS + mất
khoá = mất dữ liệu.

## 2. Tạo kho sao lưu (chọn một)

**Backblaze B2**
1. backblaze.com → B2 Cloud Storage → **Create a Bucket**: tên `allingo-backup-<chuỗi ngẫu nhiên>`, *Private*, *Default
   Encryption* bật, *Object Lock* tắt (restic tự quản phiên bản). Ghi lại **Endpoint** (vd `s3.us-west-004.backblazeb2.com`).
2. **Application Keys → Add a New Application Key**: chỉ bucket vừa tạo, *Read and Write* → ghi keyID + applicationKey (chỉ hiện
   một lần).
3. `env/backup.env`:
   ```
   RESTIC_REPOSITORY=s3:https://s3.us-west-004.backblazeb2.com/allingo-backup-xxxx/restic
   AWS_ACCESS_KEY_ID=<keyID>
   AWS_SECRET_ACCESS_KEY=<applicationKey>
   AWS_DEFAULT_REGION=us-west-004
   WALG_S3_PREFIX=s3://allingo-backup-xxxx/walg
   AWS_ENDPOINT=https://s3.us-west-004.backblazeb2.com
   AWS_REGION=us-west-004
   ```

**Cloudflare R2**
1. Cloudflare → R2 → **Create bucket** `allingo-backup` (location: APAC). R2 → **Manage API tokens → Create API token**: *Object
   Read & Write*, chỉ bucket này → ghi Access Key ID, Secret Access Key, endpoint `https://<account-id>.r2.cloudflarestorage.com`.
2. `env/backup.env`:
   ```
   RESTIC_REPOSITORY=s3:https://<account-id>.r2.cloudflarestorage.com/allingo-backup/restic
   AWS_ACCESS_KEY_ID=<Access Key ID>
   AWS_SECRET_ACCESS_KEY=<Secret Access Key>
   AWS_DEFAULT_REGION=auto
   WALG_S3_PREFIX=s3://allingo-backup/walg
   AWS_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   AWS_REGION=auto
   ```

Email cảnh báo (cùng Gmail + App Password như `env/api.env`): `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM` (= địa chỉ Gmail),
`ALERT_SMTP_USER`, `ALERT_SMTP_PASS`.

Sau khi điền: `scripts/dc.sh up -d postgres` (nạp WALG_* cho archive_command – Postgres khởi động lại vài giây), rồi
`scripts/backup.sh` → phải in `Sao lưu xong … pg_dump (…), wal-g base backup, restic → s3:https://…/…`.

## 3. Kiểm tra hằng ngày / khi có cảnh báo

```bash
scripts/restore.sh --list                         # bản dump trên VPS + snapshot restic
tail -n 5 state/history.log                       # backup / drill / deploy gần nhất
journalctl -u allingo-backup --since yesterday    # log lần chạy hằng đêm
scripts/dc.sh exec postgres psql -X -U allingo_admin allingo -c 'SELECT archived_count, failed_count, last_archived_time, last_failed_time FROM pg_stat_archiver'
scripts/dc.sh exec -u postgres postgres bash -c 'PGHOST=/var/run/postgresql PGUSER=$POSTGRES_USER wal-g backup-list'
```

- **Đẩy WAL lỗi** (`failed_count` tăng, healthwatch email): kiểm khoá B2/R2 + mạng; WAL chưa đẩy được **dồn trong volume
  Postgres** → đĩa đầy → Postgres dừng. Khẩn cấp: sửa khoá rồi `scripts/dc.sh up -d postgres`; tạm thời có thể để trống
  `WALG_S3_PREFIX` và khởi động lại postgres (mất PITR, còn dump hằng đêm).
- **restic báo khoá kho** (`repository is already locked`): một lần chạy trước bị ngắt → `scripts/dc.sh run --rm restic unlock`.

## 4. Khôi phục trên cùng VPS

**Diễn tập (không đụng dữ liệu thật)** – mỗi tháng:

```bash
scripts/restore.sh --drill            # dump mới nhất từ restic → Postgres tạm (volume mới, --network none) → so số dòng từng bảng
scripts/restore.sh --drill --local    # dùng bản dump trên VPS (khi chưa cấu hình restic)
scripts/restore.sh --drill --files    # thêm: Garage (snapshot metadata + data) vào volume mới, so số object từng bucket
```

Kết quả đạt: `KHỚP: <N> bảng, <M> dòng`. Số đếm được chụp **cùng snapshot** với bản dump nên phải khớp tuyệt đối.

**Khôi phục database thật** (dữ liệu bị xoá/hỏng – mất dữ liệu sau thời điểm dump):

```bash
scripts/restore.sh --list
scripts/restore.sh --fetch --snapshot <id>       # chỉ khi bản dump cần dùng không còn trên VPS (giữ 3 ngày)
scripts/restore.sh --live-db latest --yes        # hoặc --live-db allingo-20261120T193000Z.dump --yes
```

Script dừng api/worker/web/cms → tạo lại database → nạp dump → cấp quyền `allingo_app` → bật lại. Sau đó: kiểm tra đăng nhập,
`scripts/dc.sh run --rm tools search-reindex`.

**Khôi phục Garage/media CMS/chứng chỉ** (ổ hỏng, xoá nhầm bucket): `scripts/restore.sh --live-files --yes` (snapshot restic mới
nhất; `--snapshot <id>` để chọn bản cũ). Metadata Garage lấy từ snapshot nhất quán gần nhất trong bản sao lưu.

## 5. Khôi phục theo thời điểm (PITR, wal-g) – làm tay

Dùng khi cần quay về đúng một thời điểm (vd ngay trước lệnh xoá nhầm lúc 14:05).

```bash
cd /opt/allingo/infra/vps
scripts/dc.sh stop web cms worker api
scripts/dc.sh stop postgres
# 1) Giữ volume cũ để có đường lùi
docker run --rm -v allingo_pgdata:/from -v allingo_pgdata_before_pitr:/to alpine sh -c 'cp -a /from/. /to/'
# 2) Lấy base backup gần nhất TRƯỚC thời điểm cần quay về vào thư mục dữ liệu trống
scripts/dc.sh run --rm --no-deps --entrypoint bash -u postgres postgres -c '
  rm -rf "$PGDATA" && mkdir -p "$PGDATA" && chmod 700 "$PGDATA" &&
  wal-g backup-fetch "$PGDATA" LATEST &&
  touch "$PGDATA/recovery.signal" &&
  printf "%s\n" "restore_command = '\''wal-g wal-fetch %f %p'\''" "recovery_target_time = '\''2026-11-20 07:04:00+00'\''" "recovery_target_action = '\''promote'\''" >> "$PGDATA/postgresql.auto.conf"'
# 3) Khởi động: Postgres phát lại WAL tới mốc rồi mở ghi (xem log tới dòng "database system is ready to accept connections")
scripts/dc.sh up -d postgres && scripts/dc.sh logs -f postgres
# 4) Xoá 3 dòng recovery_* khỏi postgresql.auto.conf, bật lại ứng dụng
scripts/dc.sh up -d api worker web cms
```

Giờ trong `recovery_target_time` là **UTC** (giờ VN − 7). Kiểm tra số liệu trước khi mở lại cho người dùng. Sau PITR chạy ngay
`scripts/backup.sh` (timeline mới).

## 6. Mất cả VPS / chuyển sang VPS khác (kể cả VPS đặt tại Việt Nam)

Dùng cho: Contabo hỏng máy, hoặc luật sư yêu cầu lưu dữ liệu trong nước (Nghị định 53/2022 – ADR-0056).

1. Thuê VPS mới Ubuntu 24.04 (≥ 8 GB RAM, ≥ 80 GB SSD) – Contabo, hoặc nhà cung cấp tại Việt Nam (Viettel IDC, VNPT, FPT
   Cloud, CMC Cloud…). Làm deploy-vps.md §2 (bootstrap-host) và §4 (chép bộ triển khai).
2. Chép **thư mục `env/` từ bản sao trong trình quản lý mật khẩu** vào `/opt/allingo/infra/vps/env/` (chmod 600). Không có bản sao →
   `scripts/gen-secrets.sh --domain <miền>` rồi điền `RESTIC_REPOSITORY`, `RESTIC_PASSWORD` (bản cũ!), `AWS_*` vào
   `env/backup.env`, và lấy lại `env/` từ restic:
   `scripts/dc.sh run --rm --no-deps -v /tmp/env-restore:/r restic restore latest --host allingo --target /r --include /src/env`
   → chép `/tmp/env-restore/src/env/*` vào `env/` (giữ nguyên AUTH_SECRET, khoá MFA… để người dùng không phải đăng nhập/đăng ký
   MFA lại).
3. Khởi tạo hạ tầng rỗng nhưng KHÔNG chạy garage-init/seed (metadata Garage và DB lấy từ bản sao lưu). Thứ tự:
   ```bash
   scripts/first-run.sh <tag> --to infra
   scripts/restore.sh --live-files --yes                 # Garage + media CMS + chứng chỉ Caddy
   scripts/restore.sh --fetch                            # bản dump mới nhất từ restic → backups/pg
   scripts/restore.sh --live-db latest --yes
   date -Iseconds > state/first_run_done
   scripts/deploy.sh <tag>                               # ops:check, payload migrate, app, kiểm tra
   scripts/dc.sh run --rm tools search-reindex
   ```
   Có wal-g: thay bước `--live-db` bằng §5 (PITR tới thời điểm gần nhất) để mất ≤ 5 phút dữ liệu.
4. Đổi bản ghi DNS `A` trong Cloudflare sang IP mới (TTL Auto – vài phút). Cập nhật secret `VPS_HOST`, `VPS_KNOWN_HOSTS` của GitHub.
5. Bật timer (`sudo scripts/install-systemd.sh`), chạy `scripts/backup.sh`, `scripts/restore.sh --drill`. VPS cũ (nếu còn):
   `scripts/dc.sh down` rồi huỷ dịch vụ **sau** khi máy mới chạy ổn ≥ 7 ngày.

Chuyển kho sao lưu về Việt Nam (nếu cần): tạo kho S3 tương thích ở nhà cung cấp trong nước, `restic copy` từ kho cũ sang (hoặc
bắt đầu chuỗi mới), đổi `RESTIC_REPOSITORY`/`WALG_S3_PREFIX`/`AWS_*`, chạy `scripts/backup.sh`.

## 7. Ghi chú kỹ thuật

- `postgres/bin/dump-with-counts.sh` mở một giao dịch REPEATABLE READ, `pg_export_snapshot()`, chạy `pg_dump --snapshot` và đếm
  dòng mọi bảng (schema iam, catalog, learn, ai, billing, ops, cms, drizzle) trong **cùng** giao dịch → tệp `.counts.tsv` đi kèm
  tệp `.dump`.
- Postgres tạm của diễn tập chạy `--network none`, `archive_mode=off` → không thể đẩy WAL lẫn vào kho thật.
- Garage: chỉ sao lưu `meta/snapshots/` (tạo bằng `garage meta snapshot` ngay trước restic + tự động mỗi 6 giờ) và tệp khoá/layout
  của nút; LMDB đang mở không được sao chép. Khôi phục = chép tệp `meta/snapshots/<mới nhất>/db.lmdb` thành `meta/db.lmdb/data.mdb` (restore.sh tự làm).
- Valkey (hàng đợi BullMQ): khôi phục không bắt buộc – job idempotent theo `jobId`; job định kỳ tự tạo lại.
