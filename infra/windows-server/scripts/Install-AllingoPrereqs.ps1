#Requires -Version 5.1
<#
.SYNOPSIS
  Kiểm tra và cài hệ thống nền cho Allingo trên Windows Server 2022 (ADR-0057): WSL2, distro Ubuntu 24.04 + Docker, Caddy cho
  Windows, tường lửa, tác vụ giữ WSL chạy + watchdog. Chạy lại an toàn (idempotent).
.DESCRIPTION
  Bước 1/3 của bộ triển khai (tiếp theo: Deploy-AllingoFirst.ps1, rồi Update-Allingo.ps1 cho các bản sau).
  Kiểm tra: Windows Server 2022 (bản 20348), quyền Administrator, ảo hoá, RAM (≥ 8 GB, khuyến nghị 16), ổ đích còn ≥ 100 GB,
  Internet (GitHub, GHCR, Ubuntu, Docker, Caddy), cổng 80/443 trống, giờ hệ thống, phiên bản WSL.
  Cài: tính năng Windows (Microsoft-Windows-Subsystem-Linux + VirtualMachinePlatform – cần khởi động lại, tự chạy tiếp qua RunOnce),
  WSL bản Store (wsl --install --no-distribution / --update; dự phòng MSI có kiểm SHA-256), .wslconfig, rootfs Ubuntu (kiểm SHA-256)
  → wsl --import, Docker trong distro, Caddy (kiểm SHA-256) thành Windows service, Windows Firewall 80/443, tác vụ theo lịch.
  Log: <InstallRoot>\logs\install-*.log. Mã thoát: 0 xong · 1 có lỗi · 3010 cần khởi động lại.
.PARAMETER InstallRoot
  Thư mục gốc (mặc định D:\Allingo): wsl\ (ổ đĩa ảo của distro), caddy\, downloads\, logs\, secrets-backup\…
.PARAMETER DistroName
  Tên distro WSL (mặc định Allingo).
.PARAMETER CheckOnly
  Chỉ kiểm tra, không thay đổi gì.
.PARAMETER AllowNonServer
  Cho chạy trên Windows không phải Server 2022 (chỉ cảnh báo).
.PARAMETER TestMode
  Chạy thử trên máy dev: distro Allingo-Test, gốc E:\AllingoServerTest, Caddy 8080/8443 (tls internal), cổng WSL 1xxxx, Docker chạy
  chung với Docker của distro khác; bước cần quyền admin được bỏ qua khi không admin (Caddy/tác vụ chạy theo phiên đăng nhập).
.PARAMETER TaskCredential
  Tài khoản vận hành cho tác vụ "chạy cả khi không ai đăng nhập" (không truyền → hỏi một lần bằng Get-Credential; mật khẩu không ghi ra tệp).
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-AllingoPrereqs.ps1 -CheckOnly
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-AllingoPrereqs.ps1 -InstallRoot D:\Allingo
#>
[CmdletBinding()]
param(
    [string]$InstallRoot,
    [string]$DistroName,
    [switch]$CheckOnly,
    [switch]$AllowNonServer,
    [switch]$TestMode,
    [string]$ReleaseFile,
    [pscredential]$TaskCredential,
    [switch]$SkipTasks,
    [switch]$Resume,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$isAdmin = Test-AllingoAdmin
if ($TestMode) { $AllowNonServer = $true }
$settings = Read-AllingoSetting -InstallRoot $InstallRoot -DistroName $DistroName -TestMode:$TestMode
if (-not (Test-Path -LiteralPath $settings.LogDir)) { New-Item -ItemType Directory -Path $settings.LogDir -Force | Out-Null }
$log = Start-AllingoLog -Settings $settings -Name ($(if ($CheckOnly) { 'check' } else { 'install' }))
if (-not $ReleaseFile) { $ReleaseFile = Find-AllingoReleaseFile -ScriptRoot $PSScriptRoot }
$release = Read-AllingoRelease -Path $ReleaseFile
$relErrors = Test-AllingoRelease -Release $release -InstallOnly
if ($relErrors) { throw ("release.json không hợp lệ: " + ($relErrors -join '; ')) }
$kitRoot = Find-AllingoKitRoot -ScriptRoot $PSScriptRoot
$results = New-AllingoResultList
$fatal = $false
$mode = if ($CheckOnly) { 'chỉ kiểm tra' } else { 'kiểm tra + cài' }
Write-AllingoLog ("Allingo – hệ thống nền ({0}){1} · gốc {2} · distro {3} · log {4}" -f $mode, $(if ($TestMode) { ' · CHẠY THỬ' } else { '' }), $settings.InstallRoot, $settings.DistroName, $log) -Level Step

if ($Resume) { Write-AllingoLog 'Tiếp tục sau khi khởi động lại (RunOnce)' -Level Step }
function Add-Failure([string]$Item, [string]$Detail) { Add-AllingoResult $results $Item 'LỖI' $Detail; $script:fatal = $true }

# =========================================================================================================== 1. kiểm tra
Write-AllingoLog 'Kiểm tra máy' -Level Step
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$ubr = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction SilentlyContinue).UBR
$build = [int]$os.BuildNumber
$isServer = ($os.ProductType -ne 1)
$osText = "{0} (bản {1}.{2})" -f $os.Caption, $build, $ubr
if ($build -eq [int]$release.requirements.windows_build -and $isServer) { Add-AllingoResult $results 'Hệ điều hành' 'OK' $osText }
elseif ($AllowNonServer) { Add-AllingoResult $results 'Hệ điều hành' 'CẢNH BÁO' "$osText – không phải Windows Server 2022 (cho phép bởi -AllowNonServer/-TestMode)" }
else { Add-Failure 'Hệ điều hành' "$osText – cần Windows Server 2022 (bản 20348); máy khác: thêm -AllowNonServer" }
try {
    $hf = Get-HotFix -ErrorAction Stop | Where-Object { $_.InstalledOn } | Sort-Object InstalledOn -Descending | Select-Object -First 1
    if ($hf) {
        $age = [int]((Get-Date) - [datetime]$hf.InstalledOn).TotalDays
        $st = if ($age -gt 60) { 'CẢNH BÁO' } else { 'OK' }
        Add-AllingoResult $results 'Cập nhật Windows' $st ("bản vá gần nhất {0} ({1} ngày trước){2}" -f $hf.HotFixID, $age, $(if ($age -gt 60) { ' – chạy Windows Update' } else { '' }))
    }
} catch { Add-AllingoResult $results 'Cập nhật Windows' 'BỎ QUA' 'không đọc được danh sách bản vá' }

if ($isAdmin) { Add-AllingoResult $results 'Quyền Administrator' 'OK' "$env:USERDOMAIN\$env:USERNAME" }
elseif ($TestMode -or $CheckOnly) { Add-AllingoResult $results 'Quyền Administrator' 'CẢNH BÁO' 'không chạy bằng quyền admin – bước cần admin sẽ bỏ qua' }
else { Add-Failure 'Quyền Administrator' 'mở PowerShell bằng "Run as administrator"' }

$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
if ($cs.HypervisorPresent) { Add-AllingoResult $results 'Ảo hoá CPU' 'OK' 'hypervisor đang chạy' }
elseif ($cpu.VirtualizationFirmwareEnabled) { Add-AllingoResult $results 'Ảo hoá CPU' 'OK' 'VT-x/AMD-V bật trong firmware' }
else { Add-Failure 'Ảo hoá CPU' 'bật Intel VT-x/AMD-V (SVM) trong BIOS/UEFI' }

$ramGb = [int][Math]::Round($cs.TotalPhysicalMemory / 1GB)
if ($ramGb -lt [int]$release.requirements.min_ram_gb) { Add-Failure 'RAM' "$ramGb GB – cần ≥ $($release.requirements.min_ram_gb) GB" }
elseif ($ramGb -lt [Math]::Floor([int]$release.requirements.recommended_ram_gb * 0.9)) { Add-AllingoResult $results 'RAM' 'CẢNH BÁO' "$ramGb GB – khuyến nghị ≥ $($release.requirements.recommended_ram_gb) GB (dùng giới hạn bộ nhớ bản 8 GB)" }
else { Add-AllingoResult $results 'RAM' 'OK' "$ramGb GB" }
$cores = [int]$cs.NumberOfLogicalProcessors

$drive = (Split-Path -Qualifier $settings.InstallRoot).TrimEnd(':')
$freeGb = [int]((Get-PSDrive -Name $drive -PSProvider FileSystem).Free / 1GB)
$needGb = [int]$release.requirements.min_free_disk_gb
if ($freeGb -lt $needGb) { Add-Failure "Ổ $drive`:" "còn $freeGb GB – cần ≥ $needGb GB cho WSL + image + dữ liệu" }
else { Add-AllingoResult $results "Ổ $drive`:" 'OK' "còn $freeGb GB" }

foreach ($u in @('https://github.com', 'https://ghcr.io/v2/', ('https://' + ([Uri]$release.ubuntu_rootfs.url).Host + '/'),
        ($release.docker.apt_url.TrimEnd('/') + '/gpg'), 'https://caddyserver.com')) {
    $r = Invoke-AllingoHttp -Url $u -Head -TimeoutSec 15
    $h = ([Uri]$u).Host
    if ($r.Code -gt 0) { Add-AllingoResult $results "Internet $h" 'OK' "HTTP $($r.Code)" }
    else { Add-Failure "Internet $h" "không kết nối được ($($r.Error))" }
}

$gh = Invoke-AllingoHttp -Url 'https://github.com' -Head -TimeoutSec 15
$dm = [regex]::Match($gh.Body, '(?im)^date:\s*(.+)$')
if ($dm.Success) {
    $remote = [datetime]::Parse($dm.Groups[1].Value.Trim(), [Globalization.CultureInfo]::InvariantCulture).ToUniversalTime()
    $skew = [int][Math]::Abs(([datetime]::UtcNow - $remote).TotalSeconds)
    if ($skew -gt 120) { Add-AllingoResult $results 'Giờ hệ thống' 'CẢNH BÁO' "lệch $skew giây so với github.com – w32tm /resync (TLS/ACME cần giờ đúng)" }
    else { Add-AllingoResult $results 'Giờ hệ thống' 'OK' "lệch $skew giây" }
} else { Add-AllingoResult $results 'Giờ hệ thống' 'BỎ QUA' 'không đọc được giờ máy chủ github.com' }

foreach ($port in @($settings.HttpPort, $settings.HttpsPort)) {
    $l = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $l) { Add-AllingoResult $results "Cổng $port" 'OK' 'trống'; continue }
    $proc = Get-Process -Id $l.OwningProcess -ErrorAction SilentlyContinue
    $pname = if ($proc) { $proc.ProcessName } else { "PID $($l.OwningProcess)" }
    if ($pname -eq 'caddy') { Add-AllingoResult $results "Cổng $port" 'OK' 'Caddy của Allingo đang nghe' }
    elseif ($l.OwningProcess -eq 4) { Add-Failure "Cổng $port" 'http.sys (IIS/WinRM HTTPS/…) đang giữ – xem `netsh http show servicestate`, gỡ IIS hoặc đổi cổng' }
    else { Add-Failure "Cổng $port" "đang dùng bởi $pname – dừng chương trình đó" }
}

$wslVer = Get-AllingoWslVersion
$minWsl = [version]$release.requirements.min_wsl_version
if ($wslVer -and $wslVer -ge $minWsl) { Add-AllingoResult $results 'WSL' 'OK' "bản Store $wslVer (tối thiểu $minWsl)" }
elseif ($wslVer) { Add-AllingoResult $results 'WSL' 'CẢNH BÁO' "bản $wslVer < $minWsl – sẽ cập nhật" }
else { Add-AllingoResult $results 'WSL' 'CẢNH BÁO' 'chưa có WSL bản Store (wsl --version lỗi) – sẽ cài' }

$features = @('Microsoft-Windows-Subsystem-Linux', 'VirtualMachinePlatform')
$featureState = @{}
if ($isAdmin) {
    foreach ($f in $features) {
        $fs = Get-WindowsOptionalFeature -Online -FeatureName $f
        $featureState[$f] = $fs.State
        $st = if ($fs.State -eq 'Enabled') { 'OK' } else { 'CẢNH BÁO' }
        Add-AllingoResult $results "Tính năng $f" $st "$($fs.State)"
    }
} else {
    $st = if ($wslVer) { 'BỎ QUA' } else { 'CẢNH BÁO' }
    Add-AllingoResult $results 'Tính năng Windows' $st $(if ($wslVer) { 'không admin – WSL chạy được nên coi như đã bật' } else { 'không admin – không kiểm được' })
}

$distroState = Get-AllingoDistroState -Name $settings.DistroName
Add-AllingoResult $results "Distro $($settings.DistroName)" $(if ($distroState -eq 'NotFound') { 'CẢNH BÁO' } else { 'ĐÃ CÓ' }) $(if ($distroState -eq 'NotFound') { 'chưa có – sẽ import' } else { $distroState })

$caddyExe = Join-Path $settings.CaddyDir 'caddy.exe'
$caddyOk = $false
if (Test-Path -LiteralPath $caddyExe) {
    $cv = Invoke-AllingoCaddy -Settings $settings -Action version
    $caddyOk = ($cv.Output -join ' ') -match ('v' + [regex]::Escape($release.caddy.version) + '\b')
    Add-AllingoResult $results 'Caddy cho Windows' $(if ($caddyOk) { 'ĐÃ CÓ' } else { 'CẢNH BÁO' }) (($cv.Output | Select-Object -First 1) + $(if ($caddyOk) { '' } else { " – sẽ cài $($release.caddy.version)" }))
} else { Add-AllingoResult $results 'Caddy cho Windows' 'CẢNH BÁO' "chưa có – sẽ cài $($release.caddy.version)" }

if ($CheckOnly) {
    $wslcfg = New-AllingoWslConfig -TotalMemoryGB $ramGb -LogicalProcessors $cores
    $cfgPath = Join-Path $env:USERPROFILE '.wslconfig'
    $same = (Test-Path -LiteralPath $cfgPath) -and ((Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8) -replace "`r", '') -eq ($wslcfg -replace "`r", '')
    Add-AllingoResult $results '.wslconfig' $(if ($same) { 'OK' } else { 'CẢNH BÁO' }) $(if ($same) { $cfgPath } elseif ($TestMode) { 'khác khuyến nghị – TestMode không ghi .wslconfig của máy dev (chỉ bản xem trước)' } else { 'khác khuyến nghị (vmIdleTimeout=-1, instanceIdleTimeout=-1, RAM theo máy) – sẽ ghi khi cài' })
    Write-AllingoSummary -List $results -Title 'Kiểm tra hệ thống nền'
    if ($fatal) { Write-AllingoLog 'Có mục LỖI – sửa rồi chạy lại.' -Level Error; exit 1 }
    Write-AllingoLog "Không có lỗi chặn. Log: $log" -Level Ok
    exit 0
}
if ($fatal) {
    Write-AllingoSummary -List $results -Title 'Kiểm tra hệ thống nền'
    Write-AllingoLog 'Có mục LỖI ở bước kiểm tra – không cài gì. Sửa rồi chạy lại.' -Level Error
    exit 1
}

# =========================================================================================================== 2. cài
Initialize-AllingoDirectory -Settings $settings
$rebootNeeded = $false

# ---- 2a. tính năng Windows -----------------------------------------------------------------------------------------
Write-AllingoLog 'Tính năng Windows + WSL' -Level Step
if ($isAdmin) {
    foreach ($f in $features) {
        if ($featureState[$f] -ne 'Enabled') {
            $res = Enable-WindowsOptionalFeature -Online -FeatureName $f -All -NoRestart
            if ($res.RestartNeeded) { $rebootNeeded = $true }
            Add-AllingoResult $results "Bật $f" 'ĐÃ CÀI' $(if ($res.RestartNeeded) { 'cần khởi động lại' } else { '' })
        }
    }
} else { Add-AllingoResult $results 'Bật tính năng Windows' 'BỎ QUA' 'không admin (TestMode)' }

if ($rebootNeeded) {
    $self = $MyInvocation.MyCommand.Path
    $cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -NoExit -File `"$self`" -Resume -InstallRoot `"$($settings.InstallRoot)`" -DistroName `"$($settings.DistroName)`""
    if ($TestMode) { $cmd += ' -TestMode' }
    if ($AllowNonServer) { $cmd += ' -AllowNonServer' }
    Set-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce' -Name 'AllingoPrereqs' -Value $cmd
    Write-AllingoSummary -List $results -Title 'Cần khởi động lại'
    Write-AllingoLog 'Đã bật tính năng Windows – KHỞI ĐỘNG LẠI máy; sau khi đăng nhập lại (tài khoản admin này) script tự chạy tiếp.' -Level Warn
    exit 3010
}

# ---- 2b. WSL bản Store ----------------------------------------------------------------------------------------------
if (-not $wslVer -or $wslVer -lt $minWsl) {
    if (-not $isAdmin) { Add-Failure 'Cài/cập nhật WSL' "cần quyền admin (bản hiện tại: $wslVer)" }
    else {
        if (-not $wslVer) {
            Write-AllingoLog 'wsl --install --no-distribution'
            $r = Invoke-AllingoWslExe -ArgumentList @('--install', '--no-distribution') -TimeoutSec 1800
            foreach ($l in $r.Output) { Write-AllingoLog $l -Level Detail }
        }
        Write-AllingoLog 'wsl --update (bản Store)'
        $r = Invoke-AllingoWslExe -ArgumentList @('--update') -TimeoutSec 1800
        foreach ($l in $r.Output) { Write-AllingoLog $l -Level Detail }
        $wslVer = Get-AllingoWslVersion
        if ((-not $wslVer -or $wslVer -lt $minWsl) -and $release.wsl.msi) {
            Write-AllingoLog "wsl --update chưa đạt – cài MSI $($release.wsl.msi.version) từ GitHub (kiểm SHA-256)" -Level Warn
            $msi = Save-AllingoDownload -Url $release.wsl.msi.url -Destination (Join-Path $settings.CacheDir ([IO.Path]::GetFileName($release.wsl.msi.url))) -Sha256 $release.wsl.msi.sha256
            $p = Start-Process -FilePath msiexec.exe -ArgumentList @('/i', "`"$msi`"", '/qn', '/norestart') -Wait -PassThru
            if ($p.ExitCode -eq 3010) { $rebootNeeded = $true }
            elseif ($p.ExitCode -ne 0) { Add-Failure 'Cài WSL MSI' "msiexec mã $($p.ExitCode)" }
            $wslVer = Get-AllingoWslVersion
        }
        if ($wslVer -and $wslVer -ge $minWsl) { Add-AllingoResult $results 'WSL' 'ĐÃ CÀI' "bản $wslVer" }
        elseif ($rebootNeeded) { Add-AllingoResult $results 'WSL' 'CẢNH BÁO' 'cần khởi động lại để hoàn tất' }
        else { Add-Failure 'WSL' 'không cài/cập nhật được – xem log' }
    }
}
if ($fatal) { Write-AllingoSummary -List $results -Title 'Hệ thống nền (dừng)'; exit 1 }
if ($rebootNeeded) { Write-AllingoLog 'Khởi động lại máy rồi chạy lại script này.' -Level Warn; Write-AllingoSummary -List $results -Title 'Cần khởi động lại'; exit 3010 }
[void](Invoke-AllingoWslExe -ArgumentList @('--set-default-version', '2'))

# ---- 2c. .wslconfig -------------------------------------------------------------------------------------------------
$wslcfg = New-AllingoWslConfig -TotalMemoryGB $ramGb -LogicalProcessors $cores
$cfgPath = Join-Path $env:USERPROFILE '.wslconfig'
if ($TestMode) {
    $preview = Join-Path $settings.ConfigDir 'wslconfig.preview'
    Write-AllingoTextFile -Path $preview -Text $wslcfg
    Add-AllingoResult $results '.wslconfig' 'BỎ QUA' "TestMode: không đụng .wslconfig của máy dev – bản đề xuất: $preview"
} else {
    $cur = if (Test-Path -LiteralPath $cfgPath) { Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8 } else { '' }
    if (($cur -replace "`r", '') -ne ($wslcfg -replace "`r", '')) {
        if ($cur) { Copy-Item -LiteralPath $cfgPath -Destination ("$cfgPath.bak-" + (Get-Date -Format yyyyMMddHHmmss)) }
        Write-AllingoTextFile -Path $cfgPath -Text $wslcfg
        if ($distroState -eq 'Running' -and -not $Force) {
            Add-AllingoResult $results '.wslconfig' 'CẢNH BÁO' "đã ghi $cfgPath – có hiệu lực sau `wsl --shutdown` (chạy lại với -Force để tự làm)"
        } else {
            [void](Invoke-AllingoWslExe -ArgumentList @('--shutdown'))
            Add-AllingoResult $results '.wslconfig' 'ĐÃ CÀI' "$cfgPath (đã wsl --shutdown để áp dụng)"
        }
    } else { Add-AllingoResult $results '.wslconfig' 'ĐÃ CÓ' $cfgPath }
}

# ---- 2d. distro Ubuntu 24.04 ---------------------------------------------------------------------------------------
Write-AllingoLog "Distro $($settings.DistroName)" -Level Step
if ($distroState -eq 'NotFound') {
    $sources = @([pscustomobject]@{ url = $release.ubuntu_rootfs.url; sha256 = $release.ubuntu_rootfs.sha256 })
    if ($release.ubuntu_rootfs.fallback) { $sources += @($release.ubuntu_rootfs.fallback) }
    $rootfs = $null
    foreach ($s in $sources) {
        try { $rootfs = Save-AllingoDownload -Url $s.url -Destination (Join-Path $settings.CacheDir ([IO.Path]::GetFileName(([Uri]$s.url).AbsolutePath))) -Sha256 $s.sha256; break }
        catch { Write-AllingoLog "Nguồn rootfs lỗi: $($_.Exception.Message)" -Level Warn }
    }
    if (-not $rootfs) { Add-Failure 'Rootfs Ubuntu' 'không tải được từ mọi nguồn trong release.json'; Write-AllingoSummary -List $results -Title 'Hệ thống nền (dừng)'; exit 1 }
    if (-not (Test-Path -LiteralPath $settings.WslDir)) { New-Item -ItemType Directory -Path $settings.WslDir -Force | Out-Null }
    Write-AllingoLog "wsl --import $($settings.DistroName) $($settings.WslDir) (1–3 phút)"
    $r = Invoke-AllingoWslExe -ArgumentList @('--import', $settings.DistroName, $settings.WslDir, $rootfs, '--version', '2') -TimeoutSec 1800
    if ($r.ExitCode -ne 0) { Add-Failure 'wsl --import' (($r.Output + $r.Error) -join ' '); Write-AllingoSummary -List $results -Title 'Hệ thống nền (dừng)'; exit 1 }
    Add-AllingoResult $results "Distro $($settings.DistroName)" 'ĐÃ CÀI' "Ubuntu $($release.ubuntu_rootfs.release) → $($settings.WslDir)"
}

$provision = Get-Content -LiteralPath (Join-Path $kitRoot 'infra\windows-server\linux\provision.sh') -Raw -Encoding UTF8
$pArgs = @('--user', $settings.LinuxUser, '--docker-apt-url', $release.docker.apt_url, '--docker-gpg-fingerprint', $release.docker.gpg_fingerprint)
if ($TestMode -and $settings.DockerCoexistPool) { $pArgs += @('--coexist-pool', $settings.DockerCoexistPool) }
Write-AllingoLog 'Chuẩn bị distro: wsl.conf, gói, Docker Engine + compose (5–10 phút lần đầu)'
$r = Invoke-AllingoWsl -Settings $settings -Script $provision -Arguments $pArgs -Stream -TimeoutSec 3600 -Description 'provision.sh'
if (($r.Output -join "`n") -match 'RESTART_REQUIRED') {
    Write-AllingoLog "Khởi động lại distro để bật systemd (wsl --terminate $($settings.DistroName))"
    [void](Invoke-AllingoWslExe -ArgumentList @('--terminate', $settings.DistroName))
    Start-Sleep -Seconds 3
}
[void](Start-AllingoKeepalive -Settings $settings)
Start-Sleep -Seconds 5
$sd = Invoke-AllingoWsl -Settings $settings -Script 'ps -p 1 -o comm=; systemctl is-system-running 2>/dev/null || true' -AllowFail -TimeoutSec 120
$init = ($sd.Output | Select-Object -First 1)
if ($init -ne 'systemd') { Add-Failure 'systemd trong distro' "PID 1 là '$init' – cần WSL bản Store ≥ 0.67.6 và /etc/wsl.conf [boot] systemd=true" }
else { Add-AllingoResult $results 'systemd trong distro' 'OK' ("trạng thái: " + ($sd.Output | Select-Object -Last 1)) }
if (Wait-AllingoDocker -Settings $settings -TimeoutSec 180) {
    $dv = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script 'docker version --format "Docker {{.Server.Version}}"; docker compose version' -AllowFail -TimeoutSec 60
    Add-AllingoResult $results 'Docker trong distro' 'OK' (($dv.Output -join ' · '))
} else { Add-Failure 'Docker trong distro' 'dockerd không trả lời – xem `wsl -d <distro> -u root -- journalctl -u docker -n 50`' }

if ($TestMode -and $settings.DockerCoexistPool) {
    $nf = Get-Content -LiteralPath (Join-Path $kitRoot 'infra\windows-server\linux\coexist-netfilter.sh') -Raw -Encoding UTF8
    $r = Invoke-AllingoWsl -Settings $settings -Script $nf -Arguments @('add', $settings.DockerCoexistPool) -AllowFail -TimeoutSec 60
    Add-AllingoResult $results 'Docker chạy chung (TestMode)' $(if ($r.ExitCode -eq 0) { 'OK' } else { 'CẢNH BÁO' }) ((@($r.Output) + @($r.Error.Trim())) -join ' ' ).Trim()
}

# ---- 2e. Caddy cho Windows --------------------------------------------------------------------------------------------
Write-AllingoLog "Caddy $($release.caddy.version) cho Windows" -Level Step
if (-not $caddyOk) {
    $zip = Save-AllingoDownload -Url $release.caddy.url -Destination (Join-Path $settings.CacheDir ([IO.Path]::GetFileName($release.caddy.url))) -Sha256 $release.caddy.sha256
    $tmp = Join-Path $settings.CacheDir 'caddy-extract'
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
    Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
    $svc = Get-Service -Name $settings.ServiceName -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -eq 'Running') { Stop-Service -Name $settings.ServiceName -Force }
    $ct = Get-ScheduledTask -TaskName $settings.TaskCaddy -ErrorAction SilentlyContinue
    if ($ct -and $ct.State -eq 'Running') { Stop-ScheduledTask -TaskName $settings.TaskCaddy; Start-Sleep -Seconds 2 }
    Copy-Item -LiteralPath (Join-Path $tmp 'caddy.exe') -Destination $caddyExe -Force
    Remove-Item -LiteralPath $tmp -Recurse -Force
    Add-AllingoResult $results 'Caddy cho Windows' 'ĐÃ CÀI' "$caddyExe ($(((Invoke-AllingoCaddy -Settings $settings -Action version).Output | Select-Object -First 1)))"
}
Copy-Item -LiteralPath (Join-Path $kitRoot 'infra\windows-server\Caddyfile.windows') -Destination (Join-Path $settings.CaddyDir 'Caddyfile') -Force
Copy-Item -LiteralPath (Join-Path $kitRoot 'infra\vps\caddy\cloudflare-trusted.caddy') -Destination (Join-Path $settings.CaddyDir 'cloudflare-trusted.caddy') -Force
Set-AllingoPrivateAcl -Path (Join-Path $settings.CaddyDir 'data') -IncludeCurrentUser:(-not $isAdmin)

if ($isAdmin) {
    $svc = Get-Service -Name $settings.ServiceName -ErrorAction SilentlyContinue
    $bin = "`"$caddyExe`" " + (Get-AllingoCaddyRunArgument -Settings $settings)
    if (-not $svc) {
        New-Service -Name $settings.ServiceName -BinaryPathName $bin -DisplayName 'Allingo Caddy (HTTPS)' -StartupType Automatic `
            -Description 'Allingo – Caddy cho Windows: cửa vào HTTPS, chuyển vào WSL (ADR-0057)' | Out-Null
        Add-AllingoResult $results "Service $($settings.ServiceName)" 'ĐÃ CÀI' 'tự khởi động (delayed), tự chạy lại khi lỗi; bật ở bước Deploy'
    } else { Add-AllingoResult $results "Service $($settings.ServiceName)" 'ĐÃ CÓ' "$($svc.Status)" }
    [void](Invoke-AllingoProcess -FilePath 'sc.exe' -ArgumentList @('config', $settings.ServiceName, 'start=', 'delayed-auto'))
    [void](Invoke-AllingoProcess -FilePath 'sc.exe' -ArgumentList @('failure', $settings.ServiceName, 'reset=', '86400', 'actions=', 'restart/5000/restart/15000/restart/60000'))
    [void](Invoke-AllingoProcess -FilePath 'sc.exe' -ArgumentList @('failureflag', $settings.ServiceName, '1'))

    $rule = Get-NetFirewallRule -Name 'Allingo-HTTP-HTTPS' -ErrorAction SilentlyContinue
    if (-not $rule) {
        New-NetFirewallRule -Name 'Allingo-HTTP-HTTPS' -DisplayName 'Allingo HTTP/HTTPS (Caddy)' -Direction Inbound -Protocol TCP `
            -LocalPort @($settings.HttpPort, $settings.HttpsPort) -Action Allow -Profile Any | Out-Null
        Add-AllingoResult $results 'Windows Firewall' 'ĐÃ CÀI' "mở vào TCP $($settings.HttpPort), $($settings.HttpsPort)"
    } else { Add-AllingoResult $results 'Windows Firewall' 'ĐÃ CÓ' 'luật Allingo-HTTP-HTTPS' }

    if (Register-AllingoEventSource -Source $settings.EventSource) { Add-AllingoResult $results 'Event Log' 'OK' 'nguồn "Allingo" (Application)' }
} else {
    Add-AllingoResult $results 'Service Caddy' 'BỎ QUA' "không admin (TestMode) – Caddy chạy bằng tác vụ $($settings.TaskCaddy) theo phiên đăng nhập"
    Add-AllingoResult $results 'Windows Firewall' 'BỎ QUA' "không admin (TestMode) – cổng $($settings.HttpPort)/$($settings.HttpsPort) chỉ dùng trên máy này"
    Add-AllingoResult $results 'Event Log' 'BỎ QUA' 'không admin (TestMode) – watchdog chỉ ghi log tệp'
}

# ---- 2f. script ổn định cho tác vụ + tác vụ theo lịch ------------------------------------------------------------------
Copy-Item -Path (Join-Path $PSScriptRoot '*.ps1'), (Join-Path $PSScriptRoot '*.psm1') -Destination $settings.ScriptsDir -Force
Get-ChildItem -LiteralPath $settings.ScriptsDir -File | Unblock-File
if ($SkipTasks) { Add-AllingoResult $results 'Tác vụ theo lịch' 'BỎ QUA' '-SkipTasks' }
elseif ($isAdmin) {
    if (-not $TaskCredential) {
        $TaskCredential = Get-Credential -UserName ([Security.Principal.WindowsIdentity]::GetCurrent().Name) `
            -Message 'Mật khẩu tài khoản vận hành – cho tác vụ Allingo chạy cả khi không ai đăng nhập (không lưu ra tệp)'
    }
    if (-not $TaskCredential) { Add-Failure 'Tác vụ theo lịch' 'chưa nhập tài khoản' }
    else {
        $names = Register-AllingoScheduledTask -Settings $settings -Credential $TaskCredential
        $settings.TaskMode = 'password'
        Add-AllingoResult $results 'Tác vụ theo lịch' 'ĐÃ CÀI' (($names -join ', ') + " – chạy bằng $($TaskCredential.UserName), cả khi không đăng nhập")
        Start-ScheduledTask -TaskName $settings.TaskKeepalive
    }
} else {
    $names = Register-AllingoScheduledTask -Settings $settings -WithCaddyTask
    $settings.TaskMode = 'interactive'
    Add-AllingoResult $results 'Tác vụ theo lịch' 'CẢNH BÁO' (($names -join ', ') + ' – TestMode không admin: chỉ chạy khi người dùng này đăng nhập')
    Start-ScheduledTask -TaskName $settings.TaskKeepalive
}

Save-AllingoSetting -Settings $settings
Write-AllingoSummary -List $results -Title 'Hệ thống nền Allingo'
if ($fatal) { Write-AllingoLog "Có mục LỖI – xem $log" -Level Error; exit 1 }
Write-AllingoLog ("Xong. Tiếp theo: Deploy-AllingoFirst.ps1{0}. Log: {1}" -f $(if ($TestMode) { ' -TestMode' } else { '' }), $log) -Level Ok
exit 0
