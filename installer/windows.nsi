Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma
Name "Plankly"

!ifndef APP_VERSION
  !define APP_VERSION "1.0.0"
!endif

OutFile "..\release\Plankly Setup ${APP_VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Plankly"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Plankly" "InstallLocation"

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "Plankly"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright 2026"
VIAddVersionKey /LANG=1033 "FileDescription" "Plankly desktop installer"
VIAddVersionKey /LANG=1033 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${APP_VERSION}"

Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "Install"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "..\release\win-unpacked\*.*"

  CreateDirectory "$SMPROGRAMS\Plankly"
  CreateShortCut "$SMPROGRAMS\Plankly\Plankly.lnk" "$INSTDIR\Plankly.exe"
  CreateShortCut "$DESKTOP\Plankly.lnk" "$INSTDIR\Plankly.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Plankly" "DisplayName" "Plankly"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Plankly" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Plankly" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Plankly" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Plankly\Plankly.lnk"
  RMDir "$SMPROGRAMS\Plankly"
  Delete "$DESKTOP\Plankly.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Plankly"
  RMDir /r "$INSTDIR"
SectionEnd
