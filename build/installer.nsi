Unicode true
!include MUI2.nsh
!include FileFunc.nsh
Name "Inkreel"
OutFile "..\dist\Inkreel Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Inkreel"
InstallDirRegKey HKCU "Software\Inkreel" "InstallDir"
RequestExecutionLevel user
SetCompressor zlib
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\Inkreel"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Inkreel.exe"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
  ; Only clear a folder that already holds Inkreel, never another folder the user picked.
  ClearErrors
  IfFileExists "$INSTDIR\Inkreel.exe" 0 +4
    Delete "$INSTDIR\Inkreel.exe"
    IfErrors 0 +2
      Abort "Close Inkreel, then run this installer again."
  SetOutPath "$INSTDIR"
  File /r "..\dist\win-unpacked\*.*"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall Inkreel.exe"
  CreateShortcut "$SMPROGRAMS\Inkreel.lnk" "$INSTDIR\Inkreel.exe" "" "$INSTDIR\icon.ico"
  CreateShortcut "$DESKTOP\Inkreel.lnk" "$INSTDIR\Inkreel.exe" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Inkreel" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Classes\.inkreel" "" "Inkreel.Project"
  WriteRegStr HKCU "Software\Classes\Inkreel.Project" "" "Inkreel Project"
  WriteRegStr HKCU "Software\Classes\Inkreel.Project\DefaultIcon" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Classes\Inkreel.Project\shell\open\command" "" '"$INSTDIR\Inkreel.exe" "%1"'
  WriteRegStr HKCU "${UN}" "DisplayName" "Inkreel"
  WriteRegStr HKCU "${UN}" "DisplayVersion" "1.7.1"
  WriteRegStr HKCU "${UN}" "Publisher" "Inkreel"
  WriteRegStr HKCU "${UN}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UN}" "UninstallString" '"$INSTDIR\Uninstall Inkreel.exe"'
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
  Delete "$INSTDIR\Inkreel.exe"
  Delete "$INSTDIR\dxcompiler.dll"
  Delete "$INSTDIR\locales\en-US.pak"
  Delete "$INSTDIR\resources\app.asar"
  Delete "$INSTDIR\resources\ffmpeg.exe"
  Delete "$INSTDIR\resources\THIRD-PARTY.txt"
  RMDir "$INSTDIR\resources"
  RMDir "$INSTDIR\locales"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall Inkreel.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Inkreel.lnk"
  Delete "$DESKTOP\Inkreel.lnk"
  DeleteRegKey HKCU "Software\Classes\Inkreel.Project"
  DeleteRegKey HKCU "Software\Classes\.inkreel"
  DeleteRegKey HKCU "Software\Inkreel"
  DeleteRegKey HKCU "${UN}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
