// Reine Logik ohne DOM – testbar mit `node --test`.
// Datumswerte sind Kalendertage im Format 'YYYY-MM-DD' (gerechnet in UTC, damit Sommerzeit nicht stört).

export const TYPES = {
  strom: { id: 'strom', name: 'Strom', icon: '⚡', unit: 'kWh', energy: 'kWh', priceUnit: 'ct/kWh', decimals: 1 },
  gas: { id: 'gas', name: 'Gas', icon: '🔥', unit: 'm³', energy: 'kWh', priceUnit: 'ct/kWh', decimals: 3 },
  wasser: { id: 'wasser', name: 'Wasser', icon: '💧', unit: 'm³', energy: 'm³', priceUnit: '€/m³', decimals: 3 },
};
export const TYPE_IDS = Object.keys(TYPES);
export const DEFAULT_GAS_FACTOR = 10.5; // kWh je m³ (Brennwert × Zustandszahl), typischer Wert

// ---------- Zahlen ----------

/** Deutsche oder englische Schreibweise lesen: „12.345,6“, „12345.6“, „12 345,6“. */
export function parseNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v == null) return null;
  let s = String(v).trim().replace(/[\s ']/g, '');
  if (!s) return null;
  const comma = s.lastIndexOf(',');
  const dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    // Das letzte Zeichen ist das Dezimaltrennzeichen, das andere trennt Tausender
    if (comma > dot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (comma >= 0) {
    s = s.replace(/,/g, (m, i) => (i === comma ? '.' : ''));
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function fmt(n, digits = 0) {
  if (n == null || !Number.isFinite(n)) return '–';
  return n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export const fmtEuro = (n) => (n == null || !Number.isFinite(n) ? '–' : `${fmt(n, 2)} €`);
export const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

// ---------- Datum ----------

export const isDateStr = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(dayNum(s));
const pad = (n) => String(n).padStart(2, '0');
export const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Tage seit 1970 (ganzzahlig). */
export function dayNum(s) {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}
export function fromDayNum(n) {
  const d = new Date(n * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export const daysBetween = (a, b) => dayNum(b) - dayNum(a);
export const addDays = (s, n) => fromDayNum(dayNum(s) + n);
export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}
/** Ganze Monate zwischen zwei Daten (Ende inklusive, z. B. 01.01.–31.12. = 12). */
export function monthsBetween(start, end) {
  const next = addDays(end, 1);
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = next.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  return Math.max(0, months);
}
export function formatDate(s, opts = {}) {
  if (!isDateStr(s)) return '–';
  const [y, m, d] = s.split('-');
  return opts.short ? `${d}.${m}.${y.slice(2)}` : `${d}.${m}.${y}`;
}
/**
 * Eingetipptes oder eingefügtes Datum lesen → 'JJJJ-MM-TT' oder null.
 * Versteht 06.12.2026, 6.12.26, 06/12/2026, 06-12-2026, 2026-12-06, 06122026, 6.12. (laufendes Jahr), heute, gestern.
 */
export function parseDateInput(text, today) {
  const t = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  if (t === 'heute') return today;
  if (t === 'gestern') return addDays(today, -1);
  if (t === 'vorgestern') return addDays(today, -2);
  let y, m, d;
  let r;
  if ((r = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:t.*)?$/.exec(t))) [, y, m, d] = r;
  else if ((r = /^(\d{1,2})[./-](\d{1,2})[./-]?(\d{2}|\d{4})?$/.exec(t))) [, d, m, y] = r;
  else if ((r = /^(\d{2})(\d{2})(\d{4}|\d{2})$/.exec(t))) [, d, m, y] = r;
  else return null;
  y = y == null ? Number(today.slice(0, 4)) : Number(y);
  if (y < 100) y += 2000;
  const s = `${y}-${pad(Number(m))}-${pad(Number(d))}`;
  const dt = new Date(Date.UTC(y, Number(m) - 1, Number(d)));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === Number(m) - 1 && dt.getUTCDate() === Number(d) ? s : null;
}
export const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const MONTHS_LONG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- Daten ----------

export const DEFAULT_SETTINGS = { notifyService: '', timeZone: '', checkTime: '09:00' };
export const DEFAULT_REMINDER = { enabled: true, days: 30 };

export function emptyState() {
  return { version: 1, meters: [], readings: [], contracts: [], settings: { ...DEFAULT_SETTINGS } };
}

export function defaultMeters() {
  return TYPE_IDS.map((type) => ({
    id: type, type, name: TYPES[type].name, number: '', decimals: TYPES[type].decimals,
    factor: type === 'gas' ? DEFAULT_GAS_FACTOR : null, note: '',
  }));
}

const num = (v, fallback = null) => {
  const n = parseNumber(v);
  return n == null ? fallback : n;
};
const str = (v) => (typeof v === 'string' ? v : '');

/** Ältere oder kaputte Daten auf den aktuellen Stand bringen. */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return { ...emptyState(), meters: defaultMeters() };
  const rawMeters = Array.isArray(raw.meters) && raw.meters.length ? raw.meters : defaultMeters();
  const meters = rawMeters
    .filter((m) => m && TYPES[m.type])
    .map((m) => ({
      id: String(m.id || uid()),
      type: m.type,
      name: str(m.name) || TYPES[m.type].name,
      number: str(m.number),
      decimals: Math.min(4, Math.max(0, Math.round(num(m.decimals, TYPES[m.type].decimals)))),
      factor: m.type === 'gas' ? num(m.factor, DEFAULT_GAS_FACTOR) : null,
      brennwert: m.type === 'gas' ? num(m.brennwert) : null, // kWh/m³, von der Gasrechnung
      zustand: m.type === 'gas' ? num(m.zustand) : null, // Zustandszahl
      note: str(m.note),
    }));
  const ids = new Set(meters.map((m) => m.id));
  const readings = (Array.isArray(raw.readings) ? raw.readings : [])
    .filter((r) => r && ids.has(String(r.meterId)) && isDateStr(r.date) && num(r.value) != null)
    .map((r) => ({
      id: String(r.id || uid()),
      meterId: String(r.meterId),
      date: r.date,
      value: num(r.value),
      reset: !!r.reset,
      photo: !!r.photo,
      note: str(r.note),
      created: num(r.created, Date.now()),
    }));
  const contracts = (Array.isArray(raw.contracts) ? raw.contracts : [])
    .filter((c) => c && ids.has(String(c.meterId)) && isDateStr(c.start))
    .map((c) => ({
      id: String(c.id || uid()),
      meterId: String(c.meterId),
      provider: str(c.provider),
      tariff: str(c.tariff),
      customerNo: str(c.customerNo),
      start: c.start,
      end: isDateStr(c.end) ? c.end : addDays(addMonths(c.start, 12), -1),
      price: num(c.price, 0), // Arbeitspreis: ct/kWh (Strom, Gas) bzw. €/m³ (Wasser)
      basePrice: num(c.basePrice, 0), // Grundpreis € je Monat
      advance: num(c.advance, 0), // Abschlag € je Monat
      factor: num(c.factor), // nur Gas, leer = Wert des Zählers
      brennwert: num(c.brennwert),
      zustand: num(c.zustand),
      factorOrigin: c.factorOrigin === 'zaehler' ? 'zaehler' : '', // 'zaehler' = aus dem alten Zählerfeld übernommen
      notice: str(c.notice), // alte Kündigungsfrist als Freitext (nur noch, wenn nicht als Zahl lesbar)
      noticePeriod: normalizeNotice(c.noticePeriod) || parseNotice(c.notice), // Kündigungsfrist { n, unit } zum Vertragsende
      reminder: normalizeReminder(c.reminder),
      note: str(c.note),
    }));
  const st = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const settings = {
    notifyService: /^[a-z0-9_]{1,100}$/.test(st.notifyService || '') ? st.notifyService : '',
    timeZone: str(st.timeZone),
    checkTime: /^\d{2}:\d{2}$/.test(st.checkTime || '') ? st.checkTime : DEFAULT_SETTINGS.checkTime,
  };
  migrateGasFactors(meters, contracts);
  return { version: 1, meters: meters.length ? meters : defaultMeters(), readings: sortReadings(readings), contracts, settings };
}

/**
 * Brennwert/Zustandszahl/Faktor gehören zur Abrechnung, also in den Vertrag. Früher am Gaszähler eingetragene Werte
 * werden in dessen Verträge ohne eigenen Wert übertragen und am Zähler gelöscht. Ohne Vertrag bleiben sie am Zähler
 * und dienen als Schätzung, bis ein Vertrag angelegt wird.
 */
function migrateGasFactors(meters, contracts) {
  for (const m of meters) {
    if (m.type !== 'gas') continue;
    const legacy = (m.factor && m.factor !== DEFAULT_GAS_FACTOR) || m.brennwert || m.zustand;
    const own = contracts.filter((c) => c.meterId === m.id);
    if (!legacy || !own.length) continue;
    for (const c of own) {
      if (!c.factor) Object.assign(c, { factor: m.factor, brennwert: c.brennwert ?? m.brennwert, zustand: c.zustand ?? m.zustand, factorOrigin: 'zaehler' });
    }
    Object.assign(m, { factor: DEFAULT_GAS_FACTOR, brennwert: null, zustand: null });
  }
}

export const NOTICE_UNITS = { tage: ['Tag', 'Tage'], wochen: ['Woche', 'Wochen'], monate: ['Monat', 'Monate'] };

export function normalizeNotice(p) {
  if (!p || typeof p !== 'object' || !NOTICE_UNITS[p.unit]) return null;
  const n = Math.round(num(p.n, 0));
  const max = { tage: 730, wochen: 104, monate: 24 }[p.unit];
  return n > 0 ? { n: Math.min(n, max), unit: p.unit } : null;
}

/** Kündigungsfrist aus Freitext lesen: „3 Monate zum Laufzeitende“, „6 Wochen“, „1 Jahr“. */
export function parseNotice(text) {
  const m = /(\d+)\s*(tag|woche|monat|jahr)/i.exec(String(text || ''));
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'jahr') return normalizeNotice({ n: n * 12, unit: 'monate' });
  return normalizeNotice({ n, unit: { tag: 'tage', woche: 'wochen', monat: 'monate' }[unit] });
}

export const noticeLabel = (p) => (p ? `${p.n} ${NOTICE_UNITS[p.unit][p.n === 1 ? 0 : 1]}` : '');

/** Letzter Tag, an dem die Kündigung beim Anbieter sein muss (oder null ohne Frist). */
export function noticeDeadline(contract) {
  const p = contract.noticePeriod;
  if (!p) return null;
  if (p.unit === 'monate') return addDays(addMonths(addDays(contract.end, 1), -p.n), -1);
  return addDays(contract.end, -(p.unit === 'wochen' ? 7 * p.n : p.n));
}

/** Für die Anzeige: Kündigungsfrist oder alter Freitext. */
export const noticeText = (c) => (c.noticePeriod ? `${noticeLabel(c.noticePeriod)} zum Vertragsende` : c.notice);

/** Vertrag eines Zählers, um den es bei Erinnerungen gerade geht: der laufende, sonst der nächste, sonst der letzte. */
export function relevantContract(state, meterId, today) {
  const cs = contractsOf(state, meterId).reverse(); // älteste zuerst
  return cs.find((c) => c.start <= today && today <= c.end) || cs.find((c) => c.start > today) || cs[cs.length - 1] || null;
}

export function normalizeReminder(r) {
  if (!r || typeof r !== 'object') return { ...DEFAULT_REMINDER };
  const days = Math.round(num(r.days, DEFAULT_REMINDER.days));
  return {
    enabled: r.enabled !== false,
    days: Math.min(730, Math.max(0, days)),
  };
}

export function sortReadings(list) {
  return [...list].sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
}

export const readingsOf = (state, meterId) => sortReadings(state.readings.filter((r) => r.meterId === meterId));
export const contractsOf = (state, meterId) =>
  state.contracts.filter((c) => c.meterId === meterId).sort((a, b) => b.start.localeCompare(a.start));

// ---------- Verbrauch ----------

/**
 * Zählerstände in eine fortlaufende Verbrauchskurve umrechnen.
 * `reset` markiert einen Zählerwechsel: ab diesem Stand wird neu gezählt, ohne Verbrauch zum vorigen Stand.
 * Mehrere Stände am selben Tag: der letzte zählt.
 */
export function cumulative(readings) {
  const out = [];
  let cum = 0;
  let prev = null;
  for (const r of sortReadings(readings)) {
    if (prev) cum += r.reset ? 0 : r.value - prev.value;
    const point = { date: r.date, day: dayNum(r.date), value: r.value, cum, id: r.id, reset: r.reset };
    if (out.length && out[out.length - 1].date === r.date) out[out.length - 1] = point;
    else out.push(point);
    prev = r;
  }
  return out;
}

/** Durchschnittlicher Tagesverbrauch über alle Stände (oder null). */
export function dailyRate(series) {
  if (series.length < 2) return null;
  const a = series[0];
  const b = series[series.length - 1];
  return b.day > a.day ? (b.cum - a.cum) / (b.day - a.day) : null;
}

/**
 * Verbrauchskurve an einem Tag. Zwischen zwei Ständen linear (gleichmäßiger Verbrauch angenommen).
 * Außerhalb nur mit `extrapolate` – dann mit dem Durchschnittsverbrauch – sonst null.
 */
export function cumAt(series, date, { extrapolate = false } = {}) {
  if (!series.length) return null;
  const d = typeof date === 'number' ? date : dayNum(date);
  const first = series[0];
  const last = series[series.length - 1];
  if (d < first.day || d > last.day) {
    const rate = dailyRate(series);
    if (!extrapolate || rate == null) return null;
    return d < first.day ? first.cum - rate * (first.day - d) : last.cum + rate * (d - last.day);
  }
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1];
    const b = series[i];
    if (d <= b.day) return a.cum + ((b.cum - a.cum) * (d - a.day)) / (b.day - a.day);
  }
  return last.cum;
}

/** Verbrauch zwischen zwei Daten (Beginn des Starttags bis Beginn des Endtags). */
export function consumption(series, from, to, opts = {}) {
  const a = cumAt(series, from, opts);
  const b = cumAt(series, to, opts);
  return a == null || b == null ? null : b - a;
}

/** Abstände zwischen aufeinanderfolgenden Ständen für die Liste. */
export function intervals(readings) {
  const sorted = sortReadings(readings);
  return sorted.map((r, i) => {
    const prev = i > 0 ? sorted[i - 1] : null;
    if (!prev || r.reset) return { ...r, delta: null, days: null, perDay: null };
    const days = daysBetween(prev.date, r.date);
    const delta = r.value - prev.value;
    return { ...r, delta, days, perDay: days > 0 ? delta / days : null };
  });
}

/** Faktor m³ → kWh für Gas: Vertrag hat Vorrang vor dem Zähler. */
export function gasFactor(meter, contract) {
  if (meter.type !== 'gas') return 1;
  return (contract && contract.factor) || meter.factor || DEFAULT_GAS_FACTOR;
}
const fmtFactor = (f) => f.toLocaleString('de-DE', { maximumFractionDigits: 4 });
const contractName = (c) => `„${c.provider || 'Vertrag'}“ (${formatDate(c.start)}–${formatDate(c.end)})`;

/**
 * Gas-Faktor (kWh je m³) für einen Tag – mit Herkunft und Notiz:
 * 1. aus dem Vertrag, der an dem Tag gilt (Werte von der Abrechnung),
 * 2. sonst geschätzt: Wert des zeitlich nächsten Vertrags mit Faktor,
 * 3. sonst geschätzt: früher am Zähler eingetragener Wert, zuletzt der Durchschnittswert.
 */
export function gasFactorInfo(meter, contracts, date) {
  const c = contractAt(contracts, date);
  if (c && c.factor) {
    const detail = c.brennwert && c.zustand ? `Brennwert ${fmtFactor(c.brennwert)} × Zustandszahl ${fmtFactor(c.zustand)}, ` : '';
    const origin = c.factorOrigin === 'zaehler' ? ' – vom Zähler übernommen, bitte mit der Abrechnung prüfen' : '';
    return { factor: c.factor, estimated: false, source: 'vertrag', contract: c, note: `${detail}aus Vertrag ${contractName(c)}${origin}`, short: 'Vertrag' };
  }
  const why = c ? `Vertrag ${contractName(c)} ohne Umrechnungswert` : 'kein Vertrag für diesen Zeitraum';
  const d = dayNum(date);
  const nearest = contracts.filter((x) => x.factor)
    .map((x) => ({ x, dist: d < dayNum(x.start) ? dayNum(x.start) - d : Math.max(0, d - dayNum(x.end)) }))
    .sort((a, b) => a.dist - b.dist)[0]?.x;
  if (nearest) {
    return { factor: nearest.factor, estimated: true, source: 'schaetzung-vertrag', contract: c, from: nearest,
      note: `geschätzt (${why}) – Wert aus Vertrag ${contractName(nearest)}`, short: 'geschätzt' };
  }
  if (meter.factor && meter.factor !== DEFAULT_GAS_FACTOR) {
    return { factor: meter.factor, estimated: true, source: 'schaetzung-zaehler', contract: c,
      note: `geschätzt (${why}) – früher am Zähler eingetragener Wert`, short: 'geschätzt' };
  }
  return { factor: DEFAULT_GAS_FACTOR, estimated: true, source: 'standard', contract: c,
    note: `geschätzt (${why}) – Durchschnittswert ${fmtFactor(DEFAULT_GAS_FACTOR)}`, short: 'geschätzt' };
}

/**
 * Gas-Verbrauch zwischen zwei Tagen in kWh – jeder Abschnitt mit dem Faktor des Vertrags, der dann gilt.
 * Liefert auch die verwendeten Faktoren und ob (teilweise) geschätzt wurde.
 */
export function energyBetween(meter, contracts, series, from, to) {
  if (!from || !to || to <= from) return { m3: 0, energy: 0, parts: [], estimated: false };
  const cuts = new Set([from, to]);
  for (const c of contracts) {
    for (const d of [c.start, addDays(c.end, 1)]) if (d > from && d < to) cuts.add(d);
  }
  const days = [...cuts].sort();
  const parts = [];
  let m3 = 0;
  let energy = 0;
  for (let i = 1; i < days.length; i++) {
    const amount = consumption(series, days[i - 1], days[i]);
    if (amount == null) continue;
    const info = meter.type === 'gas' ? gasFactorInfo(meter, contracts, days[i - 1]) : { factor: 1, estimated: false, note: '' };
    m3 += amount;
    energy += amount * info.factor;
    parts.push({ from: days[i - 1], to: days[i], m3: amount, factor: info.factor, info });
  }
  return { m3, energy, parts, estimated: parts.some((p) => p.info.estimated) };
}

/** Verbrauch in der Abrechnungseinheit: kWh für Strom und Gas, m³ für Wasser. */
export function toEnergy(meter, amount, contract) {
  if (amount == null) return null;
  return meter.type === 'gas' ? amount * gasFactor(meter, contract) : amount;
}

/** Vertrag, der an einem Tag gilt. */
export function contractAt(contracts, date) {
  return contracts.find((c) => c.start <= date && date <= c.end) || null;
}

/**
 * Verbrauch je Monat oder Jahr. Liefert alle Zeiträume von `from` bis `to` (Monate als 'YYYY-MM', Jahre als 'YYYY').
 * `share` ist der Anteil des Zeitraums, der durch Zählerstände abgedeckt ist (1 = vollständig gemessen).
 */
export function periodSeries(series, { unit = 'month', from, to } = {}) {
  if (series.length < 2) return [];
  const first = series[0].date;
  const last = series[series.length - 1].date;
  from = from || first;
  to = to || last;
  const out = [];
  let [y, m] = from.split('-').map(Number);
  if (unit === 'year') m = 1;
  for (;;) {
    const start = `${y}-${pad(m)}-01`;
    if (start > to) break;
    const nextY = unit === 'year' ? y + 1 : m === 12 ? y + 1 : y;
    const nextM = unit === 'year' ? 1 : m === 12 ? 1 : m + 1;
    const end = `${nextY}-${pad(nextM)}-01`;
    const s = Math.max(dayNum(start), series[0].day);
    const e = Math.min(dayNum(end), series[series.length - 1].day);
    const total = dayNum(end) - dayNum(start);
    const covered = Math.max(0, e - s);
    const amount = covered > 0 ? cumAt(series, e) - cumAt(series, s) : null;
    out.push({
      key: unit === 'year' ? String(y) : `${y}-${pad(m)}`,
      label: unit === 'year' ? String(y) : `${MONTHS[m - 1]} ${String(y).slice(2)}`,
      start, end, amount, share: covered / total,
      from: covered > 0 ? fromDayNum(s) : null, to: covered > 0 ? fromDayNum(e) : null,
    });
    y = nextY;
    m = nextM;
  }
  return out;
}

// ---------- Vertrag & Abrechnung ----------

/**
 * Auswertung eines Vertrags zum Stichtag `today`.
 * Kosten = Arbeitspreis × Verbrauch + Grundpreis anteilig. Abschläge werden anteilig je Tag gezählt.
 * Prognose für den Rest der Laufzeit: Verbrauch im gleichen Zeitraum des Vorjahres, sonst Durchschnitt.
 */
export function contractReport(meter, contract, series, today, { contracts = [contract] } = {}) {
  const type = TYPES[meter.type];
  const start = contract.start;
  const endExcl = addDays(contract.end, 1); // Vertragsende inklusive
  const totalDays = daysBetween(start, endExcl);
  const months = monthsBetween(start, contract.end);
  const priceEuro = meter.type === 'wasser' ? contract.price : contract.price / 100; // € je Abrechnungseinheit
  const factorInfo = meter.type === 'gas'
    ? (contract.factor ? gasFactorInfo(meter, [contract], contract.start) : gasFactorInfo(meter, contracts.filter((x) => x.id !== contract.id).concat({ ...contract, factor: null }), contract.start))
    : null;
  const factor = factorInfo ? factorInfo.factor : 1;
  const conv = (a) => (a == null ? null : meter.type === 'gas' ? a * factor : a);

  const lastDay = series.length ? series[series.length - 1].date : null;
  const firstDay = series.length ? series[0].date : null;
  const todayClamped = today < start ? start : today > endExcl ? endExcl : today;
  const elapsedDays = daysBetween(start, todayClamped);

  // Gemessen: vom Vertragsbeginn (oder ersten Stand) bis zum letzten Stand innerhalb der Laufzeit
  const measuredFrom = firstDay && firstDay > start ? firstDay : start;
  const measuredTo = lastDay ? (lastDay < endExcl ? lastDay : endExcl) : null;
  let measured = null;
  let measuredDays = 0;
  if (measuredTo && measuredTo > measuredFrom) {
    measured = consumption(series, measuredFrom, measuredTo);
    measuredDays = daysBetween(measuredFrom, measuredTo);
  }
  const rateIn = measured != null && measuredDays > 0 ? measured / measuredDays : dailyRate(series);

  // Fehlende Tage (vor dem ersten Stand und nach dem letzten) schätzen
  const estimate = (from, to) => {
    if (to <= from) return 0;
    const lastYear = consumption(series, addDays(from, -365), addDays(to, -365));
    if (lastYear != null && lastYear >= 0) return lastYear;
    return rateIn == null ? null : rateIn * daysBetween(from, to);
  };
  const before = measuredFrom > start ? estimate(start, measuredFrom) : 0;
  const afterFrom = measuredTo && measuredTo > start ? measuredTo : start;
  const after = estimate(afterFrom, endExcl);
  const projected = measured == null && rateIn == null ? null : (measured || 0) + (before || 0) + (after || 0);

  // Bis heute (für Kosten-/Abschlagsvergleich)
  let untilToday;
  if (measured == null || todayClamped <= measuredFrom) untilToday = estimate(start, todayClamped);
  else if (todayClamped <= measuredTo) untilToday = consumption(series, measuredFrom, todayClamped) + (before || 0);
  else untilToday = measured + (before || 0) + (estimate(measuredTo, todayClamped) || 0);

  const daysPerMonth = totalDays / Math.max(1, months);
  const cost = (amount, days) => (amount == null ? null : conv(amount) * priceEuro + contract.basePrice * (days / daysPerMonth));
  const costYearBase = contract.basePrice * months;
  const projectedCost = projected == null ? null : conv(projected) * priceEuro + costYearBase;
  const advanceTotal = contract.advance * months;
  const paidSoFar = contract.advance * months * (elapsedDays / totalDays);
  const costSoFar = elapsedDays > 0 ? cost(untilToday, elapsedDays) : 0;
  const balance = projectedCost == null ? null : advanceTotal - projectedCost; // > 0 Guthaben, < 0 Nachzahlung

  return {
    type, months, totalDays, elapsedDays, factor, factorInfo, priceEuro,
    progress: totalDays > 0 ? elapsedDays / totalDays : 0,
    measured, measuredFrom, measuredTo, measuredDays,
    measuredEnergy: conv(measured),
    untilToday, untilTodayEnergy: conv(untilToday),
    projected, projectedEnergy: conv(projected),
    costSoFar, paidSoFar,
    projectedCost, advanceTotal, balance,
    suggestedAdvance: projectedCost == null || months === 0 ? null : Math.ceil(projectedCost / months),
    daysLeft: Math.max(0, daysBetween(today, endExcl)),
    status: today < start ? 'future' : today >= endExcl ? 'ended' : 'running',
  };
}

// ---------- Erinnerung vor Vertragsende ----------

/** Stichtag der Erinnerung: Kündigungstermin, ohne Kündigungsfrist der letzte Vertragstag. */
export const reminderBase = (contract) => noticeDeadline(contract) || contract.end;

/** Tag der Erinnerung: so viele Tage vor dem Kündigungstermin (bzw. Vertragsende). */
export function reminderDate(contract) {
  return addDays(reminderBase(contract), -contract.reminder.days);
}

/** Abstand der Zeitzone zu UTC in Minuten zu einem Zeitpunkt (z. B. +60 für Europe/Berlin im Winter). */
export function zoneOffset(ms, timeZone) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(+parts.year, parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
  } catch {
    return -new Date(ms).getTimezoneOffset();
  }
}

/** Ortszeit (Datum + Uhrzeit in einer Zeitzone) → Zeitpunkt in ms. Ohne Zeitzone: Zeitzone des Rechners. */
export function zonedTime(date, time, timeZone) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  if (!timeZone) return new Date(y, m - 1, d, h, min).getTime();
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = guess - zoneOffset(guess, timeZone) * 60000;
  return guess - zoneOffset(first, timeZone) * 60000; // zweiter Schritt für den Tag der Zeitumstellung
}

/** Zeitpunkt der Erinnerung: am Erinnerungstag zur täglichen Prüfzeit (oder null, wenn ausgeschaltet). */
export function reminderTime(contract, settings) {
  if (!contract.reminder?.enabled) return null;
  return zonedTime(reminderDate(contract), settings?.checkTime || DEFAULT_SETTINGS.checkTime, settings?.timeZone || '');
}

/** Schlüssel einer Erinnerung – ändert sich der Termin, wird neu erinnert. */
export const reminderKey = (c) => `${c.id}:${reminderDate(c)}`;

/** Nächste tägliche Prüfung nach `now` (heute oder morgen zur Prüfzeit, in der Zeitzone der Einstellungen). */
export function nextCheckAt(settings, now) {
  const tz = settings?.timeZone || '';
  const time = settings?.checkTime || DEFAULT_SETTINGS.checkTime;
  // Kalendertag in der Zeitzone bestimmen
  const local = new Date(now + (tz ? zoneOffset(now, tz) : -new Date(now).getTimezoneOffset()) * 60000);
  let day = local.toISOString().slice(0, 10);
  for (let i = 0; i < 3; i++) {
    const t = zonedTime(day, time, tz);
    if (t > now) return t;
    day = addDays(day, 1);
  }
  return now + 86400e3;
}

export function reminderText(state, contract, today) {
  const meter = state.meters.find((m) => m.id === contract.meterId);
  const type = meter ? TYPES[meter.type] : null;
  const left = daysBetween(today, contract.end) + 1;
  const what = `${type ? `${type.icon} ${meter.name}` : 'Vertrag'}${contract.provider ? ` (${contract.provider})` : ''}`;
  const deadline = noticeDeadline(contract);
  if (deadline) {
    const dl = daysBetween(today, deadline) + 1;
    return {
      title: `${what}: Kündigungsfrist läuft ab`,
      message: `Kündigen bis spätestens ${formatDate(deadline)}${dl > 0 ? ` – noch ${dl} ${dl === 1 ? 'Tag' : 'Tage'}` : ''}`
        + ` (Frist ${noticeLabel(contract.noticePeriod)} zum Vertragsende am ${formatDate(contract.end)}). Jetzt Angebote vergleichen oder kündigen.`,
    };
  }
  return {
    title: `${what}: Vertrag endet bald`,
    message: `Der Vertrag endet am ${formatDate(contract.end)}${left > 0 ? ` – in ${left} ${left === 1 ? 'Tag' : 'Tagen'}` : ''}.`
      + `${contract.notice ? ` Kündigungsfrist: ${contract.notice}.` : ''} Jetzt Angebote vergleichen oder kündigen.`,
  };
}

/**
 * Fällige Erinnerungen: Zeitpunkt erreicht, noch nicht gesendet und noch sinnvoll – mit Kündigungsfrist bis
 * zum Kündigungstermin, sonst bis zum Vertragsende.
 * `sent` ist eine Menge bereits gesendeter Schlüssel.
 */
export function dueReminders(state, now, sent) {
  const tz = state.settings?.timeZone || '';
  return state.contracts.filter((c) => {
    const at = reminderTime(c, state.settings);
    if (at == null || at > now || sent.has(reminderKey(c))) return false;
    return now < zonedTime(addDays(reminderBase(c), 1), '00:00', tz);
  });
}

// ---------- Prüfen ----------

/** Hinweise zu einem neuen bzw. geänderten Zählerstand. */
export function checkReading(readings, reading) {
  const others = sortReadings(readings.filter((r) => r.id !== reading.id));
  const warnings = [];
  if (reading.value == null || !Number.isFinite(reading.value)) return [{ level: 'error', text: 'Bitte einen Zählerstand eingeben.' }];
  if (reading.value < 0) warnings.push({ level: 'error', text: 'Der Zählerstand kann nicht negativ sein.' });
  const prev = [...others].reverse().find((r) => r.date <= reading.date);
  const next = others.find((r) => r.date > reading.date);
  if (prev && !reading.reset && reading.value < prev.value) {
    warnings.push({ level: 'error', text: `Kleiner als der vorige Stand (${fmt(prev.value, 3).replace(/,?0+$/, '')} am ${formatDate(prev.date)}). Zahlendreher? Bei neuem Zähler „Zählerwechsel“ ankreuzen.` });
  }
  if (next && !next.reset && reading.value > next.value) {
    warnings.push({ level: 'error', text: `Größer als der spätere Stand vom ${formatDate(next.date)}.` });
  }
  if (prev && !reading.reset && reading.value >= prev.value) {
    const series = cumulative(others.filter((r) => r.date <= reading.date));
    const rate = dailyRate(series);
    const days = daysBetween(prev.date, reading.date);
    const perDay = days > 0 ? (reading.value - prev.value) / days : null;
    if (rate && rate > 0 && perDay != null && days >= 3) {
      if (perDay > rate * 3) warnings.push({ level: 'warn', text: `Ungewöhnlich hoch: ${fmt(perDay / rate, 1)}× so viel pro Tag wie bisher im Schnitt.` });
      else if (perDay < rate / 4) warnings.push({ level: 'warn', text: 'Ungewöhnlich niedrig im Vergleich zum bisherigen Verbrauch.' });
    }
  }
  return warnings;
}

// ---------- Texterkennung auswerten ----------

/**
 * Mögliche Zählerstände aus erkanntem Text. Ohne Trennzeichen werden die letzten `decimals` Ziffern
 * als Nachkommastellen gelesen (die roten Rollen am Zähler).
 */
export function readingCandidates(text, decimals = 0) {
  if (!text) return [];
  const cleaned = String(text)
    .replace(/[oOQD]/g, '0').replace(/[lI|!]/g, '1').replace(/[sS]/g, '5').replace(/[bB]/g, '8').replace(/[zZ]/g, '2');
  const found = new Set();
  const out = [];
  const add = (value, raw) => {
    if (value == null || !Number.isFinite(value)) return;
    const key = round(value, 4);
    if (found.has(key)) return;
    found.add(key);
    out.push({ value: key, raw });
  };
  // Ziffern dürfen durch einzelne Leerzeichen getrennt sein (Rollen mit Abstand)
  const groups = cleaned.match(/\d(?:[\d ]{0,2}\d)*(?:[.,] ?\d+)?/g) || [];
  for (const g of groups) {
    const compact = g.replace(/ /g, '');
    if (/[.,]/.test(compact)) {
      add(Number(compact.replace(',', '.')), g);
    } else if (compact.length >= 3) {
      add(decimals > 0 && compact.length > decimals ? Number(compact) / 10 ** decimals : Number(compact), g);
      if (decimals > 0) add(Number(compact), g);
    }
  }
  return out;
}

/** Den plausibelsten Kandidaten wählen: nicht kleiner als der letzte Stand und möglichst nah daran. */
export function pickReading(text, { decimals = 0, last = null } = {}) {
  const cands = readingCandidates(text, decimals);
  if (!cands.length) return null;
  if (last != null) {
    const ok = cands.filter((c) => c.value >= last).sort((a, b) => a.value - b.value);
    if (ok.length) return ok[0].value;
  }
  // Ohne Vergleichswert: die längste Ziffernfolge
  return [...cands].sort((a, b) => b.raw.replace(/\D/g, '').length - a.raw.replace(/\D/g, '').length)[0].value;
}

// ---------- Export ----------

export function toCsv(state) {
  const rows = [['Zähler', 'Art', 'Zählernummer', 'Datum', 'Zählerstand', 'Einheit', 'Verbrauch seit letztem Stand', 'Tage', 'pro Tag', 'Zählerwechsel', 'Notiz']];
  for (const m of state.meters) {
    for (const r of intervals(readingsOf(state, m.id))) {
      rows.push([m.name, TYPES[m.type].name, m.number, formatDate(r.date), fmt(r.value, m.decimals), TYPES[m.type].unit,
        r.delta == null ? '' : fmt(r.delta, m.decimals), r.days ?? '', r.perDay == null ? '' : fmt(r.perDay, 3), r.reset ? 'ja' : '', r.note]);
    }
  }
  return rows.map((row) => row.map((c) => {
    const s = String(c ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\r\n');
}
