#ifndef MiyaVersion
  #define MiyaVersion "0.1.0"
#endif

[Setup]
AppId={{913FCA7C-2C9F-48AF-B933-452A31580FA3}
AppName=Miya Desktop
AppVersion={#MiyaVersion}
AppPublisher=Sola Santé
DefaultDirName={localappdata}\Programs\Miya Desktop
DefaultGroupName=Miya Desktop
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
CloseApplications=yes
RestartApplications=no
OutputDir=..\dist
OutputBaseFilename=Miya-Desktop-Setup
WizardStyle=modern
UninstallDisplayIcon={app}\Miya.Desktop.exe

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[Files]
Source: "..\dist\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Tasks]
Name: "bureau"; Description: "Créer un raccourci sur le bureau"
Name: "demarrage"; Description: "Ouvrir Miya Desktop au démarrage de Windows"; Flags: unchecked

[Icons]
Name: "{group}\Miya Desktop"; Filename: "{app}\Miya.Desktop.exe"
Name: "{userdesktop}\Miya Desktop"; Filename: "{app}\Miya.Desktop.exe"; Tasks: bureau
Name: "{userstartup}\Miya Desktop"; Filename: "{app}\Miya.Desktop.exe"; Tasks: demarrage

[Run]
Filename: "{app}\Miya.Desktop.exe"; Description: "Ouvrir Miya Desktop"; Flags: postinstall nowait skipifsilent
