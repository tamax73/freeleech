# Build FreeLeech.exe (PyInstaller onedir) + zip portabile.
# Uso: dalla cartella src/app/packaging:  ..\.venv\Scripts\python build.py
# Richiede: pyinstaller nel venv; path ffmpeg/ffprobe via variabile FFMPEG_DIR
# (altrimenti usa quelli su PATH — per un zip "per chiunque" servono i binari).
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent                    # src/app
BACKEND = APP / "backend"
VENV = APP / ".venv" / "Scripts"
DIST = HERE / "dist"
ICON = HERE / "freeleech.ico"
VERSION = "0.1.0"

# FFmpeg NON e' piu' bundled: viene scaricato dall'app al primo avvio in
# %APPDATA%\FreeLeech\ffmpeg (setup cosi' resta sotto i 100 MB delle release).
# Se FFMPEG_DIR e' impostata, ffmpeg viene comunque bundled (build dev/offline).
FFMPEG_DIR = Path(os.environ.get("FFMPEG_DIR", ""))

if not ICON.exists():
    subprocess.check_call([str(VENV / "python"), str(HERE / "make_icon.py")])

args = [
    str(VENV / "pyinstaller"), "--noconfirm", "--clean", "--windowed",
    "--name", "FreeLeech",
    "--icon", str(ICON),
    "--distpath", str(DIST), "--workpath", str(HERE / "build"),
    "--specpath", str(HERE / "build"),
    "--add-data", f"{BACKEND / 'static'};static",
    "--collect-all", "yt_dlp",
    "--collect-submodules", "uvicorn",
    str(BACKEND / "run.py"),
]
if (FFMPEG_DIR / "ffmpeg.exe").exists():
    args += ["--add-binary", f"{FFMPEG_DIR / 'ffmpeg.exe'};ffmpeg",
             "--add-binary", f"{FFMPEG_DIR / 'ffprobe.exe'};ffmpeg"]
subprocess.check_call(args)

exe = DIST / "FreeLeech" / "FreeLeech.exe"
assert exe.exists(), "exe non prodotto"

zip_path = HERE / f"FreeLeech-{VERSION}-win64-portable.zip"
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for p in (DIST / "FreeLeech").rglob("*"):
        if p.is_file():
            z.write(p, Path("FreeLeech") / p.relative_to(DIST / "FreeLeech"))
print("ZIP:", zip_path, round(zip_path.stat().st_size / 1e6, 1), "MB")
