// Bewertung eines Inserats: 0–100 Punkte aus sechs Teilbereichen mit Gewichtung.
// Wird im Server (Marktpreis-Schätzung, Excel) und im Browser (Anzeige, Sortierung, Erklärung) benutzt –
// die Erklärung in der App wird aus denselben Tabellen erzeugt, damit Text und Rechnung nie auseinanderlaufen.
import { ageYears, kmPerYear, PREIS_BEWERTUNG } from './common.js';

/** Teilbereiche und ihr Gewicht (Summe 100). Fehlt ein Bereich ganz, zählen die übrigen entsprechend mehr. */
export const BEREICHE = [
  { key: 'preis', label: 'Preis im Marktvergleich', weight: 35 },
  { key: 'laufleistung', label: 'Laufleistung', weight: 20 },
  { key: 'alter', label: 'Alter', weight: 15 },
  { key: 'zustand', label: 'Zustand & Historie', weight: 15 },
  { key: 'inserat', label: 'Inserat & Anbieter', weight: 10 },
  { key: 'entfernung', label: 'Entfernung', weight: 5 },
];

/** Gesamtnote */
export const STUFEN = [
  { min: 80, label: 'Sehr gut', cls: 's-top' },
  { min: 65, label: 'Gut', cls: 's-good' },
  { min: 50, label: 'Okay', cls: 's-mid' },
  { min: 35, label: 'Mäßig', cls: 's-low' },
  { min: 0, label: 'Schwach', cls: 's-bad' },
];
export const stufe = (punkte) => STUFEN.find((s) => punkte >= s.min);

// ---------- Punkte-Kurven: [Wert, Punkte] – dazwischen wird gleichmäßig verteilt ----------
export const KURVEN = {
  // Abweichung vom geschätzten Marktpreis (−0,15 = 15 % günstiger)
  preis: [[-0.3, 100], [-0.15, 90], [0, 65], [0.1, 45], [0.25, 15], [0.4, 0]],
  km: [[0, 100], [50000, 95], [100000, 75], [150000, 50], [200000, 25], [250000, 8], [300000, 0]],
  kmJahr: [[0, 100], [10000, 100], [15000, 80], [20000, 60], [25000, 40], [35000, 10], [50000, 0]],
  alter: [[0, 100], [3, 90], [6, 72], [10, 50], [15, 25], [20, 10], [25, 5]],
  bilder: [[0, 0], [1, 10], [5, 25], [10, 35], [20, 40]],
  entfernung: [[0, 100], [25, 100], [50, 85], [100, 60], [200, 30], [300, 10], [400, 0]],
};
/** Preisbewertung des Portals in Punkte */
export const PORTAL_PUNKTE = { 'top-price': 100, 'good-price': 85, 'fair-price': 65, 'increased-price': 35, 'high-price': 10 };
/** Fehlt eine wichtige Angabe im Inserat, gibt es nur so viele Punkte (statt den Bereich wegzulassen) */
export const FEHLT = { preis: 30, km: 25, alter: 25 };
/** Ab so viel unter Marktpreis wird es verdächtig (Unfall, Mängel, Betrug) → höchstens 60 Punkte */
export const VERDAECHTIG = -0.35;

export function kurve(x, punkte) {
  if (x <= punkte[0][0]) return punkte[0][1];
  for (let i = 1; i < punkte.length; i++) {
    const [x1, y1] = punkte[i];
    if (x <= x1) {
      const [x0, y0] = punkte[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return punkte[punkte.length - 1][1];
}

// ---------- Zustand & Historie: Hinweise aus Anzeigendaten und Text ----------
export const ZUSTAND_START = 50;
export const ZUSTAND_SIGNALE = [
  { label: 'unfallfrei', punkte: 15, data: (l) => l.accidentFree === true, text: /unfallfrei|(kein(en)?|nie) unfall/ },
  { label: 'Scheckheft / lückenlose Wartung', punkte: 15, data: (l) => l.serviceBook === true, text: /scheckheft|lückenlos(e)? (wartung|service)|servicegepflegt/ },
  { label: '1 Vorbesitzer', punkte: 15, data: (l) => l.owners === 1, text: /\b(1\.|erste) ?hand\b|erstbesitz/ },
  { label: '2 Vorbesitzer', punkte: 5, data: (l) => l.owners === 2 },
  { label: '3 Vorbesitzer', punkte: -5, data: (l) => l.owners === 3 },
  { label: '4 oder mehr Vorbesitzer', punkte: -15, data: (l) => l.owners >= 4 },
  { label: 'HU/TÜV neu oder noch über 1½ Jahre', punkte: 10, data: (l, m) => l.hu === 'neu' || (m != null && m >= 18), text: /(tüv|hu)( ?\/ ?au)? (neu|frisch)|neue[rn]? (tüv|hu)/ },
  { label: 'HU/TÜV fällig (unter 3 Monate)', punkte: -10, data: (l, m) => m != null && m < 3 },
  { label: 'Garantie', punkte: 5, text: /garantie/ },
  { label: 'Nichtraucher', punkte: 5, data: (l) => l.nonSmoker === true, text: /nichtraucher/ },
  { label: 'Unfallschaden', punkte: -30, data: (l) => l.accidentFree === false, text: /unfall(schaden|wagen|fahrzeug)|unfall(?!frei)|repariert(er|en)? (front|heck|seiten)schaden/ },
  { label: 'Defekt / Bastlerfahrzeug / Export', punkte: -35, text: /motorschaden|getriebeschaden|defekt|bastler|nur (für )?export|exportfahrzeug|ohne (tüv|hu)|nicht fahrbereit|springt nicht|hagelschaden|wasserschaden/ },
];

const monthsUntil = (ym, now) => {
  if (!ym || ym === 'neu') return null;
  const [y, m] = ym.split('-').map(Number);
  return (y - now.getFullYear()) * 12 + (m - (now.getMonth() + 1));
};

function zustand(l, now) {
  // "unfallfrei" darf nicht als "Unfall" zählen → positive Wörter vorher aus dem Text nehmen
  const raw = [l.title, l.version, l.subtitle, ...(l.tags || []), l.description].filter(Boolean).join(' ').toLowerCase();
  const text = raw.replace(/unfallfrei|(kein(en)?|nie) unfall/g, ' unfallfrei ').replace(/(keine|ohne|nichts) (defekte?|mängel)/g, ' ');
  const neg = text.replace(/unfallfrei/g, ' ');
  const m = monthsUntil(l.hu, now);
  const found = [];
  for (const s of ZUSTAND_SIGNALE) {
    const byData = s.data?.(l, m);
    const byText = s.text && (s.punkte < 0 ? s.text.test(neg) : s.text.test(text));
    if (byData || byText) found.push(s);
  }
  // Vorbesitzer: Angabe aus den Daten geht vor "1. Hand" im Text
  const list = found.filter((s) => !(s.label === '1 Vorbesitzer' && l.owners > 1));
  const sum = list.reduce((a, s) => a + s.punkte, 0);
  const score = Math.max(0, Math.min(100, ZUSTAND_START + sum));
  const detail = list.length
    ? list.map((s) => `${s.punkte > 0 ? '+' : '−'}${Math.abs(s.punkte)} ${s.label}`).join(', ')
    : 'keine Angaben gefunden – neutral bewertet';
  return { score, detail: list.length ? `${ZUSTAND_START} Startwert, ${detail}` : detail };
}

// ---------- Inserat & Anbieter ----------
export const INSERAT = { start: 30, haendler: 20, privat: 5, highlights: 10, ausstattung: 10, ausstattungAb: 20 };
function inserat(l) {
  const bilder = l.imageCount ?? (l.image ? 1 : 0);
  const parts = [`${INSERAT.start} Startwert`];
  let s = INSERAT.start;
  const b = Math.round(kurve(bilder, KURVEN.bilder));
  s += b;
  parts.push(`+${b} für ${bilder} Bild${bilder === 1 ? '' : 'er'}`);
  if (l.private) { s += INSERAT.privat; parts.push(`+${INSERAT.privat} Privatanbieter`); }
  else { s += INSERAT.haendler; parts.push(`+${INSERAT.haendler} Händler (Gewährleistung)`); }
  if (l.subtitle || l.version) { s += INSERAT.highlights; parts.push(`+${INSERAT.highlights} Ausstattung/Version angegeben`); }
  if ((l.equipment?.length || 0) >= INSERAT.ausstattungAb) { s += INSERAT.ausstattung; parts.push(`+${INSERAT.ausstattung} ausführliche Ausstattungsliste`); }
  return { score: Math.min(100, s), detail: parts.join(', ') };
}

const de = (n) => Math.round(n).toLocaleString('de-DE');
const pct = (x) => `${Math.abs(Math.round(x * 100))} %`;

/** Bewertung eines Inserats: { total, stufe, parts: [{ key, label, weight, score|null, detail }] } */
export function bewerte(l, now = new Date()) {
  const parts = [];
  const add = (key, score, detail) => {
    const b = BEREICHE.find((x) => x.key === key);
    parts.push({ key, label: b.label, weight: b.weight, score: score == null ? null : Math.round(score), detail });
  };

  // 1. Preis: eigene Marktpreis-Schätzung und/oder Preisbewertung des Portals
  {
    const ref = l.marketPrice || l.priceMedian || null;
    const own = l.price && ref ? l.price / ref - 1 : null;
    const portal = PORTAL_PUNKTE[l.priceRating];
    const scores = [];
    const texts = [];
    if (own != null) {
      let s = kurve(own, KURVEN.preis);
      const quelle = l.marketPrice ? `Schätzung aus ${l.marketN} ähnlichen Inseraten` : 'Durchschnitt laut Portal';
      texts.push(`${de(l.price)} € gegenüber ca. ${de(ref)} € (${quelle}) → ${own < 0 ? `${pct(own)} günstiger` : own > 0 ? `${pct(own)} teurer` : 'genau im Schnitt'}`);
      if (own < VERDAECHTIG) { s = Math.min(s, 60); texts.push('auffällig günstig – genau prüfen (Unfall, Mängel, Betrug?)'); }
      scores.push(s);
    }
    if (portal != null) {
      scores.push(portal);
      texts.push(`Preisbewertung des Portals: ${PREIS_BEWERTUNG[l.priceRating].label}`);
    }
    if (!l.price) add('preis', FEHLT.preis, 'kein Preis angegeben');
    else if (!scores.length) add('preis', null, 'zu wenig vergleichbare Inserate für eine Schätzung');
    else add('preis', scores.reduce((a, b) => a + b, 0) / scores.length, texts.join('; ') + (scores.length > 1 ? ' (Mittelwert aus beidem)' : ''));
  }

  // 2. Laufleistung: absolut (60 %) und pro Jahr (40 %)
  const age = ageYears(l.firstReg, now);
  if (l.mileage != null) {
    const abs = kurve(l.mileage, KURVEN.km);
    const proJahr = age >= 1 ? kmPerYear(l, now) : null;
    if (proJahr != null) {
      const j = kurve(proJahr, KURVEN.kmJahr);
      add('laufleistung', 0.6 * abs + 0.4 * j, `${de(l.mileage)} km → ${Math.round(abs)} Punkte; ${de(proJahr)} km pro Jahr → ${Math.round(j)} Punkte; gewichtet 60/40`);
    } else add('laufleistung', abs, `${de(l.mileage)} km → ${Math.round(abs)} Punkte`);
  } else add('laufleistung', FEHLT.km, 'Kilometerstand fehlt im Inserat');

  // 3. Alter
  if (age != null) add('alter', kurve(age, KURVEN.alter), `${String(age).replace('.', ',')} Jahre alt`);
  else add('alter', FEHLT.alter, 'Erstzulassung fehlt im Inserat');

  // 4. Zustand & Historie
  const z = zustand(l, now);
  add('zustand', z.score, z.detail + (l.detailsLoaded ? '' : ' (genauer nach dem Laden der Details im Vergleich)'));

  // 5. Inserat & Anbieter
  const q = inserat(l);
  add('inserat', q.score, q.detail);

  // 6. Entfernung (nur mit Ort in der Suche)
  if (l.distance != null) add('entfernung', kurve(l.distance, KURVEN.entfernung), `${de(l.distance)} km entfernt`);
  else add('entfernung', null, 'kein Ort in der Suche oder Lieferung');

  const used = parts.filter((p) => p.score != null);
  const wsum = used.reduce((a, p) => a + p.weight, 0);
  const total = wsum ? Math.round(used.reduce((a, p) => a + p.score * p.weight, 0) / wsum) : null;
  for (const p of parts) p.effWeight = p.score != null && wsum ? Math.round((p.weight / wsum) * 1000) / 10 : 0;
  return { total, stufe: total != null ? stufe(total) : null, parts };
}

// ---------- Marktpreis-Schätzung aus den Treffern einer Suche ----------
// ln(Preis) = a + b·Alter + c·km + d·ln(PS) – per Methode der kleinsten Quadrate über alle Treffer.
// So wird jedes Auto mit vergleichbaren Autos derselben Suche verglichen (Baujahr, Kilometer, Motorisierung).
export const MARKT_MIN = 10; // so viele Inserate mit Preis, EZ und km braucht die Schätzung mindestens

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function fit(rows, feats) {
  const k = feats(rows[0].l).length;
  const A = Array.from({ length: k }, () => new Array(k).fill(0));
  const b = new Array(k).fill(0);
  for (const { l, y } of rows) {
    const x = feats(l);
    for (let i = 0; i < k; i++) {
      b[i] += x[i] * y;
      for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j];
    }
  }
  for (let i = 1; i < k; i++) A[i][i] += 0.01 * rows.length; // leichte Glättung gegen Ausreißer-Effekte
  return solve(A, b);
}

function fitModel(base, usePs, now) {
  let rows = usePs ? base.filter((r) => r.l.ps > 0) : base;
  if (rows.length < MARKT_MIN) return null;
  // Alter auch quadratisch: Autos verlieren anfangs schnell an Wert, später langsamer
  const feats = (l) => {
    const a = ageYears(l.firstReg, now);
    const x = [1, a, (a * a) / 10, l.mileage / 100000];
    if (usePs) x.push(Math.log(l.ps));
    return x;
  };
  let coef = fit(rows, feats);
  if (!coef) return null;
  const pred = (l) => feats(l).reduce((acc, v, i) => acc + v * coef[i], 0);
  // zweiter Durchgang ohne grobe Ausreißer (z. B. falsch eingetragener Preis oder Kilometerstand)
  const kept = rows.filter((r) => Math.abs(r.y - pred(r.l)) < 0.5);
  if (kept.length >= MARKT_MIN && kept.length < rows.length) {
    const c2 = fit(kept, feats);
    if (c2) { coef = c2; rows = kept; }
  }
  return { n: rows.length, pred };
}

export function marktModell(listings, now = new Date()) {
  const base = listings
    .filter((l) => l.price >= 500 && l.mileage != null && l.mileage < 1e6 && l.firstReg)
    .map((l) => ({ l, y: Math.log(l.price) }));
  const withPs = fitModel(base, true, now);  // genauer: mit Motorleistung
  const noPs = fitModel(base, false, now);   // für Inserate ohne PS-Angabe
  if (!withPs && !noPs) return null;
  return {
    n: (withPs || noPs).n,
    predict(l) {
      if (l.mileage == null || !l.firstReg) return null;
      const m = l.ps > 0 && withPs ? withPs : noPs;
      return m ? { price: Math.exp(m.pred(l)), n: m.n } : null;
    },
  };
}

/** Marktpreis-Schätzung an jedes Inserat hängen (marketPrice, marketN) */
export function marktpreise(listings, now = new Date()) {
  const m = marktModell(listings, now);
  for (const l of listings) {
    const p = m?.predict(l);
    if (p && Number.isFinite(p.price)) { l.marketPrice = Math.round(p.price / 10) * 10; l.marketN = p.n; }
  }
  return listings;
}

// ---------- Erklärtext (für den ⓘ-Knopf) ----------
const kurvenText = (k, fmt) => KURVEN[k].map(([x, p]) => `${fmt(x)} → ${p}`).join(' · ');
const sign = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

export function erklaerung() {
  const w = Object.fromEntries(BEREICHE.map((b) => [b.key, b.weight]));
  return [
    { titel: 'Prinzip', text: [
      'Jedes Inserat bekommt in sechs Bereichen 0–100 Punkte. Die Gesamtpunktzahl ist der gewichtete Durchschnitt. '
        + 'Fehlt für einen Bereich jede Angabe (z. B. Entfernung ohne Ort), fällt er heraus und die übrigen zählen anteilig mehr.',
      `Stufen: ${STUFEN.map((s) => `${s.label} ab ${s.min}`).join(' · ')}.`,
      `Fehlen Preis, Kilometerstand oder Erstzulassung im Inserat, gibt es dafür nur ${FEHLT.preis} bzw. ${FEHLT.km} Punkte – wer Wichtiges weglässt, verdient keinen Vertrauensvorschuss.`,
      'Zwischen den genannten Stützpunkten werden die Punkte gleichmäßig verteilt (z. B. 125.000 km liegt genau zwischen 75 und 50 → 62,5).',
    ] },
    { titel: `Preis im Marktvergleich – ${w.preis} %`, text: [
      `Aus allen Treffern der Suche (mindestens ${MARKT_MIN} mit Preis, Erstzulassung und km) schätzt die App, was ein Auto mit diesem Alter, `
        + 'Kilometerstand und dieser Leistung üblicherweise kostet (Regression auf den Logarithmus des Preises; das Alter geht auch quadratisch ein, '
        + 'weil Autos anfangs schneller an Wert verlieren). Inserate ohne PS-Angabe werden mit einer Schätzung ohne Leistung verglichen. Verglichen wird der Angebotspreis mit dieser Schätzung. '
        + 'Ohne genügend Treffer dient der Durchschnittspreis des Portals (AutoScout24-Details) als Vergleich.',
      `Abweichung → Punkte: ${kurvenText('preis', (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(Math.round(x * 100))} %`)}.`,
      `Mehr als ${Math.abs(VERDAECHTIG * 100)} % unter Markt gilt als verdächtig (versteckte Mängel, Unfall, Betrugsmasche) und bekommt höchstens 60 Punkte.`,
      `Hat das Portal eine eigene Preisbewertung, zählt sie zur Hälfte mit: ${Object.entries(PORTAL_PUNKTE).map(([k, p]) => `${PREIS_BEWERTUNG[k].label} ${p}`).join(' · ')}.`,
    ] },
    { titel: `Laufleistung – ${w.laufleistung} %`, text: [
      `Kilometerstand (60 %): ${kurvenText('km', (x) => `${de(x)} km`)}.`,
      `Kilometer pro Jahr (40 %, ab 1 Jahr Alter): ${kurvenText('kmJahr', (x) => `${de(x)} km`)}. Viele km pro Jahr bedeuten meist Langstrecke (schonend) – aber auch mehr Verschleiß an Fahrwerk und Innenraum.`,
    ] },
    { titel: `Alter – ${w.alter} %`, text: [
      `Jahre seit Erstzulassung: ${kurvenText('alter', (x) => `${x} J.`)}. Jüngere Autos haben modernere Sicherheitstechnik, oft Restgarantie und weniger Rost-/Gummialterung.`,
    ] },
    { titel: `Zustand & Historie – ${w.zustand} %`, text: [
      `Start bei ${ZUSTAND_START} Punkten (= keine Angaben). Aus den Anzeigendaten und dem Text (Titel, Version, Highlights, Beschreibung) werden Hinweise gesucht:`,
      ZUSTAND_SIGNALE.map((s) => `${sign(s.punkte)} ${s.label}`).join(' · ') + '. Ergebnis wird auf 0–100 begrenzt.',
      'Vorbesitzer, HU, Scheckheft und Unfallfreiheit stehen oft erst auf der Detailseite – im Vergleich werden sie nachgeladen, dann wird die Bewertung genauer.',
    ] },
    { titel: `Inserat & Anbieter – ${w.inserat} %`, text: [
      `Start ${INSERAT.start}; Bilder ${kurvenText('bilder', (x) => `${x}`)} Punkte zusätzlich; Händler +${INSERAT.haendler} (gesetzliche Gewährleistung), privat +${INSERAT.privat}; `
        + `Version/Highlights angegeben +${INSERAT.highlights}; mindestens ${INSERAT.ausstattungAb} Ausstattungsmerkmale +${INSERAT.ausstattung}. Höchstens 100.`,
      'Ein ausführliches Inserat mit vielen Bildern spricht für einen offenen Verkäufer.',
    ] },
    { titel: `Entfernung – ${w.entfernung} %`, text: [
      `Nur wenn ein Ort gesucht wurde: ${kurvenText('entfernung', (x) => `${x} km`)}.`,
    ] },
    { titel: 'Grenzen', text: [
      'Die Bewertung ist eine Orientierung, kein Gutachten. Sie kennt weder den echten Zustand noch Ausstattungsdetails, die nicht im Inserat stehen. '
        + 'Die Marktschätzung vergleicht nur innerhalb der aktuellen Suche – bei einer sehr gemischten Suche (z. B. alle Modelle einer Marke) ist sie ungenauer. '
        + 'Oldtimer, Sammler- und Sonderfahrzeuge werden nicht sinnvoll bewertet.',
    ] },
  ];
}
