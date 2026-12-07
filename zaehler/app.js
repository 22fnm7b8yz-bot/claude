import {
  TYPES, TYPE_IDS, DEFAULT_GAS_FACTOR, parseNumber, fmt, fmtEuro, round, toDateStr, addDays, addMonths, monthsBetween,
  daysBetween, formatDate, uid, normalizeState, readingsOf, contractsOf, cumulative, dailyRate, consumption,
  intervals, contractAt, periodSeries, contractReport, checkReading, pickReading, readingCandidates, toCsv,
  parseDateInput, MONTHS_LONG, DEFAULT_REMINDER, normalizeReminder, reminderDate, reminderKey, gasFactorInfo, energyBetween,
  NOTICE_UNITS, normalizeNotice, noticeLabel, noticeDeadline, noticeText, relevantContract,
} from './lib.js';
import { putPhoto, getPhoto, deletePhoto, clearPhotos, photoKeys, shrink, blobToDataUrl, dataUrlToBlob, localPhoto } from './photos.js';
import { detectServer, isRemote, serverInfo, loadRemote, saveRemote, currentRev, api } from './store.js';

const KEY = 'zaehlerstand-v1';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const view = $('#view');
const dialog = $('#dialog');
const today = () => toDateStr(new Date());
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const numIn = (v) => (v == null || v === '' ? '' : String(round(v, 4)).replace('.', ','));

// ---------- Daten ----------

let state = loadLocal();
const ui = { meter: state.meters[0]?.id, range: '12', mode: 'menge', table: false };

function loadLocal() {
  try { return normalizeState(JSON.parse(localStorage.getItem(KEY))); } catch { return normalizeState(null); }
}
function save() {
  if (!isRemote()) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { toast('Speichern nicht möglich – ist der Speicher voll?'); }
    return;
  }
  state.settings.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  saveRemote(state).then((r) => {
    if (r.ok) return;
    if (r.conflict) {
      // Ein anderes Gerät hat inzwischen gespeichert: dessen Stand übernehmen
      setState(r.data);
      toast('Auf einem anderen Gerät wurde gerade etwas geändert – bitte die letzte Eingabe prüfen.');
      if (!dialog.open) route();
    } else toast(`Speichern auf dem Server fehlgeschlagen: ${r.error}`);
  });
}
function setState(data) {
  state = normalizeState(data);
  if (!meterById(ui.meter)) ui.meter = state.meters[0].id;
}

/** Mit Server (Raspberry Pi): Daten von dort laden, beim ersten Mal die Daten aus diesem Browser übernehmen. */
async function initStorage() {
  if (!(await detectServer())) return;
  try {
    const data = await loadRemote();
    const local = loadLocal();
    if (!data && local.readings.length + local.contracts.length > 0
      && confirm(`In diesem Browser sind ${local.readings.length} Zählerstände gespeichert. Auf den Server übernehmen?`)) {
      for (const r of local.readings.filter((x) => x.photo)) {
        try { const b = await localPhoto(r.id); if (b) await putPhoto(r.id, b); else r.photo = false; } catch { r.photo = false; }
      }
      state = local;
      save();
      toast('Daten auf den Server übernommen');
    } else setState(data);
  } catch (e) {
    toast(`Server nicht erreichbar: ${e.message}`);
  }
}
// Beim Zurückkehren zur App neuen Stand holen (falls auf einem anderen Gerät etwas eingetragen wurde)
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !isRemote() || dialog.open) return;
  const before = currentRev();
  try {
    const data = await loadRemote();
    if (currentRev() !== before) { setState(data); route(); }
  } catch { /* offline */ }
});
const meterById = (id) => state.meters.find((m) => m.id === id);
const currentMeter = () => meterById(ui.meter) || state.meters[0];
const unitOf = (m) => TYPES[m.type].unit;
const valueText = (m, v) => `${fmt(v, m.decimals)} ${unitOf(m)}`;

// ---------- Hilfen für die Oberfläche ----------

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

function openDialog(html, onReady) {
  $('#dialog-body').innerHTML = html;
  dialog.showModal();
  $$('[data-close]', dialog).forEach((b) => b.addEventListener('click', () => dialog.close()));
  onReady?.($('#dialog-body'));
}
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

// Strichsymbole (24er Raster), färben sich über currentColor
const ICONS = {
  strom: '<path d="M13 2.5 4.5 13.5h6.5l-1 8 8.5-11H12l1-8z"/>',
  gas: '<path d="M12 21.5a6.5 6.5 0 0 0 6.5-6.5c0-4.5-3.5-6.5-4.5-11-1.5 2-2 3.5-2 5-1-1-1.8-2-2.2-3.5C8 8 5.5 10.5 5.5 15a6.5 6.5 0 0 0 6.5 6.5z"/><path d="M12 21.5c-1.7 0-3-1.3-3-3 0-2 1.5-3 3-5 1.5 2 3 3 3 5 0 1.7-1.3 3-3 3z"/>',
  wasser: '<path d="M12 2.8s6.5 7 6.5 11.7a6.5 6.5 0 0 1-13 0C5.5 9.8 12 2.8 12 2.8z"/><path d="M9 15a3 3 0 0 0 3 3"/>',
  camera: '<path d="M4 7.5h3.2L9 5h6l1.8 2.5H20a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="9.5" r="1.5"/><path d="m21 15-4.5-4.5L6 20"/>',
  scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M7 12h10"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  bellOff: '<path d="M8.5 5.6A6 6 0 0 1 18 11v4M6 11v5.5L4.5 18H18M10 20.5a2 2 0 0 0 4 0M3 3l18 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
};
function icon(name, cls = '') {
  return `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}
// Ziffernrollen wie am echten Zähler: Nachkommastellen rot hinterlegt, führende Nullen blass
function odometer(m, value) {
  const [int, dec = ''] = Number(value).toFixed(m.decimals ?? TYPES[m.type].decimals).split('.');
  const padded = int.padStart(Math.max(5, int.length), '0');
  const lead = padded.length - int.length;
  const cells = [...padded].map((d, i) => `<span class="d${i < lead ? ' lead' : ''}">${d}</span>`).join('');
  const decs = [...dec].map((d) => `<span class="d dec">${d}</span>`).join('');
  return `<span class="odo" role="img" aria-label="${valueText(m, value)}">${cells}${decs ? `<span class="sep">,</span>${decs}` : ''}<span class="u">${unitOf(m)}</span></span>`;
}
function meterChips(selected, attr = 'data-meter') {
  const sel = state.meters.find((m) => m.id === selected);
  if (sel && attr === 'data-meter') document.body.dataset.type = sel.type;
  return `<div class="chips" role="tablist">${state.meters.map((m) => `
    <button type="button" class="chip t-${m.type}" ${attr}="${esc(m.id)}" role="tab" aria-selected="${m.id === selected}">
      ${icon(m.type)} ${esc(m.name)}</button>`).join('')}</div>`;
}
function bindMeterChips(root, rerender) {
  $$('[data-meter]', root).forEach((b) => b.addEventListener('click', () => { ui.meter = b.dataset.meter; rerender(); }));
}

// Tooltip für Diagramme: jedes Element mit data-tip zeigt beim Zeigen/Tippen seinen Text
const tip = $('#tip');
function showTip(el, x, y) {
  tip.innerHTML = el.dataset.tip;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2))}px`;
  tip.style.top = `${Math.max(8, y - r.height - 14)}px`;
}
document.addEventListener('pointerover', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (el) showTip(el, e.clientX, e.clientY); else tip.hidden = true;
});
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (el) showTip(el, e.clientX, e.clientY);
});
document.addEventListener('scroll', () => { tip.hidden = true; }, true);

// ---------- Navigation ----------

const VIEWS = { erfassen: renderCapture, staende: renderList, auswertung: renderStats, vertraege: renderContracts, mehr: renderMore };
function route() {
  const tab = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'erfassen';
  $$('.tabs a').forEach((a) => a.setAttribute('aria-current', a.dataset.tab === tab ? 'page' : 'false'));
  tip.hidden = true;
  VIEWS[tab]();
}
window.addEventListener('hashchange', route);

// ---------- Erfassen ----------

let capture = null; // { blob, canvas, rect }

function renderCapture() {
  const m = currentMeter();
  const list = readingsOf(state, m.id);
  const last = list[list.length - 1];
  view.innerHTML = `
    ${meterChips(m.id)}
    <section class="card">
      <div class="hero t-${m.type}">
        <span class="hero-ico">${icon(m.type)}</span>
        <div class="hero-text">
          <span class="hero-label">${esc(m.name)}${m.number ? ` · Nr. ${esc(m.number)}` : ''}</span>
          <span class="hero-sub">${last ? `Letzter Stand vom ${formatDate(last.date)}` : 'Noch kein Zählerstand gespeichert'}</span>
        </div>
      </div>
      ${last ? `<div class="odo-wrap">${odometer(m, last.value)}</div>` : ''}
      ${gasFactorHint(m)}

      <div class="photo-actions">
        <label class="btn primary big"><input type="file" accept="image/*" capture="environment" id="cam" hidden>${icon('camera')} Foto vom Zähler</label>
        <label class="btn"><input type="file" accept="image/*" id="gallery" hidden>${icon('image')} Galerie</label>
      </div>

      <div id="cropbox" ${capture ? '' : 'hidden'}>
        <p class="small muted">Rahmen über die <b>Ziffern des Zählerstands</b> ziehen, dann „Erkennen“ tippen.</p>
        <div class="crop"><canvas id="crop"></canvas></div>
        <div class="row">
          <button type="button" class="btn" id="ocr">${icon('scan')} Zählerstand erkennen</button>
          <button type="button" class="btn ghost" id="drop-photo">Foto entfernen</button>
        </div>
        <div id="ocr-status" class="small muted" aria-live="polite"></div>
      </div>
    </section>

    <section class="card">
      <form id="reading-form" autocomplete="off">
        ${readingFields(m, { date: today(), value: null, reset: false, note: '' })}
        <div id="check" class="check" aria-live="polite"></div>
        <button class="btn primary big wide" type="submit">${icon('check')} Zählerstand speichern</button>
      </form>
    </section>`;

  bindMeterChips(view, renderCapture);
  bindGasHint(view);
  const form = $('#reading-form');
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { blob, canvas } = await shrink(file);
      capture = { blob, canvas, rect: defaultRect(canvas) };
      $('#cropbox').hidden = false;
      drawCrop();
      bindCrop();
      runOcr(m, form); // gleich versuchen – Rahmen lässt sich danach anpassen
    } catch {
      toast('Foto konnte nicht geladen werden.');
    }
  };
  $('#cam').addEventListener('change', onFile);
  $('#gallery').addEventListener('change', onFile);
  if (capture) { drawCrop(); bindCrop(); }
  $('#ocr').addEventListener('click', () => runOcr(m, form));
  $('#drop-photo').addEventListener('click', () => { capture = null; renderCapture(); });
  bindDateFields(form);
  bindReadingFields(form, m, null);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = readFields(form, m);
    const problems = checkReading(readingsOf(state, m.id), { ...r, id: '' });
    if (problems.some((p) => p.level === 'error') && !confirm(`${problems.map((p) => p.text).join('\n')}\n\nTrotzdem speichern?`)) return;
    const reading = { id: uid(), meterId: m.id, created: Date.now(), photo: false, ...r };
    if (capture) {
      try { await putPhoto(reading.id, capture.blob); reading.photo = true; } catch { toast('Foto konnte nicht gespeichert werden.'); }
    }
    state.readings.push(reading);
    save();
    capture = null;
    toast(`${TYPES[m.type].name}: ${valueText(m, reading.value)} gespeichert`);
    renderCapture();
  });
}

function readingFields(m, r) {
  return `
    <div class="grid2">
      <label>Zählerstand (${unitOf(m)})
        <input name="value" inputmode="decimal" required placeholder="${fmt(12345.6789, m.decimals)}" value="${numIn(r.value)}" class="value-input">
      </label>
      <label>Datum ${dateField('date', r.date, { max: addDays(today(), 1) })}</label>
    </div>
    <label class="check-line"><input type="checkbox" name="reset" ${r.reset ? 'checked' : ''}> Zählerwechsel – neuer Zähler, ab hier neu zählen</label>
    <label>Notiz <input name="note" value="${esc(r.note)}" placeholder="optional"></label>`;
}

// ---------- Datumsfeld: eintippen, einfügen, kopieren und Kalender zum Aufklappen ----------

/** Textfeld (TT.MM.JJJJ) + Kalenderknopf; der Wert fürs Formular steht im versteckten Feld `name` als JJJJ-MM-TT. */
function dateField(name, iso, { max = '' } = {}) {
  return `<span class="datefield" data-datefield data-max="${esc(max)}">
    <input type="text" class="date-text" inputmode="numeric" autocomplete="off" spellcheck="false" enterkeyhint="done"
      placeholder="TT.MM.JJJJ" value="${esc(formatDate(iso))}" aria-label="Datum (TT.MM.JJJJ)">
    <button type="button" class="date-btn" aria-label="Kalender öffnen" aria-expanded="false">${icon('calendar')}</button>
    <input type="hidden" name="${esc(name)}" value="${esc(iso)}">
    <span class="date-err small bad" hidden></span>
  </span>`;
}

/** Datumsfeld von außen setzen (Anzeige + Wert), z. B. Vertragsende aus der Laufzeit. Löst „input“/„change“ aus. */
function setDateField(hidden, iso) {
  if (hidden.setDate) hidden.setDate(iso); else hidden.value = iso;
  hidden.dispatchEvent(new Event('input', { bubbles: true }));
}

function bindDateFields(root) {
  $$('[data-datefield]', root).forEach((box) => {
    const text = $('.date-text', box);
    const hidden = $('input[type="hidden"]', box);
    const btn = $('.date-btn', box);
    const err = $('.date-err', box);
    const max = box.dataset.max || '';
    let cal = null;
    let month = (hidden.value || today()).slice(0, 7); // angezeigter Monat JJJJ-MM

    hidden.setDate = (iso) => { text.value = formatDate(iso); hidden.value = iso; validate(); };
    const setValue = (iso, { fromText = false } = {}) => {
      hidden.value = iso;
      if (!fromText) text.value = formatDate(iso);
      validate();
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const validate = () => {
      const raw = text.value.trim();
      const iso = parseDateInput(raw, today());
      let msg = '';
      if (!raw) msg = 'Bitte ein Datum eingeben.';
      else if (!iso) msg = 'Datum nicht erkannt – z. B. 06.12.2026';
      else if (max && iso > max) msg = 'Das Datum liegt in der Zukunft.';
      text.setCustomValidity(msg);
      text.setAttribute('aria-invalid', String(!!msg));
      err.textContent = msg;
      err.hidden = !msg || document.activeElement === text && !text.dataset.touched;
      return msg ? null : iso;
    };
    // Tippen/Einfügen: sofort übernehmen, wenn lesbar (Anzeige erst beim Verlassen vereinheitlichen)
    text.addEventListener('input', (e) => {
      const iso = validate();
      if (iso && iso !== hidden.value) {
        hidden.value = iso; month = iso.slice(0, 7);
        if (cal) drawCal();
        hidden.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (e.inputType === 'insertFromPaste' && iso) text.value = formatDate(iso);
    });
    let atFocus = hidden.value;
    text.addEventListener('focus', () => { atFocus = hidden.value; });
    text.addEventListener('blur', () => {
      if (hidden.value !== atFocus) { atFocus = hidden.value; hidden.dispatchEvent(new Event('change', { bubbles: true })); }
      text.dataset.touched = '1';
      const iso = validate();
      if (iso) text.value = formatDate(iso);
      err.hidden = !text.validationMessage;
    });
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); text.blur(); }
      if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); openCal(); }
    });

    // Kalender
    const close = () => {
      cal?.remove(); cal = null;
      btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
    const outside = (e) => { if (!box.contains(e.target)) close(); };
    // Fest am Bildschirm ausrichten – so schneidet auch ein Dialog den Kalender nicht ab
    const place = () => {
      const f = text.getBoundingClientRect();
      const w = Math.min(300, window.innerWidth - 24);
      const h = cal.offsetHeight;
      const below = window.innerHeight - f.bottom - 12;
      const top = below >= h || f.top < h + 12 ? Math.min(f.bottom + 6, window.innerHeight - h - 8) : f.top - h - 6;
      cal.style.cssText = `top:${Math.max(8, top)}px;left:${Math.max(12, Math.min(f.right - w, window.innerWidth - w - 12))}px;width:${w}px`;
    };
    const onScroll = (e) => { if (!cal?.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); } };
    const drawCal = () => {
      const [y, m] = month.split('-').map(Number);
      const first = `${month}-01`;
      const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Montag = 0
      const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const t = today();
      const cells = [];
      for (let i = 0; i < offset; i++) cells.push('<span></span>');
      for (let d = 1; d <= days; d++) {
        const iso = addDays(first, d - 1);
        const off = max && iso > max;
        cells.push(`<button type="button" data-day="${iso}" class="${iso === hidden.value ? 'sel' : ''}${iso === t ? ' today' : ''}" ${off ? 'disabled' : ''}
          aria-label="${formatDate(iso)}" ${iso === hidden.value ? 'aria-pressed="true"' : ''}>${d}</button>`);
      }
      const nextOff = max && `${addMonths(first, 1)}` > max;
      cal.innerHTML = `
        <div class="cal-head">
          <button type="button" data-nav="-1" aria-label="Voriger Monat">${icon('chevronLeft')}</button>
          <b>${MONTHS_LONG[m - 1]} ${y}</b>
          <button type="button" data-nav="1" aria-label="Nächster Monat" ${nextOff ? 'disabled' : ''}>${icon('chevron')}</button>
        </div>
        <div class="cal-grid cal-wd">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="cal-grid">${cells.join('')}</div>
        <div class="cal-foot">
          <button type="button" class="btn small ghost" data-pick="${addDays(t, -1)}">Gestern</button>
          <button type="button" class="btn small" data-pick="${t}">Heute</button>
        </div>`;
      $$('[data-nav]', cal).forEach((b) => b.addEventListener('click', () => { month = addMonths(first, Number(b.dataset.nav)).slice(0, 7); drawCal(); }));
      $$('[data-day], [data-pick]', cal).forEach((b) => b.addEventListener('click', () => {
        setValue(b.dataset.day || b.dataset.pick);
        close();
        text.focus({ preventScroll: true });
      }));
    };
    const openCal = () => {
      if (cal) return close();
      month = (validate() || hidden.value || today()).slice(0, 7);
      cal = document.createElement('div');
      cal.className = 'cal';
      cal.setAttribute('role', 'dialog');
      cal.setAttribute('aria-label', 'Datum wählen');
      box.append(cal);
      drawCal();
      btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', onKey, true);
      place();
      window.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', close);
      ($('.sel', cal) || $('.today', cal) || $('[data-day]', cal))?.focus({ preventScroll: true });
    };
    btn.addEventListener('click', (e) => { e.preventDefault(); openCal(); });
    validate();
    err.hidden = true;
  });
}

function readFields(form, m) {
  const fd = new FormData(form);
  return {
    value: parseNumber(fd.get('value')),
    date: fd.get('date') || today(),
    reset: fd.get('reset') === 'on',
    note: String(fd.get('note') || '').trim(),
  };
}

/** Beim Tippen sofort zeigen: Verbrauch seit dem vorigen Stand und Warnungen. */
function bindReadingFields(form, m, editId) {
  const out = $('.check', form);
  const update = () => {
    const r = readFields(form, m);
    const list = readingsOf(state, m.id).filter((x) => x.id !== editId);
    if (r.value == null) { out.innerHTML = ''; return; }
    const prev = [...list].reverse().find((x) => x.date <= r.date);
    let html = '';
    if (prev && !r.reset) {
      const days = daysBetween(prev.date, r.date);
      const delta = r.value - prev.value;
      const gi = m.type === 'gas' ? gasFactorInfo(m, contractsOf(state, m.id), r.date) : null;
      const energy = gi ? delta * gi.factor : null;
      html += `<div class="delta"><span class="muted">Verbrauch seit ${formatDate(prev.date)} (${days} ${days === 1 ? 'Tag' : 'Tage'})</span>
        <b>${delta >= 0 ? '+' : ''}${valueText(m, delta)}</b>${energy != null ? ` <span class="muted">≈ ${fmt(energy, 0)} kWh
          (Faktor ${gi.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })}${gi.estimated ? ', geschätzt' : ', aus Vertrag'})</span>` : ''}
        ${days > 0 && delta >= 0 ? `<span class="muted">· ${fmt(delta / days, m.type === 'strom' ? 1 : 3)} ${unitOf(m)}/Tag</span>` : ''}</div>`;
    }
    const problems = checkReading(list, { ...r, id: editId || '' });
    html += problems.map((p) => `<div class="msg ${p.level}">${p.level === 'error' ? '⛔' : '⚠️'} ${esc(p.text)}</div>`).join('');
    if (!problems.length && prev) html += '<div class="msg ok">✓ Wert sieht plausibel aus</div>';
    out.innerHTML = html;
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
}

// --- Ausschnitt wählen ---

function defaultRect(c) {
  return { x: Math.round(c.width * 0.15), y: Math.round(c.height * 0.4), w: Math.round(c.width * 0.7), h: Math.round(c.height * 0.2) };
}

function drawCrop() {
  const cv = $('#crop');
  if (!cv || !capture) return;
  const { canvas: img, rect } = capture;
  cv.width = img.width;
  cv.height = img.height;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0);
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.fillRect(0, 0, img.width, rect.y);
  ctx.fillRect(0, rect.y + rect.h, img.width, img.height - rect.y - rect.h);
  ctx.fillRect(0, rect.y, rect.x, rect.h);
  ctx.fillRect(rect.x + rect.w, rect.y, img.width - rect.x - rect.w, rect.h);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = Math.max(3, img.width / 250);
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
}

function bindCrop() {
  const cv = $('#crop');
  let start = null;
  const pos = (e) => {
    const b = cv.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * cv.width, y: ((e.clientY - b.top) / b.height) * cv.height };
  };
  cv.addEventListener('pointerdown', (e) => { start = pos(e); cv.setPointerCapture(e.pointerId); e.preventDefault(); });
  cv.addEventListener('pointermove', (e) => {
    if (!start) return;
    const p = pos(e);
    const x = Math.max(0, Math.min(start.x, p.x));
    const y = Math.max(0, Math.min(start.y, p.y));
    const w = Math.min(cv.width - x, Math.abs(p.x - start.x));
    const h = Math.min(cv.height - y, Math.abs(p.y - start.y));
    if (w > 10 && h > 6) { capture.rect = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }; drawCrop(); }
  });
  const end = () => { start = null; };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
}

async function runOcr(m, form) {
  if (!capture) return;
  const status = $('#ocr-status');
  const btn = $('#ocr');
  btn.disabled = true;
  try {
    const { readDigits } = await import('./ocr.js');
    const results = await readDigits(capture.canvas, capture.rect, (text, p) => {
      status.innerHTML = `${esc(text)} <progress max="1" value="${p || 0}"></progress>`;
    });
    const list = readingsOf(state, m.id);
    const last = list.length ? list[list.length - 1].value : null;
    let value = null;
    for (const r of results) { value = pickReading(r.text, { decimals: m.decimals, last }); if (value != null) break; }
    const others = [...new Set(results.flatMap((r) => readingCandidates(r.text, m.decimals).map((c) => c.value)))].filter((v) => v !== value);
    if (value == null) {
      status.innerHTML = '⚠️ Keine Ziffern erkannt. Rahmen enger um die Ziffern ziehen und nochmal versuchen – oder Wert eintippen.';
    } else {
      form.elements.value.value = numIn(value);
      form.elements.value.dispatchEvent(new Event('input', { bubbles: true }));
      status.innerHTML = `✓ Erkannt: <b>${fmt(value, m.decimals)}</b> – bitte mit dem Foto vergleichen und ggf. korrigieren.
        ${others.length ? `<div class="alts">Andere Lesarten: ${others.slice(0, 4).map((v) => `<button type="button" class="link" data-alt="${v}">${fmt(v, m.decimals)}</button>`).join(' ')}</div>` : ''}`;
      $$('[data-alt]', status).forEach((b) => b.addEventListener('click', () => {
        form.elements.value.value = numIn(Number(b.dataset.alt));
        form.elements.value.dispatchEvent(new Event('input', { bubbles: true }));
      }));
    }
  } catch (e) {
    status.textContent = `⚠️ ${e.message || 'Texterkennung fehlgeschlagen'} – Wert bitte eintippen.`;
  } finally {
    btn.disabled = false;
  }
}

// ---------- Gas: Umrechnung m³ → kWh ----------

/** Felder Brennwert × Zustandszahl = Faktor (im Zähler- und im Vertragsdialog). */
function gasFields(v, { optional = false, fallback = null } = {}) {
  return `<div class="gas-box">
    <p class="small"><b>kWh = m³ × Brennwert × Zustandszahl</b> – beide Werte stehen auf der Gasrechnung
      (meist unter „Umrechnung“ oder „Thermische Gasabrechnung“).</p>
    <div class="grid2">
      <label>Brennwert <span class="unit">kWh/m³</span><input name="brennwert" inputmode="decimal" placeholder="z. B. 11,2" value="${numIn(v.brennwert)}"></label>
      <label>Zustandszahl <input name="zustand" inputmode="decimal" placeholder="z. B. 0,9636" value="${numIn(v.zustand)}"></label>
    </div>
    <label>= Umrechnungsfaktor <span class="unit">kWh je m³</span>
      <input name="factor" inputmode="decimal" value="${numIn(v.factor)}" ${optional && fallback ? `placeholder="leer = geschätzt: ${fallback.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })}"` : ''}></label>
    ${optional && fallback ? `<p class="small muted">Ohne Eintrag wird geschätzt: ${esc(fallback.note.replace(/^geschätzt \([^)]*\) – /, ''))}.</p>` : ''}
    <details class="small muted"><summary>Typische Werte</summary>
      <p>Brennwert H-Gas (in den meisten Regionen) etwa 10,0–11,5 kWh/m³, L-Gas (Teile Nordwestdeutschlands) etwa 8,5–10,0.
        Zustandszahl meist 0,93–0,98 – sie hängt vor allem von der Höhe des Wohnorts ab. Ergibt meist einen Faktor von 9,5–11.
        Die Werte legt der örtliche <b>Netzbetreiber</b> fest (nicht der Lieferant) und veröffentlicht sie auf seiner Webseite;
        der Brennwert schwankt leicht von Monat zu Monat. Gibt es für einen Zeitraum keinen Vertrag mit Umrechnungswert,
        schätzt die App mit dem Wert des zeitlich nächsten Vertrags, sonst mit ${fmt(DEFAULT_GAS_FACTOR, 1)}.</p>
    </details>
  </div>`;
}

/** Faktor automatisch aus Brennwert × Zustandszahl rechnen. */
function bindGasFields(form) {
  const el = form.elements;
  const sync = () => {
    const b = parseNumber(el.brennwert.value);
    const z = parseNumber(el.zustand.value);
    if (b && z) el.factor.value = numIn(round(b * z, 4));
  };
  el.brennwert.addEventListener('input', sync);
  el.zustand.addEventListener('input', sync);
}

/** Hinweiszeile: mit welchem Faktor gerade gerechnet wird und woher er kommt – mit Link zum Vertrag. */
function gasFactorHint(m) {
  if (m.type !== 'gas') return '';
  const info = gasFactorInfo(m, contractsOf(state, m.id), today());
  const target = info.contract ? `c:${esc(info.contract.id)}` : `new:${esc(m.id)}`;
  const link = !info.estimated ? 'ändern' : info.contract ? 'Wert im Vertrag eintragen' : 'Vertrag anlegen';
  return `<p class="small gas-hint ${info.estimated ? 'warn' : ''}">🔥 Umrechnung: <b>${info.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })} kWh je m³</b>
    <span class="muted">– ${esc(info.note)}</span> <button type="button" class="link" data-gas-edit="${target}">${link}</button></p>`;
}
function bindGasHint(root) {
  $$('[data-gas-edit]', root).forEach((b) => b.addEventListener('click', () => {
    const [kind, id] = b.dataset.gasEdit.split(':');
    if (kind === 'c') editContract(id);
    else { ui.meter = id; editContract(null); }
  }));
}

// ---------- Liste der Stände ----------

function renderList() {
  const m = currentMeter();
  const rows = intervals(readingsOf(state, m.id)).reverse();
  const contracts = contractsOf(state, m.id);
  const series = cumulative(readingsOf(state, m.id));
  const gasKwh = (r) => {
    if (m.type !== 'gas' || r.delta == null || !r.days) return '';
    const eb = energyBetween(m, contracts, series, addDays(r.date, -r.days), r.date);
    const f = [...new Set(eb.parts.map((p) => p.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })))].join(' / ');
    return ` · ≈ ${fmt(eb.energy, 0)} kWh <span title="${esc(eb.parts.map((p) => p.info.note).join(' | '))}">(Faktor ${f}${eb.estimated ? ', geschätzt' : ''})</span>`;
  };
  view.innerHTML = `
    ${meterChips(m.id)}
    <section class="card">
      <h2 class="with-ico t-${m.type}">${icon(m.type)} ${esc(m.name)} – ${rows.length} ${rows.length === 1 ? 'Stand' : 'Stände'}</h2>
      ${gasFactorHint(m)}
      ${rows.length ? `<ul class="readings">${rows.map((r) => `
        <li><button type="button" class="reading" data-edit="${esc(r.id)}">
          <span class="r-date">${formatDate(r.date)}${r.photo ? ' <span title="mit Foto">📷</span>' : ''}</span>
          <span class="r-value">${valueText(m, r.value)}</span>
          <span class="r-delta muted small">${r.reset ? '🔄 Zählerwechsel' : r.delta == null ? 'erster Stand'
            : `+${fmt(r.delta, m.decimals)} in ${r.days} T.${r.perDay != null ? ` · ${fmt(r.perDay, m.type === 'strom' ? 1 : 3)}/Tag` : ''}${gasKwh(r)}`}</span>
          ${r.note ? `<span class="r-note small">${esc(r.note)}</span>` : ''}
        </button></li>`).join('')}</ul>`
        : `<p class="muted">Noch keine Stände. <a href="#erfassen">Jetzt ablesen</a></p>`}
    </section>`;
  bindMeterChips(view, renderList);
  bindGasHint(view);
  $$('[data-edit]').forEach((b) => b.addEventListener('click', () => editReading(b.dataset.edit)));
}

async function editReading(id) {
  const r = state.readings.find((x) => x.id === id);
  if (!r) return;
  const m = meterById(r.meterId);
  openDialog(`
    <form id="edit-form" autocomplete="off">
      <h2 class="with-ico t-${m.type}">${icon(m.type)} Stand bearbeiten</h2>
      <div id="edit-photo" class="photo-view">${r.photo ? '<span class="muted small">Foto wird geladen …</span>' : ''}</div>
      ${readingFields(m, r)}
      <div class="check"></div>
      <div class="row end">
        <button type="button" class="btn danger ghost" id="del">Löschen</button>
        <span class="grow"></span>
        <button type="button" class="btn" data-close>Abbrechen</button>
        <button class="btn primary" type="submit">Speichern</button>
      </div>
    </form>`, async (root) => {
    const form = $('#edit-form', root);
    bindDateFields(form);
    bindReadingFields(form, m, r.id);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = readFields(form, m);
      if (v.value == null) return toast('Bitte einen Zählerstand eingeben.');
      Object.assign(r, v);
      state.readings = state.readings.slice();
      save();
      dialog.close();
      route();
    });
    $('#del', root).addEventListener('click', async () => {
      if (!confirm(`Stand vom ${formatDate(r.date)} löschen?`)) return;
      state.readings = state.readings.filter((x) => x.id !== r.id);
      save();
      if (r.photo) deletePhoto(r.id).catch(() => {});
      dialog.close();
      route();
    });
    if (r.photo) {
      try {
        const blob = await getPhoto(r.id);
        const box = $('#edit-photo', root);
        if (blob) {
          const url = URL.createObjectURL(blob);
          box.innerHTML = `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Foto vom Zählerstand ${formatDate(r.date)}"></a>`;
        } else box.innerHTML = '<span class="muted small">Foto nicht mehr vorhanden.</span>';
      } catch { /* egal */ }
    }
  });
}

// ---------- Auswertung ----------

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function renderStats() {
  const m = currentMeter();
  const series = cumulative(readingsOf(state, m.id));
  const contracts = contractsOf(state, m.id);
  const isGas = m.type === 'gas';
  if (ui.mode === 'kwh' && !isGas) ui.mode = 'menge';
  const unit = ui.mode === 'kosten' ? '€' : ui.mode === 'kwh' ? 'kWh' : unitOf(m);
  const decimals = ui.mode === 'kosten' ? 2 : unit === 'kWh' ? 0 : m.type === 'strom' ? 0 : 1;
  // Menge eines Zeitraums umrechnen: Gas je Abschnitt mit dem Faktor des gültigen Vertrags (sonst geschätzt),
  // Kosten mit den Preisen des Vertrags in der Mitte des Zeitraums
  const convert = (p) => {
    if (p.amount == null) return { v: null };
    const eb = isGas && ui.mode !== 'menge' ? energyBetween(m, contracts, series, p.from, p.to) : null;
    const extra = eb ? { est: eb.estimated, factorNote: factorSummary(eb) } : {};
    if (ui.mode === 'kwh') return { v: eb.energy, ...extra };
    if (ui.mode === 'kosten') {
      const mid = addDays(p.start, Math.floor(daysBetween(p.start, p.end) / 2));
      const c = contractAt(contracts, mid);
      if (!c) return { v: null, ...extra };
      const energy = isGas ? eb.energy : p.amount;
      const price = m.type === 'wasser' ? c.price : c.price / 100;
      return { v: energy * price + c.basePrice * p.share * (daysBetween(p.start, p.end) / 30.4375), ...extra };
    }
    return { v: p.amount };
  };

  const t = today();
  const from = ui.range === 'all' ? undefined : addMonths(`${t.slice(0, 7)}-01`, -(Number(ui.range) - 1));
  const months = series.length >= 2 ? periodSeries(series, { from, to: series[series.length - 1].date }) : [];
  const years = series.length >= 2 ? periodSeries(series, { unit: 'year' }) : [];
  const monthData = months.map((p) => ({ ...p, ...convert(p) }));
  const yearData = years.map((p) => ({ ...p, ...convert(p) }));

  const rate = dailyRate(series);
  const last365 = series.length >= 2 ? consumption(series, addDays(series[series.length - 1].date, -365), series[series.length - 1].date) : null;
  const yearNow = t.slice(0, 4);
  const lastDate = series.length ? series[series.length - 1].date : null;
  const firstDate = series.length ? series[0].date : null;
  const sameRangeNow = consumption(series, `${yearNow}-01-01`, lastDate || t);
  const sameRangePrev = lastDate ? consumption(series, `${yearNow - 1}-01-01`, addDays(lastDate, -365)) : null;
  // In kWh: jeweils mit den Faktoren der Verträge im Zeitraum
  const kwhOf = (from, to) => {
    if (!from || !to) return null;
    const a = from < firstDate ? firstDate : from;
    return a < to ? energyBetween(m, contracts, series, a, to).energy : null;
  };
  const kwh = ui.mode === 'kwh' && lastDate ? {
    last365: last365 == null ? null : kwhOf(addDays(lastDate, -365), lastDate),
    rate: lastDate > firstDate ? kwhOf(firstDate, lastDate) / daysBetween(firstDate, lastDate) : null,
    now: sameRangeNow == null ? null : kwhOf(`${yearNow}-01-01`, lastDate),
  } : null;
  const toUnit = (a, key) => (a == null ? null : kwh ? kwh[key] : a);
  const kpiUnit = ui.mode === 'kwh' ? 'kWh' : unitOf(m);
  const kpiDec = kpiUnit === 'kWh' ? 0 : 1;
  const change = sameRangeNow != null && sameRangePrev ? (sameRangeNow / sameRangePrev - 1) * 100 : null;

  view.innerHTML = `
    ${meterChips(m.id)}
    <div class="filters">
      <div class="seg" role="group" aria-label="Zeitraum">
        ${[['12', '12 Monate'], ['24', '24 Monate'], ['all', 'Alles']].map(([k, l]) => `<button type="button" data-range="${k}" aria-pressed="${ui.range === k}">${l}</button>`).join('')}
      </div>
      <div class="seg" role="group" aria-label="Einheit">
        <button type="button" data-mode="menge" aria-pressed="${ui.mode === 'menge'}">${unitOf(m)}</button>
        ${isGas ? `<button type="button" data-mode="kwh" aria-pressed="${ui.mode === 'kwh'}">kWh</button>` : ''}
        <button type="button" data-mode="kosten" aria-pressed="${ui.mode === 'kosten'}">€</button>
      </div>
    </div>
    ${isGas ? gasFactorHint(m) : ''}
    ${series.length < 2 ? `<section class="card"><p class="muted">Für eine Auswertung werden mindestens zwei Zählerstände gebraucht.
      <a href="#erfassen">Zählerstand erfassen</a></p></section>` : `
    <div class="kpis">
      <div class="kpi"><span class="k-label">Letzte 12 Monate</span><span class="k-value">${fmt(toUnit(last365, 'last365'), kpiDec)}<small> ${kpiUnit}</small></span>
        <span class="k-sub muted">${last365 == null ? 'noch nicht genug Daten' : 'gemessen'}</span></div>
      <div class="kpi"><span class="k-label">Ø pro Tag</span><span class="k-value">${fmt(toUnit(rate, 'rate'), kpiUnit === 'kWh' ? 1 : 3)}<small> ${kpiUnit}</small></span>
        <span class="k-sub muted">≈ ${fmt(toUnit(rate, 'rate') * 30.4375, kpiDec)} pro Monat</span></div>
      <div class="kpi"><span class="k-label">${yearNow} bisher</span><span class="k-value">${fmt(toUnit(sameRangeNow, 'now'), kpiDec)}<small> ${kpiUnit}</small></span>
        <span class="k-sub muted">${change == null ? 'kein Vorjahresvergleich' : `${Math.abs(change) < 0.5 ? '±' : change > 0 ? '▲' : '▼'} ${fmt(Math.abs(change), 0)} % zum Vorjahreszeitraum`}</span></div>
    </div>
    <section class="card">
      <div class="card-head"><h2>Verbrauch je Monat <span class="muted small">in ${unit}</span></h2>
        <button type="button" class="btn ghost small" id="toggle-table">${ui.table ? '📊 Diagramm' : '▤ Tabelle'}</button></div>
      ${ui.mode === 'kosten' && !contracts.length ? '<p class="msg warn">Für Kosten bitte unter „Verträge“ einen Vertrag mit Preisen anlegen.</p>' : ''}
      ${ui.table ? periodTable(monthData, unit, decimals) : barChart(monthData, { unit, decimals, color: `--c-${m.type}` })}
      <p class="small muted">Zwischen zwei Ablesungen wird gleichmäßiger Verbrauch angenommen. Hellere Balken: Monat nur teilweise durch Zählerstände abgedeckt.
        ${isGas && ui.mode !== 'menge' ? 'Umrechnung in kWh je Zeitraum mit dem Faktor aus dem gültigen Vertrag; <b>gestrichelte Balken</b>: Faktor geschätzt (kein Vertrag mit Umrechnungswert). Details beim Antippen bzw. in der Tabelle.' : ''}</p>
    </section>
    <section class="card">
      <h2>Verbrauch je Jahr <span class="muted small">in ${unit}</span></h2>
      ${ui.table ? periodTable(yearData, unit, decimals) : barChart(yearData, { unit, decimals, color: `--c-${m.type}`, wide: true })}
    </section>
    <section class="card">
      <h2>Zählerstand <span class="muted small">in ${unitOf(m)}</span></h2>
      ${lineChart(readingsOf(state, m.id), m)}
    </section>`}`;

  bindMeterChips(view, renderStats);
  bindGasHint(view);
  $$('[data-range]').forEach((b) => b.addEventListener('click', () => { ui.range = b.dataset.range; renderStats(); }));
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { ui.mode = b.dataset.mode; renderStats(); }));
  $('#toggle-table')?.addEventListener('click', () => { ui.table = !ui.table; renderStats(); });
}

function periodTable(data, unit, decimals) {
  const withFactor = data.some((p) => p.factorNote);
  return `<div class="table-wrap"><table><thead><tr><th>Zeitraum</th><th class="num">Verbrauch (${unit})</th><th class="num">gemessen</th>
    ${withFactor ? '<th>Umrechnung (kWh je m³)</th>' : ''}</tr></thead>
    <tbody>${data.map((p) => `<tr><td>${esc(p.label)}</td><td class="num">${fmt(p.v, decimals)}${p.est ? ' ≈' : ''}</td><td class="num">${fmt(p.share * 100, 0)} %</td>
      ${withFactor ? `<td class="small">${p.factorNote || ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}

/** Verwendete Faktoren eines Zeitraums als kurzer Text (HTML). */
function factorSummary(eb) {
  const seen = new Map();
  for (const part of eb.parts) seen.set(`${part.factor}|${part.info.note}`, part);
  return [...seen.values()].map((part) => `<b>${part.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })}</b> – ${esc(part.info.note)}`).join('<br>');
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((f) => f * p).find((x) => x >= v);
}

function barChart(data, { unit, decimals, color, wide = false }) {
  if (!data.length) return '<p class="muted">Keine Daten im Zeitraum.</p>';
  const W = 640;
  const H = 220;
  const padL = 48;
  const padB = 26;
  const padT = 10;
  const max = niceMax(Math.max(0, ...data.map((d) => d.v || 0)));
  const slot = (W - padL) / data.length;
  const bw = Math.max(4, Math.min(wide ? 64 : 36, slot - 2));
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  const every = Math.ceil(data.length / 12);
  const fill = `var(${color})`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Balkendiagramm Verbrauch in ${unit}">
    ${ticks.map((v) => `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/>
      <text x="${padL - 6}" y="${y(v) + 4}" class="axis" text-anchor="end">${fmt(v, v >= 100 || decimals === 0 ? 0 : decimals)}</text>`).join('')}
    ${data.map((d, i) => {
      const x = padL + i * slot + (slot - bw) / 2;
      const label = i % every === 0 ? `<text x="${x + bw / 2}" y="${H - 8}" class="axis" text-anchor="middle">${esc(d.label)}</text>` : '';
      const tipText = `<b>${esc(d.label)}</b><br>${d.v == null ? 'keine Daten' : `${fmt(d.v, decimals)} ${unit}`}${d.v != null && d.share < 0.999 ? `<br><span>nur ${fmt(d.share * 100, 0)} % des Zeitraums gemessen</span>` : ''}`
        + `${d.factorNote ? `<br><span>Umrechnung: ${d.factorNote}</span>` : ''}`;
      const hit = `<rect x="${padL + i * slot}" y="${padT}" width="${slot}" height="${H - padT - padB}" fill="transparent" data-tip="${esc(tipText)}"/>`;
      if (d.v == null || d.v <= 0) return label + hit;
      const top = y(d.v);
      const h = Math.max(1, y(0) - top);
      const r = Math.min(4, bw / 2, h);
      // oben abgerundet, unten gerade auf der Grundlinie
      const path = `M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y(0)} Z`;
      const est = d.est ? `stroke="${fill}" stroke-width="1.5" stroke-dasharray="4 3" fill-opacity="${d.share < 0.999 ? '.25' : '.5'}"` : (d.share < 0.999 ? 'fill-opacity=".45"' : '');
      return `<path d="${path}" fill="${fill}" ${est}/>${label}${hit}`;
    }).join('')}
    <line x1="${padL}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="base"/>
  </svg>`;
}

function lineChart(readings, m) {
  if (readings.length < 2) return '<p class="muted">Mindestens zwei Stände nötig.</p>';
  const W = 640;
  const H = 200;
  const padL = 64;
  const padB = 26;
  const padT = 10;
  const d0 = readings[0].date;
  const span = Math.max(1, daysBetween(d0, readings[readings.length - 1].date));
  const vals = readings.map((r) => r.value);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi === lo) { hi += 1; lo -= 1; }
  const x = (r) => padL + ((W - padL - 8) * daysBetween(d0, r.date)) / span;
  const y = (v) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
  // Linie bei Zählerwechsel unterbrechen
  let path = '';
  readings.forEach((r, i) => { path += `${i === 0 || r.reset ? 'M' : 'L'}${x(r).toFixed(1)},${y(r.value).toFixed(1)} `; });
  const ticks = [0, 0.5, 1].map((f) => lo + (hi - lo) * f);
  const labels = [readings[0], readings[Math.floor(readings.length / 2)], readings[readings.length - 1]];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf des Zählerstands">
    ${ticks.map((v) => `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/>
      <text x="${padL - 6}" y="${y(v) + 4}" class="axis" text-anchor="end">${fmt(v, 0)}</text>`).join('')}
    ${labels.map((r, i) => `<text x="${x(r)}" y="${H - 8}" class="axis" text-anchor="${['start', 'middle', 'end'][i]}">${formatDate(r.date, { short: true })}</text>`).join('')}
    <path d="${path}" fill="none" stroke="var(--c-${m.type})" stroke-width="2" stroke-linejoin="round"/>
    ${readings.map((r) => `<circle cx="${x(r)}" cy="${y(r.value)}" r="4" fill="var(--c-${m.type})" stroke="var(--surface)" stroke-width="2"/>
      <circle cx="${x(r)}" cy="${y(r.value)}" r="14" fill="transparent" data-tip="${esc(`<b>${formatDate(r.date)}</b><br>${valueText(m, r.value)}${r.reset ? '<br>Zählerwechsel' : ''}`)}"/>`).join('')}
  </svg>`;
}

// ---------- Verträge ----------

function renderContracts() {
  const t = today();
  const remindOn = isRemote() && serverInfo()?.homeAssistant && state.settings.notifyService;
  view.innerHTML = `
    <div class="page-head"><h2 class="page-title">Verträge</h2>
      <div class="row">
        <button type="button" class="btn small ghost" id="remind-settings" title="Erinnerung einstellen"
          aria-label="Erinnerung für ${esc(currentMeter().name)} einstellen">${icon(remindOn ? 'bell' : 'bellOff')} Erinnerung</button>
        <button type="button" class="btn primary small" id="add-contract">${icon('plus')} Vertrag</button>
      </div></div>
    ${meterChips(currentMeter().id)}
    ${[currentMeter()].map((m) => {
      const cs = contractsOf(state, m.id);
      const series = cumulative(readingsOf(state, m.id));
      return `<section class="card">
        <h2 class="with-ico t-${m.type}">${icon(m.type)} ${esc(m.name)}</h2>
        ${cs.length ? cs.map((c) => contractCard(m, c, contractReport(m, c, series, t, { contracts: cs }))).join('') : '<p class="muted small">Noch kein Vertrag.</p>'}
      </section>`;
    }).join('')}`;
  bindMeterChips(view, renderContracts);
  $('#add-contract').addEventListener('click', () => editContract(null));
  $('#remind-settings').addEventListener('click', openReminderSettings);
  loadReminderStatus();
  $$('[data-edit-contract]').forEach((b) => b.addEventListener('click', () => editContract(b.dataset.editContract)));
  $$('[data-follow]').forEach((b) => b.addEventListener('click', () => editContract(null, b.dataset.follow)));
}

/** In den Vertragskarten „✅ gesendet“ ergänzen. */
function loadReminderStatus() {
  if (!isRemote()) return;
  api('api/reminders').then(({ sent }) => {
    const set = new Set(sent);
    $$('[data-remind-key]').forEach((el) => { if (set.has(el.dataset.remindKey)) el.insertAdjacentHTML('beforeend', ' – ✅ gesendet'); });
  }).catch(() => {});
}

/** Einstellungen der Erinnerung (Gerät, tägliche Prüfzeit) im Dialog. */
function openReminderSettings() {
  const ha = isRemote() && serverInfo()?.homeAssistant;
  openDialog(`
    <h2 class="with-ico">${icon('bell')} Erinnerung</h2>
    <div id="rem-meter"></div>
    ${ha ? `
      <h3 class="small">Für alle Verträge</h3>
      <label>Benachrichtigung an
        <select id="remind-service"><option value="">wird geladen …</option></select></label>
      <label>Täglich prüfen um
        <input type="time" id="check-time" value="${esc(state.settings.checkTime)}"></label>
      <p class="small muted">Der Raspberry Pi prüft <b>einmal am Tag</b> zu dieser Uhrzeit, ob eine Erinnerung fällig ist,
        und schickt sie über Home Assistant aufs Handy – auch wenn die App geschlossen ist.</p>
      <p class="small" id="next-check"></p>`
    : `<p class="small muted">${isRemote() ? 'Der Server ist nicht mit Home Assistant verbunden.' : 'Benachrichtigungen aufs Handy gibt es, wenn die App auf dem Raspberry Pi läuft.'}
        Bis dahin zeigt die Vertragskarte ab dem Erinnerungstag einen Hinweis.</p>`}
    <div class="row end"><span class="grow"></span><button type="button" class="btn primary" data-close>Fertig</button></div>`, async (root) => {
    dialog.addEventListener('close', renderContracts, { once: true });
    // Erinnerung des Vertrags zum gerade gewählten Zähler (Strom, Gas, Wasser …)
    const showMeter = () => {
      const box = $('#rem-meter', root);
      const m = currentMeter();
      const c = relevantContract(state, m.id, today());
      box.innerHTML = `${meterChips(m.id, 'data-rem-meter')}
        ${c ? `<fieldset><legend>${esc(m.name)}: ${esc(c.provider || 'Vertrag')} <span class="muted small">bis ${formatDate(c.end)}</span></legend>
            <p class="small">Kündigungsfrist: <b>${c.noticePeriod ? esc(noticeText(c)) : 'nicht eingetragen'}</b>${c.noticePeriod ? ` → kündigen bis <b>${formatDate(noticeDeadline(c))}</b>` : ''}
              <button type="button" class="link small" data-edit-rem="${esc(c.id)}">ändern</button></p>
            ${reminderControls(c.reminder, !!c.noticePeriod)}
          </fieldset>`
        : `<p class="msg warn">Für ${esc(m.name)} gibt es noch keinen Vertrag. <button type="button" class="link" data-new-contract>Vertrag anlegen</button></p>`}`;
      $$('[data-rem-meter]', box).forEach((b) => b.addEventListener('click', () => { ui.meter = b.dataset.remMeter; document.body.dataset.type = currentMeter().type; showMeter(); }));
      $('[data-new-contract]', box)?.addEventListener('click', () => { dialog.close(); editContract(null); });
      $('[data-edit-rem]', box)?.addEventListener('click', () => { dialog.close(); editContract(c.id); });
      if (!c) return;
      bindReminderControls(box, () => ({ end: c.end, deadline: noticeDeadline(c) }), (reminder) => {
        c.reminder = reminder;
        save();
      });
    };
    showMeter();
    if (!ha) return;
    const showNext = () => api('api/reminders').then(({ nextCheck }) => {
      const nc = $('#next-check', root);
      if (nc && nextCheck) {
        const d = new Date(nextCheck);
        nc.textContent = `Nächste Prüfung: ${formatDate(toDateStr(d))}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} Uhr`;
      }
    }).catch(() => {});
    showNext();
    const sel = $('#remind-service', root);
    try {
      const services = await api('api/notify/services');
      const cur = state.settings.notifyService;
      sel.innerHTML = `<option value="">– keine Benachrichtigung –</option>${services.map((x) => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${x.mobile ? '📱 ' : ''}${esc(x.name)}</option>`).join('')}`;
      if (cur && !services.some((x) => x.id === cur)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(cur)}" selected>${esc(cur)} (nicht gefunden)</option>`);
    } catch (e) {
      sel.innerHTML = `<option value="">Geräte nicht ladbar: ${esc(e.message)}</option>`;
    }
    sel.addEventListener('change', () => {
      state.settings.notifyService = sel.value;
      save();
      toast(sel.value ? 'Erinnerungen gehen an dieses Gerät' : 'Erinnerungen ausgeschaltet');
    });
    $('#check-time', root).addEventListener('change', (e) => {
      if (!/^\d{2}:\d{2}$/.test(e.target.value)) return;
      state.settings.checkTime = e.target.value;
      save();
      toast(`Tägliche Prüfung um ${e.target.value} Uhr`);
      setTimeout(showNext, 600); // Server plant neu
    });
  });
}

/** Eingabe „Erinnerung x Tage vor Kündigungstermin“ – im Vertragsdialog und in den Erinnerungs-Einstellungen. */
function reminderControls(rem, hasNotice) {
  return `<div class="rem-controls">
    <label class="check-line"><input type="checkbox" name="remEnabled" ${rem.enabled ? 'checked' : ''}> Erinnern</label>
    <label class="rem-days" data-rem>
      <input name="remDays" type="number" min="0" max="730" inputmode="numeric" value="${rem.days}" aria-label="Tage vorher">
      <span data-rem-ref>Tage vor ${hasNotice ? 'Ablauf der Kündigungsfrist' : 'Vertragsende'}</span></label>
    <div class="chips small-chips" data-rem>${[7, 14, 30, 60].map((d) => `<button type="button" class="chip" data-days="${d}" aria-label="${d} Tage">${d}</button>`).join('')}</div>
    <p class="small rem-preview" data-rem-preview></p>
  </div>`;
}

/** base() liefert { end, deadline } – deadline = Kündigungstermin oder null. onChange(reminder) bei jeder Änderung. */
function bindReminderControls(root, base, onChange) {
  const box = $('.rem-controls', root);
  const en = $('[name="remEnabled"]', box);
  const days = $('[name="remDays"]', box);
  const sync = (changed) => {
    $$('[data-rem]', box).forEach((x) => { x.hidden = !en.checked; });
    const n = parseInt(days.value, 10);
    const { end, deadline } = base();
    $('[data-rem-ref]', box).textContent = `Tage vor ${deadline ? 'Ablauf der Kündigungsfrist' : 'Vertragsende'}`;
    const pv = $('[data-rem-preview]', box);
    if (!en.checked) pv.innerHTML = '<span class="muted">Keine Erinnerung für diesen Vertrag.</span>';
    else if (end && n >= 0) {
      const ref = deadline || end;
      const d = addDays(ref, -n);
      const past = d < today();
      pv.innerHTML = `${deadline ? `Kündigen bis <b>${formatDate(deadline)}</b> · ` : `Vertragsende <b>${formatDate(end)}</b> · `}Erinnerung am <b>${formatDate(d)}</b>`
        + `${isRemote() ? ` <span class="muted">um ${esc(state.settings.checkTime)} Uhr</span>` : ''}`
        + `${past && ref >= today() ? ' <span class="muted">(Termin liegt schon zurück – kommt bei der nächsten Prüfung)</span>' : ''}`
        + `${ref < today() ? ` <span class="bad">(${deadline ? 'Kündigungsfrist' : 'Vertrag'} schon abgelaufen)</span>` : ''}`
        + `${deadline ? '' : '<br><span class="muted">Tipp: Kündigungsfrist eintragen, dann wird rechtzeitig vor dem Kündigungstermin erinnert.</span>'}`;
    } else pv.textContent = '';
    $$('[data-days]', box).forEach((b) => b.setAttribute('aria-selected', String(Number(b.dataset.days) === n)));
    if (changed && (n >= 0 || !en.checked)) onChange?.(normalizeReminder({ enabled: en.checked, days: days.value }));
  };
  en.addEventListener('change', () => sync(true));
  days.addEventListener('input', () => sync(true));
  $$('[data-days]', box).forEach((b) => b.addEventListener('click', () => { days.value = b.dataset.days; sync(true); }));
  sync(false);
  return () => sync(false);
}

function reminderLine(c, rep) {
  const r = c.reminder;
  if (!r.enabled) return '<p class="small muted remind-line">🔕 Keine Erinnerung</p>';
  if (rep.status === 'ended') return '';
  const date = reminderDate(c);
  const noDevice = isRemote() && serverInfo()?.homeAssistant && !state.settings.notifyService;
  return `<p class="small remind-line" data-remind-key="${esc(reminderKey(c))}">🔔 Erinnerung am <b>${formatDate(date)}</b>
    <span class="muted">(${r.days} Tage vor ${c.noticePeriod ? `Kündigungstermin ${formatDate(noticeDeadline(c))}` : 'Vertragsende'}${isRemote() ? `, Prüfung um ${esc(state.settings.checkTime)} Uhr` : ''})</span>${noDevice ? ' – <span class="bad">kein Gerät gewählt</span>' : ''}</p>`;
}

function contractCard(m, c, rep) {
  const energyUnit = TYPES[m.type].energy;
  const statusText = { future: 'beginnt am ' + formatDate(c.start), ended: 'beendet', running: `noch ${rep.daysLeft} Tage` }[rep.status];
  const balance = rep.balance;
  const balanceHtml = balance == null ? '<span class="muted">– (Zählerstände fehlen)</span>'
    : balance >= 0 ? `<b class="good">≈ ${fmtEuro(balance)} Guthaben</b>` : `<b class="bad">≈ ${fmtEuro(-balance)} Nachzahlung</b>`;
  const priceText = m.type === 'wasser' ? `${fmt(c.price, 2)} €/m³` : `${fmt(c.price, 2)} ct/kWh`;
  const deadline = noticeDeadline(c);
  const soon = rep.status === 'running' && (c.reminder.enabled ? today() >= reminderDate(c) : rep.daysLeft <= 90);
  const dlLeft = deadline ? daysBetween(today(), deadline) + 1 : null;
  return `<article class="contract">
    <div class="row between">
      <div><b>${esc(c.provider || 'Vertrag')}</b>${c.tariff ? ` <span class="muted">· ${esc(c.tariff)}</span>` : ''}
        <div class="small muted">${formatDate(c.start)} – ${formatDate(c.end)} · ${rep.months} Monate · ${statusText}</div></div>
      <button type="button" class="btn ghost small" data-edit-contract="${esc(c.id)}">Bearbeiten</button>
    </div>
    ${reminderLine(c, rep)}
    <div class="progress" aria-label="Laufzeit ${fmt(rep.progress * 100, 0)} % vergangen"><span style="width:${(rep.progress * 100).toFixed(1)}%"></span></div>
    ${soon ? (deadline
      ? `<p class="msg ${dlLeft > 0 ? 'warn' : 'error'}">⏰ ${dlLeft > 0 ? `Kündigen bis <b>${formatDate(deadline)}</b> – noch ${dlLeft} ${dlLeft === 1 ? 'Tag' : 'Tage'}` : `Kündigungsfrist am ${formatDate(deadline)} abgelaufen`}. Vertrag endet in ${rep.daysLeft} Tagen.</p>`
      : `<p class="msg warn">⏰ Vertrag endet in ${rep.daysLeft} Tagen${c.notice ? ` – Kündigungsfrist: ${esc(c.notice)}` : ''}.</p>`) : ''}
    <dl class="facts">
      <div><dt>Arbeitspreis</dt><dd>${priceText}</dd></div>
      <div><dt>Grundpreis</dt><dd>${fmtEuro(c.basePrice)} / Monat</dd></div>
      <div><dt>Abschlag</dt><dd>${fmtEuro(c.advance)} / Monat</dd></div>
      ${noticeText(c) ? `<div><dt>Kündigungsfrist</dt><dd>${esc(noticeText(c))}${deadline ? `<br><span class="small muted">kündigen bis ${formatDate(deadline)}</span>` : ''}</dd></div>` : ''}
      ${m.type === 'gas' ? `<div class="span"><dt>Umrechnung Gas</dt><dd>${rep.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })} kWh je m³
        <span class="small ${rep.factorInfo.estimated ? 'bad' : 'muted'}">– ${c.factor
          ? (c.factorOrigin === 'zaehler' ? 'vom Zähler übernommen – bitte mit der Abrechnung prüfen'
            : c.brennwert && c.zustand ? `Brennwert ${fmt(c.brennwert, 3)} × Zustandszahl ${fmt(c.zustand, 4)} (von der Abrechnung)` : 'von der Abrechnung')
          : `${esc(rep.factorInfo.note)}. Bitte unter „Bearbeiten“ eintragen.`}</span></dd></div>` : ''}
    </dl>
    <dl class="facts report">
      <div><dt>Verbrauch bisher</dt><dd>${fmt(rep.untilTodayEnergy, energyUnit === 'kWh' ? 0 : 1)} ${energyUnit}
        ${m.type === 'gas' && rep.untilToday != null ? `<span class="muted small">(${fmt(rep.untilToday, 1)} m³)</span>` : ''}</dd></div>
      <div><dt>Kosten bisher</dt><dd>${fmtEuro(rep.costSoFar)}</dd></div>
      <div><dt>Abschläge bisher</dt><dd>${fmtEuro(rep.paidSoFar)}</dd></div>
      <div><dt>Prognose Verbrauch</dt><dd>${fmt(rep.projectedEnergy, energyUnit === 'kWh' ? 0 : 1)} ${energyUnit}</dd></div>
      <div><dt>Prognose Kosten</dt><dd>${fmtEuro(rep.projectedCost)}</dd></div>
      <div><dt>Abschläge gesamt</dt><dd>${fmtEuro(rep.advanceTotal)}</dd></div>
      <div class="span"><dt>Voraussichtlich zum Vertragsende</dt><dd>${balanceHtml}</dd></div>
      ${rep.suggestedAdvance != null && Math.abs(rep.suggestedAdvance - c.advance) >= 5 ? `<div class="span"><dt>Passender Abschlag</dt><dd>${fmtEuro(rep.suggestedAdvance)} / Monat</dd></div>` : ''}
    </dl>
    ${rep.measuredTo ? `<p class="small muted">Gemessen vom ${formatDate(rep.measuredFrom)} bis ${formatDate(rep.measuredTo)}, Rest geschätzt (Vorjahr bzw. Durchschnitt).</p>` : ''}
    ${rep.status !== 'future' ? `<button type="button" class="link small" data-follow="${esc(c.id)}">+ Folgevertrag ab ${formatDate(addDays(c.end, 1))}</button>` : ''}
  </article>`;
}

function editContract(id, followId) {
  const existing = id ? state.contracts.find((c) => c.id === id) : null;
  const base = followId ? state.contracts.find((c) => c.id === followId) : null;
  const meter = meterById(existing?.meterId || base?.meterId) || currentMeter();
  const start = existing?.start || (base ? addDays(base.end, 1) : `${today().slice(0, 7)}-01`);
  const c = existing || {
    meterId: meter.id, provider: base?.provider || '', tariff: '', customerNo: base?.customerNo || '', start,
    end: addDays(addMonths(start, 12), -1), price: base?.price ?? '', basePrice: base?.basePrice ?? '', advance: base?.advance ?? '',
    factor: base?.factor ?? null, brennwert: base?.brennwert ?? null, zustand: base?.zustand ?? null, notice: base?.notice || '', noticePeriod: base?.noticePeriod || null, note: '', reminder: normalizeReminder(base?.reminder),
  };
  const rem = c.reminder || normalizeReminder(null);
  openDialog(`
    <form id="contract-form" autocomplete="off">
      <h2>${existing ? 'Vertrag bearbeiten' : 'Neuer Vertrag'}</h2>
      <label>Zähler
        <select name="meterId">${state.meters.map((m) => `<option value="${esc(m.id)}" ${m.id === c.meterId ? 'selected' : ''}>${TYPES[m.type].icon} ${esc(m.name)}</option>`).join('')}</select>
      </label>
      <div class="grid2">
        <label>Anbieter <input name="provider" value="${esc(c.provider)}" placeholder="z. B. Stadtwerke"></label>
        <label>Tarif <input name="tariff" value="${esc(c.tariff)}" placeholder="optional"></label>
      </div>
      <label>Kunden-/Vertragsnummer <input name="customerNo" value="${esc(c.customerNo)}" placeholder="optional"></label>
      <fieldset><legend>Laufzeit</legend>
        <div class="grid3">
          <label>von ${dateField('start', c.start)}</label>
          <label>bis ${dateField('end', c.end)}</label>
          <label>Monate <input name="months" inputmode="numeric" value="${monthsBetween(c.start, c.end)}"></label>
        </div>
        <label>Kündigungsfrist <span class="unit">zum Vertragsende</span>
          <span class="notice-row">
            <input name="noticeN" type="number" min="0" max="730" inputmode="numeric" value="${c.noticePeriod?.n ?? ''}" placeholder="–" aria-label="Kündigungsfrist Anzahl">
            <select name="noticeUnit" aria-label="Kündigungsfrist Einheit">${Object.entries(NOTICE_UNITS).map(([u, [, pl]]) => `<option value="${u}" ${(c.noticePeriod?.unit || 'monate') === u ? 'selected' : ''}>${pl}</option>`).join('')}</select>
          </span></label>
        ${c.notice && !c.noticePeriod ? `<p class="small muted">Bisher notiert: „${esc(c.notice)}“</p>` : ''}
        <div class="rem-box">
          <div class="rem-head">🔔 Erinnerung</div>
          ${reminderControls(rem, !!c.noticePeriod)}
          ${existing && isRemote() ? '<button type="button" class="btn small" id="rem-test" data-rem>🧪 Erinnerung jetzt testen</button> <span id="rem-test-msg" class="small"></span>' : ''}
        </div>
      </fieldset>
      <fieldset><legend>Preise</legend>
        <div class="grid3">
          <label>Arbeitspreis <span class="unit" data-price-unit></span><input name="price" inputmode="decimal" required value="${numIn(c.price)}"></label>
          <label>Grundpreis <span class="unit">€/Monat</span><input name="basePrice" inputmode="decimal" value="${numIn(c.basePrice)}"></label>
          <label>Abschlag <span class="unit">€/Monat</span><input name="advance" inputmode="decimal" value="${numIn(c.advance)}"></label>
        </div>
        <p class="small muted">Grundpreis pro Jahr? Einfach „/12“ dahinter schreiben, z. B. <code>150/12</code>.</p>
      </fieldset>
      <fieldset data-gas><legend>🔥 Abrechnung Gas: Umrechnung in kWh</legend>
        ${gasFields(c, { optional: true, fallback: gasFactorInfo(meter, contractsOf(state, meter.id).filter((x) => x.id !== c.id), c.start) })}
      </fieldset>
      <label>Notiz <input name="note" value="${esc(c.note)}" placeholder="optional"></label>
      <div class="row end">
        ${existing ? '<button type="button" class="btn danger ghost" id="del-contract">Löschen</button>' : ''}
        <span class="grow"></span>
        <button type="button" class="btn" data-close>Abbrechen</button>
        <button class="btn primary" type="submit">Speichern</button>
      </div>
    </form>`, (root) => {
    const form = $('#contract-form', root);
    bindDateFields(form);
    const el = form.elements;
    const syncType = () => {
      const m = meterById(el.meterId.value);
      $('[data-price-unit]', form).textContent = TYPES[m.type].priceUnit;
      $('[data-gas]', form).hidden = m.type !== 'gas';
    };
    syncType();
    el.meterId.addEventListener('change', syncType);
    bindGasFields(form);
    const noticeOf = () => normalizeNotice({ n: el.noticeN.value, unit: el.noticeUnit.value });
    const syncRem = bindReminderControls(form, () => ({
      end: el.end.value, deadline: el.end.value && noticeOf() ? noticeDeadline({ end: el.end.value, noticePeriod: noticeOf() }) : null,
    }));
    // setTimeout: erst nachdem „Monate“/„von“ das Ende angepasst haben
    ['end', 'noticeN', 'noticeUnit', 'start', 'months'].forEach((n) => {
      el[n].addEventListener('input', () => setTimeout(syncRem));
      el[n].addEventListener('change', () => setTimeout(syncRem));
    });
    $('#rem-test', form)?.addEventListener('click', async () => {
      const out = $('#rem-test-msg', form);
      out.textContent = 'wird gesendet …';
      try {
        await api('api/reminders/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contractId: existing.id }) });
        out.textContent = '✅ gesendet – schau aufs Handy';
      } catch (e) { out.textContent = `⛔ ${e.message}`; }
    });
    el.months.addEventListener('input', () => {
      const n = parseInt(el.months.value, 10);
      if (n > 0 && el.start.value) setDateField(el.end, addDays(addMonths(el.start.value, n), -1));
    });
    const syncMonths = () => { if (el.start.value && el.end.value && el.end.value >= el.start.value) el.months.value = monthsBetween(el.start.value, el.end.value); };
    el.end.addEventListener('change', syncMonths);
    el.start.addEventListener('change', () => {
      const n = parseInt(el.months.value, 10);
      if (n > 0 && el.start.value) setDateField(el.end, addDays(addMonths(el.start.value, n), -1));
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const data = {
        meterId: fd.get('meterId'), provider: fd.get('provider').trim(), tariff: fd.get('tariff').trim(),
        customerNo: fd.get('customerNo').trim(), start: fd.get('start'), end: fd.get('end'),
        price: calc(fd.get('price')) ?? 0, basePrice: calc(fd.get('basePrice')) ?? 0, advance: calc(fd.get('advance')) ?? 0,
        factor: calc(fd.get('factor')), brennwert: calc(fd.get('brennwert')), zustand: calc(fd.get('zustand')),
        // Herkunftsvermerk bleibt nur, solange der übernommene Wert unverändert ist
        factorOrigin: existing?.factorOrigin === 'zaehler' && calc(fd.get('factor')) === existing.factor ? 'zaehler' : '',
        noticePeriod: noticeOf(), notice: noticeOf() ? '' : (existing?.notice || base?.notice || ''), note: fd.get('note').trim(),
        reminder: normalizeReminder({ enabled: fd.get('remEnabled') === 'on', days: fd.get('remDays') }),
      };
      if (data.end < data.start) return toast('Das Ende liegt vor dem Beginn.');
      if (meterById(data.meterId).type !== 'gas') Object.assign(data, { factor: null, brennwert: null, zustand: null });
      if (existing) Object.assign(existing, data);
      else state.contracts.push({ id: uid(), ...data });
      setState(state); // früher am Zähler eingetragene Umrechnung in den Vertrag übernehmen
      save();
      dialog.close();
      route();
    });
    $('#del-contract', root)?.addEventListener('click', () => {
      if (!confirm('Vertrag löschen?')) return;
      state.contracts = state.contracts.filter((x) => x.id !== existing.id);
      save();
      dialog.close();
      route();
    });
  });
}

/** Zahl oder einfache Rechnung (×, /, *) lesen: „150/12“, „11,2*0,95“. */
function calc(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  const parts = s.split(/([*×x/:])/);
  let v = parseNumber(parts[0]);
  for (let i = 1; i < parts.length && v != null; i += 2) {
    const n = parseNumber(parts[i + 1]);
    if (n == null) return null;
    v = parts[i] === '/' || parts[i] === ':' ? (n ? v / n : null) : v * n;
  }
  return v == null ? null : round(v, 5);
}

// ---------- Zähler & Daten ----------

function renderMore() {
  view.innerHTML = `
    <div class="page-head"><h2 class="page-title">Zähler</h2>
      <button type="button" class="btn primary small" id="add-meter">${icon('plus')} Zähler</button></div>
    <section class="card">
      <ul class="meters">${state.meters.map((m) => {
        const n = state.readings.filter((r) => r.meterId === m.id).length;
        return `<li><button type="button" class="meter-row" data-edit-meter="${esc(m.id)}">
          <span class="m-ico t-${m.type}" aria-hidden="true">${icon(m.type)}</span>
          <span><b>${esc(m.name)}</b><br><span class="small muted">${TYPES[m.type].name} · ${unitOf(m)}${m.number ? ` · Nr. ${esc(m.number)}` : ''}${m.type === 'gas' ? (() => { const gi = gasFactorInfo(m, contractsOf(state, m.id), today()); return ` · ${gi.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })} kWh/m³ (${gi.estimated ? 'geschätzt' : 'aus Vertrag'})`; })() : ''} · ${n} Stände</span></span>
          <span class="muted">${icon('chevron')}</span></button></li>`;
      }).join('')}</ul>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="with-ico">${icon('bell')} Benachrichtigung</h2>
        <button type="button" class="btn small" id="notify-test">Testen</button></div>
      <p class="small muted">${isRemote() ? (serverInfo()?.homeAssistant
        ? 'Test-Benachrichtigung über Home Assistant an die Companion App schicken – sofort oder zu einer bestimmten Zeit.'
        : 'Der Server läuft, ist aber nicht mit Home Assistant verbunden (siehe Anleitung).')
        : 'Benachrichtigungen an die Home-Assistant-App gehen nur, wenn die App auf dem Raspberry Pi läuft.'}</p>
    </section>

    <section class="card">
      <h2>Daten</h2>
      <p class="small muted">${isRemote()
        ? 'Daten und Fotos liegen auf dem Raspberry Pi – für alle Geräte gleich und im Home-Assistant-Backup enthalten.'
        : 'Alle Daten und Fotos bleiben nur auf diesem Gerät. Regelmäßig eine Sicherung speichern!'}</p>
      <div class="stack">
        <button type="button" class="btn" id="backup">💾 Sicherung speichern (mit Fotos)</button>
        <button type="button" class="btn" id="backup-small">💾 Sicherung ohne Fotos</button>
        <label class="btn"><input type="file" accept="application/json,.json" id="restore" hidden>📂 Sicherung laden</label>
        <button type="button" class="btn" id="csv">📄 Zählerstände als CSV (Excel)</button>
        <button type="button" class="btn danger ghost" id="wipe">Alle Daten löschen</button>
      </div>
      <p id="storage" class="small muted"></p>
    </section>

    <section class="card">
      <h2>Als App installieren</h2>
      <p class="small">iPhone: in Safari <b>Teilen → Zum Home-Bildschirm</b>. Android: im Chrome-Menü <b>App installieren</b>.
        Die Texterkennung wird beim ersten Mal geladen (ca. 4 MB) und funktioniert danach auch offline.</p>
    </section>`;

  $('#notify-test').addEventListener('click', openNotifyTest);
  $('#add-meter').addEventListener('click', () => editMeter(null));
  $$('[data-edit-meter]').forEach((b) => b.addEventListener('click', () => editMeter(b.dataset.editMeter)));
  $('#backup').addEventListener('click', () => backup(true));
  $('#backup-small').addEventListener('click', () => backup(false));
  $('#restore').addEventListener('change', restore);
  $('#csv').addEventListener('click', () => download(`zaehlerstaende-${today()}.csv`, `﻿${toCsv(state)}`, 'text/csv'));
  $('#wipe').addEventListener('click', async () => {
    if (!confirm(`Wirklich alle Zählerstände, Verträge und Fotos löschen?${isRemote() ? ' Das gilt für alle Geräte.' : ''}`)) return;
    state = normalizeState(null);
    ui.meter = state.meters[0].id;
    save();
    await clearPhotos().catch(() => {});
    renderMore();
    toast('Alle Daten gelöscht');
  });
  navigator.storage?.estimate?.().then(({ usage }) => {
    if (usage != null) $('#storage').textContent = `Belegter Speicher: ${fmt(usage / 1048576, 1)} MB`;
  }).catch(() => {});
}

function editMeter(id, after = renderMore) {
  const m = id ? meterById(id) : { type: 'strom', name: '', number: '', decimals: 1, factor: DEFAULT_GAS_FACTOR, note: '' };
  const used = id && (state.readings.some((r) => r.meterId === id) || state.contracts.some((c) => c.meterId === id));
  openDialog(`
    <form id="meter-form" autocomplete="off">
      <h2>${id ? 'Zähler bearbeiten' : 'Neuer Zähler'}</h2>
      <label>Art
        <select name="type" ${used ? 'disabled' : ''}>${TYPE_IDS.map((t) => `<option value="${t}" ${t === m.type ? 'selected' : ''}>${TYPES[t].icon} ${TYPES[t].name} (${TYPES[t].unit})</option>`).join('')}</select>
      </label>
      <div class="grid2">
        <label>Name <input name="name" value="${esc(m.name)}" placeholder="z. B. Strom Wohnung"></label>
        <label>Zählernummer <input name="number" value="${esc(m.number)}" placeholder="optional"></label>
      </div>
      <label>Nachkommastellen am Zähler <span class="unit">(rote Ziffern / nach dem Komma)</span>
        <input name="decimals" type="number" min="0" max="4" value="${m.decimals}"></label>
      <p class="small muted" data-gas>🔥 Die Umrechnung in kWh (Brennwert × Zustandszahl) gehört zur Abrechnung und wird im
        <b>Vertrag</b> eingetragen.${id && m.factor && m.factor !== DEFAULT_GAS_FACTOR ? ` Bisher hier eingetragen: ${m.factor.toLocaleString('de-DE', { maximumFractionDigits: 4 })} kWh je m³ – wird als Schätzung genutzt und beim Anlegen eines Vertrags dorthin übernommen.` : ''}</p>
      <label>Notiz <input name="note" value="${esc(m.note)}" placeholder="z. B. Keller, links"></label>
      <div class="row end">
        ${id && state.meters.length > 1 ? '<button type="button" class="btn danger ghost" id="del-meter">Löschen</button>' : ''}
        <span class="grow"></span>
        <button type="button" class="btn" data-close>Abbrechen</button>
        <button class="btn primary" type="submit">Speichern</button>
      </div>
    </form>`, (root) => {
    const form = $('#meter-form', root);
    const el = form.elements;
    const syncType = () => {
      $('[data-gas]', form).hidden = el.type.value !== 'gas';
      if (!id) el.decimals.value = TYPES[el.type.value].decimals;
    };
    syncType();
    el.type.addEventListener('change', syncType);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const type = used ? m.type : el.type.value;
      const data = {
        type,
        name: el.name.value.trim() || TYPES[type].name,
        number: el.number.value.trim(),
        decimals: Math.min(4, Math.max(0, parseInt(el.decimals.value, 10) || 0)),
        factor: type === 'gas' ? m.factor || DEFAULT_GAS_FACTOR : null,
        brennwert: type === 'gas' ? m.brennwert ?? null : null,
        zustand: type === 'gas' ? m.zustand ?? null : null,
        note: el.note.value.trim(),
      };
      if (id) Object.assign(m, data);
      else { const nm = { id: uid(), ...data }; state.meters.push(nm); ui.meter = nm.id; }
      save();
      dialog.close();
      after();
    });
    $('#del-meter', root)?.addEventListener('click', () => {
      const n = state.readings.filter((r) => r.meterId === id).length;
      if (!confirm(`Zähler „${m.name}“${n ? ` mit ${n} Ständen und allen Verträgen` : ''} löschen?`)) return;
      state.readings.filter((r) => r.meterId === id && r.photo).forEach((r) => deletePhoto(r.id).catch(() => {}));
      state.meters = state.meters.filter((x) => x.id !== id);
      state.readings = state.readings.filter((r) => r.meterId !== id);
      state.contracts = state.contracts.filter((c) => c.meterId !== id);
      if (ui.meter === id) ui.meter = state.meters[0].id;
      save();
      dialog.close();
      after();
    });
  });
}

// ---------- Benachrichtigung testen ----------

const pad2 = (n) => String(n).padStart(2, '0');
const timeStr = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const STATUS = { planned: '⏳ geplant', sent: '✅ gesendet', failed: '⛔ fehlgeschlagen' };

async function openNotifyTest() {
  const soon = new Date(Date.now() + 2 * 60e3);
  openDialog(`
    <form id="notify-form" autocomplete="off">
      <h2>🔔 Benachrichtigung testen</h2>
      ${isRemote() ? '' : '<p class="msg warn">Diese Funktion braucht den Server auf dem Raspberry Pi (Home-Assistant-Add-on).</p>'}
      <label>Gerät (Home Assistant Companion App)
        <select name="service" required><option value="">wird geladen …</option></select>
      </label>
      <div class="grid2">
        <label>Datum <input type="date" name="date" required value="${toDateStr(soon)}"></label>
        <label>Uhrzeit <input type="time" name="time" required value="${timeStr(soon)}"></label>
      </div>
      <label>Titel <input name="title" value="ZählerStand"></label>
      <label>Text <input name="message" value="Test-Benachrichtigung – es klappt! 🎉"></label>
      <div id="notify-msg" aria-live="polite"></div>
      <div class="row end">
        <button type="button" class="btn" id="notify-now">Jetzt senden</button>
        <span class="grow"></span>
        <button type="button" class="btn" data-close>Schließen</button>
        <button type="submit" class="btn primary">Planen</button>
      </div>
      <h3 class="small">Verlauf</h3>
      <ul id="notify-jobs" class="jobs"><li class="muted small">–</li></ul>
    </form>`, async (root) => {
    const form = $('#notify-form', root);
    const msg = $('#notify-msg', root);
    const show = (text, level = 'ok') => { msg.innerHTML = text ? `<p class="msg ${level}">${text}</p>` : ''; };
    if (!isRemote()) { $$('button:not([data-close])', form).forEach((b) => { b.disabled = true; }); return; }

    try {
      const services = await api('api/notify/services');
      const sel = form.elements.service;
      const last = localStorage.getItem('zaehlerstand-notify-service');
      sel.innerHTML = services.length
        ? services.map((s) => `<option value="${esc(s.id)}" ${s.id === last ? 'selected' : ''}>${s.mobile ? '📱 ' : ''}${esc(s.name)} (notify.${esc(s.id)})</option>`).join('')
        : '<option value="">Kein Gerät gefunden – Companion App mit Home Assistant verbinden</option>';
    } catch (e) {
      show(`Geräte konnten nicht geladen werden: ${esc(e.message)}`, 'error');
    }

    const refresh = async () => {
      try {
        const { jobs } = await api('api/notify');
        $('#notify-jobs', root).innerHTML = jobs.length ? jobs.map((j) => {
          const at = new Date(j.at);
          return `<li><span><b>${formatDate(toDateStr(at))} ${timeStr(at)}</b> · ${esc(j.service.replace(/^mobile_app_/, ''))}<br>
            <span class="small">${STATUS[j.status] || j.status}${j.error ? ` – ${esc(j.error)}` : ''}</span></span>
            ${j.status === 'planned' ? `<button type="button" class="btn ghost small" data-cancel="${esc(j.id)}">Löschen</button>` : ''}</li>`;
        }).join('') : '<li class="muted small">Noch nichts gesendet.</li>';
        $$('[data-cancel]', root).forEach((b) => b.addEventListener('click', async () => {
          await api(`api/notify/${encodeURIComponent(b.dataset.cancel)}`, { method: 'DELETE' }).catch(() => {});
          refresh();
        }));
      } catch { /* egal */ }
    };
    refresh();
    const timer = setInterval(() => (dialog.open ? refresh() : clearInterval(timer)), 5000);

    const submit = async (at) => {
      const service = form.elements.service.value;
      if (!service) return show('Bitte ein Gerät auswählen.', 'warn');
      localStorage.setItem('zaehlerstand-notify-service', service);
      try {
        const job = await api('api/notify', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ service, at, title: form.elements.title.value, message: form.elements.message.value }),
        });
        if (job.status === 'sent') show('✅ Gesendet – kommt die Benachrichtigung auf dem Handy an?');
        else if (job.status === 'failed') show(`⛔ ${esc(job.error)}`, 'error');
        else {
          const d = new Date(job.at);
          show(`⏳ Geplant für ${formatDate(toDateStr(d))} um ${timeStr(d)} Uhr. Das Add-on sendet sie, auch wenn diese Seite geschlossen ist.`);
        }
        refresh();
      } catch (e) {
        show(`⛔ ${esc(e.message)}`, 'error');
      }
    };
    $('#notify-now', root).addEventListener('click', () => submit(Date.now()));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // Datum und Uhrzeit gelten in der Zeitzone dieses Geräts
      const at = new Date(`${form.elements.date.value}T${form.elements.time.value}:00`).getTime();
      if (!Number.isFinite(at)) return show('Bitte Datum und Uhrzeit angeben.', 'warn');
      if (at < Date.now() - 60e3) return show('Der Zeitpunkt liegt in der Vergangenheit.', 'warn');
      submit(at);
    });
  });
}

function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function backup(withPhotos) {
  const data = { app: 'zaehlerstand', exported: new Date().toISOString(), ...state, photos: {} };
  if (withPhotos) {
    toast('Sicherung wird erstellt …');
    for (const r of state.readings.filter((x) => x.photo)) {
      try { const b = await getPhoto(r.id); if (b) data.photos[r.id] = await blobToDataUrl(b); } catch { /* egal */ }
    }
  }
  download(`zaehlerstand-sicherung-${today()}.json`, JSON.stringify(data), 'application/json');
}

async function restore(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    const next = normalizeState(raw);
    if (!confirm(`Sicherung laden? ${next.readings.length} Stände und ${next.contracts.length} Verträge ersetzen die aktuellen Daten.`)) return;
    const photos = raw.photos && typeof raw.photos === 'object' ? raw.photos : {};
    const known = new Set(await photoKeys().catch(() => []));
    for (const r of next.readings) {
      if (photos[r.id]) { await putPhoto(r.id, await dataUrlToBlob(photos[r.id])); r.photo = true; } else if (r.photo && !known.has(r.id)) r.photo = false;
    }
    state = next;
    ui.meter = state.meters[0].id;
    save();
    toast('Sicherung geladen');
    renderMore();
  } catch {
    toast('Datei ist keine gültige Sicherung.');
  }
}

// ---------- Start ----------

initStorage().finally(route);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
