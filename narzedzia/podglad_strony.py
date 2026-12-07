"""Podgląd strony z folderu strona/ tak jak na Vercelu (czyste adresy /regulamin → regulamin.html,
nagłówki z vercel.json). Uruchomienie: python narzedzia/podglad_strony.py [port]"""

import json
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

STRONA = Path(__file__).resolve().parent.parent / "strona"
NAGLOWKI = json.loads((STRONA / "vercel.json").read_text(encoding="utf-8"))["headers"][0]["headers"]


class Obsluga(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        sciezka = super().translate_path(path)
        p = Path(sciezka)
        if not p.exists() and not p.suffix and p.with_suffix(".html").is_file():
            return str(p.with_suffix(".html"))
        return sciezka

    def end_headers(self):
        for n in NAGLOWKI:
            self.send_header(n["key"], n["value"])
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8800
    ThreadingHTTPServer(("127.0.0.1", port), partial(Obsluga, directory=str(STRONA))).serve_forever()
