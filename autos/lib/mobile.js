// mobile.de – liest die Trefferliste der Webseite (eingebettete Daten "window.__INITIAL_STATE__"
// bzw. "__NEXT_DATA__"). mobile.de schützt sich stark gegen automatische Abfragen: aus Rechenzentren
// kommt immer "Zugriff verweigert", von einem Internetanschluss zuhause meistens auch – dann meldet
// die App das, und die anderen Portale laufen normal weiter.
//
// Weil sich der Seitenaufbau nicht verlässlich prüfen lässt, liest dieser Teil die Anzeigen bewusst
// tolerant (sucht die Anzeigenliste in den Daten) und prüft das Ergebnis: Autos, deren Titel nicht zur
// gewählten Marke bzw. zum Modell passt, werden verworfen – lieber keine Treffer als falsche.
import { parseNumber, parseMonth, parsePower, fuelKey, gearKey, clean, containsModel, norm, markeName, KRAFTSTOFFE, GETRIEBE } from './common.js';

export const id = 'mobile';
export const name = 'mobile.de';

const BASE = 'https://suchen.mobile.de';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'de-DE,de;q=0.9',
  'Upgrade-Insecure-Requests': '1',
};

/** Marken-Kennungen bei mobile.de (ms=…). Unbekannte Marken: Suche ohne Marke ist nicht sinnvoll. */
export const MAKE_IDS = {
  alfa_romeo: 900, audi: 1900, bmw: 3500, citroen: 5900, fiat: 8800, ford: 9000, honda: 11000, hyundai: 11600,
  jaguar: 12400, jeep: 12600, kia: 13200, land_rover: 14800, lexus: 15200, mazda: 16800, mercedes_benz: 17200,
  mini: 17500, mitsubishi: 17700, nissan: 18700, opel: 19000, peugeot: 19800, porsche: 20100, renault: 20700,
  seat: 22500, skoda: 22900, smart: 23000, subaru: 23500, suzuki: 23600, toyota: 24100, volvo: 25100,
  volkswagen: 25200, tesla: 135,
};

const BODY = { kleinwagen: 'SmallCar', limousine: 'Limousine', kombi: 'EstateCar', suv: 'OffRoad', cabrio: 'Cabrio', coupe: 'SportsCar', van: 'Van' };

export function buildUrl(c, { page = 1, geo = null } = {}) {
  const p = new URLSearchParams({ isSearchRequest: 'true', s: 'Car', vc: 'Car', dam: 'false', sb: 'doc', od: 'down' });
  if (MAKE_IDS[c.marke]) p.set('ms', `${MAKE_IDS[c.marke]};;;`);
  if (c.preisMin || c.preisMax) p.set('p', `${c.preisMin ?? ''}:${c.preisMax ?? ''}`);
  if (c.ezMin || c.ezMax) p.set('fr', `${c.ezMin ?? ''}:${c.ezMax ?? ''}`);
  if (c.kmMax) p.set('ml', `:${c.kmMax}`);
  if (c.psMin || c.psMax) p.set('pw', `${c.psMin ? Math.floor(c.psMin / 1.35962) : ''}:${c.psMax ? Math.ceil(c.psMax / 1.35962) : ''}`);
  for (const k of c.kraftstoff || []) { const f = KRAFTSTOFFE.find((x) => x.key === k)?.mobile; if (f) p.append('ft', f); }
  for (const k of c.getriebe || []) { const g = GETRIEBE.find((x) => x.key === k)?.mobile; if (g) p.append('tr', g); }
  for (const k of c.karosserie || []) if (BODY[k]) p.append('c', BODY[k]);
  if (c.nurPrivat) p.set('st', 'FSBO');
  if (c.ort && geo?.lat != null) {
    p.set('ll', `${geo.lat},${geo.lon}`);
    p.set('rd', String(c.radius));
    if (geo.plz) { p.set('zip', geo.plz); p.set('zipr', String(c.radius)); }
  }
  if (page > 1) p.set('pageNumber', String(page));
  return `${BASE}/fahrzeuge/search.html?${p}`;
}

/** JSON-Objekt ab einer Position aus dem HTML schneiden (Klammern zählen, Texte beachten) */
export function sliceJson(text, start) {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

export function embeddedState(html) {
  const out = [];
  const m = html.match(/window\.__INITIAL_STATE__\s*=\s*\{/);
  if (m) {
    const json = sliceJson(html, m.index + m[0].length - 1);
    try { if (json) out.push(JSON.parse(json)); } catch { /* nächster Versuch */ }
  }
  const n = html.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/);
  if (n) { try { out.push(JSON.parse(n[1])); } catch { /* ignorieren */ } }
  return out;
}

const looksLikeAd = (o) => o && typeof o === 'object' && !Array.isArray(o)
  && (o.id != null || o.adId != null)
  && (o.price != null || o.priceGross != null)
  && (o.title || o.shortTitle || o.make || o.relativeUrl);

/** Die längste Liste von Anzeigen-Objekten in den Daten finden */
export function findAds(data) {
  let best = [];
  const walk = (o, depth) => {
    if (depth > 12 || !o || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      const ads = o.filter(looksLikeAd);
      if (ads.length >= 2 && ads.length > best.length) best = ads;
      o.forEach((x) => walk(x, depth + 1));
      return;
    }
    Object.values(o).forEach((x) => walk(x, depth + 1));
  };
  walk(data, 0);
  return best;
}

const RATING = {
  VERY_GOOD_PRICE: 'top-price', GOOD_PRICE: 'good-price', REASONABLE_PRICE: 'fair-price', FAIR_PRICE: 'fair-price',
  INCREASED_PRICE: 'increased-price', HIGH_PRICE: 'high-price',
};

/** Alle kurzen Texte einer Anzeige (für Werte, die nicht an fester Stelle stehen) */
function texts(o, depth = 0, out = []) {
  if (depth > 3 || !o) return out;
  for (const v of Object.values(o)) {
    if (typeof v === 'string' && v.length < 80) out.push(v);
    else if (v && typeof v === 'object') texts(v, depth + 1, out);
  }
  return out;
}

export function mapAd(o) {
  const attr = o.attr || o.attributes || {};
  const all = texts(o);
  const find = (re) => all.find((t) => re.test(t)) || '';
  const priceText = clean(o.price?.gross || o.price?.grossAmountFormatted || (typeof o.price === 'string' ? o.price : '') || o.priceGross || '');
  const price = o.price?.grossAmount ?? o.price?.amount ?? parseNumber(priceText);
  const power = parsePower(attr.pw || find(/\d+\s*kW/));
  const loc = clean(o.contactInfo?.location || o.location || find(/^DE-\d{5}/) || '');
  const rawId = String(o.id ?? o.adId);
  const seller = String(o.sellerType || o.contactInfo?.sellerType || o.contactInfo?.typeLocalized || '');
  const isPrivate = /private|fsbo|privat/i.test(seller);
  const img = o.previewImage?.src || o.previewImage?.url || o.images?.[0]?.src || o.images?.[0]?.url || o.imageUrl
    || find(/^https:\/\/img\.classistatic\.de\//) || null;
  const rel = o.relativeUrl || o.url || '';
  return {
    id: `mobile:${rawId.replace(/[^\w-]/g, '').slice(0, 40)}`,
    source: id,
    title: clean(o.title || o.shortTitle || `${o.make || ''} ${o.model || ''}`),
    version: clean(o.subTitle || o.subtitle || ''),
    subtitle: '',
    url: rel ? new URL(rel, BASE).href : `${BASE}/fahrzeuge/details.html?id=${rawId}`,
    price: Number.isFinite(price) ? price : null,
    priceText,
    make: o.make || '',
    model: o.model || '',
    firstReg: parseMonth(attr.fr || find(/^(EZ\s*)?\d{2}\/\d{4}$/)),
    mileage: parseNumber(attr.ml || find(/^\s*[\d.]+\s*km$/)),
    kw: power.kw,
    ps: power.ps,
    fuel: fuelKey(attr.ft || find(/^(Benzin|Diesel|Elektro|Hybrid.*|Autogas.*|Erdgas.*)$/i)),
    gear: gearKey(attr.tr || find(/^(Schaltgetriebe|Automatik|Halbautomatik)$/i)),
    consumption: '',
    co2: '',
    ccm: parseNumber(attr.cc) || null,
    zip: loc.match(/\b(\d{5})\b/)?.[1] || '',
    city: clean(loc.replace(/^[A-Z]{2}-?\d{5}\s*/, '')),
    street: '',
    distance: null,
    lat: null,
    lon: null,
    image: img && /^https:\/\//.test(img) ? img : img ? `https:${img}` : null,
    imageCount: o.numImages ?? o.imageCount ?? null,
    published: null,
    publishedText: '',
    private: isPrivate,
    provider: isPrivate ? 'Privat' : clean(o.contactInfo?.name || 'Händler'),
    phone: '',
    priceRating: RATING[o.priceRating?.rating || o.priceRating] || null,
    condition: '',
    tags: [o.isNew && 'Neuwagen'].filter(Boolean),
  };
}

export function parse(html) {
  if (/Zugriff verweigert|Access denied/i.test(html.slice(0, 3000))) throw Object.assign(new Error('lässt keine automatische Abfrage zu'), { blocked: true });
  const states = embeddedState(html);
  if (!states.length) throw new Error('mobile.de: keine Anzeigendaten in der Seite gefunden (Seite geändert oder Prüfseite)');
  const ads = states.map(findAds).sort((a, b) => b.length - a.length)[0];
  const seen = new Set();
  const listings = ads.map(mapAd).filter((l) => l.title && l.url && !seen.has(l.id) && seen.add(l.id));
  const total = parseNumber(html.match(/(\d[\d.]*)\s+(?:Angebote|Treffer|Fahrzeuge)\b/)?.[1]) ?? listings.length;
  return { listings, total };
}

export async function search(c, geo, { fetch = globalThis.fetch, signal } = {}) {
  if (c.marke && !MAKE_IDS[c.marke]) throw Object.assign(new Error(`Marke ${markeName(c.marke)} ist für mobile.de nicht hinterlegt`), { skip: true });
  if (!c.marke) throw Object.assign(new Error('wird nur mit Marke abgefragt'), { skip: true });
  const want = markeName(c.marke);
  const all = [];
  const seenIds = new Set();
  let total = 0;
  let foreign = 0;
  const pages = c.modell ? Math.min(c.seiten + 2, 10) : c.seiten; // Modell filtern wir selbst → mehr Seiten
  for (let page = 1; page <= pages; page++) {
    const res = await fetch(buildUrl(c, { page, geo }), { headers: HEADERS, signal });
    if (res.status === 403 || res.status === 429) throw Object.assign(new Error('lässt keine automatische Abfrage zu'), { blocked: true });
    if (!res.ok) throw new Error(`mobile.de antwortet mit HTTP ${res.status}`);
    const r = parse(await res.text());
    if (page === 1) total = r.total;
    const fresh = r.listings.filter((l) => !seenIds.has(l.id) && seenIds.add(l.id));
    if (!fresh.length) break;
    // Sicherheitsprüfung: passt die Marke? (falsche Kennung → lieber nichts anzeigen)
    for (const l of fresh) {
      if (containsModel(`${l.make} ${l.title}`, want) || norm(l.title).startsWith(norm(want).slice(0, 4))) all.push(l);
      else foreign++;
    }
  }
  if (!all.length && foreign) throw new Error('mobile.de: Marke passt nicht zu den Treffern – bitte melden');
  const listings = c.modell ? all.filter((l) => containsModel(`${l.model} ${l.title} ${l.version}`, c.modell)) : all;
  return { listings, total: c.modell ? listings.length : total, url: buildUrl(c, { geo }) };
}

export async function details() {
  throw new Error('bei mobile.de nur in der Anzeige');
}
