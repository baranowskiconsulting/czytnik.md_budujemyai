# CLAUDE.md — Czytnik MD BudujemyAI

Instrukcja dla Claude Code, gdy ktoś prosi o instalację albo zmiany w tym czytniku. Pisz do użytkownika po polsku, prosto, bez żargonu.

## Instalacja u nowej osoby (Windows)

1. Sprawdź Pythona: `py -3 --version` albo `python --version` (wymagany 3.10+). Jeśli `python` prowadzi do `...\WindowsApps\python.exe`, to atrapa ze Sklepu Microsoft — poproś o instalację z python.org z zaznaczonym „Add python.exe to PATH”. Instalator uruchamia użytkownik.
2. Sprawdź przeglądarkę: Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`) albo Chrome.
3. Uruchom testy: `python -m unittest discover -s testy` — mają przejść wszystkie.
4. Poproś użytkownika, żeby **sam** kliknął dwukrotnie `Zainstaluj.cmd` (skrót na pulpicie + menu prawego przycisku). Jeśli działasz w aplikacji Claude desktop na Windows, Twoje zapisy do rejestru i `AppData` mogą trafić do kontenera aplikacji i być niewidoczne dla użytkownika — dlatego ten krok robi on.
5. Przy pierwszym uruchomieniu skrótu czytnik pyta o folder z notatkami. Zapisuje go w `ustawienia.json` (nie trafia do gita).
6. Powiedz, gdzie jest pozycja menu w Windows 11: prawy przycisk na pliku `.md` → *Pokaż więcej opcji* → *Otwórz w Czytniku MD*.

## Zasady przy zmianach

- Serwer (`czytnik.py`) używa tylko biblioteki standardowej Pythona. Nie dodawaj zależności.
- Interfejs (`web/`) bez narzędzi do budowania: czysty HTML/CSS/JS, `markdown-it` z `web/vendor/` (bez CDN w czasie działania).
- Plik `.md` użytkownika jest tylko do odczytu. Jedyny zapis to `<nazwa>.dopowiedzenia.json` obok niego.
- Nie osłabiaj zabezpieczeń: sprawdzanie `Host` i `Origin`, ograniczenie do `.md` i obrazków, CSP strony.
- Teksty w `.cmd` i `.ps1` bez polskich liter (PowerShell 5.1 i `cmd` psują je w plikach bez BOM); pliki `.cmd` z końcami linii CRLF.
- Po zmianie: testy jednostkowe + sprawdzenie w przeglądarce na plikach z `przyklad/` w obu motywach.
- Dane osobiste (ścieżki, nazwy klientów) nie trafiają do repozytorium.
