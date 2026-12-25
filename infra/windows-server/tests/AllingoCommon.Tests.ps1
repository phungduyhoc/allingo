#Requires -Version 5.1
# Pester 5 – hàm thuần của AllingoCommon.psm1 (ADR-0057). Chạy:
#   Invoke-Pester -Path infra\windows-server\tests -Output Detailed
BeforeAll {
    $here = Split-Path -Parent $PSCommandPath
    $script:WsRoot = Split-Path -Parent $here
    Import-Module (Join-Path $script:WsRoot 'scripts\AllingoCommon.psm1') -Force
    $script:Tmp = Join-Path ([IO.Path]::GetTempPath()) ('allingo-pester-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $script:Tmp | Out-Null
    function New-TestRelease {
        $base = Get-Content -LiteralPath (Join-Path $script:WsRoot 'release.base.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        $img = { param($s, $suf) [pscustomobject]@{ ref = "ghcr.io/chu/allingo-${s}:sha-abc$suf"; digest = ('sha256:' + ('a' * 64)) } }
        $base | Add-Member -NotePropertyName version -NotePropertyValue '1.0.0'
        $base | Add-Member -NotePropertyName git_tag -NotePropertyValue 'v1.0.0'
        $base | Add-Member -NotePropertyName git_commit -NotePropertyValue ('0123456789abcdef' * 2 + '01234567')
        $base | Add-Member -NotePropertyName repository -NotePropertyValue 'https://github.com/chu/allingo'
        $base | Add-Member -NotePropertyName images -NotePropertyValue ([pscustomobject]@{
                prefix = 'ghcr.io/chu'; tag = 'sha-abc'; web_suffix = '-vps'; web_domain = 'allingo.vn'
                api = (& $img 'api' ''); web = (& $img 'web' '-vps'); cms = (& $img 'cms' ''); tools = (& $img 'tools' '')
            })
        return $base
    }
}
AfterAll { Remove-Item -LiteralPath $script:Tmp -Recurse -Force -ErrorAction SilentlyContinue }

Describe 'Compare-AllingoVersion / ConvertTo-AllingoSemVer' {
    It 'so phiên bản chính' {
        Compare-AllingoVersion '1.0.0' '1.0.1' | Should -Be -1
        Compare-AllingoVersion 'v1.2.0' '1.1.9' | Should -Be 1
        Compare-AllingoVersion 'v2.0.0' '2.0.0' | Should -Be 0
        Compare-AllingoVersion '1.10.0' '1.9.9' | Should -Be 1
    }
    It 'thứ tự pre-release theo SemVer 2.0' {
        $order = '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'
        for ($i = 0; $i -lt $order.Count - 1; $i++) { Compare-AllingoVersion $order[$i] $order[$i + 1] | Should -Be -1 }
        Compare-AllingoVersion '1.0.1-test' '1.0.0' | Should -Be 1
    }
    It 'build metadata không ảnh hưởng' { Compare-AllingoVersion '1.0.0+abc' '1.0.0+def' | Should -Be 0 }
    It 'phiên bản sai → lỗi' {
        { Compare-AllingoVersion 'abc' '1.0.0' } | Should -Throw
        ConvertTo-AllingoSemVer '1.0' | Should -BeNullOrEmpty
        (ConvertTo-AllingoSemVer 'v3.4.5-rc.2').Pre | Should -Be 'rc.2'
    }
}

Describe 'Test-AllingoRelease' {
    It 'release.base.json đủ cho Install (-InstallOnly)' {
        $base = Get-Content -LiteralPath (Join-Path $script:WsRoot 'release.base.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        @(Test-AllingoRelease -Release $base -InstallOnly) | Should -HaveCount 0
        @(Test-AllingoRelease -Release $base).Count | Should -BeGreaterThan 0
    }
    It 'release đầy đủ hợp lệ' { @(Test-AllingoRelease -Release (New-TestRelease)) | Should -HaveCount 0 }
    It 'báo lỗi digest/sha/ref/prefix sai' {
        $r = New-TestRelease
        $r.images.api.digest = 'sha256:xyz'
        $r.caddy.sha256 = 'ABC'
        $r.images.web.ref = 'Ghcr.io/Chu/web'
        $r.images.prefix = 'GHCR.IO/Chu'
        $e = @(Test-AllingoRelease -Release $r)
        ($e -join ';') | Should -Match 'images.api.digest'
        ($e -join ';') | Should -Match 'caddy.sha256'
        ($e -join ';') | Should -Match 'images.web.ref'
        ($e -join ';') | Should -Match 'images.prefix'
    }
    It 'digest null được chấp nhận (chưa biết)' {
        $r = New-TestRelease
        $r.images.cms.digest = $null
        @(Test-AllingoRelease -Release $r) | Should -HaveCount 0
    }
    It 'thiếu images / version sai' {
        $r = New-TestRelease
        $r.version = '1.0'
        $r.PSObject.Properties.Remove('images')
        $e = (@(Test-AllingoRelease -Release $r) -join ';')
        $e | Should -Match 'version'
        $e | Should -Match 'thiếu images'
    }
    It 'đọc từ tệp' {
        $p = Join-Path $script:Tmp 'release.json'
        Write-AllingoTextFile -Path $p -Text ((New-TestRelease) | ConvertTo-Json -Depth 6)
        (Read-AllingoRelease -Path $p).images.api.ref | Should -Be 'ghcr.io/chu/allingo-api:sha-abc'
    }
}

Describe 'New-AllingoWslConfig' {
    It 'máy 16 GB / 8 nhân' {
        $c = New-AllingoWslConfig -TotalMemoryGB 16 -LogicalProcessors 8
        $c | Should -Match '(?m)^memory=12GB\r?$'
        $c | Should -Match '(?m)^processors=8\r?$'
        $c | Should -Match '(?m)^swap=3GB\r?$'
        $c | Should -Match '(?ms)^\[wsl2\].*^vmIdleTimeout=-1'
        $c | Should -Match '(?ms)^\[general\]\r?\n.*^instanceIdleTimeout=-1'
    }
    It 'máy 8 GB giữ ≥ 4 GB cho Windows' {
        $c = New-AllingoWslConfig -TotalMemoryGB 8 -LogicalProcessors 4
        $c | Should -Match '(?m)^memory=4GB'
        $c | Should -Match '(?m)^swap=2GB'
    }
    It 'máy 64 GB: giữ 20 %, swap tối đa 8 GB, swapFile thoát dấu \' {
        $c = New-AllingoWslConfig -TotalMemoryGB 64 -LogicalProcessors 32 -SwapFile 'D:\Allingo\swap.vhdx'
        $c | Should -Match '(?m)^memory=51GB'
        $c | Should -Match '(?m)^swap=8GB'
        $c | Should -Match ([regex]::Escape('swapFile=D:\\Allingo\\swap.vhdx'))
    }
}

Describe 'env: ConvertFrom-AllingoEnvText / Set-AllingoEnvValue / Get-AllingoMissingEnvKey' {
    It 'bỏ chú thích, bỏ nháy, dòng sau thắng' {
        $m = ConvertFrom-AllingoEnvText "# x`nA=1`nB=""hai ba""`n  C=bỏ`nA=3`nD='x y'`nE="
        $m['A'] | Should -Be '3'
        $m['B'] | Should -Be 'hai ba'
        $m['D'] | Should -Be 'x y'
        $m.Contains('C') | Should -BeFalse
        $m['E'] | Should -Be ''
    }
    It 'thay đúng dòng cuối, giữ vị trí; thêm khoá mới cuối tệp' {
        $t = Set-AllingoEnvValue -Text "# đầu`nA=1`nB=2`n" -Key 'A' -Value 'Allingo <a@b.c>'
        $t | Should -Be "# đầu`nA=Allingo <a@b.c>`nB=2`n"
        $t2 = Set-AllingoEnvValue -Text $t -Key 'NEW' -Value ''
        $t2 | Should -Be "# đầu`nA=Allingo <a@b.c>`nB=2`nNEW=`n"
    }
    It 'từ chối xuống dòng và tên khoá sai' {
        { Set-AllingoEnvValue -Text 'A=1' -Key 'A' -Value "x`ny" } | Should -Throw
        { Set-AllingoEnvValue -Text 'A=1' -Key 'A-B' -Value 'x' } | Should -Throw
    }
    It 'khoá mới từ tệp mẫu' {
        $k = @(Get-AllingoMissingEnvKey -ExampleText "A=1`nB=__FILL_ME__`nC=@@X@@" -CurrentText 'A=9')
        $k.Key | Should -Be @('B', 'C')
        ($k | Where-Object Key -eq 'B').NeedsFill | Should -BeTrue
        ($k | Where-Object Key -eq 'C').NeedsFill | Should -BeFalse
    }
}

Describe 'caddy.env + Caddyfile.windows' {
    It 'TestMode: cổng 8443, hậu tố cổng, đường dẫn "/"' {
        $s = New-AllingoSetting -InstallRoot 'E:\Allingo Test' -TestMode
        $v = Get-AllingoCaddyEnvValue -Settings $s -Domain 'localtest.me' -Upstream '172.20.1.2' -Tls 'internal'
        $v['ALLINGO_HTTPS_PORT'] | Should -Be '8443'
        $v['ALLINGO_PUBLIC_PORT_SUFFIX'] | Should -Be ':8443'
        $v['ALLINGO_DOWNLOADS'] | Should -Be 'E:/Allingo Test/downloads'
        $v['ALLINGO_API_PORT'] | Should -Be '14000'
        $text = New-AllingoCaddyEnv -Values $v
        $text | Should -Match '(?m)^ALLINGO_UPSTREAM=172\.20\.1\.2\r?$'
        (ConvertFrom-AllingoEnvText $text)['CADDY_TLS'] | Should -Be 'internal'
    }
    It 'production: 80/443, không hậu tố' {
        $v = Get-AllingoCaddyEnvValue -Settings (New-AllingoSetting -InstallRoot 'D:\Allingo') -Domain 'allingo.vn' -Upstream '10.0.0.2' -Tls 'ops@allingo.vn'
        $v['ALLINGO_HTTP_PORT'] | Should -Be '80'
        $v['ALLINGO_PUBLIC_PORT_SUFFIX'] | Should -Be ''
        $v['ALLINGO_WEB_PORT'] | Should -Be '3000'
    }
    It 'mọi biến {$X} của Caddyfile.windows đều có trong caddy.env' {
        $cf = Get-Content -LiteralPath (Join-Path $script:WsRoot 'Caddyfile.windows') -Raw -Encoding UTF8
        $used = [regex]::Matches($cf, '\{\$([A-Z0-9_]+)(?::[^}]*)?\}') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
        $v = Get-AllingoCaddyEnvValue -Settings (New-AllingoSetting -InstallRoot 'D:\Allingo') -Domain 'allingo.vn' -Upstream '10.0.0.2' -Tls 'x@y.z'
        foreach ($u in $used) { $v.Contains($u) | Should -BeTrue -Because "Caddyfile.windows dùng {`$$u}" }
    }
    It 'Caddyfile.windows giữ luật chặn + downloads' {
        $cf = Get-Content -LiteralPath (Join-Path $script:WsRoot 'Caddyfile.windows') -Raw -Encoding UTF8
        $cf | Should -Match '@blocked path /v1/metrics /v1/metrics/\* /v1/internal'
        $cf | Should -Match 'handle_path /downloads/\*'
        $cf | Should -Match 'application/vnd\.android\.package-archive'
        $cf | Should -Match 'import "\{\$ALLINGO_CADDY_DIR\}/cloudflare-trusted\.caddy"'
        $cf | Should -Match 'header_up X-Forwarded-For \{client_ip\}'
    }
    It 'giá trị có xuống dòng bị từ chối' {
        { New-AllingoCaddyEnv -Values ([ordered]@{ A = "x`ny" }) } | Should -Throw
    }
}

Describe 'checksum' {
    BeforeEach {
        $script:Kit = Join-Path $script:Tmp ('kit-' + [guid]::NewGuid().ToString('N').Substring(0, 6))
        New-Item -ItemType Directory -Path (Join-Path $script:Kit 'scripts') -Force | Out-Null
        Write-AllingoTextFile -Path (Join-Path $script:Kit 'release.json') -Text '{}'
        Write-AllingoTextFile -Path (Join-Path $script:Kit 'scripts\a.ps1') -Text 'Write-Output 1'
        $lines = foreach ($rel in 'release.json', 'scripts/a.ps1') { '{0}  {1}' -f (Get-AllingoSha256 (Join-Path $script:Kit ($rel -replace '/', '\'))), $rel }
        Write-AllingoTextFile -Path (Join-Path $script:Kit 'CHECKSUMS.sha256') -Text (($lines -join "`n") + "`n")
    }
    It 'khớp → không lỗi' { @(Test-AllingoKitChecksum -Root $script:Kit) | Should -HaveCount 0 }
    It 'tệp bị sửa' {
        Add-Content -LiteralPath (Join-Path $script:Kit 'scripts\a.ps1') -Value 'x'
        (@(Test-AllingoKitChecksum -Root $script:Kit) -join ';') | Should -Match 'Sai checksum: scripts/a.ps1'
    }
    It 'tệp lạ / thiếu tệp' {
        Write-AllingoTextFile -Path (Join-Path $script:Kit 'scripts\evil.ps1') -Text 'x'
        Remove-Item -LiteralPath (Join-Path $script:Kit 'release.json')
        $e = (@(Test-AllingoKitChecksum -Root $script:Kit) -join ';')
        $e | Should -Match 'Tệp lạ.*scripts/evil.ps1'
        $e | Should -Match 'Thiếu tệp: release.json'
    }
    It 'đọc định dạng sha256sum (kể cả *)' {
        $p = Join-Path $script:Tmp 'sums.txt'
        Write-AllingoTextFile -Path $p -Text ("{0}  a b.txt`n{1} *c.bin`n" -f ('A' * 64), ('b' * 64))
        $m = Read-AllingoChecksumFile -Path $p
        $m['a b.txt'] | Should -Be ('a' * 64)
        $m['c.bin'] | Should -Be ('b' * 64)
        Write-AllingoTextFile -Path $p -Text "xyz  f`n"
        { Read-AllingoChecksumFile -Path $p } | Should -Throw
    }
    It 'Test-AllingoSha256' {
        $p = Join-Path $script:Tmp 'h.txt'
        [IO.File]::WriteAllBytes($p, [Text.Encoding]::ASCII.GetBytes('abc'))
        Test-AllingoSha256 -Path $p -Expected 'BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD' | Should -BeTrue
        Test-AllingoSha256 -Path $p -Expected ('0' * 64) | Should -BeFalse
        Test-AllingoSha256 -Path (Join-Path $script:Tmp 'khong-co') -Expected ('0' * 64) | Should -BeFalse
    }
}

Describe 'manifest.json (APK)' {
    It 'đủ khoá android, giữ khoá khác' {
        $old = [pscustomobject]@{ schema_version = 1; ios = [pscustomobject]@{ store_url = 'https://apps.apple.com/x' }; android = [pscustomobject]@{ version = '0.9.0' } }
        $m = New-AllingoApkManifest -Existing $old -Version '1.0.0' -File 'allingo-1.0.0.apk' -Size 1234 -Sha256 ('c' * 64) -PublishedAt ([datetime]'2026-11-25T10:00:00Z') -Notes 'Bản đầu'
        $m.android.version | Should -Be '1.0.0'
        $m.android.file | Should -Be 'allingo-1.0.0.apk'
        $m.android.url | Should -Be '/downloads/allingo-1.0.0.apk'
        $m.android.size | Should -Be 1234
        $m.android.published_at | Should -Be '2026-11-25T10:00:00Z'
        $m.android.notes | Should -Be 'Bản đầu'
        $m.ios.store_url | Should -Be 'https://apps.apple.com/x'
        $j = ConvertTo-AllingoJson $m | ConvertFrom-Json
        $j.android.sha256 | Should -Be ('c' * 64)
    }
    It 'từ chối sha/tên tệp sai' {
        { New-AllingoApkManifest -Version '1' -File 'a.apk' -Size 1 -Sha256 'xyz' -PublishedAt (Get-Date) } | Should -Throw
        { New-AllingoApkManifest -Version '1.0.0' -File '../a.apk' -Size 1 -Sha256 ('c' * 64) -PublishedAt (Get-Date) } | Should -Throw
        { New-AllingoApkManifest -Version '1.0.0-beta' -File 'a.apk' -Size 1 -Sha256 ('c' * 64) -PublishedAt (Get-Date) } | Should -Throw
    }
    It 'ghi tệp UTF-8 không BOM' {
        $p = Join-Path $script:Tmp 'manifest.json'
        Write-AllingoTextFile -Path $p -Text '{"a":"ổn"}'
        $b = [IO.File]::ReadAllBytes($p)
        $b[0] | Should -Be ([byte][char]'{')
        [Text.Encoding]::UTF8.GetString($b) | Should -Be '{"a":"ổn"}'
    }
}

Describe 'trích dẫn đối số + đường dẫn WSL' {
    It 'ConvertTo-AllingoWinArg (quy tắc CommandLineToArgvW)' {
        ConvertTo-AllingoWinArg 'abc' | Should -Be 'abc'
        ConvertTo-AllingoWinArg '' | Should -Be '""'
        ConvertTo-AllingoWinArg 'a b' | Should -Be '"a b"'
        ConvertTo-AllingoWinArg 'say "hi"' | Should -Be '"say \"hi\""'
        ConvertTo-AllingoWinArg 'C:\dir with space\' | Should -Be '"C:\dir with space\\"'
        ConvertTo-AllingoWinArg 'eval "$(printf %s "$X" | base64 -d)"' | Should -Be '"eval \"$(printf %s \"$X\" | base64 -d)\""'
    }
    It 'ConvertTo-BashLiteral' {
        ConvertTo-BashLiteral "it's" | Should -Be "'it'\''s'"
        ConvertTo-BashLiteral '$HOME "x"' | Should -Be "'`$HOME ""x""'"
    }
    It 'ConvertTo-AllingoWslPath' {
        ConvertTo-AllingoWslPath 'E:\Allingo Test\images\a.tar' | Should -Be '/mnt/e/Allingo Test/images/a.tar'
        { ConvertTo-AllingoWslPath '\\server\share\x' } | Should -Throw
    }
}

Describe 'Test-AllingoConfig' {
    BeforeEach {
        $script:Cfg = @{ Domain = 'allingo.vn'; AdminEmail = 'ops@allingo.vn'; GmailAddress = 'a.noreply@gmail.com'; GmailAppPassword = 'abcdabcdabcdabcd'
            AnthropicApiKey = 'sk-ant-x'; AzureSpeechKey = 'k'; AzureSpeechRegion = 'southeastasia' }
    }
    It 'hợp lệ' { @(Test-AllingoConfig -Config $script:Cfg) | Should -HaveCount 0 }
    It 'tên miền con / chữ hoa / thiếu khoá AI / email sai' {
        $script:Cfg.Domain = 'app.allingo.vn'
        (@(Test-AllingoConfig -Config $script:Cfg) -join ';') | Should -Match 'GỐC'
        $script:Cfg.Domain = 'Allingo.VN'
        (@(Test-AllingoConfig -Config $script:Cfg) -join ';') | Should -Match 'Domain'
        $script:Cfg.Domain = 'allingo.vn'; $script:Cfg.AnthropicApiKey = ''
        (@(Test-AllingoConfig -Config $script:Cfg) -join ';') | Should -Match 'khoá AI'
        $script:Cfg.AnthropicApiKey = 'x'; $script:Cfg.AdminEmail = 'khong-phai-email'
        (@(Test-AllingoConfig -Config $script:Cfg) -join ';') | Should -Match 'AdminEmail'
    }
    It 'sao lưu cần đủ khoá; không cho xuống dòng' {
        $script:Cfg.BackupRepository = 's3:https://x/y'
        (@(Test-AllingoConfig -Config $script:Cfg) -join ';') | Should -Match 'BackupRepository'
        $script:Cfg.Remove('BackupRepository'); $script:Cfg.AzureSpeechKey = "a`nb"
        (@(Test-AllingoConfig -Config $script:Cfg) -join ';') | Should -Match 'xuống dòng'
    }
    It 'đọc config.example.psd1' {
        $c = Import-AllingoConfig -Path (Join-Path $script:WsRoot 'scripts\config.example.psd1')
        $c.Domain | Should -Be 'allingo.vn'
        $c.TestProviders | Should -BeFalse
    }
}

Describe 'che bí mật trong log' {
    It 'Protect-AllingoText thay giá trị đã đăng ký' {
        Add-AllingoMask 'sieu-bi-mat-123'
        Protect-AllingoText 'khoá=sieu-bi-mat-123;' | Should -Be 'khoá=****;'
        Add-AllingoMask 'ab'
        Protect-AllingoText 'ab' | Should -Be 'ab'
    }
}

Describe 'thiết lập' {
    It 'TestMode mặc định' {
        $s = New-AllingoSetting -TestMode
        $s.InstallRoot | Should -Be 'E:\AllingoServerTest'
        $s.DistroName | Should -Be 'Allingo-Test'
        $s.HttpsPort | Should -Be 8443
        $s.TaskKeepalive | Should -Be 'Allingo-Test-WSL-Keepalive'
    }
    It 'lưu + đọc lại settings.json' {
        $s = New-AllingoSetting -InstallRoot (Join-Path $script:Tmp 'root')
        $s.Domain = 'allingo.vn'
        $s.Ports.Api = 4100
        Save-AllingoSetting -Settings $s
        $r = Read-AllingoSetting -InstallRoot (Join-Path $script:Tmp 'root')
        $r.Domain | Should -Be 'allingo.vn'
        $r.Ports.Api | Should -Be 4100
        $r.Ports.Web | Should -Be 3000
    }
}
