// Media Grabber — offscreen document: pipeline HLS -> MP4 + salvataggio file
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'hls-start') {
    sendResponse({ ok: true });
    runJob(msg.job);
  }
});

function report(id, pct, note) {
  chrome.runtime.sendMessage({ type: 'hls-progress', jobId: id, pct, note }).catch(() => {});
}

async function runJob(job) {
  try {
    // 1. playlist del variant selezionato
    const pl = await (await fetch(job.variantUrl, { credentials: 'omit' })).text();
    if (!pl.includes('#EXTINF') && !pl.includes('#EXT-X-STREAM-INF')) throw new Error('playlist non valida');
    if (/#EXT-X-KEY:(?!.*METHOD=NONE)/.test(pl)) { report(job.id, -1, 'stream crittografato AES'); return; }
    if (/#EXT-X-SESSION-KEY/.test(pl)) { report(job.id, -1, 'stream crittografato AES'); return; }

    let segs;
    if (pl.includes('#EXT-X-STREAM-INF')) {
      // master: usa il primo variant (il popup passa gia' l'URL del variant, difensivo)
      const lines = pl.split(/\r?\n/);
      let uri = null;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          for (let j = i + 1; j < lines.length; j++) {
            const s = lines[j].trim();
            if (s && !s.startsWith('#')) { uri = s; break; }
          }
          break;
        }
      }
      if (!uri) throw new Error('nessun variant nella master');
      const vurl = new URL(uri, job.variantUrl).toString();
      const pl2 = await (await fetch(vurl, { credentials: 'omit' })).text();
      if (/#EXT-X-KEY:(?!.*METHOD=NONE)/.test(pl2)) { report(job.id, -1, 'stream crittografato AES'); return; }
      segs = pl2.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    } else {
      segs = pl.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    }
    if (!segs.length) throw new Error('nessun segmento nella playlist');

    // 2. download segmenti (la regex Referer/Origin e' gia' attiva sul prefisso)
    const chunks = [];
    const base = new URL(job.variantUrl);
    for (let i = 0; i < segs.length; i++) {
      const r = await fetch(new URL(segs[i], base).toString(), { credentials: 'omit' });
      if (!r.ok) throw new Error('segmento HTTP ' + r.status);
      chunks.push(new Uint8Array(await r.arrayBuffer()));
      report(job.id, Math.round(((i + 1) / segs.length) * 70));
    }

    // 3. rimux TS -> MP4
    const mp4 = await hls2mp4.chunksToMp4(chunks, (done, total) => {
      report(job.id, 70 + Math.round((done / Math.max(1, total)) * 28));
    });

    // 4. salvataggio via ancora <a download> (chrome.downloads non disponibile in offscreen)
    const blob = new Blob([mp4], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = job.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    report(job.id, 100);
  } catch (e) {
    report(job.id, -1, String((e && e.message) || e));
  }
}
