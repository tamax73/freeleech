// Media Grabber — background service worker (MV3)
// Rileva media via webRequest, gestisce download diretti e job HLS->MP4 in offscreen.

const EXT_ID = chrome.runtime.id;
const MAX_ITEMS_PER_TAB = 40;
const MIN_SIZE_NO_EXT = 32 * 1024; // sotto i 32KB senza estensione nota: rumore

const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'flv', 'ogv', 'ts', 'm2ts'];
const AUDIO_EXT = ['mp3', 'aac', 'm4a', 'ogg', 'oga', 'opus', 'wav', 'flac'];

function ctGet(headers) {
  if (!headers) return '';
  const h = headers.find((x) => x.name && x.name.toLowerCase() === 'content-type');
  return h && h.value ? h.value.toLowerCase() : '';
}
function clGet(headers) {
  if (!headers) return null;
  const h = headers.find((x) => x.name && x.name.toLowerCase() === 'content-length');
  return h && h.value ? parseInt(h.value, 10) : null;
}
function cdFilename(headers) {
  if (!headers) return null;
  const h = headers.find((x) => x.name && x.name.toLowerCase() === 'content-disposition');
  if (!h || !h.value) return null;
  const m = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(h.value);
  if (!m) return null;
  try { return decodeURIComponent(m[1].replace(/"/g, '').trim()); } catch { return m[1].trim(); }
}

function classify(details) {
  const url = details.url;
  if (!/^https?:/i.test(url)) return null;
  if (details.initiator === EXT_ID) return null;
  const ct = ctGet(details.responseHeaders);
  const path = url.split(/[?#]/)[0];
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  const ext = dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';

  if (ext === 'm3u8' || ct.includes('mpegurl')) return 'hls';
  if (ext === 'mpd' || ct.includes('dash+xml')) return 'dash';
  // segmenti TS: rumore, il punto d'ingresso e' la playlist
  if (ext === 'ts' || ext === 'm2ts') return null;
  if (VIDEO_EXT.includes(ext) || ct.startsWith('video/')) {
    if (ext === 'webm' || ct.includes('webm')) return 'webm';
    return 'mp4';
  }
  if (AUDIO_EXT.includes(ext) || ct.startsWith('audio/')) return 'audio';
  // stream video senza estensione (es. xhr mp4): solo se dimensione plausibile
  if (ct.includes('mp4') || ct.includes('octet-stream')) {
    const size = clGet(details.responseHeaders);
    if (size && size >= MIN_SIZE_NO_EXT && ct.includes('mp4')) return 'mp4';
  }
  return null;
}

function guessName(details, kind) {
  const cd = cdFilename(details.responseHeaders);
  if (cd) return cd;
  const path = details.url.split(/[?#]/)[0];
  const base = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1)) || 'video';
  const suffix = { mp4: '.mp4', webm: '.webm', hls: '.mp4', dash: '.mpd', audio: '' }[kind] || '';
  if (kind === 'hls') return base.replace(/\.[a-z0-9]+$/i, '') + '.mp4';
  if (!suffix) return base;
  const dot = base.lastIndexOf('.');
  if (dot > 0) return base; // ha gia' un'estensione
  return base + suffix;
}

const mediaKey = (tabId) => 'media:' + tabId;
const JOBS_KEY = 'jobs';

async function getItems(tabId) {
  const k = mediaKey(tabId);
  const o = await chrome.storage.session.get(k);
  return o[k] || [];
}
async function setItems(tabId, items) {
  await chrome.storage.session.set({ [mediaKey(tabId)]: items });
}
async function updateBadge(tabId, count) {
  try {
    await chrome.action.setBadgeText({ tabId, text: count > 0 ? String(count) : '' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#d9480f' });
  } catch { /* tab chiuso */ }
}

chrome.webRequest.onCompleted.addListener(
  async (details) => {
    try {
      const kind = classify(details);
      if (!kind) return;
      const tabId = details.tabId;
      if (tabId === undefined || tabId < 0) return;
      const items = await getItems(tabId);
      const existing = items.find((it) => it.url === details.url);
      if (existing) {
        const size = clGet(details.responseHeaders);
        if (size && !existing.sizeBytes) { existing.sizeBytes = size; await setItems(tabId, items); }
        return;
      }
      let pageUrl = details.initiator || '';
      if (!pageUrl) {
        try { const t = await chrome.tabs.get(tabId); pageUrl = t.url || ''; } catch { /* ok */ }
      }
      let pageTitle = '';
      try { const t = await chrome.tabs.get(tabId); pageTitle = t.title || ''; pageUrl = pageUrl || t.url || ''; } catch { /* ok */ }
      const item = {
        id: details.timeStamp + '-' + Math.random().toString(36).slice(2, 7),
        url: details.url,
        kind,
        name: guessName(details, kind),
        sizeBytes: clGet(details.responseHeaders),
        pageUrl,
        pageTitle,
        detectedAt: Date.now(),
        variants: null,
        variantsStatus: kind === 'hls' ? 'idle' : undefined,
      };
      items.push(item);
      if (items.length > MAX_ITEMS_PER_TAB) items.splice(0, items.length - MAX_ITEMS_PER_TAB);
      await setItems(tabId, items);
      await updateBadge(tabId, items.length);
    } catch { /* non rompere il listener */ }
  },
  { urls: ['<all_urls>'], types: ['media', 'xmlhttprequest', 'object', 'other', 'font', 'ping'] }
);

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await chrome.storage.session.remove(mediaKey(tabId));
  const jobs = (await chrome.storage.session.get(JOBS_KEY))[JOBS_KEY] || {};
  let touched = false;
  for (const j of Object.values(jobs)) {
    if (j.tabId === tabId) { delete jobs[j.id]; touched = true; }
  }
  if (touched) await chrome.storage.session.set({ [JOBS_KEY]: jobs });
});

// ---------- regole Referer/Origin (molti CDN rispondono 403 senza) ----------
let ruleSeq = Date.now() % 1e9;
const pendingRules = new Map(); // downloadId -> ruleId (memoria: SW restart pulisce tutto)

async function addRefererRule(condition, pageUrl) {
  const id = ++ruleSeq;
  let origin = '';
  try { origin = new URL(pageUrl).origin; } catch { /* ok */ }
  const headers = [{ header: 'referer', operation: 'set', value: pageUrl }];
  if (origin) headers.push({ header: 'origin', operation: 'set', value: origin });
  const rules = [
    { id, priority: 1, action: { type: 'modifyHeaders', requestHeaders: headers }, condition },
    // ACAO sulle risposte, solo per request iniziate dall'estensione (fetch offscreen CORS-safe)
    {
      id: id + 1,
      priority: 1,
      action: { type: 'modifyHeaders', responseHeaders: [{ header: 'access-control-allow-origin', operation: 'set', value: '*' }] },
      condition: { ...condition, initiatorDomains: [chrome.runtime.id] },
    },
  ];
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: rules });
  return [id, id + 1];
}
async function removeRule(ids) {
  const list = Array.isArray(ids) ? ids.filter(Boolean) : (ids ? [ids] : []);
  if (!list.length) return;
  try { await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: list }); } catch { /* ok */ }
}

chrome.runtime.onStartup.addListener(async () => {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  if (rules.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map((r) => r.id) });
});
chrome.runtime.onInstalled.addListener(async () => {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  if (rules.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map((r) => r.id) });
});

chrome.downloads.onChanged.addListener((d) => {
  if (d.state && (d.state.current === 'complete' || d.state.current === 'interrupted' || d.state.current === 'cancelled')) {
    const rid = pendingRules.get(d.id);
    if (rid) { pendingRules.delete(d.id); removeRule(rid); }
  }
});

// ---------- parsing HLS ----------
function absUrl(u, base) { return new URL(u, base).toString(); }
function parseM3u8(text, base) {
  const lines = text.split(/\r?\n/);
  const encrypted = lines.some((l) => l.startsWith('#EXT-X-KEY') && !/METHOD=NONE/.test(l));
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (l.startsWith('#EXT-X-STREAM-INF')) {
      const bw = /BANDWIDTH=(\d+)/.exec(l);
      const res = /RESOLUTION=(\d+x\d+)/.exec(l);
      const codecs = /CODECS="([^"]+)"/.exec(l);
      let uri = '';
      for (let j = i + 1; j < lines.length; j++) {
        const s = lines[j].trim();
        if (s && !s.startsWith('#')) { uri = s; break; }
      }
      if (uri) {
        variants.push({
          url: absUrl(uri, base),
          bandwidth: bw ? parseInt(bw[1], 10) : 0,
          res: res ? res[1] : '',
          codecs: codecs ? codecs[1] : '',
        });
      }
    }
  }
  const isMaster = variants.length > 0;
  return { isMaster, encrypted, variants: isMaster ? variants : [{ url: base, bandwidth: 0, res: '', codecs: '' }] };
}

async function fetchPlaylist(url, referer) {
  let ruleId = null;
  try {
    if (referer) ruleId = await addRefererRule({ urlFilter: url, resourceTypes: ['xmlhttprequest', 'other', 'object'] }, referer);
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally {
    await removeRule(ruleId);
  }
}

// ---------- messaggi dal popup ----------
function safeFilename(name) {
  let n = (name || 'video').replace(/[\\/:*?"<>| -]/g, '_').replace(/^\.+/, '').trim();
  if (n.length > 110) n = n.slice(0, 110);
  if (!/\.[a-z0-9]{2,5}$/i.test(n)) n += '.mp4';
  return n || 'video.mp4';
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'get') {
        const items = await getItems(msg.tabId);
        const jobs = (await chrome.storage.session.get(JOBS_KEY))[JOBS_KEY] || {};
        sendResponse({ ok: true, items, jobs: Object.values(jobs).filter((j) => j.tabId === msg.tabId) });
      } else if (msg.type === 'clear') {
        await setItems(msg.tabId, []);
        await updateBadge(msg.tabId, 0);
        sendResponse({ ok: true });
      } else if (msg.type === 'hls-info') {
        const items = await getItems(msg.tabId);
        const it = items.find((x) => x.id === msg.itemId);
        if (!it) return sendResponse({ ok: false, error: 'item non trovato' });
        if (it.variants && it.variantsStatus === 'ready') return sendResponse({ ok: true, variants: it.variants, encrypted: it.encrypted });
        it.variantsStatus = 'loading';
        await setItems(msg.tabId, items);
        try {
          const text = await fetchPlaylist(it.url, it.pageUrl);
          const parsed = parseM3u8(text, it.url);
          it.variants = parsed.variants;
          it.encrypted = parsed.encrypted;
          it.variantsStatus = 'ready';
          await setItems(msg.tabId, items);
          sendResponse({ ok: true, variants: it.variants, encrypted: it.encrypted });
        } catch (e) {
          it.variantsStatus = 'error';
          await setItems(msg.tabId, items);
          sendResponse({ ok: false, error: String(e && e.message || e) });
        }
      } else if (msg.type === 'download-direct') {
        const items = await getItems(msg.tabId);
        const it = items.find((x) => x.id === msg.itemId);
        if (!it) return sendResponse({ ok: false, error: 'item non trovato' });
        let ruleId = null;
        const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
        const referer = (tab && tab.url) || it.pageUrl;
        const sameHost = referer && (() => { try { return new URL(referer).host === new URL(it.url).host; } catch { return false; } })();
        if (referer && !sameHost) ruleId = await addRefererRule({ urlFilter: it.url, resourceTypes: ['xmlhttprequest', 'media', 'other', 'object', 'main_frame', 'sub_frame'] }, referer);
        const dlId = await chrome.downloads.download({ url: it.url, filename: safeFilename(it.name), saveAs: false, conflictAction: 'uniquify' });
        if (ruleId) pendingRules.set(dlId, ruleId);
        sendResponse({ ok: true, dlId });
      } else if (msg.type === 'download-hls') {
        const items = await getItems(msg.tabId);
        const it = items.find((x) => x.id === msg.itemId);
        if (!it) return sendResponse({ ok: false, error: 'item non trovato' });
        const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
        const referer = (tab && tab.url) || it.pageUrl;
        const jobId = 'hls-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
        const segBase = msg.variantUrl.split('/').slice(0, -1).join('/') + '/';
        const ruleId = referer ? await addRefererRule({ urlFilter: segBase, resourceTypes: ['xmlhttprequest', 'media', 'other', 'object'] }, referer) : null;
        const jobs = (await chrome.storage.session.get(JOBS_KEY))[JOBS_KEY] || {};
        jobs[jobId] = { id: jobId, tabId: msg.tabId, itemId: msg.itemId, filename: safeFilename(msg.filename || it.name), pct: 0, status: 'running', ruleId };
        await chrome.storage.session.set({ [JOBS_KEY]: jobs });
        await ensureOffscreen();
        await chrome.runtime.sendMessage({ type: 'hls-start', job: { id: jobId, variantUrl: msg.variantUrl, filename: jobs[jobId].filename } });
        sendResponse({ ok: true, jobId });
      } else if (msg.type === 'hls-progress') {
        const jobs = (await chrome.storage.session.get(JOBS_KEY))[JOBS_KEY] || {};
        const j = jobs[msg.jobId];
        if (j) {
          j.pct = msg.pct;
          j.note = msg.note || j.note;
          if (msg.pct >= 100) j.status = 'done';
          else if (msg.pct < 0) j.status = 'error';
          if (j.status === 'done' || j.status === 'error') {
            await removeRule(j.ruleId);
            if (Object.values(jobs).every((x) => x.status === 'done' || x.status === 'error')) {
              try { await chrome.offscreen.closeDocument(); } catch { /* ok */ }
            }
          }
          await chrome.storage.session.set({ [JOBS_KEY]: jobs });
        }
        sendResponse({ ok: true });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true; // risposta asincrona
});

let offscreenPromise = null;
async function ensureOffscreen() {
  const has = await chrome.offscreen.hasDocument();
  if (has) return;
  if (!offscreenPromise) {
    offscreenPromise = chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['DOM_PARSER'],
      justification: 'Parsing playlist HLS e conversione dei segmenti TS in file MP4',
    }).finally(() => { offscreenPromise = null; });
  }
  await offscreenPromise;
}
