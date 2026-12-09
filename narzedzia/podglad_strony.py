"""Podgląd strony z folderu strona/ tak jak na Vercelu: czyste adresy (/regulamin → regulamin.html,
/app → app/index.html bez ukośnika na końcu) i nagłówki z vercel.json dopasowane po „source”.
Uruchomienie: python narzedzia/podglad_strony.py [port]"""

import json
import re
import sys
import urllib.parse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

STRONA = Path(__file__).resolve().parent.parent / "strona"
REGULY = [(re.compile("^" + r["source"] + "$"), r["headers"])
          for r in json.loads((STRONA / "vercel.json").read_text(encoding="utf-8"))["headers"]]


class Obsluga(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".webmanifest": "application/manifest+json",
                      ".js": "text/javascript"}

    def send_head(self):
        sciezka = urllib.parse.urlsplit(self.path).path
        if sciezka != "/" and sciezka.endswith("/"):  # trailingSlash: false
            self.send_response(308)
            self.send_header("Location", sciezka.rstrip("/"))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        return super().send_head()

    def translate_path(self, path):
        sciezka = super().translate_path(path)
        p = Path(sciezka)
        if p.is_dir() and (p / "index.html").is_file():
            return str(p / "index.html")  # katalog bez ukośnika: od razu index.html (bez przekierowania)
        if not p.exists() and not p.suffix and p.with_suffix(".html").is_file():
            return str(p.with_suffix(".html"))
        return sciezka

    def end_headers(self):
        sciezka = urllib.parse.urlsplit(self.path).path
        for wzor, naglowki in REGULY:
            if wzor.match(sciezka):
                for n in naglowki:
                    self.send_header(n["key"], n["value"])
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8800
    ThreadingHTTPServer(("127.0.0.1", port), partial(Obsluga, directory=str(STRONA))).serve_forever()
