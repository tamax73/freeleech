// Media Grabber — popup
const qsTab = new URLSearchParams(location.search).get('tabId');

function fmtSize(b) {
  if (!b || b <= 0) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0, n = b;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(n >= 100 ? 0 : 1) + ' ' + u[i];
}
function fmtBw(v) {
  if (!v) return '';
  return (v / 1000).toFixed(0) + ' kbps';
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let currentTabId = null;
let state = { items: [], jobs: [] };

async function send(msg) {
  return chrome.runtime.sendMessage(msg);
}

async function init() {
  let tabId = qsTab ? parseInt(qsTab, 10) : null;
  if (!tabId) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = tab && tab.id;
  }
  if (!tabId) { document.getElementById('empty').classList.remove('hidden'); return; }
  currentTabId = tabId;
  try {
    const tab = await chrome.tabs.get(tabId);
    document.getElementById('page-title').textContent = tab.title || tab.url || '';
    document.getElementById('page-title').title = tab.url || '';
  } catch { /* tab chiuso */ }
  await refresh();
  chrome.runtime.onMessage.addListener((m) => {
    if (m && m.type === 'hls-progress' && currentTabId) refresh();
  });
}

async function refresh() {
  const resp = await send({ type: 'get', tabId: currentTabId });
  if (!resp || !resp.ok) return;
  state = { items: resp.items, jobs: resp.jobs };
  render();
}

function jobsFor(itemId) {
  return state.jobs.filter((j) => j.itemId === itemId);
}

function render() {
  const list = document.getElementById('list');
  list.textContent = '';
  const items = state.items.slice().reverse(); // più recenti prima
  document.getElementById('empty').classList.toggle('hidden', items.length > 0);
  for (const it of items) list.appendChild(renderItem(it));
}

function renderItem(it) {
  const card = el('div', 'item');
  const top = el('div', 'item-top');
  top.appendChild(el('span', 'chip ' + it.kind, it.kind.toUpperCase()));
  top.appendChild(el('span', 'name', it.name));
  card.appendChild(top);

  const metaBits = [];
  if (it.sizeBytes) metaBits.push(fmtSize(it.sizeBytes));
  try { metaBits.push(new URL(it.url).host); } catch { /* ok */ }
  card.appendChild(el('div', 'meta', metaBits.join(' · ')));

  const row = el('div', 'row');
  const job = jobsFor(it.id)[0];

  if (it.kind === 'dash') {
    row.appendChild(el('span', 'status', 'DASH: non supportato nell\'MVP'));
  } else if (it.kind === 'hls') {
    const sel = el('select', 'quality');
    sel.appendChild(el('option', null, 'carico qualità…'));
    sel.disabled = true;
    const btn = el('button', 'btn', 'Scarica MP4');
    btn.disabled = true;
    row.appendChild(sel);
    row.appendChild(btn);
    const statusEl = el('div', 'status', '');
    card.appendChild(row);
    card.appendChild(statusEl);
    if (it.variantsStatus === 'ready' && it.variants) {
      fillVariants(sel, it);
      if (it.encrypted) {
        statusEl.textContent = 'Stream crittografato (AES): non supportato.';
        statusEl.classList.add('err');
      } else {
        btn.disabled = false;
        btn.onclick = async () => {
          btn.disabled = true;
          const r = await send({ type: 'download-hls', tabId: currentTabId, itemId: it.id, variantUrl: sel.value });
          if (!r || !r.ok) { statusEl.textContent = 'Errore: ' + (r && r.error); statusEl.classList.add('err'); btn.disabled = false; }
          else refresh();
        };
      }
    } else if (it.variantsStatus === 'error') {
      statusEl.textContent = 'Playlist non leggibile: ' + (it.lastError || 'riprova');
      statusEl.classList.add('err');
    } else {
      statusEl.textContent = it.variantsStatus === 'loading' ? 'Lettura playlist…' : '';
      send({ type: 'hls-info', tabId: currentTabId, itemId: it.id }).then((r) => {
        if (r && r.ok) refresh();
        else { it.variantsStatus = 'error'; it.lastError = r && r.error; render(); }
      });
    }
    if (job) renderProgress(card, job);
    return card;
  } else {
    const label = it.kind === 'audio' ? 'Scarica audio' : 'Scarica';
    const btn = el('button', 'btn', label);
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Avviato…';
      const r = await send({ type: 'download-direct', tabId: currentTabId, itemId: it.id });
      if (!r || !r.ok) { btn.textContent = 'Errore'; btn.title = (r && r.error) || ''; setTimeout(render, 1500); }
      else { btn.textContent = 'OK ✓'; setTimeout(render, 1200); }
    };
    row.appendChild(btn);
    if (job) renderProgress(row, job);
  }
  card.appendChild(row);
  return card;
}

function fillVariants(sel, it) {
  sel.textContent = '';
  const vs = it.variants.slice().sort((a, b) => b.bandwidth - a.bandwidth);
  for (const v of vs) {
    const label = (v.res ? v.res : (v.bandwidth ? fmtBw(v.bandwidth) : 'auto')) + (v.bandwidth ? ' · ' + fmtBw(v.bandwidth) : '');
    const o = el('option', null, label);
    o.value = v.url;
    sel.appendChild(o);
  }
  sel.disabled = false;
}

function renderProgress(parent, job) {
  const wrap = el('div', '');
  const bar = el('div', 'bar');
  const fill = el('div', '');
  fill.style.width = Math.max(0, Math.min(100, job.pct)) + '%';
  bar.appendChild(fill);
  wrap.appendChild(bar);
  const st = el('div', 'status' + (job.status === 'error' ? ' err' : ''), jobStatusText(job));
  wrap.appendChild(st);
  parent.appendChild(wrap);
}
function jobStatusText(job) {
  if (job.status === 'done') return 'Completato ✓';
  if (job.status === 'error') return 'Errore: ' + (job.note || 'sconosciuto');
  return 'Conversione: ' + job.pct + '%';
}

document.getElementById('clear').onclick = async () => {
  await send({ type: 'clear', tabId: currentTabId });
  refresh();
};

init();
