#!/usr/bin/env bash
# =============================================================================
# Dựng bộ triển khai Windows Server (ADR-0057): dist/windows-server/Allingo-Deploy-<version>.zip (+ .zip.sha256)
#   infra/windows-server/build-kit.sh --version 1.0.0 [--ref HEAD | --worktree] [--git-tag v1.0.0] [--commit <sha>]
#       [--repository https://github.com/<chủ>/<repo>] [--image-prefix ghcr.io/<chủ>] [--image-tag sha-<commit>]
#       [--web-suffix -vps] [--web-domain <tên miền web -vps được build cho>] [--digests <tệp "api sha256:…" mỗi dòng>]
#       [--out dist/windows-server]
# Nội dung zip (gói nhỏ – image tải khi cài):
#   scripts/      Install-AllingoPrereqs.ps1, Deploy-AllingoFirst.ps1, Update-Allingo.ps1, script phụ, AllingoCommon.psm1,
#                 config.example.psd1 (UTF-8 CÓ BOM – Windows PowerShell 5.1)
#   kit/          infra/vps (trừ env/*.env, state/, backups/), infra/observability (rules + grafana), infra/windows-server
#                 (compose.windows.yml, Caddyfile.windows, linux/*.sh), docs/runbooks (Windows Server, VPS, sao lưu)
#   release.json  release.base.json (WSL/Ubuntu/Caddy/Docker ghim + SHA-256) + version, tag git, commit, image + digest
#   HUONG-DAN.md, CHECKSUMS.sha256
# Xác định (deterministic): danh sách tệp sắp xếp, thời gian tệp = thời gian commit, quyền cố định, nén deflate 9 → cùng đầu vào
# cùng SHA-256. --ref (mặc định HEAD): chỉ tệp đã commit; --worktree: thư mục làm việc (thử trước khi commit).
# =============================================================================
set -euo pipefail
version="" ref=HEAD worktree=0 git_tag="" commit="" repository="" prefix="" image_tag="" web_suffix=-vps web_domain="" digests="" out=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --version) version="${2:?}"; shift 2 ;;
    --ref) ref="${2:?}"; shift 2 ;;
    --worktree) worktree=1; shift ;;
    --git-tag) git_tag="${2:?}"; shift 2 ;;
    --commit) commit="${2:?}"; shift 2 ;;
    --repository) repository="${2:?}"; shift 2 ;;
    --image-prefix) prefix="${2:?}"; shift 2 ;;
    --image-tag) image_tag="${2:?}"; shift 2 ;;
    --web-suffix) web_suffix="${2-}"; shift 2 ;;
    --web-domain) web_domain="${2-}"; shift 2 ;;
    --digests) digests="${2:?}"; shift 2 ;;
    --out) out="${2:?}"; shift 2 ;;
    -h | --help) sed -n '2,19p' "$0"; exit 0 ;;
    *) echo "Tham số lạ: $1" >&2; exit 64 ;;
  esac
done
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || { echo "--version phải là SemVer (vd 1.0.0)" >&2; exit 64; }
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"
[ -n "$out" ] || out="$root/dist/windows-server"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
[ -n "$git_tag" ] || git_tag="v$version"
explicit_commit="$commit"
if [ -z "$commit" ]; then commit="$(git rev-parse "$([ "$worktree" = 1 ] && echo HEAD || echo "$ref")^{commit}")"; fi
# --worktree: nội dung không phải một commit → release.json không ghi git_commit (build-images.sh bỏ kiểm commit) trừ khi --commit
release_commit="$commit"
if [ "$worktree" = 1 ] && [ -z "$explicit_commit" ]; then release_commit=""; fi
commit_date="$(git log -1 --format=%cI "$commit")"
if [ -z "$repository" ]; then
  repository="$(git remote get-url origin 2>/dev/null || true)"
  repository="${repository%.git}"
  repository="$(printf '%s' "$repository" | sed -E 's#^git@github\.com:#https://github.com/#')"
fi
[[ $repository =~ ^https://github\.com/[^/]+/[^/]+$ ]] || { echo "Không xác định được --repository (https://github.com/<chủ>/<repo>)" >&2; exit 64; }
owner="$(printf '%s' "$repository" | cut -d/ -f4 | tr '[:upper:]' '[:lower:]')"
[ -n "$prefix" ] || prefix="ghcr.io/$owner"
[ -n "$image_tag" ] || image_tag="sha-$commit"

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
kit_paths=(infra/vps infra/observability/prometheus/rules infra/observability/grafana
  infra/windows-server/compose.windows.yml infra/windows-server/Caddyfile.windows infra/windows-server/linux
  docs/runbooks/deploy-windows-server.md docs/runbooks/deploy-vps.md docs/runbooks/backup-restore-vps.md)
script_paths=(infra/windows-server/scripts)
excl='^infra/vps/(env/[^/]*\.env$|env/\.secrets$|env/ghcr\.token$|state/|backups/)'

list_files() {
  if [ "$worktree" = 1 ]; then
    for p in "$@"; do
      if [ -d "$p" ]; then find "$p" -type f; elif [ -f "$p" ]; then printf '%s\n' "$p"; fi
    done
  else
    git ls-tree -r --name-only "$ref" -- "$@"
  fi | grep -Ev "$excl" | grep -Ev '/(node_modules|__pycache__)/' | LC_ALL=C sort -u
}
copy_file() { # <đường dẫn repo> <đích trong stage>
  mkdir -p "$(dirname "$2")"
  if [ "$worktree" = 1 ]; then cp "$1" "$2"; else git show "$ref:$1" >"$2"; fi
}

n=0
while IFS= read -r f; do
  copy_file "$f" "$stage/kit/$f"
  n=$((n + 1))
done < <(list_files "${kit_paths[@]}")
while IFS= read -r f; do
  case "$f" in *.ps1 | *.psm1 | *.psd1) ;; *) continue ;; esac
  copy_file "$f" "$stage/scripts/$(basename "$f")"
  n=$((n + 1))
done < <(list_files "${script_paths[@]}")
copy_file infra/windows-server/HUONG-DAN.md "$stage/HUONG-DAN.md"
copy_file infra/windows-server/release.base.json "$stage/release.base.json"
[ -f "$stage/kit/infra/vps/compose.prod.yml" ] || { echo "Thiếu infra/vps trong bộ (ref $ref)" >&2; exit 1; }
[ -f "$stage/scripts/Install-AllingoPrereqs.ps1" ] || { echo "Thiếu infra/windows-server/scripts (ref $ref – đã commit chưa? thử --worktree)" >&2; exit 1; }

# PowerShell 5.1 đọc tệp không BOM theo ANSI → bắt buộc UTF-8 có BOM; script bash phải đúng cú pháp
bad=0
for f in "$stage"/scripts/*; do
  if [ "$(head -c 3 "$f" | od -An -tx1 | tr -d ' \n')" != efbbbf ]; then echo "Thiếu BOM UTF-8: scripts/$(basename "$f")" >&2; bad=1; fi
done
while IFS= read -r f; do bash -n "$f" || { echo "Lỗi cú pháp bash: ${f#"$stage"/}" >&2; bad=1; }; done < <(find "$stage/kit" -name '*.sh' -type f)
[ "$bad" = 0 ] || exit 1

zip="$out/Allingo-Deploy-$version.zip"
python3 - "$stage" "$zip" "$version" "$git_tag" "$release_commit" "$commit_date" "$repository" "$prefix" "$image_tag" "$web_suffix" "$web_domain" "${digests:-}" <<'PY'
import hashlib, json, os, sys, zipfile, datetime
stage, zpath, version, git_tag, commit, commit_date, repo, prefix, tag, web_suffix, web_domain, digests_file = sys.argv[1:13]
digests = {}
if digests_file:
    for line in open(digests_file, encoding="utf-8"):
        parts = line.split()
        if len(parts) == 2 and parts[1].startswith("sha256:"):
            digests[parts[0]] = parts[1]
base_path = os.path.join(stage, "release.base.json")
base = json.load(open(base_path, encoding="utf-8"))
os.remove(base_path)
def img(svc, suffix=""):
    return {"ref": f"{prefix}/allingo-{svc}:{tag}{suffix}", "digest": digests.get(svc)}
release = {
    "schema_version": base["schema_version"],
    "product": base.get("product", "allingo"),
    "version": version,
    "git_tag": git_tag,
    "git_commit": commit or None,
    "repository": repo,
    "built_at": commit_date,
    "images": {
        "prefix": prefix,
        "tag": tag,
        "web_suffix": web_suffix,
        "web_domain": web_domain,
        "api": img("api"),
        "web": img("web", web_suffix),
        "cms": img("cms"),
        "tools": img("tools"),
    },
}
for k, v in base.items():
    if k not in release:
        release[k] = v
with open(os.path.join(stage, "release.json"), "w", encoding="utf-8", newline="\n") as fh:
    json.dump(release, fh, ensure_ascii=False, indent=2)
    fh.write("\n")
files = []
for d, _, names in os.walk(stage):
    for name in names:
        full = os.path.join(d, name)
        files.append(os.path.relpath(full, stage).replace(os.sep, "/"))
files.sort()
lines = []
for rel in files:
    h = hashlib.sha256(open(os.path.join(stage, rel), "rb").read()).hexdigest()
    lines.append(f"{h}  {rel}\n")
with open(os.path.join(stage, "CHECKSUMS.sha256"), "w", encoding="utf-8", newline="\n") as fh:
    fh.writelines(lines)
files = sorted(files + ["CHECKSUMS.sha256"])
dt = datetime.datetime.fromisoformat(commit_date.replace("Z", "+00:00")).astimezone(datetime.timezone.utc)
stamp = (max(dt.year, 1980), dt.month, dt.day, dt.hour, dt.minute, dt.second)
tmp = zpath + ".tmp"
with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for rel in files:
        info = zipfile.ZipInfo(rel, date_time=stamp)
        info.create_system = 3
        mode = 0o755 if rel.endswith(".sh") else 0o644
        info.external_attr = (0o100000 | mode) << 16
        info.compress_type = zipfile.ZIP_DEFLATED
        with open(os.path.join(stage, rel), "rb") as fh:
            z.writestr(info, fh.read(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
os.replace(tmp, zpath)
print(f"{len(files)} tệp")
PY
( cd "$out" && sha256sum "$(basename "$zip")" >"$(basename "$zip").sha256" )
size="$(stat -c %s "$zip")"
echo "Đã tạo $zip ($((size / 1024)) KB, $n tệp nguồn) – SHA-256 $(cut -d' ' -f1 "$zip.sha256")"
echo "release: version $version, tag git $git_tag, commit ${release_commit:-(worktree – không ghi)}, image $prefix/allingo-*:$image_tag (web $web_suffix${web_domain:+ cho $web_domain})"
