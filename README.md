# 🪱 FreeLeech

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Windows%20x64-informational)
![Release](https://img.shields.io/badge/release-0.1.0-blue)
![Trackers](https://img.shields.io/badge/trackers-0-brightgreen)
![Accounts](https://img.shields.io/badge/accounts-0-brightgreen)
![Ads](https://img.shields.io/badge/ads-0-brightgreen)
![Powered by](https://img.shields.io/badge/powered_by_yt--dlp_%2B_FFmpeg-orange)

**Paste a link. The worm handles the rest.**

FreeLeech is a small, free, local download manager: paste a link, get the file.
No accounts, no trackers, no ads, no premium tier — MIT licensed, forever free.

![FreeLeech demo](docs/assets/freeleech-demo.gif)

## What it does

- One input: paste any link, hit **LEECH IT!**
- Queue with progress, speed, ETA, stop/resume (a stopped download resumes
  where it left off when you paste the same link again)
- Pick your own download folder (✎ next to the path)
- 6 languages: IT · EN · DE · ES · FR · RU — auto-detected, switchable
- Powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp) and
  [FFmpeg](https://ffmpeg.org). FFmpeg is fetched automatically on first launch
  (one-time, ~90 MB, into the app's own folder) — nothing else to install

## What it can download

| Source | Works? |
|---|---|
| YouTube (video, audio pages) | ✅ |
| Thousands of other sites supported by yt-dlp | ✅ |
| Direct file links (`.mp4`, `.mkv`, `.mp3`, …) | ✅ |
| HLS streams (`.m3u8`) without DRM (incl. AES-128) | ✅ |
| DRM-protected streaming (Netflix, Prime, DAZN, …) | ❌ not in v1 |
| Playlists | ⚠️ single video per paste (v1) |

> **Honesty corner:** "if it's downloadable, it downloads" — where
> "downloadable" means without extracting DRM keys. Widevine-protected content
> needs a CDM and key extraction; that may come later as an optional module.

Before the first link, the worm is hungry:

![empty state](docs/assets/panel-it-empty.png)

## Install (Windows x64)

1. Download `FreeLeech-<version>-setup.zip` from the [latest release](./releases)
2. Unzip and run `FreeLeech-<version>-setup.exe`
3. Tick "Create desktop icon" if you like that sort of thing

**First launch:** the panel window stays closed for a minute while a small
progress dialog downloads FFmpeg (one-time, ~90 MB, from ffmpeg.org). You only
see it once; after that the panel opens instantly. Internet required for that
first start.

The app runs a small local server and opens its panel in your browser
(`http://127.0.0.1:8793`). Besides the site you're downloading from, the only
thing it ever fetches on its own is FFmpeg, once, at first launch. Settings
live in `%APPDATA%\FreeLeech\config.json`; downloads go where you choose.

## Privacy

Zero telemetry, zero analytics, zero accounts. No phone-home beyond the
one-time FFmpeg download.

## Legal decencies

- Download what you have the right to download. FreeLeech doesn't care what the
  link is, but your local law might.
- FFmpeg is downloaded on first launch from ffmpeg.org and is licensed under
  the GNU GPL v3; yt-dlp is public domain. FreeLeech's own code is MIT.

## Run from source

```bash
cd src/app
python -m venv .venv && .venv/Scripts/pip install -r backend/requirements.txt
cd backend
../.venv/Scripts/python -m uvicorn main:app --host 127.0.0.1 --port 8793
```

> From source you need `ffmpeg`/`ffprobe` on your PATH (or in
> `%APPDATA%/FreeLeech/ffmpeg`, which the packaged app fills automatically).

Build a Windows package: `src/app/packaging/build.py` (PyInstaller) +
`freeleech.iss` (Inno Setup).

## Roadmap

- Optional Widevine L3 decryption module (bring your own CDM)
- Playlist support in the UI
- Browser extension that hands links to the app

## License

MIT — see [LICENSE](LICENSE).

Made by Alessandro - [Officina IA](https://officinaia.com) ·
Site security: [GuardianeCode](https://guardianecode.com)

*Netflix, Prime Video, DAZN and any other names mentioned are trademarks of
their respective owners, used for compatibility disclosure only.*
