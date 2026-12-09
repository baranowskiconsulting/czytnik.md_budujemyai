"""Rysuje ikony czytnika (ten sam wzór co web/ikona.svg). Wymaga Pillow: pip install pillow.
- ikona.ico — okno i skrót na Windows,
- web/telefon/ikona-192.png, ikona-512.png, ikona-maskowana-512.png — aplikacja na telefon.
Uruchomienie: python narzedzia/ikona.py"""

from pathlib import Path

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parent.parent
S = 1024  # rysujemy duży obraz i zmniejszamy (gładkie krawędzie)
TLO = (31, 31, 30, 255)


def rysuj(maskowana: bool) -> Image.Image:
    """maskowana: pełne tło, a znak w środkowych 80% (strefa bezpieczna ikon Androida)."""
    img = Image.new("RGBA", (S, S), TLO if maskowana else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    skala = S / 64 * (0.8 if maskowana else 1)
    przes = S * 0.1 if maskowana else 0

    def p(x):
        return round(przes + x * skala)

    if not maskowana:
        d.rounded_rectangle((p(2), p(2), p(62), p(62)), radius=p(14), fill=TLO, outline=(70, 70, 68, 255), width=p(1))
    for y, x2, alfa in ((18, 44, 255), (28, 50, 255), (38, 32, 255), (48, 28, 140)):
        d.rounded_rectangle((p(12), p(y - 2), p(x2 + 2), p(y + 2)), radius=round(2 * skala), fill=(233, 231, 226, alfa))
    d.ellipse((p(34), p(33), p(56), p(55)), fill=(167, 150, 255, 255))
    d.polygon([(p(41.5), p(38.5)), (p(41.5), p(49.5)), (p(50.5), p(44))], fill=(255, 255, 255, 255))
    return img


zwykla = rysuj(False)
cel = REPO / "ikona.ico"
zwykla.save(cel, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("Zapisano", cel)

telefon = REPO / "web" / "telefon"
for nazwa, obraz, rozmiar in (("ikona-192.png", zwykla, 192), ("ikona-512.png", zwykla, 512),
                              ("ikona-maskowana-512.png", rysuj(True), 512)):
    obraz.resize((rozmiar, rozmiar), Image.LANCZOS).save(telefon / nazwa, optimize=True)
    print("Zapisano", telefon / nazwa)
