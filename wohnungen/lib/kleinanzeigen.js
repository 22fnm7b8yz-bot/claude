// Kleinanzeigen – liest die Trefferliste der Webseite. Die Seite enthält die Anzeigen
// als eingebettete Daten (astro-island "props"); falls sich das ändert, werden
// stattdessen die sichtbaren Anzeigen-Karten ausgewertet.
import { parseNumber, parseGermanDate, clean, decodeEntities, etagenOf } from './common.js';

export const id = 'kleinanzeigen';
export const name = 'Kleinanzeigen';

const BASE = 'https://www.kleinanzeigen.de';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const CATEGORIES = {
  'wohnung-miete': { slug: 's-wohnung-mieten', cat: 203, attr: 'wohnung_mieten' },
  'wohnung-kauf': { slug: 's-wohnung-kaufen', cat: 196, attr: 'wohnung_kaufen' },
  'haus-miete': { slug: 's-haus-mieten', cat: 205, attr: 'haus_mieten' },
  'haus-kauf': { slug: 's-haus-kaufen', cat: 208, attr: 'haus_kaufen' },
};
const RADII = [5, 10, 20, 30, 50, 100, 150, 200];

export const category = (c) => CATEGORIES[`${c.objekt}-${c.angebot}`];
export const radiusStep = (km) => RADII.find((r) => r >= km) ?? 200;

/** Ort-ID von Kleinanzeigen aus der Antwort der Orts-Vorschläge ("_6411": "München - Bayern") */
export function pickLocation(json) {
  const entry = Object.entries(json || {}).find(([k]) => k !== '_0' && /^_\d+$/.test(k));
  return entry ? { id: +entry[0].slice(1), name: entry[1] } : null;
}

export async function findLocation(query, { fetch = globalThis.fetch, signal } = {}) {
  const res = await fetch(`${BASE}/s-ort-empfehlungen.json?query=${encodeURIComponent(query)}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal,
  });
  if (!res.ok) throw new Error(`Kleinanzeigen-Ortssuche: HTTP ${res.status}`);
  return pickLocation(await res.json());
}

const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function buildUrl(c, locationId, page = 1) {
  const k = category(c);
  const parts = [k.slug, 'x'];
  if (c.preisMin || c.preisMax) parts.push(`preis:${c.preisMin ?? ''}:${c.preisMax ?? ''}`);
  if (page > 1) parts.push(`seite:${page}`);
  let tail = `c${k.cat}l${locationId}r${radiusStep(c.radius)}`;
  if (c.flaecheMin || c.flaecheMax) tail += `+${k.attr}.qm_d:${c.flaecheMin ? fmt(c.flaecheMin) : ''},${c.flaecheMax ? fmt(c.flaecheMax) : ''}`;
  if (c.zimmerMin || c.zimmerMax) tail += `+${k.attr}.zimmer_d:${c.zimmerMin ? fmt(c.zimmerMin) : ''},${c.zimmerMax ? fmt(c.zimmerMax) : ''}`;
  const typen = etagenOf(c).map((e) => e.ka).join(',');
  if (typen) tail += `+${k.attr}.wohnungstyp_s:${typen}`;
  parts.push(tail);
  return `${BASE}/${parts.join('/')}`;
}

// Eingebettete Daten: Werte sind als [typ, wert] verpackt (0 = Wert, 1 = Liste)
function unwrap(v) {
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

function fromEmbedded(html) {
  const re = /props="([^"]*resultAds[^"]*)"/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      const data = unwrap(JSON.parse(decodeEntities(m[1])));
      if (!Array.isArray(data.resultAds)) continue;
      return data.resultAds.map((x) => x.organicAdPreview || x).filter((a) => a && a.id && a.title);
    } catch { /* nächstes Element versuchen */ }
  }
  return null;
}

function fromEmbeddedAd(a) {
  const attrs = (a.attributes || []).map(clean);
  return {
    rawId: String(a.id),
    title: clean(a.title),
    description: clean(a.description),
    href: a.seoLink,
    priceText: clean(a.price),
    area: parseNumber(attrs.find((x) => /m²/.test(x))),
    rooms: parseNumber(attrs.find((x) => /zi/i.test(x))),
    address: clean(`${a.locationName || ''} ${a.parentLocationName || ''}`),
    image: a.imageList?.[0]?.xLargeUrl || a.imageList?.[0]?.adTableThumbnailLargeUrl || null,
    dateText: a.sortingDate || '',
    private: a.posterType === 'PRIVATE',
    provider: a.posterType === 'PRIVATE' ? 'Privat' : clean(a.company?.name || a.storeLink?.displayText || ''),
    top: !!a.topAd,
  };
}

// Fallback: sichtbare Karten <article data-adid=…>
function fromCards(html) {
  const chunks = html.split(/<article\b[^>]*data-adid="/).slice(1);
  return chunks.map((chunk) => {
    const end = chunk.indexOf('</article>');
    const body = end >= 0 ? chunk.slice(0, end) : chunk;
    const text = (re) => clean(decodeEntities((body.match(re)?.[1] || '').replace(/<[^>]+>/g, ' ')));
    const facts = text(/<p[^>]*>([^<]*m²[^<]*)<\/p>/);
    return {
      rawId: body.match(/^(\d+)/)?.[1],
      title: text(/<h2[^>]*>([\s\S]*?)<\/h2>/) || text(/<h3[^>]*>([\s\S]*?)<\/h3>/),
      description: text(/<\/h[23]>\s*<p[^>]*>([\s\S]*?)<\/p>/),
      href: body.match(/data-href="([^"]+)"/)?.[1],
      priceText: text(/<p[^>]*>([^<]*€[^<]*)<\/p>/) || text(/<p[^>]*>(\s*VB\s*)<\/p>/),
      area: parseNumber(facts.split('·')[0]),
      rooms: parseNumber(facts.split('·')[1]),
      address: text(/<span[^>]*>(\d{5}[^<]*)<\/span>/),
      image: body.match(/<img[^>]+src="(https:\/\/img\.kleinanzeigen[^"]+)"/)?.[1] || null,
      dateText: text(/((?:Heute|Gestern), \d\d:\d\d|\d\d\.\d\d\.\d{4})/),
      private: /Von Privat/.test(body),
      provider: /Von Privat/.test(body) ? 'Privat' : '',
      top: />TOP</.test(body),
    };
  }).filter((a) => a.rawId && a.title);
}

export function parse(html, c, now = new Date()) {
  const ads = (fromEmbedded(html) || []).map(fromEmbeddedAd);
  const raw = ads.length ? ads : fromCards(html);
  const listings = raw.map((a) => ({
    id: `kleinanzeigen:${a.rawId}`,
    source: id,
    title: a.title,
    description: a.description,
    url: a.href ? new URL(a.href, BASE).href : `${BASE}/s-anzeige/${a.rawId}`,
    price: parseNumber(a.priceText),
    priceText: a.priceText,
    area: a.area,
    rooms: a.rooms,
    address: a.address,
    lat: null,
    lon: null,
    image: a.image,
    published: parseGermanDate(a.dateText, now),
    publishedText: a.dateText,
    private: a.private,
    provider: a.provider,
    tags: [a.top && 'TOP', /\bVB\b/.test(a.priceText) && 'VB'].filter(Boolean),
    angebot: c?.angebot,
    objekt: c?.objekt,
  }));
  // "1 - 25 von 1.151 Ergebnissen in …" bzw. "1 - 25 von 5.377 Mietwohnungen in 10115 Mitte …"
  const summary = html.match(/srp-breadcrumb-summary[^>]*>[^<]*?von\s+([\d.]+)/) || html.match(/von\s+([\d.]+)\s+Ergebnissen/);
  const total = parseNumber(summary?.[1]) ?? listings.length;
  return { listings, total };
}

export async function search(c, geo, { fetch = globalThis.fetch, signal } = {}) {
  // PLZ eingegeben → PLZ suchen, sonst den Ortsnamen (bei Stadtteilen: die Stadt)
  const query = /^\d{5}$/.test(c.ort) ? c.ort : c.ort.split(',')[0];
  const loc = await findLocation(query, { fetch, signal })
    || (geo?.city && geo.city !== query ? await findLocation(geo.city, { fetch, signal }) : null);
  if (!loc) throw new Error(`Ort „${c.ort}“ ist bei Kleinanzeigen unbekannt`);
  const all = [];
  const seen = new Set();
  let total = 0;
  for (let page = 1; page <= c.seiten; page++) {
    const res = await fetch(buildUrl(c, loc.id, page), { headers: { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9' }, signal });
    if (!res.ok) throw new Error(`Kleinanzeigen antwortet mit HTTP ${res.status}`);
    const r = parse(await res.text(), c);
    total = r.total;
    const fresh = r.listings.filter((l) => !seen.has(l.id));
    fresh.forEach((l) => seen.add(l.id));
    all.push(...fresh);
    if (!fresh.length || all.length >= total) break;
  }
  return { listings: all, total, url: buildUrl(c, loc.id, 1), location: loc.name };
}
