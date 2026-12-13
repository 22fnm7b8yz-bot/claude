// Oberfläche der Autosuche: Formular, Trefferliste, Vergleich, gemeinsame Merkliste, Auswahl mit Excel-Export.
import {
  applyFilters, sortListings, shareText, fmtMonth, fuelLabel, gearLabel, kmPerYear,
  compareRows, compareEquipment, compareText, MARKEN, KRAFTSTOFFE, GETRIEBE, KAROSSERIEN, PREIS_BEWERTUNG, markeName,
} from './lib/common.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => (n == null ? '' : `${n.toLocaleString('de-DE')} €`);
const de = (n) => (n == null ? '' : n.toLocaleString('de-DE'));
const SOURCE_NAMES = { autoscout: 'AutoScout24', kleinanzeigen: 'Kleinanzeigen' };
const MAX_COMPARE = 8;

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

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---------- Speicher im Browser (nur der Vergleich; die Merkliste liegt auf dem Server) ----------
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('autos.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('autos.' + k, JSON.stringify(v)); } catch { /* voll */ } },
};
let compare = store.get('vergleich', []); // [listing] – mit nachgeladenen Details
let favs = {};                           // id → { listing, note, addedAt, addedBy, noteBy }
const state = { data: null, loading: false };

// ---------- Formular ----------
const form = $('#form');
const FIELDS = ['marke', 'modell', 'ort', 'radius', 'preisMin', 'preisMax', 'ezMin', 'ezMax', 'kmMax', 'psMin', 'psMax', 'stichwort', 'ohne', 'nurPrivat', 'seiten'];
const CHIPS = { kraftstoff: KRAFTSTOFFE, getriebe: GETRIEBE, karosserie: KAROSSERIEN };

$('#marke').insertAdjacentHTML('beforeend', MARKEN.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join(''));
const chipLabels = { kraftstoff: 'Kraftstoff', getriebe: 'Getriebe', karosserie: 'Karosserie' };
for (const [name, list] of Object.entries(CHIPS)) {
  $('#' + name).innerHTML = `<span class="lbl">${chipLabels[name]} <span class="muted">· nichts gewählt = alle</span></span><div class="chips">${list
    .map((x) => `<label class="chip"><input type="checkbox" name="${name}" value="${x.key}"><span>${esc(x.label)}</span></label>`).join('')}</div>`;
}
$('#quellen').innerHTML = Object.entries(SOURCE_NAMES)
  .map(([id, n]) => `<label class="cell"><span><i class="dot src-${id}"></i>${n}</span><input type="checkbox" name="quelle" value="${id}" checked></label>`).join('');

function formQuery() {
  const fd = new FormData(form);
  const q = new URLSearchParams();
  for (const k of FIELDS) {
    const v = (fd.get(k) ?? '').toString().trim();
    if (v) q.set(k, v);
  }
  for (const k of Object.keys(CHIPS)) if (fd.getAll(k).length) q.set(k, fd.getAll(k).join(','));
  const quellen = fd.getAll('quelle');
  if (quellen.length && quellen.length < Object.keys(SOURCE_NAMES).length) q.set('quellen', quellen.join(','));
  return q;
}

function fillForm(q) {
  for (const k of FIELDS) {
    const el = form.elements[k];
    if (!el) continue;
    const v = q.get(k) ?? '';
    if (el.type === 'checkbox') el.checked = v === '1';
    else if (el.tagName === 'SELECT') el.value = v || [...el.options].find((o) => o.defaultSelected)?.value || '';
    else el.value = v;
  }
  for (const k of Object.keys(CHIPS)) {
    const vals = (q.get(k) || '').split(',');
    form.querySelectorAll(`input[name=${k}]`).forEach((cb) => { cb.checked = vals.includes(cb.value); });
  }
  const quellen = (q.get('quellen') || Object.keys(SOURCE_NAMES).join(',')).split(',');
  form.querySelectorAll('input[name=quelle]').forEach((cb) => { cb.checked = quellen.includes(cb.value); });
  loadModels();
}

// Modell-Vorschläge zur gewählten Marke (von Kleinanzeigen, mit Anzahl der Anzeigen)
async function loadModels() {
  const marke = form.elements.marke.value;
  $('#modelle').innerHTML = '';
  if (!marke) return;
  try {
    const res = await fetch(`api/modelle?marke=${encodeURIComponent(marke)}`);
    const list = res.ok ? await res.json() : [];
    if (form.elements.marke.value !== marke) return;
    $('#modelle').innerHTML = list
      .filter((m) => !/^weitere /i.test(m.name))
      .sort((a, b) => b.count - a.count)
      .map((m) => `<option value="${esc(m.name)}">${m.count ? `${de(m.count)} Anzeigen` : ''}</option>`).join('');
  } catch { /* ohne Vorschläge geht es auch */ }
}
form.elements.marke.addEventListener('change', loadModels);

$('#reset').onclick = () => {
  fillForm(new URLSearchParams());
  history.replaceState(null, '', location.pathname + '#suche');
};

// ---------- Suche ----------
async function search({ fresh = false } = {}) {
  const q = formQuery();
  if (!q.get('marke') && !q.get('modell') && !q.get('stichwort')) {
    $('#status').innerHTML = '<p class="card warn">Bitte eine Marke wählen oder ein Modell eingeben.</p>';
    return;
  }
  if (fresh) q.set('frisch', '1');
  history.replaceState(null, '', '?' + new URLSearchParams([...q].filter(([k]) => k !== 'frisch')) + '#suche');
  state.loading = true;
  $('#go').disabled = true;
  $('#status').innerHTML = '<p class="card loading">Portale werden abgefragt … das dauert ein paar Sekunden.</p>';
  try {
    const res = await fetch('api/search?' + q);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    state.data = data;
    render();
    if (innerWidth < 700) $('#status').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    $('#status').innerHTML = `<p class="card error">Suche fehlgeschlagen: ${esc(e.message)}</p>`
      + (location.protocol === 'file:' || /github\.io$/.test(location.hostname)
        ? '<p class="card warn">Die App braucht den mitgelieferten Server (<code>npm run autos</code>), weil die Portale nicht direkt aus dem Browser abgefragt werden können.</p>' : '');
  } finally {
    state.loading = false;
    $('#go').disabled = false;
  }
}

function sourceSummary(data) {
  return data.sources.map((s) => (s.ok
    ? `<span class="src ok"><b>${esc(s.name)}</b> ${s.count} geladen${s.total > s.count ? ` (von ${de(s.total)})` : ''} · <a href="${esc(s.url)}" target="_blank" rel="noopener">im Portal öffnen ↗</a></span>`
    : `<span class="src fail"><b>${esc(s.name)}</b>: ${esc(s.error)}</span>`)).join('');
}

function visibleListings() {
  const d = state.data;
  if (!d) return [];
  return sortListings(applyFilters(d.listings, { ...d.criteria, stichwort: $('#filter').value, ohne: d.criteria.ohne }), $('#sort').value);
}

function render() {
  const d = state.data;
  if (!d) return;
  const list = visibleListings();
  const prices = list.map((l) => l.price).filter(Boolean).sort((a, b) => a - b);
  const median = prices.length ? prices[Math.floor(prices.length / 2)] : null;
  const what = [markeName(d.criteria.marke), d.criteria.modell].filter(Boolean).join(' ') || d.criteria.stichwort;
  const where = d.location ? ` in ${esc(d.location.city || d.criteria.ort)} (+${d.criteria.radius} km)` : ' in ganz Deutschland';
  $('#status').innerHTML = `<div class="card summary">
      <div><b>${list.length}</b> × ${esc(what)}${where}
        ${median ? `· Median ${eur(median)}` : ''}
        <span class="muted small">· Stand ${new Date(d.fetchedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>
        <button type="button" class="link" id="refresh">↻ neu laden</button></div>
      <div class="sources">${sourceSummary(d)}</div>
    </div>`;
  $('#refresh').onclick = () => search({ fresh: true });
  $('#toolbar').hidden = false;
  $('#results').innerHTML = list.length ? list.map((l) => card(l)).join('')
    : '<p class="card muted">Keine Treffer – Filter lockern oder Umkreis vergrößern.</p>';
  renderMorePortals(d.criteria);
  if (sel.on && sel.scope === 'suche') updateSelbar();
}

function relTime(iso) {
  const diff = (Date.now() - new Date(iso)) / 1000;
  if (diff < 3600) return `vor ${Math.max(1, Math.round(diff / 60))} Min.`;
  if (diff < 86400) return `vor ${Math.round(diff / 3600)} Std.`;
  if (diff < 86400 * 2) return 'gestern';
  if (diff < 86400 * 31) return `vor ${Math.round(diff / 86400)} Tagen`;
  return new Date(iso).toLocaleDateString('de-DE');
}

const inCompare = (id) => compare.some((c) => c.id === id);

function card(l) {
  const fav = favs[l.id];
  const rating = PREIS_BEWERTUNG[l.priceRating];
  const kmy = kmPerYear(l);
  const date = l.published ? relTime(l.published) : l.publishedText;
  const also = (l.alsoOn || []).map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener" class="tag src-${a.source}">auch bei ${esc(SOURCE_NAMES[a.source] || a.source)}</a>`).join('');
  const picked = sel.on && sel.ids.has(l.id);
  const where = [l.zip, l.city].filter(Boolean).join(' ');
  return `<article class="item card${picked ? ' selected' : ''}" data-id="${esc(l.id)}">
    <a class="thumb" href="${esc(l.url)}" target="_blank" rel="noopener">
      ${l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'noimg',textContent:'🚗'}))">` : '<span class="noimg">🚗</span>'}
      <span class="tag src src-${l.source}">${esc(SOURCE_NAMES[l.source] || l.source)}</span>
      ${l.imageCount > 1 ? `<span class="count">📷 ${l.imageCount}</span>` : ''}
      <span class="check" aria-hidden="true"></span>
    </a>
    <div class="body">
      <div class="price">${l.price != null ? eur(l.price) : esc(l.priceText || 'Preis auf Anfrage')}
        ${/VB/.test(l.priceText || '') ? '<span class="muted small">VB</span>' : ''}
        ${rating ? `<span class="rating ${rating.cls}" title="Bewertung von AutoScout24 im Vergleich zu ähnlichen Autos">${rating.label}</span>` : ''}</div>
      <h3><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a></h3>
      ${l.version ? `<div class="version">${esc(l.version)}</div>` : ''}
      <div class="facts">
        ${l.firstReg ? `<span>EZ ${fmtMonth(l.firstReg)}</span>` : ''}
        ${l.mileage != null ? `<span title="${kmy ? `ca. ${de(kmy)} km pro Jahr` : ''}">${de(l.mileage)} km</span>` : ''}
        ${l.ps ? `<span>${l.ps} PS</span>` : ''}
        ${l.fuel ? `<span>${esc(fuelLabel(l.fuel))}</span>` : ''}
        ${l.gear ? `<span>${esc(gearLabel(l.gear))}</span>` : ''}
      </div>
      ${l.subtitle ? `<div class="highlights">${esc(l.subtitle)}</div>` : ''}
      <div class="muted small">📍 ${esc(where || '–')}${l.distance != null ? ` · ${de(l.distance)} km entfernt` : ''}</div>
      <div class="meta small">
        ${date ? `<span>🕒 ${esc(date)}</span>` : ''}
        ${l.provider ? `<span>${l.private ? '👤' : '🏢'} ${esc(l.provider)}</span>` : ''}
        ${(l.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        ${also}
      </div>
      ${fav?.addedBy ? `<div class="muted small">★ gemerkt von ${esc(fav.addedBy)}</div>` : ''}
      ${fav?.note ? `<div class="note small">📝 ${esc(fav.note)}${fav.noteBy ? ` <span class="muted">– ${esc(fav.noteBy)}</span>` : ''}</div>` : ''}
      <div class="btns">
        <button type="button" data-act="cmp" class="${inCompare(l.id) ? 'cmp-on' : ''}">${inCompare(l.id) ? '✓ im Vergleich' : '⇄ vergleichen'}</button>
        <button type="button" data-act="fav" class="${fav ? 'on' : ''}">${fav ? '★ gemerkt' : '☆ merken'}</button>
        ${fav ? '<button type="button" data-act="note">📝 Notiz</button>' : ''}
      </div>
    </div>
  </article>`;
}

// mobile.de lässt keine automatischen Abfragen zu → Link mit den wichtigsten Filtern
const MOBILE_MAKES = { volkswagen: 25200, bmw: 3500, mercedes_benz: 17200, audi: 1900, opel: 19000, ford: 9000, porsche: 20100 };
function mobileUrl(c) {
  const p = new URLSearchParams({ isSearchRequest: 'true', s: 'Car', vc: 'Car', dam: 'false' });
  if (MOBILE_MAKES[c.marke]) p.set('ms', `${MOBILE_MAKES[c.marke]};;;`);
  if (c.preisMin || c.preisMax) p.set('p', `${c.preisMin ?? ''}:${c.preisMax ?? ''}`);
  if (c.ezMin || c.ezMax) p.set('fr', `${c.ezMin ?? ''}:${c.ezMax ?? ''}`);
  if (c.kmMax) p.set('ml', `:${c.kmMax}`);
  for (const k of c.kraftstoff || []) { const f = KRAFTSTOFFE.find((x) => x.key === k)?.mobile; if (f) p.append('ft', f); }
  for (const k of c.getriebe || []) { const g = GETRIEBE.find((x) => x.key === k)?.mobile; if (g) p.append('tr', g); }
  return `https://suchen.mobile.de/fahrzeuge/search.html?${p}`;
}

function renderMorePortals(c) {
  const q = encodeURIComponent([markeName(c.marke), c.modell].filter(Boolean).join(' '));
  $('#more-portals').innerHTML = `<div class="card muted small">Weitere Portale (lassen keine automatische Abfrage zu – öffnen mit deinen Filtern${MOBILE_MAKES[c.marke] ? '' : ', Marke/Modell und Ort dort wählen'}):
    <a href="${esc(mobileUrl(c))}" target="_blank" rel="noopener">mobile.de ↗</a> ·
    <a href="https://www.autohero.com/de/search/?q=${q}" target="_blank" rel="noopener">Autohero ↗</a> ·
    <a href="https://www.pkw.de/gebrauchtwagen" target="_blank" rel="noopener">pkw.de ↗</a></div>`;
}

// ---------- Aktionen auf Karten ----------
function findListing(id) {
  return state.data?.listings.find((l) => l.id === id) || favs[id]?.listing || compare.find((l) => l.id === id);
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('[data-id]').dataset.id;
  const act = btn.dataset.act;
  if (act === 'cmp') {
    if (inCompare(id)) removeFromCompare(id);
    else addToCompare([findListing(id)]);
  } else if (act === 'fav') {
    btn.disabled = true;
    if (favs[id]) await favApi('DELETE', id);
    else await favApi('PUT', id, { listing: findListing(id) });
  } else if (act === 'note') {
    const note = await ask('Notiz zu diesem Auto (für alle sichtbar, z. B. Probefahrt, Telefonnummer):', favs[id]?.note || '', 'Speichern');
    if (note == null || !favs[id]) return;
    await favApi('PUT', id, { note: note.trim() });
  }
  updateCounts();
  rerender();
});

function rerender() {
  const tab = currentTab();
  if (tab === 'merkliste') renderFavs();
  else if (tab === 'vergleich') renderCompare();
  else render();
}

// ---------- Mehrfachauswahl: Excel, Vergleichen, Teilen, Merken, Entfernen ----------
const sel = { on: false, scope: 'suche', ids: new Set() };

function selectableListings() {
  return sel.scope === 'merkliste' ? favList().map((f) => f.listing) : visibleListings();
}
function selectedListings() {
  const out = new Map();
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
  for (const id of [...sel.ids]) if (!all.has(id)) sel.ids.delete(id);
  const n = sel.ids.size;
  $('#sel-count').textContent = n ? `${n} ausgewählt` : 'Autos antippen';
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

async function shareList(list) {
  const text = shareText(list);
  if (navigator.share) {
    try {
      await navigator.share({ title: `${list.length} Autos`, text });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const d = $('#dialog');
  const enc = encodeURIComponent(text);
  d.innerHTML = `<form method="dialog" class="share">
      <p><b>${list.length} Auto${list.length === 1 ? '' : 's'} teilen</b></p>
      <textarea readonly rows="7">${esc(text)}</textarea>
      <div class="share-targets">
        <button type="button" data-share="copy">📋<span>Kopieren</span></button>
        <a href="https://wa.me/?text=${enc}" target="_blank" rel="noopener">💬<span>WhatsApp</span></a>
        <a href="mailto:?subject=${encodeURIComponent(`${list.length} Autos`)}&body=${enc}">✉️<span>E-Mail</span></a>
        <a href="sms:?&body=${enc}">💭<span>SMS</span></a>
      </div>
      <div class="btns"><button value="ok" class="primary">Fertig</button></div>
    </form>`;
  d.querySelector('[data-share=copy]').onclick = async (ev) => {
    const ok = await copyText(text);
    ev.currentTarget.querySelector('span').textContent = ok ? 'Kopiert ✓' : 'Nicht möglich';
  };
  d.showModal();
}

/** Excel-Liste: Server baut die Datei, der Browser lädt sie über einen normalen Link */
async function exportExcel(list) {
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
    d.innerHTML = `<form method="dialog"><p><b>Excel-Liste ist fertig</b><br>${data.count} Auto${data.count === 1 ? '' : 's'} mit allen Daten und Links${data.count > 1 ? ', dazu ein Blatt „Vergleich“ mit allen Autos nebeneinander' : ''}.</p>
      <p class="small"><a href="${esc(data.url)}" download="${esc(data.filename)}" target="_blank">Startet der Download nicht? Hier tippen.</a></p>
      <div class="btns"><button value="ok" class="primary">OK</button></div></form>`;
    d.showModal();
  } catch (e) {
    await ask(`Excel-Liste konnte nicht erstellt werden: ${e.message}`);
  }
}

async function favSelected(add) {
  const list = selectedListings();
  if (!add && !(await ask(`${list.length} Auto${list.length === 1 ? '' : 's'} aus der gemeinsamen Merkliste entfernen?`, null, 'Entfernen'))) return;
  const todo = list.filter((l) => !add || !favs[l.id]);
  let n = 0;
  for (const l of todo) {
    if (todo.length > 5) toast(`${add ? 'Merke' : 'Entferne'} … ${n + 1} von ${todo.length}`);
    if (await favApi(add ? 'PUT' : 'DELETE', l.id, add ? { listing: l } : undefined)) n++;
    else break;
  }
  updateCounts();
  endSelect();
  rerender();
  toast(add ? `${n} Auto${n === 1 ? '' : 's'} gemerkt` : `${n} entfernt`);
}

$('#selbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sel]');
  if (!b || b.disabled) return;
  const list = selectedListings();
  ({
    excel: () => exportExcel(list),
    share: () => shareList(list),
    compare: () => { endSelect(); addToCompare(list, { open: true }); },
    fav: () => favSelected(true),
    unfav: () => favSelected(false),
  })[b.dataset.sel]();
});

// ---------- Vergleich ----------
function saveCompare() {
  // Fehler beim Nachladen nicht dauerhaft speichern: nach dem nächsten Start wird es neu versucht
  store.set('vergleich', compare.map(({ detailsError: _, ...l }) => l));
  updateCounts();
}

function addToCompare(list, { open = false } = {}) {
  const fresh = list.filter((l) => l && !inCompare(l.id));
  const room = MAX_COMPARE - compare.length;
  if (fresh.length > room) toast(`Höchstens ${MAX_COMPARE} Autos im Vergleich – ${fresh.length - Math.max(room, 0)} nicht hinzugefügt`);
  const add = fresh.slice(0, Math.max(room, 0)).map((l) => ({ ...l }));
  compare.push(...add);
  saveCompare();
  if (add.length && !open) toast(`${add.length === 1 ? 'Zum Vergleich hinzugefügt' : `${add.length} Autos zum Vergleich hinzugefügt`} (${compare.length})`);
  loadCompareDetails();
  if (open) location.hash = '#vergleich';
  else rerender();
}

function removeFromCompare(id) {
  compare = compare.filter((l) => l.id !== id);
  saveCompare();
}

// Details (Vorbesitzer, HU, Ausstattung, Farbe …) von der Anzeige nachladen – zwei gleichzeitig
const loadingDetails = new Set();
async function loadCompareDetails() {
  const todo = compare.filter((l) => !l.detailsLoaded && !l.detailsError && !loadingDetails.has(l.id));
  const worker = async () => {
    for (let l = todo.shift(); l; l = todo.shift()) {
      loadingDetails.add(l.id);
      if (currentTab() === 'vergleich') renderCompare();
      try {
        const res = await fetch(`api/details?url=${encodeURIComponent(l.url)}`);
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
        const target = compare.find((x) => x.id === l.id);
        if (target) {
          for (const [k, v] of Object.entries(d)) if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) target[k] = v;
          target.detailsLoaded = true;
          // in der Merkliste die Details gleich mitspeichern (für Excel)
          if (favs[l.id]) favApi('PUT', l.id, { listing: target }, { quiet: true });
        }
      } catch (e) {
        // Netzwerkfehler (Seite verlassen, offline) nicht merken – beim nächsten Öffnen neu versuchen
        const target = compare.find((x) => x.id === l.id);
        if (target && e.name !== 'TypeError') target.detailsError = e.message;
      } finally {
        loadingDetails.delete(l.id);
        saveCompare();
        if (currentTab() === 'vergleich') renderCompare();
      }
    }
  };
  await Promise.all([worker(), worker()]);
}

function renderCompare() {
  const list = compare;
  if (!list.length) {
    $('#cmp').innerHTML = `<p class="card muted">Noch nichts im Vergleich. In der Suche oder Merkliste bei einem Auto auf „⇄ vergleichen“ tippen –
      oder „Auswählen“, mehrere Autos antippen und „Vergleichen“. Bis zu ${MAX_COMPARE} Autos.</p>`;
    return;
  }
  const rows = compareRows(list).filter((r) => r.hasData);
  const eq = compareEquipment(list);
  const showAll = store.get('cmpAll', true);
  const cell = (r, l, i) => {
    const txt = compareText(r, l, r.values[i], SOURCE_NAMES);
    const cls = r.best.includes(i) ? 'best' : r.worst.includes(i) ? 'worst' : '';
    return `<td class="${cls}">${esc(txt) || '<span class="muted">–</span>'}</td>`;
  };
  const head = list.map((l) => `<td>
      <a href="${esc(l.url)}" target="_blank" rel="noopener">${l.image ? `<img src="${esc(l.image)}" alt="" referrerpolicy="no-referrer">` : '<span class="noimg">🚗</span>'}</a>
      <div class="t"><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a></div>
      ${l.version ? `<div class="muted small">${esc(l.version)}</div>` : ''}
      <div class="small">${loadingDetails.has(l.id) ? '<span class="spin"></span> Details werden geladen' : l.detailsError ? `<span class="warn">Details: ${esc(l.detailsError)}</span>` : ''}</div>
      <div class="cmp-actions" data-id="${esc(l.id)}">
        <button type="button" data-cmp="remove">✕ entfernen</button>
        <button type="button" data-act="fav" class="${favs[l.id] ? 'on' : ''}">${favs[l.id] ? '★' : '☆'}</button>
      </div></td>`).join('');
  const body = rows.map((r) => {
    const texts = list.map((l, i) => compareText(r, l, r.values[i], SOURCE_NAMES));
    const same = list.length > 1 && texts.every((t) => t === texts[0]);
    return `<tr class="${same ? 'same' : ''}"><th scope="row">${esc(r.label)}</th>${list.map((l, i) => cell(r, l, i)).join('')}</tr>`;
  }).join('');
  const eqRows = eq.sets.some((s) => s.size) ? `
    <tr class="group"><th scope="row">Ausstattung</th>${list.map(() => '<td></td>').join('')}</tr>
    <tr><th scope="row">Hat zusätzlich</th>${list.map((l, i) => `<td><div class="eq">${eq.differing
      .filter((e) => eq.sets[i].has(e)).map((e) => `<span class="only">${esc(e)}</span>`).join('') || '<span class="muted">–</span>'}</div></td>`).join('')}</tr>
    ${eq.common.length ? `<tr class="same"><th scope="row">Bei allen</th><td colspan="${list.length}"><div class="eq">${eq.common.map((e) => `<span>${esc(e)}</span>`).join('')}</div></td></tr>` : ''}` : '';
  const extra = `
    <tr><th scope="row">Highlights</th>${list.map((l) => `<td class="small">${esc(l.subtitle) || '<span class="muted">–</span>'}</td>`).join('')}</tr>
    <tr><th scope="row">Beschreibung</th>${list.map((l) => `<td><div class="desc">${esc(l.description) || '<span class="muted">–</span>'}</div></td>`).join('')}</tr>
    ${list.some((l) => favs[l.id]?.note) ? `<tr><th scope="row">Notiz</th>${list.map((l) => `<td class="small">${esc(favs[l.id]?.note || '')}</td>`).join('')}</tr>` : ''}`;
  $('#cmp').innerHTML = `
    <div class="toolbar">
      <span class="muted small grow legend">${list.length} Auto${list.length === 1 ? '' : 's'} ·
        <span><i class="lb"></i>bester Wert</span><span><i class="lw"></i>schlechtester Wert</span></span>
      <label class="mini"><input type="checkbox" id="cmp-diff" ${showAll ? '' : 'checked'}> nur Unterschiede</label>
      <button type="button" class="tinted select-btn" id="cmp-excel">Excel</button>
      <button type="button" class="tinted select-btn" id="cmp-share">Teilen</button>
      <button type="button" class="tinted select-btn" id="cmp-clear">Leeren</button>
    </div>
    <div class="cmp-wrap"><table class="cmp${showAll ? ' all' : ''}">
      <thead><tr><th scope="row"></th>${head}</tr></thead>
      <tbody>${body}${eqRows}${extra}</tbody>
    </table></div>
    <p class="muted small">Daten aus den Anzeigen; „km pro Jahr“, „Alter“ und „Preis pro PS“ sind berechnet. Die Preisbewertung gibt es nur bei AutoScout24.</p>`;
  $('#cmp-diff').onchange = (e) => { store.set('cmpAll', !e.target.checked); renderCompare(); };
  $('#cmp-excel').onclick = () => exportExcel(compare);
  $('#cmp-share').onclick = () => shareList(compare);
  $('#cmp-clear').onclick = async () => {
    if (!(await ask('Alle Autos aus dem Vergleich nehmen?', null, 'Leeren'))) return;
    compare = [];
    saveCompare();
    renderCompare();
  };
}

$('#cmp').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cmp=remove]');
  if (!b) return;
  removeFromCompare(b.closest('[data-id]').dataset.id);
  renderCompare();
});

// ---------- Gemeinsame Merkliste (liegt auf dem Server) ----------
async function favApi(method, id, body, { quiet = false } = {}) {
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
    if (!quiet) await ask(`Merkliste konnte nicht gespeichert werden: ${e.message}`);
    return false;
  }
}

async function loadFavs() {
  try {
    const res = await fetch('api/merkliste');
    if (!res.ok) return;
    favs = (await res.json()).items;
    updateCounts();
    if (!sel.on) rerender();
  } catch { /* Server kurz nicht erreichbar */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadFavs(); });
setInterval(() => { if (!document.hidden) loadFavs(); }, 60e3);

const favList = () => Object.values(favs).sort((a, b) => b.addedAt.localeCompare(a.addedAt));

function updateCounts() {
  $('#fav-count').textContent = Object.keys(favs).length || '';
  $('#cmp-count').textContent = compare.length || '';
}

function renderFavs() {
  const items = favList();
  $('#fav-toolbar').hidden = !items.length;
  $('#favs').innerHTML = items.length
    ? items.map((f) => card(f.listing)).join('')
    : '<p class="card muted">Noch nichts gemerkt. In der Suche bei einem Auto auf „☆ merken“ tippen – die Merkliste ist für alle gemeinsam.</p>';
  if (sel.on && sel.scope === 'merkliste') updateSelbar();
}

// ---------- Navigation ----------
const TABS = ['suche', 'vergleich', 'merkliste'];
function currentTab() { return (location.hash || '#suche').slice(1); }
function showTab() {
  if (sel.on && sel.scope !== currentTab()) endSelect();
  const tab = TABS.includes(currentTab()) ? currentTab() : 'suche';
  for (const t of TABS) $(`#tab-${t}`).hidden = t !== tab;
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  if (tab === 'merkliste') { renderFavs(); loadFavs(); }
  if (tab === 'vergleich') { renderCompare(); loadCompareDetails(); }
  if (tab === 'suche') render();
}
window.addEventListener('hashchange', showTab);

form.addEventListener('submit', (e) => { e.preventDefault(); search(); });
['filter', 'sort'].forEach((id) => $('#' + id).addEventListener('input', render));

// Start: Suche aus der Adresszeile übernehmen (Lesezeichen / geteilter Link)
const startQ = new URLSearchParams(location.search);
fillForm(startQ);
updateCounts();
showTab();
loadFavs();
if (startQ.get('marke') || startQ.get('modell') || startQ.get('stichwort')) search();
