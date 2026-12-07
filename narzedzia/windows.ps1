# Czytnik MD - integracja z Windows: skrot na pulpicie i pozycja w menu prawego przycisku.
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
$NazwaMenu = 'Otw' + [char]0x00F3 + 'rz w Czytniku MD'
$Klucz = 'HKCU:\Software\Classes\SystemFileAssociations\.md\shell\CzytnikMD'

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

function Utworz-Skrot {
    $pyw = Znajdz-Pythonw
    $pulpit = [Environment]::GetFolderPath('Desktop')
    $sciezka = Join-Path $pulpit 'Czytnik MD.lnk'
    $sh = New-Object -ComObject WScript.Shell
    $s = $sh.CreateShortcut($sciezka)
    $s.TargetPath = $pyw
    $s.Arguments = '"' + $Czytnik + '"'
    $s.WorkingDirectory = $Folder
    $s.IconLocation = $Ikona + ',0'
    $s.Description = 'Czytnik MD - czytelny podglad plikow Markdown'
    $s.Save()
    Write-Host "Skrot na pulpicie: $sciezka"
}

function Dodaj-Menu {
    $pyw = Znajdz-Pythonw
    New-Item -Path $Klucz -Force | Out-Null
    Set-ItemProperty -Path $Klucz -Name '(default)' -Value $NazwaMenu
    Set-ItemProperty -Path $Klucz -Name 'Icon' -Value ('"' + $Ikona + '"')
    New-Item -Path "$Klucz\command" -Force | Out-Null
    $polecenie = '"' + $pyw + '" "' + $Czytnik + '" "%1"'
    Set-ItemProperty -Path "$Klucz\command" -Name '(default)' -Value $polecenie
    Write-Host "Dodano pozycje menu prawego przycisku dla plikow .md."
    Write-Host "W Windows 11 jest pod: Pokaz wiecej opcji (albo Shift + prawy przycisk)."
}

function Usun-Menu {
    if (Test-Path $Klucz) {
        Remove-Item -Path $Klucz -Recurse -Force
        Write-Host 'Usunieto pozycje z menu prawego przycisku.'
    } else {
        Write-Host 'Pozycji w menu nie bylo - nic do usuniecia.'
    }
}

switch ($Akcja) {
    'skrot' { Utworz-Skrot }
    'menu' { Dodaj-Menu }
    'usun-menu' { Usun-Menu }
    'wszystko' { Utworz-Skrot; Dodaj-Menu }
}
