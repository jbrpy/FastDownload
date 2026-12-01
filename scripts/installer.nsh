; FastDownload installer lifecycle hardening.
;
; Goals (v1.1.1):
;   1. Never interrupt the user with "app is running / please close it manually".
;   2. Detect and terminate FastDownload.exe, its Electron children and
;      FastDownloadNativeHost.exe before any file is replaced.
;   3. Remove the previous generation installation (files + uninstall entry)
;      ourselves instead of relying on its possibly-broken uninstaller.
;   4. Register the native-messaging bridge at install time so the browser
;      extension works without launching the app first.
;
; NSIS can only load native plugin DLLs that export the NSIS plugin ABI, so the
; heavy lifting is done by FastDownloadSetupHelper.exe, compiled from C# with
; the Windows .NET Framework compiler. That helper performs Win32-level
; termination, silent old-uninstaller execution and forced directory deletion.

!include "LogicLib.nsh"

!define FD_HELPER_EXE "$PLUGINSDIR\fd-setup-helper.exe"
!define FD_HELPER_SRC "${BUILD_RESOURCES_DIR}\helper\FastDownloadSetupHelper.exe"

!macro FD_EnsureHelper
  InitPluginsDir
  ${IfNot} ${FileExists} "${FD_HELPER_EXE}"
    File /oname=$PLUGINSDIR\fd-setup-helper.exe "${FD_HELPER_SRC}"
  ${EndIf}
!macroend

; Sets $R0 to 1 when any FastDownload process is still alive, 0 otherwise.
!macro FD_CHECK_RUNNING
  StrCpy $R0 0
  nsExec::ExecToStack '"$SYSDIR\cmd.exe" /c tasklist /FI "IMAGENAME eq FastDownload.exe" /NH | "$SYSDIR\find.exe" /I "FastDownload.exe"'
  Pop $R5
  Pop $R6
  ${If} $R5 == 0
    StrCpy $R0 1
  ${Else}
    nsExec::ExecToStack '"$SYSDIR\cmd.exe" /c tasklist /FI "IMAGENAME eq FastDownloadNativeHost.exe" /NH | "$SYSDIR\find.exe" /I "FastDownloadNativeHost.exe"'
    Pop $R5
    Pop $R6
    ${If} $R5 == 0
      StrCpy $R0 1
    ${EndIf}
  ${EndIf}
!macroend

; Waits up to ~14 seconds for the helper's kills to take effect.
!macro FD_WAIT_FOR_EXIT
  StrCpy $R3 0
  ${Do}
    !insertmacro FD_CHECK_RUNNING
    ${If} $R0 == 0
      ${ExitDo}
    ${EndIf}
    Sleep 700
    IntOp $R3 $R3 + 1
    ${If} $R3 >= 20
      ${ExitDo}
    ${EndIf}
  ${Loop}
!macroend

; Runs the helper's prepare mode: kill, uninstall and delete old versions.
; $R4 receives the helper exit code (0 clean, 1 process left, 2 files left).
!macro FD_PREPARE_OLD _WAIT
  StrCpy $R1 '"${FD_HELPER_EXE}" prepare --current "$INSTDIR" --guid "${APP_GUID}" --uninstall-key "${UNINSTALL_APP_KEY}" --wait ${_WAIT} --log "$LOCALAPPDATA\FastDownload\setup-helper.log"'
  nsExec::ExecToLog '$R1'
  Pop $R4
  DetailPrint "安装助手执行结果: $R4"
!macroend

!ifdef BUILD_UNINSTALLER
  !macro customUnInit
    !insertmacro FD_EnsureHelper
    SetOutPath $PLUGINSDIR
    DetailPrint "正在结束 FastDownload 进程以便卸载..."
    StrCpy $R1 '"${FD_HELPER_EXE}" kill --wait 8 --log "$LOCALAPPDATA\FastDownload\setup-helper.log"'
    nsExec::ExecToLog '$R1'
    Pop $R4
  !macroend
!endif

; Replaces electron-builder's default "app is running" prompt entirely.
!macro customCheckAppRunning
  !insertmacro FD_EnsureHelper

  !ifdef BUILD_UNINSTALLER
    SetOutPath $PLUGINSDIR
    DetailPrint "正在结束 FastDownload 进程以便卸载..."
    StrCpy $R1 '"${FD_HELPER_EXE}" kill --wait 8 --log "$LOCALAPPDATA\FastDownload\setup-helper.log"'
    nsExec::ExecToLog '$R1'
    Pop $R4
  !else
    SetOutPath $PLUGINSDIR
    DetailPrint "正在检测并结束 FastDownload 进程..."
    !insertmacro FD_PREPARE_OLD 12
    !insertmacro FD_WAIT_FOR_EXIT

    ${If} $R0 == 1
      ; A process owned by an elevated token cannot be killed from a per-user
      ; installer. Ask Windows for elevation once, then retry automatically.
      DetailPrint "常规权限无法结束残留进程，正在请求管理员权限重试..."
      ExecShell "runas" "${FD_HELPER_EXE}" 'prepare --current "$INSTDIR" --guid "${APP_GUID}" --uninstall-key "${UNINSTALL_APP_KEY}" --wait 15 --elevated --log "$LOCALAPPDATA\FastDownload\setup-helper.log"'
      StrCpy $R3 0
      ${Do}
        Sleep 800
        !insertmacro FD_CHECK_RUNNING
        ${If} $R0 == 0
          ${ExitDo}
        ${EndIf}
        IntOp $R3 $R3 + 1
        ${If} $R3 >= 25
          ${ExitDo}
        ${EndIf}
      ${Loop}
    ${EndIf}

    ${If} $R0 == 1
      ; Last resort: a single clear message instead of the old retry/cancel
      ; loop that ended with an opaque "uninstall failed" error.
      MessageBox MB_OK|MB_ICONSTOP "FastDownload 仍在运行，且管理员权限也无法结束它。$\r$\n请重启电脑后再运行安装程序。" /SD IDOK
      SetErrorLevel 3
      Quit
    ${EndIf}
  !endif
!macroend

!macro customInit
  ; Extract the helper early, but do not touch running processes until the
  ; user actually starts the installation.
  !insertmacro FD_EnsureHelper
  ; Kill the old app before electron-builder's built-in "app is running" check.
  ; That check runs before customCheckAppRunning in assisted installers, so a
  ; pre-emptive kill here is what actually prevents the retry/cancel dialog.
  DetailPrint "正在结束旧版 FastDownload 进程..."
  StrCpy $R1 '"${FD_HELPER_EXE}" kill --wait 10 --log "$LOCALAPPDATA\FastDownload\setup-helper.log"'
  nsExec::ExecToLog '$R1'
  Pop $R4
  ; .onInit already executed "SetOutPath $INSTDIR"; that working directory
  ; handle would prevent us from deleting the previous installation folder.
  SetOutPath $PLUGINSDIR
!macroend

!macro customInstall
  SetShellVarContext current

  ; Fallback protocol handler (used when native messaging is unavailable).
  WriteRegStr HKCU "Software\Classes\fastdownload" "" "URL:FastDownload Protocol"
  WriteRegStr HKCU "Software\Classes\fastdownload" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\fastdownload\DefaultIcon" "" "$INSTDIR\FastDownload.exe,0"
  WriteRegStr HKCU "Software\Classes\fastdownload\shell\open\command" "" '"$INSTDIR\FastDownload.exe" "%1"'

  ; Register the native-messaging host immediately, so the extension works
  ; even if the user never launches the app manually after installation.
  StrCpy $R1 '"${FD_HELPER_EXE}" register --app "$INSTDIR\FastDownload.exe" --host-directory "$LOCALAPPDATA\FastDownload" --host-source "$INSTDIR\resources\native-host\FastDownloadNativeHost.exe"'
  nsExec::ExecToLog '$R1'
  Pop $R4
  DetailPrint "原生通信注册结果: $R4"
!macroend

!macro customUnInstall
  SetShellVarContext current
  DeleteRegKey HKCU "Software\Classes\fastdownload"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "FastDownload"
  DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\com.fastdownload.native_host"
  DeleteRegKey HKCU "Software\Microsoft\Edge\NativeMessagingHosts\com.fastdownload.native_host"
  Delete "$LOCALAPPDATA\FastDownload\native-host.json"
  Delete "$LOCALAPPDATA\FastDownload\native-host-manifest.json"
  Delete "$LOCALAPPDATA\FastDownload\native-host.log"
  Delete "$LOCALAPPDATA\FastDownload\FastDownloadNativeHost.exe"
  RMDir "$LOCALAPPDATA\FastDownload"
!macroend
