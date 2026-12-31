# FreeLeech entry point (PyInstaller). Avvia il backend locale e apre il pannello.
# Se un'istanza è già attiva sulla porta, si limita ad aprire il browser.
import os
import socket
import sys
import threading
import time
import webbrowser
from pathlib import Path

import tkinter as tk
from tkinter import ttk

PORT = 8793
URL = f"http://127.0.0.1:{PORT}"


def _already_running() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", PORT), timeout=1):
            return True
    except OSError:
        return False


def _ffmpeg_dir() -> Path:
    return Path(os.environ.get("APPDATA") or (Path.home() / ".config")) / "FreeLeech" / "ffmpeg"


def _need_ffmpeg() -> bool:
    d = _ffmpeg_dir()
    return not ((d / "ffmpeg.exe").exists() or (d / "ffmpeg").exists())


def _ensure_ffmpeg() -> None:
    """Primo avvio: scarica FFmpeg (gyan essentials) e piazza ffmpeg/ffprobe in
    %APPDATA%\\FreeLeech\\ffmpeg. Non blocca l'app: se fallisce, avvia lo stesso
    (yt-dlp scarica senza remux; l'utente puo' riprovare rilanciando)."""
    if not _need_ffmpeg():
        return
    import urllib.request
    import zipfile
    import tempfile
    import shutil

    URL = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
    root = None
    try:
        root = tk.Tk()
        root.title("FreeLeech - primo avvio")
        root.geometry("360x110")
        root.attributes("-topmost", True)
        lbl = tk.Label(root, text="Scarico FFmpeg (una volta sola, ~90 MB)...")
        lbl.pack(pady=(14, 6))
        bar = ttk.Progressbar(root, length=320, maximum=100)
        bar.pack()
    except Exception:
        root = None

    state = {"ok": False}

    def work():
        try:
            with tempfile.TemporaryDirectory() as td:
                zp = Path(td) / "ff.zip"
                def hook(n, tot, _h):
                    if root and tot > 0 and n % 200 == 0:
                        root.after(0, lambda p=n * 100 // tot: bar.configure(value=min(95, p)))
                urllib.request.urlretrieve(URL, zp, reporthook=hook)
                if root:
                    root.after(0, lambda: (lbl.configure(text="Installo FFmpeg..."), bar.configure(value=98)))
                with zipfile.ZipFile(zp) as z:
                    names = [n for n in z.namelist()
                             if n.endswith("/bin/ffmpeg.exe") or n.endswith("/bin/ffprobe.exe")]
                    d = _ffmpeg_dir()
                    d.mkdir(parents=True, exist_ok=True)
                    for n in names:
                        with z.open(n) as src, open(d / Path(n).name, "wb") as dst:
                            shutil.copyfileobj(src, dst, 1024 * 1024)
                state["ok"] = any(d.iterdir())
        except Exception:
            state["ok"] = False
        if root:
            root.after(0, root.destroy)

    t = threading.Thread(target=work, daemon=True)
    t.start()
    if root:
        root.mainloop()
        if not state["ok"]:
            # mainloop terminata senza download riuscito: niente window, prosegui
            pass


def main() -> None:
    if _already_running():
        webbrowser.open(URL)
        return
    if getattr(sys, "frozen", False):
        if _need_ffmpeg():
            _ensure_ffmpeg()
    import uvicorn
    from main import app

    def _open() -> None:
        for _ in range(50):
            time.sleep(0.2)
            if _already_running():
                webbrowser.open(URL)
                return

    threading.Thread(target=_open, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
