// AutoScout24 – liest die Trefferliste der Webseite. Die Seite ist mit Next.js gebaut und enthält
// alle Anzeigen als JSON im <script id="__NEXT_DATA__">. Detailseiten genauso (für den Vergleich).
import { parseNumber, parseMonth, parsePower, fuelKey, gearKey, clean, decodeEntities, containsModel, KRAFTSTOFFE, GETRIEBE, KAROSSERIEN, AUSSTATTUNG } from './common.js';

export const id = 'autoscout';
export const name = 'AutoScout24';

const BASE = 'https://www.autoscout24.de';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9', Accept: 'text/html,application/xhtml+xml' };

/** Marke als Pfad bei AutoScout24 ("mercedes_benz" → "mercedes-benz") */
export const makeSlug = (marke) => (marke ? marke.replace(/_/g, '-') : '');

/** Modell als Pfad ("C-Klasse" → "c-klasse", "Model 3" → "model-3", "Škoda"-Umlaute weg) */
export function modelSlug(modell) {
  return String(modell || '').toLowerCase().trim()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '');
}

const codes = (keys, table) => [...new Set(keys.flatMap((k) => (table.find((t) => t.key === k)?.as || '').split(',')).filter(Boolean))].join(',');

/** Pfade, unter denen AutoScout24 ein Modell kennen könnte ("GLC-Klasse" → glc-klasse, glc; "ML-Klasse" → m-klasse) */
export function modelSlugs(modell) {
  const s = modelSlug(modell);
  const out = [s];
  const kl = s.match(/^([a-z]+)-klasse$/);
  if (kl) out.push(kl[1], kl[1] === 'ml' ? 'm-klasse' : `${kl[1]}-class`);
  return [...new Set(out)].filter(Boolean);
}

export function buildUrl(c, { page = 1, geo = null, withModel = true, slug = null } = {}) {
  const path = ['lst', makeSlug(c.marke), c.marke && withModel ? slug || modelSlug(c.modell) : ''].filter(Boolean).join('/');
  const p = new URLSearchParams({ atype: 'C', cy: 'D', damaged_listing: 'exclude', sort: 'age', desc: '1' });
  if (c.ort) {
    // Online-Kauf mit Lieferung (Standort "Helgoland", 700 km weg) passt nicht zu einer Umkreissuche
    p.set('ocs_listing', 'exclude');
    if (geo?.lat != null) { p.set('lat', String(geo.lat)); p.set('lon', String(geo.lon)); }
    else p.set('zip', c.ort);
    p.set('zipr', String(c.radius));
  }
  if (c.preisMin) p.set('pricefrom', String(c.preisMin));
  if (c.preisMax) p.set('priceto', String(c.preisMax));
  if (c.ezMin) p.set('fregfrom', String(c.ezMin));
  if (c.ezMax) p.set('fregto', String(c.ezMax));
  if (c.kmMax) p.set('kmto', String(c.kmMax));
  // Leistung erwartet AutoScout24 in kW
  if (c.psMin || c.psMax) {
    p.set('powertype', 'kw');
    if (c.psMin) p.set('powerfrom', String(Math.floor(c.psMin / 1.35962)));
    if (c.psMax) p.set('powerto', String(Math.ceil(c.psMax / 1.35962)));
  }
  const fuel = codes(c.kraftstoff || [], KRAFTSTOFFE);
  if (fuel) p.set('fuel', fuel);
  const gear = codes(c.getriebe || [], GETRIEBE);
  if (gear) p.set('gear', gear);
  const body = codes(c.karosserie || [], KAROSSERIEN);
  if (body) p.set('body', body);
  const eq = [...new Set((c.ausstattung || []).map((k) => AUSSTATTUNG.find((a) => a.key === k)?.as).filter(Boolean))];
  if (eq.length) p.set('eq', eq.join(','));
  if (c.nurPrivat) p.set('custtype', 'P');
  if (page > 1) p.set('page', String(page));
  return `${BASE}/${path}?${p}`;
}

/** JSON aus <script id="__NEXT_DATA__"> */
export function nextData(html) {
  const m = String(html).match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

const PRICE_LABELS = ['top-price', 'good-price', 'fair-price', 'increased-price', 'high-price'];
// "- (l/100 km)" heißt: keine Angabe
const detail = (l, icon, nameKey) => {
  const v = (l.vehicleDetails || []).find((d) => d.iconName === icon || (nameKey && d.name === nameKey))?.data || '';
  return /^\s*-/.test(v) ? '' : v;
};

export function mapListing(l) {
  const v = l.vehicle || {};
  const t = l.tracking || {};
  const loc = l.location || {};
  const seller = l.seller || {};
  const power = parsePower(detail(l, 'speedometer'));
  const firstReg = t.firstRegistration && t.firstRegistration !== 'new' ? parseMonth(t.firstRegistration) : parseMonth(detail(l, 'calendar'));
  const mileage = /^\d+$/.test(t.mileage || '') ? +t.mileage : parseNumber(v.mileageInKm);
  const isPrivate = seller.type === 'Private';
  const image = (l.images || [])[0] || null;
  return {
    id: `autoscout:${l.id}`,
    source: id,
    title: clean(`${v.make || ''} ${v.model || ''}`) || clean(l.title),
    version: clean(v.modelVersionInput || v.modelVersionCustom || ''),
    subtitle: clean(v.subtitle || ''),
    url: new URL(l.url, BASE).href,
    price: l.price?.priceRaw ?? parseNumber(l.price?.priceFormatted),
    priceText: clean(l.price?.priceFormatted || ''),
    make: v.make || '',
    model: v.model || '',
    firstReg,
    mileage,
    kw: power.kw,
    ps: power.ps,
    fuel: fuelKey(v.fuel),
    gear: gearKey(v.transmission),
    consumption: detail(l, 'water_drop', 'fuelConsumptionExtended'),
    co2: detail(l, 'leaf', 'co2Emission'),
    ccm: parseNumber(v.engineDisplacementInCCM),
    zip: l.isOcs ? '' : loc.zip || '',
    city: l.isOcs ? 'Lieferung' : loc.city || '',
    street: l.isOcs ? '' : loc.street || '',
    distance: l.isOcs ? null : loc.distanceToSearchLocationInKm ?? null,
    lat: null,
    lon: null,
    image: image ? image.replace(/\/250x188\.webp$/, '/480x360.webp') : null,
    imageCount: (l.images || []).length,
    published: null,
    publishedText: '',
    private: isPrivate,
    provider: isPrivate ? 'Privat' : clean(seller.companyName || seller.contactName || 'Händler'),
    phone: seller.phones?.[0]?.formattedNumber || '',
    priceRating: PRICE_LABELS.includes(t.priceLabel) ? t.priceLabel : null,
    condition: { N: 'Neu', U: 'Gebraucht', D: 'Vorführwagen', J: 'Jahreswagen', S: 'Tageszulassung', O: 'Oldtimer' }[v.offerType] || '',
    tags: [
      { N: 'Neuwagen', D: 'Vorführwagen', J: 'Jahreswagen', S: 'Tageszulassung' }[v.offerType],
      l.superDeal?.isEligible && 'Super-Deal',
      l.isOcs && 'Online-Kauf mit Lieferung',
      v.isCurrentlyDamaged && 'beschädigt',
    ].filter(Boolean),
  };
}

export function parse(html) {
  const data = nextData(html);
  const pp = data?.props?.pageProps;
  if (!pp || !Array.isArray(pp.listings)) throw new Error('AutoScout24: Trefferliste nicht gefunden (Seite geändert?)');
  // Werbe-Plätze (z. B. "TopSpot") überspringen, nur echte Anzeigen
  // dieselbe Anzeige steht manchmal mehrfach auf der Seite (hervorgehobene Plätze)
  const ids = new Set();
  const listings = pp.listings
    .filter((l) => l && l.id && l.url && l.vehicle && !ids.has(l.id) && ids.add(l.id))
    .map(mapListing);
  return { listings, total: +pp.numberOfResults || listings.length, pages: +pp.numberOfPages || 1 };
}

/** Wenn das Modell nicht als Pfad bekannt ist: selbst im Titel/Modell suchen */
export function matchesModel(l, modell) {
  return containsModel(`${l.model} ${l.title} ${l.version}`, modell);
}

async function fetchPage(url, { fetch, signal }) {
  const res = await fetch(url, { headers: HEADERS, signal, redirect: 'follow' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`AutoScout24 antwortet mit HTTP ${res.status}`);
  return parse(await res.text());
}

export async function search(c, geo, { fetch = globalThis.fetch, signal } = {}) {
  // AutoScout24 hat keine Freitextsuche: ein Modell ohne Marke lässt sich nicht sinnvoll suchen
  if (c.modell && !c.marke) throw Object.assign(new Error('sucht Modelle nur zusammen mit einer Marke'), { skip: true });
  let withModel = !!(c.marke && c.modell);
  let slug = null;
  let first = null;
  for (const s of withModel ? modelSlugs(c.modell) : [null]) {
    first = await fetchPage(buildUrl(c, { geo, withModel, slug: s }), { fetch, signal });
    if (first) { slug = s; break; }
  }
  if (!first && withModel) {
    // Modellname unbekannt → nur nach Marke suchen und selbst filtern
    withModel = false;
    first = await fetchPage(buildUrl(c, { geo, withModel }), { fetch, signal });
  }
  if (!first) throw new Error('AutoScout24: Marke nicht gefunden');
  const all = [...first.listings];
  const seen = new Set(all.map((l) => l.id));
  const pages = Math.min(c.seiten, first.pages, 20);
  for (let page = 2; page <= pages; page++) {
    const r = await fetchPage(buildUrl(c, { geo, withModel, slug, page }), { fetch, signal });
    const fresh = (r?.listings || []).filter((l) => !seen.has(l.id));
    fresh.forEach((l) => seen.add(l.id));
    all.push(...fresh);
    if (!fresh.length) break;
  }
  // Ohne Marke oder ohne bekanntes Modell: Modelltext selbst prüfen
  const needsCheck = c.modell && !withModel;
  const listings = needsCheck ? all.filter((l) => matchesModel(l, c.modell)) : all;
  return { listings, total: needsCheck ? listings.length : first.total, url: buildUrl(c, { geo, withModel, slug }) };
}

// ---------- Detailseite (für den Vergleich) ----------

const yesNo = (v) => (v === true ? true : v === false ? false : null);

export function parseDetails(html) {
  const d = nextData(html)?.props?.pageProps?.listingDetails;
  if (!d) throw new Error('AutoScout24: Details nicht gefunden');
  const v = d.vehicle || {};
  const equipment = Object.values(v.equipment || {}).flat().map((e) => clean(e?.id)).filter(Boolean);
  const desc = decodeEntities(String(d.description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '));
  return {
    body: v.bodyType || '',
    color: v.bodyColorOriginal || v.bodyColor || '',
    doors: v.numberOfDoors ?? null,
    seats: v.numberOfSeats ?? null,
    drive: v.driveTrain || '',
    gears: v.gears ?? null,
    owners: v.noOfPreviousOwners ?? null,
    hu: v.newInspection ? 'neu' : parseMonth(v.nextVehicleSafetyInspection),
    serviceBook: yesNo(v.hasFullServiceHistory),
    nonSmoker: yesNo(v.nonSmoking),
    accidentFree: v.hadAccident === false ? true : v.hadAccident === true ? false : null,
    emissionClass: v.environmentEuDirective?.formatted || '',
    consumption: v.fuelConsumptionCombined?.raw ? v.fuelConsumptionCombined.formatted : undefined,
    co2: v.co2emissionInGramPerKmWithFallback?.raw ? v.co2emissionInGramPerKmWithFallback.formatted : undefined,
    equipment,
    description: desc.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 5000),
    published: d.createdTimestampWithOffset || null,
    lat: d.location?.latitude ?? null,
    lon: d.location?.longitude ?? null,
    street: d.location?.street || undefined,
    priceMedian: d.prices?.public?.median ?? null,
    images: (d.images || []).slice(0, 12),
  };
}

export async function details(url, { fetch = globalThis.fetch, signal } = {}) {
  if (url.startsWith(`${BASE}/smyle/`)) throw new Error('bei Online-Kauf-Angeboten nur in der Anzeige');
  if (!url.startsWith(`${BASE}/angebote/`)) throw new Error('Keine AutoScout24-Anzeige');
  const res = await fetch(url, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(res.status === 404 ? 'Anzeige nicht mehr online' : `AutoScout24 antwortet mit HTTP ${res.status}`);
  return parseDetails(await res.text());
}
