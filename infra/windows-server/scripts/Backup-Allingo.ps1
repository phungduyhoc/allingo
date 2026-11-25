#Requires -Version 5.1
<#
.SYNOPSIS
  Sao lưu Allingo ngay (ADR-0057): backup.sh trong WSL (pg_dump + đếm dòng, wal-g base backup khi bật, restic ra B2/R2 hoặc kho
  cục bộ state/restic-local) – cùng việc timer systemd allingo-backup chạy lúc 02:30 hằng đêm.
.DESCRIPTION
  -Quick: chỉ pg_dump (-Fc) vào backups/pg/manual-*.dump (vài giây – vài phút).
  -CopyTo <thư mục Windows>: chép bản dump mới nhất ra Windows (vd ổ USB/ổ mạng) – thư mục nên có ACL riêng.
  -Drill: chạy restore.sh --drill (khôi phục vào volume tạm, so số dòng từng bảng) sau khi sao lưu.
.EXAMPLE
  .\Backup-Allingo.ps1            # đầy đủ
  .\Backup-Allingo.ps1 -Quick -CopyTo E:\AllingoDumps
#>
[CmdletBinding()]
param([string]$InstallRoot, [switch]$Quick, [string]$CopyTo, [switch]$Drill, [switch]$TestMode)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$settings = Read-AllingoSetting -InstallRoot $InstallRoot -TestMode:$TestMode
$log = Start-AllingoLog -Settings $settings -Name 'backup'
Enter-AllingoMaintenance -Settings $settings -Reason 'Backup-Allingo'
try {
[void](Start-AllingoKeepalive -Settings $settings)
if (-not (Wait-AllingoDocker -Settings $settings -TimeoutSec 120)) { throw 'Docker trong WSL không trả lời' }
$kit = ConvertTo-BashLiteral $settings.KitDir
if ($Quick) {
    $sh = @'
set -euo pipefail
. scripts/lib.sh
prepare_backup_dirs
f="manual-$(date +%Y%m%d-%H%M%S).dump"
u="$(env_get "$ENV_DIR/postgres.env" POSTGRES_USER allingo_admin)"; d="$(env_get "$ENV_DIR/postgres.env" POSTGRES_DB allingo)"
dc exec -T -u postgres postgres pg_dump -U "$u" -d "$d" -Fc -f "/backups/pg/$f"
echo "Đã dump backups/pg/$f"
'@
    [void](Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ("cd $kit`n" + $sh) -Stream -TimeoutSec 3600 -Description 'pg_dump')
} else {
    [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/backup.sh' -TimeoutSec 14400 -Description 'backup.sh')
}
if ($Drill) { [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/restore.sh' -Arguments @('--drill') -TimeoutSec 7200 -Description 'restore.sh --drill') }
if ($CopyTo) {
    if (-not (Test-Path -LiteralPath $CopyTo)) { New-Item -ItemType Directory -Path $CopyTo -Force | Out-Null }
    $r = Invoke-AllingoWsl -Settings $settings -Script ("cd $kit && ls -1t backups/pg/*.dump 2>/dev/null | head -n 1") -AllowFail -TimeoutSec 60
    $latest = $r.Output | Select-Object -First 1
    if (-not $latest) { throw 'Không có bản dump nào trong backups/pg' }
    $out = Join-Path $CopyTo ([IO.Path]::GetFileName($latest))
    [void](Invoke-AllingoWsl -Settings $settings -Script 'cat "$1"' -Arguments @("$($settings.KitDir)/$latest") -OutFile $out -TimeoutSec 3600 -Description 'chép dump')
    Write-AllingoLog ("Đã chép {0} → {1} ({2:N1} MB)" -f $latest, $out, ((Get-Item -LiteralPath $out).Length / 1MB)) -Level Ok
}
Write-AllingoLog "Xong. Log: $log" -Level Ok
} finally {
    Exit-AllingoMaintenance -Settings $settings
}
