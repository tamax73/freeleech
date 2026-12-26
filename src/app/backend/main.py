# FreeLeech — backend MVP (Fase 1)
# FastAPI + yt-dlp importato. Coda job in memoria, polling API (il pannello legge /api/jobs).
# Avvio dev: uvicorn main:app --host 127.0.0.1 --port 8793
import os
import re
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
DOWNLOAD_DIR = Path(os.environ.get("FREELEECH_DIR", Path.home() / "Downloads" / "FreeLeech"))
MAX_CONCURRENT = int(os.environ.get("FREELEECH_CONCURRENCY", "2"))

app = FastAPI(title="FreeLeech", version=APP_VERSION)
JOBS: dict[str, dict] = {}
LOCK = threading.Lock()
SEMAPHORE = threading.Semaphore(MAX_CONCURRENT)


class JobIn(BaseModel):
    url: str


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

        opts = {
            "outtmpl": str(DOWNLOAD_DIR / "%(title)s [%(id)s].%(ext)s"),
            "progress_hooks": [hook],
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "retries": 3,
            "fragment_retries": 3,
        }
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
    return {"ok": True, "version": APP_VERSION, "downloadDir": str(DOWNLOAD_DIR)}


@app.get("/", include_in_schema=False)
def panel():
    return FileResponse(Path(__file__).parent / "static" / "index.html")


@app.get("/logo.svg", include_in_schema=False)
def logo():
    return FileResponse(Path(__file__).parent / "static" / "logo.svg", media_type="image/svg+xml")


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


DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)
