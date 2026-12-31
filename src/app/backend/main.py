# FreeLeech — backend MVP (Fase 1)
# FastAPI + yt-dlp importato. Coda job in memoria, polling API (il pannello legge /api/jobs).
# Avvio dev: uvicorn main:app --host 127.0.0.1 --port 8793
import os
import re
import sys
import threading
import time
import uuid
from pathlib import Path

import yt_dlp
from yt_dlp.utils import DownloadCancelled
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

APP_VERSION = "0.1.0"
DEFAULT_DIR = Path.home() / "Downloads" / "FreeLeech"
MAX_CONCURRENT = int(os.environ.get("FREELEECH_CONCURRENCY", "2"))

# In modalità congelata (PyInstaller) le risorse stanno in _MEIPASS e ffmpeg
# arriva bundled accanto all'exe: niente dipendenze dal PATH dell'utente.
_MEIPASS = getattr(sys, "_MEIPASS", None)


def _res(rel: str) -> Path:
    if _MEIPASS:
        p = Path(_MEIPASS) / rel
        if p.exists():
            return p
    return Path(__file__).parent / rel


def _ffmpeg_location() -> str | None:
    # priorita': ffmpeg scaricato dall'app (primo avvio), poi quello bundled
    # nei build dev, poi None = cerca nel PATH (sviluppo).
    appdir = (Path(os.environ.get("APPDATA") or (Path.home() / ".config"))) / "FreeLeech" / "ffmpeg"
    if (appdir / "ffmpeg.exe").exists() or (appdir / "ffmpeg").exists():
        return str(appdir)
    if _MEIPASS:
        p = Path(_MEIPASS) / "ffmpeg"
        if (p / "ffmpeg.exe").exists() or (p / "ffmpeg").exists():
            return str(p)
    return None


def _config_path() -> Path:
    """Config file dell'utente (mai nel repo/della app: zero dati personali)."""
    env = os.environ.get("FREELEECH_CONFIG")
    if env:
        return Path(env)
    appdata = os.environ.get("APPDATA")
    if os.name == "nt" and appdata:
        return Path(appdata) / "FreeLeech" / "config.json"
    return Path.home() / ".config" / "freeleech" / "config.json"


CONFIG_PATH = _config_path()


def _load_settings() -> dict:
    try:
        import json
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_settings(s: dict) -> None:
    import json
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(json.dumps(s, ensure_ascii=False, indent=2), encoding="utf-8")


def current_download_dir() -> Path:
    """Priorità: env FREELEECH_DIR > setting utente > ~/Downloads/FreeLeech."""
    env = os.environ.get("FREELEECH_DIR")
    if env:
        return Path(env)
    d = _load_settings().get("downloadDir")
    return Path(d) if d else DEFAULT_DIR


app = FastAPI(title="FreeLeech", version=APP_VERSION)
JOBS: dict[str, dict] = {}
LOCK = threading.Lock()
SEMAPHORE = threading.Semaphore(MAX_CONCURRENT)


class JobIn(BaseModel):
    url: str


class SettingsIn(BaseModel):
    downloadDir: str


def _pct(d: dict):
    m = re.search(r"(\d+(?:\.\d+)?)%", str(d.get("_percent_str") or d.get("_percent") or ""))
    return float(m.group(1)) if m else None


def _run(job_id: str, url: str):
    with LOCK:  # fermato prima ancora di entrare in coda
        if JOBS[job_id].get("cancel"):
            JOBS[job_id]["status"] = "cancelled"
            return
    with SEMAPHORE:
        def hook(d):
            with LOCK:
                j = JOBS.get(job_id)
                if j is None:
                    raise DownloadCancelled()  # job rimosso dalla lista: ferma il thread
                if j.get("cancel"):
                    raise DownloadCancelled()
                if d.get("filename"):
                    j["lastFile"] = d["filename"]
                if d["status"] == "downloading":
                    j["status"] = "downloading"
                    p = _pct(d)
                    if p is not None:
                        j["pct"] = p
                    if d.get("speed"):
                        j["speedBps"] = d["speed"]
                    if d.get("eta") is not None:
                        j["etaSec"] = int(round(float(d["eta"])))
                    t = (d.get("info_dict") or {}).get("title")
                    if t and not j["title"]:
                        j["title"] = t
                elif d["status"] == "finished":
                    j["status"] = "processing"  # merge/remux ffmpeg
                    j["pct"] = 100.0

        dl_dir = current_download_dir()
        dl_dir.mkdir(parents=True, exist_ok=True)
        opts = {
            "outtmpl": str(dl_dir / "%(title)s [%(id)s].%(ext)s"),
            "progress_hooks": [hook],
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "retries": 3,
            "fragment_retries": 3,
        }
        ffloc = _ffmpeg_location()
        if ffloc:
            opts["ffmpeg_location"] = ffloc
        try:
            with LOCK:
                j = JOBS.get(job_id)
                if j is None:
                    return  # eliminato mentre era in coda
                if j.get("cancel"):
                    j["status"] = "cancelled"
                    return
                j["status"] = "downloading"
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
            final = ydl.prepare_filename(info)
            # con merge ffmpeg l'estensione finale puo' cambiare: cerca il file reale
            stem = final.rsplit(".", 1)[0]
            for ext in ("mp4", "mkv", "webm", "m4a", "opus", "mp3"):
                p = stem + "." + ext
                if os.path.exists(p):
                    final = p
                    break
            with LOCK:
                j = JOBS.get(job_id)
                if j is not None:
                    j["status"] = "done"
                    j["pct"] = 100.0
                    j["filepath"] = final
                    j["filesize"] = os.path.getsize(final) if os.path.exists(final) else None
                    if info.get("title"):
                        j["title"] = info["title"]
        except Exception as e:
            with LOCK:
                j = JOBS.get(job_id)
                if j is not None:
                    if j.get("cancel") or isinstance(e, DownloadCancelled):
                        j["status"] = "cancelled"  # il .part resta su disco: si riprende
                    else:
                        j["status"] = "error"
                        j["error"] = str(e)[:400]


@app.get("/api/health")
def health():
    return {"ok": True, "version": APP_VERSION, "downloadDir": str(current_download_dir())}


@app.get("/api/settings")
def get_settings():
    return {"downloadDir": str(current_download_dir()), "configPath": str(CONFIG_PATH)}


@app.put("/api/settings")
def put_settings(body: SettingsIn):
    raw = body.downloadDir.strip().strip('"')
    if not raw:
        raise HTTPException(422, "Cartella vuota / empty path")
    p = Path(raw).expanduser()
    try:
        p = p.resolve(strict=False)
        p.mkdir(parents=True, exist_ok=True)
        probe = p / ".freeleech-write-test"
        probe.touch()
        probe.unlink()
    except Exception as e:
        raise HTTPException(422, f"Cartella non valida o non scrivibile / invalid or unwritable folder: {e}")
    s = _load_settings()
    s["downloadDir"] = str(p)
    _save_settings(s)
    return {"ok": True, "downloadDir": str(p)}


@app.post("/api/settings/pick")
def pick_dir():
    """Finestra nativa di scelta cartella: il backend gira sulla stessa macchina
    del pannello, quindi il dialog appare sullo schermo dell'utente."""
    try:
        import tkinter as tk
        from tkinter import filedialog
    except Exception:
        raise HTTPException(501, "Dialog non disponibile su questo sistema / dialog unavailable")
    result = {"path": None}

    def _pick():
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        try:
            result["path"] = filedialog.askdirectory(
                title="FreeLeech — cartella download",
                initialdir=str(current_download_dir()),
            ) or None
        finally:
            root.destroy()

    t = threading.Thread(target=_pick, daemon=True)
    t.start()
    t.join(300)  # l'utente ha 5 minuti per scegliere
    return {"downloadDir": result["path"]}


@app.get("/", include_in_schema=False)
def panel():
    return FileResponse(_res("static/index.html"))


@app.get("/logo.svg", include_in_schema=False)
def logo():
    return FileResponse(_res("static/logo.svg"), media_type="image/svg+xml")


@app.post("/api/jobs")
def create_job(body: JobIn):
    url = body.url.strip()
    if not re.match(r"^https?://", url):
        raise HTTPException(422, "URL http/https non valido / invalid URL")
    job_id = uuid.uuid4().hex[:10]
    with LOCK:
        JOBS[job_id] = {
            "id": job_id, "url": url, "title": "", "status": "queued",
            "pct": 0.0, "speedBps": None, "etaSec": None,
            "filepath": None, "filesize": None, "error": None,
            "createdAt": time.time(),
        }
    threading.Thread(target=_run, args=(job_id, url), daemon=True).start()
    return {"id": job_id}


@app.get("/api/jobs")
def list_jobs():
    with LOCK:
        return {"jobs": sorted(JOBS.values(), key=lambda j: j["createdAt"], reverse=True)}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    with LOCK:
        j = JOBS.get(job_id)
    if not j:
        raise HTTPException(404, "job non trovato")
    return j


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str):
    with LOCK:
        j = JOBS.get(job_id)
        if not j:
            raise HTTPException(404, "job non trovato")
        if j["status"] in ("done", "error", "cancelled"):
            return {"ok": True, "status": j["status"]}
        j["cancel"] = True
        if j["status"] == "queued":
            j["status"] = "cancelled"  # il thread onorerà il flag appena prende lo slot
    return {"ok": True, "status": "cancelling"}


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str):
    """Toglie il job dalla lista (e ferma il thread se attivo). I file su disco,
    completi o parziali (.part riprendibile), restano nella cartella download."""
    with LOCK:
        j = JOBS.pop(job_id, None)
        if not j:
            raise HTTPException(404, "job non trovato")
        j["cancel"] = True
    return {"ok": True}


current_download_dir().mkdir(parents=True, exist_ok=True)
