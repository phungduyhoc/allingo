#Requires -Version 5.1
<#
.SYNOPSIS
  Đăng APK Android lên thư mục tải về: https://app.<DOMAIN>/downloads/allingo-<version>.apk + manifest.json (ADR-0057).
.DESCRIPTION
  Chép tệp vào <InstallRoot>\downloads\allingo-<version>.apk, ghi manifest.json
  { "android": { "version", "file", "url", "size", "sha256", "published_at", "notes" } } (trang "Tải ứng dụng" của web đọc tệp này;
  Caddy phục vụ manifest.json với Cache-Control: no-cache). Giữ -Keep bản APK mới nhất (mặc định 3), xoá bản cũ hơn.
  Kiểm tệp là ZIP (APK bắt đầu bằng "PK") trừ khi -SkipApkCheck.
.EXAMPLE
  .\Publish-AllingoApk.ps1 -Apk D:\build\app-release.apk -Version 1.0.0 -ReleaseNotes 'Bản đầu tiên'
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Apk,
    [Parameter(Mandatory)][string]$Version,
    [string]$ReleaseNotes = '',
    [string]$InstallRoot,
    [int]$Keep = 3,
    [switch]$SkipApkCheck,
    [switch]$TestMode
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$settings = Read-AllingoSetting -InstallRoot $InstallRoot -TestMode:$TestMode
$log = Start-AllingoLog -Settings $settings -Name 'publish-apk'
$v = $Version.TrimStart('v', 'V')
if ($v -notmatch '^\d{1,4}\.\d{1,4}\.\d{1,6}$') { throw "Phiên bản APK phải dạng x.y.z (vd 1.0.0) – trang Tải ứng dụng bỏ qua dạng khác: $Version" }
$src = (Resolve-Path -LiteralPath $Apk).Path
$fs = [IO.File]::OpenRead($src)
try { $head = New-Object byte[] 4; [void]$fs.Read($head, 0, 4) } finally { $fs.Close() }
if (-not $SkipApkCheck -and -not ($head[0] -eq 0x50 -and $head[1] -eq 0x4B -and $head[2] -eq 3 -and $head[3] -eq 4)) {
    throw "$src không phải APK (ZIP) – dùng -SkipApkCheck nếu chắc chắn"
}
if (-not (Test-Path -LiteralPath $settings.DownloadsDir)) { New-Item -ItemType Directory -Path $settings.DownloadsDir -Force | Out-Null }
$name = "allingo-$v.apk"
$dst = Join-Path $settings.DownloadsDir $name
Copy-Item -LiteralPath $src -Destination "$dst.tmp" -Force
Move-Item -LiteralPath "$dst.tmp" -Destination $dst -Force
$sha = Get-AllingoSha256 -Path $dst
$size = (Get-Item -LiteralPath $dst).Length
$manifestPath = Join-Path $settings.DownloadsDir 'manifest.json'
$existing = $null
if (Test-Path -LiteralPath $manifestPath) {
    try { $existing = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch { Write-AllingoLog 'manifest.json cũ hỏng – ghi mới' -Level Warn }
}
$manifest = New-AllingoApkManifest -Existing $existing -Version $v -File $name -Size $size -Sha256 $sha -PublishedAt (Get-Date) -Notes $ReleaseNotes
Write-AllingoTextFile -Path $manifestPath -Text (ConvertTo-AllingoJson $manifest)
Write-AllingoLog ("Đã đăng {0} ({1:N1} MB, SHA-256 {2})" -f $name, ($size / 1MB), $sha) -Level Ok

$old = Get-ChildItem -LiteralPath $settings.DownloadsDir -Filter 'allingo-*.apk' | Sort-Object LastWriteTime -Descending | Select-Object -Skip ([Math]::Max(1, $Keep))
foreach ($f in $old) { Remove-Item -LiteralPath $f.FullName -Force; Write-AllingoLog "Xoá APK cũ $($f.Name)" }

if ($settings.Domain) {
    $hp = if ($settings.HttpsPort -ne 443) { ':' + $settings.HttpsPort } else { '' }
    $url = "https://app.$($settings.Domain)$hp/downloads/manifest.json"
    $r = Invoke-AllingoHttp -Url $url -ResolveIp '127.0.0.1' -Insecure:$settings.TestMode
    if ($r.Code -eq 200 -and $r.Body -match [regex]::Escape($sha)) { Write-AllingoLog "Kiểm qua Caddy: $url → 200, manifest mới" -Level Ok }
    else { Write-AllingoLog "Kiểm qua Caddy: $url → $($r.Code) $($r.Error)" -Level Warn }
    Write-Host "Tải về: https://app.$($settings.Domain)$hp/downloads/$name"
}
Write-AllingoLog "Log: $log"
