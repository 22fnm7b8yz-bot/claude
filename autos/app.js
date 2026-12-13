// Oberfläche der Autosuche: Formular, Trefferliste, gespeicherte Suchen, Vergleich, gemeinsame Merkliste,
// Auswahl mit Excel-Export.
import {
  applyFilters, sortListings, shareText, fmtMonth, fuelLabel, gearLabel, kmPerYear,
  compareRows, compareEquipment, compareText, MARKEN, KRAFTSTOFFE, GETRIEBE, KAROSSERIEN, AUSSTATTUNG, PREIS_BEWERTUNG, markeName,
  parseFahrzeuge, formatFahrzeuge, fahrzeugKey, fahrzeugLabel, MAX_FAHRZEUGE,
} from './lib/common.js';
import { bewerte, erklaerung, BEREICHE } from './lib/bewertung.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => (n == null ? '' : `${n.toLocaleString('de-DE')} €`);
const de = (n) => (n == null ? '' : n.toLocaleString('de-DE'));
const SOURCE_NAMES = { autoscout: 'AutoScout24', kleinanzeigen: 'Kleinanzeigen', mobile: 'mobile.de' };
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
const state = { data: null, loading: false, key: '', newIds: new Set(), onlyNew: false };
let user = { saved: [], seen: {} };      // gespeicherte Suchen – pro Home-Assistant-Benutzer auf dem Server

// ---------- Formular ----------
const form = $('#form');
const FIELDS = ['ort', 'radius', 'preisMin', 'preisMax', 'ezMin', 'ezMax', 'kmMax', 'psMin', 'psMax', 'stichwort', 'ohne', 'nurPrivat', 'seiten'];
const CHIPS = { kraftstoff: KRAFTSTOFFE, getriebe: GETRIEBE, karosserie: KAROSSERIEN, ausstattung: AUSSTATTUNG };

const markenOptions = MARKEN.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');
$('#marke').insertAdjacentHTML('beforeend', markenOptions);
$('#ex-marke').insertAdjacentHTML('beforeend', markenOptions);
const chipLabels = { kraftstoff: 'Kraftstoff', getriebe: 'Getriebe', karosserie: 'Karosserie', ausstattung: 'Muss haben' };
for (const [name, list] of Object.entries(CHIPS)) {
  $('#' + name).innerHTML = `<span class="lbl">${chipLabels[name]}</span><div class="chips">${list
    .map((x) => `<label class="chip"><input type="checkbox" name="${name}" value="${x.key}"><span>${esc(x.label)}</span></label>`).join('')}</div>`;
}
$('#quellen').innerHTML = Object.entries(SOURCE_NAMES)
  .map(([id, n]) => `<label class="cell"><span><i class="dot src-${id}"></i>${n}</span><input type="checkbox" name="quelle" value="${id}" checked></label>`).join('');

// Anzahl gewählter Ausstattungs-Merkmale neben „Ausstattung“
function updAusCount() {
  const n = form.querySelectorAll('input[name=ausstattung]:checked').length;
  $('#aus-count').textContent = n ? String(n) : '';
  return n;
}
$('#ausstattung').addEventListener('change', updAusCount);

// ---------- Mehrere Fahrzeuge und Ausschlüsse ----------
let fahrzeuge = [];  // per "＋ Weiteres" oder Modell-Chip gewählte Fahrzeuge [{ marke, modell }]
let ausschluss = []; // ausgeschlossene Marken/Modelle

/** Was gerade in Marke/Modell steht (noch nicht hinzugefügt). Nur Marke zählt nicht, wenn sie schon gewählt ist. */
function pendingFahrzeuge() {
  const marke = form.elements.marke.value;
  const modell = form.elements.modell.value.trim();
  if (!modell && fahrzeuge.some((e) => e.marke === marke)) return [];
  return parseFahrzeuge(`${marke}:${modell}`);
}
function allFahrzeuge() {
  const out = [...fahrzeuge];
  for (const e of pendingFahrzeuge()) if (!out.some((x) => fahrzeugKey(x) === fahrzeugKey(e))) out.push(e);
  return out.slice(0, MAX_FAHRZEUGE);
}
function addFahrzeuge(list) {
  for (const e of list) {
    if (fahrzeuge.some((x) => fahrzeugKey(x) === fahrzeugKey(e))) continue;
    if (fahrzeuge.length >= MAX_FAHRZEUGE) { toast(`Höchstens ${MAX_FAHRZEUGE} Fahrzeuge auf einmal`); break; }
    // "alle Modelle" einer Marke und einzelne Modelle derselben Marke schließen sich aus
    if (e.modell) fahrzeuge = fahrzeuge.filter((x) => !(x.marke === e.marke && !x.modell && e.marke));
    else fahrzeuge = fahrzeuge.filter((x) => x.marke !== e.marke);
    fahrzeuge.push(e);
  }
}
function commitPending() {
  addFahrzeuge(pendingFahrzeuge());
  form.elements.modell.value = '';
}

function renderFz() {
  const chip = (e, i, kind) => `<span class="fz-chip ${kind}">${kind === 'ex' ? 'ohne ' : ''}${esc(fahrzeugLabel(e))}${!e.modell && e.marke ? ' <small>(alle)</small>' : ''}
    <button type="button" data-rm-${kind}="${i}" aria-label="entfernen">✕</button></span>`;
  $('#fz-list').innerHTML = fahrzeuge.map((e, i) => chip(e, i, 'fz')).join('');
  $('#ex-list').innerHTML = ausschluss.map((e, i) => chip(e, i, 'ex')).join('');
  $("#fz-add").textContent = fahrzeuge.length ? "＋ Dazu" : "＋ Weiteres";
  renderModelChips();
  updateSaveButton();
}

// Modelle zur gewählten Marke als Chips: antippen = (ab)wählen, mehrere möglich
const modelCache = new Map();
async function fetchModels(marke) {
  if (!marke) return [];
  if (!modelCache.has(marke)) {
    modelCache.set(marke, fetch(`api/modelle?marke=${encodeURIComponent(marke)}`).then((r) => (r.ok ? r.json() : [])).catch(() => []));
  }
  return modelFamilies(await modelCache.get(marke), marke);
}
// Kleinanzeigen teilt Modelle auf ("Weitere Golf", "Golf Plus", "Golf Sportsvan") → zu Familien zusammenfassen
// BMW 320/318 → "3er", Mercedes C 200/C 220 → "C-Klasse" (so sucht man sie meistens; die Suche versteht beides)
const SERIEN = {
  bmw: (n) => n.match(/^([1-8])\d\d\b/)?.[1] && `${n[0]}er`,
  mercedes_benz: (n) => { const m = n.match(/^(A|B|C|E|S|G|CLA|CLS|CLK|GLA|GLB|GLC|GLE|GLK|GLS|ML|SL|SLK|V)[ -]?(\d{2,3}|Klasse)\b/); return m && `${m[1]}-Klasse`; },
};
function modelFamilies(list, marke = '') {
  const serie = SERIEN[marke] || (() => null);
  const items = list.map((m) => {
    const name = m.name.replace(/^weitere\s+/i, '');
    return { name: serie(name) || name, count: m.count || 0 };
  });
  const names = new Set(items.map((m) => m.name.toLowerCase()));
  const family = (n) => {
    const w = n.split(' ');
    for (let i = 1; i < w.length; i++) if (names.has(w.slice(0, i).join(' ').toLowerCase())) return w.slice(0, i).join(' ');
    return n;
  };
  const sum = new Map();
  for (const m of items) { const f = family(m.name); sum.set(f, (sum.get(f) || 0) + m.count); }
  return [...sum].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}
let showAllModels = false;
async function renderModelChips() {
  const marke = form.elements.marke.value;
  const box = $('#model-chips');
  const list = await fetchModels(marke);
  if (form.elements.marke.value !== marke) return;
  box.hidden = !list.length;
  if (!list.length) return;
  const picked = new Set(fahrzeuge.filter((e) => e.marke === marke).map(fahrzeugKey));
  const shown = showAllModels ? list : list.slice(0, 12);
  box.innerHTML = `<span class="small muted">Beliebte Modelle – antippen für mehrere:</span><div class="chips">${shown.map((m) => {
    const key = fahrzeugKey({ marke, modell: m.name });
    return `<label class="chip"><input type="checkbox" data-model="${esc(m.name)}" ${picked.has(key) ? 'checked' : ''}><span>${esc(m.name)}</span></label>`;
  }).join('')}${list.length > 12 ? `<button type="button" class="link small" id="more-models">${showAllModels ? 'weniger' : `alle ${list.length}`}</button>` : ''}</div>`;
}

$('#model-chips').addEventListener('change', (e) => {
  const cb = e.target.closest('input[data-model]');
  if (!cb) return;
  const entry = { marke: form.elements.marke.value, modell: cb.dataset.model };
  if (cb.checked) {
    // was im Modellfeld steht, zuerst übernehmen
    if (form.elements.modell.value.trim()) commitPending();
    addFahrzeuge([entry]);
  } else {
    fahrzeuge = fahrzeuge.filter((x) => fahrzeugKey(x) !== fahrzeugKey(entry));
  }
  renderFz();
});
$('#model-chips').addEventListener('click', (e) => {
  if (e.target.id !== 'more-models') return;
  showAllModels = !showAllModels;
  renderModelChips();
});
$('#fz-add').onclick = () => {
  const before = fahrzeuge.length;
  commitPending();
  if (fahrzeuge.length === before) toast('Erst Marke und/oder Modell wählen – dann „Hinzufügen“');
  renderFz();
  form.elements.modell.focus();
};
$('#ex-add').onclick = async () => {
  const list = parseFahrzeuge(`${$('#ex-marke').value}:${$('#ex-modell').value}`, 30);
  if (!list.length) return toast('Marke und/oder Modell zum Ausschließen wählen');
  for (const e of list) if (!ausschluss.some((x) => fahrzeugKey(x) === fahrzeugKey(e))) ausschluss.push(e);
  $('#ex-modell').value = '';
  renderFz();
};
$('#ex-modell').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#ex-add').click(); } });
$('#ex-marke').addEventListener('change', async () => {
  const list = await fetchModels($('#ex-marke').value);
  $('#ex-modelle').innerHTML = list.map((m) => `<option value="${esc(m.name)}"></option>`).join('');
});
form.addEventListener('click', (e) => {
  const fz = e.target.closest('[data-rm-fz]');
  const ex = e.target.closest('[data-rm-ex]');
  if (fz) fahrzeuge.splice(+fz.dataset.rmFz, 1);
  else if (ex) ausschluss.splice(+ex.dataset.rmEx, 1);
  else return;
  renderFz();
});

/** Hat die Suche überhaupt ein Kriterium? (sonst kämen einfach alle Autos Deutschlands) */
const hasCriteria = (q) => [...q.keys()].some((k) => !['radius', 'seiten', 'quellen', 'nurPrivat', 'frisch'].includes(k));

function formQuery() {
  const fd = new FormData(form);
  const q = new URLSearchParams();
  const fz = allFahrzeuge();
  if (fz.length === 1) {
    if (fz[0].marke) q.set('marke', fz[0].marke);
    if (fz[0].modell) q.set('modell', fz[0].modell);
  } else if (fz.length > 1) q.set('fz', formatFahrzeuge(fz));
  if (ausschluss.length) q.set('ohneFz', formatFahrzeuge(ausschluss));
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
  // ein Fahrzeug steht wie früher in Marke/Modell, mehrere als Chips
  const list = q.get('fz') ? parseFahrzeuge(q.get('fz')) : parseFahrzeuge(`${q.get('marke') || ''}:${q.get('modell') || ''}`);
  fahrzeuge = list.length > 1 ? list : [];
  form.elements.marke.value = list.length > 1 ? list[list.length - 1].marke : list[0]?.marke || '';
  form.elements.modell.value = list.length > 1 ? '' : list[0]?.modell || '';
  ausschluss = parseFahrzeuge(q.get('ohneFz'), 30);
  if (updAusCount()) $('#aus-box').open = true;
  showAllModels = false;
  loadModels();
  renderFz();
}

// ---------- Beschreibung einer Suche (für gespeicherte Suchen und den Filter-Knopf am Handy) ----------
const range = (a, b, unit = '') => (a && b ? `${de(+a)}–${de(+b)}${unit}` : a ? `ab ${de(+a)}${unit}` : b ? `bis ${de(+b)}${unit}` : '');
const yearRange = (a, b) => (a && b ? `EZ ${a}–${b}` : a ? `EZ ab ${a}` : b ? `EZ bis ${b}` : '');
function describeQuery(q) {
  const labels = (k, list) => (q.get(k) || '').split(',').filter(Boolean).map((v) => list.find((x) => x.key === v)?.label || v);
  const fz = q.get('fz') ? parseFahrzeuge(q.get('fz')) : parseFahrzeuge(`${q.get('marke') || ''}:${q.get('modell') || ''}`);
  const what = fz.map(fahrzeugLabel).join(' + ');
  const ohne = parseFahrzeuge(q.get('ohneFz'), 30);
  return {
    what: what || (q.get('stichwort') ? `„${q.get('stichwort')}“` : 'Alle Autos'),
    where: q.get('ort') ? `${q.get('ort')} +${q.get('radius') || 50} km` : 'ganz Deutschland',
    parts: [
      range(q.get('preisMin'), q.get('preisMax'), ' €'),
      yearRange(q.get('ezMin'), q.get('ezMax')),
      q.get('kmMax') ? `bis ${de(+q.get('kmMax'))} km` : '',
      range(q.get('psMin'), q.get('psMax'), ' PS'),
      ...labels('kraftstoff', KRAFTSTOFFE), ...labels('getriebe', GETRIEBE), ...labels('karosserie', KAROSSERIEN), ...labels('ausstattung', AUSSTATTUNG),
      q.get('nurPrivat') ? 'nur privat' : '',
      what && q.get('stichwort') ? `mit „${q.get('stichwort')}“` : '',
      q.get('ohne') ? `ohne „${q.get('ohne')}“` : '',
      ohne.length ? `ohne ${ohne.map(fahrzeugLabel).join(', ')}` : '',
    ].filter(Boolean),
  };
}

// Gleiche Suche = gleiche Filter, egal in welcher Reihenfolge (Seitenzahl zählt nicht)
function queryKey(q) {
  const s = [...new URLSearchParams(q)].filter(([k]) => k !== 'frisch' && k !== 'seiten').sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`).join('&');
  let h = 0x811c9dc5; // FNV-1a – kurzer Schlüssel für die "gesehen"-Liste
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

// Modell-Vorschläge zur gewählten Marke (von Kleinanzeigen, mit Anzahl der Anzeigen)
async function loadModels() {
  const marke = form.elements.marke.value;
  $('#modelle').innerHTML = '';
  if (!marke) return;
  try {
    const list = await fetchModels(marke);
    if (form.elements.marke.value !== marke) return;
    $('#modelle').innerHTML = list
      .map((m) => `<option value="${esc(m.name)}">${m.count ? `${de(m.count)} Anzeigen` : ''}</option>`).join('');
  } catch { /* ohne Vorschläge geht es auch */ }
}
form.elements.marke.addEventListener('change', () => { showAllModels = false; loadModels(); renderModelChips(); });

$('#reset').onclick = () => {
  fillForm(new URLSearchParams());
  history.replaceState(null, '', location.pathname + '#suche');
};

// ---------- Suche ----------
async function search({ fresh = false } = {}) {
  const q = formQuery();
  if (!hasCriteria(q)) {
    $('#status').innerHTML = '<p class="card warn">Bitte eine Marke oder ein Modell wählen – oder ohne Marke mindestens einen Filter setzen (z. B. Karosserie und Preis).</p>';
    return;
  }
  if (fresh) q.set('frisch', '1');
  history.replaceState(null, '', '?' + new URLSearchParams([...q].filter(([k]) => k !== 'frisch')) + '#suche');
  state.loading = true;
  $('#go').disabled = true;
  $('#status').innerHTML = '<p class="card loading">AutoScout24, Kleinanzeigen und mobile.de werden abgefragt … das dauert ein paar Sekunden.</p>';
  try {
    const res = await fetch('api/search?' + q);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    state.data = data;
    state.key = queryKey(q);
    state.onlyNew = false;
    state.newIds = markSeen(state.key, data.listings);
    render();
    if (innerWidth <= 860) $('#filters').classList.add('collapsed');
    if (innerWidth <= 860) scrollTo({ top: 0, behavior: 'smooth' });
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
  const link = (s, text) => (s.url ? ` · <a href="${esc(s.url)}" target="_blank" rel="noopener">${text}</a>` : '');
  return data.sources.map((s) => {
    const name = `<i class="dot src-${esc(s.id)}"></i><b>${esc(s.name)}</b>`;
    if (s.parts) {
      // mehrere Fahrzeuge: je Fahrzeug ein Link (fehlgeschlagene mit Grund)
      const parts = s.parts.map((p) => (p.ok
        ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.label)} (${p.count}) ↗</a>`
        : p.blocked && p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener" title="${esc(p.error)}">${esc(p.label)} ↗</a>`
          : `<span class="fail" title="${esc(p.error)}">${esc(p.label)}: ${esc(p.error)}</span>`)).join(' · ');
      const head = s.ok ? `${s.count} geladen` : s.blocked ? esc(s.error) : '';
      return `<span class="src${!s.ok && !s.blocked ? ' fail' : ''}">${name} ${head} · ${parts}</span>`;
    }
    if (s.ok) return `<span class="src ok">${name} ${s.count} geladen${s.total > s.count ? ` (von ${de(s.total)})` : ''}${link(s, 'im Portal öffnen ↗')}</span>`;
    // mobile.de sperrt automatische Abfragen meistens – kein Fehler der App, sondern ein Link mit den Filtern
    if (s.blocked) return `<span class="src">${name} ${esc(s.error)}${link(s, 'dort mit diesen Filtern öffnen ↗')}</span>`;
    return `<span class="src fail">${name}: ${esc(s.error)}${link(s, 'im Portal öffnen ↗')}</span>`;
  }).join('');
}

function visibleListings() {
  const d = state.data;
  if (!d) return [];
  const list = applyFilters(d.listings, { ...d.criteria, stichwort: $('#filter').value, ohne: d.criteria.ohne });
  return sortBy(state.onlyNew ? list.filter((l) => state.newIds.has(l.id)) : list, $('#sort').value);
}

function render() {
  const d = state.data;
  if (!d) return;
  const list = visibleListings();
  const prices = list.map((l) => l.price).filter(Boolean).sort((a, b) => a - b);
  const median = prices.length ? prices[Math.floor(prices.length / 2)] : null;
  const what = (d.criteria.fahrzeuge || []).map(fahrzeugLabel).join(' + ') || d.criteria.stichwort || 'aller Marken';
  const where = d.location ? `in ${esc(d.location.city || d.criteria.ort)} +${d.criteria.radius} km` : 'in ganz Deutschland';
  const nNew = state.newIds.size;
  $('#status').innerHTML = `<div class="card summary">
      <div class="headline"><h2><b>${de(list.length)}</b> Angebote ${esc(what)}</h2>
        <span class="muted">${where}${median ? ` · Median ${eur(median)}` : ''}
        · Stand ${new Date(d.fetchedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
        <button type="button" class="link" id="refresh">↻ neu laden</button></span></div>
      ${nNew ? `<div class="newinfo"><span class="badge new">NEU</span> ${nNew} Angebot${nNew === 1 ? '' : 'e'} seit dem letzten Mal ·
        <button type="button" class="link" id="only-new">${state.onlyNew ? 'alle zeigen' : 'nur neue zeigen'}</button></div>` : ''}
      <div class="sources">${sourceSummary(d)}</div>
    </div>`;
  $('#refresh').onclick = () => search({ fresh: true });
  if ($('#only-new')) $('#only-new').onclick = () => { state.onlyNew = !state.onlyNew; render(); };
  const desc = describeQuery(new URLSearchParams(location.search));
  $('#filter-sum').textContent = [desc.what, desc.where, ...desc.parts].join(' · ');
  $('#filter-toggle').hidden = false;
  $('#toolbar').hidden = false;
  $('#results').innerHTML = list.length ? list.map((l) => card(l)).join('')
    : '<p class="card muted">Keine Treffer – Filter lockern oder Umkreis vergrößern.</p>';
  renderMorePortals(d.criteria);
  updateSaveButton();
  if (sel.on && sel.scope === 'suche') updateSelbar();
}

// Sortieren; "punkte" = Gesamtbewertung (wird hier im Browser berechnet), sonst wie im Server
// Für die Bewertung die vollständigste Fassung eines Autos nehmen (Details aus Vergleich/Merkliste)
function richest(l) {
  const c = compare.find((x) => x.id === l.id && x.detailsLoaded);
  if (c) return { ...l, ...c };
  const f = favs[l.id]?.listing;
  return f?.detailsLoaded ? { ...l, ...f, marketPrice: l.marketPrice ?? f.marketPrice, marketN: l.marketN ?? f.marketN } : l;
}
const score = (l) => bewerte(richest(l));

function sortBy(list, key) {
  if (key !== 'punkte') return sortListings(list, key);
  const score = new Map(list.map((l) => [l.id, bewerte(richest(l)).total ?? -1]));
  return [...list].sort((a, b) => score.get(b.id) - score.get(a.id));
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

// kleine Symbole für die Eckdaten (wie in Fahrzeugportalen)
const ICON = {
  ez: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  km: '<svg viewBox="0 0 24 24"><path d="M4 18a8 8 0 1 1 16 0"/><path d="m12 18 4-5"/></svg>',
  ps: '<svg viewBox="0 0 24 24"><path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/></svg>',
  fuel: '<svg viewBox="0 0 24 24"><path d="M5 20V5a1.5 1.5 0 0 1 1.5-1.5h6A1.5 1.5 0 0 1 14 5v15M3.5 20h12M5 10h9M14 8.5l3 2.5v6.5a1.5 1.5 0 0 0 3 0V9l-3-3"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="12" cy="18" r="2"/><path d="M6 8v8M12 8v8M18 8v4H6"/></svg>',
};

function card(l) {
  const fav = favs[l.id];
  const rating = PREIS_BEWERTUNG[l.priceRating];
  const kmy = kmPerYear(l);
  const date = l.published ? relTime(l.published) : l.publishedText;
  const also = (l.alsoOn || []).map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener" class="tag src-${a.source}">auch bei ${esc(SOURCE_NAMES[a.source] || a.source)}</a>`).join('');
  const picked = sel.on && sel.ids.has(l.id);
  const isNew = state.newIds.has(l.id) && currentTab() === 'suche';
  const where = [l.zip, l.city].filter(Boolean).join(' ');
  const fact = (icon, text, title = '') => `<li${title ? ` title="${esc(title)}"` : ''}>${ICON[icon]}${esc(text)}</li>`;
  return `<article class="item card${picked ? ' selected' : ''}" data-id="${esc(l.id)}">
    <a class="thumb" href="${esc(l.url)}" target="_blank" rel="noopener">
      ${l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'noimg',textContent:'🚗'}))">` : '<span class="noimg">🚗</span>'}
      <span class="tag src src-${l.source}">${esc(SOURCE_NAMES[l.source] || l.source)}</span>
      ${isNew ? '<span class="badge new">NEU</span>' : ''}
      ${l.imageCount > 1 ? `<span class="count">📷 ${l.imageCount}</span>` : ''}
      <span class="check" aria-hidden="true"></span>
    </a>
    <div class="body">
      <h3><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a></h3>
      ${l.version ? `<div class="version">${esc(l.version)}</div>` : ''}
      <ul class="facts">
        ${l.firstReg ? fact('ez', `EZ ${fmtMonth(l.firstReg)}`) : ''}
        ${l.mileage != null ? fact('km', `${de(l.mileage)} km`, kmy ? `ca. ${de(kmy)} km pro Jahr` : '') : ''}
        ${l.ps ? fact('ps', `${l.ps} PS${l.kw ? ` (${l.kw} kW)` : ''}`) : ''}
        ${l.fuel ? fact('fuel', fuelLabel(l.fuel)) : ''}
        ${l.gear ? fact('gear', gearLabel(l.gear)) : ''}
      </ul>
      ${l.subtitle ? `<div class="highlights">${esc(l.subtitle)}</div>` : ''}
      <div class="loc">📍 ${esc(where || '–')}${l.distance != null ? ` · ${de(l.distance)} km entfernt` : ''}</div>
      <div class="meta small">
        ${date ? `<span>🕒 ${esc(date)}</span>` : ''}
        ${l.provider ? `<span>${l.private ? '👤' : '🏢'} ${esc(l.provider)}</span>` : ''}
        ${(l.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        ${also}
      </div>
      ${fav?.addedBy ? `<div class="muted small">★ gemerkt von ${esc(fav.addedBy)}</div>` : ''}
      ${fav?.note ? `<div class="note small">📝 ${esc(fav.note)}${fav.noteBy ? ` <span class="muted">– ${esc(fav.noteBy)}</span>` : ''}</div>` : ''}
    </div>
    <div class="side">
      ${scoreBadge(l)}
      <div class="price">${l.price != null ? eur(l.price) : esc(l.priceText || 'Preis auf Anfrage')}
        ${/VB/.test(l.priceText || '') ? '<span class="muted small">VB</span>' : ''}
        ${rating ? `<div><span class="rating ${rating.cls}" title="Bewertung des Portals im Vergleich zu ähnlichen Autos">${rating.label}</span></div>` : ''}</div>
      <div class="btns">
        <button type="button" data-act="cmp" class="${inCompare(l.id) ? 'cmp-on' : ''}">${inCompare(l.id) ? '✓ im Vergleich' : '⇄ Vergleichen'}</button>
        <button type="button" data-act="fav" class="${fav ? 'on' : ''}">${fav ? '★ Gemerkt' : '☆ Merken'}</button>
        ${fav ? '<button type="button" data-act="note">📝 Notiz</button>' : ''}
      </div>
    </div>
  </article>`;
}

function scoreBadge(l) {
  const b = score(l);
  if (b.total == null) return '';
  return `<button type="button" class="score ${b.stufe.cls}" data-act="score" title="Bewertung – antippen für Details">
    <b>${b.total}</b><span>${esc(b.stufe.label)}</span></button>`;
}

/** Aufschlüsselung der Punkte für ein Auto */
function showScore(l) {
  const b = score(l);
  const d = $('#dialog');
  d.innerHTML = `<form method="dialog" class="wide">
      <div class="dlg-head"><span class="score big ${b.stufe.cls}"><b>${b.total}</b><span>${esc(b.stufe.label)}</span></span>
        <div><b>${esc(l.title)}</b><div class="muted small">${esc(l.version || '')}</div></div></div>
      <div class="dlg-body">
        <table class="score-table"><thead><tr><th>Bereich</th><th>Punkte</th><th>Gewicht</th></tr></thead><tbody>
        ${b.parts.map((p) => `<tr class="${p.score == null ? 'off' : ''}"><td><b>${esc(p.label)}</b><div class="small muted">${esc(p.detail)}</div></td>
          <td class="num">${p.score == null ? '–' : `<span class="bar"><i style="width:${p.score}%"></i></span>${p.score}`}</td>
          <td class="num">${p.score == null ? 'entfällt' : `${String(p.effWeight).replace('.', ',')} %`}</td></tr>`).join('')}
        </tbody></table>
        <p class="small muted">Gesamt = Summe aus Punkten × Gewicht. Bereiche ohne Angaben entfallen, die anderen zählen dann anteilig mehr.</p>
      </div>
      <div class="btns"><button value="ok" class="primary">OK</button><button type="button" id="score-help">Wie wird bewertet?</button></div>
    </form>`;
  d.querySelector('#score-help').onclick = () => { d.close(); showScoreHelp(); };
  d.showModal();
}

/** Erklärung des Bewertungssystems (aus denselben Tabellen wie die Rechnung) */
function showScoreHelp() {
  const d = $('#dialog');
  d.innerHTML = `<form method="dialog" class="wide">
      <div class="dlg-head"><div><b>So wird bewertet</b><div class="muted small">${BEREICHE.map((x) => `${esc(x.label)} ${x.weight} %`).join(' · ')}</div></div></div>
      <div class="dlg-body help">${erklaerung().map((sec) => `<h4>${esc(sec.titel)}</h4>${sec.text.map((t) => `<p>${esc(t)}</p>`).join('')}`).join('')}</div>
      <div class="btns"><button value="ok" class="primary">OK</button></div>
    </form>`;
  d.showModal();
  d.querySelector('.dlg-body').scrollTop = 0;
}
$('#score-info').onclick = showScoreHelp;

function renderMorePortals(c) {
  const q = encodeURIComponent([markeName(c.marke), c.modell].filter(Boolean).join(' '));
  $('#more-portals').innerHTML = `<div class="card muted small">Weitere Portale (ohne automatische Abfrage):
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
  if (act === 'score') return showScore(findListing(id));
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
    $('#cmp').innerHTML = `<p class="card muted">Noch nichts im Vergleich. In der Suche oder Merkliste bei einem Auto auf „⇄ Vergleichen“ tippen –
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
  // Bewertung oben: Gesamt und Teilbereiche, beste grün / schlechteste rot
  const scores = list.map((l) => bewerte(l));
  const scoreRow = (label, vals, render) => {
    const nums = vals.filter((v) => v != null);
    const hi = Math.max(...nums);
    const lo = Math.min(...nums);
    const diff = nums.length >= 2 && hi !== lo;
    return `<tr><th scope="row">${label}</th>${vals.map((v, i) => `<td class="${diff && v === hi ? 'best' : diff && v === lo ? 'worst' : ''}">${v == null ? '<span class="muted">–</span>' : render(v, i)}</td>`).join('')}</tr>`;
  };
  const scoreRows = `
    ${scoreRow('Bewertung <button type="button" class="info" data-cmp="help" title="Wie wird bewertet?">ⓘ</button>', scores.map((b) => b.total),
      (v, i) => `<button type="button" class="score ${scores[i].stufe.cls}" data-cmp="score" data-i="${i}"><b>${v}</b><span>${esc(scores[i].stufe.label)}</span></button>`)}
    ${scores[0].parts.map((p, k) => scoreRow(`<span class="sub">${esc(p.label)}</span>`, scores.map((b) => b.parts[k].score), (v) => `<span class="bar"><i style="width:${v}%"></i></span>${v}`)).join('')}`;
  const body = scoreRows + rows.map((r) => {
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
  if (e.target.closest('[data-cmp=help]')) return showScoreHelp();
  const sc = e.target.closest('[data-cmp=score]');
  if (sc) return showScore(compare[+sc.dataset.i]);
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
document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadFavs(); if (!checking) loadUser(); } });
setInterval(() => { if (!document.hidden) loadFavs(); }, 60e3);

const favList = () => Object.values(favs).sort((a, b) => b.addedAt.localeCompare(a.addedAt));

function updateCounts() {
  $('#fav-count').textContent = Object.keys(favs).length || '';
  $('#saved-count').textContent = user.saved.reduce((a, x) => a + (x.lastNew || 0), 0) || '';
  $('#cmp-count').textContent = compare.length || '';
}

function renderFavs() {
  const items = favList();
  $('#fav-toolbar').hidden = !items.length;
  $('#favs').innerHTML = items.length
    ? items.map((f) => card(f.listing)).join('')
    : '<p class="card muted">Noch nichts gemerkt. In der Suche bei einem Auto auf „☆ Merken“ tippen – die Merkliste ist für alle gemeinsam.</p>';
  if (sel.on && sel.scope === 'merkliste') updateSelbar();
}

// ---------- Gespeicherte Suchen (pro Benutzer auf dem Server) ----------
const savedIndex = (key) => user.saved.findIndex((x) => queryKey(new URLSearchParams(x.query)) === key);
const searchQuery = (q) => new URLSearchParams([...q].filter(([k]) => k !== 'frisch')).toString();

async function loadUser() {
  try {
    const res = await fetch('api/benutzer');
    if (!res.ok) return;
    const d = await res.json();
    user = { saved: d.saved || [], seen: d.seen || {}, name: d.user || '' };
    updateCounts();
    updateSaveButton();
    if (currentTab() === 'gespeichert' && !checking) renderSaved();
  } catch { /* Server kurz nicht erreichbar */ }
}
async function saveUser() {
  updateCounts();
  try {
    const res = await fetch('api/benutzer', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ saved: user.saved, seen: user.seen }),
    });
    if (!res.ok) throw new Error((await res.json()).error || `HTTP ${res.status}`);
  } catch (e) {
    toast(`Gespeicherte Suchen konnten nicht gesichert werden: ${e.message}`);
  }
}

/** Welche Treffer einer gespeicherten Suche sind neu? Merkt sich danach alle als gesehen. */
function markSeen(key, listings) {
  const i = savedIndex(key);
  if (i < 0) return new Set();
  const prev = user.seen[key];
  const ids = listings.map((l) => l.id);
  const fresh = prev ? new Set(ids.filter((id) => !prev.includes(id))) : new Set();
  user.seen[key] = [...new Set([...(prev || []), ...ids])].slice(-1500);
  Object.assign(user.saved[i], { lastRun: new Date().toISOString(), lastCount: ids.length, lastNew: 0 });
  saveUser();
  return fresh;
}

function updateSaveButton() {
  const b = $('#save-search');
  const i = savedIndex(queryKey(formQuery()));
  b.classList.toggle('on', i >= 0);
  b.textContent = i >= 0 ? '★ Suche ist gespeichert' : '☆ Suche speichern';
  b.title = i >= 0 ? `Gespeichert als „${user.saved[i].name}“ – tippen zum Löschen` : 'Unter „Gespeichert“ siehst du später, was neu dazugekommen ist';
}
form.addEventListener('input', updateSaveButton);
form.addEventListener('change', updateSaveButton);

$('#save-search').onclick = async () => {
  const q = formQuery();
  if (!hasCriteria(q)) return ask('Bitte zuerst ein Fahrzeug wählen oder Filter setzen.');
  const key = queryKey(q);
  const i = savedIndex(key);
  if (i >= 0) {
    if (!(await ask(`Gespeicherte Suche „${user.saved[i].name}“ löschen?`, null, 'Löschen'))) return;
    user.saved.splice(i, 1);
    delete user.seen[key];
  } else {
    const d = describeQuery(q);
    const name = await ask('Suche speichern unter:', `${d.what}${q.get('ort') ? `, ${q.get('ort')}` : ''}`, 'Speichern');
    if (name == null) return;
    if (user.saved.length >= 50) return ask('Höchstens 50 gespeicherte Suchen – bitte erst eine löschen.');
    const entry = { name: name.trim() || d.what, query: searchQuery(q), lastRun: null, lastCount: null, lastNew: 0 };
    user.saved.unshift(entry);
    // Treffer, die gerade angezeigt werden, gelten als gesehen – beim nächsten Mal sind nur neue "NEU"
    if (state.data && state.key === key) {
      user.seen[key] = state.data.listings.map((l) => l.id).slice(-1500);
      Object.assign(entry, { lastRun: state.data.fetchedAt, lastCount: state.data.listings.length });
    }
    toast('Suche gespeichert – unter „Gespeichert“ siehst du später, was neu dazugekommen ist');
  }
  updateSaveButton();
  await saveUser();
};

let checking = false;
function renderSaved() {
  const list = user.saved;
  if (!list.length) {
    $('#saved').innerHTML = `<div class="page-head"><h2>Gespeicherte Suchen</h2></div>
      <div class="card empty muted">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4-6.5 4v-16a1 1 0 0 1 1-1z"/></svg>
        <p>Noch keine Suche gespeichert.<br>Filter einstellen und unter dem Suchen-Knopf auf <b>„☆ Suche speichern“</b> tippen.
        Hier siehst du dann auf einen Blick, wie viele Angebote neu dazugekommen sind.</p></div>`;
    return;
  }
  $('#saved').innerHTML = `<div class="page-head"><h2>Gespeicherte Suchen</h2>
      <div class="toolbar"><span class="muted small grow">${user.name ? `Nur für dich (${esc(user.name)}) – jeder Home-Assistant-Benutzer hat eigene.` : 'Jeder Home-Assistant-Benutzer hat eigene gespeicherte Suchen.'}</span>
        <button type="button" class="tinted select-btn" id="check-all" ${checking ? 'disabled' : ''}>${checking ? '<span class="spin"></span> wird geprüft …' : '↻ Alle auf neue Angebote prüfen'}</button></div></div>
    <div class="saved-list">${list.map((x, i) => {
      const d = describeQuery(new URLSearchParams(x.query));
      const run = x.lastRun ? `zuletzt ${relTime(x.lastRun)}${x.lastCount != null ? ` · ${de(x.lastCount)} Treffer` : ''}` : 'noch nicht gesucht';
      return `<article class="card saved-item" data-i="${i}">
        <div class="saved-main">
          <h3>${esc(x.name)}${x.lastNew ? ` <span class="badge new">${x.lastNew} NEU</span>` : ''}</h3>
          <div class="crit"><span>${esc(d.what)}</span><span>📍 ${esc(d.where)}</span>${d.parts.map((p) => `<span>${esc(p)}</span>`).join('')}</div>
          <div class="muted small">${x.running ? '<span class="spin"></span> wird geprüft …' : esc(x.checkError ? `Prüfen fehlgeschlagen: ${x.checkError}` : run)}</div>
        </div>
        <div class="saved-side">
          <button type="button" class="primary" data-saved="open">${x.lastNew ? `${x.lastNew} neue ansehen` : 'Anzeigen'}</button>
          <button type="button" class="tinted" data-saved="rename">Umbenennen</button>
          <button type="button" data-saved="delete">Löschen</button>
        </div></article>`;
    }).join('')}</div>
    <p class="muted small">„NEU“ sind Angebote, die beim letzten Anzeigen dieser Suche noch nicht dabei waren.</p>`;
  if ($('#check-all')) $('#check-all').onclick = checkAll;
}

$('#saved').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-saved]');
  if (!b) return;
  const i = +b.closest('[data-i]').dataset.i;
  const x = user.saved[i];
  if (!x) return;
  if (b.dataset.saved === 'open') {
    fillForm(new URLSearchParams(x.query));
    history.replaceState(null, '', '?' + x.query + '#suche');
    showTab();
    search();
  } else if (b.dataset.saved === 'rename') {
    const name = await ask('Neuer Name:', x.name, 'Speichern');
    if (!name?.trim()) return;
    x.name = name.trim();
    renderSaved();
    saveUser();
  } else if (b.dataset.saved === 'delete') {
    if (!(await ask(`Gespeicherte Suche „${x.name}“ löschen?`, null, 'Löschen'))) return;
    user.saved.splice(i, 1);
    delete user.seen[queryKey(new URLSearchParams(x.query))];
    renderSaved();
    updateSaveButton();
    saveUser();
  }
});

/** Alle gespeicherten Suchen nacheinander abfragen und zählen, was neu ist (ohne es als gesehen zu markieren) */
async function checkAll() {
  if (checking) return;
  checking = true;
  for (const x of user.saved) {
    x.running = true;
    delete x.checkError;
    if (currentTab() === 'gespeichert') renderSaved();
    try {
      const q = new URLSearchParams(x.query);
      const res = await fetch('api/search?' + q);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const key = queryKey(q);
      const ids = data.listings.map((l) => l.id);
      if (!user.seen[key]) user.seen[key] = ids.slice(-1500); // erstes Mal: alles gilt als gesehen
      const seen = new Set(user.seen[key]);
      Object.assign(x, { lastRun: data.fetchedAt, lastCount: ids.length, lastNew: ids.filter((id) => !seen.has(id)).length });
    } catch (err) {
      x.checkError = err.message;
    } finally {
      delete x.running;
    }
  }
  checking = false;
  if (currentTab() === 'gespeichert') renderSaved();
  await saveUser();
  const n = user.saved.reduce((a, x) => a + (x.lastNew || 0), 0);
  toast(n ? `${n} neue Angebote gefunden` : 'Keine neuen Angebote');
}

// ---------- Navigation ----------
const TABS = ['suche', 'gespeichert', 'vergleich', 'merkliste'];
function currentTab() { return (location.hash || '#suche').slice(1); }
function showTab() {
  if (sel.on && sel.scope !== currentTab()) endSelect();
  const tab = TABS.includes(currentTab()) ? currentTab() : 'suche';
  for (const t of TABS) $(`#tab-${t}`).hidden = t !== tab;
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  if (tab === 'merkliste') { renderFavs(); loadFavs(); }
  if (tab === 'gespeichert') { renderSaved(); loadUser(); }
  if (tab === 'vergleich') { renderCompare(); loadCompareDetails(); }
  if (tab === 'suche') render();
}
window.addEventListener('hashchange', showTab);

form.addEventListener('submit', (e) => { e.preventDefault(); search(); });
// Handy: nach der Suche ist das Formular eingeklappt, der Knopf oben klappt es wieder auf
$('#filter-toggle').onclick = () => {
  const f = $('#filters');
  f.classList.toggle('collapsed');
  if (!f.classList.contains('collapsed')) f.scrollIntoView({ behavior: 'smooth' });
};
['filter', 'sort'].forEach((id) => $('#' + id).addEventListener('input', render));

// Start: Suche aus der Adresszeile übernehmen (Lesezeichen / geteilter Link)
const startQ = new URLSearchParams(location.search);
fillForm(startQ);
updateCounts();
showTab();
loadFavs();
// erst die gespeicherten Suchen laden, damit "NEU" schon bei der ersten Suche stimmt
loadUser().finally(() => { if (hasCriteria(startQ)) search(); });
