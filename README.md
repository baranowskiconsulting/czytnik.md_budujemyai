# Czytnik MD BudujemyAI

Czytelny podgląd plików Markdown (np. z vaulta Obsidiana) w osobnym oknie: ciemne albo jasne tło, ładne nagłówki, ramki, tagi i tabele. Do tego **autoprzewijanie jak w prompterze** i **własne dopowiedzenia z obrazkami między akapitami**, które nie zmieniają oryginalnego pliku.

Powstał do czytania scenariuszy nagrań: otwierasz plik, naciskasz Spację, tekst sam jedzie w dół w wybranym tempie, a w trakcie przygotowań dopisujesz sobie uwagi i wklejasz zrzuty ekranu.

![Czytnik MD — scenariusz z ramką ostrzeżenia, dopowiedzeniem i paskiem przewijania](docs/zrzut.png)

**Strona i pobieranie: [czytnikmd.budujemyai.pl](https://czytnikmd.budujemyai.pl)** (źródło w [`strona/`](strona/): opis, instalacja, [regulamin](strona/regulamin.html) i [polityka prywatności](strona/polityka-prywatnosci.html)).

## Co potrafi

- **Wygląd jak w Obsidianie**: blok właściwości z frontmattera (tagi jako pigułki), callouty `> [!warning]` (także zwijane), wikilinki `[[plik|tekst]]` i `[[plik#nagłówek]]`, obrazki `![[obraz.webp]]`, `==zakreślenie==`, `#tagi`, listy zadań, tabele, kod.
- **Motyw ciemny** (domyślnie) i **jasny** — klawisz `T`.
- **Niewidoczny w nagraniu** — ikona oka ukrywa okno czytnika przed nagrywaniem i udostępnianiem ekranu (np. OBS, Teams, Zoom). Ty widzisz je dalej (`SetWindowDisplayAffinity`, `WDA_EXCLUDEFROMCAPTURE`, Windows 10 2004+).
- **Spis treści** po lewej (stały panel z nagłówkami, bieżąca część podświetlona) i **drzewo plików** po prawej z wyszukiwarką. Każdy panel chowasz przyciskiem **−**, a przywracasz ikoną w pasku u góry; szerokość kolumny „pełna” rozciąga tekst na całe okno.
- **Autoprzewijanie**: Spacja start/stop, strzałki ↑/↓ zmieniają tempo (20 poziomów). Pasek pokazuje szacowane tempo w słowach na minutę i czas do końca. W trakcie przewijania pasek przygasa, kółkiem myszy możesz przesunąć tekst bez zatrzymywania.
- **Dopowiedzenia**: najedź między akapity i kliknij `+` (albo `N` w miejscu czytania). Wpisz tekst, wklej obrazek `Ctrl+V` albo przeciągnij plik. `Ctrl+Enter` zapisuje. Zapis trafia do pliku `<nazwa>.dopowiedzenia.json` obok pliku `.md` — sam plik `.md` zostaje nietknięty.
- **Odświeżanie na żywo**: gdy plik zmieni się na dysku (np. poprawi go Claude), czytnik odświeża widok i zostaje w tym samym miejscu.
- **Pamięta** miejsce czytania w każdym pliku, rozmiar tekstu, szerokość kolumny i tempo.

## Wymagania

- **Windows 10 lub 11**.
- **Python 3.10+** z [python.org](https://www.python.org/downloads/) (przy instalacji zaznacz „Add python.exe to PATH”). Bez dodatkowych bibliotek.
- **Microsoft Edge WebView2** (wbudowany w Windows 11; w Windows 10 instaluje się z Edge). Bez niego czytnik otwiera się w oknie Edge/Chrome, ale bez ikony oka.

## Szybki start

1. Pobierz repozytorium (zielony przycisk **Code → Download ZIP** i rozpakuj, albo `git clone`), np. do `C:\dev\czytnik-md`.
2. Kliknij dwukrotnie **`Zainstaluj.cmd`**. Powstanie skrót **„Czytnik MD”** na pulpicie, a pliki `.md` dostaną w menu prawego przycisku **Otwórz za pomocą → Czytnik MD** oraz osobną pozycję **„Otwórz w Czytniku MD”** (w Windows 11 pod *Pokaż więcej opcji*). Żeby `.md` otwierały się w czytniku dwuklikiem: *Otwórz za pomocą → Wybierz inną aplikację → Czytnik MD → Zawsze*.
3. Uruchom skrót. Przy pierwszym starcie wskaż folder z notatkami (np. vault Obsidiana).

Bez instalacji też zadziała: `pythonw czytnik.py` albo `pythonw czytnik.py "C:\ścieżka\do\pliku.md"`.

Z Claude Code: otwórz folder repozytorium i napisz *„Przeczytaj CLAUDE.md i zainstaluj mi czytnik”*.

## Klawisze

| Klawisz | Działanie |
|---|---|
| `Spacja` | start / stop przewijania |
| `↑` `↓` | szybciej / wolniej |
| `→` `←` | szybciej / wolniej w trakcie przewijania (bez zatrzymywania) |
| `+` `−` | większy / mniejszy tekst |
| `N` | nowe dopowiedzenie w miejscu czytania |
| `Ctrl+V` | wklej obrazek jako dopowiedzenie w miejscu czytania |
| `E` | spis treści — pokaż / schowaj |
| `R` | szukaj w plikach i lista plików — pokaż / schowaj |
| `F` | tryb skupienia (bez paneli) |
| `T` | jasny / ciemny |
| ikona oka | okno niewidoczne w nagraniu ekranu (tylko we własnym oknie czytnika) |
| `Home` / `End` | początek / koniec |
| `Ctrl+F` | szukaj w plikach |
| `?` | ściąga skrótów |

## Jak to działa

`CzytnikMD.exe` (kompilowany przy instalacji z `narzedzia/CzytnikMD.cs`) uruchamia `czytnik.py --adres`, czyli mały serwer z biblioteką standardową Pythona na `127.0.0.1:8797`, i pokazuje stronę we własnym oknie z **Microsoft Edge WebView2** (profil `.profil-webview`, rozmiar okna i stan oka w `okno.ini`). Własne okno pozwala ukryć je przed nagrywaniem ekranu, czego nie da się zrobić z oknem przeglądarki. Bez WebView2 `czytnik.py` otwiera okno Edge/Chrome w trybie aplikacji (`.profil`). Serwer wyłącza się sam ok. 5 minut po zamknięciu ostatniego okna.

Bezpieczeństwo:
- serwer słucha tylko na komputerze lokalnym i sprawdza nagłówek `Host` (ochrona przed podszyciem przez obce strony),
- czyta wyłącznie pliki `.md` i obrazki, a zapisuje wyłącznie pliki `*.dopowiedzenia.json`, i to tylko na prośbę własnego okna (sprawdzany nagłówek `Origin`),
- strona ma politykę CSP: skrypty wpisane w plikach Markdown się nie uruchamiają.

Ustawienia lokalne (folder notatek) są w `ustawienia.json` obok `czytnik.py`. Usuń ten plik, żeby wybrać folder od nowa.

## Budowa

```
czytnik.py               serwer + uruchamiacz okna
web/                     interfejs (HTML, CSS, JS)
web/vendor/              markdown-it 14.1.0 (MIT)
narzedzia/windows.ps1    skrót, „Otwórz za pomocą” i menu prawego przycisku
narzedzia/CzytnikMD.cs   okno czytnika z WebView2 i ikoną oka (kompilowane przy instalacji do CzytnikMD.exe)
narzedzia/webview2/      biblioteki Microsoft Edge WebView2 SDK 1.0.4314.35 (licencja BSD, NOTICE.txt)
narzedzia/ikona.py       rysuje ikona.ico (wymaga Pillow)
Zainstaluj.cmd           skrót + menu
Dodaj do menu.cmd        tylko „Otwórz za pomocą” i menu prawego przycisku
Usun z menu.cmd          usuwa pozycję z menu
przyklad/                przykładowy scenariusz z dopowiedzeniem
testy/                   testy serwera: python -m unittest discover -s testy
strona/                  strona czytnikmd.budujemyai.pl (Vercel): opis, regulamin, polityka, pobieranie
narzedzia/paczka.py      buduje strona/pobierz/czytnik-md-<wersja>.zip + info.json
WERSJA                   numer wersji paczki
```

## Wydanie nowej wersji

1. Zmień numer w `WERSJA`, zrób commit.
2. `python narzedzia/paczka.py` — paczka ZIP z ostatniego commita (bez `strona/` i plików lokalnych) i `strona/pobierz/info.json` z rozmiarem i SHA-256.
3. Skopiuj folder `strona` (z `.vercel`) **poza repozytorium** i z tej kopii uruchom `npx vercel@68.0.0 deploy --prod --yes --scope daniel-baranowski-budujemy-ai`. Wdrożenie z folderu w repo Vercel blokuje („commit author doesn't have permission”), bo czyta autora ostatniego commita.

## Licencja

Apache License 2.0 — zob. [`LICENSE`](LICENSE) i [`NOTICE`](NOTICE). Copyright 2026 Daniel Baranowski, BudujemyAI.
Dołączone: markdown-it (MIT) i Microsoft Edge WebView2 SDK (licencja w stylu BSD) — informacje w `NOTICE`.
