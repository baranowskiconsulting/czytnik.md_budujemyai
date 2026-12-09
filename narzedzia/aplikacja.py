"""Buduje aplikację na telefon (instalowaną z Chrome) w strona/app/ z plików web/ i web/telefon/.

Ta sama strona czytnika co na komputerze; zamiast serwera w Pythonie pliki czyta telefon.js,
a sw.js (service worker) daje tryb offline i przekazuje zapytania api/... do telefon.js.
Wersja pamięci podręcznej = WERSJA + skrót treści plików, więc każda zmiana dociera do telefonów.
Folder strona/app/ jest generowany (nie ma go w gicie). Uruchomienie: python narzedzia/aplikacja.py
"""

import hashlib
import json
import shutil
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
WEB = REPO / "web"
CEL = REPO / "strona" / "app"
ADRES = "/app"  # adres aplikacji na czytnikmd.budujemyai.pl (zgodny z manifestem i vercel.json)

PLIKI = [
    "index.html", "czytnik.css", "czytnik.js", "motyw.js", "ikona.svg", "vendor/markdown-it.min.js",
    "telefon/telefon.js", "telefon/manifest.webmanifest",
    "telefon/ikona-192.png", "telefon/ikona-512.png", "telefon/ikona-maskowana-512.png",
]


def podmien(tekst: str, stare: str, nowe: str) -> str:
    if tekst.count(stare) != 1:
        raise SystemExit(f"index.html: nie znaleziono dokładnie raz: {stare!r}")
    return tekst.replace(stare, nowe)


def strona_aplikacji(html: str) -> str:
    html = podmien(html, '<meta charset="utf-8">',
                   f'<meta charset="utf-8">\n<base href="{ADRES}/">')
    html = podmien(html, '<link rel="icon" href="ikona.svg" type="image/svg+xml">',
                   '<link rel="icon" href="ikona.svg" type="image/svg+xml">\n'
                   '<link rel="manifest" href="telefon/manifest.webmanifest">\n'
                   '<meta name="theme-color" content="#181817">')
    html = podmien(html, '<script src="vendor/markdown-it.min.js"></script>\n<script src="czytnik.js"></script>',
                   '<script src="telefon/telefon.js"></script>')
    return html


def main() -> int:
    wersja = (REPO / "WERSJA").read_text(encoding="utf-8").strip()
    if CEL.exists():
        shutil.rmtree(CEL)
    skrot = hashlib.sha256()
    for wzgl in PLIKI:
        zrodlo = WEB / wzgl
        dane = zrodlo.read_bytes()
        if wzgl == "index.html":
            dane = strona_aplikacji(dane.decode("utf-8").replace("\r\n", "\n")).encode("utf-8")
        cel = CEL / wzgl
        cel.parent.mkdir(parents=True, exist_ok=True)
        cel.write_bytes(dane)
        skrot.update(wzgl.encode() + b"\0" + dane)
    pamiec = f"{wersja}-{skrot.hexdigest()[:10]}"
    lista = [""] + [p for p in PLIKI if p != "index.html"]  # "" = strona czytnika pod adresem /app
    sw = (WEB / "telefon" / "sw.js").read_text(encoding="utf-8")
    sw = podmien(sw, '"__WERSJA__"', json.dumps(pamiec))
    sw = podmien(sw, "__PLIKI__", json.dumps(lista, ensure_ascii=False))
    (CEL / "sw.js").write_text(sw, encoding="utf-8", newline="\n")
    print(f"Aplikacja na telefon: {CEL} (wersja {pamiec}, {len(PLIKI) + 1} plików)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
