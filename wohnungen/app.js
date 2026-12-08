// Oberfläche der Wohnungssuche: Formular, Trefferliste, Merkliste, gespeicherte Suchen.
import { applyFilters, sortListings, pricePerSqm, ETAGEN, shareText } from './lib/common.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n, digits = 0) => n == null ? '' : n.toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: digits }) + ' €';
const num = (n) => n == null ? '' : n.toLocaleString('de-DE', { maximumFractionDigits: 2 });

// Eigener Dialog statt prompt()/confirm(): die werden in eingebetteten Ansichten
// (z. B. Home-Assistant-App) oft unterdrückt. text = null → nur Ja/Nein.
function ask(title, text = null, ok = 'OK') {
  return new Promise((resolve) => {
    const d = $('#dialog');
    d.innerHTML = `<form method="dialog"><p><b>${esc(title)}</b></p>
      ${text != null ? `<input name="v" value="${esc(text)}">` : ''}
      <div class="btns"><button value="ok" class="primary">${esc(ok)}</button><button value="cancel" formnovalidate>Abbrechen</button></div></form>`;
    d.onclose = () => resolve(d.returnValue === 'ok' ? (text != null ? d.querySelector('input').value : true) : null);
    d.returnValue = '';
    d.showModal();
    d.querySelector('input')?.select();
  });
}

// ---------- Speicher (nur lokal im Browser) ----------
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('ws.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('ws.' + k, JSON.stringify(v)),
};
let favs = {};                              // gemeinsame Merkliste vom Server: id → { listing, note, addedAt, addedBy, noteBy }
// Pro Benutzer auf dem Server gespeichert; der Browser hält nur eine Kopie (falls der Server kurz weg ist)
let hidden = new Set(store.get('hidden', []));
let saved = store.get('saved', []);         // [{ name, query, lastRun, lastCount, lastNew }]
let seen = store.get('seen', {});           // searchKey → [ids]
let userLoaded = false;
let syncTimer = null;

function persist() {
  store.set('hidden', [...hidden]);
  store.set('saved', saved);
  store.set('seen', seen);
  if (!userLoaded) return; // erst nach dem Laden vom Server zurückschreiben
  clearTimeout(syncTimer);
  syncTimer = setTimeout(pushUserData, 600);
}

async function pushUserData() {
  clearTimeout(syncTimer);
  syncTimer = null;
  try {
    await fetch('api/benutzer', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ saved, hidden: [...hidden], seen }),
    });
  } catch { /* nächster Versuch bei der nächsten Änderung */ }
}

// Mehrere gleichzeitige Aufrufe (Start, Tab-Wechsel, Zurückkehren) teilen sich eine Abfrage,
// sonst könnte eine spätere Antwort die eben übernommenen Daten überschreiben
let userLoading = null;
function loadUserData() {
  userLoading ||= fetchUserData().finally(() => { userLoading = null; });
  return userLoading;
}

async function fetchUserData() {
  try {
    if (syncTimer) await pushUserData(); // eigene Änderungen zuerst sichern
    const res = await fetch('api/benutzer');
    if (!res.ok) return;
    const d = await res.json();
    const firstTime = !store.get('migrated', false);
    if (firstTime) {
      // Einmalig: was bisher nur in diesem Browser lag, mit dem Server zusammenführen
      const queries = new Set(d.saved.map((s) => s.query));
      d.saved.push(...saved.filter((s) => !queries.has(s.query)));
      d.hidden = [...new Set([...d.hidden, ...hidden])];
    }
    // "gesehen" darf immer zusammengeführt werden (schadet nie)
    for (const [k, ids] of Object.entries(seen)) d.seen[k] = [...new Set([...(d.seen[k] || []), ...ids])].slice(-1500);
    saved = d.saved;
    hidden = new Set(d.hidden);
    seen = d.seen;
    userLoaded = true;
    store.set('migrated', true);
    persist();
    if (currentTab() === 'suchen') renderSaved(); else if (currentTab() === 'suche' && state.data) render();
  } catch { /* Server nicht erreichbar – lokale Kopie wird benutzt */ }
}

const SOURCE_NAMES = { immoscout: 'ImmoScout24', kleinanzeigen: 'Kleinanzeigen' };
let state = { data: null, newIds: new Set(), loading: false };

// ---------- Formular ----------
const form = $('#form');
const FIELDS = ['ort', 'radius', 'angebot', 'objekt', 'preisMin', 'preisMax', 'flaecheMin', 'flaecheMax', 'zimmerMin', 'zimmerMax', 'stichwort', 'ohne', 'nurPrivat', 'tausch', 'seiten'];

function formQuery() {
  const fd = new FormData(form);
  const q = new URLSearchParams();
  for (const k of FIELDS) {
    const v = (fd.get(k) ?? '').toString().trim();
    if (v) q.set(k, v);
  }
  const quellen = fd.getAll('quelle');
  if (quellen.length) q.set('quellen', quellen.join(','));
  const etagen = fd.getAll('etage');
  if (etagen.length && fd.get('objekt') === 'wohnung') q.set('etage', etagen.join(','));
  return q;
}

function fillForm(q) {
  for (const k of FIELDS) {
    const els = form.elements[k];
    if (!els) continue;
    const v = q.get(k) ?? '';
    if (els instanceof RadioNodeList) { for (const r of els) r.checked = r.value === v || (!v && r.defaultChecked); }
    else if (els.type === 'checkbox') els.checked = v === '1';
    else if (els.tagName === 'SELECT') els.value = v || [...els.options].find((o) => o.defaultSelected)?.value;
    else els.value = v;
  }
  const quellen = (q.get('quellen') || Object.keys(SOURCE_NAMES).join(',')).split(',');
  form.querySelectorAll('input[name=quelle]').forEach((cb) => { cb.checked = quellen.includes(cb.value); });
  const etagen = (q.get('etage') || '').split(',');
  form.querySelectorAll('input[name=etage]').forEach((cb) => { cb.checked = etagen.includes(cb.value); });
  toggleEtagen();
}

// Etagentyp gibt es nur bei Wohnungen
function toggleEtagen() {
  $('#etagen').hidden = form.elements.objekt.value !== 'wohnung';
}

// Suchschlüssel ohne Feinfilter: daran hängen "gesehen"-Markierungen
function searchKey(q) {
  return ['ort', 'radius', 'angebot', 'objekt'].map((k) => (q.get(k) || '').toLowerCase()).join('|');
}

$('#etagen').innerHTML = '<span class="lbl">Etagentyp <span class="muted">· nichts gewählt = alle</span></span><div class="chips">' + ETAGEN
  .map((e) => `<label class="chip"><input type="checkbox" name="etage" value="${e.key}"><span>${e.label}</span></label>`).join('') + '</div>';
form.addEventListener('change', (e) => { if (e.target.name === 'objekt') toggleEtagen(); });

$('#quellen').innerHTML = Object.entries(SOURCE_NAMES)
  .map(([id, name]) => `<label class="cell"><span><i class="dot src-${id}"></i>${name}</span><input type="checkbox" name="quelle" value="${id}" checked></label>`).join('');

// ---------- Suche ----------
async function search({ fresh = false, quiet = false } = {}) {
  const q = formQuery();
  if (!q.get('ort')) { $('#status').innerHTML = '<p class="card warn">Bitte einen Ort oder eine PLZ eingeben.</p>'; return; }
  if (fresh) q.set('frisch', '1');
  history.replaceState(null, '', '?' + new URLSearchParams([...q].filter(([k]) => k !== 'frisch')) + '#suche');
  state.loading = true;
  $('#go').disabled = true;
  if (!quiet) $('#status').innerHTML = '<p class="card loading">Portale werden abgefragt … das dauert ein paar Sekunden.</p>';
  try {
    const res = await fetch('api/search?' + q);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const key = searchKey(q);
    const before = new Set(seen[key] || []);
    const isFirst = !seen[key];
    state.newIds = new Set(isFirst ? [] : data.listings.map((l) => l.id).filter((id) => !before.has(id)));
    delete seen[key]; // neu einsortieren: zuletzt benutzte Suche steht hinten
    seen[key] = [...new Set([...before, ...data.listings.map((l) => l.id)])].slice(-1500);
    for (const k of Object.keys(seen).slice(0, -12)) delete seen[k]; // höchstens 12 Suchen merken
    persist();
    state.data = data;
    updateSaved(q, data);
    render();
    if (quiet && state.newIds.size) notify(state.newIds.size, data);
    if (!quiet && innerWidth < 700) $('#status').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    $('#status').innerHTML = `<p class="card error">Suche fehlgeschlagen: ${esc(e.message)}</p>`
      + (location.protocol === 'file:' || /github\.io$/.test(location.hostname)
        ? '<p class="card warn">Die App braucht den mitgelieferten Server (<code>npm run wohnungen</code>), weil die Portale nicht direkt aus dem Browser abgefragt werden können.</p>' : '');
  } finally {
    state.loading = false;
    $('#go').disabled = false;
  }
}

function sourceSummary(data) {
  return data.sources.map((s) => s.ok
    ? `<span class="src ok src-${s.id}"><b>${esc(s.name)}</b> ${s.count} geladen${s.total > s.count ? ` (von ${num(s.total)})` : ''} · <a href="${esc(s.url)}" target="_blank" rel="noopener">im Portal öffnen ↗</a></span>`
    : `<span class="src fail"><b>${esc(s.name)}</b> nicht erreichbar: ${esc(s.error)}</span>`).join('');
}

function visibleListings() {
  const d = state.data;
  if (!d) return [];
  let list = applyFilters(d.listings, { ...d.criteria, stichwort: $('#filter').value });
  if (!$('#show-hidden').checked) list = list.filter((l) => !hidden.has(l.id));
  if ($('#only-new').checked) list = list.filter((l) => state.newIds.has(l.id));
  return sortListings(list, $('#sort').value);
}

function render() {
  const d = state.data;
  if (!d) return;
  const list = visibleListings();
  const nNew = d.listings.filter((l) => state.newIds.has(l.id)).length;
  const prices = list.map(pricePerSqm).filter(Boolean).sort((a, b) => a - b);
  const median = prices.length ? prices[Math.floor(prices.length / 2)] : null;
  $('#status').innerHTML = `<div class="card summary">
      <div><b>${list.length}</b> Angebote in ${esc(d.location.city || d.criteria.ort)} (+${d.criteria.radius} km)
        ${nNew ? `· <span class="badge new">${nNew} neu</span>` : ''}
        ${median ? `· Median ${eur(median, 2)}/m²` : ''}
        <span class="muted small">· Stand ${new Date(d.fetchedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>
        <button type="button" class="link" id="refresh">↻ neu laden</button></div>
      <div class="sources">${sourceSummary(d)}</div>
    </div>`;
  $('#refresh').onclick = () => search({ fresh: true });
  $('#toolbar').hidden = false;
  $('#results').innerHTML = list.length ? list.map((l) => card(l, median)).join('')
    : '<p class="card muted">Keine Treffer – Filter lockern oder Umkreis vergrößern.</p>';
  renderMorePortals(d.criteria);
  if (sel.on && sel.scope === 'suche') updateSelbar();
}

function card(l, median) {
  const ppm = pricePerSqm(l);
  const fav = !!favs[l.id];
  const cheap = median && ppm && ppm < median * 0.85;
  const date = l.published ? relTime(l.published) : l.publishedText;
  const also = (l.alsoOn || []).map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener" class="tag src-${a.source}">auch bei ${esc(SOURCE_NAMES[a.source] || a.source)}</a>`).join('');
  const picked = sel.on && sel.ids.has(l.id);
  return `<article class="item card${hidden.has(l.id) ? ' is-hidden' : ''}${picked ? ' selected' : ''}" data-id="${esc(l.id)}">
    <a class="thumb" href="${esc(l.url)}" target="_blank" rel="noopener">
      ${l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'noimg',textContent:'🏠'}))">` : '<span class="noimg">🏠</span>'}
      <span class="tag src src-${l.source}">${esc(SOURCE_NAMES[l.source] || l.source)}</span>
      ${state.newIds.has(l.id) ? '<span class="badge new corner">NEU</span>' : ''}
      <span class="check" aria-hidden="true"></span>
    </a>
    <div class="body">
      <div class="price">${l.price != null ? eur(l.price) : esc(l.priceText || 'Preis auf Anfrage')}
        ${l.angebot === 'miete' && l.price ? '<span class="muted small">/Monat</span>' : ''}
        ${/VB/.test(l.priceText || '') ? '<span class="muted small">VB</span>' : ''}</div>
      <div class="facts">
        ${l.area ? `<span>${num(l.area)} m²</span>` : ''}
        ${l.rooms ? `<span>${num(l.rooms)} Zi.</span>` : ''}
        ${ppm ? `<span class="${cheap ? 'good' : ''}" title="${cheap ? 'deutlich unter dem Median dieser Suche' : ''}">${eur(ppm, 2)}/m²</span>` : ''}
      </div>
      <h3><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a></h3>
      <div class="muted small">📍 ${esc(l.address || '–')}</div>
      <div class="meta small">
        ${date ? `<span>🕒 ${esc(date)}</span>` : ''}
        ${l.provider ? `<span>${l.private ? '👤' : '🏢'} ${esc(l.provider)}</span>` : ''}
        ${(l.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        ${also}
      </div>
      ${favs[l.id]?.addedBy ? `<div class="muted small">★ gemerkt von ${esc(favs[l.id].addedBy)}</div>` : ''}
      ${favs[l.id]?.note ? `<div class="note small">📝 ${esc(favs[l.id].note)}${favs[l.id].noteBy ? ` <span class="muted">– ${esc(favs[l.id].noteBy)}</span>` : ''}</div>` : ''}
      <div class="btns">
        <button type="button" data-act="fav" class="${fav ? 'on' : ''}">${fav ? '★ gemerkt' : '☆ merken'}</button>
        ${fav ? '<button type="button" data-act="note">📝 Notiz</button>' : ''}
        <button type="button" data-act="hide">${hidden.has(l.id) ? 'einblenden' : 'ausblenden'}</button>
        ${l.lat ? `<a class="btn" href="https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lon}#map=15/${l.lat}/${l.lon}" target="_blank" rel="noopener">Karte</a>`
          : `<a class="btn" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(l.address || '')}" target="_blank" rel="noopener">Karte</a>`}
      </div>
    </div>
  </article>`;
}

function relTime(iso) {
  const diff = (Date.now() - new Date(iso)) / 1000;
  if (diff < 3600) return `vor ${Math.max(1, Math.round(diff / 60))} Min.`;
  if (diff < 86400) return `vor ${Math.round(diff / 3600)} Std.`;
  if (diff < 86400 * 2) return 'gestern';
  if (diff < 86400 * 31) return `vor ${Math.round(diff / 86400)} Tagen`;
  return new Date(iso).toLocaleDateString('de-DE');
}

// Portale ohne automatische Abfrage: direkt mit dem Ort verlinken
function renderMorePortals(c) {
  const links = [
    ['Immowelt', `https://www.immowelt.de/classified-search?distributionTypes=${c.angebot === 'kauf' ? 'Buy' : 'Rent'}&estateTypes=${c.objekt === 'haus' ? 'House' : 'Apartment'}`],
    ['Ohne-Makler', `https://www.ohne-makler.net/immobilien/${c.objekt}-${c.angebot === 'kauf' ? 'kaufen' : 'mieten'}/`],
    c.angebot === 'miete' && c.objekt === 'wohnung' && ['WG-Gesucht (Wohnungen)', 'https://www.wg-gesucht.de/'],
    ['Immobilienportal der Sparkassen', `https://immobilien.sparkasse.de/`],
  ].filter(Boolean);
  $('#more-portals').innerHTML = `<div class="card muted small">Weitere Portale (können nicht automatisch abgefragt werden – Ort dort eingeben):
    ${links.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${n} ↗</a>`).join(' · ')}</div>`;
}

// ---------- Aktionen auf Karten ----------
function findListing(id) {
  return state.data?.listings.find((l) => l.id === id) || favs[id]?.listing;
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('[data-id]').dataset.id;
  const act = btn.dataset.act;
  if (act === 'fav') {
    btn.disabled = true;
    if (favs[id]) await favApi('DELETE', id);
    else await favApi('PUT', id, { listing: findListing(id) });
  } else if (act === 'note') {
    const note = await ask('Notiz zu diesem Angebot (für alle sichtbar, z. B. Besichtigung, Telefonnummer):', favs[id]?.note || '', 'Speichern');
    if (note == null || !favs[id]) return;
    await favApi('PUT', id, { note: note.trim() });
  } else if (act === 'hide') {
    hidden.has(id) ? hidden.delete(id) : hidden.add(id);
    persist();
  }
  updateFavCount();
  if (currentTab() === 'merkliste') renderFavs(); else render();
});

// ---------- Mehrfachauswahl: Teilen, Excel, Merken, Ausblenden, Entfernen ----------
const sel = { on: false, scope: 'suche', ids: new Set() };

function selectableListings() {
  return sel.scope === 'merkliste'
    ? Object.values(favs).sort((a, b) => b.addedAt.localeCompare(a.addedAt)).map((f) => f.listing)
    : visibleListings();
}
function selectedListings() {
  const out = new Map(); // jedes Angebot nur einmal, auch wenn es doppelt in der Liste steht
  for (const l of selectableListings()) if (sel.ids.has(l.id) && !out.has(l.id)) out.set(l.id, l);
  return [...out.values()];
}

function startSelect(scope) {
  Object.assign(sel, { on: true, scope, ids: new Set() });
  document.body.classList.add('selecting');
  document.querySelectorAll('#selbar [data-scope]').forEach((b) => { b.hidden = b.dataset.scope !== scope; });
  $('#selbar').hidden = false;
  updateSelbar();
  document.querySelectorAll('.item.selected').forEach((el) => el.classList.remove('selected'));
}

function endSelect() {
  sel.on = false;
  sel.ids.clear();
  document.body.classList.remove('selecting');
  $('#selbar').hidden = true;
  document.querySelectorAll('.item.selected').forEach((el) => el.classList.remove('selected'));
}

function updateSelbar() {
  const all = new Set(selectableListings().map((l) => l.id));
  for (const id of [...sel.ids]) if (!all.has(id)) sel.ids.delete(id); // weggefilterte nicht mitzählen
  const n = sel.ids.size;
  $('#sel-count').textContent = n ? `${n} ausgewählt` : 'Angebote antippen';
  $('#sel-all').textContent = n && n === all.size ? 'Keine auswählen' : 'Alle auswählen';
  document.querySelectorAll('#selbar [data-sel]').forEach((b) => { b.disabled = !n; });
}

document.querySelectorAll('.select-btn').forEach((b) => b.addEventListener('click', () => startSelect(b.dataset.select)));
$('#sel-done').onclick = endSelect;
$('#sel-all').onclick = () => {
  const all = selectableListings();
  const none = all.length > 0 && all.every((l) => sel.ids.has(l.id));
  sel.ids = new Set(none ? [] : all.map((l) => l.id));
  document.querySelectorAll('.item[data-id]').forEach((el) => el.classList.toggle('selected', sel.ids.has(el.dataset.id)));
  updateSelbar();
};

// Im Auswahlmodus markiert ein Tippen auf die Karte, statt Links oder Knöpfe auszulösen
document.addEventListener('click', (e) => {
  if (!sel.on) return;
  const item = e.target.closest('.item[data-id]');
  if (!item || !item.closest(sel.scope === 'merkliste' ? '#favs' : '#results')) return;
  e.preventDefault();
  e.stopPropagation();
  const id = item.dataset.id;
  sel.ids.has(id) ? sel.ids.delete(id) : sel.ids.add(id);
  item.classList.toggle('selected', sel.ids.has(id));
  updateSelbar();
}, true);

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // ohne HTTPS (z. B. http://homeassistant.local) gibt es keine Zwischenablage-API
    const ta = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

async function shareSelected() {
  const list = selectedListings();
  const text = shareText(list);
  if (navigator.share) {
    try {
      await navigator.share({ title: `${list.length} Angebote`, text });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return; // vom Benutzer abgebrochen
      // z. B. in der Home-Assistant-Ansicht nicht erlaubt → eigene Auswahl zeigen
    }
  }
  const d = $('#dialog');
  const enc = encodeURIComponent(text);
  d.innerHTML = `<form method="dialog" class="share">
      <p><b>${list.length} Angebot${list.length === 1 ? '' : 'e'} teilen</b></p>
      <textarea readonly rows="7">${esc(text)}</textarea>
      <div class="share-targets">
        <button type="button" data-share="copy">📋<span>Kopieren</span></button>
        <a href="https://wa.me/?text=${enc}" target="_blank" rel="noopener">💬<span>WhatsApp</span></a>
        <a href="mailto:?subject=${encodeURIComponent(`${list.length} Wohnungsangebote`)}&body=${enc}">✉️<span>E-Mail</span></a>
        <a href="sms:?&body=${enc}">💭<span>SMS</span></a>
      </div>
      <div class="btns"><button value="ok" class="primary">Fertig</button></div>
    </form>`;
  d.querySelector('[data-share=copy]').onclick = async (ev) => {
    const btn = ev.currentTarget;
    const ok = await copyText(text);
    btn.querySelector('span').textContent = ok ? 'Kopiert ✓' : 'Nicht möglich';
  };
  d.showModal();
}

async function exportSelected() {
  const list = selectedListings();
  try {
    const res = await fetch('api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: list.map((l) => ({ listing: l, fav: favs[l.id] ? { addedBy: favs[l.id].addedBy, note: favs[l.id].note } : undefined })) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const a = Object.assign(document.createElement('a'), { href: data.url, download: data.filename });
    document.body.append(a);
    a.click();
    a.remove();
    const d = $('#dialog');
    d.innerHTML = `<form method="dialog"><p><b>Excel-Liste ist fertig</b><br>${data.count} Angebote mit allen Daten, Links und Notizen.</p>
      <p class="small"><a href="${esc(data.url)}" download="${esc(data.filename)}" target="_blank">Startet der Download nicht? Hier tippen.</a></p>
      <div class="btns"><button value="ok" class="primary">OK</button></div></form>`;
    d.showModal();
  } catch (e) {
    await ask(`Excel-Liste konnte nicht erstellt werden: ${e.message}`);
  }
}

async function favSelected(add) {
  const list = selectedListings();
  if (!add && !(await ask(`${list.length} Angebot${list.length === 1 ? '' : 'e'} aus der gemeinsamen Merkliste entfernen?`, null, 'Entfernen'))) return;
  const todo = [...new Map(list.filter((l) => !add || !favs[l.id]).map((l) => [l.id, l])).values()];
  let n = 0;
  for (const l of todo) {
    if (todo.length > 5) toast(`${add ? 'Merke' : 'Entferne'} … ${n + 1} von ${todo.length}`);
    if (await favApi(add ? 'PUT' : 'DELETE', l.id, add ? { listing: l } : undefined)) n++;
    else break;
  }
  updateFavCount();
  endSelect();
  if (currentTab() === 'merkliste') renderFavs(); else render();
  toast(add ? `${n} Angebot${n === 1 ? '' : 'e'} gemerkt` : `${n} entfernt`);
}

function hideSelected() {
  const list = selectedListings();
  list.forEach((l) => hidden.add(l.id));
  persist();
  endSelect();
  render();
  toast(`${list.length} ausgeblendet – über „ausgeblendete“ wieder sichtbar`);
}

$('#selbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sel]');
  if (!b || b.disabled) return;
  ({ share: shareSelected, excel: exportSelected, fav: () => favSelected(true), unfav: () => favSelected(false), hide: hideSelected })[b.dataset.sel]();
});

// ---------- Gemeinsame Merkliste (liegt auf dem Server) ----------
async function favApi(method, id, body) {
  try {
    const res = await fetch(id ? `api/merkliste/${encodeURIComponent(id)}` : 'api/merkliste', {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    favs = data.items;
    return true;
  } catch (e) {
    await ask(`Merkliste konnte nicht gespeichert werden: ${e.message}`);
    return false;
  }
}

async function loadFavs() {
  try {
    const res = await fetch('api/merkliste');
    if (!res.ok) return;
    favs = (await res.json()).items;
    await migrateLocalFavs();
    updateFavCount();
    if (currentTab() === 'merkliste') renderFavs(); else if (state.data) render();
  } catch { /* Server kurz nicht erreichbar – beim nächsten Mal */ }
}

// Früher lag die Merkliste im Browser: einmalig auf den Server übertragen
async function migrateLocalFavs() {
  const local = store.get('favs', null);
  if (!local) return;
  for (const [id, f] of Object.entries(local)) {
    if (!favs[id] && f.listing) await favApi('PUT', id, { listing: f.listing, ...(f.note ? { note: f.note } : {}) });
  }
  localStorage.removeItem('ws.favs');
}

// Änderungen der anderen sehen: beim Zurückkehren zur Seite und jede Minute
document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadFavs(); loadUserData(); } });
setInterval(() => { if (!document.hidden) loadFavs(); }, 60e3);

function updateFavCount() {
  const n = Object.keys(favs).length;
  $('#fav-count').textContent = n || '';
}

function renderFavs() {
  const items = Object.values(favs).sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  $('#fav-toolbar').hidden = !items.length;
  $('#favs').innerHTML = (items.length
    ? items.map((f) => card(f.listing)).join('')
    : '<p class="card muted">Noch nichts gemerkt. In der Suche bei einem Angebot auf „☆ merken“ tippen – die Merkliste ist für alle gemeinsam.</p>');
  if (sel.on && sel.scope === 'merkliste') updateSelbar();
}

// ---------- Gespeicherte Suchen ----------
function describe(q) {
  const parts = [`${q.get('objekt') === 'haus' ? 'Haus' : 'Wohnung'} ${q.get('angebot') === 'kauf' ? 'kaufen' : 'mieten'}`, `${q.get('ort')} +${q.get('radius') || 10} km`];
  if (q.get('preisMin') || q.get('preisMax')) parts.push(`${q.get('preisMin') || 0}–${q.get('preisMax') || '∞'} €`);
  if (q.get('flaecheMin')) parts.push(`ab ${q.get('flaecheMin')} m²`);
  if (q.get('zimmerMin')) parts.push(`ab ${q.get('zimmerMin')} Zi.`);
  if (q.get('etage')) parts.push(q.get('etage').split(',').map((k) => ETAGEN.find((e) => e.key === k)?.label).filter(Boolean).join(', '));
  return parts.join(' · ');
}

$('#save-search').onclick = async () => {
  const q = formQuery();
  if (!q.get('ort')) return ask('Bitte zuerst einen Ort eingeben.');
  const name = (await ask('Name für diese Suche:', describe(q), 'Speichern'))?.trim();
  if (!name) return;
  saved = saved.filter((s) => s.query !== q.toString());
  saved.unshift({ name, query: q.toString(), lastRun: null, lastCount: null, lastNew: 0 });
  persist();
  if (state.data) updateSaved(q, state.data);
  $('#save-search').textContent = '★ gespeichert';
  setTimeout(() => { $('#save-search').textContent = '☆ Speichern'; }, 2000);
};

function updateSaved(q, data) {
  const s = saved.find((x) => x.query === new URLSearchParams([...q].filter(([k]) => k !== 'frisch')).toString());
  if (!s) return;
  s.lastRun = data.fetchedAt;
  s.lastCount = data.listings.length;
  s.lastNew = state.newIds.size;
  persist();
}

function renderSaved() {
  $('#saved').innerHTML = saved.length ? saved.map((s, i) => {
    const q = new URLSearchParams(s.query);
    return `<div class="card saved">
      <div class="grow"><b>${esc(s.name)}</b><div class="muted small">${esc(describe(q))}</div>
        ${s.lastRun ? `<div class="muted small">Zuletzt ${new Date(s.lastRun).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}: ${s.lastCount} Treffer${s.lastNew ? `, <span class="badge new">${s.lastNew} neu</span>` : ''}</div>` : ''}</div>
      <button type="button" class="primary" data-run="${i}">Suchen</button>
      <button type="button" data-del="${i}" title="Löschen">🗑</button>
    </div>`;
  }).join('') : '<p class="card muted">Noch keine Suche gespeichert. Formular ausfüllen und „☆ Speichern“ tippen.</p>';
}

$('#saved').addEventListener('click', async (e) => {
  const run = e.target.closest('[data-run]');
  const del = e.target.closest('[data-del]');
  if (run) {
    fillForm(new URLSearchParams(saved[+run.dataset.run].query));
    location.hash = '#suche';
    search();
  } else if (del && await ask('Diese gespeicherte Suche löschen?', null, 'Löschen')) {
    saved.splice(+del.dataset.del, 1);
    persist();
    renderSaved();
  }
});

// ---------- Automatisch aktualisieren ----------
let timer = null;
$('#auto').onchange = async (e) => {
  clearInterval(timer);
  if (!e.target.checked) return;
  if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  timer = setInterval(() => { if (!state.loading) search({ fresh: true, quiet: true }); }, 10 * 60e3);
};

function notify(n, data) {
  document.title = `(${n} neu) Wohnungssuche`;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const first = data.listings.find((l) => state.newIds.has(l.id));
  const n1 = new Notification(`${n} neue${n === 1 ? 's' : ''} Angebot${n === 1 ? '' : 'e'}`, {
    body: first ? `${first.title}\n${first.price ? eur(first.price) : ''} ${first.area ? num(first.area) + ' m²' : ''}` : '',
    icon: 'icon.svg',
    tag: 'wohnungssuche',
  });
  n1.onclick = () => { window.focus(); n1.close(); };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = 'Wohnungssuche'; });

// ---------- Navigation ----------
function currentTab() { return (location.hash || '#suche').slice(1); }
function showTab() {
  if (sel.on && sel.scope !== currentTab()) endSelect();
  const tab = ['suche', 'merkliste', 'suchen'].includes(currentTab()) ? currentTab() : 'suche';
  for (const t of ['suche', 'merkliste', 'suchen']) $(`#tab-${t}`).hidden = t !== tab;
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  // sofort mit dem bekannten Stand zeigen, dann frisch vom Server holen (Änderungen anderer Geräte)
  if (tab === 'merkliste') { renderFavs(); loadFavs(); }
  if (tab === 'suchen') { renderSaved(); loadUserData(); }
  if (tab === 'suche') render();
}
window.addEventListener('hashchange', showTab);

form.addEventListener('submit', (e) => { e.preventDefault(); search(); });
['filter', 'sort', 'only-new', 'show-hidden'].forEach((id) => $('#' + id).addEventListener('input', render));

// Start: Suche aus der Adresszeile übernehmen (Lesezeichen / geteilter Link)
const startQ = new URLSearchParams(location.search);
fillForm(startQ);
updateFavCount();
showTab();
loadFavs();
loadUserData();
if (startQ.get('ort')) search();
