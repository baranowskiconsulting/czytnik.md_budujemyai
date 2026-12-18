# CLAUDE.md — Czytnik MD BudujemyAI

Instrukcja dla Claude Code, gdy ktoś prosi o instalację albo zmiany w tym czytniku. Pisz do użytkownika po polsku, prosto, bez żargonu.

## Instalacja u nowej osoby (Windows)

1. Sprawdź Pythona: `py -3 --version` albo `python --version` (wymagany 3.10+). Jeśli `python` prowadzi do `...\WindowsApps\python.exe`, to atrapa ze Sklepu Microsoft — poproś o instalację z python.org z zaznaczonym „Add python.exe to PATH”. Instalator uruchamia użytkownik.
2. Sprawdź przeglądarkę: Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`) albo Chrome.
3. Uruchom testy: `python -m unittest discover -s testy` — mają przejść wszystkie.
4. Poproś użytkownika, żeby **sam** kliknął dwukrotnie `Zainstaluj.cmd` (buduje `CzytnikMD.exe` z `narzedzia/CzytnikMD.cs`, tworzy skrót na pulpicie, dopisuje czytnik do „Otwórz za pomocą” i do menu prawego przycisku). Jeśli działasz w aplikacji Claude desktop na Windows, Twoje zapisy do rejestru i `AppData` mogą trafić do kontenera aplikacji i być niewidoczne dla użytkownika — dlatego ten krok robi on.
5. Czytnik nie wymaga folderu z notatkami: otwiera dowolne pliki `.md`. Folder (np. vault Obsidiana) użytkownik wybiera przyciskiem w czytniku albo w Aa; zapis w `ustawienia.json` (nie trafia do gita). Ikonę na pulpicie tworzy instalator, a gdyby jej nie było, `CzytnikMD.exe` dodaje ją raz przy pierwszym uruchomieniu (`ikona=1` w `okno.ini`).
6. Powiedz, gdzie szukać: prawy przycisk na pliku `.md` → *Otwórz za pomocą* → *Czytnik MD* (albo *Pokaż więcej opcji* → *Otwórz w Czytniku MD*). Dwuklik: *Otwórz za pomocą → Wybierz inną aplikację → Czytnik MD → Zawsze*.

## Zasady przy zmianach

- Serwer (`czytnik.py`) używa tylko biblioteki standardowej Pythona. Nie dodawaj zależności.
- Serwer żyje w tle dłużej niż okno. `przygotuj_adres()` porównuje `KOD` (odcisk `czytnik.py`) z `/api/ping` i wymienia starszy serwer (`/api/zakoncz`, a dla serwerów sprzed 1.5.1 zakończenie procesu `czytnik.py --serwer --port N`). W testach podmieniaj `stan_serwera`, nigdy nie pozwól testom pingować prawdziwego portu 8797.
- Serwer przy otwartym oknie może zniknąć, więc każde zapytanie idzie przez `api()` w `czytnik.js`: zerwane połączenie → `wznowSerwer()` → wiadomość `serwer` do `CzytnikMD.exe` → `czytnik.py --adres` → ponowienie zapytania. Wygasanie (`Serwer.wygasl`) rozpoznaje uśpienie komputera po przerwie między krokami.
- Folder z notatkami może być chwilowo niewidoczny (Dysk Google po starcie). API odpowiada wtedy 503 z polem `czeka`, nigdy 404 ani pustą listą; strona trzyma plik w `S.oczekiwany` i otwiera go, gdy dysk wróci. Ścieżki od okna rozwiązuj przez `Obsluga._md()`.
- Okno to `CzytnikMD.exe` (C# 5, kompilator z .NET Framework, WinForms + WebView2 z `narzedzia/webview2`). Ikona oka = `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`, zakładane w `OnHandleCreated`, zanim okno się pokaże. Strona rozmawia z oknem przez `window.chrome.webview` (`ukryj:1`, `ukryj:0`, `stan` → `ukrycie:<stan>`). Test: `GetWindowDisplayAffinity` = `0x11` i zrzut pulpitu bez okna.
- Wersja na telefon: ta sama strona `web/` + `web/telefon/` (service worker przekazuje `api/...` do `telefon.js`, który czyta pliki telefonu tą samą logiką co serwer). Zmiany w API serwera rób w obu miejscach. Układ telefonu włącza warunek `(pointer: coarse) and (max-width: 1024px)` (ten sam w CSS i w `TELEFON` w `czytnik.js`). Adresy API zawsze względne (`api/...`), bo aplikacja działa pod `/app`. Budowanie: `python narzedzia/aplikacja.py`; test w podglądzie `czytnikmd-strona` (widok mobile) na folderze testowym w OPFS (`navigator.storage.getDirectory()` zapisany w IndexedDB `czytnik-md`/`kv`/`folder`).
- „Zapisz jako”: `.md` składa `zlozMarkdown()` w `czytnik.js` (ramki `[!dopowiedzenie]` za akapitami, obrazki `data:`), zapis przez `POST api/zapisz-jako` (komputer: okno zapisu tkinter; telefon: obok źródła albo Pobrane). PDF: w oknie `CzytnikMD.exe` wiadomość `pdf:<folder>|<nazwa>` → `SaveFileDialog` + `PrintToPdfAsync` (strona 8,25×11,6875 cala — przy dokładnym A4 Chromium zostawia pasek na krawędzi marginesu), gdzie indziej `window.print()`; wygląd w `@media print` w `czytnik.css`. Test PDF bez okna zapisu: `CZYTNIK_PDF_TEST=<plik.pdf>` i `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`; po teście przywróć localStorage profilu `.profil-webview`.
- Strona (`strona/`): po każdej zmianie `index.html` albo `WERSJA` uruchom `python narzedzia/seo.py` (JSON-LD z widocznego FAQ i wersji, `sitemap.xml`) przed commitem; pilnuje tego `testy/test_strona.py`. Nowa podstrona = wpis w `seo.STRONY`. Kopia pod `czytnikmd-budujemyai.vercel.app` przekierowuje na domenę, `/app` i `/pobierz` mają `X-Robots-Tag: noindex`.
- Interfejs (`web/`) bez narzędzi do budowania: czysty HTML/CSS/JS, `markdown-it` z `web/vendor/` (bez CDN w czasie działania).
- Plik `.md` użytkownika jest tylko do odczytu. Zapisy: `<nazwa>.dopowiedzenia.json` obok niego i nowe pliki z „Zapisz jako” (nigdy w miejsce źródła).
- Nie osłabiaj zabezpieczeń: sprawdzanie `Host` i `Origin`, ograniczenie do `.md` i obrazków, CSP strony.
- Teksty w `.cmd` i `.ps1` bez polskich liter (PowerShell 5.1 i `cmd` psują je w plikach bez BOM); pliki `.cmd` z końcami linii CRLF.
- Po zmianie: testy jednostkowe + sprawdzenie w przeglądarce na plikach z `przyklad/` w obu motywach.
- Dane osobiste (ścieżki, nazwy klientów) nie trafiają do repozytorium.
