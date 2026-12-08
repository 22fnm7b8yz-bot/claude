// Gemeinsame Hilfsfunktionen: Zahlen und Datumsangaben der Portale lesen,
// Treffer filtern, sortieren und Dubletten über Portale hinweg erkennen.
// Ohne DOM und ohne Netzwerk, damit es im Browser, im Server und in Tests läuft.

/** "1.827 €" → 1827, "67,66 m²" → 67.66, "6,5 Zi." → 6.5, "VB" → null */
export function parseNumber(text) {
  if (text == null) return null;
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  const m = String(text).replace(/ /g, ' ').match(/\d[\d.\s]*(?:,\d+)?/);
  if (!m) return null;
  let s = m[0].replace(/\s/g, '');
  // "1.234.567" / "1.234,5" → Punkte sind Tausendertrenner
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

const UNITS = {
  minute: 60e3, minuten: 60e3,
  stunde: 3600e3, stunden: 3600e3,
  tag: 864e5, tagen: 864e5, tage: 864e5,
  woche: 6048e5, wochen: 6048e5,
  monat: 2592e6, monaten: 2592e6, monate: 2592e6,
  jahr: 31536e6, jahren: 31536e6, jahre: 31536e6,
};

/**
 * Datumsangaben der Portale in ISO-Zeit umwandeln.
 * Kleinanzeigen: "Heute, 10:30", "Gestern, 18:30", "24.11.2026"
 * ImmoScout24:   "vor 24 Minuten", "vor einem Tag", "vor 2 Monaten"
 */
export function parseGermanDate(text, now = new Date()) {
  if (!text) return null;
  const t = String(text).trim().toLowerCase();
  let m = t.match(/^(heute|gestern)(?:,\s*(\d{1,2}):(\d{2}))?/);
  if (m) {
    const d = new Date(now);
    if (m[1] === 'gestern') d.setDate(d.getDate() - 1);
    d.setHours(m[2] ? +m[2] : 0, m[3] ? +m[3] : 0, 0, 0);
    return d.toISOString();
  }
  m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return new Date(y, +m[2] - 1, +m[1], 12).toISOString();
  }
  m = t.match(/vor\s+(einer|einem|einen|\d+)\s+([a-zäöü]+)/);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? +m[1] : 1;
    const unit = UNITS[m[2]];
    if (unit) return new Date(now.getTime() - n * unit).toISOString();
  }
  if (/gerade|soeben|jetzt/.test(t)) return now.toISOString();
  return null;
}

/** Preis pro m² (gerundet auf Cent) oder null */
export function pricePerSqm(l) {
  return l.price && l.area ? Math.round((l.price / l.area) * 100) / 100 : null;
}

/**
 * Treffer nach den Suchkriterien filtern. Die Portale filtern schon selbst,
 * aber nicht jedes Feld zuverlässig – deshalb hier noch einmal einheitlich.
 * Fehlende Werte (z. B. Preis "auf Anfrage") lassen den Treffer durch.
 */
export function applyFilters(listings, c = {}) {
  const words = (c.stichwort || '').toLowerCase().split(/\s+/).filter(Boolean);
  const exclude = (c.ohne || '').toLowerCase().split(/[,\s]+/).filter(Boolean);
  return listings.filter((l) => {
    if (c.preisMin && l.price != null && l.price < c.preisMin) return false;
    if (c.preisMax && l.price != null && l.price > c.preisMax) return false;
    if (c.flaecheMin && l.area != null && l.area < c.flaecheMin) return false;
    if (c.flaecheMax && l.area != null && l.area > c.flaecheMax) return false;
    if (c.zimmerMin && l.rooms != null && l.rooms < c.zimmerMin) return false;
    if (c.zimmerMax && l.rooms != null && l.rooms > c.zimmerMax) return false;
    if (c.nurPrivat && !l.private) return false;
    if (!c.tausch && TAUSCH.test(l.title)) return false;
    const hay = `${l.title} ${l.description || ''} ${l.address || ''}`.toLowerCase();
    if (words.length && !words.every((w) => hay.includes(w))) return false;
    if (exclude.length && exclude.some((w) => hay.includes(w))) return false;
    return true;
  });
}

// ImmoScout24 listet viele Tauschwohnungen (nur gegen eigene Wohnung zu haben)
export const TAUSCH = /tauschwohnung|wohnungstausch|\btausch\b/i;

const SORTS = {
  neu: (a, b) => (b.published || '').localeCompare(a.published || ''),
  preis: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
  'preis-ab': (a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity),
  qmpreis: (a, b) => (pricePerSqm(a) ?? Infinity) - (pricePerSqm(b) ?? Infinity),
  flaeche: (a, b) => (b.area ?? -Infinity) - (a.area ?? -Infinity),
  zimmer: (a, b) => (b.rooms ?? -Infinity) - (a.rooms ?? -Infinity),
};
export const SORT_KEYS = Object.keys(SORTS);

export function sortListings(listings, key = 'neu') {
  return [...listings].sort(SORTS[key] || SORTS.neu);
}

/** Schlüssel, an dem dieselbe Wohnung auf verschiedenen Portalen erkannt wird */
export function dedupeKey(l) {
  if (!l.price || !l.area) return null;
  const plz = (l.address || '').match(/\b\d{5}\b/)?.[0] || '';
  return `${plz}|${Math.round(l.price)}|${Math.round(l.area)}|${l.rooms ?? ''}`;
}

/**
 * Gleiche Angebote auf mehreren Portalen zusammenfassen: der erste Treffer bleibt,
 * die anderen landen in `alsoOn` (mit Portal und Link).
 */
export function mergeDuplicates(listings) {
  const byKey = new Map();
  const out = [];
  for (const l of listings) {
    const key = dedupeKey(l);
    const first = key && byKey.get(key);
    if (first && first.source !== l.source) {
      first.alsoOn = first.alsoOn || [];
      if (!first.alsoOn.some((x) => x.source === l.source)) first.alsoOn.push({ source: l.source, url: l.url });
      continue;
    }
    if (key && !first) byKey.set(key, l);
    out.push(l);
  }
  return out;
}

export function clean(text) {
  return String(text ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

/** HTML-Entitäten in Texten aus den Seiten auflösen */
export function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&deg;/g, '°').replace(/&amp;/g, '&');
}

/** Etagentypen (nur bei Wohnungen) und wie die Portale sie nennen */
export const ETAGEN = [
  { key: 'etage', label: 'Etagenwohnung', is24: 'apartment', ka: 'etagenwohnung' },
  { key: 'erdgeschoss', label: 'Erdgeschoss', is24: 'groundfloor', ka: 'erdgeschosswohnung' },
  { key: 'hochparterre', label: 'Hochparterre', is24: 'raisedgroundfloor', ka: 'hochparterre' },
  { key: 'dachgeschoss', label: 'Dachgeschoss', is24: 'roofstorey', ka: 'dachgeschosswohnung' },
  { key: 'maisonette', label: 'Maisonette', is24: 'maisonette', ka: 'maisonette' },
  { key: 'penthouse', label: 'Penthouse', is24: 'penthouse', ka: 'penthouse' },
  { key: 'loft', label: 'Loft', is24: 'loft', ka: 'loft' },
  { key: 'terrasse', label: 'Terrassenwohnung', is24: 'terracedflat', ka: 'terrassenwohnung' },
  { key: 'souterrain', label: 'Souterrain', is24: 'halfbasement', ka: 'souterrain' },
  { key: 'andere', label: 'Sonstige', is24: 'other', ka: 'andere' },
];

/** Gewählte Etagentypen als Einträge aus ETAGEN (leer = alle) */
export function etagenOf(c) {
  return c.objekt === 'wohnung' ? ETAGEN.filter((e) => (c.etage || []).includes(e.key)) : [];
}

/** Kriterien aus Query-Parametern lesen (Server) bzw. Formular (Browser) */
export function readCriteria(get) {
  const num = (k) => {
    const v = parseNumber(get(k));
    return v && v > 0 ? v : null;
  };
  const angebot = get('angebot') === 'kauf' ? 'kauf' : 'miete';
  const objekt = get('objekt') === 'haus' ? 'haus' : 'wohnung';
  return {
    ort: clean(get('ort')),
    radius: Math.min(Math.max(num('radius') || 10, 1), 200),
    angebot,
    objekt,
    preisMin: num('preisMin'),
    preisMax: num('preisMax'),
    flaecheMin: num('flaecheMin'),
    flaecheMax: num('flaecheMax'),
    zimmerMin: num('zimmerMin'),
    zimmerMax: num('zimmerMax'),
    stichwort: clean(get('stichwort')),
    ohne: clean(get('ohne')),
    nurPrivat: get('nurPrivat') === '1' || get('nurPrivat') === 'true',
    tausch: get('tausch') === '1' || get('tausch') === 'true',
    etage: (get('etage') || '').split(',').filter((k) => ETAGEN.some((e) => e.key === k)),
    seiten: Math.min(Math.max(num('seiten') || 2, 1), 5),
  };
}

/** Text zum Teilen mehrerer Angebote (WhatsApp, E-Mail, Nachrichten) */
export function shareText(listings, { title } = {}) {
  const fmt = (n, d = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const n = listings.length;
  const kind = listings.every((l) => l.objekt === 'haus') ? 'Haus' : listings.every((l) => l.objekt !== 'haus') ? 'Wohnung' : 'Immobilie';
  const plural = { Haus: 'Häuser', Wohnung: 'Wohnungen', Immobilie: 'Immobilien' }[kind];
  const lines = [title || `🏠 ${n} ${n === 1 ? kind : plural}, die dich interessieren könnten:`, ''];
  listings.forEach((l, i) => {
    const ppm = pricePerSqm(l);
    const price = l.price != null ? `${fmt(l.price)} €${l.angebot === 'miete' ? '/Monat' : ''}` : (l.priceText || 'Preis auf Anfrage');
    const facts = [price, l.area && `${fmt(l.area, l.area % 1 ? 1 : 0)} m²`, l.rooms && `${fmt(l.rooms, l.rooms % 1 ? 1 : 0)} Zi.`, ppm && `${fmt(ppm, 2)} €/m²`]
      .filter(Boolean).join(' · ');
    lines.push(`${i + 1}. ${clean(l.title)}`, `   ${facts}`);
    if (l.address) lines.push(`   📍 ${clean(l.address)}`);
    lines.push(`   ${l.url}`, '');
  });
  return lines.join('\n').trim();
}
