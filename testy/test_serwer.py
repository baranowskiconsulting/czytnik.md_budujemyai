"""Testy serwera czytnika: python -m unittest discover -s testy"""

import json
import socket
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

def wolny_port() -> int:
    """Wolny port na tym komputerze: testy nie mogą trafić na port czytnika (8797) ani innych programów."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


PORT = wolny_port()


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

    def test_ulubione(self):
        from unittest import mock

        plik = Path(self.tmp.name) / "ulubione-test.json"
        zewn = self.poza / "zewn.md"
        with mock.patch.object(czytnik, "PLIK_ULUBIONYCH", plik):
            kod, cialo = self.zapytaj("/api/ulubione")
            self.assertEqual(json.loads(cialo), {"wersja": 1, "elementy": []})
            dane = {"elementy": [
                {"typ": "folder", "id": "f1", "nazwa": " Nagrania ", "elementy": [{"typ": "plik", "sciezka": "Notatki/Scenariusz ółż.md"}]},
                {"typ": "plik", "sciezka": str(zewn)},
            ]}
            kod, _ = self.zapytaj("/api/ulubione", dane, origin=False)
            self.assertEqual(kod, 403)
            self.assertFalse(plik.exists())
            kod, cialo = self.zapytaj("/api/ulubione", dane)
            self.assertEqual(kod, 200, cialo)
            zapis = json.loads(plik.read_text(encoding="utf-8"))
            self.assertEqual(Path(zapis["elementy"][0]["elementy"][0]["sciezka"]),
                             (self.vault / "Notatki" / "Scenariusz ółż.md").resolve())  # względna → pełna
            self.assertEqual(zapis["elementy"][0]["nazwa"], "Nagrania")
            kod, cialo = self.zapytaj("/api/ulubione")
            el = json.loads(cialo)["elementy"]
            self.assertEqual(el[0]["elementy"][0], {"typ": "plik", "sciezka": "Notatki/Scenariusz ółż.md", "nazwa": "Scenariusz ółż", "istnieje": True})
            self.assertEqual((el[1]["nazwa"], el[1]["istnieje"]), ("zewn", True))
            # plik usunięty z dysku zostaje na liście jako nieistniejący
            zapasowy = zewn.read_bytes()
            zewn.unlink()
            try:
                el = json.loads(self.zapytaj("/api/ulubione")[1])["elementy"]
                self.assertFalse(el[1]["istnieje"])
            finally:
                zewn.write_bytes(zapasowy)
            # zły format i plik, który nie jest .md
            for zly in ({"elementy": [{"typ": "folder", "id": "x", "nazwa": "a", "elementy": [{"typ": "folder"}]}]},
                        {"elementy": [{"typ": "plik", "sciezka": str(self.poza / "tajne.txt")}]}):
                kod, _ = self.zapytaj("/api/ulubione", zly)
                self.assertEqual(kod, 400)
            self.assertEqual(len(json.loads(plik.read_text(encoding="utf-8"))["elementy"]), 2)

    def test_poprawka_akapitu(self):
        """Zapis poprawki: tylko po Origin, kontrola konfliktu, kopia poprzedniej wersji, BOM i CRLF zachowane."""
        from unittest import mock

        md = self.vault / "Notatki" / "Edycja.md"
        md.write_bytes(b"\xef\xbb\xbf---\r\ntitle: x\r\n---\r\n# T\r\n\r\nAkapit stary.\r\n")
        sciezka = "/api/plik?sciezka=" + self.q("Notatki/Edycja.md")
        with tempfile.TemporaryDirectory() as kopie, mock.patch.object(czytnik, "KOPIE", Path(kopie)), \
                mock.patch.object(czytnik, "ILE_KOPII", 3):
            dane = json.loads(self.zapytaj(sciezka)[1])
            self.assertTrue(dane["tekst"].startswith("---\r\n"))  # BOM nie trafia do okna
            nowy = dane["tekst"].replace("stary", "nowy")
            kod, cialo = self.zapytaj(sciezka, {"tekst": nowy, "mtime": dane["mtime"]}, origin=False)
            self.assertEqual(kod, 403)
            kod, cialo = self.zapytaj(sciezka, {"tekst": nowy, "mtime": dane["mtime"]})
            self.assertEqual(kod, 200)
            self.assertEqual(md.read_bytes(), b"\xef\xbb\xbf---\r\ntitle: x\r\n---\r\n# T\r\n\r\nAkapit nowy.\r\n")
            kopia = list(Path(kopie).glob("Edycja.*.md"))
            self.assertEqual(len(kopia), 1)
            self.assertIn(b"Akapit stary.", kopia[0].read_bytes())
            # stary mtime = plik zmienił się w międzyczasie: nic nie zapisujemy
            kod, cialo = self.zapytaj(sciezka, {"tekst": "zły zapis", "mtime": dane["mtime"]})
            self.assertEqual((kod, json.loads(cialo)["konflikt"]), (409, True))
            self.assertIn(b"Akapit nowy.", md.read_bytes())
            # rotacja kopii: najwyżej ILE_KOPII na plik
            for i in range(4):
                mtime = json.loads(self.zapytaj(sciezka)[1])["mtime"]
                self.assertEqual(self.zapytaj(sciezka, {"tekst": f"wersja {i}\r\n", "mtime": mtime})[0], 200)
            self.assertEqual(len(list(Path(kopie).glob("Edycja.*.md"))), 3)
            self.assertEqual(md.read_bytes(), b"\xef\xbb\xbfwersja 3\r\n")
            # tylko istniejące pliki .md
            kod, _ = self.zapytaj("/api/plik?sciezka=" + self.q("Notatki/obraz.png"), {"tekst": "x", "mtime": 0})
            self.assertEqual(kod, 400)
            kod, _ = self.zapytaj("/api/plik?sciezka=" + self.q("Notatki/Nie ma.md"), {"tekst": "x", "mtime": 0})
            self.assertEqual(kod, 404)
            kod, _ = self.zapytaj("/api/plik?sciezka=" + self.q("../poza/zewn.md"), {"tekst": "x", "mtime": 0})
            self.assertEqual(kod, 400)
        md.unlink()

    def test_kod_i_zakonczenie(self):
        kod, cialo = self.zapytaj("/api/ping")
        self.assertEqual(json.loads(cialo)["kod"], czytnik.KOD)
        kod, _ = self.zapytaj("/api/zakoncz", {}, origin=False)
        self.assertEqual(kod, 403)  # obca strona nie wyłączy serwera

    def test_wymiana_starego_serwera(self):
        """Uruchamiacz wyłącza serwer z innym kodem (sprzed aktualizacji) i startuje nowy."""
        from unittest import mock

        port = wolny_port()
        stary = czytnik.Serwer(("127.0.0.1", port), None, wygasanie=False)
        watek = threading.Thread(target=stary.serve_forever, daemon=True)
        watek.start()
        with mock.patch.object(czytnik, "KOD", "inny-kod"):
            czytnik.zatrzymaj_serwer(port)
        watek.join(timeout=5)
        stary.server_close()
        self.assertFalse(watek.is_alive())
        self.assertFalse(czytnik.serwer_dziala(port))
        with mock.patch.object(czytnik, "stan_serwera", return_value={"app": "czytnik-md", "kod": "stary"}), \
             mock.patch.object(czytnik, "zatrzymaj_serwer") as zatrzymaj, \
             mock.patch.object(czytnik, "serwer_dziala", return_value=True), \
             mock.patch.object(czytnik.subprocess, "Popen") as popen, \
             mock.patch.object(czytnik, "wczytaj_ustawienia", return_value={}):
            self.assertEqual(czytnik.przygotuj_adres(None, port), f"http://127.0.0.1:{port}/")
            zatrzymaj.assert_called_once_with(port)
            popen.assert_called_once()

    def test_statyczne_bez_wyjscia(self):
        kod, cialo = self.zapytaj("/")
        self.assertEqual(kod, 200)
        kod, _ = self.zapytaj("/..%2f..%2fczytnik.py")
        self.assertEqual(kod, 404)


class TestBezFolderu(unittest.TestCase):
    """Czytnik bez folderu z notatkami: dowolne pliki .md z komputera; folder można wybrać później."""

    PORT = wolny_port()

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        baza = Path(cls.tmp.name)
        cls.pliki = baza / "dowolny folder"
        cls.pliki.mkdir()
        cls.md = cls.pliki / "Notatka ółż.md"
        cls.md.write_text("# Notatka\n\nAkapit.\n\n![[obraz.png]]\n", encoding="utf-8")
        (cls.pliki / "obraz.png").write_bytes(b"\x89PNG\r\n\x1a\nobok")
        cls.vault = baza / "vault"
        (cls.vault / "Folder").mkdir(parents=True)
        (cls.vault / "Folder" / "W vaulcie.md").write_text("x", encoding="utf-8")
        cls.serwer = czytnik.Serwer(("127.0.0.1", cls.PORT), None, wygasanie=False)
        threading.Thread(target=cls.serwer.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.serwer.shutdown()
        cls.serwer.server_close()
        cls.tmp.cleanup()

    def zapytaj(self, sciezka, dane=None, origin=True):
        naglowki = {"Origin": f"http://127.0.0.1:{self.PORT}"} if origin else {}
        cialo = json.dumps(dane).encode() if dane is not None else None
        req = urllib.request.Request(f"http://127.0.0.1:{self.PORT}{sciezka}", data=cialo, headers=naglowki,
                                     method="POST" if dane is not None else "GET")
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_1_bez_folderu(self):
        from unittest import mock

        kod, cialo = self.zapytaj("/api/drzewo")
        self.assertEqual((kod, json.loads(cialo)), (200, {"vault": "", "folder": False, "czeka": "", "pliki": []}))
        q = urllib.parse.quote(str(self.md))
        kod, cialo = self.zapytaj("/api/plik?sciezka=" + q)
        self.assertEqual(kod, 200)
        self.assertFalse(json.loads(cialo)["wVaulcie"])
        kod, _ = self.zapytaj("/api/plik?sciezka=" + urllib.parse.quote("Folder/W vaulcie.md"))
        self.assertEqual(kod, 400)  # ścieżka względna wymaga folderu
        kod, cialo = self.zapytaj("/api/zasob?nazwa=obraz.png&obok=" + q)
        self.assertEqual((kod, cialo), (200, b"\x89PNG\r\n\x1a\nobok"))
        kod, _ = self.zapytaj("/api/dopowiedzenia?sciezka=" + q, {"dopowiedzenia": [{"id": "d1", "tekst": "t"}], "mtime": None})
        self.assertEqual(kod, 200)
        self.assertTrue((self.pliki / "Notatka ółż.dopowiedzenia.json").is_file())
        # przygotuj_adres bez folderu: bez okna wyboru, od razu adres
        with mock.patch.object(czytnik, "wczytaj_ustawienia", return_value={}), \
             mock.patch.object(czytnik, "stan_serwera", return_value={"app": "czytnik-md", "kod": czytnik.KOD}), \
             mock.patch.object(czytnik, "wybierz_folder_okienkiem") as okno:
            self.assertEqual(czytnik.przygotuj_adres(None, 8797), "http://127.0.0.1:8797/")
            adres = czytnik.przygotuj_adres(str(self.md), 8797)
            self.assertIn("#p=", adres)
            self.assertIn("Notatka", urllib.parse.unquote(adres))
            okno.assert_not_called()

    def test_2_wybor_folderu(self):
        from unittest import mock

        with mock.patch.object(czytnik, "wybierz_folder_okienkiem") as okno:
            kod, _ = self.zapytaj("/api/wybierz-folder", {}, origin=False)
            self.assertEqual(kod, 403)
            okno.assert_not_called()
        zapisane = {}
        with mock.patch.object(czytnik, "wybierz_folder_okienkiem", return_value=None), \
             mock.patch.object(czytnik, "zapisz_ustawienia", side_effect=zapisane.update):
            kod, cialo = self.zapytaj("/api/wybierz-folder", {})
            self.assertEqual(json.loads(cialo), {"anulowano": True})
            self.assertEqual(zapisane, {})
        with mock.patch.object(czytnik, "wybierz_folder_okienkiem", return_value=str(self.vault)), \
             mock.patch.object(czytnik, "wczytaj_ustawienia", return_value={}), \
             mock.patch.object(czytnik, "zapisz_ustawienia", side_effect=zapisane.update):
            kod, cialo = self.zapytaj("/api/wybierz-folder", {})
            self.assertEqual((kod, json.loads(cialo)), (200, {"ok": True, "vault": "vault", "poprzedni": None}))
        self.assertEqual(Path(zapisane["vault"]), self.vault.resolve())
        kod, cialo = self.zapytaj("/api/drzewo")
        self.assertEqual(json.loads(cialo), {"vault": "vault", "folder": True, "czeka": "", "pliki": ["Folder/W vaulcie.md"]})
        kod, _ = self.zapytaj("/api/plik?sciezka=" + urllib.parse.quote("Folder/W vaulcie.md"))
        self.assertEqual(kod, 200)


class TestFolderPozniej(unittest.TestCase):
    """Po starcie komputera dysk z folderem (np. Dysk Google) pojawia się dopiero po chwili albo na chwilę znika."""

    PORT = wolny_port()
    zapytaj = TestBezFolderu.zapytaj

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.vault = Path(self.tmp.name).resolve() / "Mój vault"
        self.serwer = czytnik.Serwer(("127.0.0.1", self.PORT), None, wygasanie=False, zapisany=self.vault)
        threading.Thread(target=self.serwer.serve_forever, daemon=True).start()

    def tearDown(self):
        self.serwer.shutdown()
        self.serwer.server_close()
        self.tmp.cleanup()

    def podlacz_dysk(self):
        (self.vault / "Folder").mkdir(parents=True)
        (self.vault / "Folder" / "Plik.md").write_text("# Plik", encoding="utf-8")
        self.serwer._proba = 0  # bez czekania sekundy między próbami

    def test_folder_dolacza_sie_sam(self):
        kod, cialo = self.zapytaj("/api/drzewo")
        self.assertEqual((kod, json.loads(cialo)), (200, {"vault": "", "folder": False, "czeka": "Mój vault", "pliki": []}))
        for adres in ("/api/plik", "/api/stan", "/api/dopowiedzenia"):
            kod, cialo = self.zapytaj(adres + "?sciezka=Folder/Plik.md")
            self.assertEqual((kod, json.loads(cialo)["czeka"]), (503, "Mój vault"))
        kod, _ = self.zapytaj("/api/ulubione", {"elementy": [{"typ": "plik", "sciezka": "Folder/Plik.md"}]})
        self.assertEqual(kod, 503)  # nie zapisujemy ulubionych, dopóki nie znamy pełnej ścieżki
        self.podlacz_dysk()
        kod, cialo = self.zapytaj("/api/plik?sciezka=Folder/Plik.md")
        self.assertEqual((kod, json.loads(cialo)["sciezka"]), (200, "Folder/Plik.md"))
        kod, cialo = self.zapytaj("/api/drzewo")
        self.assertEqual(json.loads(cialo), {"vault": "Mój vault", "folder": True, "czeka": "", "pliki": ["Folder/Plik.md"]})

    def test_folder_znika_na_chwile(self):
        self.podlacz_dysk()
        self.assertEqual(self.zapytaj("/api/drzewo")[0], 200)
        schowany = self.vault.with_name("schowany")
        self.vault.rename(schowany)
        kod, cialo = self.zapytaj("/api/drzewo?odswiez=1")
        dane = json.loads(cialo)
        self.assertEqual((dane["czeka"], dane["pliki"]), ("Mój vault", ["Folder/Plik.md"]))  # lista nie znika
        kod, _ = self.zapytaj("/api/stan?sciezka=Folder/Plik.md")
        self.assertEqual(kod, 503)  # a nie „plik i dopowiedzenia skasowane”
        schowany.rename(self.vault)
        self.assertEqual(self.zapytaj("/api/stan?sciezka=Folder/Plik.md")[0], 200)

    def test_brak_dysku_to_nie_brak_pliku(self):
        wolna = next(l for l in "QWZYXVU" if not Path(l + ":\\").exists())
        kod, cialo = self.zapytaj("/api/plik?sciezka=" + urllib.parse.quote(wolna + ":\\Notatki\\a.md"))
        self.assertEqual((kod, json.loads(cialo)["czeka"]), (503, "dysk " + wolna + ":"))
        kod, _ = self.zapytaj("/api/plik?sciezka=" + urllib.parse.quote(str(Path(self.tmp.name) / "nie ma.md")))
        self.assertEqual(kod, 404)

    def test_wybor_innego_folderu_w_trakcie_czekania(self):
        from unittest import mock

        inny = Path(self.tmp.name).resolve() / "inny"
        inny.mkdir()
        with mock.patch.object(czytnik, "wybierz_folder_okienkiem", return_value=str(inny)), \
             mock.patch.object(czytnik, "wczytaj_ustawienia", return_value={}), \
             mock.patch.object(czytnik, "zapisz_ustawienia"):
            _, cialo = self.zapytaj("/api/wybierz-folder", {})
        self.assertEqual(json.loads(cialo), {"ok": True, "vault": "inny", "poprzedni": str(self.vault)})
        self.assertEqual(json.loads(self.zapytaj("/api/ping")[1])["czeka"], "")

    def test_nieoczekiwany_blad_daje_odpowiedz(self):
        from unittest import mock

        with mock.patch.object(czytnik, "opis_sciezki", side_effect=RuntimeError("bum")):
            self.podlacz_dysk()
            kod, cialo = self.zapytaj("/api/plik?sciezka=Folder/Plik.md")
        self.assertEqual(kod, 500)  # wcześniej: zerwane połączenie, w oknie „Failed to fetch”
        self.assertIn("serwer.log", json.loads(cialo)["blad"])


class TestWygasania(unittest.TestCase):
    """Serwer w tle wyłącza się bez okien, ale nie po uśpieniu laptopa."""

    PORT = wolny_port()

    def setUp(self):
        self.serwer = czytnik.Serwer(("127.0.0.1", self.PORT), None, wygasanie=True)
        self.t = self.serwer.ostatni_znak

    def tearDown(self):
        self.serwer.server_close()

    def kroki(self, od, do):
        return any([self.serwer.wygasl(self.t + i) for i in range(od, do + 1, 10)])

    def test_bez_okna_wygasa(self):
        self.assertFalse(self.kroki(10, 300))
        self.assertTrue(self.kroki(310, 310))

    def test_uspienie_to_nie_brak_okna(self):
        self.assertFalse(self.kroki(10, 100))
        noc = 8 * 3600
        self.assertFalse(self.kroki(noc, noc + 290))  # po wybudzeniu okno ma pełne 5 minut, żeby się odezwać
        self.assertTrue(self.kroki(noc + 310, noc + 310))  # a bez okna serwer dalej kończy pracę

    def test_cofniety_zegar(self):
        self.assertFalse(self.serwer.wygasl(self.t - 3600))
        self.assertFalse(self.serwer.wygasl(self.t - 3590))

    def test_jeden_serwer_na_porcie(self):
        with self.assertRaises(OSError):
            czytnik.Serwer(("127.0.0.1", self.PORT), None, wygasanie=False)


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
                 mock.patch.object(czytnik, "stan_serwera", return_value={"app": "czytnik-md", "kod": czytnik.KOD}):
                self.assertEqual(czytnik.przygotuj_adres(None, 8797), "http://127.0.0.1:8797/")
                self.assertEqual(czytnik.przygotuj_adres(str(plik), 8797),
                                 "http://127.0.0.1:8797/#p=Folder/Scenariusz%20%C3%B3%C5%82%C5%BC.md")
                self.assertIn("poza.md", czytnik.przygotuj_adres(str(poza), 8797))


if __name__ == "__main__":
    unittest.main()
