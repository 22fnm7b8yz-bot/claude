// Excel-Export ausgewählter Angebote mit allen vorhandenen Daten.
import { randomUUID } from 'node:crypto';
import { buildXlsx } from './xlsx.js';
import { cleanListing } from './merkliste.js';
import { pricePerSqm } from './common.js';

const SOURCE_NAMES = { immoscout: 'ImmoScout24', kleinanzeigen: 'Kleinanzeigen' };
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export const COLUMNS = [
  { header: 'Nr.', width: 6, type: 'num' },
  { header: 'Portal', width: 14 },
  { header: 'Titel', width: 50, type: 'wrap' },
  { header: 'Angebot', width: 9 },
  { header: 'Objekt', width: 10 },
  { header: 'Preis', width: 13, type: 'eur' },
  { header: 'Preisangabe', width: 16 },
  { header: 'Fläche (m²)', width: 11, type: 'num' },
  { header: 'Zimmer', width: 8, type: 'num' },
  { header: '€/m²', width: 11, type: 'eur2' },
  { header: 'PLZ', width: 8 },
  { header: 'Adresse', width: 36 },
  { header: 'Anbieter', width: 26 },
  { header: 'Privat', width: 7 },
  { header: 'Veröffentlicht', width: 17, type: 'date' },
  { header: 'Merkmale', width: 22 },
  { header: 'Auch bei', width: 16 },
  { header: 'Beschreibung', width: 60, type: 'wrap' },
  { header: 'Gemerkt von', width: 14 },
  { header: 'Notiz', width: 30, type: 'wrap' },
  { header: 'Link zum Angebot', width: 50, type: 'link' },
  { header: 'Bild', width: 40, type: 'link' },
  { header: 'Breitengrad', width: 12, type: 'num' },
  { header: 'Längengrad', width: 12, type: 'num' },
  { header: 'Karte', width: 40, type: 'link' },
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

/** Angebote (vom Browser geschickt) in Tabellenzeilen umwandeln */
export function listingsToRows(items = []) {
  const valid = (raw) => { const src = raw && typeof raw === 'object' && (raw.listing || raw); return src && (src.title || src.url); };
  return items.filter(valid).slice(0, 1000).map((raw, i) => {
    const src = (raw && typeof raw === 'object' && (raw.listing || raw)) || {};
    const l = { ...cleanListing(src), description: str(src.description, 5000) };
    const fav = (raw && raw.fav) || {};
    const also = Array.isArray(src.alsoOn) ? src.alsoOn : [];
    const map = l.lat != null && l.lon != null
      ? `https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lon}#map=16/${l.lat}/${l.lon}`
      : (l.address ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(l.address)}` : null);
    return [
      i + 1,
      SOURCE_NAMES[l.source] || l.source,
      l.title,
      l.angebot === 'kauf' ? 'Kauf' : 'Miete',
      l.objekt === 'haus' ? 'Haus' : 'Wohnung',
      l.price,
      l.priceText,
      l.area,
      l.rooms,
      pricePerSqm(l),
      (l.address.match(/\b\d{5}\b/) || [''])[0],
      l.address,
      l.provider,
      l.private ? 'ja' : 'nein',
      berlinWallTime(l.published),
      (l.tags || []).join(', '),
      also.map((a) => SOURCE_NAMES[a?.source] || str(a?.source, 30)).filter(Boolean).join(', '),
      l.description,
      str(fav.addedBy, 80),
      str(fav.note, 1000),
      l.url,
      l.image,
      l.lat,
      l.lon,
      map,
    ];
  });
}

export function exportXlsx(items) {
  return buildXlsx({ sheetName: 'Angebote', columns: COLUMNS, rows: listingsToRows(items) });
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
