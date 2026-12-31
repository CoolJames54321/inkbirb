Unicode true
!include MUI2.nsh
!include FileFunc.nsh
Name "Inkbirb"
OutFile "..\dist\Inkbirb-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Inkbirb"
InstallDirRegKey HKCU "Software\Inkbirb" "InstallDir"
RequestExecutionLevel user
SetCompressor zlib
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\Inkbirb"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Inkbirb.exe"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
  ; Remove a copy from before the app was renamed. Projects and settings are kept elsewhere and stay.
  ReadRegStr $0 HKCU "Software\Inkreel" "InstallDir"
  StrCmp $0 "" noold
  IfFileExists "$0\Uninstall Inkreel.exe" 0 noold
    ClearErrors
    Delete "$0\Inkreel.exe"
    IfErrors 0 +2
      Abort "Close Inkreel, then run this installer again."
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Inkreel"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "$0\Inkreel.exe"
    ExecWait '"$0\Uninstall Inkreel.exe" /S _?=$0'
    Delete "$0\Uninstall Inkreel.exe"
    RMDir "$0"
  noold:
  ; Only clear a folder that already holds Inkbirb, never another folder the user picked.
  ClearErrors
  IfFileExists "$INSTDIR\Inkbirb.exe" 0 +4
    Delete "$INSTDIR\Inkbirb.exe"
    IfErrors 0 +2
      Abort "Close Inkbirb, then run this installer again."
  SetOutPath "$INSTDIR"
  File /r "..\dist\win-unpacked\*.*"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall Inkbirb.exe"
  CreateShortcut "$SMPROGRAMS\Inkbirb.lnk" "$INSTDIR\Inkbirb.exe" "" "$INSTDIR\icon.ico"
  CreateShortcut "$DESKTOP\Inkbirb.lnk" "$INSTDIR\Inkbirb.exe" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Inkbirb" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Classes\.inkbirb" "" "Inkbirb.Project"
  WriteRegStr HKCU "Software\Classes\.inkreel" "" "Inkbirb.Project"
  WriteRegStr HKCU "Software\Classes\Inkbirb.Project" "" "Inkbirb Project"
  WriteRegStr HKCU "Software\Classes\Inkbirb.Project\DefaultIcon" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Classes\Inkbirb.Project\shell\open\command" "" '"$INSTDIR\Inkbirb.exe" "%1"'
  WriteRegStr HKCU "${UN}" "DisplayName" "Inkbirb"
  WriteRegStr HKCU "${UN}" "DisplayVersion" "1.10.2"
  WriteRegStr HKCU "${UN}" "Publisher" "Inkbirb"
  WriteRegStr HKCU "${UN}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UN}" "UninstallString" '"$INSTDIR\Uninstall Inkbirb.exe"'
  WriteRegDWORD HKCU "${UN}" "NoModify" 1
  WriteRegDWORD HKCU "${UN}" "NoRepair" 1
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
Section "Uninstall"
  Delete "$INSTDIR\vulkan-1.dll"
  Delete "$INSTDIR\chrome_100_percent.pak"
  Delete "$INSTDIR\vk_swiftshader.dll"
  Delete "$INSTDIR\LICENSE.electron.txt"
  Delete "$INSTDIR\snapshot_blob.bin"
  Delete "$INSTDIR\LICENSES.chromium.html"
  Delete "$INSTDIR\ffmpeg.dll"
  Delete "$INSTDIR\d3dcompiler_47.dll"
  Delete "$INSTDIR\resources.pak"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\electron_wer.dll"
  Delete "$INSTDIR\v8_context_snapshot.bin"
  Delete "$INSTDIR\chrome_200_percent.pak"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\Inkbirb.exe"
  Delete "$INSTDIR\dxcompiler.dll"
  Delete "$INSTDIR\locales\en-US.pak"
  Delete "$INSTDIR\resources\app.asar"
  Delete "$INSTDIR\resources\ffmpeg.exe"
  Delete "$INSTDIR\resources\THIRD-PARTY.txt"
  RMDir "$INSTDIR\resources"
  RMDir "$INSTDIR\locales"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall Inkbirb.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Inkbirb.lnk"
  Delete "$DESKTOP\Inkbirb.lnk"
  DeleteRegKey HKCU "Software\Classes\Inkbirb.Project"
  DeleteRegKey HKCU "Software\Classes\.inkbirb"
  DeleteRegKey HKCU "Software\Classes\.inkreel"
  DeleteRegKey HKCU "Software\Inkbirb"
  DeleteRegKey HKCU "${UN}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
