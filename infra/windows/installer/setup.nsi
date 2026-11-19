; =============================================================================
; Bộ cài dùng thử Allingo cho Windows (ADR-0053) – makensis 3.11, đích amd64-unicode.
; Nhập distro WSL2 "Allingo" từ rootfs.tar.gz (infra/windows/build.sh), tạo shortcut + uninstaller.
; Cài theo người dùng (không cần quyền admin; chỉ bật WSL lần đầu mới cần).
;   makensis -DVERSION=0.9.0-beta -DOUTFILE=Allingo-Setup-0.9.0-beta.exe setup.nsi
; Cài im lặng: Allingo-Setup-<ver>.exe /S [/D=E:\Allingo]   (/D là tham số cuối, không đặt trong dấu nháy)
; =============================================================================
Unicode true
Target amd64-unicode
ManifestDPIAware true

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "WinVer.nsh"
!include "x64.nsh"

!ifndef VERSION
  !define VERSION "0.9.0-beta"
!endif
!ifndef OUTFILE
  !define OUTFILE "Allingo-Setup-${VERSION}.exe"
!endif
!define DISTRO "Allingo"
!define APP_KEY "Software\Allingo"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Allingo"
!define LXSS_KEY "Software\Microsoft\Windows\CurrentVersion\Lxss"
!define SMDIR "$SMPROGRAMS\Allingo"
!define DEFAULT_DIR "$LOCALAPPDATA\Programs\Allingo"

Name "Allingo"
Caption "Cài đặt Allingo ${VERSION} (bản dùng thử)"
OutFile "${OUTFILE}"
InstallDir "${DEFAULT_DIR}"
RequestExecutionLevel user
SetCompressor /FINAL lzma
BrandingText "Allingo – Ngoại ngữ cho tất cả"
ShowInstDetails show
ShowUninstDetails show

Var WSL
Var CFree
Var BestDrive
Var BestFree

; --- Giao diện ---------------------------------------------------------------
!define MUI_ICON "allingo.ico"
!define MUI_UNICON "allingo.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Cài đặt Allingo – bản dùng thử"
!define MUI_WELCOMEPAGE_TEXT "Allingo – nền tảng luyện thi TOEIC, IELTS, JLPT, HSK bằng AI – sẽ được cài lên máy này kèm dữ liệu mẫu để dùng thử.$\r$\n$\r$\nBộ cài tạo một môi trường Linux riêng (WSL2, tên “Allingo”) chứa máy chủ ứng dụng và cơ sở dữ liệu. Mọi thứ chạy trên máy của bạn, không cần mạng; AI, giọng đọc và thanh toán chạy giả lập.$\r$\n$\r$\nYêu cầu: Windows 10 2004+/Windows 11 64-bit, WSL2, khoảng 4 GB ổ đĩa trống.$\r$\n$\r$\nBấm Tiếp để tiếp tục."
!insertmacro MUI_PAGE_WELCOME
!define MUI_DIRECTORYPAGE_TEXT_TOP "Chọn thư mục cài Allingo. Môi trường WSL (khoảng 3–4 GB) cũng nằm trong thư mục này – nên chọn ổ còn nhiều chỗ trống."
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Đã cài xong Allingo"
!define MUI_FINISHPAGE_TEXT "Mở Allingo từ biểu tượng trên Desktop hoặc Start Menu (lần đầu mất khoảng 30–90 giây).$\r$\n$\r$\nTài khoản mẫu (mật khẩu Allingo@2026):$\r$\n  learner_pro@allingo.dev – học viên Pro$\r$\n  learner_free@allingo.dev – học viên Free$\r$\n  teacher@allingo.dev – giáo viên$\r$\n  admin@allingo.dev – quản trị$\r$\nMã OTP luôn là 123456."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Allingo.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Mở Allingo ngay"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\HUONG-DAN.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Xem hướng dẫn"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Vietnamese"

VIProductVersion "0.9.0.0"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "ProductName" "Allingo"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "FileDescription" "Cài đặt Allingo (bản dùng thử)"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "CompanyName" "Allingo"
VIAddVersionKey /LANG=${LANG_VIETNAMESE} "LegalCopyright" "Allingo"

; --- Hàm dùng chung (bộ cài + uninstaller) -----------------------------------
!macro ALLINGO_FUNCS un
Function ${un}FindWsl
  StrCpy $WSL "$SYSDIR\wsl.exe"
  ${IfNot} ${FileExists} "$WSL"
    StrCpy $WSL "$PROGRAMFILES64\WSL\wsl.exe"
  ${EndIf}
  ; wsl.exe in UTF-8 thay vì UTF-16 khi không gắn console (log chi tiết đọc được)
  System::Call 'kernel32::SetEnvironmentVariable(t "WSL_UTF8", t "1")'
FunctionEnd

; $0 = 1 nếu distro "Allingo" đã đăng ký cho người dùng hiện tại (đọc registry Lxss – không khởi động WSL)
Function ${un}DistroExists
  Push $1
  Push $2
  Push $3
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
  Pop $3
  Pop $2
  Pop $1
FunctionEnd

Function ${un}RemoveDistro
  DetailPrint "Dừng và gỡ distro WSL ${DISTRO}…"
  nsExec::ExecToLog '"$WSL" -d ${DISTRO} -u root -- /opt/allingo/bin/allingo stop'
  Pop $0
  nsExec::ExecToLog '"$WSL" --terminate ${DISTRO}'
  Pop $0
  nsExec::ExecToLog '"$WSL" --unregister ${DISTRO}'
  Pop $0
FunctionEnd
!macroend
!insertmacro ALLINGO_FUNCS ""
!insertmacro ALLINGO_FUNCS "un."

; Chọn ổ cho thư mục cài khi C: chật → $BestDrive ("D:"), $BestFree (MB). Duyệt C–Z, chỉ ổ cố định (GetDriveTypeW = 3):
; ưu tiên ổ ĐẦU TIÊN (sau C:) còn ≥ 8 GB – ổ trống nhiều nhất hay là ổ USB rời (cũng báo "cố định"); không có thì ổ trống nhiều nhất.
; (Không dùng ${GetDrives}: callback dùng thanh ghi $R làm vòng lặp dừng giữa chừng – bản đầu chọn sai ổ.)
Function PickDrive
  StrCpy $BestDrive ""
  StrCpy $BestFree 0
  StrCpy $R6 ""
  StrCpy $R1 "DEFGHIJKLMNOPQRSTUVWXYZ"
  StrCpy $R2 0
  ${Do}
    StrCpy $R3 $R1 1 $R2
    ${If} $R3 == ""
      ${ExitDo}
    ${EndIf}
    System::Call 'kernel32::GetDriveTypeW(t "$R3:\") i .R4'
    ${If} $R4 == 3
      ClearErrors
      ${DriveSpace} "$R3:\" "/D=F /S=M" $R5
      ${IfNot} ${Errors}
        ${If} $R6 == ""
        ${AndIf} $R5 >= 8000
          StrCpy $R6 "$R3:"
          StrCpy $R7 $R5
        ${EndIf}
        ${If} $R5 > $BestFree
          StrCpy $BestFree $R5
          StrCpy $BestDrive "$R3:"
        ${EndIf}
      ${EndIf}
    ${EndIf}
    IntOp $R2 $R2 + 1
  ${Loop}
  ${If} $R6 != ""
    StrCpy $BestDrive $R6
    StrCpy $BestFree $R7
  ${EndIf}
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Allingo cần Windows 64-bit." /SD IDOK
    Abort
  ${EndIf}
  ${WinVerGetBuild} $0
  ${If} $0 < 19041
    MessageBox MB_ICONSTOP "Allingo cần Windows 10 bản 2004 (build 19041) trở lên hoặc Windows 11." /SD IDOK
    Abort
  ${EndIf}
  ; Cài lại → mặc định dùng lại thư mục cũ
  ReadRegStr $0 HKCU "${APP_KEY}" "InstallDir"
  ${If} $0 != ""
  ${AndIf} $INSTDIR == "${DEFAULT_DIR}"
    StrCpy $INSTDIR $0
  ${EndIf}
  ; Ổ C: còn < 8 GB → đề xuất ổ cứng còn trống nhiều nhất (distro WSL nằm trong thư mục cài)
  ${If} $INSTDIR == "${DEFAULT_DIR}"
    StrCpy $1 $INSTDIR 3
    ${DriveSpace} $1 "/D=F /S=M" $CFree
    ${If} $CFree < 8000
      Call PickDrive
      ${If} $BestDrive != ""
      ${AndIf} $BestFree > $CFree
        StrCpy $INSTDIR "$BestDrive\Allingo"
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

; --- Cài đặt -------------------------------------------------------------------
Section "Allingo" SecMain
  SectionIn RO
  ; distro WSL sau khi nhập (~3,5 GB) – trang chọn thư mục kiểm đủ chỗ
  AddSize 3600000
  Call FindWsl

  ; 1. WSL2
  DetailPrint "Kiểm tra WSL2…"
  ${IfNot} ${FileExists} "$WSL"
    MessageBox MB_ICONSTOP "Không tìm thấy wsl.exe. Mở PowerShell bằng quyền quản trị, chạy:$\r$\n    wsl --install --no-distribution$\r$\nrồi khởi động lại máy và chạy lại bộ cài Allingo." /SD IDOK
    Abort "Chưa có WSL2."
  ${EndIf}
  nsExec::ExecToLog '"$WSL" --status'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "Máy chưa bật WSL2 (Windows Subsystem for Linux) – Allingo cần thành phần này.$\r$\n$\r$\nBật ngay? Windows sẽ hỏi quyền quản trị. Cài xong hãy KHỞI ĐỘNG LẠI MÁY rồi chạy lại bộ cài Allingo." /SD IDNO IDNO no_wsl
    ExecShell "runas" "$WSL" "--install --no-distribution"
    no_wsl:
    Abort "Chưa có WSL2 – đã dừng cài đặt."
  ${EndIf}

  ; 2. Bản cũ
  Call DistroExists
  ${If} $0 == 1
    MessageBox MB_YESNO|MB_ICONQUESTION "Máy đã có Allingo. Cài đè sẽ XOÁ dữ liệu dùng thử cũ (tài khoản đăng ký thêm, bài làm…) và nạp lại dữ liệu mẫu.$\r$\n$\r$\nTiếp tục?" /SD IDYES IDYES replace_old
    Abort "Đã huỷ – giữ nguyên bản Allingo cũ."
    replace_old:
    Call RemoveDistro
    Call DistroExists
    ${If} $0 == 1
      MessageBox MB_ICONSTOP "Không gỡ được bản Allingo cũ. Đóng các cửa sổ đang dùng Allingo rồi thử lại." /SD IDOK
      Abort "Không gỡ được distro cũ."
    ${EndIf}
  ${EndIf}

  ; 3. Tệp ứng dụng
  SetOutPath "$INSTDIR"
  File "Allingo.exe"
  File "allingo.ico"
  File "HUONG-DAN.txt"
  ; giữ cấu hình người dùng (khoá AI…) khi cài lại
  ${IfNot} ${FileExists} "$INSTDIR\allingo.env"
    File "/oname=allingo.env" "allingo.env.template"
  ${EndIf}

  ; 4. Môi trường WSL
  DetailPrint "Giải nén môi trường Allingo (có thể mất vài phút)…"
  SetCompress off
  File "rootfs.tar.gz"
  SetCompress auto
  CreateDirectory "$INSTDIR\wsl"
  DetailPrint "Nhập distro WSL2 “${DISTRO}” (có thể mất 2–5 phút)…"
  nsExec::ExecToLog '"$WSL" --import ${DISTRO} "$INSTDIR\wsl" "$INSTDIR\rootfs.tar.gz" --version 2'
  Pop $0
  Delete "$INSTDIR\rootfs.tar.gz"
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Không nhập được môi trường WSL (mã $0).$\r$\nKiểm tra: WSL2 đã bật, ảo hoá (VT-x/AMD-V) đã bật trong BIOS, ổ đĩa còn đủ chỗ." /SD IDOK
    Abort "Lỗi nhập distro WSL."
  ${EndIf}
  DetailPrint "Kiểm tra môi trường…"
  nsExec::ExecToLog '"$WSL" -d ${DISTRO} -u root -- /opt/allingo/bin/allingo selftest'
  Pop $0
  nsExec::ExecToLog '"$WSL" --terminate ${DISTRO}'
  Pop $1
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "Môi trường Allingo đã nhập nhưng tự kiểm tra báo lỗi (mã $0). Ứng dụng có thể không chạy được." /SD IDOK
  ${EndIf}

  ; 5. Uninstaller + Apps & features
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${APP_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${APP_KEY}" "Version" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "Allingo (bản dùng thử)"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Allingo"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\allingo.ico"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ; EstimatedSize (KB) = vhdx (GetFileSizeEx – ${GetSize} của FileFunc trả 0 với vhdx) + ~1 MB tệp ứng dụng
  System::Call 'kernel32::CreateFileW(t "$INSTDIR\wsl\ext4.vhdx", i 0x80, i 7, p 0, i 3, i 0, p 0) p .r1'
  StrCpy $0 0
  ${If} $1 != -1
    System::Call 'kernel32::GetFileSizeEx(p r1, *l .r2) i .r3'
    System::Call 'kernel32::CloseHandle(p r1)'
    System::Int64Op $2 / 1024
    Pop $0
  ${EndIf}
  IntOp $0 $0 + 1024
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" $0

  ; 6. Shortcut
  CreateDirectory "${SMDIR}"
  CreateShortcut "${SMDIR}\Allingo.lnk" "$INSTDIR\Allingo.exe" "" "$INSTDIR\allingo.ico"
  CreateShortcut "${SMDIR}\Dừng Allingo.lnk" "$INSTDIR\Allingo.exe" "/stop" "$INSTDIR\allingo.ico"
  CreateShortcut "${SMDIR}\Hộp thư thử nghiệm (Mailpit).lnk" "$INSTDIR\Allingo.exe" "/mail" "$INSTDIR\allingo.ico"
  CreateShortcut "${SMDIR}\Nhật ký Allingo.lnk" "$INSTDIR\Allingo.exe" "/logs" "$INSTDIR\allingo.ico"
  CreateShortcut "${SMDIR}\Cấu hình (allingo.env).lnk" "$WINDIR\notepad.exe" '"$INSTDIR\allingo.env"'
  CreateShortcut "${SMDIR}\Tạo lại âm thanh đề (Azure).lnk" "$INSTDIR\Allingo.exe" "/media" "$INSTDIR\allingo.ico"
  CreateShortcut "${SMDIR}\Hướng dẫn Allingo.lnk" "$INSTDIR\HUONG-DAN.txt"
  CreateShortcut "${SMDIR}\Gỡ cài đặt Allingo.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\Allingo.lnk" "$INSTDIR\Allingo.exe" "" "$INSTDIR\allingo.ico"
  DetailPrint "Xong."
SectionEnd

; --- Gỡ cài đặt ----------------------------------------------------------------
Section "Uninstall"
  Call un.FindWsl
  Call un.DistroExists
  ${If} $0 == 1
    Call un.RemoveDistro
  ${EndIf}
  Delete "$INSTDIR\Allingo.exe"
  Delete "$INSTDIR\allingo.ico"
  Delete "$INSTDIR\HUONG-DAN.txt"
  Delete "$INSTDIR\allingo.env"
  Delete "$INSTDIR\rootfs.tar.gz"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR\wsl"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\Allingo.lnk"
  Delete "${SMDIR}\*.lnk"
  RMDir "${SMDIR}"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "${APP_KEY}"
SectionEnd
