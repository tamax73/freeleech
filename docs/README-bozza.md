# Bozza README (repo GitHub) — 2026-12-26

> Da usare come `README.md` quando il repo passa da privato a pubblico.
> Da completare con: screenshot/GIF del pannello, link release, repo URL.

---

# 🪱 FreeLeech

**Incolla un link. Il verme pensa al resto.**

Nei torrent, *free leech* è il server dove scarichi tutto senza pagare nulla in upload:
rapporto illimitato, zero patemi. FreeLeech è quel concetto applicato a qualsiasi URL:
incolli, premi Invio, il file arriva nella tua cartella Download. Niente account,
niente estensioni da tenere aggiornate, niente "download completo disponibile nella
versione PRO a 39,99$".

Un vermetto verde fa da facchino. Gli piacciono i YouTube, gli m3u8, gli mp4 diretti
e qualsiasi cosa yt-dlp sappia masticare.

## Perché esiste

Le alternative free sul mercato si dividono in due categorie: software del 2003 con
l'interfaccia Windows 98, e freemium che ti fanno assaggiare tre download al giorno
poi ti chiedono la carta di credito. FreeLeech è gratis davvero, gira in locale,
e non guarda niente fuori dalla tua rete oltre al link che gli dai.

## Cosa scarica

| Tipo | Esempio | Nota |
|---|---|---|
| YouTube e ~1800 siti | link della pagina video | qualità massima disponibile, via yt-dlp |
| HLS / DASH | URL `.m3u8` / manifest | rimontaggio ffmpeg automatico |
| File diretti | `.mp4`, `.mkv`, `.mp3`, `.zip`… | funziona anche da ubriaco |
| DRM Widevine | Netflix & co. | ❌ — nessun downloader lo scarica senza CDM; modulo L3 in arrivo (v2) |

## Come si usa

```
1. Avvia FreeLeech            →  si apre il pannello su http://127.0.0.1:8793
2. Incolla il link             →  Invio (o pulsante LEECH IT!)
3. Il verme scarica            →  coda con 2 job paralleli, progresso, velocità, ETA
```

- **■ Ferma** interrompe un download; **riincollando lo stesso link riparte** da dove
  si era fermato (i `.part` restano su disco e yt-dlp li riprende).
- **✕** toglie il job dalla lista. I file scaricati restano sempre nella cartella
  download (`~/Downloads/FreeLeech`, configurabile via variabile `FREELEECH_DIR`).
- 0 tracker, 0 telemetry, 0 account. Il pannello parla solo col backend in locale.

## Installazione (da sorgente)

Richiede Python 3.11+ e ffmpeg sul PATH (oppure un FFmpeg_HOME alla ffmpeg).

```bash
git clone https://github.com/<tuo-utente>/freeleech && cd freeleech/src/app
python -m venv .venv
.venv\Scripts\pip install -r backend/requirements.txt
.venv\Scripts\python -m uvicorn main:app --app-dir backend --port 8793
```

Poi apri http://127.0.0.1:8793 e incolla.

*(Release Windows con exe portatile: in arrivo, Fase 3.)*

## API (sì, c'è anche per chi non si fida dei bottoni)

```
GET    /api/health            stato e cartella download
POST   /api/jobs              {"url": "..."}
GET    /api/jobs              lista job con progresso
POST   /api/jobs/{id}/cancel  ferma un job
DELETE /api/jobs/{id}         toglilo dalla lista
```

## ROADMAP

- [x] Motore yt-dlp + ffmpeg, coda, stop/resume
- [x] Pannello web con il verme (quello verde con la freccia sulla schiena siete voi)
- [ ] Exe portatile Windows (PyInstaller) + scelta cartella download
- [ ] Modulo DRM Widevine L3 (le tue chiavi CDM, non le nostre)
- [ ] Auto-update del motore yt-dlp (i siti cambiano, il verme no)

## Licenza

MIT. Il motore è [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) e
[ffmpeg](https://ffmpeg.org), invocati come libreria/processi: nessun vincolo
copyleft per te. Il vermetto è SVG originale, usalo pure.

**Nota di ordinaria decenza:** FreeLeech scarica ciò che hai diritto di scaricare.
Il free leech beneducato paga da bere a chi i contenuti li fa.
