; FreeLeech installer — per-user, nessuna admin richiesta.
; Build: ISCC.exe freeleech.iss  (dalla cartella packaging/, dopo build.py)
#define MyAppVersion "0.1.1"

[Setup]
AppId={{8E7C2A91-4C6D-4F0B-9A3E-0D2C7B5A91F4}
AppName=FreeLeech
AppVersion={#MyAppVersion}
AppPublisher=FreeLeech contributors
DefaultDirName={localappdata}\Programs\FreeLeech
DisableProgramGroupPage=yes
DisableWelcomePage=no
LicenseFile=..\..\..\LICENSE
OutputDir=dist
OutputBaseFilename=FreeLeech-{#MyAppVersion}-setup
SetupIconFile=freeleech.ico
UninstallDisplayIcon={app}\FreeLeech.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "eng"; MessagesFile: "compiler:Default.isl"
Name: "ita"; MessagesFile: "compiler:Languages\Italian.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; upgrade pulito: via i file vecchi (incl. l'ffmpeg bundled delle build 0.1.0 precedenti)
Type: filesandordirs; Name: "{app}"

[Files]
Source: "dist\FreeLeech\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\FreeLeech"; Filename: "{app}\FreeLeech.exe"
Name: "{autodesktop}\FreeLeech"; Filename: "{app}\FreeLeech.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\FreeLeech.exe"; Description: "{cm:LaunchProgram,FreeLeech}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}"
