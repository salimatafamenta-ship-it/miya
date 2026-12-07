#ifndef MiyaVersion
  #define MiyaVersion "0.1.0"
#endif
#ifdef MiyaCommerciale
  #define MiyaNom "Miya Desktop"
  #define MiyaFichier "Miya-Desktop-Setup"
#else
  #define MiyaNom "Miya Desktop — recette non signée"
  #define MiyaFichier "Miya-Desktop-Recette"
#endif

[Setup]
AppId={{913FCA7C-2C9F-48AF-B933-452A31580FA3}
AppName={#MiyaNom}
AppVersion={#MiyaVersion}
AppPublisher=Sola Santé
DefaultDirName={localappdata}\Programs\Miya Desktop
DefaultGroupName=Miya Desktop
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
CloseApplications=no
RestartApplications=no
AppMutex=Miya.Desktop.EnCours
OutputDir=..\dist
OutputBaseFilename={#MiyaFichier}
WizardStyle=modern
WizardImageFile=identite\accueil.bmp
WizardSmallImageFile=identite\petit.bmp
SetupIconFile=..\Miya.Desktop\Interface\miya.ico
UninstallDisplayIcon={app}\Miya.Desktop.exe
; Les fichiers ne doivent pas être interrompus en cours d'exécution par un installateur.
CloseApplicationsFilter=*.exe

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[Messages]
WelcomeLabel1=Bienvenue dans [name]
WelcomeLabel2=Votre espace de travail Miya et le robot du magasin vous attendent dans une même application.%n%nL’installation conserve les réglages et le profil de travail déjà présents sur cet ordinateur.
FinishedHeadingLabel=Miya Desktop est installée.
FinishedLabel=Vous pouvez maintenant ouvrir Miya, retrouver votre magasin et gérer le robot depuis la fenêtre principale.
ClickFinish=Cliquez sur Terminer pour fermer l’assistant d’installation.

[Files]
Source: "..\dist\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Tasks]
Name: "bureau"; Description: "Créer un raccourci sur le bureau"
Name: "demarrage"; Description: "Ouvrir Miya Desktop au démarrage de Windows"; Flags: unchecked

[Icons]
Name: "{group}\Miya Desktop"; Filename: "{app}\Miya.Desktop.exe"
Name: "{userdesktop}\Miya Desktop"; Filename: "{app}\Miya.Desktop.exe"; Tasks: bureau

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Miya Desktop"; ValueData: """{app}\Miya.Desktop.exe"""; Tasks: demarrage; Flags: uninsdeletevalue

[Run]
Filename: "{app}\Miya.Desktop.exe"; Description: "Ouvrir Miya Desktop"; Flags: postinstall nowait skipifsilent

[Code]
var
  Prevol: TWizardPage;
  Bilan: TNewStaticText;

function WebViewInstalle(): Boolean;
var
  V, Client: String;
begin
  Client := 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result := (RegQueryStringValue(HKLM32, Client, 'pv', V) or RegQueryStringValue(HKLM64, Client, 'pv', V)
    or RegQueryStringValue(HKCU, Client, 'pv', V)) and (V <> '') and (V <> '0.0.0.0');
end;

function ChromeInstalle(): Boolean;
begin
  Result := FileExists(ExpandConstant('{commonpf64}\Google\Chrome\Application\chrome.exe'))
    or FileExists(ExpandConstant('{commonpf32}\Google\Chrome\Application\chrome.exe'))
    or FileExists(ExpandConstant('{localappdata}\Google\Chrome\Application\chrome.exe'));
end;

procedure InitializeWizard();
var
  Historique, WebView, Chrome: String;
begin
  WizardForm.Color := $F8FBFC;
  WizardForm.MainPanel.Color := $F8FBFC;
  WizardForm.PageNameLabel.Font.Color := $212324;
  WizardForm.PageDescriptionLabel.Font.Color := $404549;
  WizardForm.NextButton.Font.Style := [fsBold];
  Prevol := CreateCustomPage(wpWelcome, 'Préparer cet ordinateur',
    'Vérifiez les éléments nécessaires avant de continuer.');
  Bilan := TNewStaticText.Create(Prevol);
  Bilan.Parent := Prevol.Surface;
  Bilan.AutoSize := False;
  Bilan.WordWrap := True;
  Bilan.Width := Prevol.SurfaceWidth;
  Bilan.Height := ScaleY(160);
  Bilan.Font.Color := $171819;
  if FileExists(ExpandConstant('{localappdata}\Miya\config.json')) or FileExists(ExpandConstant('{localappdata}\Miya\Desktop\poste.bin')) then
    Historique := 'Configuration existante détectée. Vos réglages et votre profil Chrome seront conservés.'
  else
    Historique := 'Nouvelle installation. Vous pourrez choisir votre magasin après avoir ouvert Miya.';
  if WebViewInstalle() then
    WebView := 'Navigateur intégré Microsoft Edge WebView2 détecté.'
  else
    WebView := 'Navigateur intégré manquant. Installez Microsoft Edge WebView2, puis relancez cet assistant.';
  if ChromeInstalle() then
    Chrome := 'Google Chrome détecté pour les missions du robot.'
  else
    Chrome := 'Google Chrome manque. Vous pouvez installer Miya maintenant et installer Chrome avant la première mission.';
  Bilan.Caption := Historique + #13#10 + #13#10 + WebView + #13#10 + #13#10 + Chrome;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = Prevol.ID) and not WebViewInstalle() then begin
    MsgBox('Microsoft Edge WebView2 est nécessaire pour ouvrir Miya Desktop. Installez-le depuis le site de Microsoft, puis relancez cet assistant.',
      mbInformation, MB_OK);
    Result := False;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Localisateur, Service, Processus, Element: Variant;
  I: Integer;
  Chemin: String;
begin
  Result := '';
  if not WebViewInstalle() then begin
    Result := 'Microsoft Edge WebView2 est nécessaire pour ouvrir Miya Desktop.';
    Exit;
  end;
  try
    Localisateur := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Localisateur.ConnectServer('.', 'root\CIMV2');
    Processus := Service.ExecQuery('SELECT ExecutablePath FROM Win32_Process WHERE Name = ''node.exe''');
    for I := 0 to Processus.Count - 1 do begin
      Element := Processus.ItemIndex(I);
      if not VarIsNull(Element.ExecutablePath) then begin
        Chemin := Element.ExecutablePath;
        if CompareText(Chemin, ExpandConstant('{app}\robot\node.exe')) = 0 then begin
          Result := 'Le robot Miya fonctionne encore. Arrêtez-le depuis Miya Desktop lorsque sa mission est terminée, puis relancez l’installation.';
          Exit;
        end;
      end;
    end;
  except
    Result := 'Impossible de vérifier si le robot Miya est arrêté sur cet ordinateur.';
  end;
end;
