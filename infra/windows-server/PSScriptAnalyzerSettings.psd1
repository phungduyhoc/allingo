# PSScriptAnalyzer cho bộ triển khai Windows Server (ADR-0057):
#   Invoke-ScriptAnalyzer -Path infra\windows-server -Recurse -Settings infra\windows-server\PSScriptAnalyzerSettings.psd1
@{
    Severity     = @('Error', 'Warning', 'Information')
    ExcludeRules = @(
        # Script cho người vận hành chạy trong console: bảng tóm tắt + màu theo mức. Mọi dòng cũng đi vào tệp log qua Write-AllingoLog
        # (Write-Host không dùng cho dữ liệu trả về – hàm trả đối tượng/giá trị qua pipeline).
        'PSAvoidUsingWriteHost',
        # Hàm New-/Set-/Start-/Update-… của module là bước nội bộ của Install/Deploy/Update; xem trước bằng -CheckOnly (Install) và
        # -DryRun (Update) thay cho -WhatIf/-Confirm trên từng hàm.
        'PSUseShouldProcessForStateChangingFunctions'
    )
}
