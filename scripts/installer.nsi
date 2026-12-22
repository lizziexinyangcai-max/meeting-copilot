Unicode true
RequestExecutionLevel user
ManifestDPIAware true
Name "Meeting Copilot @VERSION@"
OutFile "@OUTPUT@"
SetCompressor zlib
InstallDir "$LOCALAPPDATA\Programs\Meeting Copilot"
VIProductVersion "@VERSION@.0"
VIAddVersionKey "ProductName" "Meeting Copilot"
VIAddVersionKey "FileDescription" "Meeting Copilot 安装程序"
VIAddVersionKey "LegalCopyright" "Meeting Copilot contributors"
VIAddVersionKey "FileVersion" "@VERSION@"
!include "MUI2.nsh"
!include "FileFunc.nsh"
Var Upgrading
Var Previous
Var Stage
!define MUI_WELCOMEPAGE_TITLE "安装 Meeting Copilot"
!define MUI_WELCOMEPAGE_TEXT "将为当前用户安装 Meeting Copilot，并创建开始菜单快捷方式。$\r$\n$\r$\n请先退出正在运行的旧版。升级和卸载都会保留本机会议库。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Meeting Copilot.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MeetingCopilot"

Section
  SetShellVarContext current
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Meeting Copilot"
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/MCUPDATE" $1
  IfErrors regular
  StrCpy $Upgrading "1"
  IfFileExists "$INSTDIR\Uninstall.exe" +2
    Abort "找不到旧版安装目录"
  GetTempFileName $Stage "$LOCALAPPDATA\Programs"
  Delete "$Stage"
  StrCpy $Previous "$Stage.previous"
  SetOutPath "$Stage"
  Goto extract
regular:
  SetOutPath "$INSTDIR"
extract:
  ClearErrors
  File /r "Meeting Copilot\*.*"
  IfErrors failed
  StrCmp $Upgrading "1" 0 ready
  SetOutPath "$LOCALAPPDATA\Programs"
  StrCpy $2 80
waitexit:
  Sleep 250
  ClearErrors
  Rename "$INSTDIR" "$Previous"
  IfErrors 0 swap
  IntOp $2 $2 - 1
  IntCmp $2 0 failed waitexit waitexit
swap:
  ClearErrors
  Rename "$Stage" "$INSTDIR"
  IfErrors 0 ready
  Rename "$Previous" "$INSTDIR"
failed:
  SetErrorLevel 1
  MessageBox MB_OK "更新未完成，请退出旧版后重新运行安装程序。" /SD IDOK
  Abort
ready:
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Meeting Copilot.lnk" "$INSTDIR\Meeting Copilot.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Meeting Copilot"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "@VERSION@"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Meeting Copilot.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  StrCmp $Upgrading "1" 0 finish
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/NOLAUNCH" $1
  IfErrors 0 finish
  ClearErrors
  Exec '"$INSTDIR\Meeting Copilot.exe"'
  IfErrors 0 finish
  SetOutPath "$LOCALAPPDATA\Programs"
  Rename "$INSTDIR" "$Stage"
  Rename "$Previous" "$INSTDIR"
  Goto failed
finish:
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Meeting Copilot"
  Delete "$SMPROGRAMS\Meeting Copilot.lnk"
  DeleteRegKey HKCU "${KEY}"
  !include "remove.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
