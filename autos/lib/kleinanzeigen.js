// Kleinanzeigen (Kategorie Autos) – liest die Trefferliste der Webseite. Die Seite enthält die
// Anzeigen als eingebettete Daten (astro-island "props"). Modelle, Ort-IDs und Detailseiten ebenso.
import { parseNumber, parseMonth, parsePower, parseGermanDate, fuelKey, gearKey, clean, decodeEntities, norm, containsModel, KRAFTSTOFFE, GETRIEBE, KAROSSERIEN, AUSSTATTUNG } from './common.js';

export const id = 'kleinanzeigen';
export const name = 'Kleinanzeigen';

const BASE = 'https://www.kleinanzeigen.de';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9' };
const CAT = 216; // Autos
const RADII = [5, 10, 20, 30, 50, 100, 150, 200];
export const radiusStep = (km) => RADII.find((r) => r >= km) ?? 200;

// ---------- eingebettete Daten ----------
// Werte sind als [typ, wert] verpackt (0 = Wert, 1 = Liste)
export function unwrap(v) {
  if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number') {
    if (v[0] === 1 && Array.isArray(v[1])) return v[1].map(unwrap);
    return unwrap(v[1]);
  }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = unwrap(x);
    return o;
  }
  return v;
}

function* islands(html, marker) {
  const re = /props="([^"]*)"/g;
  let m;
  while ((m = re.exec(html))) {
    if (!m[1].includes(marker)) continue;
    try { yield unwrap(JSON.parse(decodeEntities(m[1]))); } catch { /* nächstes Element */ }
  }
}

// ---------- Orte ----------
/** Ort-ID aus der Antwort der Orts-Vorschläge ("_6411": "München - Bayern") */
export function pickLocation(json) {
  const entry = Object.entries(json || {}).find(([k]) => k !== '_0' && /^_\d+$/.test(k));
  return entry ? { id: +entry[0].slice(1), name: entry[1] } : null;
}

export async function findLocation(query, { fetch = globalThis.fetch, signal } = {}) {
  const res = await fetch(`${BASE}/s-ort-empfehlungen.json?query=${encodeURIComponent(query)}`, {
    headers: { ...HEADERS, Accept: 'application/json' }, signal,
  });
  if (!res.ok) throw new Error(`Kleinanzeigen-Ortssuche: HTTP ${res.status}`);
  return pickLocation(await res.json());
}

// ---------- Modelle ----------
/** Modelle einer Marke aus der Filterleiste: [{ key, name, count }] */
export function parseModels(html) {
  const out = new Map();
  for (const data of islands(html, 'model_s')) {
    const walk = (o) => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      if (typeof o.key === 'string' && typeof o.localizedName === 'string' && String(o.url || '').includes(`model_s:${o.key}`)) {
        if (!out.has(o.key) && o.key !== 'andere') out.set(o.key, { key: o.key, name: clean(o.localizedName), count: +o.count || 0 });
        return;
      }
      Object.values(o).forEach(walk);
    };
    walk(data);
  }
  return [...out.values()];
}

const modelCache = new Map();
export async function models(marke, { fetch = globalThis.fetch, signal } = {}) {
  const hit = modelCache.get(marke);
  if (hit && Date.now() - hit.at < 24 * 3600e3) return hit.list;
  const res = await fetch(`${BASE}/s-autos/c${CAT}+autos.marke_s:${marke}`, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(`Kleinanzeigen antwortet mit HTTP ${res.status}`);
  const list = parseModels(await res.text());
  if (list.length) modelCache.set(marke, { at: Date.now(), list });
  return list;
}

/**
 * Eingegebenen Modellnamen auf Kleinanzeigen-Modelle abbilden. Ein Name steht oft für eine
 * ganze Familie: "Golf" → golf, golf_plus, golf_sportsvan; "3er" → 316, 318, 320 …, 3er;
 * "C-Klasse" → c_180, c_200 …, c_klasse.
 */
export function resolveModel(text, list) {
  const t = norm(text);
  if (!t || !list?.length) return [];
  const key = (m) => norm(m.key);
  const name = (m) => norm(m.name.replace(/^weitere\s+/i, ''));
  const hits = new Set();
  for (const m of list) {
    if (key(m) === t || name(m) === t) hits.add(m.key);
    // Familie: "golf" → "golf_plus", "passat" → "passat_variant"
    if (m.key.startsWith(`${text.toLowerCase().trim().replace(/[\s-]+/g, '_')}_`)) hits.add(m.key);
  }
  // BMW "3er" → alle 3xx-Modelle
  const er = t.match(/^(\d)er$/);
  if (er) list.filter((m) => new RegExp(`^${er[1]}\\d\\d(_|$)`).test(m.key)).forEach((m) => hits.add(m.key));
  // Mercedes "C-Klasse" → c_180, c_200, c_63_amg …
  const kl = t.match(/^([a-z]{1,3})klasse$/);
  if (kl) list.filter((m) => new RegExp(`^${kl[1]}_\\d`).test(m.key)).forEach((m) => hits.add(m.key));
  return [...hits].slice(0, 60);
}

// ---------- Suche ----------
const pick = (keys, table) => [...new Set(keys.map((k) => table.find((t) => t.key === k)?.ka).filter(Boolean))].join(',');

export function buildUrl(c, { locationId = null, modelKeys = [], keyword = '', page = 1 } = {}) {
  const parts = ['s-autos'];
  if (c.nurPrivat) parts.push('anbieter:privat');
  if (c.preisMin || c.preisMax) parts.push(`preis:${c.preisMin ?? ''}:${c.preisMax ?? ''}`);
  if (page > 1) parts.push(`seite:${page}`);
  if (keyword) parts.push(encodeURIComponent(keyword.toLowerCase()).replace(/%20/g, '-'));
  let tail = `${keyword ? 'k0' : ''}c${CAT}${locationId ? `l${locationId}r${radiusStep(c.radius)}` : ''}`;
  if (c.marke) tail += `+autos.marke_s:${c.marke}`;
  if (modelKeys.length) tail += `+autos.model_s:${modelKeys.join(',')}`;
  if (c.ezMin || c.ezMax) tail += `+autos.ez_i:${c.ezMin ?? ''},${c.ezMax ?? ''}`;
  if (c.kmMax) tail += `+autos.km_i:,${c.kmMax}`;
  if (c.psMin || c.psMax) tail += `+autos.power_i:${c.psMin ?? ''},${c.psMax ?? ''}`;
  const fuel = pick(c.kraftstoff || [], KRAFTSTOFFE);
  if (fuel) tail += `+autos.fuel_s:${fuel}`;
  const gear = pick(c.getriebe || [], GETRIEBE);
  if (gear) tail += `+autos.shift_s:${gear}`;
  const body = pick(c.karosserie || [], KAROSSERIEN);
  if (body) tail += `+autos.typ_s:${body}`;
  const bools = [...new Set((c.ausstattung || []).map((k) => AUSSTATTUNG.find((a) => a.key === k)?.ka).filter(Boolean))];
  for (const b of bools) tail += `+autos.${b}:true`;
  parts.push(tail);
  return `${BASE}/${parts.join('/')}`;
}

function adsFrom(html) {
  for (const data of islands(html, 'resultAds')) {
    if (Array.isArray(data.resultAds)) return data.resultAds.map((x) => x.organicAdPreview || x).filter((a) => a && a.id && a.title);
  }
  return null;
}

export function mapAd(a, c = {}, now = new Date()) {
  const attrs = (a.attributes || []).map(clean);
  const title = clean(a.title);
  const description = clean(a.description);
  const power = parsePower(`${title} ${description}`);
  const priceText = clean(a.price);
  // Bei Kleinanzeigen stehen Kraftstoff/Getriebe nicht in der Liste – wenn genau einer gefiltert ist, steht er fest
  const fuel = c.kraftstoff?.length === 1 ? c.kraftstoff[0] : (/\b(diesel|tdi|cdi|hdi|dci|crdi)\b/i.test(title) ? 'diesel' : null);
  const gear = c.getriebe?.length === 1 ? c.getriebe[0] : (/\b(automatik|dsg|tiptronic|s-tronic|steptronic)\b/i.test(title) ? 'automatik' : null);
  const isPrivate = a.posterType === 'PRIVATE';
  return {
    id: `kleinanzeigen:${a.id}`,
    source: id,
    title,
    version: '',
    subtitle: '',
    description,
    url: a.seoLink ? new URL(a.seoLink, BASE).href : `${BASE}/s-anzeige/${a.id}`,
    price: parseNumber(priceText),
    priceText,
    make: '',
    model: '',
    firstReg: parseMonth(attrs.find((x) => /^EZ\b/.test(x))),
    mileage: parseNumber(attrs.find((x) => /km$/.test(x))),
    kw: power.kw,
    ps: power.ps,
    fuel,
    gear,
    consumption: '',
    co2: '',
    ccm: null,
    zip: /^\d{5}$/.test(a.locationName || '') ? a.locationName : '',
    city: clean(a.parentLocationName || (/^\d{5}$/.test(a.locationName || '') ? '' : a.locationName)),
    street: '',
    distance: a.preciseDistance && a.distanceInKilometers ? a.distanceInKilometers : null,
    lat: null,
    lon: null,
    image: a.imageList?.[0]?.xLargeUrl || a.imageList?.[0]?.adTableThumbnailLargeUrl || null,
    imageCount: (a.imageList || []).length,
    published: parseGermanDate(a.sortingDate, now),
    publishedText: a.sortingDate || '',
    private: isPrivate,
    provider: isPrivate ? 'Privat' : clean(a.company?.name || a.storeLink?.displayText || 'Händler'),
    phone: '',
    priceRating: null,
    condition: '',
    tags: [a.topAd && 'TOP', /\bVB\b/.test(priceText) && 'VB'].filter(Boolean),
  };
}

export function parse(html, c, now = new Date()) {
  const ads = adsFrom(html);
  if (!ads && /Es wurden leider keine Ergebnisse/.test(html)) return { listings: [], total: 0 };
  if (!ads) throw new Error('Kleinanzeigen: Trefferliste nicht gefunden (Seite geändert?)');
  // "1 - 25 von 8.217 VW Golf Gebrauchtwagen in Deutschland"
  const summary = html.match(/srp-breadcrumb-summary[^>]*>[^<]*?von\s+([\d.]+)/);
  const listings = ads.map((a) => mapAd(a, c, now));
  return { listings, total: parseNumber(summary?.[1]) ?? listings.length };
}

export function matchesModel(l, modell) {
  return containsModel(l.title, modell);
}

export async function search(c, geo, { fetch = globalThis.fetch, signal } = {}) {
  let locationId = null;
  if (c.ort) {
    const query = /^\d{5}$/.test(c.ort) ? c.ort : c.ort.split(',')[0];
    const loc = await findLocation(query, { fetch, signal })
      || (geo?.city && geo.city !== query ? await findLocation(geo.city, { fetch, signal }) : null);
    if (!loc) throw new Error(`Ort „${c.ort}“ ist bei Kleinanzeigen unbekannt`);
    locationId = loc.id;
  }
  // Modell: passende Kleinanzeigen-Modelle suchen, sonst als Suchbegriff
  let modelKeys = [];
  let keyword = '';
  if (c.modell) {
    if (c.marke) modelKeys = resolveModel(c.modell, await models(c.marke, { fetch, signal }).catch(() => []));
    if (!modelKeys.length) keyword = c.modell;
  }
  // Ausstattung ohne eigenen Filter: als weiteres Suchwort (Kleinanzeigen verlangt dann alle Wörter)
  const words = (c.ausstattung || []).map((k) => AUSSTATTUNG.find((a) => a.key === k)).filter((a) => a && !a.ka && a.kw).map((a) => a.kw);
  const opts = { locationId, modelKeys, keyword: [keyword, ...words].filter(Boolean).join(' ') };
  const all = [];
  const seen = new Set();
  let total = 0;
  for (let page = 1; page <= c.seiten; page++) {
    const res = await fetch(buildUrl(c, { ...opts, page }), { headers: HEADERS, signal });
    if (!res.ok) throw new Error(`Kleinanzeigen antwortet mit HTTP ${res.status}`);
    const r = parse(await res.text(), c);
    total = r.total;
    const fresh = r.listings.filter((l) => !seen.has(l.id));
    fresh.forEach((l) => seen.add(l.id));
    all.push(...fresh);
    if (!fresh.length || all.length >= total) break;
  }
  // Suchbegriff findet auch Beschreibungen ("… kein Golf") → im Titel nachprüfen
  const listings = keyword ? all.filter((l) => matchesModel(l, keyword)) : all;
  return { listings, total, url: buildUrl(c, opts) };
}

// ---------- Detailseite (für den Vergleich) ----------

export function parseDetails(html) {
  const facts = {};
  const re = /<li class="addetailslist--detail">\s*([^<]+?)\s*<span class="addetailslist--detail--value"[^>]*>([\s\S]*?)<\/span>/g;
  let m;
  while ((m = re.exec(html))) facts[clean(decodeEntities(m[1]))] = clean(decodeEntities(m[2].replace(/<[^>]+>/g, ' ')));
  if (!Object.keys(facts).length && !html.includes('viewad-description')) throw new Error('Kleinanzeigen: Details nicht gefunden');
  const tags = [...html.matchAll(/class="checktag">\s*([^<]+?)\s*</g)].map((x) => clean(decodeEntities(x[1])));
  const desc = html.match(/id="viewad-description-text"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '';
  const power = parsePower(facts.Leistung);
  const date = html.match(/id="viewad-extra-info"[\s\S]*?<span>(\d{2}\.\d{2}\.\d{4})<\/span>/)?.[1];
  const locality = clean(decodeEntities(html.match(/id="viewad-locality"[^>]*>([^<]*)</)?.[1] || ''));
  const street = clean(decodeEntities(html.match(/id="street-address"[^>]*>([^<]*)</)?.[1] || '')).replace(/,$/, '');
  const zustand = facts.Fahrzeugzustand || '';
  return {
    make: facts.Marke || undefined,
    model: facts.Modell ? facts.Modell.replace(/^Weitere\s+/, '') : undefined,
    firstReg: parseMonth(facts.Erstzulassung) || undefined,
    mileage: parseNumber(facts.Kilometerstand) ?? undefined,
    kw: power.kw ?? undefined,
    ps: power.ps ?? undefined,
    fuel: fuelKey(facts.Kraftstoffart) || undefined,
    gear: gearKey(facts.Getriebe) || undefined,
    body: facts.Fahrzeugtyp || '',
    color: facts['Außenfarbe'] || '',
    doors: facts['Anzahl Türen'] || null,
    seats: facts['Anzahl Sitzplätze'] || null,
    hu: parseMonth(facts['HU bis']),
    emissionClass: facts.Schadstoffklasse || '',
    ccm: parseNumber(facts.Hubraum) ?? undefined,
    owners: parseNumber(facts['Anzahl der Fahrzeughalter']),
    accidentFree: /unbeschädigt/i.test(zustand) ? true : /beschädigt|unfall/i.test(zustand) ? false : null,
    serviceBook: tags.includes('Scheckheftgepflegt') ? true : null,
    nonSmoker: tags.includes('Nichtraucher-Fahrzeug') ? true : null,
    equipment: tags.filter((t) => !['Scheckheftgepflegt', 'Nichtraucher-Fahrzeug'].includes(t)),
    description: decodeEntities(desc.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n /g, '\n').trim().slice(0, 5000),
    published: date ? parseGermanDate(date) : undefined,
    zip: locality.match(/^\d{5}/)?.[0] || undefined,
    city: locality.replace(/^\d{5}\s*/, '') || undefined,
    street: street || undefined,
  };
}

export async function details(url, { fetch = globalThis.fetch, signal } = {}) {
  if (!url.startsWith(`${BASE}/s-anzeige/`)) throw new Error('Keine Kleinanzeigen-Anzeige');
  const res = await fetch(url, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(res.status === 404 ? 'Anzeige nicht mehr online' : `Kleinanzeigen antwortet mit HTTP ${res.status}`);
  return parseDetails(await res.text());
}
