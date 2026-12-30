#ifndef AppVersion
  #error AppVersion must be supplied by the build
#endif
#ifndef Stage
  #error Stage must be supplied by the build
#endif
#ifndef OutDir
  #error OutDir must be supplied by the build
#endif
[Setup]
AppId={{B8599C76-1F1B-4BB9-95AA-3833C413E088}
AppName=ShopX TRP Solo
AppVersion={#AppVersion}
AppPublisher=Studio ArnX
DefaultDirName={localappdata}\Programs\ShopX TRP Solo
DefaultGroupName=ShopX TRP Solo
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
DisableDirPage=yes
UsePreviousAppDir=yes
OutputDir={#OutDir}
OutputBaseFilename=ShopX-TRP-Solo-Windows-x64-Candidate
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
UninstallDisplayIcon={app}\ShopX-TRP-Solo.exe
SetupLogging=yes
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\ShopX TRP Solo"; Filename: "{app}\ShopX-TRP-Solo.exe"
