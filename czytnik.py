"""Czytnik MD — czytelny podgląd plików Markdown (vault Obsidiana) w osobnym oknie.

Uruchomienie:
    pythonw czytnik.py                 otwiera ostatnio czytany plik
    pythonw czytnik.py "C:\\...\\plik.md"  otwiera wskazany plik
    python  czytnik.py --serwer        sam serwer (bez okna), np. do testów
         [--vault FOLDER] [--port N] [--bez-wygasania]

Serwer słucha tylko na 127.0.0.1. Czyta pliki .md i obrazki, a zapisuje wyłącznie
pliki „<nazwa>.dopowiedzenia.json” obok czytanego pliku. Copyright 2026 Daniel
Baranowski, BudujemyAI. Licencja Apache 2.0.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

NAZWA_APLIKACJI = "czytnik-md"
FOLDER = Path(__file__).resolve().parent
WEB = FOLDER / "web"
PLIK_USTAWIEN = FOLDER / "ustawienia.json"
PROFIL_PRZEGLADARKI = FOLDER / ".profil"
PORT_DOMYSLNY = 8797
WYGASANIE_S = 300  # serwer kończy pracę, gdy przez tyle sekund żadne okno nie dało znaku życia
MAKS_DOPOWIEDZENIA = 60 * 1024 * 1024  # 60 MB (obrazki są w środku pliku)
ROZSZERZENIA_OBRAZOW = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".avif"}
POMIJANE_FOLDERY = {"node_modules", "__pycache__"}
SUFIKS_DOPOWIEDZEN = ".dopowiedzenia.json"


# --------------------------------------------------------------------------- ustawienia

def wczytaj_ustawienia() -> dict:
    try:
        return json.loads(PLIK_USTAWIEN.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def zapisz_ustawienia(dane: dict) -> None:
    PLIK_USTAWIEN.write_text(json.dumps(dane, ensure_ascii=False, indent=2), encoding="utf-8")


def wybierz_folder_okienkiem() -> str | None:
    """Okno wyboru folderu vaulta (pierwsze uruchomienie)."""
    try:
        import tkinter
        from tkinter import filedialog, messagebox
    except ImportError:
        return None
    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    messagebox.showinfo(
        "Czytnik MD",
        "Wskaż folder z notatkami (np. vault Obsidiana).\n"
        "Czytnik pokaże jego pliki .md w panelu po prawej.",
        parent=root,
    )
    folder = filedialog.askdirectory(title="Czytnik MD — folder z notatkami", parent=root)
    root.destroy()
    return folder or None


def wybierz_cel_zapisu(start: Path, nazwa: str) -> str | None:
    """Systemowe okno „Zapisz jako” dla nowego pliku .md (domyślnie w folderze pliku źródłowego)."""
    try:
        import tkinter
        from tkinter import filedialog
    except ImportError:
        return None
    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    plik = filedialog.asksaveasfilename(
        title="Czytnik MD — zapisz jako",
        initialdir=str(start),
        initialfile=nazwa,
        defaultextension=".md",
        filetypes=[("Markdown", "*.md")],
        parent=root,
    )
    root.destroy()
    return plik or None


def zapisz_jako(cel: Path, tresc: str, zrodlo: Path) -> Path:
    """Zapisuje złożony plik .md (zawsze z końcówką .md, więc nie trafi w .dopowiedzenia.json) — nie nadpisze źródła."""
    if cel.suffix.lower() != ".md":
        cel = cel.with_name(cel.name + ".md")
    cel = cel.resolve()
    if cel == zrodlo.resolve():
        raise BladSciezki("nie można nadpisać pliku źródłowego — wybierz inną nazwę")
    zapisz_atomowo(cel, tresc.encode("utf-8"))
    return cel


def wybierz_plik_okienkiem(start: Path | None) -> str | None:
    try:
        import tkinter
        from tkinter import filedialog
    except ImportError:
        return None
    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    plik = filedialog.askopenfilename(
        title="Czytnik MD — otwórz plik",
        initialdir=str(start) if start else None,
        filetypes=[("Markdown", "*.md"), ("Wszystkie pliki", "*.*")],
        parent=root,
    )
    root.destroy()
    return plik or None


# --------------------------------------------------------------------------- ścieżki

class BladSciezki(Exception):
    pass


def wewnatrz(sciezka: Path, folder: Path) -> bool:
    try:
        sciezka.relative_to(folder)
        return True
    except ValueError:
        return False


def czy_bezwzgledna(tekst: str) -> bool:
    return Path(tekst).is_absolute() or (len(tekst) > 2 and tekst[1] == ":")


def rozwiaz_md(vault: Path, sciezka: str) -> Path:
    """Ścieżka pliku .md: względna (w vaulcie) albo bezwzględna (plik z Eksploratora)."""
    if not sciezka or "\x00" in sciezka:
        raise BladSciezki("brak ścieżki")
    if czy_bezwzgledna(sciezka):
        p = Path(sciezka).resolve()
    else:
        p = (vault / sciezka).resolve()
        if not wewnatrz(p, vault):
            raise BladSciezki("ścieżka poza folderem notatek")
    if p.suffix.lower() != ".md":
        raise BladSciezki("to nie jest plik .md")
    return p


def plik_dopowiedzen(md: Path) -> Path:
    return md.with_name(md.stem + SUFIKS_DOPOWIEDZEN)


def opis_sciezki(vault: Path, md: Path) -> dict:
    if wewnatrz(md, vault):
        wzgl = md.relative_to(vault).as_posix()
        return {"sciezka": wzgl, "wVaulcie": True, "czesci": wzgl.split("/")}
    return {"sciezka": str(md), "wVaulcie": False, "czesci": list(md.parts[-3:])}


class Indeks:
    """Lista plików vaulta (do drzewa, wikilinków i obrazków), odświeżana co 30 s."""

    def __init__(self, vault: Path):
        self.vault = vault
        self._czas = 0.0
        self._pliki: list[str] = []
        self._blokada = threading.Lock()

    def pliki(self) -> list[str]:
        with self._blokada:
            if time.time() - self._czas > 30:
                self._pliki = self._skanuj()
                self._czas = time.time()
            return self._pliki

    def odswiez(self) -> None:
        with self._blokada:
            self._czas = 0.0

    def _skanuj(self) -> list[str]:
        wynik: list[str] = []
        stos = [self.vault]
        while stos:
            folder = stos.pop()
            try:
                wpisy = list(os.scandir(folder))
            except OSError:
                continue
            for w in wpisy:
                if w.name.startswith(".") or w.name in POMIJANE_FOLDERY:
                    continue
                try:
                    if w.is_dir(follow_symlinks=False):
                        stos.append(Path(w.path))
                    else:
                        roz = os.path.splitext(w.name)[1].lower()
                        if roz == ".md" or roz in ROZSZERZENIA_OBRAZOW:
                            wynik.append(Path(w.path).relative_to(self.vault).as_posix())
                except OSError:
                    continue
        wynik.sort(key=str.casefold)
        return wynik


def znajdz_zasob(vault: Path, indeks: Indeks, nazwa: str, obok: Path | None) -> Path:
    """Obrazek jak w Obsidianie: najpierw obok pliku, potem ścieżka w vaulcie, potem po nazwie."""
    nazwa = nazwa.strip().replace("\\", "/")
    if not nazwa or "\x00" in nazwa or czy_bezwzgledna(nazwa):
        raise BladSciezki("zła nazwa")
    if Path(nazwa).suffix.lower() not in ROZSZERZENIA_OBRAZOW:
        raise BladSciezki("to nie obrazek")
    kandydaci: list[tuple[Path, Path]] = []
    if obok is not None:
        kandydaci.append(((obok.parent / nazwa).resolve(), obok.parent))
    kandydaci.append(((vault / nazwa).resolve(), vault))
    for p, granica in kandydaci:
        if wewnatrz(p, granica) and p.is_file():
            return p
    krotka = nazwa.rsplit("/", 1)[-1].casefold()
    for wzgl in indeks.pliki():
        if wzgl.rsplit("/", 1)[-1].casefold() == krotka:
            return vault / wzgl
    raise FileNotFoundError(nazwa)


def zapisz_atomowo(cel: Path, dane: bytes) -> None:
    tymczasowy = cel.with_name(cel.name + ".tmp")
    tymczasowy.write_bytes(dane)
    os.replace(tymczasowy, cel)


def sprawdz_dopowiedzenia(dane: object) -> dict:
    if not isinstance(dane, dict) or not isinstance(dane.get("dopowiedzenia"), list):
        raise ValueError("zły format")
    for d in dane["dopowiedzenia"]:
        if not isinstance(d, dict) or not isinstance(d.get("id"), str) or not isinstance(d.get("tekst"), str):
            raise ValueError("zły wpis")
    return dane


# --------------------------------------------------------------------------- serwer

class Serwer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, adres, vault: Path, wygasanie: bool):
        super().__init__(adres, Obsluga)
        self.vault = vault
        self.indeks = Indeks(vault)
        self.ostatni_znak = time.time()
        self.wygasanie = wygasanie
        self.dozwolone_hosty = {f"127.0.0.1:{adres[1]}", f"localhost:{adres[1]}"}


class Obsluga(BaseHTTPRequestHandler):
    server: Serwer
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):  # bez logów na konsoli
        pass

    # --- odpowiedzi
    def _wyslij(self, kod: int, tresc: bytes, typ: str, naglowki: dict | None = None):
        self.send_response(kod)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(tresc)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (naglowki or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(tresc)

    def _json(self, dane, kod: int = 200):
        self._wyslij(kod, json.dumps(dane, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _blad(self, kod: int, komunikat: str):
        self._json({"blad": komunikat}, kod)

    # --- zabezpieczenia
    def _host_ok(self) -> bool:
        # chroni przed „DNS rebinding”: obca strona nie podszyje się pod 127.0.0.1
        return self.headers.get("Host", "") in self.server.dozwolone_hosty

    def _origin_ok(self) -> bool:
        origin = self.headers.get("Origin", "")
        return any(origin == f"http://{h}" for h in self.server.dozwolone_hosty)

    def _parametry(self) -> dict:
        zapytanie = urllib.parse.urlsplit(self.path).query
        return {k: v[0] for k, v in urllib.parse.parse_qs(zapytanie).items()}

    # --- GET
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self._host_ok():
            return self._blad(403, "zły host")
        sciezka = urllib.parse.urlsplit(self.path).path
        p = self._parametry()
        if sciezka.startswith("/api/"):
            self.server.ostatni_znak = time.time()  # każde zapytanie okna = znak życia
        try:
            if sciezka == "/api/ping":
                return self._json({"app": NAZWA_APLIKACJI, "vault": self.server.vault.name})
            if sciezka == "/api/drzewo":
                if p.get("odswiez"):
                    self.server.indeks.odswiez()
                pliki = [f for f in self.server.indeks.pliki() if f.lower().endswith(".md")]
                return self._json({"vault": self.server.vault.name, "pliki": pliki})
            if sciezka == "/api/plik":
                md = rozwiaz_md(self.server.vault, p.get("sciezka", ""))
                if not md.is_file():
                    return self._blad(404, "nie ma takiego pliku")
                surowe = md.read_bytes()
                tekst = surowe.decode("utf-8-sig", errors="replace")
                dane = {"tekst": tekst, "mtime": md.stat().st_mtime, "nazwa": md.stem, "katalog": str(md.parent)}
                dane.update(opis_sciezki(self.server.vault, md))
                return self._json(dane)
            if sciezka == "/api/stan":
                md = rozwiaz_md(self.server.vault, p.get("sciezka", ""))
                dp = plik_dopowiedzen(md)
                return self._json({
                    "mtime": md.stat().st_mtime if md.is_file() else None,
                    "mtimeDopowiedzen": dp.stat().st_mtime if dp.is_file() else None,
                })
            if sciezka == "/api/dopowiedzenia":
                md = rozwiaz_md(self.server.vault, p.get("sciezka", ""))
                dp = plik_dopowiedzen(md)
                if not dp.is_file():
                    return self._json({"wersja": 1, "dopowiedzenia": [], "mtime": None})
                dane = json.loads(dp.read_text(encoding="utf-8"))
                dane["mtime"] = dp.stat().st_mtime
                return self._json(dane)
            if sciezka == "/api/zasob":
                obok = None
                if p.get("obok"):
                    obok = rozwiaz_md(self.server.vault, p["obok"])
                plik = znajdz_zasob(self.server.vault, self.server.indeks, p.get("nazwa", ""), obok)
                typ = mimetypes.guess_type(plik.name)[0] or "application/octet-stream"
                naglowki = {"Content-Security-Policy": "script-src 'none'"} if plik.suffix.lower() == ".svg" else None
                return self._wyslij(200, plik.read_bytes(), typ, naglowki)
            return self._plik_statyczny(sciezka)
        except BladSciezki as e:
            return self._blad(400, str(e))
        except FileNotFoundError:
            return self._blad(404, "nie znaleziono")
        except (OSError, ValueError) as e:
            return self._blad(500, f"błąd: {e}")

    def _plik_statyczny(self, sciezka: str):
        if sciezka in ("", "/"):
            sciezka = "/index.html"
        p = (WEB / urllib.parse.unquote(sciezka).lstrip("/")).resolve()
        if not wewnatrz(p, WEB) or not p.is_file():
            return self._blad(404, "nie znaleziono")
        typ = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        if typ.startswith("text/") or typ in ("application/javascript", "text/javascript"):
            typ += "; charset=utf-8"
        naglowki = {}
        if p.name == "index.html":
            naglowki["Content-Security-Policy"] = (
                "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                "script-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'"
            )
        return self._wyslij(200, p.read_bytes(), typ, naglowki)

    # --- POST
    def do_POST(self):
        if not self._host_ok() or not self._origin_ok():
            return self._blad(403, "zapis tylko z okna czytnika")
        sciezka = urllib.parse.urlsplit(self.path).path
        p = self._parametry()
        dlugosc = int(self.headers.get("Content-Length") or 0)
        if dlugosc > MAKS_DOPOWIEDZENIA:
            return self._blad(413, "za duże (limit 60 MB)")
        cialo = self.rfile.read(dlugosc) if dlugosc else b""
        try:
            if sciezka == "/api/dopowiedzenia":
                md = rozwiaz_md(self.server.vault, p.get("sciezka", ""))
                if not md.is_file():
                    return self._blad(404, "nie ma takiego pliku .md")
                dane = sprawdz_dopowiedzenia(json.loads(cialo.decode("utf-8")))
                dp = plik_dopowiedzen(md)
                oczekiwany = dane.pop("mtime", None)
                obecny = dp.stat().st_mtime if dp.is_file() else None
                if oczekiwany != obecny and not p.get("wymus"):
                    return self._json({"blad": "plik dopowiedzeń zmienił się w międzyczasie", "konflikt": True}, 409)
                if not dane["dopowiedzenia"]:
                    if dp.is_file():
                        dp.unlink()
                    return self._json({"ok": True, "mtime": None})
                dane["wersja"] = 1
                dane["plik"] = md.name
                zapisz_atomowo(dp, json.dumps(dane, ensure_ascii=False, indent=1).encode("utf-8"))
                return self._json({"ok": True, "mtime": dp.stat().st_mtime})
            if sciezka == "/api/zapisz-jako":
                dane = json.loads(cialo.decode("utf-8"))
                if not isinstance(dane, dict) or not isinstance(dane.get("tresc"), str):
                    raise ValueError("brak treści")
                md = rozwiaz_md(self.server.vault, str(dane.get("obok", "")))
                nazwa = Path(str(dane.get("nazwa") or md.stem + " (z dopowiedzeniami).md")).name
                wynik: dict = {}

                def okno_zapisu():
                    wynik["plik"] = wybierz_cel_zapisu(md.parent, nazwa)

                t = threading.Thread(target=okno_zapisu)
                t.start()
                t.join()
                if not wynik.get("plik"):
                    return self._json({"anulowano": True})
                cel = zapisz_jako(Path(wynik["plik"]), dane["tresc"], md)
                self.server.indeks.odswiez()
                opis = opis_sciezki(self.server.vault, cel)
                return self._json({"ok": True, "plik": opis["sciezka"], "wVaulcie": opis["wVaulcie"]})
            if sciezka == "/api/wybierz-plik":
                wynik: dict = {}

                def okno():
                    wynik["plik"] = wybierz_plik_okienkiem(self.server.vault)

                t = threading.Thread(target=okno)
                t.start()
                t.join()
                plik = wynik.get("plik")
                if not plik:
                    return self._json({"plik": None})
                md = Path(plik).resolve()
                return self._json({"plik": opis_sciezki(self.server.vault, md)["sciezka"]})
            return self._blad(404, "nie znaleziono")
        except BladSciezki as e:
            return self._blad(400, str(e))
        except (ValueError, UnicodeDecodeError) as e:
            return self._blad(400, f"zły format: {e}")
        except OSError as e:
            return self._blad(500, f"błąd zapisu: {e}")


def pilnuj_wygasania(serwer: Serwer) -> None:
    while True:
        time.sleep(10)
        if serwer.wygasanie and time.time() - serwer.ostatni_znak > WYGASANIE_S:
            serwer.shutdown()
            return


def uruchom_serwer(vault: Path, port: int, wygasanie: bool) -> None:
    serwer = Serwer(("127.0.0.1", port), vault, wygasanie)
    threading.Thread(target=pilnuj_wygasania, args=(serwer,), daemon=True).start()
    serwer.serve_forever()


# --------------------------------------------------------------------------- uruchamiacz

def serwer_dziala(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=1.5) as r:
            return json.loads(r.read()).get("app") == NAZWA_APLIKACJI
    except (OSError, ValueError):
        return False


def znajdz_przegladarke() -> str | None:
    kandydaci = []
    for zmienna in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        baza = os.environ.get(zmienna)
        if baza:
            kandydaci.append(Path(baza) / "Microsoft/Edge/Application/msedge.exe")
            kandydaci.append(Path(baza) / "Google/Chrome/Application/chrome.exe")
    for k in kandydaci:
        if k.is_file():
            return str(k)
    return shutil.which("msedge") or shutil.which("chrome")


def komunikat(tekst: str) -> None:
    try:
        import tkinter
        from tkinter import messagebox

        root = tkinter.Tk()
        root.withdraw()
        messagebox.showerror("Czytnik MD", tekst, parent=root)
        root.destroy()
    except Exception:
        print(tekst, file=sys.stderr)


def przygotuj_adres(argument_pliku: str | None, port: int) -> str | None:
    """Folder notatek (pierwsze uruchomienie: okno wyboru), serwer w tle, adres strony do otwarcia."""
    ustawienia = wczytaj_ustawienia()
    vault = ustawienia.get("vault")
    if not vault or not Path(vault).is_dir():
        vault = wybierz_folder_okienkiem()
        if not vault:
            if argument_pliku:
                vault = str(Path(argument_pliku).resolve().parent)
            else:
                return None
        ustawienia["vault"] = str(Path(vault).resolve())
        zapisz_ustawienia(ustawienia)
    vault_p = Path(ustawienia["vault"]).resolve()

    if not serwer_dziala(port):
        flagi = 0
        if os.name == "nt":
            flagi = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
        python = Path(sys.executable)
        if python.name.lower() == "python.exe" and (python.parent / "pythonw.exe").is_file():
            python = python.parent / "pythonw.exe"
        subprocess.Popen(
            [str(python), str(Path(__file__).resolve()), "--serwer", "--port", str(port)],
            creationflags=flagi, close_fds=True, cwd=str(FOLDER),
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for _ in range(50):
            time.sleep(0.1)
            if serwer_dziala(port):
                break
        else:
            komunikat("Nie udało się uruchomić serwera czytnika (port %d zajęty?)." % port)
            return None

    adres = f"http://127.0.0.1:{port}/"
    if argument_pliku:
        md = Path(argument_pliku).resolve()
        adres += "#p=" + urllib.parse.quote(opis_sciezki(vault_p, md)["sciezka"], safe="/")
    return adres


def otworz_okno(argument_pliku: str | None, port: int) -> int:
    """Okno w Edge/Chrome (tryb aplikacji). Własne okno z WebView2 daje CzytnikMD.exe."""
    adres = przygotuj_adres(argument_pliku, port)
    if not adres:
        return 1

    przegladarka = znajdz_przegladarke()
    if not przegladarka:
        import webbrowser

        webbrowser.open(adres)
        return 0
    subprocess.Popen([
        przegladarka, f"--app={adres}", f"--user-data-dir={PROFIL_PRZEGLADARKI}",
        "--no-first-run", "--no-default-browser-check", "--window-size=1500,950",
    ], close_fds=True)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Czytnik MD")
    parser.add_argument("plik", nargs="?", help="plik .md do otwarcia")
    parser.add_argument("--serwer", action="store_true", help="uruchom sam serwer")
    parser.add_argument("--vault", help="folder z notatkami (nadpisuje ustawienia)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("CZYTNIK_PORT", PORT_DOMYSLNY)))
    parser.add_argument("--bez-wygasania", action="store_true", help="serwer nie wyłącza się sam")
    parser.add_argument("--adres", action="store_true",
                        help="przygotuj serwer i wypisz adres strony zamiast otwierać przeglądarkę (dla CzytnikMD.exe)")
    a = parser.parse_args(argv)

    if a.serwer:
        vault = a.vault or wczytaj_ustawienia().get("vault")
        if not vault or not Path(vault).is_dir():
            print("Brak folderu z notatkami: podaj --vault albo uruchom czytnik bez --serwer.", file=sys.stderr)
            return 1
        uruchom_serwer(Path(vault).resolve(), a.port, wygasanie=not a.bez_wygasania)
        return 0
    if a.adres:
        adres = przygotuj_adres(a.plik, a.port)
        if not adres:
            return 1
        print(adres, flush=True)
        return 0
    return otworz_okno(a.plik, a.port)


if __name__ == "__main__":
    sys.exit(main())
