"""Rysuje ikona.ico (ten sam wzór co web/ikona.svg). Wymaga Pillow: pip install pillow.
Uruchomienie: python narzedzia/ikona.py"""

from pathlib import Path

from PIL import Image, ImageDraw

S = 1024  # rysujemy duży obraz i zmniejszamy (gładkie krawędzie)
k = S / 64


def p(x):
    return round(x * k)


img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle((p(2), p(2), p(62), p(62)), radius=p(14), fill=(31, 31, 30, 255), outline=(70, 70, 68, 255), width=p(1))
for y, x2, alfa in ((18, 44, 255), (28, 50, 255), (38, 32, 255), (48, 28, 140)):
    d.rounded_rectangle((p(12), p(y - 2), p(x2 + 2), p(y + 2)), radius=p(2), fill=(233, 231, 226, alfa))
d.ellipse((p(34), p(33), p(56), p(55)), fill=(167, 150, 255, 255))
d.polygon([(p(41.5), p(38.5)), (p(41.5), p(49.5)), (p(50.5), p(44))], fill=(255, 255, 255, 255))

cel = Path(__file__).resolve().parent.parent / "ikona.ico"
img.save(cel, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("Zapisano", cel)
