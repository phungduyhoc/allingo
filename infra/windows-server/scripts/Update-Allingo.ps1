#Requires -Version 5.1
<#
.SYNOPSIS
  Cập nhật Allingo lên phiên bản mới trên Windows Server 2022 + WSL2 (ADR-0057). Lỗi → tự quay về bản đang chạy.
.DESCRIPTION
  1. Lấy bộ triển khai: -Kit <zip|thư mục> hoặc -Version vX.Y.Z (tải Allingo-Deploy-X.Y.Z.zip từ GitHub Releases của repository
     trong release.json đang chạy) → kiểm CHECKSUMS.sha256 + release.json; phiên bản mới phải lớn hơn bản đang chạy (trừ -Force).
  2. Sao lưu trước: backup.sh (khi đã cấu hình B2/R2) hoặc pg_dump nhanh vào backups/pre-update-*.dump (-SkipBackup để bỏ).
  3. Chép kit mới vào /opt/allingo (giữ env/, state/, backups/); KHOÁ ENV MỚI từ *.env.example được thêm với giá trị mặc định
     (không bao giờ ghi đè giá trị đang có) và liệt kê tên; khoá mới cần điền tay (__FILL_ME__) → dừng trước khi deploy.
  4. Image theo -ImageSource (ghcr | build | archive) → deploy.sh <tag> (ops:check → migrate → api/worker/web/cms → kiểm khói).
     deploy.sh lỗi ở bất kỳ bước nào → deploy.sh <tag cũ> --rollback (image cũ còn trên máy) và thoát mã ≠ 0.
  5. Caddyfile đổi → validate + reload Caddy cho Windows; cập nhật script ở <InstallRoot>\scripts; kiểm khói qua Caddy.
  -DryRun: chỉ in kế hoạch (phiên bản, khoá env mới, image) – không thay đổi gì.
.EXAMPLE
  .\Update-Allingo.ps1 -Kit D:\Downloads\Allingo-Deploy-1.0.1.zip
.EXAMPLE
  .\Update-Allingo.ps1 -Version v1.0.1 -DryRun
#>
[CmdletBinding()]
param(
    [string]$Kit,
    [string]$Version,
    [string]$InstallRoot,
    [string]$DistroName,
    [ValidateSet('ghcr', 'build', 'archive', 'local')][string]$ImageSource = 'ghcr',
    [string]$ImageArchive,
    [string]$ImageTag,
    [switch]$TestMode,
    [switch]$DryRun,
    [switch]$SkipBackup,
    [switch]$WithSeed,
    [switch]$SkipOpsCheck,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AllingoCommon.psm1') -Force

$settings = Read-AllingoSetting -InstallRoot $InstallRoot -DistroName $DistroName -TestMode:$TestMode
$log = Start-AllingoLog -Settings $settings -Name ($(if ($DryRun) { 'update-dryrun' } else { 'update' }))
$results = New-AllingoResultList
$state = Read-AllingoDeployState -Settings $settings
if (-not $state) { throw 'Chưa deploy lần đầu (state\deployed.json) – chạy Deploy-AllingoFirst.ps1' }
Write-AllingoLog ("Allingo – cập nhật{0} · đang chạy {1} (tag {2}) · log {3}" -f $(if ($DryRun) { ' (DRY RUN)' } else { '' }), $state.version, $state.image_tag, $log) -Level Step
$exitCode = 0
Enter-AllingoMaintenance -Settings $settings -Reason 'Update-Allingo'
try {
    # ======================================================================================================= 1. bộ triển khai mới
    if (-not $Kit -and -not $Version) { throw 'Cần -Kit <Allingo-Deploy-x.y.z.zip> hoặc -Version vX.Y.Z' }
    if (-not $Kit) {
        $curRel = Read-AllingoRelease -Path (Join-Path $settings.ReleasesDir (Join-Path $state.version 'release.json'))
        $v = $Version.TrimStart('v', 'V')
        if (-not (ConvertTo-AllingoSemVer $v)) { throw "Phiên bản không hợp lệ: $Version" }
        $url = "$($curRel.repository)/releases/download/v$v/Allingo-Deploy-$v.zip"
        $Kit = Join-Path $settings.CacheDir "Allingo-Deploy-$v.zip"
        Write-AllingoLog "Tải $url"
        $r = Invoke-AllingoProcess -FilePath (Get-AllingoCurlExe) -ArgumentList @('-fL', '--retry', '3', '-sS', '-o', $Kit, $url) -TimeoutSec 900
        if ($r.ExitCode -ne 0) { throw "Không tải được $url ($($r.Error.Trim()))" }
        $sumUrl = "$url.sha256"
        $s = Invoke-AllingoHttp -Url $sumUrl -TimeoutSec 30
        if ($s.Code -eq 200 -and $s.Body -match '([0-9a-f]{64})') {
            if (-not (Test-AllingoSha256 -Path $Kit -Expected $Matches[1])) { throw "SHA-256 của $Kit không khớp $sumUrl" }
            Write-AllingoLog "SHA-256 zip khớp $sumUrl" -Level Ok
        } else { Write-AllingoLog "Không có $sumUrl – chỉ kiểm CHECKSUMS.sha256 bên trong zip" -Level Warn }
    }
    $bundle = Expand-AllingoKit -Settings $settings -Kit $Kit
    $release = $bundle.Release
    $kitRoot = Join-Path $bundle.Root 'kit'
    $cmp = Compare-AllingoVersion -A $release.version -B $state.version
    if ($cmp -le 0 -and -not $Force) { throw "Bản $($release.version) không mới hơn bản đang chạy $($state.version) (dùng -Force nếu cố ý)" }
    $tag = if ($ImageTag) { $ImageTag } else { $release.images.tag }
    $prevTag = $state.image_tag
    $domain = $settings.Domain
    Add-AllingoResult $results 'Phiên bản' 'OK' "$($state.version) (tag $prevTag) → $($release.version) (tag $tag)"

    [void](Start-AllingoKeepalive -Settings $settings)
    if (-not (Wait-AllingoDocker -Settings $settings -TimeoutSec 180)) { throw 'Docker trong distro không trả lời' }

    # ======================================================================================================= 2. khoá env mới (xem trước)
    $merge = Get-Content -LiteralPath (Join-Path $kitRoot 'infra\windows-server\linux\env-merge.sh') -Raw -Encoding UTF8
    $exDir = ConvertTo-AllingoWslPath (Join-Path $kitRoot 'infra\vps')
    $sh = 'ENV_DIR=' + (ConvertTo-BashLiteral "$($settings.KitDir)/env") + ' exec bash -s -- "$@"'
    $preview = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script $sh -Arguments @($exDir, '--dry-run') -InputText $merge -AllowFail -TimeoutSec 120
    if ($preview.ExitCode -notin 0, 3) { throw "env-merge.sh --dry-run lỗi ($($preview.ExitCode)): $($preview.Error.Trim())" }
    $newKeys = @($preview.Output | Where-Object { $_ -match '^(ADD|FILL|NEW_FILE) ' })
    if ($newKeys.Count -gt 0) { Add-AllingoResult $results 'Khoá env mới' $(if ($preview.ExitCode -eq 3) { 'CẢNH BÁO' } else { 'OK' }) ($newKeys -join '; ') }
    else { Add-AllingoResult $results 'Khoá env mới' 'OK' 'không có' }
    if ($DryRun) {
        Add-AllingoResult $results 'Image' 'BỎ QUA' "DRY RUN – sẽ lấy theo $ImageSource ($($release.images.prefix), tag $tag)"
        Add-AllingoResult $results 'Kế hoạch' 'BỎ QUA' "DRY RUN – sẽ: sao lưu$(if ($SkipBackup) { ' (bỏ)' }) → chép kit → gộp env → deploy.sh $tag → lỗi thì rollback về $prevTag"
        Write-AllingoSummary -List $results -Title "Cập nhật $($state.version) → $($release.version) (DRY RUN)"
        exit 0
    }
    if ($preview.ExitCode -eq 3) {
        $fill = ($newKeys | Where-Object { $_ -match '^FILL ' }) -join '; '
        throw "Bản mới cần điền tay khoá env: $fill – thêm vào /opt/allingo/infra/vps/env/ rồi chạy lại"
    }

    # ======================================================================================================= 3. sao lưu trước
    if ($SkipBackup) { Add-AllingoResult $results 'Sao lưu trước cập nhật' 'BỎ QUA' '-SkipBackup' }
    else {
        Write-AllingoLog 'Sao lưu trước cập nhật' -Level Step
        $benv = Get-AllingoWslEnv -Settings $settings -File 'backup.env'
        if ($benv['RESTIC_REPOSITORY'] -and $benv['RESTIC_REPOSITORY'] -ne '/restic-local' -and $benv['RESTIC_REPOSITORY'] -notmatch '__FILL_ME__') {
            [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/backup.sh' -TimeoutSec 14400 -Description 'backup.sh')
            Add-AllingoResult $results 'Sao lưu trước cập nhật' 'OK' 'backup.sh (dump + restic B2/R2)'
        } else {
            $pg = @'
set -euo pipefail
. scripts/lib.sh
prepare_backup_dirs
f="pre-update-$(date +%Y%m%d-%H%M%S).dump"
u="$(env_get "$ENV_DIR/postgres.env" POSTGRES_USER allingo_admin)"; d="$(env_get "$ENV_DIR/postgres.env" POSTGRES_DB allingo)"
dc exec -T -u postgres postgres pg_dump -U "$u" -d "$d" -Fc -f "/backups/pg/$f"
echo "backups/pg/$f $(dc exec -T postgres stat -c %s "/backups/pg/$f") byte"
'@
            $r = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ('cd ' + (ConvertTo-BashLiteral $settings.KitDir) + "`n" + $pg) -Stream -TimeoutSec 3600 -Description 'pg_dump trước cập nhật'
            Add-AllingoResult $results 'Sao lưu trước cập nhật' 'OK' ("pg_dump nhanh: " + ($r.Output | Select-Object -Last 1))
        }
    }

    # ======================================================================================================= 4. kit + env
    Write-AllingoLog 'Chép bộ triển khai mới + gộp env' -Level Step
    Copy-AllingoKitToWsl -Settings $settings -BundleRoot $bundle.Root
    $m = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ('exec bash ' + (ConvertTo-BashLiteral "$($settings.WinKitDir)/linux/env-merge.sh") + ' "$@"') -Arguments @($settings.KitDir) -AllowFail -TimeoutSec 120
    if ($m.ExitCode -notin 0, 3) { throw "env-merge.sh lỗi ($($m.ExitCode)): $($m.Error.Trim())" }
    foreach ($l in @($m.Output | Where-Object { $_ -match '^(ADD|FILL|NEW_FILE) ' })) { Write-AllingoLog "env-merge: $l" }
    if (@($m.Output | Where-Object { $_ -match '^NEW_FILE ' }).Count -gt 0) {
        [void](Invoke-AllingoKit -Settings $settings -Command 'scripts/gen-secrets.sh' -Description 'gen-secrets.sh (tệp env mới)')
    }

    # ======================================================================================================= 5. image + deploy
    Write-AllingoLog "Image ($ImageSource)" -Level Step
    $curWeb = (Get-AllingoWslEnv -Settings $settings -File 'compose.env')['WEB_TAG_SUFFIX']
    $webSuffix = Get-AllingoImage -Settings $settings -Release $release -Source $ImageSource -Domain $domain -Archive $ImageArchive -Tag $tag
    if ($webSuffix -ne $curWeb) {
        # deploy.sh và rollback dùng chung WEB_TAG_SUFFIX → giữ image web cũ cùng hậu tố mới để quay về được
        $oldRef = Get-AllingoImageRef $release.images.prefix $prevTag 'web' $curWeb
        $newOld = Get-AllingoImageRef $release.images.prefix $prevTag 'web' $webSuffix
        [void](Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script 'docker image inspect "$1" >/dev/null 2>&1 && docker tag "$1" "$2" || true' -Arguments @($oldRef, $newOld) -AllowFail -TimeoutSec 60)
        Set-AllingoWslEnv -Settings $settings -File 'compose.env' -Values ([ordered]@{ WEB_TAG_SUFFIX = $webSuffix })
    }
    Write-AllingoLog "deploy.sh $tag" -Level Step
    $dArgs = @($tag, '--no-pull')
    if ($WithSeed) { $dArgs += '--with-seed' }
    if ($SkipOpsCheck -or $TestMode) { $dArgs += '--skip-opscheck' }
    $d = Invoke-AllingoKit -Settings $settings -Command 'scripts/deploy.sh' -Arguments $dArgs -TimeoutSec 5400 -AllowFail -Description 'deploy.sh'
    if ($d.ExitCode -eq 0) {
        # Phòng thủ: mọi container ứng dụng phải chạy đúng image của tag mới (không bị tiến trình khác dựng lại bằng tag cũ)
        $chk = Invoke-AllingoWsl -Settings $settings -User $settings.LinuxUser -Script ('cd ' + (ConvertTo-BashLiteral $settings.KitDir) + ' && for s in api worker web cms; do c=$(scripts/dc.sh ps -q "$s" | head -n 1); echo "$s $(docker inspect -f "{{.Config.Image}}" "$c" 2>/dev/null)"; done') -AllowFail -TimeoutSec 120
        $want = @{}
        foreach ($s in 'api', 'web', 'cms') { $want[$s] = Get-AllingoImageRef -Prefix $release.images.prefix -Tag $tag -Service $s -WebSuffix $webSuffix }
        $want['worker'] = $want['api']
        $wrong = @($chk.Output | Where-Object { $_ -match '^(api|worker|web|cms) (.*)$' -and $Matches[2] -ne $want[$Matches[1]] })
        if ($wrong.Count -gt 0) { Write-AllingoLog ("Container không chạy image $tag" + ': ' + ($wrong -join '; ')) -Level Error; $d = [pscustomobject]@{ ExitCode = 97 } }
    }
    if ($d.ExitCode -ne 0) {
        $exitCode = 2
        Add-AllingoResult $results "deploy.sh $tag" 'LỖI' "mã $($d.ExitCode) – tự quay về $prevTag"
        Write-AllingoLog "deploy.sh lỗi – rollback về $prevTag" -Level Error
        $rb = Invoke-AllingoKit -Settings $settings -Command 'scripts/deploy.sh' -Arguments @($prevTag, '--rollback', '--no-pull') -TimeoutSec 3600 -AllowFail -Description 'rollback'
        if ($rb.ExitCode -eq 0) {
            Add-AllingoResult $results "Rollback về $prevTag" 'OK' 'bản cũ chạy lại, kiểm khói của deploy.sh đạt'
            Save-AllingoDeployState -Settings $settings -Version $state.version -ImageTag $prevTag -ImageSource $state.image_source -WebSuffix $webSuffix -Action "rollback-after-failed-$($release.version)"
            Send-AllingoAlert -Settings $settings -Subject "Cập nhật $($release.version) LỖI – đã quay về $($state.version)" -Body "deploy.sh $tag mã $($d.ExitCode); rollback về $prevTag đạt. Log: $log" -WslUp | Out-Null
        } else {
            Add-AllingoResult $results "Rollback về $prevTag" 'LỖI' "mã $($rb.ExitCode) – xem log, runbook §10"
            Send-AllingoAlert -Settings $settings -Subject "Cập nhật $($release.version) LỖI, rollback LỖI" -Body "Cần xử lý tay. Log: $log" -WslUp | Out-Null
        }
        Write-AllingoEvent -Message "Cập nhật Allingo $($release.version) lỗi – rollback về $prevTag (mã $($rb.ExitCode))" -EntryType Error -EventId 3002 | Out-Null
        Write-AllingoSummary -List $results -Title "Cập nhật $($state.version) → $($release.version) THẤT BẠI"
        exit $exitCode
    }
    Add-AllingoResult $results "deploy.sh $tag" 'OK' 'ops:check/migrate/kiểm khói của deploy.sh đạt'
    Save-AllingoDeployState -Settings $settings -Version $release.version -ImageTag $tag -ImageSource $ImageSource -WebSuffix $webSuffix -Action 'update' -PreviousVersion $state.version -PreviousTag $prevTag

    # ======================================================================================================= 6. Caddy + script + kiểm khói
    $ip = Get-AllingoWslIp -Settings $settings
    $caddyEnv = Import-AllingoCaddyEnvironment -Settings $settings
    $changed = Write-AllingoCaddyConfig -Settings $settings -KitRoot $kitRoot -Domain $domain -Upstream $ip -Tls $caddyEnv['CADDY_TLS']
    if ($changed) {
        $rl = Invoke-AllingoCaddy -Settings $settings -Action reload
        if ($rl.ExitCode -ne 0) { [void](Start-AllingoCaddy -Settings $settings -Restart) }
        Add-AllingoResult $results 'Caddy cho Windows' 'OK' 'cấu hình đổi → đã nạp lại'
    } else { Add-AllingoResult $results 'Caddy cho Windows' 'OK' 'cấu hình không đổi' }
    Copy-Item -Path (Join-Path $bundle.Root 'scripts\*.ps1'), (Join-Path $bundle.Root 'scripts\*.psm1') -Destination $settings.ScriptsDir -Force
    $smoke = Test-AllingoSmoke -Settings $settings -Domain $domain
    foreach ($r in $smoke.Results) { $results.Add($r) }
    if (-not $smoke.Ok) { $exitCode = 1 }
    Write-AllingoEvent -Message "Allingo đã cập nhật $($state.version) → $($release.version)" -EventId 1002 | Out-Null
    Write-AllingoSummary -List $results -Title "Cập nhật $($state.version) → $($release.version)"
    if ($exitCode -ne 0) { Write-AllingoLog "Đã cập nhật nhưng kiểm khói qua Caddy có lỗi – Get-AllingoStatus.ps1 / Rollback-Allingo.ps1. Log: $log" -Level Warn }
    else { Write-AllingoLog "Xong: $($release.version) đang chạy. Quay về bản trước: .\Rollback-Allingo.ps1. Log: $log" -Level Ok }
    exit $exitCode
} catch {
    Write-AllingoLog ("LỖI: " + $_.Exception.Message) -Level Error
    Write-AllingoLog ("  tại " + $_.InvocationInfo.PositionMessage) -Level Detail -NoConsole
    Write-AllingoSummary -List $results -Title 'Cập nhật (dừng vì lỗi)'
    exit 1
} finally {
    Exit-AllingoMaintenance -Settings $settings
}
