"""Buduje paczkę do pobrania ze strony: strona/pobierz/czytnik-md-<wersja>.zip + info.json.

Paczka powstaje z ostatniego commita (git archive HEAD), więc nie zawiera lokalnych plików
(ustawienia.json, .profil, CzytnikMD.exe, instalacja.log) ani folderu strona/ (export-ignore).
Uruchomienie z głównego folderu repo: python narzedzia/paczka.py
"""

import datetime
import hashlib
import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
CEL = REPO / "strona" / "pobierz"


def main() -> int:
    if subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=REPO,
                      capture_output=True, text=True).stdout.strip():
        print("Uwaga: są niezatwierdzone zmiany — paczka powstanie z ostatniego commita, bez nich.")
    wersja = (REPO / "WERSJA").read_text(encoding="utf-8").strip()
    nazwa = f"czytnik-md-{wersja}.zip"
    CEL.mkdir(parents=True, exist_ok=True)
    for stary in CEL.glob("czytnik-md-*.zip"):
        stary.unlink()
    zip_ = CEL / nazwa
    subprocess.run(["git", "archive", "--format=zip", "--prefix=Czytnik MD/", "-o", str(zip_), "HEAD"],
                   cwd=REPO, check=True)
    dane = zip_.read_bytes()
    commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=REPO,
                            capture_output=True, text=True, check=True).stdout.strip()
    info = {
        "plik": nazwa,
        "rozmiar": len(dane),
        "sha256": hashlib.sha256(dane).hexdigest(),
        "wersja": wersja,
        "commit": commit,
        "data": datetime.date.today().isoformat(),
    }
    (CEL / "info.json").write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(info, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
