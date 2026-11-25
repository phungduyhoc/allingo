#Requires -Version 5.1
<#
.SYNOPSIS
  Quay Allingo về bản trước (hoặc một tag image cụ thể) – chỉ đổi image api/worker/web/cms, KHÔNG lùi migration (ADR-0056/0057).
.DESCRIPTION
  Gọi deploy.sh <tag> --rollback trong WSL (image cũ thường còn trên máy; thiếu thì kéo lại), kiểm khói qua Caddy, ghi
  state\deployed.json. Không có -Tag → bản trước ghi trong state\deployed.json (previous_tag) hoặc state/previous_tag của kit.
  Lỗi dữ liệu do migration → khôi phục DB (runbook backup-restore-vps §4), không phải rollback image.
.EXAMPLE
  .\Rollback-Allingo.ps1
  .\Rollback-Allingo.ps1 -Tag sha-0123abcd... -Version 1.0.0
#>
[CmdletBinding()]
param([string]$Tag, [string]$Version, [string]$InstallRoot, [switch]$TestMode)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$settings = Read-AllingoSetting -InstallRoot $InstallRoot -TestMode:$TestMode
$log = Start-AllingoLog -Settings $settings -Name 'rollback'
Enter-AllingoMaintenance -Settings $settings -Reason 'Rollback-Allingo'
try {
$state = Read-AllingoDeployState -Settings $settings
[void](Start-AllingoKeepalive -Settings $settings)
if (-not (Wait-AllingoDocker -Settings $settings -TimeoutSec 120)) { throw 'Docker trong WSL không trả lời' }
if (-not $Tag) {
    if ($state -and $state.previous_tag) { $Tag = $state.previous_tag; if (-not $Version) { $Version = $state.previous_version } }
    else {
        $p = Read-AllingoWslFile -Settings $settings -Path "$($settings.KitDir)/state/previous_tag"
        if ($p) { $Tag = $p.Trim() }
    }
}
if (-not $Tag) { throw 'Không biết bản trước – chỉ định -Tag <tag image> (xem state/history.log trong WSL hoặc state\history.log)' }
$current = if ($state) { $state.image_tag } else { '?' }
Write-AllingoLog "Rollback: $current → $Tag" -Level Step
$pullFlag = @('--no-pull')
$prefix = (Get-AllingoWslEnv -Settings $settings -File 'compose.env')['IMAGE_PREFIX']
$suffix = (Get-AllingoWslEnv -Settings $settings -File 'compose.env')['WEB_TAG_SUFFIX']
foreach ($svc in 'api', 'web', 'cms') {
    if (-not (Test-AllingoDockerImage -Settings $settings -Ref (Get-AllingoImageRef $prefix $Tag $svc $suffix))) { $pullFlag = @(); Write-AllingoLog "Thiếu image ${svc}:$Tag trên máy – sẽ kéo lại" -Level Warn }
}
$r = Invoke-AllingoKit -Settings $settings -Command 'scripts/deploy.sh' -Arguments (@($Tag, '--rollback') + $pullFlag) -TimeoutSec 3600 -AllowFail -Description 'deploy.sh --rollback'
if ($r.ExitCode -ne 0) {
    Write-AllingoEvent -Message "Rollback Allingo về $Tag lỗi (mã $($r.ExitCode))" -EntryType Error -EventId 3003 | Out-Null
    Write-AllingoLog "Rollback lỗi (mã $($r.ExitCode)) – xem log $log" -Level Error
    exit 1
}
if (-not $Version) { $Version = "tag-$Tag" }
Save-AllingoDeployState -Settings $settings -Version $Version -ImageTag $Tag -ImageSource 'rollback' -WebSuffix $suffix -Action 'rollback' -PreviousVersion $(if ($state) { $state.version } else { '' }) -PreviousTag $current
if ($settings.Domain) {
    $smoke = Test-AllingoSmoke -Settings $settings -Domain $settings.Domain
    Write-AllingoSummary -List $smoke.Results -Title "Rollback về $Tag"
    if (-not $smoke.Ok) { exit 1 }
}
Write-AllingoEvent -Message "Allingo đã rollback $current → $Tag" -EntryType Warning -EventId 2002 | Out-Null
Write-AllingoLog "Xong: $Tag đang chạy. Log: $log" -Level Ok
} finally {
    Exit-AllingoMaintenance -Settings $settings
}
