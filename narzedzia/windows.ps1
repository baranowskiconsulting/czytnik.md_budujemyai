# Czytnik MD - integracja z Windows: skrot na pulpicie, "Otworz za pomoca" i menu prawego przycisku.
# Uzycie (zwykle przez pliki .cmd w glownym folderze):
#   powershell -ExecutionPolicy Bypass -File narzedzia\windows.ps1 -Akcja skrot|menu|usun-menu|wszystko
# Plik celowo bez polskich liter (PowerShell 5.1 czyta pliki bez BOM jako ANSI).
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('skrot', 'menu', 'usun-menu', 'wszystko')]
    [string]$Akcja
)

$ErrorActionPreference = 'Stop'
$Folder = Split-Path -Parent $PSScriptRoot
$Czytnik = Join-Path $Folder 'czytnik.py'
$Ikona = Join-Path $Folder 'ikona.ico'
$Exe = Join-Path $Folder 'CzytnikMD.exe'
$NazwaMenu = 'Otw' + [char]0x00F3 + 'rz w Czytniku MD'
$KluczMenu = 'HKCU:\Software\Classes\SystemFileAssociations\.md\shell\CzytnikMD'
$KluczApp = 'HKCU:\Software\Classes\Applications\CzytnikMD.exe'
$ProgId = 'CzytnikMD.md'
$KluczProgId = "HKCU:\Software\Classes\$ProgId"
$KluczOpenWith = 'HKCU:\Software\Classes\.md\OpenWithProgids'

function Znajdz-Pythonw {
    $kandydaci = @()
    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) {
        try { $kandydaci += (& $py.Source -3 -c 'import sys; print(sys.executable)' 2>$null) } catch {}
    }
    foreach ($nazwa in 'pythonw', 'python') {
        $c = Get-Command $nazwa -ErrorAction SilentlyContinue
        if ($c) { $kandydaci += $c.Source }
    }
    foreach ($k in $kandydaci) {
        if (-not $k) { continue }
        $k = $k.Trim()
        if ($k -like '*\WindowsApps\*') { continue }   # atrapa ze Sklepu Microsoft
        $w = Join-Path (Split-Path -Parent $k) 'pythonw.exe'
        if (Test-Path $w) { return $w }
    }
    throw 'Nie znaleziono Pythona. Zainstaluj Pythona 3.10+ z python.org (zaznacz "Add python.exe to PATH") i uruchom ponownie.'
}

# Buduje CzytnikMD.exe (maly program uruchamiajacy) kompilatorem C# z .NET Framework.
# Zwraca sciezke do exe albo $null, gdy kompilatora nie ma (wtedy zostaje uruchamianie przez pythonw).
function Zbuduj-Exe {
    $pyw = Znajdz-Pythonw
    $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
    if (-not (Test-Path $csc)) {
        Write-Host 'Brak kompilatora C# (.NET Framework 4) - pomijam CzytnikMD.exe.'
        return $null
    }
    $zrodlo = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'CzytnikMD.cs')
    $zrodlo = $zrodlo.Replace('__PYTHONW__', $pyw.Replace('"', '""'))
    $tmp = Join-Path $env:TEMP ('CzytnikMD-' + [guid]::NewGuid().ToString('N') + '.cs')
    [IO.File]::WriteAllText($tmp, $zrodlo, (New-Object Text.UTF8Encoding $true))
    try {
        $wv2 = Join-Path $PSScriptRoot 'webview2'
        $wynik = & $csc /nologo /target:winexe /platform:x64 /optimize+ "/out:$Exe" "/win32icon:$Ikona" `
            /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
            "/reference:$wv2\Microsoft.Web.WebView2.Core.dll" "/reference:$wv2\Microsoft.Web.WebView2.WinForms.dll" `
            $tmp 2>&1
        if ($LASTEXITCODE -ne 0) { Write-Host ($wynik | Out-String); throw 'Kompilacja CzytnikMD.exe nie powiodla sie.' }
    } finally {
        Remove-Item $tmp -ErrorAction SilentlyContinue
    }
    return $Exe
}

function Polecenie-Otwarcia {
    if (Test-Path $Exe) { return '"' + $Exe + '" "%1"' }
    return '"' + (Znajdz-Pythonw) + '" "' + $Czytnik + '" "%1"'
}

# Ikona "Czytnik MD" na pulpicie i w menu Start (przy kazdej instalacji i aktualizacji).
function Utworz-Skrot {
    $cel = Zbuduj-Exe
    $pulpit = [Environment]::GetFolderPath('Desktop')
    if (-not $pulpit) { $pulpit = Join-Path $env:USERPROFILE 'Desktop' }
    $start = [Environment]::GetFolderPath('Programs')
    $sh = New-Object -ComObject WScript.Shell
    foreach ($folder in @($pulpit, $start)) {
        if (-not $folder) { continue }
        if (-not (Test-Path $folder)) { New-Item -ItemType Directory -Force -Path $folder | Out-Null }
        $sciezka = Join-Path $folder 'Czytnik MD.lnk'
        $s = $sh.CreateShortcut($sciezka)
        if ($cel) {
            $s.TargetPath = $cel
            $s.Arguments = ''
        } else {
            $s.TargetPath = Znajdz-Pythonw
            $s.Arguments = '"' + $Czytnik + '"'
        }
        $s.WorkingDirectory = $Folder
        $s.IconLocation = $Ikona + ',0'
        $s.Description = 'Czytnik MD - czytelny podglad plikow Markdown'
        $s.Save()
        if (-not (Test-Path $sciezka)) { throw "Nie udalo sie utworzyc ikony: $sciezka" }
    }
    Write-Host "Ikona Czytnik MD jest na pulpicie ($pulpit) i w menu Start (konto Windows: $env:USERNAME)."
}

# Po instalacji okno Eksploratora z zaznaczona ikona: od razu widac, gdzie powstala.
function Pokaz-Ikone {
    $pulpit = [Environment]::GetFolderPath('Desktop')
    if (-not $pulpit) { $pulpit = Join-Path $env:USERPROFILE 'Desktop' }
    $lnk = Join-Path $pulpit 'Czytnik MD.lnk'
    if (Test-Path $lnk) { Start-Process explorer.exe -ArgumentList ('/select,"' + $lnk + '"') }
}

function Dodaj-Menu {
    if (-not (Test-Path $Exe)) { [void](Zbuduj-Exe) }
    $polecenie = Polecenie-Otwarcia

    # 1) osobna pozycja w menu prawego przycisku
    New-Item -Path $KluczMenu -Force | Out-Null
    Set-ItemProperty -Path $KluczMenu -Name '(default)' -Value $NazwaMenu
    Set-ItemProperty -Path $KluczMenu -Name 'Icon' -Value ('"' + $Ikona + '"')
    New-Item -Path "$KluczMenu\command" -Force | Out-Null
    Set-ItemProperty -Path "$KluczMenu\command" -Name '(default)' -Value $polecenie

    # 2) "Otworz za pomoca" (wymaga CzytnikMD.exe - Windows pokazuje tam programy)
    if (Test-Path $Exe) {
        New-Item -Path "$KluczApp\shell\open\command" -Force | Out-Null
        Set-ItemProperty -Path $KluczApp -Name 'FriendlyAppName' -Value 'Czytnik MD'
        Set-ItemProperty -Path "$KluczApp\shell\open\command" -Name '(default)' -Value $polecenie
        New-Item -Path "$KluczApp\DefaultIcon" -Force | Out-Null
        Set-ItemProperty -Path "$KluczApp\DefaultIcon" -Name '(default)' -Value ('"' + $Ikona + '"')
        New-Item -Path "$KluczApp\SupportedTypes" -Force | Out-Null
        Set-ItemProperty -Path "$KluczApp\SupportedTypes" -Name '.md' -Value ''

        New-Item -Path "$KluczProgId\shell\open\command" -Force | Out-Null
        Set-ItemProperty -Path $KluczProgId -Name '(default)' -Value 'Plik Markdown'
        Set-ItemProperty -Path "$KluczProgId\shell\open" -Name 'FriendlyAppName' -Value 'Czytnik MD'
        Set-ItemProperty -Path "$KluczProgId\shell\open\command" -Name '(default)' -Value $polecenie
        New-Item -Path "$KluczProgId\DefaultIcon" -Force | Out-Null
        Set-ItemProperty -Path "$KluczProgId\DefaultIcon" -Name '(default)' -Value ('"' + $Ikona + '"')
        New-Item -Path $KluczOpenWith -Force | Out-Null
        New-ItemProperty -Path $KluczOpenWith -Name $ProgId -Value '' -PropertyType String -Force | Out-Null
        Write-Host 'Dodano "Czytnik MD" do listy "Otworz za pomoca" dla plikow .md.'
    }
    Write-Host 'Dodano pozycje "Otworz w Czytniku MD" (Windows 11: Pokaz wiecej opcji albo Shift + prawy przycisk).'
    Write-Host 'Zeby .md otwieraly sie w czytniku dwuklikiem: prawy przycisk na pliku .md > Otworz za pomoca >'
    Write-Host 'Wybierz inna aplikacje > Czytnik MD > Zawsze.'
}

function Usun-Menu {
    foreach ($k in $KluczMenu, $KluczApp, $KluczProgId) {
        if (Test-Path $k) { Remove-Item -Path $k -Recurse -Force }
    }
    $start = Join-Path ([Environment]::GetFolderPath('Programs')) 'Czytnik MD.lnk'
    if (Test-Path $start) { Remove-Item $start -Force }
    if (Test-Path $KluczOpenWith) {
        Remove-ItemProperty -Path $KluczOpenWith -Name $ProgId -ErrorAction SilentlyContinue
    }
    Write-Host 'Usunieto czytnik z menu prawego przycisku, z "Otworz za pomoca" i z menu Start (ikone z pulpitu usun recznie).'
}

# Czytnik zapisuje obok siebie CzytnikMD.exe, ustawienia, profil okna i dziennik, wiec jego folder musi
# byc zapisywalny dla zwyklego uzytkownika. Folder bez prawa zapisu (np. C:\Program Files) = kopia do
# %LOCALAPPDATA%\Programs\Czytnik MD (miejsce na programy jednego uzytkownika) i instalacja stamtad.
function Folder-Zapisywalny([string]$f) {
    $proba = Join-Path $f ('.proba-zapisu-' + [guid]::NewGuid().ToString('N'))
    try { [IO.File]::WriteAllText($proba, 'x'); Remove-Item $proba -Force; return $true } catch { return $false }
}

# Aktualizacja: nowy ZIP rozpakowany obok starego czytnika. Ustawienia, ulubione i karty leza w folderze
# zainstalowanego czytnika, wiec nowa wersja idzie do niego, a nie powstaje druga, pusta instalacja.
# Szukamy go przez ikone na pulpicie, potem w %LOCALAPPDATA%\Programs. Repozytorium gita pomijamy.
function Zainstalowany-Folder {
    $kandydaci = @()
    $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Czytnik MD.lnk'
    if (Test-Path $lnk) {
        try { $kandydaci += (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).WorkingDirectory } catch {}
    }
    $kandydaci += (Join-Path $env:LOCALAPPDATA 'Programs\Czytnik MD')
    foreach ($k in $kandydaci) {
        if (-not $k) { continue }
        $k = $k.TrimEnd('\')
        if ($k -eq $Folder.TrimEnd('\')) { return $null }   # instalacja uruchomiona z wlasnego folderu
        if ((Test-Path (Join-Path $k 'czytnik.py')) -and -not (Test-Path (Join-Path $k '.git')) -and (Folder-Zapisywalny $k)) { return $k }
    }
    return $null
}

# Otwarte okno blokuje CzytnikMD.exe i biblioteki, wiec prosimy o jego zamkniecie (niczego nie zamykamy sami).
function Poczekaj-Na-Zamkniecie([string]$f) {
    $exe = Join-Path $f 'CzytnikMD.exe'
    $koniec = (Get-Date).AddMinutes(5)
    $powiedziane = $false
    while (Get-Process CzytnikMD -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) {
        if (-not $powiedziane) { Write-Host 'Zamknij okno Czytnika MD - instalacja ruszy sama.'; $powiedziane = $true }
        if ((Get-Date) -gt $koniec) { Write-Host 'BLAD: okno Czytnika MD jest nadal otwarte. Zamknij je i uruchom Zainstaluj.cmd jeszcze raz.'; exit 1 }
        Start-Sleep -Milliseconds 500
    }
}

$cel = $null
if ($Akcja -ne 'usun-menu') {
    if (-not (Test-Path (Join-Path $Folder '.git'))) { $cel = Zainstalowany-Folder }
    if ($cel) {
        Write-Host "Znalazlem zainstalowany czytnik: $cel"
        Write-Host 'Aktualizuje go (folder z notatkami, ulubione i karty zostaja)...'
    } elseif (-not (Folder-Zapisywalny $Folder)) {
        $cel = Join-Path $env:LOCALAPPDATA 'Programs\Czytnik MD'
        Write-Host "Folder $Folder jest tylko do odczytu (np. Program Files)."
        Write-Host "Kopiuje czytnik do $cel i instaluje stamtad..."
    }
    if ($cel) { Poczekaj-Na-Zamkniecie $cel } else { Poczekaj-Na-Zamkniecie $Folder }
}
if ($cel) {
    & robocopy $Folder $cel /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
    if ($LASTEXITCODE -ge 8) { Write-Host 'BLAD: nie udalo sie skopiowac czytnika. Rozpakuj ZIP np. do C:\Programy\Czytnik MD.'; exit 1 }
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $cel 'narzedzia\windows.ps1') -Akcja $Akcja
    $kod = $LASTEXITCODE
    if ($kod -eq 0) { Write-Host "Czytnik jest teraz w: $cel (folder z ZIP-a mozesz usunac)." }
    exit $kod
}

# Zapis przebiegu do instalacja.log (pomaga, gdy cos nie wyjdzie: mozna go pokazac Claude).
$Log = Join-Path $Folder 'instalacja.log'
try { Start-Transcript -Path $Log -Force | Out-Null } catch {}
try {
    Write-Host ("Czytnik MD, akcja: $Akcja, " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
    switch ($Akcja) {
        'skrot' { Utworz-Skrot }
        'menu' { Utworz-Skrot; Dodaj-Menu }   # ikona na pulpicie takze z "Dodaj do menu.cmd"
        'usun-menu' { Usun-Menu }
        'wszystko' { Utworz-Skrot; Dodaj-Menu; Pokaz-Ikone }
    }
    Write-Host 'GOTOWE.'
} catch {
    Write-Host ('BLAD: ' + $_.Exception.Message)
    exit 1
} finally {
    try { Stop-Transcript | Out-Null } catch {}
}
