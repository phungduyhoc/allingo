#Requires -Version 5.1
<#
.SYNOPSIS
  Watchdog Allingo (tác vụ Allingo-Watchdog, mỗi 5 phút – ADR-0057): giữ WSL + dịch vụ chạy, cập nhật IP WSL cho Caddy.
.DESCRIPTION
  1. Distro chưa chạy hoặc nhịp tim keepalive cũ (> 180 s) → bật tác vụ keepalive (không có thì chạy wsl.exe ẩn).
  2. IP WSL (eth0) khác ALLINGO_UPSTREAM trong caddy.env → ghi lại + `caddy reload` (lỗi → khởi động lại Caddy).
  3. Caddy không trả lời admin API → bật service/tác vụ Caddy.
  4. /v1/health/ready qua IP WSL (db + redis true) và qua Caddy. Lỗi lần 1 → `dc.sh up -d`; lỗi ≥ 3 lần liên tiếp → khởi động lại
     distro (wsl --terminate) + keepalive.
  5. Trạng thái đổi (lỗi mới / đã ổn) → Windows Event Log nguồn "Allingo" + email (send_mail trong WSL; WSL hỏng → SMTP từ Windows
     bằng thông tin DPAPI). Không gửi lặp mỗi lần chạy. Log: <InstallRoot>\logs\watchdog-yyyyMMdd.log (giữ 14 ngày).
  Chạy tay: .\Invoke-AllingoWatchdog.ps1 [-InstallRoot D:\Allingo] [-TestMode]
#>
[CmdletBinding()]
param([string]$InstallRoot, [switch]$TestMode)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$settings = Read-AllingoSetting -InstallRoot $InstallRoot -TestMode:$TestMode
$logName = 'watchdog-' + (Get-Date -Format 'yyyyMMdd')
if (-not (Test-Path -LiteralPath $settings.LogDir)) { New-Item -ItemType Directory -Path $settings.LogDir -Force | Out-Null }
[void](Start-AllingoLog -Settings $settings -Name 'watchdog')
# Gộp log watchdog theo ngày (mỗi lần chạy một tệp thì quá nhiều)
$daily = Join-Path $settings.LogDir "$logName.log"
$runLog = Get-AllingoLogFile
Get-ChildItem -LiteralPath $settings.LogDir -Filter 'watchdog-*.log' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-14) } | Remove-Item -Force -ErrorAction SilentlyContinue

$stateFile = Join-Path $settings.StateDir 'watchdog.json'
$wd = [ordered]@{ failures = 0; last_status = 'ok'; last_problem = ''; last_ip = ''; last_run = '' }
if (Test-Path -LiteralPath $stateFile) {
    try {
        $o = Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($k in @($wd.Keys)) { if ($o.PSObject.Properties.Name -contains $k) { $wd[$k] = $o.$k } }
    } catch { Write-AllingoLog "watchdog.json hỏng – đặt lại" -Level Warn }
}
$problems = New-Object System.Collections.Generic.List[string]
$actions = New-Object System.Collections.Generic.List[string]
$wslUp = $false
$restarted = $false

try {
    # ---- 1. distro + keepalive ------------------------------------------------------------------------------------------
    $st = Get-AllingoDistroState -Name $settings.DistroName
    if ($st -eq 'NotFound') { throw "Không có distro $($settings.DistroName)" }
    $age = -1
    if ($st -eq 'Running') { $age = Get-AllingoKeepaliveAge -Settings $settings }
    if ($st -ne 'Running' -or $age -lt 0 -or $age -gt 180) {
        $why = if ($st -ne 'Running') { "distro $st" } else { "nhịp tim keepalive $age s" }
        $problems.Add("WSL: $why")
        $how = Start-AllingoKeepalive -Settings $settings
        $actions.Add("bật keepalive ($how)")
        $restarted = $true
        Start-Sleep -Seconds 8
        if (-not (Wait-AllingoDocker -Settings $settings -TimeoutSec 120)) { $problems.Add('Docker chưa trả lời sau khi bật WSL') }
    }
    $wslUp = ((Get-AllingoDistroState -Name $settings.DistroName) -eq 'Running')

    # ---- 2. IP WSL → Caddy ----------------------------------------------------------------------------------------------
    $ip = $null
    if ($wslUp) { $ip = Get-AllingoWslIp -Settings $settings }
    if ($ip) {
        if (Update-AllingoCaddyUpstream -Settings $settings -Ip $ip) { $actions.Add("Caddy upstream → $ip") }
        $wd.last_ip = $ip
    } else { $problems.Add('Không lấy được IP WSL') }

    # ---- bảo trì: Deploy/Update/Rollback/Backup đang chạy (hoặc deploy.sh giữ khoá) → chỉ giữ WSL sống + IP, không đụng container
    $maint = Get-AllingoMaintenance -Settings $settings
    if (-not $maint -and $wslUp) {
        $lk = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ('cd ' + (ConvertTo-BashLiteral $settings.KitDir) + ' && for l in deploy backup; do [ -e "state/$l.lock" ] && ! flock -n "state/$l.lock" true && echo "$l"; done; true') -AllowFail -TimeoutSec 60
        $held = @($lk.Output | Where-Object { $_ -in 'deploy', 'backup' })
        if ($held.Count -gt 0) { $maint = "scripts/$($held[0]).sh đang chạy trong WSL" }
    }
    if ($maint) {
        Write-AllingoLog "Đang bảo trì: $maint – bỏ qua kiểm tra/sửa dịch vụ lần này" -Level Warn
        $wd.last_run = (Get-Date).ToString('o')
        Write-AllingoTextFile -Path $stateFile -Text (ConvertTo-AllingoJson $wd)
        try { [IO.File]::AppendAllText($daily, [IO.File]::ReadAllText($runLog)); Remove-Item -LiteralPath $runLog -Force } catch { Write-Verbose "log: $_" }
        exit 0
    }
    # ---- 3. Caddy -------------------------------------------------------------------------------------------------------
    if (-not (Test-AllingoCaddyRunning -Settings $settings)) {
        $problems.Add('Caddy không trả lời')
        try { $how = Start-AllingoCaddy -Settings $settings; $actions.Add("bật Caddy ($how)"); [void](Wait-AllingoCaddy -Settings $settings -TimeoutSec 30) }
        catch { $problems.Add("Bật Caddy lỗi: $($_.Exception.Message)") }
    }

    # ---- 4. health ------------------------------------------------------------------------------------------------------
    $healthy = $false
    if ($ip) {
        # Vừa bật lại WSL: container (restart: unless-stopped) cần 1–3 phút để healthy → chờ tối đa 4 phút
        $until = (Get-Date).AddSeconds($(if ($restarted) { 240 } else { 0 }))
        do {
            $h = Invoke-AllingoHttp -Url "http://${ip}:$($settings.Ports.Api)/v1/health/ready" -TimeoutSec 15
            $healthy = ($h.Code -eq 200 -and $h.Body -match '"db"\s*:\s*true' -and $h.Body -match '"redis"\s*:\s*true')
            if (-not $healthy -and (Get-Date) -lt $until) { Start-Sleep -Seconds 10 }
        } while (-not $healthy -and (Get-Date) -lt $until)
        if ($healthy -and $restarted) { $actions.Add('dịch vụ healthy lại sau khi bật WSL') }
        if (-not $healthy) { $problems.Add("api /v1/health/ready qua WSL → $($h.Code)") }
    }
    if ($healthy -and $settings.Domain) {
        $hp = if ($settings.HttpsPort -ne 443) { ':' + $settings.HttpsPort } else { '' }
        $c = Invoke-AllingoHttp -Url "https://api.$($settings.Domain)$hp/v1/health/live" -ResolveIp '127.0.0.1' -Insecure:$settings.TestMode -TimeoutSec 15
        if ($c.Code -ne 200) { $problems.Add("api qua Caddy → $($c.Code) $($c.Error)") }
    }
    if ($wslUp -and -not $healthy) {
        $wd.failures = [int]$wd.failures + 1
        if ([int]$wd.failures -ge 3) {
            $actions.Add("khởi động lại distro (lỗi $($wd.failures) lần liên tiếp)")
            [void](Invoke-AllingoWslExe -ArgumentList @('--terminate', $settings.DistroName))
            Start-Sleep -Seconds 5
            [void](Start-AllingoKeepalive -Settings $settings)
            Start-Sleep -Seconds 8
            [void](Wait-AllingoDocker -Settings $settings -TimeoutSec 120)
            $wd.failures = 0
        } else {
            $actions.Add('dc.sh up -d')
            [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/dc.sh' -Arguments @('up', '-d', '--no-deps', 'postgres', 'valkey', 'meilisearch', 'garage', 'caddy', 'api', 'worker', 'web', 'cms') -TimeoutSec 600 -AllowFail -Description 'dc.sh up -d')
        }
    } elseif ($healthy) { $wd.failures = 0 }
} catch {
    $problems.Add("Watchdog lỗi: $($_.Exception.Message)")
}

# ---- 5. báo khi trạng thái đổi ------------------------------------------------------------------------------------------
$status = if ($problems.Count -eq 0) { 'ok' } else { 'problem' }
$summary = ($problems -join '; ')
$digest = ($summary -replace '\d+', '#')
foreach ($a in $actions) { Write-AllingoLog "Hành động: $a" -Level Warn }
if ($status -eq 'problem') {
    Write-AllingoLog "Vấn đề: $summary" -Level Warn
    if ($wd.last_status -ne 'problem' -or $wd.last_problem -ne $digest) {
        $body = "Watchdog phát hiện:`n- " + ($problems -join "`n- ") + "`n`nĐã làm:`n- " + $(if ($actions.Count) { $actions -join "`n- " } else { '(không)' }) + "`n`nTrạng thái: Get-AllingoStatus.ps1 · log $daily"
        [void](Write-AllingoEvent -Message $body -EntryType Warning -EventId 2001)
        [void](Send-AllingoAlert -Settings $settings -Subject 'Allingo: watchdog phát hiện sự cố' -Body $body -WslUp:$wslUp)
    }
    $wd.last_problem = $digest
} else {
    Write-AllingoLog ("ổn – IP WSL {0}{1}" -f $wd.last_ip, $(if ($actions.Count) { ' (đã: ' + ($actions -join ', ') + ')' } else { '' })) -Level Ok
    if ($wd.last_status -eq 'problem') {
        $msg = 'Allingo đã ổn lại lúc ' + (Get-Date -Format o) + $(if ($actions.Count) { ' – đã: ' + ($actions -join ', ') } else { '' })
        [void](Write-AllingoEvent -Message $msg -EntryType Information -EventId 1003)
        [void](Send-AllingoAlert -Settings $settings -Subject 'Allingo: đã ổn' -Body $msg -WslUp:$wslUp)
    }
    $wd.last_problem = ''
}
$wd.last_status = $status
$wd.last_run = (Get-Date).ToString('o')
Write-AllingoTextFile -Path $stateFile -Text (ConvertTo-AllingoJson $wd)
# chép log lần chạy vào log theo ngày
try { [IO.File]::AppendAllText($daily, [IO.File]::ReadAllText($runLog)); Remove-Item -LiteralPath $runLog -Force } catch { Write-Verbose "log: $_" }
if ($status -eq 'ok') { exit 0 } else { exit 1 }
