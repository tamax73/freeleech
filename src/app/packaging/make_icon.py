# Genera freeleech.ico da static/logo.svg.
# Resa con Chrome headless (transparente), conversione con Pillow.
# Uso: python make_icon.py  (dalla cartella packaging/)
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
SVG = HERE.parent / "backend" / "static" / "logo.svg"
OUT = HERE / "freeleech.ico"
CHROME = Path(r"C:/Program Files/Google/Chrome/Application/chrome.exe")
if not CHROME.exists():
    sys.exit("Chrome non trovato: adatta il path CHROME")

with tempfile.TemporaryDirectory() as td:
    png = Path(td) / "icon256.png"
    subprocess.check_call([
        str(CHROME), "--headless=new", "--disable-gpu",
        "--window-size=256,256", "--default-background-color=00000000",
        "--hide-scrollbars", "--force-device-scale-factor=1",
        f"--screenshot={png}", SVG.as_uri(),
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    img = Image.open(png).convert("RGBA")
    # ritaglio sul bounding box dei pixel non trasparenti, poi quadrato centrato
    bbox = img.getbbox()
    if bbox:
        img = img.crop(bbox)
        side = max(img.size)
        canvas = Image.new("RGBA", (side, side))
        canvas.paste(img, ((side - img.width) // 2, (side - img.height) // 2))
        img = canvas
    img.save(OUT, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("OK", OUT, OUT.stat().st_size, "bytes")
