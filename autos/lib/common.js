// Gemeinsame Hilfsfunktionen der Autosuche: Zahlen der Portale lesen, Kriterien, Filter,
// Sortierung, Dubletten über Portale hinweg und der Vergleich mehrerer Autos.
// Ohne DOM und ohne Netzwerk, damit es im Browser, im Server und in Tests läuft.

/** "€ 17.200" → 17200, "135.793 km" → 135793, "4,2 l/100 km" → 4.2, "VB" → null */
export function parseNumber(text) {
  if (text == null) return null;
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  const m = String(text).replace(/ /g, ' ').match(/\d[\d.\s]*(?:,\d+)?/);
  if (!m) return null;
  let s = m[0].replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

export function clean(text) {
  return String(text ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

/** HTML-Entitäten in Texten aus den Seiten auflösen */
export function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

const UNITS = {
  minute: 60e3, minuten: 60e3, stunde: 3600e3, stunden: 3600e3, tag: 864e5, tagen: 864e5, tage: 864e5,
  woche: 6048e5, wochen: 6048e5, monat: 2592e6, monaten: 2592e6, jahr: 31536e6, jahren: 31536e6,
};

/** "Heute, 10:30", "Gestern, 18:30", "24.11.2026", "vor 3 Tagen" → ISO-Zeit */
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
  if (m) return new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1], 12).toISOString();
  m = t.match(/vor\s+(einer|einem|einen|\d+)\s+([a-zäöü]+)/);
  if (m && UNITS[m[2]]) return new Date(now.getTime() - (/^\d+$/.test(m[1]) ? +m[1] : 1) * UNITS[m[2]]).toISOString();
  return null;
}

const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];

/**
 * Erstzulassung / HU als "JJJJ-MM":
 * "06/2022", "06-2022", "EZ 10/2010", "2022-06-01", "Oktober 2010", "2015"
 */
export function parseMonth(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  let m = t.match(/(\d{4})-(\d{2})(?:-\d{2})?/);
  if (m) return `${m[1]}-${m[2]}`;
  m = t.match(/\b(\d{1,2})\s*[/.-]\s*(\d{4})\b/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${m[1].padStart(2, '0')}`;
  m = t.match(/([a-zä]+)\s+(\d{4})/);
  if (m && MONATE.includes(m[1])) return `${m[2]}-${String(MONATE.indexOf(m[1]) + 1).padStart(2, '0')}`;
  m = t.match(/\b(19[5-9]\d|20\d\d)\b/);
  return m ? `${m[1]}-01` : null;
}

/** "2022-06" → "06/2022" */
export const fmtMonth = (ym) => (ym ? `${ym.slice(5, 7)}/${ym.slice(0, 4)}` : '');

/** Alter in Jahren (mit einer Nachkommastelle) aus der Erstzulassung */
export function ageYears(firstReg, now = new Date()) {
  if (!firstReg) return null;
  const [y, mo] = firstReg.split('-').map(Number);
  const months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - mo);
  return Math.max(0, Math.round(months / 1.2) / 10);
}

/** Kilometer pro Jahr – zeigt, ob ein Auto viel oder wenig gefahren wurde */
export function kmPerYear(l, now = new Date()) {
  const age = ageYears(l.firstReg, now);
  if (l.mileage == null || !age) return null;
  return Math.round(l.mileage / Math.max(age, 0.5) / 100) * 100;
}

/** Leistung aus Texten: "110 kW (150 PS)", "122PS", "85 kW" → { kw, ps } */
export function parsePower(text) {
  if (!text) return { kw: null, ps: null };
  const t = String(text);
  const kw = t.match(/(\d{2,4})\s*kw\b/i);
  const ps = t.match(/(\d{2,4})\s*(?:ps|hp)\b/i);
  const k = kw ? +kw[1] : null;
  const p = ps ? +ps[1] : null;
  return { kw: k ?? (p ? Math.round(p / 1.35962) : null), ps: p ?? (k ? Math.round(k * 1.35962) : null) };
}

// ---------- Auswahllisten (mit den Werten, die die Portale erwarten) ----------

/** Marken: Kleinanzeigen-Schlüssel; AutoScout24 nimmt meist denselben mit "-" statt "_" */
export const MARKEN = [
  ['abarth', 'Abarth'], ['alfa_romeo', 'Alfa Romeo'], ['aston_martin', 'Aston Martin'], ['audi', 'Audi'],
  ['bentley', 'Bentley'], ['bmw', 'BMW'], ['byd', 'BYD'], ['cadillac', 'Cadillac'], ['chevrolet', 'Chevrolet'],
  ['chrysler', 'Chrysler'], ['citroen', 'Citroën'], ['cupra', 'Cupra'], ['dacia', 'Dacia'], ['daihatsu', 'Daihatsu'],
  ['dodge', 'Dodge'], ['ds', 'DS'], ['ferrari', 'Ferrari'], ['fiat', 'Fiat'], ['ford', 'Ford'], ['honda', 'Honda'],
  ['hyundai', 'Hyundai'], ['infiniti', 'Infiniti'], ['iveco', 'Iveco'], ['jaguar', 'Jaguar'], ['jeep', 'Jeep'],
  ['kia', 'Kia'], ['lada', 'Lada'], ['lamborghini', 'Lamborghini'], ['lancia', 'Lancia'], ['land_rover', 'Land Rover'],
  ['lexus', 'Lexus'], ['maserati', 'Maserati'], ['mazda', 'Mazda'], ['mercedes_benz', 'Mercedes-Benz'], ['mg', 'MG'],
  ['mini', 'MINI'], ['mitsubishi', 'Mitsubishi'], ['nissan', 'Nissan'], ['opel', 'Opel'], ['peugeot', 'Peugeot'],
  ['polestar', 'Polestar'], ['porsche', 'Porsche'], ['renault', 'Renault'], ['rolls_royce', 'Rolls-Royce'],
  ['saab', 'Saab'], ['seat', 'SEAT'], ['skoda', 'Škoda'], ['smart', 'smart'], ['ssangyong', 'SsangYong'],
  ['subaru', 'Subaru'], ['suzuki', 'Suzuki'], ['tesla', 'Tesla'], ['toyota', 'Toyota'], ['volkswagen', 'Volkswagen'],
  ['volvo', 'Volvo'],
];
export const markeName = (key) => MARKEN.find(([k]) => k === key)?.[1] || '';

export const KRAFTSTOFFE = [
  { key: 'benzin', label: 'Benzin', as: 'B', ka: 'benzin', mobile: 'PETROL' },
  { key: 'diesel', label: 'Diesel', as: 'D', ka: 'diesel', mobile: 'DIESEL' },
  { key: 'elektro', label: 'Elektro', as: 'E', ka: 'elektro', mobile: 'ELECTRICITY' },
  { key: 'hybrid', label: 'Hybrid', as: '2,3', ka: 'hybrid', mobile: 'HYBRID' },
  { key: 'lpg', label: 'Autogas (LPG)', as: 'L', ka: 'lpg', mobile: 'LPG' },
  { key: 'cng', label: 'Erdgas (CNG)', as: 'C', ka: 'cng', mobile: 'CNG' },
];
export const GETRIEBE = [
  { key: 'automatik', label: 'Automatik', as: 'A,S', ka: 'automatik', mobile: 'AUTOMATIC_GEAR' },
  { key: 'manuell', label: 'Schaltgetriebe', as: 'M', ka: 'manuell', mobile: 'MANUAL_GEAR' },
];
export const KAROSSERIEN = [
  { key: 'kleinwagen', label: 'Kleinwagen', as: '1', ka: 'kleinwagen' },
  { key: 'limousine', label: 'Limousine', as: '6', ka: 'limousine' },
  { key: 'kombi', label: 'Kombi', as: '5', ka: 'kombi' },
  { key: 'suv', label: 'SUV/Geländewagen', as: '4', ka: 'suv' },
  { key: 'cabrio', label: 'Cabrio', as: '2', ka: 'cabrio' },
  { key: 'coupe', label: 'Coupé', as: '3', ka: 'coupe' },
  { key: 'van', label: 'Van/Bus', as: '12', ka: 'bus' },
];

/**
 * Ausstattung („Extras“). as = Ausstattungs-Kennungen bei AutoScout24 (eq=…; mehrere = eine davon
 * reicht nicht – AutoScout24 verlangt alle, darum nur eine Kennung je Merkmal), ka = Ja/Nein-Filter
 * bei Kleinanzeigen, kw = Suchwort für die Volltextsuche bei Kleinanzeigen (wenn es keinen Ja/Nein-Filter gibt).
 * Kann ein Portal ein Merkmal nicht filtern, prüft die App den Anzeigentext (text).
 */
export const AUSSTATTUNG = [
  { key: 'panorama', label: 'Panoramadach', as: '50', ka: 'sunroof_b', text: /panorama/i },
  { key: 'schiebedach', label: 'Schiebe-/Glasdach', as: '4', ka: 'sunroof_b', text: /schiebe|hebedach|glasdach|panorama|sunroof/i },
  { key: 'ahk', label: 'Anhängerkupplung', as: '20', ka: 'trailer_coupling_b', text: /anh(ä|ae)nger ?kupplung|\bahk\b/i },
  { key: 'sitzheizung', label: 'Sitzheizung', as: '34', ka: 'seat_heating_b', text: /sitzheizung|beheizbare (vorder)?sitze/i },
  { key: 'standheizung', label: 'Standheizung', as: '52', kw: 'standheizung', text: /standheizung|webasto|eberspächer/i },
  { key: 'leder', label: 'Lederausstattung', as: '6', kw: 'leder', text: /leder(?!lenkrad)|vollleder|teilleder/i },
  { key: 'navi', label: 'Navigationssystem', as: '23', ka: 'navi_b', text: /navi/i },
  { key: 'acc', label: 'Abstandstempomat (ACC)', as: '133', text: /\bacc\b|abstandstempomat|adaptive[rn]? (geschwindigkeitsregel|tempomat|cruise)|distronic|abstandsregel/i },
  { key: 'tempomat', label: 'Tempomat', as: '38', ka: 'speed_control_b', text: /tempomat|geschwindigkeitsregel|cruise|distronic|\bacc\b/i },
  { key: 'kamera', label: 'Rückfahrkamera', as: '130', kw: 'kamera', text: /r(ü|ue)ckfahrkamera|kamera|360/i },
  { key: 'pdc', label: 'Einparkhilfe', as: '40', ka: 'park_assistant_b', text: /einparkhilfe|parkpilot|parktronic|\bpdc\b|parksensor|park ?distance|parkassist/i },
  { key: 'led', label: 'LED-Scheinwerfer', as: '140', ka: 'xenon_led_light_b', text: /led[- ]?(scheinwerfer|licht|matrix|haupt)|matrix|voll[- ]?led|iq\.light/i },
  { key: 'headup', label: 'Head-up-Display', as: '123', kw: 'head-up', text: /head[- ]?up|\bhud\b/i },
  { key: 'carplay', label: 'Apple CarPlay', as: '221', kw: 'carplay', text: /carplay|app[- ]?connect|smartphone[- ]?(integration|interface)/i },
  { key: 'allrad', label: 'Allrad', as: '11', kw: 'allrad', text: /allrad|4motion|quattro|xdrive|4matic|4x4|awd|4wd/i },
  { key: 'heckklappe', label: 'El. Heckklappe', as: '139', text: /(elektrische|el\.|automatische) heckklappe|heckklappe elektr|easy open/i },
  { key: 'lenkradheizung', label: 'Lenkradheizung', as: '136', kw: 'lenkradheizung', text: /lenkradheizung|beheizbares lenkrad|lenkrad beheizbar/i },
  { key: 'sitzbelueftung', label: 'Sitzbelüftung', as: '154', kw: 'sitzbelüftung', text: /sitzbel(ü|ue)ftung|belüftete sitze|klimatisierte sitze/i },
  { key: 'massage', label: 'Massagesitze', as: '145', kw: 'massage', text: /massage/i },
  { key: 'luftfederung', label: 'Luftfederung', as: '144', kw: 'luftfederung', text: /luftfederung|airmatic|air suspension/i },
  { key: 'sportpaket', label: 'Sportpaket', as: '112', text: /sportpaket|m[- ]?sport|s[- ]?line|r[- ]?line|amg[- ]?line|\bfr\b|st[- ]?line|gt[- ]?line/i },
  { key: 'scheckheft', label: 'Scheckheftgepflegt', ka: 'full_service_history_b', text: /scheckheft|serviceheft|checkheft/i },
  { key: 'nichtraucher', label: 'Nichtraucher', ka: 'non_smoking_b', text: /nichtraucher/i },
];

/** Text, in dem die App nach Ausstattung sucht (Titel, Untertitel, Beschreibung, Ausstattungsliste) */
const ausstattungsText = (l) => `${l.title || ''} ${l.version || ''} ${l.subtitle || ''} ${l.description || ''} ${(l.equipment || []).join(' ')}`;

/** Erfüllt ein Inserat die gewählte Ausstattung? Merkmale, die das Portal selbst gefiltert hat, gelten als erfüllt. */
export function hatAusstattung(l, keys = []) {
  const text = ausstattungsText(l);
  return keys.every((k) => {
    const a = AUSSTATTUNG.find((x) => x.key === k);
    if (!a) return true;
    const portal = l.source === 'autoscout' ? a.as : l.source === 'kleinanzeigen' ? a.ka || a.kw : null;
    return !!portal || a.text.test(text);
  });
}

/** Kraftstoff-Text der Portale auf unseren Schlüssel abbilden */
export function fuelKey(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return null;
  if (/elektro\s*\/|hybrid|plug-in/.test(t)) return 'hybrid';
  if (/elektr/.test(t)) return 'elektro';
  if (/diesel/.test(t)) return 'diesel';
  if (/lpg|autogas/.test(t)) return 'lpg';
  if (/cng|erdgas/.test(t)) return 'cng';
  if (/benzin|super|petrol/.test(t)) return 'benzin';
  return 'andere';
}
export function gearKey(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return null;
  if (/automat/.test(t)) return 'automatik';
  if (/schalt|manuell/.test(t)) return 'manuell';
  return null;
}
export const fuelLabel = (k) => KRAFTSTOFFE.find((f) => f.key === k)?.label || (k === 'andere' ? 'Sonstige' : '');
export const gearLabel = (k) => GETRIEBE.find((g) => g.key === k)?.label || '';

/** Text für Vergleiche: klein, ohne Leer-/Bindestriche ("C-Klasse" ≈ "c klasse" ≈ "cklasse") */
export const norm = (s) => String(s || '').toLowerCase().replace(/ë/g, 'e').replace(/š/g, 's').replace(/[\s\-_/.]+/g, '');

/** Kommen alle Wörter des Modells im Text vor? ("Golf GTI" passt zu "VW Golf 7 GTI Performance") */
export function containsModel(text, modell) {
  const raw = String(text || '').toLowerCase();
  const hay = norm(text);
  return String(modell || '').split(/[\s,]+/).filter(Boolean).every((word) => {
    // Baureihen: "3er" passt zu 320d/M340i, "C-Klasse" zu C 200/C220d, "GLC-Klasse" zu GLC 300
    const er = word.match(/^(\d)er$/i);
    if (er) return new RegExp(`(^|[^\\d])${er[1]}(er\\b|\\d\\d[a-z]{0,2}\\b)`).test(raw);
    const kl = word.match(/^([a-z]{1,3})-?klasse$/i);
    if (kl) return new RegExp(`(^|[^a-z])${kl[1].toLowerCase()}[ -]?(\\d{2,3}|klasse)`).test(raw);
    return hay.includes(norm(word));
  });
}

// ---------- Mehrere Fahrzeuge / Ausschlüsse ----------
// In der Adresse: fz=volkswagen:Golf|skoda:Octavia|bmw:  (Modell leer = alle Modelle der Marke)
export const MAX_FAHRZEUGE = 8;
const MARKE_KEYS = new Set(MARKEN.map(([k]) => k));
export function parseFahrzeuge(text, max = MAX_FAHRZEUGE) {
  const out = [];
  for (const part of String(text || '').split('|')) {
    const i = part.indexOf(':');
    const marke = i < 0 ? '' : part.slice(0, i);
    const modelle = clean(i < 0 ? part : part.slice(i + 1)).slice(0, 200);
    // "Golf, Polo" = zwei Fahrzeuge
    for (const m of (modelle ? modelle.split(',') : [''])) {
      const e = { marke: MARKE_KEYS.has(marke) ? marke : '', modell: clean(m).slice(0, 60) };
      if ((e.marke || e.modell) && !out.some((x) => fahrzeugKey(x) === fahrzeugKey(e))) out.push(e);
    }
  }
  return out.slice(0, max);
}
export const fahrzeugKey = (e) => `${e.marke}:${norm(e.modell)}`;
export const formatFahrzeuge = (list) => list.map((e) => `${e.marke}:${e.modell}`).join('|');
export const fahrzeugLabel = (e) => [markeName(e.marke), e.modell].filter(Boolean).join(' ') || 'Alle Marken';

/** Schreibweisen von Marken in Anzeigentiteln */
const MARKEN_ALIAS = {
  volkswagen: ['VW'], mercedes_benz: ['Mercedes', 'MB', 'Benz'], alfa_romeo: ['Alfa'], land_rover: ['Landrover', 'Range Rover'],
  citroen: ['Citroën'], skoda: ['Škoda'], mini: ['MINI'], ds_automobiles: ['DS'],
};
/** Gehört die Anzeige zu dieser Marke? (Markenfeld oder die ersten Wörter des Titels) */
export function matchesMake(l, marke) {
  const names = [markeName(marke), marke.replace(/_/g, ' '), ...(MARKEN_ALIAS[marke] || [])].filter(Boolean).map(norm);
  if (l.make) return names.some((n) => norm(l.make).startsWith(n) || n.startsWith(norm(l.make)));
  const start = norm(String(l.title || '').split(/\s+/).slice(0, 2).join(' '));
  return names.some((n) => start.startsWith(n));
}
/** Fällt die Anzeige unter einen Ausschluss (Marke und/oder Modell)? */
export function isExcluded(l, e) {
  if (!e.modell) return !!e.marke && matchesMake(l, e.marke);
  if (!containsModel(`${l.model || ''} ${l.title || ''}`, e.modell)) return false;
  if (!e.marke || matchesMake(l, e.marke)) return true;
  // Titel ohne Markenname ("Golf 7 GTI …"): das Modell reicht – außer es steht eine andere Marke da
  return !l.make && !MARKEN.some(([k]) => matchesMake(l, k));
}

/** Kriterien aus Query-Parametern lesen (Server) bzw. Formular (Browser) */
export function readCriteria(get) {
  const num = (k) => {
    const v = parseNumber(get(k));
    return v && v > 0 ? v : null;
  };
  const list = (k, allowed) => (get(k) || '').split(',').filter((x) => allowed.some((a) => a.key === x));
  const marke = MARKEN.some(([k]) => k === get('marke')) ? get('marke') : '';
  const year = (k) => { const y = num(k); return y && y >= 1950 && y <= 2100 ? Math.round(y) : null; };
  // mehrere Fahrzeuge (fz) oder – wie bisher – eine Marke und ein Modell
  const fahrzeuge = get('fz') ? parseFahrzeuge(get('fz')) : parseFahrzeuge(`${marke}:${clean(get('modell')).slice(0, 200)}`);
  return {
    marke: fahrzeuge[0]?.marke || '',
    modell: fahrzeuge[0]?.modell || '',
    fahrzeuge,
    ohneFz: parseFahrzeuge(get('ohneFz'), 30),
    ort: clean(get('ort')).slice(0, 100),
    radius: Math.min(Math.max(num('radius') || 50, 5), 500),
    preisMin: num('preisMin'),
    preisMax: num('preisMax'),
    ezMin: year('ezMin'),
    ezMax: year('ezMax'),
    kmMax: num('kmMax'),
    psMin: num('psMin'),
    psMax: num('psMax'),
    kraftstoff: list('kraftstoff', KRAFTSTOFFE),
    getriebe: list('getriebe', GETRIEBE),
    karosserie: list('karosserie', KAROSSERIEN),
    ausstattung: list('ausstattung', AUSSTATTUNG),
    nurPrivat: get('nurPrivat') === '1' || get('nurPrivat') === 'true',
    stichwort: clean(get('stichwort')),
    ohne: clean(get('ohne')),
    seiten: Math.min(Math.max(num('seiten') || 3, 1), 10),
  };
}

/**
 * Treffer nach den Suchkriterien filtern. Die Portale filtern schon selbst, aber nicht jedes
 * Feld liefern beide – fehlende Werte (z. B. Leistung bei Kleinanzeigen) lassen den Treffer durch.
 */
export function applyFilters(listings, c = {}) {
  const words = (c.stichwort || '').toLowerCase().split(/\s+/).filter(Boolean);
  const exclude = (c.ohne || '').toLowerCase().split(/[,\s]+/).filter(Boolean);
  return listings.filter((l) => {
    if (c.preisMin && l.price != null && l.price < c.preisMin) return false;
    if (c.preisMax && l.price != null && l.price > c.preisMax) return false;
    const year = l.firstReg ? +l.firstReg.slice(0, 4) : null;
    if (c.ezMin && year && year < c.ezMin) return false;
    if (c.ezMax && year && year > c.ezMax) return false;
    if (c.kmMax && l.mileage != null && l.mileage > c.kmMax) return false;
    if (c.psMin && l.ps != null && l.ps < c.psMin) return false;
    if (c.psMax && l.ps != null && l.ps > c.psMax) return false;
    if (c.kraftstoff?.length && l.fuel && !c.kraftstoff.includes(l.fuel)) return false;
    if (c.getriebe?.length && l.gear && !c.getriebe.includes(l.gear)) return false;
    if (c.nurPrivat && !l.private) return false;
    const hay = `${l.title} ${l.version || ''} ${l.subtitle || ''} ${l.description || ''}`.toLowerCase();
    if (words.length && !words.every((w) => hay.includes(w))) return false;
    if (exclude.length && exclude.some((w) => hay.includes(w))) return false;
    if (c.ohneFz?.length && c.ohneFz.some((e) => isExcluded(l, e))) return false;
    if (c.ausstattung?.length && !hatAusstattung(l, c.ausstattung)) return false;
    return true;
  });
}

// Sortieren nach einer Zahl; Autos ohne Wert kommen immer ans Ende
const by = (f, dir = 1) => (a, b) => {
  const x = f(a);
  const y = f(b);
  if (x == null || y == null) return (x == null) - (y == null);
  return dir * (x - y);
};
const SORTS = {
  preis: by((l) => l.price),
  'preis-ab': by((l) => l.price, -1),
  km: by((l) => l.mileage),
  ez: (a, b) => (b.firstReg || '').localeCompare(a.firstReg || ''),
  ps: by((l) => l.ps, -1),
  entfernung: by((l) => l.distance),
  bewertung: by((l) => PREIS_BEWERTUNG[l.priceRating]?.rank),
  // Beide Portale werden nach "neueste Inserate zuerst" abgefragt und abwechselnd gemischt (rank)
  neu: by((l) => l.rank),
};
export const SORT_KEYS = Object.keys(SORTS);

export function sortListings(listings, key = 'preis') {
  return [...listings].sort(SORTS[key] || SORTS.preis);
}

/** Preisbewertung von AutoScout24 (Vergleich mit ähnlichen Autos) */
export const PREIS_BEWERTUNG = {
  'top-price': { label: 'Top-Preis', rank: 1, cls: 'good' },
  'good-price': { label: 'Guter Preis', rank: 2, cls: 'good' },
  'fair-price': { label: 'Fairer Preis', rank: 3, cls: '' },
  'increased-price': { label: 'Erhöhter Preis', rank: 4, cls: 'warn' },
  'high-price': { label: 'Hoher Preis', rank: 5, cls: 'bad' },
};

/** Schlüssel, an dem dasselbe Auto auf verschiedenen Portalen erkannt wird */
export function dedupeKey(l) {
  if (!l.price || l.mileage == null || !l.firstReg) return null;
  const make = norm(l.make || l.title.split(' ')[0]).slice(0, 4);
  return `${make}|${Math.round(l.price)}|${Math.round(l.mileage / 100)}|${l.firstReg}`;
}

/** Gleiche Autos auf mehreren Portalen zusammenfassen: der erste bleibt, die anderen landen in `alsoOn` */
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

/** Portale abwechselnd mischen (1. von A, 1. von B, 2. von A …), damit keins oben alles verdrängt */
export function interleave(groups) {
  const out = [];
  const max = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < max; i++) for (const g of groups) if (g[i]) out.push(g[i]);
  return out;
}

// ---------- Vergleich ----------

/** Zahl am Anfang eines Textes ("4,2 l/100 km" → 4.2, "- (l/100 km)" → null) */
const leadingNumber = (t) => (/^\s*\d/.test(t || '') ? parseNumber(t) : null);

/**
 * Zeilen der Vergleichstabelle. best: 'min' / 'max' → der beste Wert wird grün markiert,
 * der schlechteste rot (nur wenn sich die Werte unterscheiden).
 */
export const VERGLEICH = [
  { key: 'price', label: 'Preis', best: 'min', fmt: 'eur' },
  { key: 'priceRating', label: 'Preisbewertung', fmt: 'rating', best: 'min', value: (l) => PREIS_BEWERTUNG[l.priceRating]?.rank },
  { key: 'firstReg', label: 'Erstzulassung', best: 'max', fmt: 'month', value: (l) => (l.firstReg ? +l.firstReg.replace('-', '') : null) },
  { key: 'age', label: 'Alter', best: 'min', fmt: 'years', value: (l, now) => ageYears(l.firstReg, now) },
  { key: 'mileage', label: 'Kilometerstand', best: 'min', fmt: 'km' },
  { key: 'kmPerYear', label: 'km pro Jahr', best: 'min', fmt: 'km', value: (l, now) => kmPerYear(l, now) },
  { key: 'ps', label: 'Leistung', best: 'max', fmt: 'power' },
  { key: 'pricePerPs', label: 'Preis pro PS', best: 'min', fmt: 'eur', value: (l) => (l.price && l.ps ? Math.round(l.price / l.ps) : null) },
  { key: 'fuel', label: 'Kraftstoff', fmt: 'fuel' },
  { key: 'gear', label: 'Getriebe', fmt: 'gear' },
  { key: 'consumption', label: 'Verbrauch', best: 'min', fmt: 'text', value: (l) => leadingNumber(l.consumption) },
  { key: 'co2', label: 'CO₂', best: 'min', fmt: 'text', value: (l) => leadingNumber(l.co2) },
  { key: 'ccm', label: 'Hubraum', fmt: 'ccm' },
  { key: 'body', label: 'Karosserie', fmt: 'text' },
  { key: 'color', label: 'Farbe', fmt: 'text' },
  { key: 'doors', label: 'Türen', fmt: 'text' },
  { key: 'seats', label: 'Sitze', fmt: 'text' },
  { key: 'drive', label: 'Antrieb', fmt: 'text' },
  { key: 'owners', label: 'Vorbesitzer', best: 'min', fmt: 'text', value: (l) => (l.owners != null ? +l.owners : null) },
  { key: 'hu', label: 'HU bis', best: 'max', fmt: 'month', value: (l) => (l.hu === 'neu' ? 999999 : l.hu ? +l.hu.replace('-', '') : null) },
  { key: 'serviceBook', label: 'Scheckheft', fmt: 'bool' },
  { key: 'nonSmoker', label: 'Nichtraucher', fmt: 'bool' },
  { key: 'accidentFree', label: 'Unfallfrei', fmt: 'bool' },
  { key: 'emissionClass', label: 'Schadstoffklasse', fmt: 'text' },
  { key: 'equipmentCount', label: 'Ausstattung (Anzahl)', best: 'max', fmt: 'text', value: (l) => (l.equipment?.length || null) },
  { key: 'distance', label: 'Entfernung', best: 'min', fmt: 'distkm' },
  { key: 'location', label: 'Standort', fmt: 'text', value: () => null, text: (l) => [l.zip, l.city].filter(Boolean).join(' ') },
  { key: 'provider', label: 'Anbieter', fmt: 'text', text: (l) => (l.private ? 'Privat' : l.provider && l.provider !== 'Händler' ? `Händler: ${l.provider}` : 'Händler') },
  { key: 'source', label: 'Portal', fmt: 'source' },
];

/** Für jede Vergleichszeile: Werte und Index des besten / schlechtesten Autos */
export function compareRows(listings, now = new Date()) {
  return VERGLEICH.map((row) => {
    const values = listings.map((l) => (row.value ? row.value(l, now) : l[row.key]));
    const nums = values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
    const present = nums.filter((v) => v != null);
    let best = [];
    let worst = [];
    if (row.best && present.length >= 2 && Math.min(...present) !== Math.max(...present)) {
      const lo = Math.min(...present);
      const hi = Math.max(...present);
      const [b, w] = row.best === 'min' ? [lo, hi] : [hi, lo];
      best = nums.map((v, i) => (v === b ? i : -1)).filter((i) => i >= 0);
      worst = nums.map((v, i) => (v === w ? i : -1)).filter((i) => i >= 0);
    }
    return { ...row, values, best, worst, hasData: values.some((v) => v != null && v !== '') || !!row.text };
  });
}

/** Ausstattung: was haben alle, was nur einzelne? */
export function compareEquipment(listings) {
  const sets = listings.map((l) => new Set(l.equipment || []));
  const all = [...new Set(sets.flatMap((s) => [...s]))].sort((a, b) => a.localeCompare(b, 'de'));
  const withData = sets.filter((s) => s.size).length;
  const common = all.filter((e) => sets.every((s) => !s.size || s.has(e)));
  const differing = all.filter((e) => !common.includes(e));
  return { common: withData >= 2 ? common : [], differing: withData >= 2 ? differing : all, sets };
}

/** Kurzbeschreibung eines Autos für Teilen und Überschriften */
export function carFacts(l) {
  const fmt = (n) => n.toLocaleString('de-DE');
  return [
    l.price != null ? `${fmt(l.price)} €` : (l.priceText || 'Preis auf Anfrage'),
    l.firstReg && `EZ ${fmtMonth(l.firstReg)}`,
    l.mileage != null && `${fmt(l.mileage)} km`,
    l.ps && `${l.ps} PS`,
    fuelLabel(l.fuel),
    gearLabel(l.gear),
  ].filter(Boolean).join(' · ');
}

/** Text zum Teilen mehrerer Autos (WhatsApp, E-Mail, Nachrichten) */
export function shareText(listings, { title } = {}) {
  const n = listings.length;
  const lines = [title || `🚗 ${n} ${n === 1 ? 'Auto' : 'Autos'}, die dich interessieren könnten:`, ''];
  listings.forEach((l, i) => {
    lines.push(`${i + 1}. ${clean(l.title)}`, `   ${carFacts(l)}`);
    const where = [l.zip, l.city].filter(Boolean).join(' ');
    if (where) lines.push(`   📍 ${where}`);
    lines.push(`   ${l.url}`, '');
  });
  return lines.join('\n').trim();
}

/** Text einer Vergleichszelle (gleich in der App und in Excel) */
export function compareText(row, l, v, sourceNames = {}) {
  if (row.text) return row.text(l);
  const de = (n) => n.toLocaleString('de-DE');
  const yesNo = (b) => (b === true ? 'ja' : b === false ? 'nein' : '');
  switch (row.fmt) {
    case 'eur': return v != null ? `${de(v)} €` : (row.key === 'price' ? l.priceText || '' : '');
    case 'rating': return PREIS_BEWERTUNG[l.priceRating]?.label || '';
    case 'month': return row.key === 'hu' ? (l.hu === 'neu' ? 'neu' : fmtMonth(l.hu)) : fmtMonth(l.firstReg);
    case 'years': return v != null ? `${String(v).replace('.', ',')} Jahre` : '';
    case 'km': return v != null ? `${de(v)} km` : '';
    case 'power': return l.ps ? `${l.ps} PS${l.kw ? ` (${l.kw} kW)` : ''}` : '';
    case 'fuel': return fuelLabel(l.fuel);
    case 'gear': return gearLabel(l.gear);
    case 'ccm': return l.ccm ? `${de(l.ccm)} cm³` : '';
    case 'distkm': return l.distance != null ? `${de(l.distance)} km` : '';
    case 'bool': return yesNo(l[row.key]);
    case 'source': return sourceNames[l.source] || l.source;
    default: {
      const raw = row.key === 'equipmentCount' ? (l.equipment?.length || '') : l[row.key];
      return raw == null ? '' : String(raw);
    }
  }
}
