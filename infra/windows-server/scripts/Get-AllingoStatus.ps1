#Requires -Version 5.1
<#
.SYNOPSIS
  Trạng thái Allingo trên máy chủ (ADR-0057): WSL, keepalive, container, health, Caddy, tác vụ, dung lượng, sao lưu, phiên bản.
.EXAMPLE
  .\Get-AllingoStatus.ps1
  .\Get-AllingoStatus.ps1 -Json > status.json
#>
[CmdletBinding()]
param([string]$InstallRoot, [switch]$Json, [switch]$TestMode)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$settings = Read-AllingoSetting -InstallRoot $InstallRoot -TestMode:$TestMode
$results = New-AllingoResultList
$data = [ordered]@{ at = (Get-Date).ToString('o'); install_root = $settings.InstallRoot; distro = $settings.DistroName; domain = $settings.Domain }
function Add-Row([string]$Item, [string]$Status, [string]$Detail) {
    $results.Add([pscustomobject][ordered]@{ 'Hạng mục' = $Item; 'Trạng thái' = $Status; 'Chi tiết' = $Detail })
}

$state = Read-AllingoDeployState -Settings $settings
if ($state) { Add-Row -Item 'Phiên bản' -Status 'OK' -Detail ("{0} (tag {1}, {2} lúc {3})" -f $state.version, $state.image_tag, $state.action, $state.at); $data.version = $state.version; $data.image_tag = $state.image_tag }
else { Add-Row -Item 'Phiên bản' -Status 'CHƯA' -Detail 'chưa deploy' }

$wslVer = Get-AllingoWslVersion
Add-Row -Item 'WSL' -Status $(if ($wslVer) { 'OK' } else { 'LỖI' }) "bản $wslVer"
$st = Get-AllingoDistroState -Name $settings.DistroName
$data.distro_state = $st
Add-Row -Item "Distro $($settings.DistroName)" -Status $(if ($st -eq 'Running') { 'OK' } else { 'LỖI' }) $st
if ($st -eq 'Running') {
    $age = Get-AllingoKeepaliveAge -Settings $settings
    $data.keepalive_age_s = $age
    Add-Row -Item 'Keepalive' -Status $(if ($age -ge 0 -and $age -le 180) { 'OK' } else { 'LỖI' }) $(if ($age -ge 0) { "nhịp tim $age s trước" } else { 'không chạy' })
    $ip = Get-AllingoWslIp -Settings $settings
    $data.wsl_ip = $ip
    $caddyEnv = Import-AllingoCaddyEnvironment -Settings $settings
    $up = $caddyEnv['ALLINGO_UPSTREAM']
    Add-Row -Item 'IP WSL' -Status $(if ($ip -and $ip -eq $up) { 'OK' } else { 'CẢNH BÁO' }) ("$ip" + $(if ($ip -ne $up) { " (Caddy đang trỏ $up – watchdog sẽ sửa)" } else { '' }))
    $ps = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ('cd ' + (ConvertTo-BashLiteral $settings.KitDir) + ' && scripts/dc.sh ps --format "{{.Service}}\t{{.State}}\t{{.Health}}" 2>/dev/null') -AllowFail -TimeoutSec 60
    $svcs = @()
    foreach ($l in $ps.Output) {
        $p = $l -split "`t"
        if ($p.Count -ge 2) { $svcs += [pscustomobject]@{ service = $p[0]; state = $p[1]; health = $(if ($p.Count -ge 3) { $p[2] } else { '' }) } }
    }
    $data.containers = $svcs
    $bad = @($svcs | Where-Object { $_.state -ne 'running' -or $_.health -eq 'unhealthy' })
    Add-Row -Item 'Container' -Status $(if ($svcs.Count -ge 9 -and $bad.Count -eq 0) { 'OK' } else { 'LỖI' }) ("{0} chạy{1}" -f $svcs.Count, $(if ($bad.Count) { '; lỗi: ' + (($bad | ForEach-Object { "$($_.service)=$($_.state)/$($_.health)" }) -join ', ') } else { '' }))
    if ($ip) {
        $h = Invoke-AllingoHttp -Url "http://${ip}:$($settings.Ports.Api)/v1/health/ready" -TimeoutSec 10
        $ok = ($h.Code -eq 200 -and $h.Body -match '"db"\s*:\s*true' -and $h.Body -match '"redis"\s*:\s*true')
        Add-Row -Item 'API ready (WSL)' -Status $(if ($ok) { 'OK' } else { 'LỖI' }) -Detail "HTTP $($h.Code)"
    }
    $df = Invoke-AllingoWsl -Settings $settings -Script 'df -P / | awk "NR==2 {print \$5\" dùng, còn \"int(\$4/1048576)\" GB\"}"; cd /opt/allingo/infra/vps 2>/dev/null && { [ -s state/last_backup_ok ] && echo "backup $(( ($(date +%s) - $(cut -f1 state/last_backup_ok)) / 3600 ))" || echo "backup -1"; }' -AllowFail -TimeoutSec 60
    Add-Row -Item 'Đĩa trong WSL' -Status 'OK' -Detail ($df.Output | Select-Object -First 1)
    $b = ($df.Output | Where-Object { $_ -match '^backup ' } | Select-Object -First 1)
    if ($b -match '^backup (-?\d+)') {
        $hrs = [int]$Matches[1]
        $data.backup_age_h = $hrs
        Add-Row -Item 'Sao lưu gần nhất' -Status $(if ($hrs -ge 0 -and $hrs -lt 26) { 'OK' } else { 'CẢNH BÁO' }) $(if ($hrs -ge 0) { "$hrs giờ trước" } else { 'chưa có lần nào thành công' })
    }
}
$caddyUp = Test-AllingoCaddyRunning -Settings $settings
$svc = Get-Service -Name $settings.ServiceName -ErrorAction SilentlyContinue
$how = if ($svc) { "service $($svc.Status)" } else { "tác vụ $($settings.TaskCaddy)" }
Add-Row -Item 'Caddy cho Windows' -Status $(if ($caddyUp) { 'OK' } else { 'LỖI' }) $how
if ($settings.Domain -and $caddyUp) {
    $hp = if ($settings.HttpsPort -ne 443) { ':' + $settings.HttpsPort } else { '' }
    $c = Invoke-AllingoHttp -Url "https://api.$($settings.Domain)$hp/v1/health/live" -ResolveIp '127.0.0.1' -Insecure:$settings.TestMode -TimeoutSec 10
    Add-Row -Item 'API qua Caddy' -Status $(if ($c.Code -eq 200) { 'OK' } else { 'LỖI' }) -Detail "https://api.$($settings.Domain)$hp → $($c.Code)"
}
foreach ($tn in @($settings.TaskKeepalive, $settings.TaskWatchdog)) {
    $t = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
    if (-not $t) { Add-Row -Item "Tác vụ $tn" -Status 'LỖI' -Detail 'chưa đăng ký'; continue }
    $i = $t | Get-ScheduledTaskInfo
    Add-Row -Item "Tác vụ $tn" -Status $(if ($t.State -ne 'Disabled') { 'OK' } else { 'LỖI' }) -Detail ("{0}, lần chạy cuối {1} (mã {2})" -f $t.State, $i.LastRunTime, $i.LastTaskResult)
}
$drive = (Split-Path -Qualifier $settings.InstallRoot).TrimEnd(':')
$d = Get-PSDrive -Name $drive -PSProvider FileSystem
$pct = [int](100 * $d.Used / ($d.Used + $d.Free))
Add-Row -Item "Ổ $drive`:" -Status $(if ($pct -lt 80) { 'OK' } else { 'CẢNH BÁO' }) ("{0}% dùng, còn {1} GB" -f $pct, [int]($d.Free / 1GB))
$wdState = Join-Path $settings.StateDir 'watchdog.json'
if (Test-Path -LiteralPath $wdState) {
    $w = Get-Content -LiteralPath $wdState -Raw -Encoding UTF8 | ConvertFrom-Json
    Add-Row -Item 'Watchdog' -Status $(if ($w.last_status -eq 'ok') { 'OK' } else { 'CẢNH BÁO' }) ("lần cuối {0}: {1}{2}" -f $w.last_run, $w.last_status, $(if ($w.last_problem) { ' – ' + $w.last_problem } else { '' }))
}
$data.rows = $results
if ($Json) { $data | ConvertTo-Json -Depth 5; exit 0 }
Write-Host (($results | Format-Table -AutoSize -Wrap | Out-String -Width 160).TrimEnd())
if (@($results | Where-Object { $_.'Trạng thái' -eq 'LỖI' }).Count -gt 0) { exit 1 }
