; =============================================================================
; Allingo.exe – trình mở bản dùng thử (ADR-0053). Không có giao diện cài đặt (SilentInstall silent).
;   Allingo.exe          khởi động dịch vụ trong distro WSL "Allingo" (ẩn) nếu chưa chạy, chờ sẵn sàng, mở ứng dụng
;                        (cửa sổ ứng dụng Microsoft Edge, không có Edge thì trình duyệt mặc định) tại http://localhost:3100
;   Allingo.exe /mail    như trên rồi mở hộp thư thử nghiệm Mailpit (http://localhost:8125)
;   Allingo.exe /stop    dừng êm dịch vụ và tắt distro (giải phóng RAM)
;   Allingo.exe /logs    mở thư mục nhật ký \\wsl.localhost\Allingo\var\log\allingo
;   Allingo.exe /media   (sau khi điền khoá Azure vào allingo.env) khởi động nếu cần rồi mở cửa sổ console chạy `allingo media`
;                        – sinh lại audio đề bằng Azure Speech, hiện tiến độ, chờ Enter
; Tiến trình `wsl.exe … allingo run` chạy ẩn (CREATE_NO_WINDOW) và giữ distro sống tới khi /stop, đăng xuất hoặc tắt máy.
; Thư mục chứa Allingo.exe được truyền vào distro qua WSLENV=ALLINGO_HOME/p để nạp <thư mục cài>\allingo.env.
; =============================================================================
Unicode true
Target amd64-unicode
ManifestDPIAware true

!include "LogicLib.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "0.9.0-beta"
!endif
!ifndef OUTFILE
  !define OUTFILE "Allingo.exe"
!endif
!define DISTRO "Allingo"
!define LXSS_KEY "Software\Microsoft\Windows\CurrentVersion\Lxss"
!define WEB_URL "http://localhost:3100"
!define MAIL_URL "http://localhost:8125"
!define LOG_DIR "\\wsl.localhost\${DISTRO}\var\log\allingo"
!define CTL "/opt/allingo/bin/allingo"

Name "Allingo"
Caption "Allingo"
OutFile "${OUTFILE}"
Icon "allingo.ico"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /FINAL lzma

VIProductVersion "0.9.0.0"
VIAddVersionKey /LANG=1033 "ProductName" "Allingo"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "FileDescription" "Allingo (bản dùng thử)"
VIAddVersionKey /LANG=1033 "CompanyName" "Allingo"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Allingo"

Var WSL
Var Mode

; $0 = 1 nếu distro đã đăng ký (registry Lxss của người dùng – không khởi động WSL)
Function DistroExists
  StrCpy $0 0
  StrCpy $1 0
  ${Do}
    EnumRegKey $2 HKCU "${LXSS_KEY}" $1
    ${If} $2 == ""
      ${ExitDo}
    ${EndIf}
    ReadRegStr $3 HKCU "${LXSS_KEY}\$2" "DistributionName"
    ${If} $3 == "${DISTRO}"
      StrCpy $0 1
      ${ExitDo}
    ${EndIf}
    IntOp $1 $1 + 1
  ${Loop}
FunctionEnd

; Chạy `wsl.exe -d Allingo -u root -- allingo run` không cửa sổ, không chờ (CreateProcessW + CREATE_NO_WINDOW |
; CREATE_NEW_PROCESS_GROUP). STARTUPINFOW x64 = 104 byte (cb ở đầu), PROCESS_INFORMATION x64 = 24 byte.
Function StartHidden
  System::Alloc 104
  Pop $2
  System::Call '*$2(i 104)'
  System::Alloc 24
  Pop $3
  System::Call 'kernel32::CreateProcessW(p 0, t `"$WSL" -d ${DISTRO} -u root -- ${CTL} run`, p 0, p 0, i 0, i 0x08000200, p 0, p 0, p r2, p r3) i .r4'
  ${If} $4 != 0
    System::Call '*$3(p .r5, p .r6)'
    System::Call 'kernel32::CloseHandle(p r5)'
    System::Call 'kernel32::CloseHandle(p r6)'
  ${EndIf}
  System::Free $2
  System::Free $3
  StrCpy $0 $4
FunctionEnd

; $0 = 0 khi web + API sẵn sàng
Function EnsureRunning
  nsExec::Exec '"$WSL" -d ${DISTRO} -u root -- ${CTL} status'
  Pop $0
  ${If} $0 == 0
    Return
  ${EndIf}
  Banner::show "Đang khởi động Allingo… (lần đầu có thể mất 1–2 phút)"
  Call StartHidden
  ${If} $0 == 0
    Banner::destroy
    MessageBox MB_ICONSTOP "Không chạy được wsl.exe để khởi động Allingo."
    StrCpy $0 9
    Return
  ${EndIf}
  nsExec::Exec '"$WSL" -d ${DISTRO} -u root -- ${CTL} wait 300'
  Pop $0
  Banner::destroy
  ${If} $0 != 0
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "Allingo chưa khởi động được (mã $0).$\r$\nMở thư mục nhật ký để xem chi tiết (allingo.log, api.log, web.log)?" IDNO done
    ExecShell "open" "${LOG_DIR}"
    done:
  ${EndIf}
FunctionEnd

Function OpenApp
  StrCpy $1 "$PROGRAMFILES32\Microsoft\Edge\Application\msedge.exe"
  ${IfNot} ${FileExists} "$1"
    StrCpy $1 "$PROGRAMFILES64\Microsoft\Edge\Application\msedge.exe"
  ${EndIf}
  ${If} ${FileExists} "$1"
    Exec '"$1" --app=${WEB_URL} --window-size=1280,860'
  ${Else}
    ExecShell "open" "${WEB_URL}"
  ${EndIf}
FunctionEnd

Function StopAllingo
  Banner::show "Đang dừng Allingo…"
  nsExec::Exec '"$WSL" -d ${DISTRO} -u root -- ${CTL} stop'
  Pop $0
  nsExec::Exec '"$WSL" --terminate ${DISTRO}'
  Pop $0
  Banner::destroy
  ; xác nhận ngắn, tự đóng (không bắt bấm OK)
  Banner::show "Đã dừng Allingo."
  Sleep 1500
  Banner::destroy
FunctionEnd

Section
  StrCpy $WSL "$SYSDIR\wsl.exe"
  ${IfNot} ${FileExists} "$WSL"
    StrCpy $WSL "$PROGRAMFILES64\WSL\wsl.exe"
  ${EndIf}
  Call DistroExists
  ${If} $0 != 1
    MessageBox MB_ICONSTOP "Chưa có môi trường Allingo trên máy này (distro WSL “${DISTRO}”).$\r$\nHãy chạy lại bộ cài Allingo."
    Quit
  ${EndIf}

  ; Thư mục cài → distro (WSLENV /p đổi đường dẫn Windows sang /mnt/<ổ>/…), giữ WSLENV sẵn có của người dùng
  System::Call 'kernel32::SetEnvironmentVariable(t "ALLINGO_HOME", t "$EXEDIR")'
  ReadEnvStr $1 WSLENV
  ${If} $1 == ""
    StrCpy $1 "ALLINGO_HOME/p"
  ${Else}
    StrCpy $1 "$1:ALLINGO_HOME/p"
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariable(t "WSLENV", t r1)'

  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/stop" $R1
  ${IfNot} ${Errors}
    Call StopAllingo
    Quit
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/logs" $R1
  ${IfNot} ${Errors}
    ExecShell "open" "${LOG_DIR}"
    Quit
  ${EndIf}
  StrCpy $Mode "web"
  ClearErrors
  ${GetOptions} $R0 "/mail" $R1
  ${IfNot} ${Errors}
    StrCpy $Mode "mail"
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/media" $R1
  ${IfNot} ${Errors}
    StrCpy $Mode "media"
  ${EndIf}

  Call EnsureRunning
  ${If} $0 == 0
    ${If} $Mode == "mail"
      ExecShell "open" "${MAIL_URL}"
    ${ElseIf} $Mode == "media"
      ; cửa sổ console thấy được (tiến độ dài 15–25 phút với Azure F0) – không chờ
      Exec '"$WSL" -d ${DISTRO} -u root -- ${CTL} media'
    ${Else}
      Call OpenApp
    ${EndIf}
  ${EndIf}
SectionEnd
