// ImmoScout24 – über die Such-Schnittstelle, die auch die ImmoScout24-App nutzt.
// Liefert JSON mit Titel, Preis, Fläche, Zimmern, Adresse, Bild und Koordinaten.
import { parseNumber, parseGermanDate, clean, etagenOf } from './common.js';

export const id = 'immoscout';
export const name = 'ImmoScout24';

const API = 'https://api.mobile.immobilienscout24.de/search/list';
const HEADERS = {
  'User-Agent': 'ImmoScout_27.12_26.2_._',
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

export function realEstateType(c) {
  return `${c.objekt === 'haus' ? 'house' : 'apartment'}${c.angebot === 'kauf' ? 'buy' : 'rent'}`;
}

const range = (min, max) => (min || max ? `${min ?? ''}-${max ?? ''}` : null);

/** URL der Suchanfrage für eine Seite (Umkreissuche um die Koordinaten des Orts) */
export function buildUrl(c, geo, page = 1) {
  const p = new URLSearchParams({
    searchType: 'radius',
    realestatetype: realEstateType(c),
    geocoordinates: `${geo.lat.toFixed(5)};${geo.lon.toFixed(5)};${c.radius}`,
    sorting: '-firstactivation',
    pagenumber: String(page),
    pagesize: '50',
  });
  const filters = {
    price: range(c.preisMin, c.preisMax),
    livingspace: range(c.flaecheMin, c.flaecheMax),
    numberofrooms: range(c.zimmerMin, c.zimmerMax),
  };
  for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v);
  const typen = etagenOf(c).map((e) => e.is24).join(',');
  if (typen) p.set('apartmenttypes', typen);
  return `${API}?${p}`;
}

/** Link zur gleichen Suche auf der Webseite (zum Weitersuchen im Portal) */
export function webSearchUrl(c, geo) {
  const typ = `${c.objekt === 'haus' ? 'haus' : 'wohnung'}-${c.angebot === 'kauf' ? 'kaufen' : 'mieten'}`;
  const p = new URLSearchParams({ geocoordinates: `${geo.lat.toFixed(5)};${geo.lon.toFixed(5)};${c.radius}.0`, sorting: '2' });
  if (c.preisMin || c.preisMax) p.set('price', range(c.preisMin, c.preisMax));
  if (c.flaecheMin || c.flaecheMax) p.set('livingspace', range(c.flaecheMin, c.flaecheMax));
  if (c.zimmerMin || c.zimmerMax) p.set('numberofrooms', range(c.zimmerMin, c.zimmerMax));
  const typen = etagenOf(c).map((e) => e.is24).join(',');
  if (typen) p.set('apartmenttypes', typen);
  return `https://www.immobilienscout24.de/Suche/radius/${typ}?${p}`;
}

/** Antwort der Schnittstelle in einheitliche Treffer umwandeln */
export function parse(json, c, now = new Date()) {
  const items = (json?.resultListItems || []).filter((x) => x.type === 'EXPOSE_RESULT' && x.item?.id);
  const listings = items.map(({ item }) => {
    let price = null, area = null, rooms = null, priceText = '';
    for (const a of item.attributes || []) {
      const v = clean(a.value);
      if (/m²/.test(v) && area == null) area = parseNumber(v);
      else if (/zi/i.test(v) && rooms == null) rooms = parseNumber(v);
      else if (/€/.test(v) && price == null) { price = parseNumber(v); priceText = v; }
    }
    const pic = item.titlePicture?.full || item.pictures?.[0]?.urlScaleAndCrop?.replace('%WIDTH%x%HEIGHT%', '640x480');
    return {
      id: `immoscout:${item.id}`,
      source: id,
      title: clean(item.title),
      url: `https://www.immobilienscout24.de/expose/${item.id}`,
      price,
      priceText,
      area,
      rooms,
      address: clean(item.address?.line),
      lat: item.address?.lat ?? null,
      lon: item.address?.lon ?? null,
      image: pic || null,
      published: parseGermanDate(item.published, now),
      publishedText: item.published || '',
      private: !!item.isPrivate,
      provider: item.isPrivate ? 'Privat' : '',
      tags: [item.isNewObject && 'Neubau', item.isProject && 'Projekt', item.energyEfficiencyClass && `Energie ${item.energyEfficiencyClass}`].filter(Boolean),
      angebot: c?.angebot,
      objekt: c?.objekt,
    };
  });
  return { listings, total: json?.totalResults ?? listings.length, pages: json?.numberOfPages ?? 1 };
}

export async function search(c, geo, { fetch = globalThis.fetch, signal } = {}) {
  const all = [];
  let total = 0;
  for (let page = 1; page <= c.seiten; page++) {
    const res = await fetch(buildUrl(c, geo, page), {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ supportedResultListTypes: [], userData: {} }),
      signal,
    });
    if (!res.ok) throw new Error(`ImmoScout24 antwortet mit HTTP ${res.status}`);
    const r = parse(await res.json(), c);
    all.push(...r.listings);
    total = r.total;
    if (page >= r.pages || !r.listings.length) break;
  }
  return { listings: all, total, url: webSearchUrl(c, geo) };
}
