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
; Le programme s'installe ici, à part. %LOCALAPPDATA%\Miya (profil Chrome du robot avec Google et les sites déjà
; connectés, jumelage du poste, réglages, moteur mis à jour Desktop\robot-maj, dossiers de contrôle) n'est jamais
; supprimé ni remplacé : aucune section [InstallDelete] ni [UninstallDelete], aucun fichier installé ni aucun code
; n'y écrit ou n'y efface quoi que ce soit (le code ne fait qu'y lire l'état du robot).
DefaultDirName={localappdata}\Programs\Miya Desktop
DefaultGroupName=Miya Desktop
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
CloseApplications=no
RestartApplications=no
; Mise à jour : même dossier et mêmes choix qu'à l'installation précédente, sans les redemander
UsePreviousAppDir=yes
UsePreviousTasks=yes
; Pas d'AppMutex : au lieu d'un message qui demande de fermer Miya, l'installateur la ferme lui-même (PrepareToInstall)
OutputDir=..\dist
OutputBaseFilename={#MiyaFichier}
WizardStyle=modern
WizardImageFile=identite\accueil.bmp
WizardSmallImageFile=identite\petit.bmp
SetupIconFile=..\Miya.Desktop\Interface\miya.ico
UninstallDisplayIcon={app}\Miya.Desktop.exe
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
Name: "{userdesktop}\Miya Desktop"; Filename: "{app}\Miya.Desktop.exe"; Tasks: bureau; Check: RaccourciBureauAEcrire

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Miya Desktop"; ValueData: """{app}\Miya.Desktop.exe"""; Tasks: demarrage; Flags: uninsdeletevalue; Check: DemarrageAEcrire

[Run]
Filename: "{app}\Miya.Desktop.exe"; Description: "Ouvrir Miya Desktop"; Flags: postinstall nowait skipifsilent; Check: PremiereInstallation
; Après une mise à jour, Miya se rouvre d'elle-même et relance le robot s'il tournait avant
Filename: "{app}\Miya.Desktop.exe"; Parameters: "--relancer-robot"; Flags: nowait; Check: RouvrirAvecRobot
Filename: "{app}\Miya.Desktop.exe"; Flags: nowait; Check: RouvrirSansRobot


[Code]
const
  CleDesinstallation = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{913FCA7C-2C9F-48AF-B933-452A31580FA3}_is1';
  CleDemarrage = 'Software\Microsoft\Windows\CurrentVersion\Run';
  SignalFermeture = 'Local\Miya.Desktop.MiseAJour';
  PhraseFermeture = 'Miya va se fermer le temps de la mise à jour. Une mission en cours reprendra ensuite.';
  AccesSignal = $0002; { EVENT_MODIFY_STATE }
  ProcTous = 0;
  ProcDesktop = 1;
  ProcRobot = 2;
  ProcChrome = 3;

var
  Prevol: TWizardPage;
  Bilan: TNewStaticText;
  Attente: TOutputProgressWizardPage;
  MiseAJour, FermetureAnnoncee, RobotEtaitActif: Boolean;
  DossierPrecedent: String;

function OpenEvent(Acces: Cardinal; Heriter: BOOL; Nom: String): THandle;
  external 'OpenEventW@kernel32.dll stdcall';
function SetEvent(Signal: THandle): BOOL;
  external 'SetEvent@kernel32.dll stdcall';
function CloseHandle(Objet: THandle): BOOL;
  external 'CloseHandle@kernel32.dll stdcall';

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

{ Miya Desktop déjà installée sur ce compte : l'installateur ne fait que la mettre à jour. }
function InstallationPrecedente(var Dossier: String): Boolean;
begin
  Result := (RegQueryStringValue(HKCU, CleDesinstallation, 'Inno Setup: App Path', Dossier)
    or RegQueryStringValue(HKLM, CleDesinstallation, 'Inno Setup: App Path', Dossier))
    and FileExists(AddBackslash(Dossier) + 'Miya.Desktop.exe');
end;

{ L'option, suivie de la fin du chemin (fin de ligne, guillemet, espace ou barre) : « chrome-profil » mais jamais
  « chrome-profil-2 ». }
function LigneAvecOption(Ligne, Option: String): Boolean;
var
  Reste: String;
  I, Fin: Integer;
begin
  Result := False;
  Reste := Lowercase(Ligne);
  Option := Lowercase(Option);
  I := Pos(Option, Reste);
  while I > 0 do begin
    Fin := I + Length(Option);
    if (Fin > Length(Reste)) or (Reste[Fin] = '"') or (Reste[Fin] = ' ') or (Reste[Fin] = '\') or (Reste[Fin] = '/') then begin
      Result := True;
      Exit;
    end;
    Delete(Reste, 1, I);
    I := Pos(Option, Reste);
  end;
end;

{ Chrome ouvert avec le profil du robot (jamais le Chrome personnel de l'opticien). }
function LigneDuProfil(Ligne: String): Boolean;
var
  Profil: String;
begin
  Profil := ExpandConstant('{localappdata}\Miya\chrome-profil');
  Result := LigneAvecOption(Ligne, '--user-data-dir=' + Profil) or LigneAvecOption(Ligne, '--user-data-dir="' + Profil);
end;

// Compte nos programmes encore ouverts, et les ferme si Terminer : Miya Desktop de ce dossier, le robot de ce dossier
// (robot\node.exe) et les Chrome du profil du robot. Aucun autre programme n'est touché.
function ParcourirProcessus(Dossier: String; Genre: Integer; Terminer: Boolean): Integer;
var
  Localisateur, Service, Liste, Element: Variant;
  I: Integer;
  Nom, Chemin, Ligne: String;
  Notre: Boolean;
begin
  Result := 0;
  { Pascal Script n'appelle pas une méthode sur le résultat direct d'une fonction : passer par une variable }
  Localisateur := CreateOleObject('WbemScripting.SWbemLocator');
  Service := Localisateur.ConnectServer('.', 'root\CIMV2');
  Liste := Service.ExecQuery('SELECT Name, ExecutablePath, CommandLine FROM Win32_Process WHERE Name = ''Miya.Desktop.exe'' OR Name = ''node.exe'' OR Name = ''chrome.exe''');
  for I := 0 to Liste.Count - 1 do begin
    Element := Liste.ItemIndex(I);
    Nom := '';
    Chemin := '';
    Ligne := '';
    if not VarIsNull(Element.Name) then Nom := Element.Name;
    if not VarIsNull(Element.ExecutablePath) then Chemin := Element.ExecutablePath;
    if not VarIsNull(Element.CommandLine) then Ligne := Element.CommandLine;
    Notre := (((Genre = ProcTous) or (Genre = ProcDesktop)) and (CompareText(Chemin, AddBackslash(Dossier) + 'Miya.Desktop.exe') = 0))
      or (((Genre = ProcTous) or (Genre = ProcRobot)) and (CompareText(Chemin, AddBackslash(Dossier) + 'robot\node.exe') = 0))
      or (((Genre = ProcTous) or (Genre = ProcChrome)) and (CompareText(Nom, 'chrome.exe') = 0) and LigneDuProfil(Ligne));
    if Notre then begin
      Result := Result + 1;
      if Terminer then
        try
          Element.Terminate(0);
        except
          { déjà fermé entre-temps }
        end;
    end;
  end;
end;

{ Le robot écrit son état dans le dossier de contrôle (lecture seule ici). }
function RobotEnMission(): Boolean;
var
  Etat: AnsiString;
begin
  Result := LoadStringFromFile(ExpandConstant('{localappdata}\Miya\Desktop\controle\state.json'), Etat)
    and (Pos('"etat":"occupe"', String(Etat)) > 0);
end;

{ Ferme Miya sans gestionnaire de tâches. Miya Desktop reçoit le signal de fermeture : le robot met sa mission de côté
  (elle reprendra ensuite), puis tout se ferme. Ce qui reste ouvert au bout de 90 s est fermé ici. Rend '' si tout est
  fermé, sinon une phrase pour l'opticien. }
function FermerMiya(Dossier: String; AvecPage: Boolean): String;
var
  Signal: THandle;
  I: Integer;
begin
  Result := '';
  Signal := OpenEvent(AccesSignal, False, SignalFermeture);
  if Signal <> 0 then begin
    SetEvent(Signal);
    CloseHandle(Signal);
    if AvecPage then Attente.Show;
    try
      for I := 1 to 180 do begin
        if ParcourirProcessus(Dossier, ProcDesktop, False) + ParcourirProcessus(Dossier, ProcRobot, False) = 0 then Break;
        if AvecPage then Attente.SetProgress(I, 180);
        Sleep(500);
      end;
    finally
      if AvecPage then Attente.Hide;
    end;
  end else if (ParcourirProcessus(Dossier, ProcRobot, False) > 0) and RobotEnMission() then begin
    { Ancienne version de Miya Desktop (ou robot ouvert sans elle) : elle ne sait pas mettre la mission de côté. }
    Result := 'Une mission est en cours. Relancez la mise à jour quand elle sera terminée.';
    Exit;
  end;
  ParcourirProcessus(Dossier, ProcDesktop, True);
  ParcourirProcessus(Dossier, ProcRobot, True);
  ParcourirProcessus(Dossier, ProcChrome, True);
  Sleep(1000);
  if ParcourirProcessus(Dossier, ProcDesktop, False) + ParcourirProcessus(Dossier, ProcRobot, False) > 0 then
    Result := 'Miya n’a pas pu se fermer. Redémarrez l’ordinateur, puis relancez l’installation.';
end;

function PremiereInstallation(): Boolean;
begin
  Result := not MiseAJour;
end;

function RouvrirAvecRobot(): Boolean;
begin
  Result := MiseAJour and (RobotEtaitActif or (ExpandConstant('{param:relancer-robot|0}') = '1'));
end;

function RouvrirSansRobot(): Boolean;
begin
  Result := MiseAJour and not RouvrirAvecRobot();
end;

{ Mise à jour : le démarrage avec Windows et le raccourci restent comme l'opticien les a laissés. }
function DemarrageAEcrire(): Boolean;
begin
  Result := not MiseAJour or RegValueExists(HKCU, CleDemarrage, 'Miya Desktop');
end;

function RaccourciBureauAEcrire(): Boolean;
begin
  Result := not MiseAJour or FileExists(ExpandConstant('{userdesktop}\Miya Desktop.lnk'));
end;

procedure InitializeWizard();
var
  Historique, WebView, Chrome: String;
begin
  MiseAJour := InstallationPrecedente(DossierPrecedent);
  WizardForm.Color := $F8FBFC;
  WizardForm.MainPanel.Color := $F8FBFC;
  WizardForm.PageNameLabel.Font.Color := $212324;
  WizardForm.PageDescriptionLabel.Font.Color := $404549;
  WizardForm.NextButton.Font.Style := [fsBold];
  if MiseAJour then
    Prevol := CreateCustomPage(wpWelcome, 'Mettre à jour Miya Desktop', 'Miya Desktop est déjà installée sur cet ordinateur.')
  else
    Prevol := CreateCustomPage(wpWelcome, 'Préparer cet ordinateur',
      'Vérifiez les éléments nécessaires avant de continuer.');
  Attente := CreateOutputProgressPage('Fermeture de Miya', 'Miya met la mission en cours de côté, puis se ferme. Cela peut prendre une minute.');
  Bilan := TNewStaticText.Create(Prevol);
  Bilan.Parent := Prevol.Surface;
  Bilan.AutoSize := False;
  Bilan.WordWrap := True;
  Bilan.Width := Prevol.SurfaceWidth;
  Bilan.Height := ScaleY(160);
  Bilan.Font.Color := $171819;
  if WebViewInstalle() then
    WebView := 'Navigateur intégré Microsoft Edge WebView2 détecté.'
  else
    WebView := 'Navigateur intégré manquant. Installez Microsoft Edge WebView2, puis relancez cet assistant.';
  if MiseAJour then begin
    { Un seul écran : ce qui est gardé, et la fermeture de Miya si elle est ouverte }
    Bilan.Caption := 'Vos réglages, votre magasin et les sites déjà connectés sont conservés.';
    try
      FermetureAnnoncee := ParcourirProcessus(DossierPrecedent, ProcTous, False) > 0;
    except
      FermetureAnnoncee := False;
    end;
    if FermetureAnnoncee then Bilan.Caption := Bilan.Caption + #13#10 + #13#10 + PhraseFermeture;
    if not WebViewInstalle() then Bilan.Caption := Bilan.Caption + #13#10 + #13#10 + WebView;
    Exit;
  end;
  if FileExists(ExpandConstant('{localappdata}\Miya\config.json')) or FileExists(ExpandConstant('{localappdata}\Miya\Desktop\poste.bin')) then
    Historique := 'Configuration existante détectée. Vos réglages et votre profil Chrome seront conservés.'
  else
    Historique := 'Nouvelle installation. Vous pourrez choisir votre magasin après avoir ouvert Miya.';
  if ChromeInstalle() then
    Chrome := 'Google Chrome détecté pour les missions du robot.'
  else
    Chrome := 'Google Chrome manque. Vous pouvez installer Miya maintenant et installer Chrome avant la première mission.';
  Bilan.Caption := Historique + #13#10 + #13#10 + WebView + #13#10 + #13#10 + Chrome;
end;

{ Mise à jour : ni dossier, ni choix, ni récapitulatif à revoir. }
function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := MiseAJour and ((PageID = wpSelectDir) or (PageID = wpSelectProgramGroup) or (PageID = wpSelectTasks) or (PageID = wpReady));
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if not MiseAJour then Exit;
  if CurPageID = Prevol.ID then WizardForm.NextButton.Caption := 'Mettre à jour';
  if CurPageID = wpFinished then begin
    WizardForm.FinishedHeadingLabel.Caption := 'Miya Desktop est à jour.';
    WizardForm.FinishedLabel.Caption := 'Miya s’est rouverte. Vos réglages, votre magasin et les sites déjà connectés sont conservés.';
  end;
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

{ Miya ou le robot sont ouverts : l'installateur les ferme lui-même (jamais le gestionnaire de tâches), après la
  phrase de fermeture (affichée sur l'écran de mise à jour, sinon ici). }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Dossier: String;
begin
  Result := '';
  if not WebViewInstalle() then begin
    Result := 'Microsoft Edge WebView2 est nécessaire pour ouvrir Miya Desktop.';
    Exit;
  end;
  Dossier := ExpandConstant('{app}');
  try
    RobotEtaitActif := ParcourirProcessus(Dossier, ProcRobot, False) > 0;
    if ParcourirProcessus(Dossier, ProcTous, False) = 0 then Exit;
    if not FermetureAnnoncee and (SuppressibleMsgBox(PhraseFermeture, mbInformation, MB_OKCANCEL, IDOK) <> IDOK) then begin
      Result := 'L’installation est annulée. Miya continue de fonctionner.';
      Exit;
    end;
    Result := FermerMiya(Dossier, True);
  except
    Result := 'Miya n’a pas pu être fermée. Redémarrez l’ordinateur, puis relancez l’installation.';
  end;
end;

{ Désinstallation : même fermeture. Rien n'est effacé dans %LOCALAPPDATA%\Miya. }
function InitializeUninstall(): Boolean;
var
  Dossier, Erreur: String;
begin
  Result := True;
  Dossier := ExpandConstant('{app}');
  try
    if ParcourirProcessus(Dossier, ProcTous, False) = 0 then Exit;
    if SuppressibleMsgBox('Miya va se fermer avant la désinstallation. Vos réglages, votre magasin et les sites déjà connectés restent sur cet ordinateur.',
      mbInformation, MB_OKCANCEL, IDOK) <> IDOK then begin
      Result := False;
      Exit;
    end;
    Erreur := FermerMiya(Dossier, False);
  except
    Erreur := 'Miya n’a pas pu être fermée. Redémarrez l’ordinateur, puis relancez la désinstallation.';
  end;
  if Erreur <> '' then begin
    SuppressibleMsgBox(Erreur, mbInformation, MB_OK, IDOK);
    Result := False;
  end;
end;
