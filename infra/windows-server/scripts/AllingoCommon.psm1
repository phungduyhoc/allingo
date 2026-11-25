#Requires -Version 5.1
<#
.SYNOPSIS
  Hàm dùng chung cho bộ triển khai Allingo trên Windows Server 2022 + WSL2 (ADR-0057).
.DESCRIPTION
  Ghi log (che bí mật), chạy lệnh trong WSL (script qua biến môi trường base64 + WSLENV, dữ liệu/bí mật qua stdin – không bao giờ
  nằm trên dòng lệnh), so phiên bản, kiểm checksum, đọc/kiểm release.json, sinh .wslconfig/caddy.env/manifest.json, cấu hình,
  Event Log, email cảnh báo, tác vụ theo lịch, Caddy cho Windows.
  Windows PowerShell 5.1 đọc tệp không BOM theo bảng mã ANSI → mọi tệp .ps1/.psm1/.psd1 của bộ này lưu UTF-8 CÓ BOM.
#>

$script:AllingoLogFile = $null
$script:AllingoMask = New-Object System.Collections.Generic.List[string]
$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# ===================================================================================================== thiết lập & đường dẫn
function Get-AllingoDefault {
    <# Giá trị mặc định cho production hoặc chạy thử (-TestMode). #>
    [OutputType([System.Collections.Hashtable])]
    [CmdletBinding()]
    param([switch]$TestMode)
    if ($TestMode) {
        return @{
            InstallRoot = 'E:\AllingoServerTest'; DistroName = 'Allingo-Test'; HttpPort = 8080; HttpsPort = 8443
            CaddyAdmin = 'localhost:2119'; Prefix = 'Allingo-Test'
            Ports = [ordered]@{ Api = 14000; Web = 13000; Cms = 13001; S3 = 13900; S3Web = 13902; InternalHttps = 19443 }
            DockerCoexistPool = '10.231.0.0/16'
        }
    }
    return @{
        InstallRoot = 'D:\Allingo'; DistroName = 'Allingo'; HttpPort = 80; HttpsPort = 443
        CaddyAdmin = 'localhost:2019'; Prefix = 'Allingo'
        Ports = [ordered]@{ Api = 4000; Web = 3000; Cms = 3001; S3 = 3900; S3Web = 3902; InternalHttps = 9443 }
        DockerCoexistPool = ''
    }
}

function New-AllingoSetting {
    <# Đối tượng thiết lập (đường dẫn, cổng, tên tác vụ/service) – lưu ở <InstallRoot>\config\settings.json. #>
    [CmdletBinding()]
    param([string]$InstallRoot, [string]$DistroName, [switch]$TestMode)
    $d = Get-AllingoDefault -TestMode:$TestMode
    if (-not $InstallRoot) { $InstallRoot = $d.InstallRoot }
    if (-not $DistroName) { $DistroName = $d.DistroName }
    $root = [IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
    $prefix = $d.Prefix
    [pscustomobject][ordered]@{
        SchemaVersion     = 1
        InstallRoot       = $root
        DistroName        = $DistroName
        TestMode          = [bool]$TestMode
        LinuxUser         = 'allingo'
        KitLinuxRoot      = '/opt/allingo'
        KitDir            = '/opt/allingo/infra/vps'
        WinKitDir         = '/opt/allingo/infra/windows-server'
        WslDir            = Join-Path $root 'wsl'
        LogDir            = Join-Path $root 'logs'
        CacheDir          = Join-Path $root 'cache'
        DownloadsDir      = Join-Path $root 'downloads'
        CaddyDir          = Join-Path $root 'caddy'
        StateDir          = Join-Path $root 'state'
        ConfigDir         = Join-Path $root 'config'
        ScriptsDir        = Join-Path $root 'scripts'
        ReleasesDir       = Join-Path $root 'releases'
        SecretsBackupDir  = Join-Path $root 'secrets-backup'
        HttpPort          = $d.HttpPort
        HttpsPort         = $d.HttpsPort
        CaddyAdmin        = $d.CaddyAdmin
        Ports             = $d.Ports
        DockerCoexistPool = $d.DockerCoexistPool
        ServiceName       = "$prefix-Caddy"
        TaskKeepalive     = "$prefix-WSL-Keepalive"
        TaskWatchdog      = "$prefix-Watchdog"
        TaskCaddy         = "$prefix-Caddy"
        EventSource       = 'Allingo'
        Domain            = ''
        AlertTo           = ''
        AlertFrom         = ''
        AlertSmtpHost     = 'smtp.gmail.com'
        AlertSmtpPort     = 587
        TaskMode          = ''
    }
}

function Get-AllingoSettingsPath {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$InstallRoot)
    Join-Path (Join-Path $InstallRoot 'config') 'settings.json'
}

function Save-AllingoSetting {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $path = Get-AllingoSettingsPath -InstallRoot $Settings.InstallRoot
    Write-AllingoTextFile -Path $path -Text ($Settings | ConvertTo-Json -Depth 5)
}

function Read-AllingoSetting {
    <# Đọc settings.json; chưa có → thiết lập mặc định (theo -TestMode). Tham số truyền vào thắng giá trị đã lưu khi khác rỗng. #>
    [CmdletBinding()]
    param([string]$InstallRoot, [string]$DistroName, [switch]$TestMode)
    $d = Get-AllingoDefault -TestMode:$TestMode
    if (-not $InstallRoot) { $InstallRoot = $d.InstallRoot }
    $fresh = New-AllingoSetting -InstallRoot $InstallRoot -DistroName $DistroName -TestMode:$TestMode
    $path = Get-AllingoSettingsPath -InstallRoot $fresh.InstallRoot
    if (-not (Test-Path -LiteralPath $path)) { return $fresh }
    $saved = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($p in $fresh.PSObject.Properties) {
        if ($saved.PSObject.Properties.Name -notcontains $p.Name) { continue }
        $v = $saved.($p.Name)
        if ($p.Name -eq 'Ports') {
            $ports = [ordered]@{}
            foreach ($k in $fresh.Ports.Keys) {
                if ($v.PSObject.Properties.Name -contains $k) { $ports[$k] = [int]$v.$k } else { $ports[$k] = $fresh.Ports[$k] }
            }
            $fresh.Ports = $ports
        } else {
            $fresh.($p.Name) = $v
        }
    }
    if ($DistroName) { $fresh.DistroName = $DistroName }
    return $fresh
}

function Initialize-AllingoDirectory {
    <# Tạo các thư mục của InstallRoot (idempotent). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    foreach ($dir in @($Settings.InstallRoot, $Settings.LogDir, $Settings.CacheDir, $Settings.DownloadsDir, $Settings.CaddyDir,
            (Join-Path $Settings.CaddyDir 'data'), $Settings.StateDir, $Settings.ConfigDir, $Settings.ScriptsDir, $Settings.ReleasesDir)) {
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    }
}

# ===================================================================================================== log
function Add-AllingoMask {
    <# Đăng ký một bí mật: mọi dòng log/console thay giá trị này bằng ****. #>
    [CmdletBinding()]
    param([AllowEmptyString()][AllowNull()][string]$Value)
    if ($Value -and $Value.Length -ge 4 -and -not $script:AllingoMask.Contains($Value)) { $script:AllingoMask.Add($Value) }
}

function Protect-AllingoText {
    [OutputType([System.String])]
    [CmdletBinding()]
    param([AllowEmptyString()][AllowNull()][string]$Text)
    if (-not $Text) { return $Text }
    $out = $Text
    foreach ($s in $script:AllingoMask) { $out = $out.Replace($s, '****') }
    return $out
}

function Start-AllingoLog {
    <# Mở tệp log <InstallRoot>\logs\<tên>-yyyyMMdd-HHmmss.log (UTF-8). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Name)
    if (-not (Test-Path -LiteralPath $Settings.LogDir)) { New-Item -ItemType Directory -Path $Settings.LogDir -Force | Out-Null }
    $script:AllingoLogFile = Join-Path $Settings.LogDir ('{0}-{1}.log' -f $Name, (Get-Date -Format 'yyyyMMdd-HHmmss'))
    [IO.File]::AppendAllText($script:AllingoLogFile, ("# Allingo {0} – {1} – máy {2} – người dùng {3}`r`n" -f $Name, (Get-Date -Format o), $env:COMPUTERNAME, $env:USERNAME), $script:Utf8NoBom)
    return $script:AllingoLogFile
}

function Get-AllingoLogFile { [CmdletBinding()] param() return $script:AllingoLogFile }

function Write-AllingoLog {
    <# Một dòng ra console (màu theo mức) + tệp log; bí mật đã đăng ký bị che. #>
    [CmdletBinding()]
    param(
        [Parameter(Position = 0)][AllowEmptyString()][string]$Message,
        [ValidateSet('Info', 'Ok', 'Warn', 'Error', 'Step', 'Detail')][string]$Level = 'Info',
        [switch]$NoConsole
    )
    $msg = Protect-AllingoText $Message
    $stamp = Get-Date -Format 'HH:mm:ss'
    $tag = @{ Info = '   '; Ok = 'OK '; Warn = '!! '; Error = 'XX '; Step = '== '; Detail = '   ' }[$Level]
    $line = '[{0}] {1}{2}' -f $stamp, $tag, $msg
    if ($script:AllingoLogFile) {
        try { [IO.File]::AppendAllText($script:AllingoLogFile, $line + "`r`n", $script:Utf8NoBom) } catch { Write-Verbose "log: $_" }
    }
    if (-not $NoConsole) {
        $color = @{ Info = 'Gray'; Ok = 'Green'; Warn = 'Yellow'; Error = 'Red'; Step = 'Cyan'; Detail = 'DarkGray' }[$Level]
        Write-Host $line -ForegroundColor $color
    }
}

# ===================================================================================================== kết quả & bảng tóm tắt
function New-AllingoResultList {
    <# Danh sách kết quả cho bảng tóm tắt (List[object] – không bị PowerShell trải ra khi trả về). #>
    [OutputType([System.Collections.Generic.List[object]], [System.Object[]])]
    [CmdletBinding()]
    param()
    return , (New-Object System.Collections.Generic.List[object])
}

function Add-AllingoResult {
    <# Thêm một dòng cho bảng tóm tắt. Status: OK | CẢNH BÁO | LỖI | BỎ QUA | ĐÃ CÀI | ĐÃ CÓ #>
    [OutputType([System.Object[]])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$List, [Parameter(Mandatory)][string]$Item, [Parameter(Mandatory)][string]$Status, [string]$Detail = '')
    $List.Add([pscustomobject][ordered]@{ 'Hạng mục' = $Item; 'Trạng thái' = $Status; 'Chi tiết' = (Protect-AllingoText $Detail) })
    $level = switch -Regex ($Status) { '^(OK|ĐÃ)' { 'Ok' } '^CẢNH' { 'Warn' } '^LỖI' { 'Error' } default { 'Info' } }
    Write-AllingoLog ('{0}: {1}{2}' -f $Item, $Status, $(if ($Detail) { " – $Detail" } else { '' })) -Level $level
}

function Write-AllingoSummary {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$List, [string]$Title = 'Tóm tắt')
    $text = ($List | Format-Table -AutoSize -Wrap | Out-String -Width 160).TrimEnd()
    Write-AllingoLog '' -NoConsole
    Write-AllingoLog "==== $Title" -NoConsole
    foreach ($l in ($text -split "`r?`n")) { Write-AllingoLog $l -NoConsole }
    Write-Host ''
    Write-Host "==== $Title" -ForegroundColor Cyan
    Write-Host $text
}

# ===================================================================================================== quyền & môi trường
function Test-AllingoAdmin {
    [CmdletBinding()]
    param()
    ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ===================================================================================================== chạy tiến trình
function ConvertTo-AllingoWinArg {
    <# Trích dẫn một đối số theo quy tắc CommandLineToArgvW/MSVCRT (dấu " và \ trước "). #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([AllowEmptyString()][string]$Value)
    if ($Value -eq '') { return '""' }
    if ($Value -notmatch '[\s"]') { return $Value }
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.Append('"')
    $bs = 0
    foreach ($ch in $Value.ToCharArray()) {
        if ($ch -eq [char]'\') { $bs++; continue }
        if ($ch -eq [char]'"') {
            [void]$sb.Append([string]'\' * ($bs * 2 + 1)); [void]$sb.Append('"'); $bs = 0; continue
        }
        if ($bs -gt 0) { [void]$sb.Append([string]'\' * $bs); $bs = 0 }
        [void]$sb.Append($ch)
    }
    if ($bs -gt 0) { [void]$sb.Append([string]'\' * ($bs * 2)) }
    [void]$sb.Append('"')
    $sb.ToString()
}

function ConvertTo-BashLiteral {
    <#
    .SYNOPSIS
      Chuỗi → literal bash trong nháy đơn ('a'\''b') – dùng khi ghép đối số vào script bash chạy trong WSL.
    #>
    [CmdletBinding()]
    param([AllowEmptyString()][string]$Value)
    "'" + $Value.Replace("'", "'\''") + "'"
}

function Invoke-AllingoProcess {
    <#
      Chạy một chương trình, không cửa sổ, đọc stdout UTF-8 theo dòng (OnLine cho mỗi dòng) hoặc ghi stdout nhị phân ra tệp (OutFile);
      stdin = InputBytes (rồi đóng). Trả về ExitCode/Output/Error. TimeoutSec > 0 → hết giờ thì dừng tiến trình.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [string[]]$ArgumentList = @(),
        [byte[]]$InputBytes,
        [hashtable]$Environment,
        [int]$TimeoutSec = 0,
        [string]$OutFile,
        [scriptblock]$OnLine
    )
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $psi.Arguments = (@($ArgumentList | ForEach-Object { ConvertTo-AllingoWinArg $_ }) -join ' ')
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.RedirectStandardInput = $true
    if (-not $OutFile) { $psi.StandardOutputEncoding = $script:Utf8NoBom }
    $psi.StandardErrorEncoding = $script:Utf8NoBom
    if ($Environment) { foreach ($k in $Environment.Keys) { $psi.EnvironmentVariables[$k] = [string]$Environment[$k] } }
    # .NET Framework tạo StandardInput bằng Console.InputEncoding + AutoFlush → nếu bảng mã đó là UTF-8 CÓ BOM, BOM bị ghi vào stdin
    # ngay khi khởi động tiến trình. Tạm đổi sang UTF-8 không BOM (không có console – tác vụ theo lịch – thì bỏ qua).
    $prevIn = $null
    try {
        if ([Console]::InputEncoding.GetPreamble().Length -gt 0) { $prevIn = [Console]::InputEncoding; [Console]::InputEncoding = $script:Utf8NoBom }
    } catch { $prevIn = $null }
    try { $p = [System.Diagnostics.Process]::Start($psi) }
    finally { if ($prevIn) { try { [Console]::InputEncoding = $prevIn } catch { Write-Verbose "InputEncoding: $_" } } }
    $errTask = $p.StandardError.ReadToEndAsync()
    try {
        if ($InputBytes -and $InputBytes.Length -gt 0) { $p.StandardInput.BaseStream.Write($InputBytes, 0, $InputBytes.Length) }
        $p.StandardInput.Close()
    } catch { Write-Verbose "stdin: $_" }
    $deadline = if ($TimeoutSec -gt 0) { (Get-Date).AddSeconds($TimeoutSec) } else { $null }
    $lines = New-Object System.Collections.Generic.List[string]
    $timedOut = $false
    if ($OutFile) {
        $fs = [IO.File]::Create($OutFile)
        try {
            $copy = $p.StandardOutput.BaseStream.CopyToAsync($fs)
            $ms = if ($deadline) { [int][Math]::Max(1, ($deadline - (Get-Date)).TotalMilliseconds) } else { -1 }
            if (-not $copy.Wait($ms)) { $timedOut = $true }
        } finally { $fs.Close() }
    } else {
        while ($true) {
            $t = $p.StandardOutput.ReadLineAsync()
            $ms = if ($deadline) { [int][Math]::Max(1, ($deadline - (Get-Date)).TotalMilliseconds) } else { -1 }
            if (-not $t.Wait($ms)) { $timedOut = $true; break }
            $line = $t.Result
            if ($null -eq $line) { break }
            $lines.Add($line)
            if ($OnLine) { & $OnLine $line }
        }
    }
    if ($timedOut) {
        try { $p.Kill() } catch { Write-Verbose "kill: $_" }
    }
    $p.WaitForExit()
    $stderr = ''
    if ($errTask.Wait(5000)) { $stderr = $errTask.Result }
    $code = if ($timedOut) { 124 } else { $p.ExitCode }
    [pscustomobject]@{ ExitCode = $code; Output = $lines.ToArray(); Error = $stderr; TimedOut = $timedOut }
}

function Get-AllingoWslExe {
    [OutputType([System.String])]
    [CmdletBinding()]
    param()
    $sys = Join-Path $env:SystemRoot 'System32\wsl.exe'
    if (Test-Path -LiteralPath $sys) { return $sys }
    $pf = Join-Path $env:ProgramFiles 'WSL\wsl.exe'
    if (Test-Path -LiteralPath $pf) { return $pf }
    return 'wsl.exe'
}

function Invoke-AllingoWslExe {
    <# wsl.exe với WSL_UTF8=1 (đầu ra của chính wsl.exe là UTF-8 thay vì UTF-16). #>
    [CmdletBinding()]
    param([string[]]$ArgumentList, [int]$TimeoutSec = 120)
    Invoke-AllingoProcess -FilePath (Get-AllingoWslExe) -ArgumentList $ArgumentList -Environment @{ WSL_UTF8 = '1' } -TimeoutSec $TimeoutSec
}

function Invoke-AllingoWsl {
    <#
      Chạy một script bash trong distro. Script đi qua biến môi trường ALLINGO_SH (base64, chuyển vào WSL bằng WSLENV) và được
      `eval` – không phụ thuộc cách PowerShell 5.1 trích dẫn đối số; đối số -Arguments thành `set -- '…'` (literal bash);
      dữ liệu/bí mật đi qua stdin (-InputText/-InputBytes), không nằm trên dòng lệnh hay trong log.
      -Stream: in từng dòng ra log (che bí mật). Lỗi tạm của WSL (vd "Failed to attach disk" khi ổ USB chậm) → thử lại.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]$Settings,
        [Parameter(Mandatory)][string]$Script,
        [string[]]$Arguments = @(),
        [string]$User = 'root',
        [AllowEmptyString()][string]$InputText,
        [byte[]]$InputBytes,
        [int]$TimeoutSec = 0,
        [string]$OutFile,
        [switch]$Stream,
        [switch]$AllowFail,
        [string]$Description = '',
        [int]$Retry = 3
    )
    $setArgs = 'set --'
    foreach ($a in $Arguments) { $setArgs += ' ' + (ConvertTo-BashLiteral $a) }
    $full = $setArgs + "`n" + ($Script -replace "`r`n", "`n")
    $b64 = [Convert]::ToBase64String($script:Utf8NoBom.GetBytes($full))
    $wslenv = 'ALLINGO_SH/u'
    if ($env:WSLENV) { $wslenv = $env:WSLENV + ':' + $wslenv }
    $envs = @{ ALLINGO_SH = $b64; WSLENV = $wslenv; WSL_UTF8 = '1' }
    $argList = @('-d', $Settings.DistroName, '-u', $User, '--exec', '/bin/bash', '-c', 'eval "$(printf %s "$ALLINGO_SH" | base64 -d)"')
    if ($PSBoundParameters.ContainsKey('InputText') -and $null -ne $InputText) { $InputBytes = $script:Utf8NoBom.GetBytes(($InputText -replace "`r`n", "`n")) }
    $onLine = $null
    if ($Stream) { $onLine = { param($l) Write-AllingoLog $l -Level Detail } }
    $attempt = 0
    while ($true) {
        $attempt++
        $r = Invoke-AllingoProcess -FilePath (Get-AllingoWslExe) -ArgumentList $argList -Environment $envs -InputBytes $InputBytes `
            -TimeoutSec $TimeoutSec -OutFile $OutFile -OnLine $onLine
        $transient = ($r.ExitCode -ne 0 -and $r.Output.Count -eq 0 -and
            $r.Error -match '(?i)attach disk|Wsl/Service|ERROR_SHARING_VIOLATION|E_UNEXPECTED|HCS_E_|The remote procedure call failed|Catastrophic failure')
        if (-not $transient -or $attempt -gt $Retry) { break }
        Write-AllingoLog ("WSL chưa sẵn sàng ({0}) – thử lại sau 10 giây ({1}/{2})" -f (($r.Error -split "`n")[0]).Trim(), $attempt, $Retry) -Level Warn
        Start-Sleep -Seconds 10
    }
    if ($r.Error -and ($Stream -or ($r.ExitCode -ne 0 -and -not $AllowFail))) {
        foreach ($l in ($r.Error -split "`r?`n")) { if ($l.Trim()) { Write-AllingoLog $l -Level Detail } }
    }
    if ($r.ExitCode -ne 0 -and -not $AllowFail) {
        $what = if ($Description) { $Description } else { 'lệnh trong WSL' }
        throw ("{0} lỗi (mã {1}){2}" -f $what, $r.ExitCode, $(if ($r.TimedOut) { ' – hết thời gian chờ' } else { '' }))
    }
    return $r
}

# ===================================================================================================== WSL
function Get-AllingoWslVersion {
    <# Phiên bản WSL (Store) từ `wsl --version`; $null nếu là bản WSL đi kèm Windows (không có --version). #>
    [OutputType([System.Version])]
    [CmdletBinding()]
    param()
    try { $r = Invoke-AllingoWslExe -ArgumentList @('--version') -TimeoutSec 60 } catch { return $null }
    if ($r.ExitCode -ne 0 -or $r.Output.Count -eq 0) { return $null }
    $m = [regex]::Match(($r.Output | Select-Object -First 1), '(\d+\.\d+\.\d+(\.\d+)?)')
    if ($m.Success) { return [version]$m.Groups[1].Value }
    return $null
}

function Get-AllingoWslDistro {
    <# Danh sách distro: Name, State (Running/Stopped/…), Version – đọc `wsl -l -v` (UTF-8 nhờ WSL_UTF8). #>
    [CmdletBinding()]
    param()
    $r = Invoke-AllingoWslExe -ArgumentList @('-l', '-v') -TimeoutSec 60
    $list = @()
    foreach ($l in $r.Output | Select-Object -Skip 1) {
        $t = ($l -replace '^\s*\*?\s*', '').Trim()
        if (-not $t) { continue }
        $parts = $t -split '\s+'
        if ($parts.Count -ge 3) { $list += [pscustomobject]@{ Name = $parts[0]; State = $parts[1]; Version = $parts[2] } }
    }
    return $list
}

function Get-AllingoDistroState {
    <# 'Running' | 'Stopped' | 'NotFound' – dùng `wsl -l -q` / `wsl -l --running -q` (chỉ tên, không phụ thuộc ngôn ngữ Windows). #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Name)
    $all = Invoke-AllingoWslExe -ArgumentList @('-l', '-q') -TimeoutSec 60
    $names = @($all.Output | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if ($names -notcontains $Name) { return 'NotFound' }
    $run = Invoke-AllingoWslExe -ArgumentList @('-l', '--running', '-q') -TimeoutSec 60
    $running = @($run.Output | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if ($running -contains $Name) { return 'Running' }
    return 'Stopped'
}

function Get-AllingoWslIp {
    <# IPv4 của eth0 trong VM WSL (NAT) – upstream của Caddy cho Windows. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $sh = @'
ip -4 -o addr show dev eth0 2>/dev/null | awk '{split($4,a,"/"); print a[1]; exit}' | grep . || hostname -I | tr ' ' '\n' | grep -vE '^(172\.17\.|10\.231\.)' | grep -E '^[0-9.]+$' | head -n 1
'@
    $r = Invoke-AllingoWsl -Settings $Settings -Script $sh -AllowFail -Retry 2 -TimeoutSec 60
    $ip = ($r.Output | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1)
    return $ip
}

function ConvertTo-AllingoWslPath {
    <# Đường dẫn Windows → /mnt/<ổ>/… (automount mặc định). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path)
    $full = [IO.Path]::GetFullPath($Path)
    if ($full -notmatch '^([A-Za-z]):\\(.*)$') { throw "Không đổi được sang đường dẫn WSL: $Path" }
    '/mnt/' + $Matches[1].ToLowerInvariant() + '/' + ($Matches[2] -replace '\\', '/')
}

function Start-AllingoKeepalive {
    <# Bật tác vụ keepalive (đã đăng ký) – không có thì chạy wsl.exe … allingo-keepalive ẩn. #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $task = Get-ScheduledTask -TaskName $Settings.TaskKeepalive -ErrorAction SilentlyContinue
    if ($task) {
        if ($task.State -ne 'Running') { Start-ScheduledTask -TaskName $Settings.TaskKeepalive }
        return 'task'
    }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = Get-AllingoWslExe
    $psi.Arguments = "-d $($Settings.DistroName) -u root --exec /usr/local/bin/allingo-keepalive"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    [void][System.Diagnostics.Process]::Start($psi)
    return 'process'
}

function Get-AllingoKeepaliveAge {
    <# Số giây từ nhịp tim keepalive cuối (distro phải đang chạy); -1 nếu không có. #>
    [OutputType([System.Int32])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $r = Invoke-AllingoWsl -Settings $Settings -Script 'if [ -s /run/allingo-keepalive.heartbeat ]; then echo $(( $(date +%s) - $(cat /run/allingo-keepalive.heartbeat) )); else echo -1; fi' -AllowFail -TimeoutSec 60
    $v = $r.Output | Select-Object -Last 1
    if ($v -match '^-?\d+$') { return [int]$v }
    return -1
}

function Wait-AllingoDocker {
    <# Chờ dockerd trong distro trả lời (systemd khởi động Docker sau khi distro chạy). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [int]$TimeoutSec = 180)
    $sh = 'for i in $(seq 1 ' + [int]($TimeoutSec / 3) + '); do docker info >/dev/null 2>&1 && { echo ok; exit 0; }; sleep 3; done; exit 1'
    $r = Invoke-AllingoWsl -Settings $Settings -Script $sh -AllowFail -TimeoutSec ($TimeoutSec + 60)
    return ($r.ExitCode -eq 0)
}

function Invoke-AllingoKit {
    <# Chạy một script của bộ kit trong WSL (người dùng allingo, thư mục KitDir), in log trực tiếp. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Command, [string[]]$Arguments = @(),
        [int]$TimeoutSec = 0, [switch]$AllowFail, [string]$Description)
    $sh = 'cd ' + (ConvertTo-BashLiteral $Settings.KitDir) + ' && exec 2>&1 && exec ' + $Command + ' "$@"'
    $desc = if ($Description) { $Description } else { $Command }
    Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script $sh -Arguments $Arguments -Stream -TimeoutSec $TimeoutSec -AllowFail:$AllowFail -Description $desc
}

function Read-AllingoWslFile {
    <# Nội dung một tệp trong distro (root) – không ghi log (có thể chứa bí mật). $null nếu không có. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Path)
    $r = Invoke-AllingoWsl -Settings $Settings -Script 'if [ -f "$1" ]; then cat "$1"; else exit 3; fi' -Arguments @($Path) -AllowFail -TimeoutSec 60
    if ($r.ExitCode -ne 0) { return $null }
    return ($r.Output -join "`n")
}

function Write-AllingoWslFile {
    <# Ghi tệp trong distro qua stdin (không qua dòng lệnh), quyền + chủ sở hữu, thay thế nguyên tử. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][AllowEmptyString()][string]$Content,
        [string]$Mode = '0600', [string]$Owner = 'allingo:allingo')
    $text = ($Content -replace "`r`n", "`n")
    if (-not $text.EndsWith("`n")) { $text += "`n" }
    $sh = 'set -e; umask 077; d="$(dirname "$1")"; mkdir -p "$d"; t="$(mktemp "$d/.wr.XXXXXX")"; cat >"$t"; chmod "$2" "$t"; chown "$3" "$t"; mv -f "$t" "$1"'
    [void](Invoke-AllingoWsl -Settings $Settings -Script $sh -Arguments @($Path, $Mode, $Owner) -InputText $text -TimeoutSec 60 -Description "ghi $Path")
}

# ===================================================================================================== phiên bản
function ConvertTo-AllingoSemVer {
    <# 'v1.2.3-rc.1' → Major/Minor/Patch/Pre; $null nếu không hợp lệ. #>
    [CmdletBinding()]
    param([AllowEmptyString()][string]$Version)
    if (-not $Version) { return $null }
    $m = [regex]::Match($Version.Trim(), '^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$')
    if (-not $m.Success) { return $null }
    [pscustomobject]@{
        Major = [int]$m.Groups[1].Value; Minor = [int]$m.Groups[2].Value; Patch = [int]$m.Groups[3].Value
        Pre = $(if ($m.Groups[4].Success) { $m.Groups[4].Value } else { '' })
    }
}

function Compare-AllingoVersion {
    <# So hai phiên bản theo SemVer 2.0 (bản có -pre nhỏ hơn bản chính thức): -1 / 0 / 1. Lỗi nếu không hợp lệ. #>
    [OutputType([System.Int32])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$A, [Parameter(Mandatory)][string]$B)
    $x = ConvertTo-AllingoSemVer $A
    $y = ConvertTo-AllingoSemVer $B
    if (-not $x) { throw "Phiên bản không hợp lệ: $A" }
    if (-not $y) { throw "Phiên bản không hợp lệ: $B" }
    foreach ($k in 'Major', 'Minor', 'Patch') {
        if ($x.$k -lt $y.$k) { return -1 }
        if ($x.$k -gt $y.$k) { return 1 }
    }
    if ($x.Pre -eq $y.Pre) { return 0 }
    if (-not $x.Pre) { return 1 }
    if (-not $y.Pre) { return -1 }
    $xa = $x.Pre -split '\.'
    $ya = $y.Pre -split '\.'
    for ($i = 0; $i -lt [Math]::Max($xa.Count, $ya.Count); $i++) {
        if ($i -ge $xa.Count) { return -1 }
        if ($i -ge $ya.Count) { return 1 }
        $xi = $xa[$i]; $yi = $ya[$i]
        $xn = $xi -match '^\d+$'; $yn = $yi -match '^\d+$'
        if ($xn -and $yn) {
            if ([long]$xi -lt [long]$yi) { return -1 }
            if ([long]$xi -gt [long]$yi) { return 1 }
        } elseif ($xn) { return -1 }
        elseif ($yn) { return 1 }
        else {
            $c = [string]::CompareOrdinal($xi, $yi)
            if ($c -lt 0) { return -1 }
            if ($c -gt 0) { return 1 }
        }
    }
    return 0
}

# ===================================================================================================== checksum
function Get-AllingoSha256 {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path)
    (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Test-AllingoSha256 {
    [OutputType([System.Boolean])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Expected)
    if (-not (Test-Path -LiteralPath $Path)) { return $false }
    return ((Get-AllingoSha256 -Path $Path) -eq $Expected.Trim().ToLowerInvariant())
}

function Read-AllingoChecksumFile {
    <# Tệp kiểu sha256sum ("<hash>  <đường dẫn>" hoặc "<hash> *<đường dẫn>") → hashtable đường dẫn → hash. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path)
    $map = [ordered]@{}
    foreach ($l in [IO.File]::ReadAllLines($Path, $script:Utf8NoBom)) {
        $t = $l.Trim()
        if (-not $t -or $t.StartsWith('#')) { continue }
        $m = [regex]::Match($t, '^([0-9a-fA-F]{64})\s+\*?(.+)$')
        if (-not $m.Success) { throw "Dòng checksum sai định dạng: $t" }
        $map[$m.Groups[2].Value.Trim()] = $m.Groups[1].Value.ToLowerInvariant()
    }
    return $map
}

function Test-AllingoKitChecksum {
    <# Kiểm mọi tệp trong CHECKSUMS.sha256 của thư mục kit đã giải nén. Trả về danh sách lỗi (rỗng = khớp). #>
    [OutputType([System.Object[]])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Root)
    $sumFile = Join-Path $Root 'CHECKSUMS.sha256'
    if (-not (Test-Path -LiteralPath $sumFile)) { return @('Thiếu CHECKSUMS.sha256') }
    $errors = @()
    $map = Read-AllingoChecksumFile -Path $sumFile
    foreach ($rel in $map.Keys) {
        $p = Join-Path $Root ($rel -replace '/', '\')
        if (-not (Test-Path -LiteralPath $p)) { $errors += "Thiếu tệp: $rel"; continue }
        if ((Get-AllingoSha256 -Path $p) -ne $map[$rel]) { $errors += "Sai checksum: $rel" }
    }
    $listed = @{}
    foreach ($k in $map.Keys) { $listed[$k] = $true }
    Get-ChildItem -LiteralPath $Root -Recurse -File | ForEach-Object {
        $rel = $_.FullName.Substring($Root.TrimEnd('\').Length + 1) -replace '\\', '/'
        if ($rel -ne 'CHECKSUMS.sha256' -and -not $listed.ContainsKey($rel)) { $errors += "Tệp lạ (không có trong CHECKSUMS): $rel" }
    }
    return $errors
}

# ===================================================================================================== release.json
function Read-AllingoRelease {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { throw "Không thấy $Path" }
    Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Find-AllingoKitRoot {
    <# Thư mục chứa infra/ của bộ triển khai: <bộ đã giải nén>\kit, hoặc gốc repo khi chạy script từ mã nguồn. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ScriptRoot)
    $zipKit = Join-Path (Split-Path -Parent $ScriptRoot) 'kit'
    if (Test-Path -LiteralPath (Join-Path $zipKit 'infra\vps\compose.prod.yml')) { return $zipKit }
    $repo = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $ScriptRoot))
    if (Test-Path -LiteralPath (Join-Path $repo 'infra\vps\compose.prod.yml')) { return $repo }
    throw "Không thấy bộ triển khai (kit\infra\vps) cạnh $ScriptRoot"
}

function Find-AllingoReleaseFile {
    <# release.json của bộ đã giải nén; chạy từ repo → infra\windows-server\release.base.json (chỉ đủ cho Install). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ScriptRoot)
    $zip = Join-Path (Split-Path -Parent $ScriptRoot) 'release.json'
    if (Test-Path -LiteralPath $zip) { return $zip }
    $base = Join-Path (Split-Path -Parent $ScriptRoot) 'release.base.json'
    if (Test-Path -LiteralPath $base) { return $base }
    throw "Không thấy release.json cạnh $ScriptRoot"
}

function Test-AllingoRelease {
    <# Kiểm cấu trúc release.json (schema_version 1). -InstallOnly: chỉ phần Install cần (WSL, Ubuntu, Caddy, Docker). Trả về danh sách lỗi. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Release, [switch]$InstallOnly)
    $errors = @()
    $has = { param($o, $n) $null -ne $o -and $o.PSObject.Properties.Name -contains $n -and $null -ne $o.$n -and "$($o.$n)" -ne '' }
    $sha = '^[0-9a-f]{64}$'
    if (-not (& $has $Release 'schema_version') -or [int]$Release.schema_version -ne 1) { $errors += 'schema_version phải là 1' }
    if (-not $InstallOnly) {
        if (-not (& $has $Release 'version') -or -not (ConvertTo-AllingoSemVer $Release.version)) { $errors += 'version không phải SemVer' }
        if (-not (& $has $Release 'git_tag')) { $errors += 'thiếu git_tag' }
        if ((& $has $Release 'git_commit') -and $Release.git_commit -cnotmatch '^[0-9a-f]{40}$') { $errors += 'git_commit phải là SHA-1 40 ký tự' }
        if (-not (& $has $Release 'repository') -or $Release.repository -notmatch '^https://github\.com/[^/]+/[^/]+$') { $errors += 'repository phải là https://github.com/<chủ>/<repo>' }
        if (-not (& $has $Release 'images')) { $errors += 'thiếu images' }
    }
    if ($InstallOnly -or -not (& $has $Release 'images')) { Write-Verbose 'bỏ qua kiểm images' }
    else {
        $img = $Release.images
        if (-not (& $has $img 'prefix') -or $img.prefix -cnotmatch '^[a-z0-9.-]+(:\d+)?(/[a-z0-9._-]+)+$') { $errors += 'images.prefix không hợp lệ (chữ thường, vd ghcr.io/chu)' }
        if (-not (& $has $img 'tag') -or $img.tag -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$') { $errors += 'images.tag không hợp lệ' }
        foreach ($svc in 'api', 'web', 'cms', 'tools') {
            if (-not (& $has $img $svc)) { $errors += "thiếu images.$svc"; continue }
            $s = $img.$svc
            if (-not (& $has $s 'ref') -or $s.ref -cnotmatch '^[a-z0-9.-]+(:\d+)?(/[a-z0-9._-]+)+:[A-Za-z0-9._-]+$') { $errors += "images.$svc.ref không hợp lệ" }
            if ((& $has $s 'digest') -and $s.digest -cnotmatch '^sha256:[0-9a-f]{64}$') { $errors += "images.$svc.digest không hợp lệ" }
        }
    }
    if (-not (& $has $Release 'requirements') -or -not (& $has $Release.requirements 'min_wsl_version')) { $errors += 'thiếu requirements.min_wsl_version' }
    elseif (-not ($Release.requirements.min_wsl_version -as [version])) { $errors += 'requirements.min_wsl_version không hợp lệ' }
    foreach ($dl in @(@('ubuntu_rootfs', 'url', 'sha256'), @('caddy', 'url', 'sha256'))) {
        $o = $Release.($dl[0])
        if (-not (& $has $Release $dl[0])) { $errors += "thiếu $($dl[0])"; continue }
        if (-not (& $has $o 'url') -or $o.url -notmatch '^https://') { $errors += "$($dl[0]).url phải là https" }
        if (-not (& $has $o 'sha256') -or $o.sha256 -cnotmatch $sha) { $errors += "$($dl[0]).sha256 không hợp lệ" }
    }
    if ((& $has $Release 'caddy') -and -not (& $has $Release.caddy 'version')) { $errors += 'thiếu caddy.version' }
    if ((& $has $Release 'wsl') -and (& $has $Release.wsl 'msi')) {
        if ($Release.wsl.msi.url -notmatch '^https://' -or $Release.wsl.msi.sha256 -cnotmatch $sha) { $errors += 'wsl.msi.url/sha256 không hợp lệ' }
    }
    if (-not (& $has $Release 'docker') -or -not (& $has $Release.docker 'apt_url') -or $Release.docker.apt_url -notmatch '^https://') { $errors += 'thiếu docker.apt_url (https)' }
    elseif (-not (& $has $Release.docker 'gpg_fingerprint') -or $Release.docker.gpg_fingerprint -cnotmatch '^[0-9A-F]{40}$') { $errors += 'docker.gpg_fingerprint phải là 40 ký tự hex HOA' }
    return $errors
}

# ===================================================================================================== .wslconfig
function New-AllingoWslConfig {
    <#
      Nội dung .wslconfig cho máy chủ: không tắt VM/distro khi rảnh (vmIdleTimeout=-1, instanceIdleTimeout=-1), RAM cho WSL = tổng
      trừ phần giữ cho Windows (≥ 4 GB hoặc 20 %), swap = 25 % RAM WSL (2–8 GB), toàn bộ nhân logic (Windows chỉ chạy Caddy).
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$TotalMemoryGB, [Parameter(Mandatory)][int]$LogicalProcessors, [string]$SwapFile)
    $reserve = [Math]::Max(4, [int][Math]::Ceiling($TotalMemoryGB * 0.2))
    $mem = [Math]::Max(2, $TotalMemoryGB - $reserve)
    $swap = [Math]::Min(8, [Math]::Max(2, [int][Math]::Floor($mem / 4)))
    $procs = [Math]::Max(1, $LogicalProcessors)
    $lines = @(
        '# Allingo (ADR-0057) – Install-AllingoPrereqs.ps1 sinh. Đổi tệp này cần `wsl --shutdown` (dừng dịch vụ vài phút).',
        '[wsl2]',
        "memory=${mem}GB",
        "processors=$procs",
        "swap=${swap}GB"
    )
    if ($SwapFile) { $lines += ('swapFile=' + ($SwapFile -replace '\\', '\\')) }
    $lines += @(
        '# Không tắt VM khi không còn distro nào chạy (mặc định 60 s)',
        'vmIdleTimeout=-1',
        'localhostForwarding=true',
        '',
        '[general]',
        '# Không tắt distro khi không còn tiến trình wsl.exe gắn vào (keepalive vẫn là cơ chế chính – có báo cáo WSL 2.5.x bỏ qua)',
        'instanceIdleTimeout=-1'
    )
    return (($lines -join "`r`n") + "`r`n")
}

# ===================================================================================================== env & caddy.env
function ConvertFrom-AllingoEnvText {
    <# KEY=VALUE theo dòng (bỏ chú thích/dòng trống; dòng sau thắng; bỏ nháy bao ngoài) – cùng ngữ nghĩa env_get của lib.sh. #>
    [CmdletBinding()]
    param([AllowEmptyString()][string]$Text)
    $map = [ordered]@{}
    if (-not $Text) { return $map }
    foreach ($l in ($Text -split "`r?`n")) {
        $m = [regex]::Match($l, '^([A-Za-z_][A-Za-z0-9_]*)=(.*)$')
        if (-not $m.Success) { continue }
        $v = $m.Groups[2].Value
        if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) { $v = $v.Substring(1, $v.Length - 2) }
        $map[$m.Groups[1].Value] = $v
    }
    return $map
}

function Set-AllingoEnvValue {
    <# Đặt KEY=VALUE trong văn bản env: thay dòng KEY= cuối cùng (giữ vị trí), chưa có thì thêm cuối. Giá trị không được có xuống dòng. #>
    [CmdletBinding()]
    param([AllowEmptyString()][string]$Text, [Parameter(Mandatory)][string]$Key, [AllowEmptyString()][string]$Value)
    if ($Key -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { throw "Tên khoá env không hợp lệ: $Key" }
    if ($Value -match "[`r`n]") { throw "Giá trị của $Key không được chứa xuống dòng" }
    $lines = New-Object System.Collections.Generic.List[string]
    if ($Text) { foreach ($l in ($Text -replace "`r`n", "`n").TrimEnd("`n") -split "`n") { $lines.Add($l) } }
    $idx = -1
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match ('^' + [regex]::Escape($Key) + '=')) { $idx = $i } }
    if ($idx -ge 0) { $lines[$idx] = "$Key=$Value" } else { $lines.Add("$Key=$Value") }
    return (($lines -join "`n") + "`n")
}

function Get-AllingoMissingEnvKey {
    <# Khoá có trong tệp mẫu (.env.example) mà tệp env hiện tại chưa có – kèm dòng mặc định. #>
    [CmdletBinding()]
    param([AllowEmptyString()][string]$ExampleText, [AllowEmptyString()][string]$CurrentText)
    $cur = ConvertFrom-AllingoEnvText $CurrentText
    $out = @()
    foreach ($l in ($ExampleText -split "`r?`n")) {
        $m = [regex]::Match($l, '^([A-Za-z_][A-Za-z0-9_]*)=(.*)$')
        if ($m.Success -and -not $cur.Contains($m.Groups[1].Value)) {
            $out += [pscustomobject]@{ Key = $m.Groups[1].Value; Default = $m.Groups[2].Value; NeedsFill = ($m.Groups[2].Value -match '__FILL_ME__') }
        }
    }
    return $out
}

function ConvertTo-AllingoCaddyPath {
    <# Đường dẫn Windows cho Caddyfile: dấu "/" (D:/Allingo/downloads). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path)
    ([IO.Path]::GetFullPath($Path)).TrimEnd('\') -replace '\\', '/'
}

function Get-AllingoCaddyEnvValue {
    <# Bộ biến cho Caddyfile.windows (thứ tự cố định). #>
    [OutputType([System.Collections.Specialized.OrderedDictionary])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Domain, [Parameter(Mandatory)][string]$Upstream,
        [Parameter(Mandatory)][string]$Tls)
    $suffix = ''
    if ($Settings.HttpsPort -ne 443) { $suffix = ':' + $Settings.HttpsPort }
    [System.Collections.Specialized.OrderedDictionary][ordered]@{
        DOMAIN                     = $Domain
        CADDY_TLS                  = $Tls
        ALLINGO_UPSTREAM           = $Upstream
        ALLINGO_WEB_PORT           = [string]$Settings.Ports.Web
        ALLINGO_API_PORT           = [string]$Settings.Ports.Api
        ALLINGO_CMS_PORT           = [string]$Settings.Ports.Cms
        ALLINGO_S3_PORT            = [string]$Settings.Ports.S3
        ALLINGO_S3WEB_PORT         = [string]$Settings.Ports.S3Web
        ALLINGO_HTTP_PORT          = [string]$Settings.HttpPort
        ALLINGO_HTTPS_PORT         = [string]$Settings.HttpsPort
        ALLINGO_PUBLIC_PORT_SUFFIX = $suffix
        ALLINGO_DOWNLOADS          = ConvertTo-AllingoCaddyPath $Settings.DownloadsDir
        ALLINGO_CADDY_DIR          = ConvertTo-AllingoCaddyPath $Settings.CaddyDir
        ALLINGO_CADDY_DATA         = ConvertTo-AllingoCaddyPath (Join-Path $Settings.CaddyDir 'data')
        ALLINGO_LOG_DIR            = ConvertTo-AllingoCaddyPath $Settings.LogDir
        CADDY_ADMIN                = $Settings.CaddyAdmin
        S3_MEDIA_BUCKET            = 'allingo-media'
    }
}

function New-AllingoCaddyEnv {
    <# Văn bản caddy.env (định dạng --envfile của Caddy: KEY=VALUE, không nháy). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][System.Collections.IDictionary]$Values)
    $lines = @('# Allingo – biến cho Caddyfile.windows (Deploy-AllingoFirst.ps1 ghi; watchdog cập nhật ALLINGO_UPSTREAM khi IP WSL đổi)')
    foreach ($k in $Values.Keys) {
        $v = [string]$Values[$k]
        if ($v -match "[`r`n]") { throw "Giá trị $k có xuống dòng" }
        $lines += "$k=$v"
    }
    return (($lines -join "`r`n") + "`r`n")
}

# ===================================================================================================== manifest.json (APK)
function New-AllingoApkManifest {
    <# manifest.json của thư mục tải về: { android: { version, file, url, size, sha256, published_at, notes } } – giữ các khoá khác. #>
    [CmdletBinding()]
    param($Existing, [Parameter(Mandatory)][string]$Version, [Parameter(Mandatory)][string]$File, [Parameter(Mandatory)][long]$Size,
        [Parameter(Mandatory)][string]$Sha256, [Parameter(Mandatory)][datetime]$PublishedAt, [AllowEmptyString()][string]$Notes = '')
    # Cùng ràng buộc với trang Tải ứng dụng (apps/web features/download/manifest.ts – APP_VERSION_RE của @allingo/schemas)
    if ($Version -notmatch '^\d{1,4}\.\d{1,4}\.\d{1,6}$') { throw "version APK phải dạng x.y.z (nhận $Version)" }
    if ($Sha256 -cnotmatch '^[0-9a-f]{64}$') { throw 'sha256 phải là 64 ký tự hex thường' }
    if ($File -notmatch '^[A-Za-z0-9._-]+\.apk$') { throw "Tên tệp APK không hợp lệ: $File" }
    $out = [ordered]@{ schema_version = 1 }
    if ($Existing) {
        foreach ($p in $Existing.PSObject.Properties) { if ($p.Name -notin @('schema_version', 'android', 'updated_at')) { $out[$p.Name] = $p.Value } }
    }
    $out['updated_at'] = $PublishedAt.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    $out['android'] = [ordered]@{
        version      = $Version
        file         = $File
        url          = "/downloads/$File"
        size         = $Size
        sha256       = $Sha256
        published_at = $PublishedAt.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        notes        = $Notes
    }
    return $out
}

# ===================================================================================================== tệp
function Write-AllingoTextFile {
    <# Ghi UTF-8 không BOM, thay thế nguyên tử (tệp tạm + Move). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][AllowEmptyString()][string]$Text)
    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $tmp = "$Path.tmp-$PID"
    [IO.File]::WriteAllText($tmp, $Text, $script:Utf8NoBom)
    Move-Item -LiteralPath $tmp -Destination $Path -Force
}

function ConvertTo-AllingoJson {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$InputObject)
    ($InputObject | ConvertTo-Json -Depth 10)
}

function Set-AllingoPrivateAcl {
    <#
      Thư mục chỉ Administrators + SYSTEM (và người dùng hiện tại khi -IncludeCurrentUser – chạy thử không admin): bỏ quyền kế thừa,
      cấp FullControl theo SID bằng icacls (không cần tra tên trong domain – Set-Acl lỗi khi máy mất quan hệ tin cậy với domain).
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path, [switch]$IncludeCurrentUser)
    if (-not (Test-Path -LiteralPath $Path)) { New-Item -ItemType Directory -Path $Path -Force | Out-Null }
    $a = @($Path, '/inheritance:r', '/grant:r', '*S-1-5-32-544:(OI)(CI)F', '/grant:r', '*S-1-5-18:(OI)(CI)F')
    if ($IncludeCurrentUser) { $a += @('/grant:r', ('*{0}:(OI)(CI)F' -f [Security.Principal.WindowsIdentity]::GetCurrent().User.Value)) }
    $r = Invoke-AllingoProcess -FilePath (Join-Path $env:SystemRoot 'System32\icacls.exe') -ArgumentList $a -TimeoutSec 60
    if ($r.ExitCode -ne 0) { throw "icacls $Path lỗi: $(($r.Output + $r.Error) -join ' ')" }
    if (Test-AllingoAdmin) {
        [void](Invoke-AllingoProcess -FilePath (Join-Path $env:SystemRoot 'System32\icacls.exe') -ArgumentList @($Path, '/setowner', '*S-1-5-32-544') -TimeoutSec 60)
    }
}
function Save-AllingoDownload {
    <# Tải tệp (curl.exe, thử lại) vào bộ nhớ đệm và kiểm SHA-256; đã có và khớp → dùng lại. Sai checksum → xoá + lỗi. #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Url, [Parameter(Mandatory)][string]$Destination, [Parameter(Mandatory)][string]$Sha256)
    if (Test-AllingoSha256 -Path $Destination -Expected $Sha256) { Write-AllingoLog "Đã có (khớp SHA-256): $Destination"; return $Destination }
    $dir = Split-Path -Parent $Destination
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $part = "$Destination.part"
    Write-AllingoLog "Tải $Url"
    $r = Invoke-AllingoProcess -FilePath (Get-AllingoCurlExe) -ArgumentList @('-fL', '--retry', '3', '--retry-delay', '5', '--connect-timeout', '30', '-sS', '-o', $part, $Url)
    if ($r.ExitCode -ne 0) { Remove-Item -LiteralPath $part -ErrorAction SilentlyContinue; throw "Tải lỗi ($($r.ExitCode)): $Url $($r.Error)" }
    $got = Get-AllingoSha256 -Path $part
    if ($got -ne $Sha256.ToLowerInvariant()) {
        Remove-Item -LiteralPath $part -ErrorAction SilentlyContinue
        throw "SHA-256 không khớp cho $Url (nhận $got, cần $Sha256) – đã xoá tệp tải về"
    }
    Move-Item -LiteralPath $part -Destination $Destination -Force
    Write-AllingoLog "Đã tải + kiểm SHA-256: $Destination" -Level Ok
    return $Destination
}

# ===================================================================================================== HTTP
function Get-AllingoCurlExe {
    [OutputType([System.String])]
    [CmdletBinding()]
    param()
    $c = Join-Path $env:SystemRoot 'System32\curl.exe'
    if (Test-Path -LiteralPath $c) { return $c }
    return 'curl.exe'
}

function Invoke-AllingoHttp {
    <# GET bằng curl.exe (không phải alias curl của PowerShell): --resolve host:cổng:IP, -k cho CA nội bộ. Trả Code/Body/Location. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Url, [string]$ResolveIp, [switch]$Insecure, [int]$TimeoutSec = 20, [switch]$Head)
    $a = @('-sS', '--max-time', [string]$TimeoutSec, '-o', '-', '-w', "`n__ALLINGO__%{http_code} %{redirect_url}")
    if ($Head) { $a = @('-sS', '-I', '--max-time', [string]$TimeoutSec, '-o', '-', '-w', "`n__ALLINGO__%{http_code} %{redirect_url}") }
    if ($Insecure) { $a += '-k' }
    if ($ResolveIp) {
        $u = [Uri]$Url
        $a += @('--resolve', ('{0}:{1}:{2}' -f $u.Host, $u.Port, $ResolveIp))
    }
    $a += $Url
    $r = Invoke-AllingoProcess -FilePath (Get-AllingoCurlExe) -ArgumentList $a -TimeoutSec ($TimeoutSec + 10)
    $all = $r.Output -join "`n"
    $code = 0; $loc = ''
    $m = [regex]::Match($all, '__ALLINGO__(\d{3}) ?(.*)$')
    if ($m.Success) { $code = [int]$m.Groups[1].Value; $loc = $m.Groups[2].Value.Trim(); $all = $all.Substring(0, $m.Index) }
    [pscustomobject]@{ Code = $code; Body = $all; Location = $loc; Error = $r.Error.Trim() }
}

# ===================================================================================================== cấu hình triển khai
function Import-AllingoConfig {
    <# -ConfigFile: .psd1 (Import-PowerShellDataFile) hoặc .json → hashtable (khoá không phân biệt hoa thường). #>
    [OutputType([System.Collections.Hashtable])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { throw "Không thấy tệp cấu hình $Path" }
    $h = @{}
    switch -Regex ($Path) {
        '\.psd1$' { $data = Import-PowerShellDataFile -LiteralPath $Path; foreach ($k in $data.Keys) { $h[$k] = $data[$k] } }
        '\.json$' { $obj = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($p in $obj.PSObject.Properties) { $h[$p.Name] = $p.Value } }
        default { throw 'Tệp cấu hình phải là .psd1 hoặc .json' }
    }
    return $h
}

function Test-AllingoConfig {
    <# Kiểm cấu hình triển khai (tên miền, email…). Trả về danh sách lỗi. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Config)
    $errors = @()
    $email = '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    if (-not $Config.Domain -or $Config.Domain -cnotmatch '^[a-z0-9.-]+\.[a-z]{2,}$') { $errors += 'Domain không hợp lệ (chữ thường, vd allingo.vn)' }
    if ($Config.Domain -match '^(app|api|cms|s3)\.') { $errors += 'Domain là tên miền GỐC (vd allingo.vn), không có app./api.' }
    foreach ($k in 'AdminEmail', 'GmailAddress') { if (-not $Config[$k] -or $Config[$k] -notmatch $email) { $errors += "$k không phải email" } }
    if ($Config.AcmeEmail -and $Config.AcmeEmail -ne 'internal' -and $Config.AcmeEmail -notmatch $email) { $errors += 'AcmeEmail không phải email' }
    foreach ($k in 'GmailAppPassword', 'AzureSpeechKey') { if (-not $Config[$k]) { $errors += "Thiếu $k" } }
    if (-not $Config.AnthropicApiKey -and -not $Config.GoogleGenerativeAiApiKey) { $errors += 'Cần ít nhất một khoá AI (AnthropicApiKey hoặc GoogleGenerativeAiApiKey)' }
    if ($Config.AzureSpeechRegion -and $Config.AzureSpeechRegion -notmatch '^[a-z0-9]+$') { $errors += 'AzureSpeechRegion không hợp lệ (vd southeastasia)' }
    if ($Config.BackupRepository -and -not ($Config.BackupAccessKeyId -and $Config.BackupSecretAccessKey)) { $errors += 'BackupRepository cần BackupAccessKeyId + BackupSecretAccessKey' }
    foreach ($k in @($Config.Keys)) {
        if ($Config[$k] -is [string] -and $Config[$k] -match "[`r`n]") { $errors += "$k chứa xuống dòng" }
    }
    return $errors
}

function ConvertTo-AllingoPlainText {
    <# SecureString → chuỗi (chỉ trong bộ nhớ, để ghi vào env trong WSL qua stdin). #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][Security.SecureString]$Secure)
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

# ===================================================================================================== Event Log & email
function Register-AllingoEventSource {
    [OutputType([System.Boolean])]
    [CmdletBinding()]
    param([string]$Source = 'Allingo')
    try {
        if ([Diagnostics.EventLog]::SourceExists($Source)) { return $true }
    } catch { Write-Verbose "SourceExists: $_" }
    if (-not (Test-AllingoAdmin)) { return $false }
    New-EventLog -LogName Application -Source $Source
    return $true
}

function Write-AllingoEvent {
    <# Ghi Windows Event Log (Application, nguồn Allingo) – nguồn chưa đăng ký (chạy thử không admin) → chỉ ghi log tệp. #>
    [OutputType([System.Boolean])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Message, [ValidateSet('Information', 'Warning', 'Error')][string]$EntryType = 'Information',
        [int]$EventId = 1000, [string]$Source = 'Allingo')
    try {
        if ([Diagnostics.EventLog]::SourceExists($Source)) {
            Write-EventLog -LogName Application -Source $Source -EntryType $EntryType -EventId $EventId -Message (Protect-AllingoText $Message)
            return $true
        }
    } catch { Write-Verbose "EventLog: $_" }
    return $false
}

function Save-AllingoAlertCredential {
    <# Lưu mật khẩu SMTP cảnh báo cho watchdog (DPAPI – chỉ tài khoản Windows này giải mã được). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][pscredential]$Credential)
    $path = Join-Path $Settings.ConfigDir 'alert-smtp.clixml'
    $Credential | Export-Clixml -LiteralPath $path
    return $path
}

function Send-AllingoAlert {
    <#
      Email cảnh báo: ưu tiên send_mail của lib.sh trong WSL (đọc env/backup.env – cùng Gmail SMTP); WSL không chạy → SMTP từ
      Windows bằng thông tin DPAPI (alert-smtp.clixml). Không có cấu hình → chỉ ghi log.
    #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Subject, [Parameter(Mandatory)][string]$Body, [switch]$WslUp)
    if ($WslUp) {
        $sh = 'cd ' + (ConvertTo-BashLiteral $Settings.KitDir) + ' && . scripts/lib.sh && send_mail "$1" "$(cat)"'
        $r = Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script $sh -Arguments @($Subject) -InputText $Body -AllowFail -TimeoutSec 90
        if ($r.ExitCode -eq 0 -and ($r.Output -join ' ') -match 'Đã gửi email') { return 'wsl' }
    }
    $credPath = Join-Path $Settings.ConfigDir 'alert-smtp.clixml'
    if (-not $Settings.AlertTo -or -not (Test-Path -LiteralPath $credPath)) {
        Write-AllingoLog "Chưa cấu hình email cảnh báo từ Windows – không gửi: $Subject" -Level Warn
        return 'none'
    }
    try {
        $cred = Import-Clixml -LiteralPath $credPath
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $client = New-Object System.Net.Mail.SmtpClient($Settings.AlertSmtpHost, [int]$Settings.AlertSmtpPort)
        # Gmail 587 = STARTTLS (EnableSsl); cổng khác (vd Mailpit khi chạy thử) = không TLS. SmtpClient không hỗ trợ TLS ngầm 465.
        $client.EnableSsl = ([int]$Settings.AlertSmtpPort -eq 587)
        $client.Credentials = $cred.GetNetworkCredential()
        $from = if ($Settings.AlertFrom) { $Settings.AlertFrom } else { $cred.UserName }
        $msg = New-Object System.Net.Mail.MailMessage($from, $Settings.AlertTo)
        $msg.Subject = "[$($Settings.Domain)] $Subject"
        $msg.Body = $Body + "`r`n`r`n-- `r`nMáy: $env:COMPUTERNAME (watchdog Windows)"
        $msg.SubjectEncoding = [Text.Encoding]::UTF8
        $msg.BodyEncoding = [Text.Encoding]::UTF8
        $client.Send($msg)
        return 'windows'
    } catch {
        Write-AllingoLog "Gửi email từ Windows lỗi: $($_.Exception.Message)" -Level Warn
        return 'failed'
    }
}

# ===================================================================================================== tác vụ theo lịch
function Register-AllingoScheduledTask {
    <#
      Allingo-WSL-Keepalive (khởi động máy + lặp 5 phút, không chạy chồng, không giới hạn thời gian) và Allingo-Watchdog (5 phút).
      -Credential: "chạy cả khi không ai đăng nhập" (mật khẩu chỉ trong bộ nhớ, Task Scheduler lưu). Không có (chạy thử không admin):
      tác vụ của người dùng hiện tại, chỉ chạy khi đăng nhập, cửa sổ ẩn bằng conhost --headless; thêm tác vụ Caddy thay service.
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [pscredential]$Credential, [switch]$WithCaddyTask)
    $wsl = Get-AllingoWslExe
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
    $interactive = -not $Credential
    $kaArgs = "-d $($Settings.DistroName) -u root --exec /usr/local/bin/allingo-keepalive"
    $wdScript = Join-Path $Settings.ScriptsDir 'Invoke-AllingoWatchdog.ps1'
    $wdArgs = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$wdScript`" -InstallRoot `"$($Settings.InstallRoot)`""
    if ($Settings.TestMode) { $wdArgs += ' -TestMode' }
    if ($interactive) {
        $kaAction = New-ScheduledTaskAction -Execute $conhost -Argument "--headless `"$wsl`" $kaArgs"
        $wdAction = New-ScheduledTaskAction -Execute $conhost -Argument "--headless `"$ps`" $wdArgs"
    } else {
        $kaAction = New-ScheduledTaskAction -Execute $wsl -Argument $kaArgs
        $wdAction = New-ScheduledTaskAction -Execute $ps -Argument $wdArgs
    }
    $repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
    $kaTriggers = @($repeat)
    $wdTriggers = @(New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 5))
    if (-not $interactive) {
        $boot = New-ScheduledTaskTrigger -AtStartup
        $kaTriggers = @($boot) + $kaTriggers
        $bootWd = New-ScheduledTaskTrigger -AtStartup
        $bootWd.Delay = 'PT2M'
        $wdTriggers = @($bootWd) + $wdTriggers
    }
    $kaSet = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    $wdSet = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries -StartWhenAvailable
    $desc = 'Allingo (ADR-0057) – giữ distro WSL chạy: wsl.exe --exec allingo-keepalive. Không tắt tác vụ này.'
    $descWd = 'Allingo (ADR-0057) – watchdog 5 phút: WSL, IP WSL → Caddy, health, tự bật lại, Event Log + email.'
    $registered = @()
    if ($interactive) {
        $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
        Register-ScheduledTask -TaskName $Settings.TaskKeepalive -Action $kaAction -Trigger $kaTriggers -Settings $kaSet -Principal $principal -Description $desc -Force | Out-Null
        Register-ScheduledTask -TaskName $Settings.TaskWatchdog -Action $wdAction -Trigger $wdTriggers -Settings $wdSet -Principal $principal -Description $descWd -Force | Out-Null
        $registered += $Settings.TaskKeepalive, $Settings.TaskWatchdog
        if ($WithCaddyTask) {
            $caddyArgs = Get-AllingoCaddyRunArgument -Settings $Settings
            $cAction = New-ScheduledTaskAction -Execute (Join-Path $Settings.CaddyDir 'caddy.exe') -Argument $caddyArgs -WorkingDirectory $Settings.CaddyDir
            Register-ScheduledTask -TaskName $Settings.TaskCaddy -Action $cAction -Trigger @($repeat) -Settings $kaSet -Principal $principal `
                -Description 'Allingo chạy thử – Caddy thay Windows service (không admin).' -Force | Out-Null
            $registered += $Settings.TaskCaddy
        }
    } else {
        $user = $Credential.UserName
        $pw = $Credential.GetNetworkCredential().Password
        Register-ScheduledTask -TaskName $Settings.TaskKeepalive -Action $kaAction -Trigger $kaTriggers -Settings $kaSet -User $user -Password $pw -RunLevel Highest -Description $desc -Force | Out-Null
        Register-ScheduledTask -TaskName $Settings.TaskWatchdog -Action $wdAction -Trigger $wdTriggers -Settings $wdSet -User $user -Password $pw -RunLevel Highest -Description $descWd -Force | Out-Null
        $pw = $null
        $registered += $Settings.TaskKeepalive, $Settings.TaskWatchdog
    }
    return $registered
}

# ===================================================================================================== Caddy cho Windows
function Get-AllingoCaddyRunArgument {
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $c = Join-Path $Settings.CaddyDir 'Caddyfile'
    $e = Join-Path $Settings.CaddyDir 'caddy.env'
    "run --config `"$c`" --adapter caddyfile --envfile `"$e`""
}

function Import-AllingoCaddyEnvironment {
    <# Biến của caddy.env → hashtable (cho `caddy validate/reload` chạy với cùng biến như service). #>
    [OutputType([System.Collections.Hashtable])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $path = Join-Path $Settings.CaddyDir 'caddy.env'
    if (-not (Test-Path -LiteralPath $path)) { return @{} }
    $h = @{}
    $map = ConvertFrom-AllingoEnvText ([IO.File]::ReadAllText($path, $script:Utf8NoBom))
    foreach ($k in $map.Keys) { $h[$k] = $map[$k] }
    return $h
}

function Invoke-AllingoCaddy {
    <# caddy.exe validate | reload | version với biến của caddy.env. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][ValidateSet('validate', 'reload', 'version')][string]$Action)
    $exe = Join-Path $Settings.CaddyDir 'caddy.exe'
    $c = Join-Path $Settings.CaddyDir 'Caddyfile'
    $a = switch ($Action) {
        'validate' { @('validate', '--config', $c, '--adapter', 'caddyfile') }
        'reload' { @('reload', '--config', $c, '--adapter', 'caddyfile', '--address', $Settings.CaddyAdmin, '--force') }
        'version' { @('version') }
    }
    Invoke-AllingoProcess -FilePath $exe -ArgumentList $a -Environment (Import-AllingoCaddyEnvironment -Settings $Settings) -TimeoutSec 60
}

function Test-AllingoCaddyRunning {
    <# Caddy đang trả lời admin API (localhost) không. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $r = Invoke-AllingoHttp -Url ("http://{0}/config/" -f $Settings.CaddyAdmin) -TimeoutSec 5
    return ($r.Code -eq 200)
}

function Start-AllingoCaddy {
    <# Service (production) hoặc tác vụ Caddy (chạy thử không admin). #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [switch]$Restart)
    $svc = Get-Service -Name $Settings.ServiceName -ErrorAction SilentlyContinue
    if ($svc) {
        if ($Restart -and $svc.Status -eq 'Running') { Restart-Service -Name $Settings.ServiceName -Force }
        elseif ($svc.Status -ne 'Running') { Start-Service -Name $Settings.ServiceName }
        return 'service'
    }
    $task = Get-ScheduledTask -TaskName $Settings.TaskCaddy -ErrorAction SilentlyContinue
    if ($task) {
        if ($Restart -and $task.State -eq 'Running') { Stop-ScheduledTask -TaskName $Settings.TaskCaddy; Start-Sleep -Seconds 2 }
        if ((Get-ScheduledTask -TaskName $Settings.TaskCaddy).State -ne 'Running') { Start-ScheduledTask -TaskName $Settings.TaskCaddy }
        return 'task'
    }
    throw "Chưa cài Caddy (service $($Settings.ServiceName) hoặc tác vụ $($Settings.TaskCaddy)) – chạy Install-AllingoPrereqs.ps1"
}

function Wait-AllingoCaddy {
    [OutputType([System.Boolean])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [int]$TimeoutSec = 30)
    $end = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $end) {
        if (Test-AllingoCaddyRunning -Settings $Settings) { return $true }
        Start-Sleep -Seconds 2
    }
    return $false
}

function Update-AllingoCaddyUpstream {
    <# IP WSL khác ALLINGO_UPSTREAM của caddy.env → ghi lại + `caddy reload` (lỗi → khởi động lại Caddy). Trả về $true nếu đã đổi. #>
    [OutputType([System.Boolean])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Ip)
    $path = Join-Path $Settings.CaddyDir 'caddy.env'
    if (-not (Test-Path -LiteralPath $path)) { return $false }
    $text = [IO.File]::ReadAllText($path, $script:Utf8NoBom)
    $cur = (ConvertFrom-AllingoEnvText $text)['ALLINGO_UPSTREAM']
    if ($cur -eq $Ip) { return $false }
    Write-AllingoTextFile -Path $path -Text ((Set-AllingoEnvValue -Text $text -Key 'ALLINGO_UPSTREAM' -Value $Ip) -replace "(?<!`r)`n", "`r`n")
    Write-AllingoLog "IP WSL đổi: $cur → $Ip – nạp lại Caddy" -Level Warn
    $r = Invoke-AllingoCaddy -Settings $Settings -Action reload
    if ($r.ExitCode -ne 0) {
        Write-AllingoLog "caddy reload lỗi ($($r.Error.Trim())) – khởi động lại Caddy" -Level Warn
        [void](Start-AllingoCaddy -Settings $Settings -Restart)
    }
    return $true
}

# ===================================================================================================== bộ triển khai (Deploy/Update)
function Expand-AllingoKit {
    <#
      -Kit: tệp .zip (Allingo-Deploy-<version>.zip) hoặc thư mục đã giải nén. Zip → bỏ chặn (Mark of the Web), giải nén vào
      <InstallRoot>\releases\<version>. Kiểm CHECKSUMS.sha256 + release.json. Trả về Root, Release.
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Kit)
    $full = [IO.Path]::GetFullPath($Kit)
    if (Test-Path -LiteralPath $full -PathType Leaf) {
        Unblock-File -LiteralPath $full
        $tmp = Join-Path $Settings.ReleasesDir ('.extract-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
        Expand-Archive -LiteralPath $full -DestinationPath $tmp -Force
        $rel = Read-AllingoRelease -Path (Join-Path $tmp 'release.json')
        $dest = Join-Path $Settings.ReleasesDir $rel.version
        if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }
        Move-Item -LiteralPath $tmp -Destination $dest
        $root = $dest
    } elseif (Test-Path -LiteralPath $full -PathType Container) {
        $root = $full
    } else { throw "Không thấy bộ triển khai: $Kit" }
    Get-ChildItem -LiteralPath $root -Recurse -File | Unblock-File
    $errs = @(Test-AllingoKitChecksum -Root $root)
    if ($errs.Count -gt 0) { throw ("Bộ triển khai hỏng/bị sửa: " + (($errs | Select-Object -First 5) -join '; ')) }
    $release = Read-AllingoRelease -Path (Join-Path $root 'release.json')
    $rerr = @(Test-AllingoRelease -Release $release)
    if ($rerr.Count -gt 0) { throw ("release.json không hợp lệ: " + ($rerr -join '; ')) }
    Write-AllingoLog ("Bộ triển khai {0} ({1}, commit {2}) – checksum khớp: {3}" -f $release.version, $release.git_tag, $release.git_commit, $root) -Level Ok
    [pscustomobject]@{ Root = $root; Release = $release }
}

function Copy-AllingoKitToWsl {
    <# Chép <bộ>\kit\* vào /opt/allingo (giữ env/, state/, backups/), đặt quyền, chép release.json. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$BundleRoot)
    $src = ConvertTo-AllingoWslPath (Join-Path $BundleRoot 'kit')
    $rel = ConvertTo-AllingoWslPath (Join-Path $BundleRoot 'release.json')
    $sh = @'
set -euo pipefail
src="$1"; rel="$2"; dst="$3"; user="$4"
[ -f "$src/infra/vps/compose.prod.yml" ] || { echo "Không thấy $src/infra/vps/compose.prod.yml" >&2; exit 2; }
install -d -o "$user" -g "$user" -m 0750 "$dst"
cp -r "$src/." "$dst/"
cp "$rel" "$dst/release.json"
kit="$dst/infra/vps"
mkdir -p "$kit/state" "$kit/backups"
find "$dst" \( -path "$kit/env" -o -path "$kit/state" -o -path "$kit/backups" \) -prune -o -type d -exec chmod 0755 {} +
find "$dst" \( -path "$kit/env" -o -path "$kit/state" -o -path "$kit/backups" \) -prune -o -type f -exec chmod 0644 {} +
find "$dst" \( -path "$kit/env" -o -path "$kit/state" -o -path "$kit/backups" \) -prune -o -type f -name '*.sh' -exec chmod 0755 {} +
chmod 0755 "$kit/tools-entrypoint.sh" 2>/dev/null || true
chown -R "$user:$user" "$dst"
echo "Đã chép bộ triển khai vào $dst ($(find "$dst" -type f | wc -l) tệp)"
'@
    [void](Invoke-AllingoWsl -Settings $Settings -Script $sh -Arguments @($src, $rel, $Settings.KitLinuxRoot, $Settings.LinuxUser) -Stream -TimeoutSec 300 -Description 'chép bộ triển khai vào WSL')
}

function Set-AllingoWslEnv {
    <# Đặt nhiều KEY=VALUE trong một tệp env/<tên> của kit trong WSL (đọc → sửa trong bộ nhớ → ghi qua stdin, chmod 600). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$File, [Parameter(Mandatory)][System.Collections.IDictionary]$Values)
    $path = "$($Settings.KitDir)/env/$File"
    $text = Read-AllingoWslFile -Settings $Settings -Path $path
    if ($null -eq $text) { throw "Chưa có $path (gen-secrets.sh chưa chạy?)" }
    foreach ($k in $Values.Keys) { $text = Set-AllingoEnvValue -Text $text -Key $k -Value ([string]$Values[$k]) }
    Write-AllingoWslFile -Settings $Settings -Path $path -Content $text -Mode '0600' -Owner "$($Settings.LinuxUser):$($Settings.LinuxUser)"
    Write-AllingoLog ("env/{0}: đặt {1}" -f $File, (@($Values.Keys) -join ', '))
}

function Get-AllingoWslEnv {
    <# Một tệp env của kit trong WSL → hashtable (không log giá trị). #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$File)
    ConvertFrom-AllingoEnvText (Read-AllingoWslFile -Settings $Settings -Path "$($Settings.KitDir)/env/$File")
}

function Test-AllingoDockerImage {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Ref)
    $r = Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script 'docker image inspect "$1" >/dev/null 2>&1' -Arguments @($Ref) -AllowFail -TimeoutSec 60
    return ($r.ExitCode -eq 0)
}

function Get-AllingoImageRef {
    <# Tham chiếu image của một service theo prefix/tag (web có hậu tố). #>
    [OutputType([System.String])]
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)][string]$Tag, [Parameter(Mandatory)][ValidateSet('api', 'web', 'cms', 'tools')][string]$Service, [string]$WebSuffix = '')
    if ($Service -eq 'web') { return "$Prefix/allingo-web:$Tag$WebSuffix" }
    return "$Prefix/allingo-${Service}:$Tag"
}

function Get-AllingoImage {
    <#
      Chuẩn bị image cho một tag theo nguồn: ghcr (pull api/cms/tools; web pull nếu bản -vps build đúng tên miền, không thì build
      web trên máy), build (clone tag + build cả 4), archive (docker load). Trả về hậu tố tag web cần đặt trong compose.env.
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)]$Release, [Parameter(Mandatory)][ValidateSet('ghcr', 'build', 'archive', 'local')][string]$Source,
        [Parameter(Mandatory)][string]$Domain, [string]$Archive, [string]$Tag, [string]$GhcrUser, [string]$GhcrToken,
        [string]$UiLocales = 'vi,en', [string]$GoogleClientId = '')
    $img = $Release.images
    $prefix = $img.prefix
    if (-not $Tag) { $Tag = $img.tag }
    $webSuffix = ''
    $buildArgs = @('--repo', ($Release.repository + '.git'), '--git-tag', $Release.git_tag, '--prefix', $prefix, '--tag', $Tag, '--domain', $Domain,
        '--ui-locales', $UiLocales, '--google-client-id', $GoogleClientId)
    if ($Release.git_commit) { $buildArgs += @('--commit', $Release.git_commit) }
    $buildScript = "$($Settings.WinKitDir)/linux/build-images.sh"
    switch ($Source) {
        { $_ -in 'archive', 'local' } {
            if ($Source -eq 'archive') {
                if (-not $Archive) { throw '-ImageSource archive cần -ImageArchive <tệp .tar>' }
                $wp = ConvertTo-AllingoWslPath $Archive
                Write-AllingoLog "docker load -i $Archive (vài phút)"
                [void](Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script 'docker load -i "$1"' -Arguments @($wp) -Stream -TimeoutSec 3600 -Description 'docker load')
            } else { Write-AllingoLog "Dùng image đã có trong WSL (tag $Tag)" }
            foreach ($s in @('-local', '-vps', '')) {
                if (Test-AllingoDockerImage -Settings $Settings -Ref (Get-AllingoImageRef -Prefix $prefix -Tag $Tag -Service 'web' -WebSuffix $s)) { $webSuffix = $s; break }
            }
        }
        'build' {
            Write-AllingoLog 'Build cả 4 image từ mã nguồn tag (15–25 phút, cần ~6 GB RAM trống)'
            [void](Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script ('exec bash ' + (ConvertTo-BashLiteral $buildScript) + ' "$@"') -Arguments ($buildArgs + @('--only', 'all', '--web-suffix', '-local')) -Stream -TimeoutSec 7200 -Description 'build-images.sh')
            $webSuffix = '-local'
        }
        'ghcr' {
            if ($GhcrToken) {
                Add-AllingoMask $GhcrToken
                [void](Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script 'docker login ghcr.io -u "$1" --password-stdin >/dev/null && echo "Đã đăng nhập ghcr.io"' -Arguments @($GhcrUser) -InputText $GhcrToken -Stream -TimeoutSec 120 -Description 'docker login ghcr.io')
            }
            foreach ($svc in 'api', 'cms', 'tools') {
                $ref = Get-AllingoImageRef -Prefix $prefix -Tag $Tag -Service $svc
                Write-AllingoLog "docker pull $ref"
                [void](Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script 'docker pull --quiet "$1"' -Arguments @($ref) -Stream -TimeoutSec 3600 -Description "docker pull $ref")
                $digest = $img.$svc.digest
                if ($digest -and $Tag -eq $img.tag) {
                    $r = Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script 'docker image inspect --format "{{join .RepoDigests \" \"}}" "$1"' -Arguments @($ref) -AllowFail -TimeoutSec 60
                    if (($r.Output -join ' ') -notmatch [regex]::Escape($digest)) { throw "Digest của $ref không khớp release.json ($digest)" }
                    Write-AllingoLog "  digest khớp $digest" -Level Ok
                }
            }
            if ($img.web_domain -and $img.web_domain -eq $Domain) {
                $webSuffix = [string]$img.web_suffix
                $ref = Get-AllingoImageRef -Prefix $prefix -Tag $Tag -Service 'web' -WebSuffix $webSuffix
                Write-AllingoLog "docker pull $ref (web build cho $Domain)"
                [void](Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script 'docker pull --quiet "$1"' -Arguments @($ref) -Stream -TimeoutSec 3600 -Description "docker pull $ref")
            } else {
                Write-AllingoLog ("Image web trên GHCR build cho '{0}', không phải '{1}' → build web trên máy (8–12 phút)" -f $img.web_domain, $Domain) -Level Warn
                [void](Invoke-AllingoWsl -Settings $Settings -User $Settings.LinuxUser -Script ('exec bash ' + (ConvertTo-BashLiteral $buildScript) + ' "$@"') -Arguments ($buildArgs + @('--only', 'web', '--web-suffix', '-local')) -Stream -TimeoutSec 7200 -Description 'build web')
                $webSuffix = '-local'
            }
        }
    }
    $missing = @()
    foreach ($svc in 'api', 'web', 'cms', 'tools') {
        $ref = Get-AllingoImageRef -Prefix $prefix -Tag $Tag -Service $svc -WebSuffix $webSuffix
        if (-not (Test-AllingoDockerImage -Settings $Settings -Ref $ref)) { $missing += $ref }
    }
    if ($missing.Count -gt 0) { throw ("Thiếu image: " + ($missing -join ', ')) }
    Write-AllingoLog ("Image sẵn sàng: {0}/allingo-{{api,cms,tools}}:{1}, web :{1}{2}" -f $prefix, $Tag, $webSuffix) -Level Ok
    return $webSuffix
}

function Test-AllingoSmoke {
    <# Kiểm khói qua IP WSL (cổng publish) và qua Caddy cho Windows (--resolve 127.0.0.1). Trả về Ok + danh sách kết quả. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Domain, [int]$Retries = 10)
    $results = New-AllingoResultList
    $ok = $true
    $ip = Get-AllingoWslIp -Settings $Settings
    if (-not $ip) { Add-AllingoResult -List $results -Item 'IP WSL' -Status 'LỖI' -Detail 'không lấy được'; return [pscustomobject]@{ Ok = $false; Results = $results; Ip = $null } }
    Add-AllingoResult -List $results -Item 'IP WSL' -Status 'OK' -Detail $ip
    $insecure = $Settings.TestMode
    $hp = if ($Settings.HttpsPort -ne 443) { ':' + $Settings.HttpsPort } else { '' }
    $checks = @(
        @{ Name = 'WSL api /v1/health/ready'; Url = "http://${ip}:$($Settings.Ports.Api)/v1/health/ready"; Ready = $true },
        @{ Name = 'WSL web /vi'; Url = "http://${ip}:$($Settings.Ports.Web)/vi"; Html = $true },
        @{ Name = 'WSL cms /admin/login'; Url = "http://${ip}:$($Settings.Ports.Cms)/admin/login" },
        @{ Name = "Caddy api.$Domain/v1/health/ready"; Url = "https://api.$Domain$hp/v1/health/ready"; Resolve = $true; Ready = $true },
        @{ Name = "Caddy app.$Domain/vi"; Url = "https://app.$Domain$hp/vi"; Resolve = $true; Html = $true },
        @{ Name = "Caddy cms.$Domain/admin/login"; Url = "https://cms.$Domain$hp/admin/login"; Resolve = $true },
        @{ Name = "Caddy $Domain → app."; Url = "https://$Domain$hp/"; Resolve = $true; Expect = 308 },
        @{ Name = "Caddy chặn api.$Domain/v1/metrics"; Url = "https://api.$Domain$hp/v1/metrics"; Resolve = $true; Expect = 404 },
        @{ Name = "Caddy s3.$Domain (Garage)"; Url = "https://s3.$Domain$hp/"; Resolve = $true; Expect = @(400, 403) }
    )
    foreach ($c in $checks) {
        $expect = @(if ($c.Expect) { $c.Expect } else { 200 })
        $tries = if ($c.Ready) { $Retries } else { 3 }
        $pass = $false; $detail = ''
        for ($i = 1; $i -le $tries; $i++) {
            $res = if ($c.Resolve) { Invoke-AllingoHttp -Url $c.Url -ResolveIp '127.0.0.1' -Insecure:$insecure } else { Invoke-AllingoHttp -Url $c.Url }
            $detail = "HTTP $($res.Code)"
            if ($expect -contains $res.Code) {
                $pass = $true
                if ($c.Ready -and -not ($res.Body -match '"db"\s*:\s*true' -and $res.Body -match '"redis"\s*:\s*true')) { $pass = $false; $detail += ' – db/redis chưa true' }
                if ($c.Html -and $res.Body -notmatch '(?i)<html') { $pass = $false; $detail += ' – không phải HTML' }
                if ($expect -contains 308) { $detail += " → $($res.Location)" }
                if ($c.Ready -and $pass) { $detail += ' – db, redis true' }
            } elseif ($res.Error) { $detail += " ($($res.Error))" }
            if ($pass) { break }
            if ($i -lt $tries) { Start-Sleep -Seconds 5 }
        }
        if (-not $pass) { $ok = $false }
        Add-AllingoResult -List $results -Item $c.Name -Status $(if ($pass) { 'OK' } else { 'LỖI' }) -Detail $detail
    }
    [pscustomobject]@{ Ok = $ok; Results = $results; Ip = $ip }
}

function Write-AllingoCaddyConfig {
    <# Chép Caddyfile.windows + dải IP Cloudflare từ bộ triển khai, ghi caddy.env, `caddy validate`. Trả về $true nếu Caddyfile đổi. #>
    [OutputType([System.Boolean])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$KitRoot, [Parameter(Mandatory)][string]$Domain,
        [Parameter(Mandatory)][string]$Upstream, [Parameter(Mandatory)][string]$Tls)
    $dst = Join-Path $Settings.CaddyDir 'Caddyfile'
    $src = Join-Path $KitRoot 'infra\windows-server\Caddyfile.windows'
    $changed = -not (Test-Path -LiteralPath $dst) -or ((Get-AllingoSha256 $src) -ne (Get-AllingoSha256 $dst))
    $cfSrc = Join-Path $KitRoot 'infra\vps\caddy\cloudflare-trusted.caddy'
    $cfDst = Join-Path $Settings.CaddyDir 'cloudflare-trusted.caddy'
    if (-not (Test-Path -LiteralPath $cfDst) -or ((Get-AllingoSha256 $cfSrc) -ne (Get-AllingoSha256 $cfDst))) { $changed = $true }
    Copy-Item -LiteralPath $src -Destination $dst -Force
    Copy-Item -LiteralPath $cfSrc -Destination $cfDst -Force
    $envPath = Join-Path $Settings.CaddyDir 'caddy.env'
    $newEnv = New-AllingoCaddyEnv -Values (Get-AllingoCaddyEnvValue -Settings $Settings -Domain $Domain -Upstream $Upstream -Tls $Tls)
    $oldEnv = if (Test-Path -LiteralPath $envPath) { [IO.File]::ReadAllText($envPath, $script:Utf8NoBom) } else { '' }
    if ($oldEnv -ne $newEnv) { Write-AllingoTextFile -Path $envPath -Text $newEnv; $changed = $true }
    $v = Invoke-AllingoCaddy -Settings $Settings -Action validate
    if ($v.ExitCode -ne 0) {
        foreach ($l in (($v.Output + ($v.Error -split "`r?`n")) | Where-Object { $_ })) { Write-AllingoLog $l -Level Detail }
        throw 'caddy validate báo lỗi Caddyfile/caddy.env'
    }
    Write-AllingoLog 'Caddyfile hợp lệ (caddy validate)' -Level Ok
    return $changed
}

# ===================================================================================================== bảo trì (watchdog không can thiệp)
function Enter-AllingoMaintenance {
    <#
      Đánh dấu đang Deploy/Update/Rollback/Backup (state\maintenance.json: lý do, PID, thời điểm) – watchdog chỉ giữ WSL sống + cập
      nhật IP, KHÔNG `dc.sh up`/khởi động lại distro (nếu không, watchdog dựng lại api bằng tag cũ giữa lúc deploy.sh chờ healthy).
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Reason)
    $p = Join-Path $Settings.StateDir 'maintenance.json'
    Write-AllingoTextFile -Path $p -Text (ConvertTo-AllingoJson ([ordered]@{ reason = $Reason; pid = $PID; at = (Get-Date).ToString('o'); by = $env:USERNAME }))
}

function Exit-AllingoMaintenance {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $p = Join-Path $Settings.StateDir 'maintenance.json'
    if (Test-Path -LiteralPath $p) {
        try { $m = Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json; if ([int]$m.pid -ne $PID) { return } } catch { Write-Verbose "maintenance: $_" }
        Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue
    }
}

function Get-AllingoMaintenance {
    <# Lý do bảo trì đang hiệu lực ($null nếu không): tệp state\maintenance.json của tiến trình còn sống (tối đa 6 giờ). #>
    [OutputType([string])]
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $p = Join-Path $Settings.StateDir 'maintenance.json'
    if (-not (Test-Path -LiteralPath $p)) { return $null }
    try { $m = Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return $null }
    $alive = $null -ne (Get-Process -Id ([int]$m.pid) -ErrorAction SilentlyContinue)
    $age = ((Get-Date) - [datetime]$m.at).TotalHours
    if ($alive -and $age -lt 6) { return "$($m.reason) (PID $($m.pid), từ $($m.at))" }
    Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue
    return $null
}
# ===================================================================================================== trạng thái triển khai
function Read-AllingoDeployState {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $p = Join-Path $Settings.StateDir 'deployed.json'
    if (-not (Test-Path -LiteralPath $p)) { return $null }
    Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Save-AllingoDeployState {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Version, [Parameter(Mandatory)][string]$ImageTag,
        [string]$ImageSource, [string]$WebSuffix, [string]$Action = 'deploy', [string]$PreviousVersion = '', [string]$PreviousTag = '')
    $p = Join-Path $Settings.StateDir 'deployed.json'
    $state = [ordered]@{
        version = $Version; image_tag = $ImageTag; image_source = $ImageSource; web_suffix = $WebSuffix
        previous_version = $PreviousVersion; previous_tag = $PreviousTag; action = $Action
        at = (Get-Date).ToString('o'); by = $env:USERNAME
    }
    Write-AllingoTextFile -Path $p -Text (ConvertTo-AllingoJson $state)
    $hist = Join-Path $Settings.StateDir 'history.log'
    [IO.File]::AppendAllText($hist, ("{0}`t{1}`t{2}`t{3}`t{4}`r`n" -f (Get-Date -Format o), $Action, $Version, $ImageTag, $env:USERNAME), $script:Utf8NoBom)
}

Export-ModuleMember -Function *-Allingo*, ConvertTo-BashLiteral
