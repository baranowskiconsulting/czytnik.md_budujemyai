"""Testy SEO strony (strona/): python -m unittest discover -s testy

Pilnują, żeby dane strukturalne zgadzały się z treścią strony i wersją, a robots.txt, sitemap.xml
i adresy kanoniczne wskazywały publiczną domenę (nie adres Vercela). Po zmianie strony: python narzedzia/seo.py
"""

import json
import re
import sys
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "narzedzia"))
import seo  # noqa: E402

STRONA = REPO / "strona"
DOMENA = "https://czytnikmd.budujemyai.pl"


@unittest.skipUnless((STRONA / "index.html").is_file(), "paczka ZIP nie zawiera strony (strona/ jest export-ignore)")
class TestStrony(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (STRONA / "index.html").read_text(encoding="utf-8")
        bloki = re.findall(r'<script type="application/ld\+json">(.*?)</script>', cls.html, re.S)
        cls.bloki = bloki
        cls.dane = json.loads(bloki[0].replace("<\\/", "</")) if bloki else None

    def test_jeden_poprawny_blok_jsonld(self):
        self.assertEqual(len(self.bloki), 1)
        typy = [x["@type"] for x in self.dane["@graph"]]
        for t in ("SoftwareApplication", "WebSite", "FAQPage", "Person", "Organization"):
            self.assertIn(t, typy)

    def test_jsonld_aktualny(self):
        """Blok w index.html = to, co zbudowałby seo.py (FAQ jak na stronie, wersja z WERSJA)."""
        wersja = (REPO / "WERSJA").read_text(encoding="utf-8").strip()
        self.assertEqual(self.dane, seo.jsonld(self.html, wersja), "uruchom: python narzedzia/seo.py")
        aplikacja = next(x for x in self.dane["@graph"] if x["@type"] == "SoftwareApplication")
        self.assertEqual(aplikacja["softwareVersion"], wersja)
        faq = next(x for x in self.dane["@graph"] if x["@type"] == "FAQPage")
        self.assertEqual(len(faq["mainEntity"]), len(seo.pytania(self.html)))
        self.assertGreaterEqual(len(faq["mainEntity"]), 15)

    def test_meta(self):
        tytul = re.search(r"<title>(.*?)</title>", self.html).group(1)
        opis = seo.opis(self.html)
        self.assertLessEqual(len(tytul), 60)
        self.assertTrue(120 <= len(opis) <= 160, len(opis))
        self.assertNotEqual(tytul, opis)
        self.assertEqual(self.html.count("<h1"), 1)
        self.assertIn(f'<link rel="canonical" href="{DOMENA}/">', self.html)
        self.assertIn(f'content="{DOMENA}/img/og-czytnik.png"', self.html)
        self.assertTrue((STRONA / "img" / "og-czytnik.png").is_file())

    def test_robots_i_mapa_na_domenie(self):
        robots = (STRONA / "robots.txt").read_text(encoding="utf-8")
        self.assertIn(f"Sitemap: {DOMENA}/sitemap.xml", robots)
        self.assertNotIn("Disallow", robots)  # nic nie blokujemy: /app i /pobierz mają noindex w nagłówku, który Google musi zobaczyć
        mapa = (STRONA / "sitemap.xml").read_text(encoding="utf-8")
        adresy = re.findall(r"<loc>(.*?)</loc>", mapa)
        self.assertEqual(adresy, [DOMENA + a for a, _ in seo.STRONY])
        for adres, plik in seo.STRONY:
            kanoniczny = re.search(r'<link rel="canonical" href="([^"]+)">', (STRONA / plik).read_text(encoding="utf-8")).group(1)
            self.assertEqual(kanoniczny.rstrip("/"), (DOMENA + adres).rstrip("/"))

    def test_vercel(self):
        v = json.loads((STRONA / "vercel.json").read_text(encoding="utf-8"))
        przekierowanie = v["redirects"][0]
        self.assertEqual(przekierowanie["has"][0]["value"], "czytnikmd-budujemyai.vercel.app")
        self.assertTrue(przekierowanie["destination"].startswith(DOMENA))
        noindex = {r["source"] for r in v["headers"] if any(h["key"] == "X-Robots-Tag" for h in r["headers"])}
        self.assertTrue({"/app(/.*)?", "/pobierz/(.*)"} <= noindex)


if __name__ == "__main__":
    unittest.main()
