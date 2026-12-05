// Ort oder PLZ in Koordinaten umwandeln (OpenStreetMap Nominatim).
// Nominatim erlaubt höchstens eine Anfrage pro Sekunde – deshalb wird jedes Ergebnis gemerkt.

const cache = new Map();

export function parseNominatim(json) {
  const r = Array.isArray(json) ? json[0] : null;
  if (!r) return null;
  const a = r.address || {};
  return {
    lat: +r.lat,
    lon: +r.lon,
    city: a.city || a.town || a.village || a.municipality || a.county || r.name || '',
    plz: a.postcode && /^\d{5}$/.test(a.postcode) ? a.postcode : '',
    label: r.display_name || '',
  };
}

export async function geocode(query, { fetch = globalThis.fetch, signal } = {}) {
  const key = query.trim().toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const p = new URLSearchParams({ q: query, countrycodes: 'de', format: 'jsonv2', limit: '1', addressdetails: '1' });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${p}`, {
    headers: { 'User-Agent': 'Wohnungssuche-App/1.0 (private Nutzung)', 'Accept-Language': 'de' },
    signal,
  });
  if (!res.ok) throw new Error(`Ortssuche fehlgeschlagen (HTTP ${res.status})`);
  const geo = parseNominatim(await res.json());
  // Bei einer reinen PLZ-Suche die PLZ behalten, auch wenn Nominatim sie nicht zurückgibt
  if (geo && !geo.plz && /^\d{5}$/.test(query.trim())) geo.plz = query.trim();
  if (geo) cache.set(key, geo);
  return geo;
}
