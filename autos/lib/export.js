// Excel-Export ausgewählter Autos: Blatt "Autos" mit allen Daten (eine Zeile pro Auto, mit Filter)
// und – ab zwei Autos – Blatt "Vergleich" (Autos nebeneinander, beste Werte grün, schlechteste rot).
import { randomUUID } from 'node:crypto';
import { buildWorkbook } from './xlsx.js';
import { bewerte } from './bewertung.js';
import { cleanListing } from './merkliste.js';
import { fmtMonth, ageYears, kmPerYear, fuelLabel, gearLabel, compareRows, compareEquipment, compareText, PREIS_BEWERTUNG } from './common.js';

export const SOURCE_NAMES = { autoscout: 'AutoScout24', kleinanzeigen: 'Kleinanzeigen', mobile: 'mobile.de' };
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const yesNo = (v) => (v === true ? 'ja' : v === false ? 'nein' : '');

export const COLUMNS = [
  { header: 'Nr.', width: 6, type: 'num' },
  { header: 'Portal', width: 14 },
  { header: 'Titel', width: 36, type: 'wrap' },
  { header: 'Version', width: 36, type: 'wrap' },
  { header: 'Preis', width: 12, type: 'eur' },
  { header: 'Preisangabe', width: 14 },
  { header: 'Preisbewertung', width: 15 },
  { header: 'Bewertung (0–100)', width: 12, type: 'num' },
  { header: 'Note', width: 10 },
  { header: 'Marktpreis (Schätzung)', width: 14, type: 'eur' },
  { header: 'Erstzulassung', width: 13 },
  { header: 'Alter (Jahre)', width: 11, type: 'num' },
  { header: 'Kilometer', width: 11, type: 'num' },
  { header: 'km pro Jahr', width: 11, type: 'num' },
  { header: 'PS', width: 7, type: 'num' },
  { header: 'kW', width: 7, type: 'num' },
  { header: 'Kraftstoff', width: 12 },
  { header: 'Getriebe', width: 14 },
  { header: 'Verbrauch', width: 20 },
  { header: 'CO₂', width: 16 },
  { header: 'Hubraum (cm³)', width: 12, type: 'num' },
  { header: 'Karosserie', width: 14 },
  { header: 'Farbe', width: 16 },
  { header: 'Türen', width: 7 },
  { header: 'Sitze', width: 7 },
  { header: 'Antrieb', width: 14 },
  { header: 'Vorbesitzer', width: 11, type: 'num' },
  { header: 'HU bis', width: 9 },
  { header: 'Scheckheft', width: 10 },
  { header: 'Nichtraucher', width: 11 },
  { header: 'Unfallfrei', width: 10 },
  { header: 'Schadstoffklasse', width: 14 },
  { header: 'Zustand', width: 12 },
  { header: 'PLZ', width: 8 },
  { header: 'Ort', width: 22 },
  { header: 'Straße', width: 22 },
  { header: 'Entfernung (km)', width: 13, type: 'num' },
  { header: 'Anbieter', width: 26 },
  { header: 'Privat', width: 7 },
  { header: 'Telefon', width: 20 },
  { header: 'Eingestellt', width: 17, type: 'date' },
  { header: 'Merkmale', width: 22 },
  { header: 'Auch bei', width: 14 },
  { header: 'Highlights', width: 50, type: 'wrap' },
  { header: 'Ausstattung', width: 60, type: 'wrap' },
  { header: 'Beschreibung', width: 60, type: 'wrap' },
  { header: 'Gemerkt von', width: 14 },
  { header: 'Notiz', width: 30, type: 'wrap' },
  { header: 'Link zur Anzeige', width: 50, type: 'link' },
  { header: 'Bild', width: 40, type: 'link' },
];

// Zeitpunkt als deutsche Ortszeit, damit Excel dieselbe Uhrzeit zeigt wie die App
const BERLIN = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function berlinWallTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(+d)) return null;
  const p = Object.fromEntries(BERLIN.formatToParts(d).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute));
}

/** Daten vom Browser prüfen: [{ listing, fav }] → [{ l, fav, also, description, subtitle }] */
export function readItems(items = []) {
  return items
    .map((raw) => {
      const src = raw && typeof raw === 'object' && (raw.listing || raw);
      if (!src || !(src.title || src.url)) return null;
      return {
        l: { ...cleanListing(src), description: str(src.description, 5000) },
        fav: (raw && raw.fav) || {},
        also: Array.isArray(src.alsoOn) ? src.alsoOn : [],
      };
    })
    .filter(Boolean)
    .slice(0, 1000);
}

export function listingsToRows(items, now = new Date()) {
  return items.map(({ l, fav, also }, i) => {
    const b = bewerte(l, now);
    return [
    i + 1,
    SOURCE_NAMES[l.source] || l.source,
    l.title,
    l.version,
    l.price,
    l.priceText,
    PREIS_BEWERTUNG[l.priceRating]?.label || '',
    b.total,
    b.stufe?.label || '',
    l.marketPrice,
    fmtMonth(l.firstReg),
    ageYears(l.firstReg, now),
    l.mileage,
    kmPerYear(l, now),
    l.ps,
    l.kw,
    fuelLabel(l.fuel),
    gearLabel(l.gear),
    l.consumption,
    l.co2,
    l.ccm,
    l.body,
    l.color,
    l.doors,
    l.seats,
    l.drive,
    l.owners,
    l.hu === 'neu' ? 'neu' : fmtMonth(l.hu),
    yesNo(l.serviceBook),
    yesNo(l.nonSmoker),
    yesNo(l.accidentFree),
    l.emissionClass,
    l.condition,
    l.zip,
    l.city,
    l.street,
    l.distance,
    l.provider,
    l.private ? 'ja' : 'nein',
    l.phone,
    berlinWallTime(l.published),
    (l.tags || []).join(', '),
    also.map((a) => SOURCE_NAMES[a?.source] || str(a?.source, 30)).filter(Boolean).join(', '),
    l.subtitle,
    (l.equipment || []).join(', '),
    l.description,
    str(fav.addedBy, 80),
    str(fav.note, 1000),
    l.url,
    l.image,
  ];
  });
}

/** Vergleichsblatt: eine Zeile pro Eigenschaft, eine Spalte pro Auto */
export function compareSheet(items, now = new Date()) {
  const list = items.slice(0, 30).map((x) => x.l);
  const columns = [{ header: '', width: 22, type: 'bold' }, ...list.map((l, i) => ({ header: `${i + 1}. ${l.title}`.slice(0, 80), width: 28, type: 'wrap' }))];
  // Gesamtbewertung ganz oben, danach die Teilbereiche
  const scores = list.map((l) => bewerte(l, now));
  const mark = (vals) => {
    const nums = vals.filter((v) => v != null);
    const hi = Math.max(...nums);
    const lo = Math.min(...nums);
    return vals.map((v) => (v == null ? '' : nums.length >= 2 && hi !== lo && v === hi ? { v, style: 'best' } : nums.length >= 2 && hi !== lo && v === lo ? { v, style: 'worst' } : v));
  };
  const scoreRows = [
    ['Bewertung (0–100)', ...mark(scores.map((b) => b.total))],
    ['Note', ...scores.map((b) => b.stufe?.label || '')],
    ...scores[0].parts.map((p, k) => [`  ${p.label} (${p.weight} %)`, ...mark(scores.map((b) => b.parts[k].score))]),
  ];
  const rows = [...scoreRows, ...compareRows(list, now)
    .filter((r) => r.hasData)
    .map((r) => [r.label, ...list.map((l, i) => {
      const v = compareText(r, l, r.values[i], SOURCE_NAMES);
      return r.best.includes(i) ? { v, style: 'best' } : r.worst.includes(i) ? { v, style: 'worst' } : v;
    })])];
  const eq = compareEquipment(list);
  if (eq.differing.length) rows.push(['Ausstattung (hat zusätzlich)', ...list.map((_, i) => eq.differing.filter((e) => eq.sets[i].has(e)).join(', '))]);
  if (eq.common.length) rows.push(['Ausstattung (bei allen)', eq.common.join(', ')]);
  rows.push(['Highlights', ...list.map((l) => l.subtitle)]);
  rows.push(['Link', ...list.map((l) => l.url)]);
  return { name: 'Vergleich', columns, rows, filter: false, freezeCol: true };
}

export function exportXlsx(rawItems, { now = new Date() } = {}) {
  const items = readItems(rawItems);
  const sheets = [{ name: 'Autos', columns: COLUMNS, rows: listingsToRows(items, now) }];
  if (items.length >= 2) sheets.push(compareSheet(items, now));
  return buildWorkbook(sheets);
}

/**
 * Fertige Dateien kurz merken: Der Browser schickt die Auswahl per POST und lädt die Datei dann per
 * normalem Link (GET). Das klappt auch in der Home-Assistant-App, wo Downloads aus JavaScript oft scheitern.
 */
export function createExportStore({ ttlMs = 10 * 60e3, max = 30 } = {}) {
  const files = new Map();
  const sweep = () => {
    const now = Date.now();
    for (const [id, f] of files) if (now - f.at > ttlMs) files.delete(id);
    while (files.size > max) files.delete(files.keys().next().value);
  };
  return {
    add(buffer, filename) {
      sweep();
      const id = randomUUID();
      files.set(id, { buffer, filename, at: Date.now() });
      return id;
    },
    get(id) {
      sweep();
      return files.get(id) || null;
    },
  };
}
