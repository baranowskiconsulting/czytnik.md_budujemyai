# Czytnik MD BudujemyAI

Czytelny podgląd plików Markdown (np. z vaulta Obsidiana) w osobnym oknie na Windows albo w aplikacji na telefonie z Androidem: ciemne albo jasne tło, ładne nagłówki, ramki, tagi i tabele. Do tego **autoprzewijanie jak w prompterze**, **własne dopowiedzenia z obrazkami między akapitami**, które nie zmieniają oryginalnego pliku, i **poprawka tekstu dwuklikiem w akapit**, gdy jednak chcesz coś zmienić w samym pliku.

Powstał do czytania scenariuszy nagrań: otwierasz plik, naciskasz Spację, tekst sam jedzie w dół w wybranym tempie, a w trakcie przygotowań dopisujesz sobie uwagi i wklejasz zrzuty ekranu.

![Czytnik MD — scenariusz z ramką ostrzeżenia, dopowiedzeniem i paskiem przewijania](docs/zrzut.png)

**Strona i pobieranie: [czytnikmd.budujemyai.pl](https://czytnikmd.budujemyai.pl)** (źródło w [`strona/`](strona/): opis, instalacja, [regulamin](strona/regulamin.html) i [polityka prywatności](strona/polityka-prywatnosci.html)).

## Co potrafi

- **Wygląd jak w Obsidianie**: blok właściwości z frontmattera (tagi jako pigułki), callouty `> [!warning]` (także zwijane), wikilinki `[[plik|tekst]]` i `[[plik#nagłówek]]`, obrazki `![[obraz.webp]]`, `==zakreślenie==`, `#tagi`, listy zadań, tabele, kod.
- **Motyw ciemny** (domyślnie) i **jasny** — klawisz `P`.
- **Lista dopowiedzeń** (ikona między spisem a plikami, klawisz `R`): kolumna z konspektem wszystkich dopowiedzeń pliku (numer, początek treści, obrazki, akapit, za którym stoją); kliknięcie przewija do dopowiedzenia i je podświetla, a bieżące jest zaznaczone. Na górze **kosz** (usuń wszystkie dopowiedzenia pliku po potwierdzeniu Tak / Nie) oraz **← Cofnij / Ponów →** zmian dopowiedzeń (dodanie, edycja, usunięcie, także z obrazkami i „usuń wszystkie”), skróty `Alt+Q` / `Alt+E`, bez limitu kroków, osobno dla każdego pliku.
- **Na telefonie z Androidem** — instalacja z Chrome (aplikacja internetowa, PWA) pod [czytnikmd.budujemyai.pl/app](https://czytnikmd.budujemyai.pl/app): folder z notatkami w pamięci telefonu (dopowiedzenia obok plików, jak na komputerze), pliki z Dysku Google i „Udostępnij → Czytnik MD”, panele wysuwane ikonami, ołówek w pasku do dopowiedzeń, ekran nie gaśnie w trakcie przewijania, działa offline.
- **Zapisz jako** (przycisk ze strzałką w pasku, `Ctrl+S`) — nowy plik `.md` z dopowiedzeniami w ramkach `> [!dopowiedzenie]` za swoimi akapitami i obrazkami w środku pliku, albo **PDF** w motywie czytnika (w oknie `CzytnikMD.exe` zapis od razu, w przeglądarce i na telefonie przez Drukuj → Zapisz jako PDF). Oryginał i jego dopowiedzenia zostają bez zmian.
- **Niewidoczny w nagraniu** — ikona oka ukrywa okno czytnika przed nagrywaniem i udostępnianiem ekranu (np. OBS, Teams, Zoom). Ty widzisz je dalej (`SetWindowDisplayAffinity`, `WDA_EXCLUDEFROMCAPTURE`, Windows 10 2004+).
- **Spis treści** po lewej (stały panel z nagłówkami, bieżąca część podświetlona) i **drzewo plików** po prawej z wyszukiwarką. Każdy panel chowasz przyciskiem **−**, a przywracasz ikoną w pasku u góry; szerokość kolumny „pełna” rozciąga tekst na całe okno.
- **Autoprzewijanie**: Spacja start/stop, strzałki ↑/↓ zmieniają tempo (20 poziomów). Pasek pokazuje szacowane tempo w słowach na minutę i czas do końca. W trakcie przewijania pasek przygasa, kółkiem myszy możesz przesunąć tekst bez zatrzymywania.
- **Dopowiedzenia**: najedź między akapity i kliknij `+` (albo `N` w miejscu czytania). Wpisz tekst, wklej obrazek `Ctrl+V` albo przeciągnij plik. `Ctrl+Enter` zapisuje. Wysokość pola zmieniasz, przeciągając jego dolną krawędź (czytnik ją pamięta, dwuklik przywraca domyślną). Zapis trafia do pliku `<nazwa>.dopowiedzenia.json` obok pliku `.md` — sam plik `.md` zostaje nietknięty.
- **Poprawka tekstu na miejscu**: dwuklik w akapit, nagłówek, listę albo tabelę (na telefonie przytrzymanie palcem) pokazuje jego tekst Markdown; `Ctrl+Enter` zapisuje w pliku tylko ten fragment (końce linii, BOM, właściwości i komentarze `%%` zostają), `Esc` anuluje. Przed zapisem kopia poprzedniej wersji trafia do `kopie/` obok czytnika (ostatnie 20 na plik), a `Alt+Q` / `Alt+E` cofa i ponawia. Gdy plik zmienił się na dysku w trakcie poprawki, czytnik wstawia ją do nowej wersji (jeśli ten akapit się nie zmienił) albo zostawia ją w schowku.

  <img src="strona/img/czytnik-poprawka.png" width="480" alt="Poprawka akapitu w Czytniku MD: niebieskie pole z tekstem Markdown, pod nim fioletowe dopowiedzenie">

- **Karty**: prawy przycisk na pliku w liście albo na linku do pliku w tekście → *Otwórz w nowej karcie* (albo Ctrl+klik / środkowy przycisk, także na linkach `[[...]]`). Karty są na górze okna, kliknięcie przełącza plik, każda pamięta miejsce czytania; `Ctrl+Tab` / `Ctrl+Shift+Tab` przełącza, `Ctrl+W` albo × zamyka, a kolejność zmieniasz, przeciągając kartę myszą w lewo albo w prawo. Karty zostają po ponownym uruchomieniu (na telefonie jeden plik naraz).
- **Ulubione** (serce w pasku, klawisz `Y`): odnośniki do plików `.md` (nic nie jest kopiowane, dopowiedzenia zostają przy oryginale) w górnej części kolumny plików. Serce ♡ przy nazwie pliku dodaje albo usuwa, prawy przycisk na pliku w liście też. Foldery tematyczne (ikona folderu z plusem), przeciąganie plików myszą do folderów i z listy plików, prawy przycisk: przenieś, zmień nazwę, usuń. Zapis w `ulubione.json` obok czytnika (pełne ścieżki, więc działa też bez folderu z notatkami); na telefonie w pamięci aplikacji.
- **Odświeżanie na żywo**: gdy plik zmieni się na dysku (np. poprawi go Claude), czytnik odświeża widok i zostaje w tym samym miejscu.
- **Pamięta** miejsce czytania w każdym pliku, rozmiar tekstu, szerokość kolumny i tempo.

## Wymagania

- **Windows 10 lub 11**.
- **Python 3.10+** z [python.org](https://www.python.org/downloads/) (przy instalacji zaznacz „Add python.exe to PATH”). Bez dodatkowych bibliotek.
- **Microsoft Edge WebView2** (wbudowany w Windows 11; w Windows 10 instaluje się z Edge). Bez niego czytnik otwiera się w oknie Edge/Chrome, ale bez ikony oka.
- Na telefonie: **Android z aktualnym Chrome** (wybór całego folderu wymaga obsługi `showDirectoryPicker`; bez niej pliki otwiera się pojedynczo). iPhone nie jest obsługiwany.

## Szybki start

1. Pobierz repozytorium (zielony przycisk **Code → Download ZIP** i rozpakuj, albo `git clone`), np. do `C:\dev\czytnik-md`. Folder musi mieć prawo zapisu (czytnik trzyma obok siebie `CzytnikMD.exe`, ustawienia i profil okna). Jeśli go nie ma (np. `C:\Program Files`), `Zainstaluj.cmd` sam skopiuje czytnik do `%LOCALAPPDATA%\Programs\Czytnik MD` i zainstaluje stamtąd.
2. Kliknij dwukrotnie **`Zainstaluj.cmd`**. Na pulpicie i w menu Start pojawi się ikona **„Czytnik MD”** (także po `Dodaj do menu.cmd` i przy każdej aktualizacji), a pliki `.md` dostaną w menu prawego przycisku **Otwórz za pomocą → Czytnik MD** oraz osobną pozycję **„Otwórz w Czytniku MD”** (w Windows 11 pod *Pokaż więcej opcji*). Żeby `.md` otwierały się w czytniku dwuklikiem: *Otwórz za pomocą → Wybierz inną aplikację → Czytnik MD → Zawsze*.
3. Uruchom ikonę i otwórz dowolny plik `.md` (ikona folderu w pasku → **Otwórz plik .md**). Folder z notatkami (np. vault Obsidiana) jest opcjonalny: otworzysz go tą samą ikoną → **Otwórz folder**, a dostaniesz listę plików, wyszukiwarkę i linki `[[...]]`. Przy następnym uruchomieniu czytnik sam wraca do folderu i kart. Jeśli instalator nie zostawi ikony na pulpicie, czytnik doda ją sam przy pierwszym uruchomieniu.

Aktualizacja: zamknij czytnik, rozpakuj nowy ZIP gdziekolwiek i uruchom z niego `Zainstaluj.cmd`. Instalator znajdzie zainstalowany czytnik (po ikonie na pulpicie albo w `%LOCALAPPDATA%\Programs`) i zaktualizuje go w miejscu, więc folder, ulubione i karty zostają.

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
| dwuklik w akapit | poprawka tekstu w pliku (`Ctrl+Enter` zapisuje, `Esc` anuluje) |
| `Ctrl+V` | wklej obrazek jako dopowiedzenie w miejscu czytania |
| `E` | spis treści — pokaż / schowaj |
| `R` | lista dopowiedzeń — pokaż / schowaj |
| `T` | szukaj w plikach i lista plików — pokaż / schowaj |
| `Y` | ulubione — pokaż / schowaj |
| `F` | tryb skupienia (bez paneli) |
| `P` | jasny / ciemny |
| `Alt+Q` / `Alt+E` | cofnij / ponów zmianę dopowiedzeń (także „usuń wszystkie”) i poprawkę tekstu |
| ikona oka | okno niewidoczne w nagraniu ekranu (tylko we własnym oknie czytnika) |
| `Home` / `End` | początek / koniec |
| `Ctrl+F` | szukaj w plikach |
| `Ctrl+S` | zapisz jako: `.md` z dopowiedzeniami albo PDF |
| prawy przycisk na pliku albo linku w tekście | *Otwórz* / *Otwórz w nowej karcie* / *Dodaj do ulubionych* |
| `Ctrl+klik` | plik z listy albo link `[[...]]` w nowej karcie (też środkowy przycisk myszy) |
| `Ctrl+Tab` | następna karta (`Ctrl+Shift+Tab` — poprzednia) |
| `Ctrl+W` | zamknij kartę (też × albo środkowy przycisk na karcie) |
| przeciągnij kartę | zmiana kolejności kart |
| `?` | ściąga skrótów |

## Jak to działa

`CzytnikMD.exe` (kompilowany przy instalacji z `narzedzia/CzytnikMD.cs`) uruchamia `czytnik.py --adres`, czyli mały serwer z biblioteką standardową Pythona na `127.0.0.1:8797`, i pokazuje stronę we własnym oknie z **Microsoft Edge WebView2** (profil `.profil-webview`, rozmiar okna i stan oka w `okno.ini`). Własne okno pozwala ukryć je przed nagrywaniem ekranu, czego nie da się zrobić z oknem przeglądarki. Bez WebView2 `czytnik.py` otwiera okno Edge/Chrome w trybie aplikacji (`.profil`). Serwer wyłącza się sam ok. 5 minut po zamknięciu ostatniego okna. Po aktualizacji czytnika uruchamiacz porównuje odcisk kodu serwera, który jeszcze działa w tle (`/api/ping` → `kod`), i wymienia starszy serwer na nowy, żeby nowe okno nie rozmawiało ze starym kodem.

**Na telefonie** ta sama strona (`web/`) działa bez serwera. `narzedzia/aplikacja.py` składa ją w `strona/app/` (adres `/app`) razem z `web/telefon/`: `sw.js` (service worker) daje tryb offline i przechwytuje zapytania `api/...` strony, a `telefon.js` odpowiada na nie z plików telefonu (File System Access API dla wybranego folderu, prywatna pamięć OPFS dla plików otwartych pojedynczo i udostępnionych przez `share_target`), z tą samą logiką co `czytnik.py` (obrazki jak w Obsidianie, format dopowiedzeń, konflikt zapisu 409).

Bezpieczeństwo:
- serwer słucha tylko na komputerze lokalnym i sprawdza nagłówek `Host` (ochrona przed podszyciem przez obce strony),
- czyta wyłącznie pliki `.md` i obrazki, a zapisuje wyłącznie pliki `*.dopowiedzenia.json`, nowe pliki `.md` z „Zapisz jako” (w miejscu wybranym w systemowym oknie, nigdy w miejsce pliku źródłowego) i poprawki akapitów w otwartym pliku `.md` (tylko gdy plik nie zmienił się w międzyczasie, z kopią w `kopie/`), i to tylko na prośbę własnego okna (sprawdzany nagłówek `Origin`),
- strona ma politykę CSP: skrypty wpisane w plikach Markdown się nie uruchamiają.

Ustawienia lokalne (folder notatek, opcjonalny) są w `ustawienia.json` obok `czytnik.py`. Folder zmienisz w czytniku (ikona folderu → Otwórz folder, albo Aa → Folder z notatkami) albo usuwając ten plik. Jeśli folderu przy starcie nie widać (np. Dysk Google dopiero się uruchamia), czytnik czeka i dołącza go sam.

Gdy serwer w tle zniknie przy otwartym oknie, okno uruchamia go ponownie i powtarza zapytanie. Uśpienie laptopa nie liczy się jako brak okna. Powody startu, końca i błędy serwera są w `serwer.log` obok czytnika (bez treści notatek). Serwer bez folderu: `python czytnik.py --serwer --bez-folderu`.

## Budowa

```
czytnik.py               serwer + uruchamiacz okna
web/                     interfejs (HTML, CSS, JS)
web/vendor/              markdown-it 14.1.0 (MIT)
web/telefon/             wersja na telefon: telefon.js (pliki telefonu), sw.js (offline, api/, Udostępnij), manifest, ikony
narzedzia/windows.ps1    skrót, „Otwórz za pomocą” i menu prawego przycisku
narzedzia/CzytnikMD.cs   okno czytnika z WebView2 i ikoną oka (kompilowane przy instalacji do CzytnikMD.exe)
narzedzia/webview2/      biblioteki Microsoft Edge WebView2 SDK 1.0.4314.35 (licencja BSD, NOTICE.txt)
narzedzia/ikona.py       rysuje ikona.ico i ikony aplikacji na telefon (wymaga Pillow)
narzedzia/aplikacja.py   buduje strona/app/ (aplikacja na telefon pod /app) z web/ i web/telefon/
Zainstaluj.cmd           skrót + menu
Dodaj do menu.cmd        tylko „Otwórz za pomocą” i menu prawego przycisku
Usun z menu.cmd          usuwa pozycję z menu
przyklad/                przykładowy scenariusz z dopowiedzeniem
testy/                   testy serwera i strony: python -m unittest discover -s testy
strona/                  strona czytnikmd.budujemyai.pl (Vercel): opis, regulamin, polityka, pobieranie
narzedzia/paczka.py      buduje strona/pobierz/czytnik-md-<wersja>.zip + info.json
narzedzia/podglad_strony.py  podgląd strony jak na Vercelu (czyste adresy, /app, nagłówki z vercel.json)
narzedzia/seo.py         SEO strony: JSON-LD z widocznego FAQ i wersji, sitemap.xml (przed commitem po zmianie strony)
kopie/                   (lokalnie, poza gitem) kopie plików .md sprzed poprawki akapitu, 20 na plik
WERSJA                   numer wersji paczki
```

## Wydanie nowej wersji

1. Zmień numer w `WERSJA` (i w `narzedzia/CzytnikMD.cs`), uruchom `python narzedzia/seo.py` (wersja w danych strukturalnych strony) i testy, zrób commit.
2. `python narzedzia/paczka.py` — paczka ZIP z ostatniego commita (bez `strona/` i plików lokalnych) i `strona/pobierz/info.json` z rozmiarem i SHA-256.
   `python narzedzia/aplikacja.py` — aplikacja na telefon w `strona/app/` (numer pamięci podręcznej = wersja + skrót plików, więc telefony same pobiorą zmiany).
3. Skopiuj folder `strona` (z `.vercel`) **poza repozytorium** i z tej kopii uruchom `npx vercel@68.0.0 deploy --prod --yes --scope daniel-baranowski-budujemy-ai`. Wdrożenie z folderu w repo Vercel blokuje („commit author doesn't have permission”), bo czyta autora ostatniego commita.
4. Sprawdź na produkcji **numer nowej wersji** (np. `WERSJA` w `/app/sw.js`, SHA-256 paczki), a nie tylko kod 200 — zdarzyło się, że wdrożenie zgłosiło sukces, a strona serwowała stare pliki.

## Licencja

Apache License 2.0 — zob. [`LICENSE`](LICENSE) i [`NOTICE`](NOTICE). Copyright 2026 Daniel Baranowski, BudujemyAI.
Dołączone: markdown-it (MIT) i Microsoft Edge WebView2 SDK (licencja w stylu BSD) — informacje w `NOTICE`.
