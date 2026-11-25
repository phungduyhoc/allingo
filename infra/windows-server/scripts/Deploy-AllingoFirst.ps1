#Requires -Version 5.1
<#
.SYNOPSIS
  Deploy Allingo lần đầu lên Windows Server 2022 + WSL2 (ADR-0057) – sau Install-AllingoPrereqs.ps1.
.DESCRIPTION
  1. Kiểm bộ triển khai (CHECKSUMS.sha256, release.json) → chép kit/ vào WSL /opt/allingo.
  2. Hỏi cấu hình (tên miền, email quản trị, Gmail + App Password, khoá Claude, khoá/vùng Azure Speech, B2/R2 tuỳ chọn, token GHCR
     tuỳ chọn) – bí mật nhập ẩn (Read-Host -AsSecureString), không in, không ghi log – hoặc đọc từ -ConfigFile (.psd1/.json, xem
     config.example.psd1; TỆP NÀY CHỨA BÍ MẬT – xoá/chuyển khỏi máy sau khi dùng).
  3. gen-secrets.sh (secret ngẫu nhiên) + điền env trong WSL (chmod 600) → bản sao env/ vào <InstallRoot>\secrets-backup (chỉ
     Administrators + SYSTEM đọc được) – NHỚ chép ra ngoài máy chủ.
  4. Image: -ImageSource ghcr (mặc định; web build trên máy nếu image web trên GHCR không build cho đúng tên miền) | build (build cả
     4 image từ mã nguồn tag, 15–25 phút, ~6 GB RAM trống) | archive (docker load -i -ImageArchive, chạy thử/ngoại tuyến).
  5. first-run.sh (vai trò DB, migrate, seed core, payload migrate, seed:media, reindex – deploy.sh chạy ops:check + kiểm khói),
     timer sao lưu/healthwatch systemd, Caddy cho Windows (caddy.env, IP WSL), kiểm khói qua IP WSL và qua Caddy.
  6. In bản ghi DNS cần tạo trên Cloudflare và các bước tiếp theo. Log: <InstallRoot>\logs\deploy-first-*.log.
.PARAMETER Kit
  Allingo-Deploy-<version>.zip hoặc thư mục đã giải nén (mặc định: bộ chứa script này).
.PARAMETER ConfigFile
  Tệp cấu hình .psd1/.json (không hỏi). Xem config.example.psd1.
.PARAMETER ImageSource
  ghcr | build | archive.
.PARAMETER TestMode
  Chạy thử trên máy dev (distro Allingo-Test, Caddy 8443 + tls internal, bỏ ops:check). Xem Install-AllingoPrereqs.ps1 -TestMode.
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Deploy-AllingoFirst.ps1
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Deploy-AllingoFirst.ps1 -ConfigFile D:\cfg\allingo.psd1 -ImageSource build
#>
[CmdletBinding()]
param(
    [string]$Kit,
    [string]$InstallRoot,
    [string]$DistroName,
    [string]$ConfigFile,
    [ValidateSet('ghcr', 'build', 'archive', 'local')][string]$ImageSource = 'ghcr',
    [string]$ImageArchive,
    [switch]$TestMode,
    [switch]$SkipOpsCheck,
    [string]$FirstRunFrom,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$settings = Read-AllingoSetting -InstallRoot $InstallRoot -DistroName $DistroName -TestMode:$TestMode
if (-not (Test-Path -LiteralPath (Get-AllingoSettingsPath -InstallRoot $settings.InstallRoot))) {
    throw "Chưa chạy Install-AllingoPrereqs.ps1 cho $($settings.InstallRoot) (thiếu config\settings.json)"
}
Initialize-AllingoDirectory -Settings $settings
$log = Start-AllingoLog -Settings $settings -Name 'deploy-first'
$isAdmin = Test-AllingoAdmin
$results = New-AllingoResultList
Write-AllingoLog ("Allingo – deploy lần đầu{0} · gốc {1} · distro {2} · image {3} · log {4}" -f $(if ($TestMode) { ' (CHẠY THỬ)' } else { '' }), $settings.InstallRoot, $settings.DistroName, $ImageSource, $log) -Level Step

function Read-Plain([string]$Prompt, [string]$Default = '', [switch]$Optional) {
    while ($true) {
        $suffix = if ($Default) { " [$Default]" } elseif ($Optional) { ' (Enter = bỏ qua)' } else { '' }
        $v = (Read-Host ($Prompt + $suffix)).Trim()
        if (-not $v) { $v = $Default }
        if ($v -or $Optional) { return $v }
    }
}
function Read-Secret([string]$Prompt, [switch]$Optional) {
    while ($true) {
        $p = ConvertTo-AllingoPlainText (Read-Host -AsSecureString ($Prompt + $(if ($Optional) { ' (Enter = bỏ qua)' } else { '' })))
        if ($p -or $Optional) { return $p.Trim() }
    }
}

Enter-AllingoMaintenance -Settings $settings -Reason 'Deploy-AllingoFirst'
try {
    # ======================================================================================================= 1. bộ triển khai
    if (-not $Kit) { $Kit = Split-Path -Parent $PSScriptRoot }
    $bundle = Expand-AllingoKit -Settings $settings -Kit $Kit
    $release = $bundle.Release
    $kitRoot = Join-Path $bundle.Root 'kit'
    $state = Read-AllingoDeployState -Settings $settings
    if ($state -and -not $Force) { throw "Máy đã deploy $($state.version) lúc $($state.at) – dùng Update-Allingo.ps1 (hoặc -Force để chạy lại)" }

    # ======================================================================================================= 2. cấu hình
    Write-AllingoLog 'Cấu hình triển khai' -Level Step
    if ($ConfigFile) {
        $cfg = Import-AllingoConfig -Path $ConfigFile
        Write-AllingoLog "Đọc cấu hình từ $ConfigFile – tệp này CHỨA BÍ MẬT: xoá hoặc chuyển ra khỏi máy chủ sau khi deploy" -Level Warn
    } else {
        Write-Host ''
        Write-Host 'Nhập cấu hình (bí mật được nhập ẩn, không hiện và không ghi log). Hướng dẫn lấy từng khoá: HUONG-DAN.md' -ForegroundColor Cyan
        $cfg = @{}
        $cfg.Domain = (Read-Plain 'Tên miền gốc (vd allingo.vn – KHÔNG có app./api.)').ToLowerInvariant()
        $cfg.AdminEmail = Read-Plain 'Email quản trị (nhận cảnh báo, Let''s Encrypt)'
        $cfg.GmailAddress = Read-Plain 'Địa chỉ Gmail gửi thư (vd allingo.noreply@gmail.com)'
        $cfg.GmailAppPassword = (Read-Secret 'Gmail App Password (16 chữ cái)') -replace '\s', ''
        $cfg.AnthropicApiKey = Read-Secret 'Khoá Claude (Anthropic API key)'
        $cfg.AzureSpeechKey = Read-Secret 'Khoá Azure Speech'
        $cfg.AzureSpeechRegion = Read-Plain 'Vùng Azure Speech' 'southeastasia'
        $cfg.BackupRepository = Read-Plain 'Kho sao lưu restic B2/R2 (vd s3:https://s3.us-west-004.backblazeb2.com/<bucket>/restic)' -Optional
        if ($cfg.BackupRepository) {
            $cfg.BackupAccessKeyId = Read-Plain 'Key ID của B2/R2'
            $cfg.BackupSecretAccessKey = Read-Secret 'Secret key của B2/R2'
            $cfg.BackupRegion = Read-Plain 'Vùng (B2: vd us-west-004; R2: auto)' 'auto'
            $cfg.WalgS3Prefix = Read-Plain 'wal-g (sao lưu WAL liên tục) – tiền tố s3://<bucket>/walg' -Optional
            if ($cfg.WalgS3Prefix) { $cfg.BackupEndpoint = Read-Plain 'Endpoint S3 của B2/R2 (vd https://s3.us-west-004.backblazeb2.com)' }
        }
        $cfg.GhcrUser = Read-Plain 'Tài khoản GitHub đọc GHCR (chỉ khi package private)' -Optional
        if ($cfg.GhcrUser) { $cfg.GhcrToken = Read-Secret 'Token GHCR (PAT classic, chỉ read:packages)' }
    }
    if ($cfg.Domain) { $cfg.Domain = ([string]$cfg.Domain).Trim().ToLowerInvariant() }
    if (-not $cfg.AzureSpeechRegion) { $cfg.AzureSpeechRegion = 'southeastasia' }
    if (-not $cfg.AcmeEmail) { $cfg.AcmeEmail = $cfg.AdminEmail }
    if (-not $cfg.UiLocales) { $cfg.UiLocales = 'vi,en' }
    $testProviders = [bool]$cfg.TestProviders
    if ($testProviders -and -not $TestMode) { throw 'TestProviders = $true chỉ dùng với -TestMode' }
    foreach ($k in 'GmailAppPassword', 'AnthropicApiKey', 'GoogleGenerativeAiApiKey', 'AzureSpeechKey', 'BackupSecretAccessKey', 'GhcrToken') { Add-AllingoMask ([string]$cfg[$k]) }
    $cfgErrors = @(Test-AllingoConfig -Config $cfg)
    if ($cfgErrors.Count -gt 0) { throw ('Cấu hình chưa đúng: ' + ($cfgErrors -join '; ')) }
    $domain = $cfg.Domain
    Add-AllingoResult $results 'Cấu hình' 'OK' ("miền $domain · quản trị $($cfg.AdminEmail) · Gmail $($cfg.GmailAddress) · sao lưu ngoài: " + $(if ($cfg.BackupRepository) { 'có' } else { 'CHƯA (chỉ trên máy)' }))

    # ======================================================================================================= 3. WSL + kit
    Write-AllingoLog 'WSL + bộ triển khai' -Level Step
    [void](Start-AllingoKeepalive -Settings $settings)
    if (-not (Wait-AllingoDocker -Settings $settings -TimeoutSec 180)) { throw 'Docker trong distro không trả lời – chạy lại Install-AllingoPrereqs.ps1' }
    if ($TestMode -and $settings.DockerCoexistPool) {
        [void](Invoke-AllingoWsl -Settings $settings -Script 'exec bash -s -- "$@"' -Arguments @('add', $settings.DockerCoexistPool) -InputText (Get-Content -LiteralPath (Join-Path $kitRoot 'infra\windows-server\linux\coexist-netfilter.sh') -Raw -Encoding UTF8) -AllowFail -TimeoutSec 60)
    }
    Copy-AllingoKitToWsl -Settings $settings -BundleRoot $bundle.Root
    Add-AllingoResult $results 'Bộ triển khai trong WSL' 'OK' "$($release.version) → $($settings.KitDir)"

    # ======================================================================================================= 4. env + secret
    Write-AllingoLog 'Sinh secret + điền env' -Level Step
    [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/gen-secrets.sh' -Arguments @('--domain', $domain) -Description 'gen-secrets.sh')
    $ramGb = [int][Math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
    $extra = '../windows-server/compose.windows.yml'
    if ($testProviders) { $extra += ' compose.local.yml' }
    $compose = [ordered]@{
        IMAGE_PREFIX = $release.images.prefix; CADDY_TLS = 'internal'; GHCR_USER = [string]$cfg.GhcrUser
        VPS_RAM_GB = $(if ($ramGb -ge 15 -and -not $TestMode) { '12' } else { '8' })
        COMPOSE_EXTRA_FILES = $extra; SMOKE_HTTPS_PORT = [string]$settings.Ports.InternalHttps
        ALLINGO_BIND = '0.0.0.0'; ALLINGO_INTERNAL_HTTPS_PORT = [string]$settings.Ports.InternalHttps
        ALLINGO_API_PORT = [string]$settings.Ports.Api; ALLINGO_WEB_PORT = [string]$settings.Ports.Web; ALLINGO_CMS_PORT = [string]$settings.Ports.Cms
        ALLINGO_S3_PORT = [string]$settings.Ports.S3; ALLINGO_S3WEB_PORT = [string]$settings.Ports.S3Web
    }
    Set-AllingoWslEnv -Settings $settings -File 'compose.env' -Values $compose
    $api = [ordered]@{
        SMTP_USER = $cfg.GmailAddress; SMTP_PASS = $cfg.GmailAppPassword; SMTP_FROM = "Allingo <$($cfg.GmailAddress)>"
        OPS_ALERT_EMAIL = $cfg.AdminEmail; VAPID_SUBJECT = "mailto:$($cfg.AdminEmail)"
        ANTHROPIC_API_KEY = [string]$cfg.AnthropicApiKey; GOOGLE_GENERATIVE_AI_API_KEY = [string]$cfg.GoogleGenerativeAiApiKey
        AZURE_SPEECH_KEY = $cfg.AzureSpeechKey; AZURE_SPEECH_REGION = $cfg.AzureSpeechRegion
    }
    if ($cfg.GoogleClientId) { $api['GOOGLE_CLIENT_ID'] = $cfg.GoogleClientId }
    if ($testProviders) {
        $api['AI_PROVIDER'] = 'mock'; $api['SPEECH_PROVIDER'] = 'mock'
        $api['SMTP_HOST'] = 'mailpit'; $api['SMTP_PORT'] = '1025'; $api['SMTP_USER'] = ''; $api['SMTP_PASS'] = ''
    }
    Set-AllingoWslEnv -Settings $settings -File 'api.env' -Values $api
    $backup = [ordered]@{ ALERT_EMAIL_TO = $cfg.AdminEmail; ALERT_EMAIL_FROM = $cfg.GmailAddress; ALERT_SMTP_USER = $cfg.GmailAddress; ALERT_SMTP_PASS = $cfg.GmailAppPassword }
    if ($cfg.BackupRepository) {
        $backup['RESTIC_REPOSITORY'] = $cfg.BackupRepository; $backup['AWS_ACCESS_KEY_ID'] = $cfg.BackupAccessKeyId
        $backup['AWS_SECRET_ACCESS_KEY'] = $cfg.BackupSecretAccessKey; $backup['AWS_DEFAULT_REGION'] = $(if ($cfg.BackupRegion) { $cfg.BackupRegion } else { 'auto' })
        if ($cfg.WalgS3Prefix) { $backup['WALG_S3_PREFIX'] = $cfg.WalgS3Prefix; $backup['AWS_ENDPOINT'] = [string]$cfg.BackupEndpoint; $backup['AWS_REGION'] = $backup['AWS_DEFAULT_REGION'] }
    } else {
        $backup['RESTIC_REPOSITORY'] = '/restic-local'; $backup['AWS_ACCESS_KEY_ID'] = ''; $backup['AWS_SECRET_ACCESS_KEY'] = ''; $backup['AWS_DEFAULT_REGION'] = ''
        Add-AllingoResult $results 'Sao lưu ngoài máy' 'CẢNH BÁO' 'chưa có B2/R2 – restic ghi vào state/restic-local TRÊN MÁY NÀY; cấu hình B2/R2 sớm (runbook §9)'
    }
    if ($testProviders) { $backup['ALERT_SMTP_URL'] = 'smtp://127.0.0.1:11025'; $backup['ALERT_SMTP_TLS'] = 'none'; $backup['ALERT_SMTP_USER'] = ''; $backup['ALERT_SMTP_PASS'] = '' }
    Set-AllingoWslEnv -Settings $settings -File 'backup.env' -Values $backup
    if ($cfg.GhcrToken) { Write-AllingoWslFile -Settings $settings -Path "$($settings.KitDir)/env/ghcr.token" -Content $cfg.GhcrToken -Mode '0600' -Owner "$($settings.LinuxUser):$($settings.LinuxUser)" }
    $unfilled = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ('cd ' + (ConvertTo-BashLiteral $settings.KitDir) + ' && . scripts/lib.sh && unfilled_keys env/{compose,api,web,cms,postgres,valkey,meili,garage}.env') -AllowFail -TimeoutSec 60
    $left = @($unfilled.Output | Where-Object { $_.Trim() })
    if ($left.Count -gt 0) { throw ('Còn biến chưa điền: ' + ($left -join '; ')) }
    Add-AllingoResult $results 'Env trong WSL' 'OK' "đủ – $($settings.KitDir)/env (chmod 600)"

    # bản sao env ra Windows (ACL riêng)
    Set-AllingoPrivateAcl -Path $settings.SecretsBackupDir -IncludeCurrentUser:(-not $isAdmin)
    $bk = Join-Path $settings.SecretsBackupDir ('env-{0}-{1}.tgz' -f $domain, (Get-Date -Format 'yyyyMMdd-HHmmss'))
    [void](Invoke-AllingoWsl -Settings $settings -Script ('tar -czf - -C ' + (ConvertTo-BashLiteral $settings.KitDir) + ' env') -OutFile $bk -TimeoutSec 120 -Description 'sao lưu env')
    Add-AllingoResult $results 'Bản sao env/' 'OK' "$bk – CHÉP RA NGOÀI MÁY CHỦ (USB/trình quản lý mật khẩu); thiếu nó không giải mã được bản sao lưu"

    # thông tin email cho watchdog (DPAPI của tài khoản này)
    $settings.Domain = $domain
    $settings.AlertTo = $cfg.AdminEmail
    $settings.AlertFrom = $cfg.GmailAddress
    if ($testProviders) {
        $settings.AlertSmtpHost = '127.0.0.1'; $settings.AlertSmtpPort = 11025
        $cred = New-Object System.Management.Automation.PSCredential('test', (New-Object Security.SecureString))
    } else {
        $sec = New-Object Security.SecureString
        foreach ($ch in $cfg.GmailAppPassword.ToCharArray()) { $sec.AppendChar($ch) }
        $cred = New-Object System.Management.Automation.PSCredential($cfg.GmailAddress, $sec)
    }
    [void](Save-AllingoAlertCredential -Settings $settings -Credential $cred)
    Save-AllingoSetting -Settings $settings

    # ======================================================================================================= 5. image
    Write-AllingoLog "Image ($ImageSource)" -Level Step
    $webSuffix = Get-AllingoImage -Settings $settings -Release $release -Source $ImageSource -Domain $domain -Archive $ImageArchive `
        -GhcrUser ([string]$cfg.GhcrUser) -GhcrToken ([string]$cfg.GhcrToken) -UiLocales $cfg.UiLocales -GoogleClientId ([string]$cfg.GoogleClientId)
    Set-AllingoWslEnv -Settings $settings -File 'compose.env' -Values ([ordered]@{ WEB_TAG_SUFFIX = $webSuffix })
    Add-AllingoResult $results 'Image' 'OK' ("$($release.images.prefix) tag $($release.images.tag), web hậu tố '$webSuffix' ($ImageSource)")

    # ======================================================================================================= 6. first-run
    Write-AllingoLog 'Khởi tạo (first-run.sh: DB, migrate, seed, CMS, media, chỉ mục) – 5–15 phút' -Level Step
    [void](Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ('cd ' + (ConvertTo-BashLiteral $settings.KitDir) + ' && mkdir -p state && { [ -f state/caddy-root.crt ] || : >state/caddy-root.crt; } && chmod 0644 state/caddy-root.crt') -TimeoutSec 60 -Description 'chuẩn bị state/')
    $frArgs = @($release.images.tag, '--no-pull')
    if ($SkipOpsCheck -or $TestMode) { $frArgs += '--skip-opscheck' }
    if ($FirstRunFrom) { $frArgs += @('--from', $FirstRunFrom) }
    [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/first-run.sh' -Arguments $frArgs -TimeoutSec 7200 -Description 'first-run.sh')
    if ($testProviders) {
        # compose.local.yml: Mailpit thay Gmail (deploy.sh chỉ bật các service production) – http://127.0.0.1:18025
        [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/dc.sh' -Arguments @('up', '-d', 'mailpit') -TimeoutSec 300 -Description 'dc.sh up -d mailpit')
    }
    Add-AllingoResult $results 'first-run.sh' 'OK' "tag $($release.images.tag)$(if ($SkipOpsCheck -or $TestMode) { ' (bỏ ops:check)' })"
    $sd = Invoke-AllingoWsl -Settings $settings -Script ('exec bash ' + (ConvertTo-BashLiteral "$($settings.KitDir)/scripts/install-systemd.sh") + ' --user ' + $settings.LinuxUser) -AllowFail -TimeoutSec 120
    Add-AllingoResult $results 'Timer sao lưu + healthwatch' $(if ($sd.ExitCode -eq 0) { 'OK' } else { 'CẢNH BÁO' }) $(if ($sd.ExitCode -eq 0) { 'allingo-backup 02:30, allingo-healthwatch 15 phút (systemd trong WSL)' } else { $sd.Error.Trim() })

    # ======================================================================================================= 7. Caddy cho Windows
    Write-AllingoLog 'Caddy cho Windows' -Level Step
    $ip = Get-AllingoWslIp -Settings $settings
    if (-not $ip) { throw 'Không lấy được IP WSL' }
    $tls = if ($TestMode) { 'internal' } else { $cfg.AcmeEmail }
    [void](Write-AllingoCaddyConfig -Settings $settings -KitRoot $kitRoot -Domain $domain -Upstream $ip -Tls $tls)
    $how = Start-AllingoCaddy -Settings $settings -Restart
    if (-not (Wait-AllingoCaddy -Settings $settings -TimeoutSec 40)) { throw "Caddy không chạy – xem $($settings.LogDir)\caddy.log" }
    Add-AllingoResult $results 'Caddy cho Windows' 'OK' "chạy ($how), upstream $ip, cổng $($settings.HttpPort)/$($settings.HttpsPort), TLS $tls"
    if (-not (Get-ScheduledTask -TaskName $settings.TaskWatchdog -ErrorAction SilentlyContinue)) {
        Add-AllingoResult $results 'Tác vụ theo lịch' 'CẢNH BÁO' 'chưa có keepalive/watchdog – chạy lại Install-AllingoPrereqs.ps1'
    }

    # ======================================================================================================= 8. kiểm khói
    Write-AllingoLog 'Kiểm khói' -Level Step
    $smoke = Test-AllingoSmoke -Settings $settings -Domain $domain
    foreach ($r in $smoke.Results) { $results.Add($r) }
    Save-AllingoDeployState -Settings $settings -Version $release.version -ImageTag $release.images.tag -ImageSource $ImageSource -WebSuffix $webSuffix -Action 'first-deploy'
    Write-AllingoEvent -Message "Allingo $($release.version) đã deploy lần đầu ($domain)" -EventId 1001 | Out-Null
    Write-AllingoSummary -List $results -Title "Deploy lần đầu Allingo $($release.version)"
    if (-not $smoke.Ok) { Write-AllingoLog "Kiểm khói có mục LỖI – xem $log; trạng thái: Get-AllingoStatus.ps1" -Level Error; exit 1 }

    # ======================================================================================================= 9. bước tiếp theo
    $pub = ''
    if (-not $TestMode) {
        $t = Invoke-AllingoHttp -Url 'https://www.cloudflare.com/cdn-cgi/trace' -TimeoutSec 10
        $m = [regex]::Match($t.Body, '(?m)^ip=(.+)$')
        if ($m.Success) { $pub = $m.Groups[1].Value.Trim() }
    }
    if (-not $pub) { $pub = '<IP công khai của máy chủ>' }
    Write-Host ''
    Write-Host 'Cloudflare → DNS → Records: tạo 5 bản ghi (Proxied – đám mây cam):' -ForegroundColor Cyan
    $dns = foreach ($n in '@', 'app', 'api', 'cms', 's3') { [pscustomobject][ordered]@{ Type = 'A'; Name = $n; Content = $pub; Proxy = 'Proxied' } }
    Write-Host (($dns | Format-Table -AutoSize | Out-String).TrimEnd())
    Write-Host ''
    Write-Host 'Tiếp theo (runbook docs/runbooks/deploy-windows-server.md):' -ForegroundColor Cyan
    Write-Host '  1. Cloudflare: SSL/TLS = Full (strict); Edge Certificates: Always Use HTTPS = TẮT; Network: WebSockets bật; Cache Rule bỏ qua URL có X-Amz-Signature.'
    Write-Host '  2. Mở cổng 80/443 trên router/tường lửa phía trước máy chủ (NAT về máy này). Caddy tự lấy chứng chỉ Let''s Encrypt khi DNS trỏ đúng.'
    Write-Host "  3. Chép $($settings.SecretsBackupDir) ra ngoài máy chủ (USB mã hoá / trình quản lý mật khẩu)."
    Write-Host "  4. Tạo tài khoản quản trị: đăng ký trên https://app.$domain rồi cấp quyền (runbook §7); CMS: https://cms.$domain/admin."
    Write-Host '  5. Sao lưu thử: .\Backup-Allingo.ps1 ; xem trạng thái: .\Get-AllingoStatus.ps1 ; APK: .\Publish-AllingoApk.ps1 -Apk <tệp> -Version <x.y.z>'
    Write-AllingoLog "Xong. Log: $log" -Level Ok
    exit 0
} catch {
    Write-AllingoLog ("LỖI: " + $_.Exception.Message) -Level Error
    Write-AllingoLog ("  tại " + $_.InvocationInfo.PositionMessage) -Level Detail -NoConsole
    Write-AllingoSummary -List $results -Title 'Deploy lần đầu (dừng vì lỗi)'
    Write-AllingoLog "Sửa lỗi rồi chạy lại (an toàn: các bước idempotent; first-run tiếp từ một bước: -FirstRunFrom <bước> -Force). Log: $log" -Level Warn
    exit 1
} finally {
    Exit-AllingoMaintenance -Settings $settings
}
