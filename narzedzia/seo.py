"""SEO strony czytnikmd.budujemyai.pl: dane strukturalne (JSON-LD) w strona/index.html i mapa strony.

- FAQPage powstaje z widocznych pytań w sekcji „Pytania” (<details><summary>…), słowo w słowo, bo Google
  wymaga zgodności schematu z treścią strony;
- SoftwareApplication bierze wersję z pliku WERSJA;
- Person i Organization mają te same @id co na danielbaranowski.pl (jeden zestaw faktów);
- sitemap.xml: strony z listy STRONY, lastmod = data ostatniego commita pliku (albo dziś, gdy plik ma
  niezatwierdzone zmiany).

Uruchamiaj przed commitem przy każdej zmianie strony albo wersji: python narzedzia/seo.py
Pilnuje tego test testy/test_strona.py. Copyright 2026 Daniel Baranowski, BudujemyAI. Licencja Apache 2.0.
"""

from __future__ import annotations

import datetime
import html
import json
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STRONA = REPO / "strona"
DOMENA = "https://czytnikmd.budujemyai.pl"
REPOZYTORIUM = "https://github.com/baranowskiconsulting/czytnik.md_budujemyai"
STRONY = [("/", "index.html"), ("/regulamin", "regulamin.html"), ("/polityka-prywatnosci", "polityka-prywatnosci.html")]
ZNACZNIK = re.compile(r"(<!-- seo:jsonld[^>]*-->\n)(.*?)(<!-- /seo:jsonld -->)", re.S)

DANIEL = {
    "@type": "Person",
    "@id": "https://danielbaranowski.pl/#daniel",
    "name": "Daniel Baranowski",
    "url": "https://danielbaranowski.pl/",
    "jobTitle": "Twórca projektu BudujemyAI, konsultant wdrożeń AI",
    "worksFor": {"@id": "https://budujemyai.pl/#organizacja"},
    "sameAs": [
        "https://www.youtube.com/@budujemyai",
        "https://www.instagram.com/budujemyai",
        "https://www.linkedin.com/in/budujemyai/",
        "https://www.facebook.com/budujemyai",
        "https://www.tiktok.com/@budujemyai",
        "https://x.com/budujemyai",
    ],
}
BUDUJEMYAI = {
    "@type": "Organization",
    "@id": "https://budujemyai.pl/#organizacja",
    "name": "BudujemyAI",
    "url": "https://budujemyai.pl",
    "founder": {"@id": "https://danielbaranowski.pl/#daniel"},
}
FUNKCJE = [
    "Czytelne pliki .md i notatki z Obsidiana: ramki, tabele, listy zadań, linki [[...]] i obrazki",
    "Autoprzewijanie jak w prompterze: Spacja, 20 poziomów tempa, zmiana tempa bez zatrzymywania",
    "Dopowiedzenia między akapitami, także z obrazkami, zapisywane obok pliku bez zmiany pliku .md",
    "Poprawka tekstu akapitu na miejscu (dwuklik), z kopią poprzedniej wersji i cofaniem",
    "Okno niewidoczne w nagraniu ekranu (Windows)",
    "Karty, ulubione z folderami i wyszukiwarka plików",
    "Zapis jako nowy plik .md z dopowiedzeniami albo PDF",
    "Działa bez internetu, na komputerze i na telefonie z Androidem",
]


def tekst(fragment: str) -> str:
    """HTML → zwykły tekst (bez znaczników, z rozwiniętymi encjami, pojedyncze spacje)."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", fragment))).strip()


def pytania(strona: str) -> list[tuple[str, str]]:
    """Widoczne pytania i odpowiedzi z sekcji „Pytania” (id="pytania")."""
    sekcja = re.search(r'<section id="pytania">(.*?)</section>', strona, re.S)
    if not sekcja:
        raise ValueError("brak sekcji id=\"pytania\" w index.html")
    return [(tekst(p), tekst(o)) for p, o in
            re.findall(r"<details><summary>(.*?)</summary>(.*?)</details>", sekcja.group(1), re.S)]


def opis(strona: str) -> str:
    return html.unescape(re.search(r'<meta name="description" content="([^"]*)"', strona).group(1))


def jsonld(strona: str, wersja: str) -> dict:
    return {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "SoftwareApplication",
                "@id": DOMENA + "/#aplikacja",
                "name": "Czytnik MD",
                "alternateName": "Czytnik MD BudujemyAI",
                "url": DOMENA + "/",
                "description": opis(strona),
                "applicationCategory": "UtilitiesApplication",
                "applicationSubCategory": "Czytnik plików Markdown i prompter",
                "operatingSystem": "Windows 10, Windows 11, Android",
                "softwareRequirements": "Windows: Python 3.10+ i Microsoft Edge WebView2; Android: Google Chrome",
                "softwareVersion": wersja,
                "inLanguage": "pl",
                "isAccessibleForFree": True,
                "offers": {"@type": "Offer", "price": "0", "priceCurrency": "PLN"},
                "license": "https://www.apache.org/licenses/LICENSE-2.0",
                "screenshot": DOMENA + "/img/czytnik-ciemny.png",
                "image": DOMENA + "/img/og-czytnik.png",
                "featureList": FUNKCJE,
                "sameAs": [REPOZYTORIUM],
                "author": {"@id": DANIEL["@id"]},
                "publisher": {"@id": BUDUJEMYAI["@id"]},
            },
            {
                "@type": "WebSite",
                "@id": DOMENA + "/#strona",
                "url": DOMENA + "/",
                "name": "Czytnik MD",
                "inLanguage": "pl-PL",
                "about": {"@id": DOMENA + "/#aplikacja"},
                "publisher": {"@id": BUDUJEMYAI["@id"]},
            },
            {
                "@type": "FAQPage",
                "@id": DOMENA + "/#pytania",
                "url": DOMENA + "/",
                "inLanguage": "pl-PL",
                "mainEntity": [{"@type": "Question", "name": p, "acceptedAnswer": {"@type": "Answer", "text": o}}
                               for p, o in pytania(strona)],
            },
            DANIEL,
            BUDUJEMYAI,
        ],
    }


def blok(dane: dict) -> str:
    # „</” w JSON-ie zamknęłoby znacznik <script>, więc zapisujemy je jako „<\/”
    return ('<script type="application/ld+json">\n' + json.dumps(dane, ensure_ascii=False, indent=1).replace("</", "<\\/")
            + "\n</script>\n")


def wstaw(strona: str, wersja: str) -> str:
    if not ZNACZNIK.search(strona):
        raise ValueError("brak znaczników <!-- seo:jsonld --> … <!-- /seo:jsonld --> w <head>")
    return ZNACZNIK.sub(lambda m: m.group(1) + blok(jsonld(strona, wersja)) + m.group(3), strona, count=1)


def data_zmiany(plik: Path) -> str:
    wzgl = plik.relative_to(REPO).as_posix()
    zmieniony = subprocess.run(["git", "status", "--porcelain", "--", wzgl], cwd=REPO, capture_output=True, text=True).stdout.strip()
    if not zmieniony:
        data = subprocess.run(["git", "log", "-1", "--format=%cs", "--", wzgl], cwd=REPO, capture_output=True, text=True).stdout.strip()
        if data:
            return data
    return datetime.date.today().isoformat()


def mapa_strony() -> str:
    wpisy = "".join(f"  <url>\n    <loc>{DOMENA}{adres}</loc>\n    <lastmod>{data_zmiany(STRONA / plik)}</lastmod>\n  </url>\n"
                    for adres, plik in STRONY)
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + wpisy + "</urlset>\n"


def main() -> int:
    plik = STRONA / "index.html"
    stara = plik.read_bytes().decode("utf-8")
    nowa = wstaw(stara, (REPO / "WERSJA").read_text(encoding="utf-8").strip())
    if nowa != stara:
        plik.write_bytes(nowa.encode("utf-8"))
    (STRONA / "sitemap.xml").write_bytes(mapa_strony().encode("utf-8"))
    print(f"JSON-LD: {len(pytania(nowa))} pytań, wersja {(REPO / 'WERSJA').read_text(encoding='utf-8').strip()}"
          f"{' (zmieniony)' if nowa != stara else ' (bez zmian)'}; sitemap.xml: {len(STRONY)} adresy")
    return 0


if __name__ == "__main__":
    sys.exit(main())
