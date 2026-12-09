"""Testy serwera czytnika: python -m unittest discover -s testy"""

import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import czytnik  # noqa: E402

PORT = 8798


class TestSerwera(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        baza = Path(cls.tmp.name)
        cls.vault = baza / "vault"
        (cls.vault / "Notatki").mkdir(parents=True)
        (cls.vault / ".obsidian").mkdir()
        (cls.vault / ".obsidian" / "ukryty.md").write_text("x", encoding="utf-8")
        (cls.vault / "Notatki" / "Scenariusz ółż.md").write_text("# Tytuł\n\nAkapit.\n", encoding="utf-8")
        (cls.vault / "Notatki" / "obraz.png").write_bytes(b"\x89PNG\r\n\x1a\nobok")
        (cls.vault / "Grafiki").mkdir()
        (cls.vault / "Grafiki" / "daleki.webp").write_bytes(b"RIFFdaleki")
        cls.poza = baza / "poza"
        cls.poza.mkdir()
        (cls.poza / "zewn.md").write_text("zewnętrzny", encoding="utf-8")
        (cls.poza / "tajne.txt").write_text("sekret", encoding="utf-8")
        cls.serwer = czytnik.Serwer(("127.0.0.1", PORT), cls.vault.resolve(), wygasanie=False)
        cls.watek = threading.Thread(target=cls.serwer.serve_forever, daemon=True)
        cls.watek.start()

    @classmethod
    def tearDownClass(cls):
        cls.serwer.shutdown()
        cls.serwer.server_close()
        cls.tmp.cleanup()

    def zapytaj(self, sciezka, dane=None, origin=True, host=None):
        url = f"http://127.0.0.1:{PORT}{sciezka}"
        naglowki = {}
        if origin:
            naglowki["Origin"] = f"http://127.0.0.1:{PORT}"
        if host:
            naglowki["Host"] = host
        cialo = json.dumps(dane).encode() if dane is not None else None
        req = urllib.request.Request(url, data=cialo, headers=naglowki, method="POST" if cialo else "GET")
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def q(self, tekst):
        return urllib.parse.quote(tekst)

    def test_drzewo_bez_ukrytych(self):
        kod, cialo = self.zapytaj("/api/drzewo")
        pliki = json.loads(cialo)["pliki"]
        self.assertEqual(kod, 200)
        self.assertIn("Notatki/Scenariusz ółż.md", pliki)
        self.assertFalse(any(".obsidian" in p for p in pliki))
        self.assertFalse(any(p.endswith(".png") for p in pliki))

    def test_odczyt_pliku_w_vaulcie(self):
        kod, cialo = self.zapytaj("/api/plik?sciezka=" + self.q("Notatki/Scenariusz ółż.md"))
        dane = json.loads(cialo)
        self.assertEqual(kod, 200)
        self.assertIn("Akapit.", dane["tekst"])
        self.assertTrue(dane["wVaulcie"])
        self.assertEqual(dane["czesci"], ["Notatki", "Scenariusz ółż.md"])

    def test_wyjscie_poza_vault_wzgledne(self):
        kod, _ = self.zapytaj("/api/plik?sciezka=" + self.q("../poza/zewn.md"))
        self.assertEqual(kod, 400)

    def test_tylko_pliki_md(self):
        kod, _ = self.zapytaj("/api/plik?sciezka=" + self.q(str(self.poza / "tajne.txt")))
        self.assertEqual(kod, 400)

    def test_plik_spoza_vaulta_bezwzgledny(self):
        kod, cialo = self.zapytaj("/api/plik?sciezka=" + self.q(str(self.poza / "zewn.md")))
        self.assertEqual(kod, 200)
        self.assertFalse(json.loads(cialo)["wVaulcie"])

    def test_zly_host_odrzucony(self):
        kod, _ = self.zapytaj("/api/drzewo", host="zly.example.com")
        self.assertEqual(kod, 403)

    def test_zasob_obok_i_po_nazwie(self):
        obok = self.q("Notatki/Scenariusz ółż.md")
        kod, cialo = self.zapytaj(f"/api/zasob?nazwa=obraz.png&obok={obok}")
        self.assertEqual((kod, cialo[-4:]), (200, b"obok"))
        kod, cialo = self.zapytaj(f"/api/zasob?nazwa=daleki.webp&obok={obok}")
        self.assertEqual((kod, cialo), (200, b"RIFFdaleki"))
        kod, _ = self.zapytaj(f"/api/zasob?nazwa={self.q('../poza/tajne.txt')}&obok={obok}")
        self.assertEqual(kod, 400)
        kod, _ = self.zapytaj(f"/api/zasob?nazwa={self.q('../../poza/x.png')}&obok={obok}")
        self.assertEqual(kod, 404)

    def test_dopowiedzenia_zapis_odczyt_konflikt_usuniecie(self):
        sc = "/api/dopowiedzenia?sciezka=" + self.q("Notatki/Scenariusz ółż.md")
        kod, cialo = self.zapytaj(sc)
        self.assertEqual(json.loads(cialo)["dopowiedzenia"], [])
        wpis = {"id": "a1", "tekst": "Moje dopowiedzenie", "po": {"indeks": 0, "skrot": "Tytuł"}}
        kod, cialo = self.zapytaj(sc, {"dopowiedzenia": [wpis], "mtime": None})
        self.assertEqual(kod, 200, cialo)
        mtime = json.loads(cialo)["mtime"]
        plik = self.vault / "Notatki" / "Scenariusz ółż.dopowiedzenia.json"
        self.assertTrue(plik.is_file())
        self.assertEqual((self.vault / "Notatki" / "Scenariusz ółż.md").read_text(encoding="utf-8"), "# Tytuł\n\nAkapit.\n")
        # zapis ze starym mtime = konflikt
        kod, _ = self.zapytaj(sc, {"dopowiedzenia": [wpis], "mtime": None})
        self.assertEqual(kod, 409)
        kod, cialo = self.zapytaj(sc)
        dane = json.loads(cialo)
        self.assertEqual(dane["dopowiedzenia"][0]["tekst"], "Moje dopowiedzenie")
        self.assertEqual(dane["mtime"], mtime)
        # pusta lista usuwa plik
        kod, _ = self.zapytaj(sc, {"dopowiedzenia": [], "mtime": mtime})
        self.assertEqual(kod, 200)
        self.assertFalse(plik.exists())

    def test_zapis_wymaga_origin(self):
        sc = "/api/dopowiedzenia?sciezka=" + self.q("Notatki/Scenariusz ółż.md")
        kod, _ = self.zapytaj(sc, {"dopowiedzenia": [], "mtime": None}, origin=False)
        self.assertEqual(kod, 403)

    def test_zly_format_dopowiedzen(self):
        sc = "/api/dopowiedzenia?sciezka=" + self.q("Notatki/Scenariusz ółż.md")
        kod, _ = self.zapytaj(sc, {"dopowiedzenia": [{"id": 1}], "mtime": None})
        self.assertEqual(kod, 400)

    def test_zapisz_jako(self):
        from unittest import mock

        zrodlo = self.vault / "Notatki" / "Scenariusz ółż.md"
        przed = zrodlo.read_bytes()
        dane = {"nazwa": "Kopia.md", "tresc": "# Tytuł\n\n> [!dopowiedzenie] Dopowiedzenie\n> nowe\n", "obok": "Notatki/Scenariusz ółż.md"}
        cel = self.vault / "Notatki" / "Kopia z notatkami"
        with mock.patch.object(czytnik, "wybierz_cel_zapisu", return_value=str(cel)) as okno:
            kod, cialo = self.zapytaj("/api/zapisz-jako", dane)
            self.assertEqual(kod, 200, cialo)
            self.assertEqual(okno.call_args[0], (zrodlo.resolve().parent, "Kopia.md"))
        odp = json.loads(cialo)
        self.assertEqual(odp["plik"], "Notatki/Kopia z notatkami.md")  # końcówka .md dopisana
        self.assertTrue(odp["wVaulcie"])
        self.assertEqual((self.vault / "Notatki" / "Kopia z notatkami.md").read_text(encoding="utf-8"), dane["tresc"])
        self.assertEqual(zrodlo.read_bytes(), przed)
        # nie nadpisze źródła (dopowiedzeń też nie: cel zawsze kończy się na .md)
        with mock.patch.object(czytnik, "wybierz_cel_zapisu", return_value=str(zrodlo)):
            kod, _ = self.zapytaj("/api/zapisz-jako", dane)
            self.assertEqual(kod, 400)
        self.assertEqual(zrodlo.read_bytes(), przed)
        # anulowane okno
        with mock.patch.object(czytnik, "wybierz_cel_zapisu", return_value=None):
            kod, cialo = self.zapytaj("/api/zapisz-jako", dane)
            self.assertEqual(json.loads(cialo), {"anulowano": True})
        # bez Origin czytnika — odmowa, okno się nie otwiera
        with mock.patch.object(czytnik, "wybierz_cel_zapisu") as okno:
            kod, _ = self.zapytaj("/api/zapisz-jako", dane, origin=False)
            self.assertEqual(kod, 403)
            okno.assert_not_called()

    def test_statyczne_bez_wyjscia(self):
        kod, cialo = self.zapytaj("/")
        self.assertEqual(kod, 200)
        kod, _ = self.zapytaj("/..%2f..%2fczytnik.py")
        self.assertEqual(kod, 404)


class TestAdresu(unittest.TestCase):
    """--adres (dla CzytnikMD.exe): adres strony z plikiem w vaulcie i spoza niego, bez otwierania przeglądarki."""

    def test_adres(self):
        from unittest import mock

        with tempfile.TemporaryDirectory() as tmp:
            vault = Path(tmp) / "vault"
            (vault / "Folder").mkdir(parents=True)
            plik = vault / "Folder" / "Scenariusz ółż.md"
            plik.write_text("x", encoding="utf-8")
            poza = Path(tmp) / "poza.md"
            poza.write_text("x", encoding="utf-8")
            with mock.patch.object(czytnik, "wczytaj_ustawienia", return_value={"vault": str(vault)}), \
                 mock.patch.object(czytnik, "serwer_dziala", return_value=True):
                self.assertEqual(czytnik.przygotuj_adres(None, 8797), "http://127.0.0.1:8797/")
                self.assertEqual(czytnik.przygotuj_adres(str(plik), 8797),
                                 "http://127.0.0.1:8797/#p=Folder/Scenariusz%20%C3%B3%C5%82%C5%BC.md")
                self.assertIn("poza.md", czytnik.przygotuj_adres(str(poza), 8797))


if __name__ == "__main__":
    unittest.main()
