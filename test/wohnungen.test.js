import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNumber, parseGermanDate, applyFilters, sortListings, mergeDuplicates, pricePerSqm, readCriteria,
} from '../wohnungen/lib/common.js';
import * as immoscout from '../wohnungen/lib/immoscout.js';
import * as kleinanzeigen from '../wohnungen/lib/kleinanzeigen.js';
import { parseNominatim } from '../wohnungen/lib/geo.js';
import { runSearch } from '../wohnungen/server.js';

const NOW = new Date('2026-12-05T12:00:00');
const crit = (o = {}) => readCriteria((k) => ({ ort: 'Leipzig', ...o })[k]);

// ---------- Hilfsfunktionen ----------
test('parseNumber liest deutsche Zahlen', () => {
  assert.equal(parseNumber('1.827 €'), 1827);
  assert.equal(parseNumber('1.250.000 €'), 1250000);
  assert.equal(parseNumber('67,66 m²'), 67.66);
  assert.equal(parseNumber('6,5 Zi.'), 6.5);
  assert.equal(parseNumber('1.500 € VB'), 1500);
  assert.equal(parseNumber(' VB'), null);
  assert.equal(parseNumber(null), null);
  assert.equal(parseNumber('3.5'), 3.5);
});

test('parseGermanDate versteht beide Portale', () => {
  assert.equal(new Date(parseGermanDate('Heute, 10:30', NOW)).getHours(), 10);
  const y = new Date(parseGermanDate('Gestern, 18:30', NOW));
  assert.equal(y.getDate(), 4);
  assert.equal(y.getHours(), 18);
  assert.equal(new Date(parseGermanDate('24.11.2026', NOW)).getMonth(), 10);
  assert.equal(new Date(parseGermanDate('vor 24 Minuten', NOW)).getTime(), NOW.getTime() - 24 * 60e3);
  assert.equal(new Date(parseGermanDate('vor einem Tag', NOW)).getTime(), NOW.getTime() - 864e5);
  assert.equal(new Date(parseGermanDate('vor 2 Monaten', NOW)).getTime(), NOW.getTime() - 2 * 2592e6);
  assert.equal(parseGermanDate('irgendwann', NOW), null);
});

test('readCriteria setzt Grenzen und Standardwerte', () => {
  const c = crit({ radius: '999', preisMax: '1.200', angebot: 'xyz', seiten: '10' });
  assert.equal(c.radius, 200);
  assert.equal(c.preisMax, 1200);
  assert.equal(c.angebot, 'miete');
  assert.equal(c.objekt, 'wohnung');
  assert.equal(c.seiten, 5);
  assert.equal(c.tausch, false);
});

const L = (o) => ({ id: Math.random().toString(), source: 'immoscout', title: 'Wohnung', address: '04109 Leipzig', ...o });

test('applyFilters filtert Preis, Fläche, Zimmer, Wörter und Tauschwohnungen', () => {
  const list = [
    L({ title: 'A Balkon', price: 500, area: 50, rooms: 2 }),
    L({ title: 'B', price: 900, area: 80, rooms: 3 }),
    L({ title: 'C ohne Preis', price: null, area: 60, rooms: 2 }),
    L({ title: 'Tauschwohnung: D', price: 400, area: 70, rooms: 3 }),
    L({ title: 'E möbliert', price: 600, area: 55, rooms: 2, private: true }),
  ];
  const t = (c) => applyFilters(list, c).map((l) => l.title[0]);
  assert.deepEqual(t({ preisMax: 700 }), ['A', 'C', 'E']);
  assert.deepEqual(t({ flaecheMin: 60, tausch: true }), ['B', 'C', 'T']);
  assert.deepEqual(t({ zimmerMin: 3 }), ['B']);
  assert.deepEqual(t({ stichwort: 'balkon' }), ['A']);
  assert.deepEqual(t({ ohne: 'möbliert, preis' }), ['A', 'B']);
  assert.deepEqual(t({ nurPrivat: true }), ['E']);
});

test('sortListings und pricePerSqm', () => {
  const list = [L({ price: 1000, area: 50, published: '2026-12-01' }), L({ price: 600, area: 60, published: '2026-12-04' }), L({ price: null })];
  assert.deepEqual(sortListings(list, 'preis').map((l) => l.price), [600, 1000, null]);
  assert.deepEqual(sortListings(list, 'neu').map((l) => l.price), [600, 1000, null]);
  assert.deepEqual(sortListings(list, 'qmpreis').map(pricePerSqm), [10, 20, null]);
});

test('mergeDuplicates fasst dasselbe Angebot verschiedener Portale zusammen', () => {
  const a = L({ source: 'immoscout', price: 650, area: 71, rooms: 3, url: 'is' });
  const b = L({ source: 'kleinanzeigen', price: 650, area: 71.2, rooms: 3, address: '04109 Leipzig Zentrum', url: 'ka' });
  const c = L({ source: 'kleinanzeigen', price: 650, area: 90, rooms: 3 });
  const out = mergeDuplicates([a, b, c]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].alsoOn, [{ source: 'kleinanzeigen', url: 'ka' }]);
});

// ---------- ImmoScout24 ----------
const IS24_JSON = {
  totalResults: 1171, numberOfPages: 24,
  resultListItems: [
    { type: 'EXPOSE_RESULT', item: {
      id: '171728167', title: 'Obergeschosswohnung mit Balkon 2- Zimmer', isPrivate: false, published: 'vor 2 Stunden',
      titlePicture: { full: 'https://pictures.example/a.jpg' },
      address: { line: 'Musterstraße 1, 04109 Leipzig, Zentrum', lat: 51.34, lon: 12.37 },
      attributes: [{ label: '', value: '903 €' }, { label: '', value: '43 m²' }, { label: '', value: '2 Zi.' }],
      energyEfficiencyClass: 'C',
    } },
    { type: 'EXPOSE_RESULT', item: {
      id: '2', title: 'Privat', isPrivate: true, published: 'vor einem Tag',
      pictures: [{ urlScaleAndCrop: 'https://pictures.example/b/%WIDTH%x%HEIGHT%/x.jpg' }],
      address: { line: '04177 Leipzig' }, attributes: [{ value: '1.250.000 €' }, { value: '120,5 m²' }, { value: '4,5 Zi.' }],
    } },
    { type: 'ADVERTISEMENT', item: {} },
  ],
};

test('ImmoScout24: Antwort wird in Treffer umgewandelt', () => {
  const { listings, total, pages } = immoscout.parse(IS24_JSON, crit(), NOW);
  assert.equal(total, 1171);
  assert.equal(pages, 24);
  assert.equal(listings.length, 2);
  const [a, b] = listings;
  assert.equal(a.id, 'immoscout:171728167');
  assert.equal(a.url, 'https://www.immobilienscout24.de/expose/171728167');
  assert.deepEqual([a.price, a.area, a.rooms], [903, 43, 2]);
  assert.equal(a.lat, 51.34);
  assert.equal(a.image, 'https://pictures.example/a.jpg');
  assert.deepEqual(a.tags, ['Energie C']);
  assert.deepEqual([b.price, b.area, b.rooms, b.private], [1250000, 120.5, 4.5, true]);
  assert.equal(b.image, 'https://pictures.example/b/640x480/x.jpg');
  assert.equal(new Date(b.published).getTime(), NOW.getTime() - 864e5);
});

test('ImmoScout24: Such-URL enthält Typ, Umkreis und Filter', () => {
  const c = crit({ angebot: 'kauf', objekt: 'haus', radius: '20', preisMax: '500000', flaecheMin: '100', zimmerMin: '4' });
  const u = new URL(immoscout.buildUrl(c, { lat: 51.3406321, lon: 12.3747329 }, 2));
  assert.equal(u.searchParams.get('realestatetype'), 'housebuy');
  assert.equal(u.searchParams.get('geocoordinates'), '51.34063;12.37473;20');
  assert.equal(u.searchParams.get('price'), '-500000');
  assert.equal(u.searchParams.get('livingspace'), '100-');
  assert.equal(u.searchParams.get('numberofrooms'), '4-');
  assert.equal(u.searchParams.get('pagenumber'), '2');
  assert.match(immoscout.webSearchUrl(c, { lat: 51.34, lon: 12.37 }), /Suche\/radius\/haus-kaufen\?/);
});

test('Etagentyp: wird gelesen und an beide Portale übergeben, bei Häusern ignoriert', () => {
  const c = crit({ etage: 'dachgeschoss,penthouse,quatsch' });
  assert.deepEqual(c.etage, ['dachgeschoss', 'penthouse']);
  const geo = { lat: 51.34, lon: 12.37 };
  assert.equal(new URL(immoscout.buildUrl(c, geo)).searchParams.get('apartmenttypes'), 'roofstorey,penthouse');
  assert.match(immoscout.webSearchUrl(c, geo), /apartmenttypes=roofstorey%2Cpenthouse/);
  assert.equal(kleinanzeigen.buildUrl(c, 4233),
    'https://www.kleinanzeigen.de/s-wohnung-mieten/x/c203l4233r10+wohnung_mieten.wohnungstyp_s:dachgeschosswohnung,penthouse');
  const haus = crit({ objekt: 'haus', etage: 'dachgeschoss' });
  assert.equal(new URL(immoscout.buildUrl(haus, geo)).searchParams.get('apartmenttypes'), null);
  assert.doesNotMatch(kleinanzeigen.buildUrl(haus, 4233), /wohnungstyp/);
  assert.deepEqual(crit().etage, []);
});

// ---------- Kleinanzeigen ----------
const wrap = (v) => {
  if (Array.isArray(v)) return [1, v.map(wrap)];
  if (v && typeof v === 'object') return [0, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrap(x)]))];
  return [0, v];
};
const KA_ADS = [
  { organicAdPreview: { id: 3414017327, title: 'Helle 2-Zimmer-Wohnung mit Balkon', description: 'Schöne Wohnung …', seoLink: '/s-anzeige/helle-2-zimmer/3414017327-203-3498',
    price: '1.827 €', posterType: 'COMMERCIAL', company: { name: 'Muster Immobilien GmbH' }, sortingDate: 'Heute, 10:30',
    locationName: '10785', parentLocationName: 'Tiergarten', attributes: ['67,66 m²', '2 Zi.'], topAd: true,
    imageList: [{ xLargeUrl: 'https://img.example/1.jpg' }] } },
  { organicAdPreview: { id: 3590510962, title: 'Altbau "Pankow" & Garten', description: '', seoLink: '/s-anzeige/altbau/3590510962-203-3469',
    price: '1.500 € VB', posterType: 'PRIVATE', sortingDate: '24.11.2026', locationName: '13156', parentLocationName: 'Pankow',
    attributes: ['92 m²', '3 Zi.'], imageList: [] } },
];
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const KA_HTML = `<html><span id="srp-breadcrumb-summary">1 - 25 von 1.151 Ergebnissen in Berlin</span>
  <astro-island uid="x" props="${attr(JSON.stringify({ resultAds: wrap(KA_ADS), itemListName: [0, 'x'] }))}"></astro-island></html>`;

const KA_CARDS = `<ul><li><article class="flex" data-adid="111" data-href="/s-anzeige/haus/111-208-1"><div>
  <img class="z" src="https://img.kleinanzeigen.de/api/v1/prod-ads/images/aa/1?rule=$_59.AUTO" alt="x"></div>
  <div><span>81827 Trudering</span></div><h3><a href="/s-anzeige/haus/111-208-1">Reihenhaus &amp; Garten</a></h3>
  <p>Beschreibung ...</p><p class="font-strong">156,14 m² · 5 Zi.</p><div><p>890.000 €</p></div>
  <div>Gestern, 20:30</div><p><span>Von Privat</span></p></article></li></ul>`;

test('Kleinanzeigen: eingebettete Daten werden gelesen', () => {
  const { listings, total } = kleinanzeigen.parse(KA_HTML, crit(), NOW);
  assert.equal(total, 1151);
  assert.equal(listings.length, 2);
  const [a, b] = listings;
  assert.equal(a.id, 'kleinanzeigen:3414017327');
  assert.equal(a.url, 'https://www.kleinanzeigen.de/s-anzeige/helle-2-zimmer/3414017327-203-3498');
  assert.deepEqual([a.price, a.area, a.rooms], [1827, 67.66, 2]);
  assert.equal(a.address, '10785 Tiergarten');
  assert.equal(a.provider, 'Muster Immobilien GmbH');
  assert.equal(a.image, 'https://img.example/1.jpg');
  assert.deepEqual(a.tags, ['TOP']);
  assert.equal(new Date(a.published).getHours(), 10);
  assert.equal(b.title, 'Altbau "Pankow" & Garten');
  assert.deepEqual([b.price, b.private, b.image], [1500, true, null]);
  assert.deepEqual(b.tags, ['VB']);
});

test('Kleinanzeigen: Fallback über Anzeigen-Karten', () => {
  const { listings } = kleinanzeigen.parse(KA_CARDS, crit(), NOW);
  assert.equal(listings.length, 1);
  const [a] = listings;
  assert.equal(a.title, 'Reihenhaus & Garten');
  assert.deepEqual([a.price, a.area, a.rooms, a.private], [890000, 156.14, 5, true]);
  assert.equal(a.address, '81827 Trudering');
  assert.equal(a.url, 'https://www.kleinanzeigen.de/s-anzeige/haus/111-208-1');
  assert.equal(new Date(a.published).getDate(), 4);
});

test('Kleinanzeigen: Ort-ID und Such-URL', () => {
  assert.deepEqual(kleinanzeigen.pickLocation({ _0: 'Deutschland', _6411: 'München - Bayern', _26413: 'Neuhausen' }), { id: 6411, name: 'München - Bayern' });
  assert.equal(kleinanzeigen.pickLocation({ _0: 'Deutschland' }), null);
  const plzPage = '<span id="srp-breadcrumb-summary" class="x">1 - 25 von 5.377 Mietwohnungen in 10115 Mitte und Umgebung</span>';
  assert.equal(kleinanzeigen.parse(plzPage, crit()).total, 5377);
  assert.equal(kleinanzeigen.radiusStep(12), 20);
  assert.equal(kleinanzeigen.radiusStep(500), 200);
  assert.equal(kleinanzeigen.buildUrl(crit({ preisMax: '900', zimmerMin: '2' }), 4233, 1),
    'https://www.kleinanzeigen.de/s-wohnung-mieten/x/preis::900/c203l4233r10+wohnung_mieten.zimmer_d:2,');
  assert.equal(kleinanzeigen.buildUrl(crit({ angebot: 'kauf', objekt: 'haus', radius: '20', preisMin: '300000', flaecheMin: '107.5' }), 6411, 3),
    'https://www.kleinanzeigen.de/s-haus-kaufen/x/preis:300000:/seite:3/c208l6411r20+haus_kaufen.qm_d:107.50,');
});

test('Nominatim-Antwort wird gelesen', () => {
  const g = parseNominatim([{ lat: '51.34', lon: '12.37', display_name: 'Leipzig, Sachsen', address: { city: 'Leipzig', postcode: '04109' } }]);
  assert.deepEqual(g, { lat: 51.34, lon: 12.37, city: 'Leipzig', plz: '04109', label: 'Leipzig, Sachsen' });
  assert.equal(parseNominatim([]), null);
});

// ---------- Gesamtsuche mit simulierten Portalen ----------
function fakeFetch(routes) {
  return async (url) => {
    const hit = routes.find(([re]) => re.test(url));
    if (!hit) return { ok: false, status: 404 };
    const body = hit[1];
    if (body instanceof Error) throw body;
    return { ok: true, status: 200, json: async () => body, text: async () => body };
  };
}
const geocoder = async () => ({ lat: 51.34, lon: 12.37, city: 'Leipzig', plz: '', label: 'Leipzig' });

test('runSearch kombiniert Portale, filtert und meldet Fehler einzeln', async () => {
  const fetch = fakeFetch([
    [/api\.mobile\.immobilienscout24/, { ...IS24_JSON, numberOfPages: 1 }],
    [/s-ort-empfehlungen/, { _0: 'Deutschland', _4233: 'Leipzig' }],
    [/kleinanzeigen\.de\/s-wohnung/, KA_HTML],
  ]);
  const r = await runSearch(crit({ preisMax: '2000' }), ['immoscout', 'kleinanzeigen', 'unbekannt'], { fetch, geocoder });
  assert.deepEqual(r.sources.map((s) => [s.id, s.ok, s.count]), [['immoscout', true, 2], ['kleinanzeigen', true, 2]]);
  assert.equal(r.listings.length, 3); // 1,25 Mio.-Angebot fällt durch Preis bis 2.000 €
  const dates = r.listings.map((l) => l.published); // neuestes zuerst (unabhängig von der Uhrzeit des Testlaufs)
  assert.deepEqual(dates, [...dates].sort().reverse());

  const broken = fakeFetch([[/immobilienscout24/, new Error('Netzwerk weg')], [/s-ort-empfehlungen/, { _4233: 'Leipzig' }], [/kleinanzeigen/, KA_HTML]]);
  const r2 = await runSearch(crit(), ['immoscout', 'kleinanzeigen'], { fetch: broken, geocoder });
  assert.equal(r2.sources[0].ok, false);
  assert.equal(r2.sources[0].error, 'Netzwerk weg');
  assert.equal(r2.listings.length, 2);
});

test('runSearch ohne Ort bzw. mit unbekanntem Ort', async () => {
  await assert.rejects(runSearch(crit({ ort: '' }), ['immoscout'], { geocoder }), /Ort oder eine PLZ/);
  await assert.rejects(runSearch(crit({ ort: 'Xyzabc' }), ['immoscout'], { geocoder: async () => null }), /nicht gefunden/);
});

// ---------- Gemeinsame Merkliste ----------
import { mkdtemp, readFile as readF } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMerkliste, cleanListing, userFrom } from '../wohnungen/lib/merkliste.js';
import { createServer } from '../wohnungen/server.js';

const tmpFile = async () => join(await mkdtemp(join(tmpdir(), 'merkliste-')), 'sub', 'merkliste.json');
const LISTING = { id: 'immoscout:1', source: 'immoscout', title: 'Dachgeschoss', url: 'https://www.immobilienscout24.de/expose/1', price: 900, area: 60, rooms: 2 };

test('Merkliste: speichern, Notiz, löschen, bleibt nach Neustart erhalten', async () => {
  const file = await tmpFile();
  const m = createMerkliste(file);
  await m.upsert('immoscout:1', { listing: LISTING }, 'Anna');
  await m.upsert('immoscout:1', { note: '  Besichtigung Mo  ' }, 'Ben');
  await m.upsert('kleinanzeigen:2', { listing: { ...LISTING, id: 'kleinanzeigen:2' } }, '');
  let all = await m.list();
  assert.equal(all['immoscout:1'].addedBy, 'Anna');
  assert.equal(all['immoscout:1'].note, 'Besichtigung Mo');
  assert.equal(all['immoscout:1'].noteBy, 'Ben');
  await m.remove('kleinanzeigen:2');
  // neue Instanz = Neustart des Servers
  all = await createMerkliste(file).list();
  assert.deepEqual(Object.keys(all), ['immoscout:1']);
  assert.equal(JSON.parse(await readF(file, 'utf8')).version, 1);
});

test('Merkliste: gleichzeitige Änderungen gehen nicht verloren', async () => {
  const m = createMerkliste(await tmpFile());
  await Promise.all(Array.from({ length: 20 }, (_, i) => m.upsert(`immoscout:${i}`, { listing: LISTING })));
  assert.equal(Object.keys(await m.list()).length, 20);
});

test('Merkliste: Daten werden geprüft', async () => {
  const bad = cleanListing({ title: 'x'.repeat(999), url: 'javascript:alert(1)', image: 'http://unsicher', price: '900', tags: [1, 'a'], evil: 'x' });
  assert.equal(bad.title.length, 300);
  assert.equal(bad.url, null);
  assert.equal(bad.image, null);
  assert.equal(bad.price, null);
  assert.equal('evil' in bad, false);
  const m = createMerkliste(await tmpFile());
  await assert.rejects(m.upsert('../../etc', { listing: LISTING }), /Ungültige/);
  await assert.rejects(m.upsert('immoscout:9', { note: 'ohne Angebot' }), /fehlen/);
});

test('Merkliste: Benutzername aus Home-Assistant-Ingress, auch mit Umlauten', () => {
  const latin1 = Buffer.from('Jürgen', 'utf8').toString('latin1');
  assert.equal(userFrom({ headers: { 'x-remote-user-display-name': latin1 } }), 'Jürgen');
  assert.equal(userFrom({ headers: { 'x-remote-user-name': 'anna' } }), 'anna');
  assert.equal(userFrom({ headers: {} }), '');
});

test('Merkliste: HTTP-Schnittstelle des Servers', async () => {
  const server = createServer({ merkliste: createMerkliste(await tmpFile()) }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api/merkliste`;
  try {
    const put = await fetch(`${base}/immoscout%3A1`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Remote-User-Display-Name': 'Anna' },
      body: JSON.stringify({ listing: LISTING }),
    });
    assert.equal(put.status, 200);
    assert.equal((await put.json()).items['immoscout:1'].addedBy, 'Anna');
    const get = await (await fetch(base, { headers: { 'X-Remote-User-Name': 'ben' } })).json();
    assert.equal(get.user, 'ben');
    assert.equal(Object.keys(get.items).length, 1);
    assert.equal((await fetch(`${base}/kaputt`, { method: 'PUT', body: '{' })).status, 400);
    assert.equal((await fetch(`${base}/immoscout%3A1`, { method: 'POST' })).status, 405);
    const del = await (await fetch(`${base}/immoscout%3A1`, { method: 'DELETE' })).json();
    assert.deepEqual(del.items, {});
  } finally {
    server.close();
  }
});

// ---------- Daten pro Benutzer (gespeicherte Suchen usw.) ----------
import { createBenutzerDaten, cleanUserData, userIdFrom, LIMITS } from '../wohnungen/lib/benutzer.js';

test('Benutzerdaten: speichern und getrennt pro Benutzer', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'benutzer-')), 'benutzer');
  const b = createBenutzerDaten(dir);
  await b.put('anna', { saved: [{ name: 'Leipzig', query: 'ort=Leipzig' }], hidden: ['immoscout:1'], seen: { k: ['kleinanzeigen:2'] } });
  assert.deepEqual((await b.get('anna')).saved.map((s) => s.name), ['Leipzig']);
  assert.deepEqual(await b.get('ben'), { saved: [], hidden: [], seen: {} });
  // neue Instanz = Neustart
  const again = await createBenutzerDaten(dir).get('anna');
  assert.deepEqual(again.hidden, ['immoscout:1']);
  assert.deepEqual(again.seen, { k: ['kleinanzeigen:2'] });
});

test('Benutzerdaten: werden geprüft und begrenzt', () => {
  const d = cleanUserData({
    saved: [{ name: 'x'.repeat(500), query: 'ort=A', evil: 1 }, { name: 'ohne query' }, ...Array.from({ length: 80 }, (_, i) => ({ query: `ort=${i}` }))],
    hidden: ['immoscout:1', 'immoscout:1', '../etc', 42],
    seen: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, Array.from({ length: 2000 }, (_, j) => `immoscout:${j}`)])),
  });
  assert.equal(d.saved.length, LIMITS.saved);
  assert.equal(d.saved[0].name.length, 120);
  assert.equal('evil' in d.saved[0], false);
  assert.deepEqual(d.hidden, ['immoscout:1']);
  assert.equal(Object.keys(d.seen).length, LIMITS.seenKeys);
  assert.equal(Object.keys(d.seen)[0], 'k8'); // die ältesten fallen weg
  assert.equal(d.seen.k19.length, LIMITS.seenIds);
  assert.deepEqual(cleanUserData(null), { saved: [], hidden: [], seen: {} });
});

test('Benutzerdaten: Benutzer-ID aus Home Assistant', () => {
  assert.equal(userIdFrom({ headers: { 'x-remote-user-id': 'abc123def' } }), 'abc123def');
  assert.equal(userIdFrom({ headers: { 'x-remote-user-id': '../../etc/passwd' } }), 'standard');
  assert.equal(userIdFrom({ headers: {} }), 'standard');
});

test('Benutzerdaten: HTTP-Schnittstelle trennt Benutzer', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'benutzer-')), 'benutzer');
  const server = createServer({ merkliste: createMerkliste(await tmpFile()), benutzer: createBenutzerDaten(dir) }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api/benutzer`;
  const as = (id) => ({ 'Content-Type': 'application/json', 'X-Remote-User-Id': id });
  try {
    const put = await fetch(base, { method: 'PUT', headers: as('anna'), body: JSON.stringify({ saved: [{ name: 'Meine', query: 'ort=Köln' }] }) });
    assert.equal(put.status, 200);
    assert.deepEqual((await (await fetch(base, { headers: as('anna') })).json()).saved.map((s) => s.name), ['Meine']);
    assert.deepEqual((await (await fetch(base, { headers: as('ben') })).json()).saved, []);
    assert.equal((await fetch(base, { method: 'DELETE' })).status, 405);
  } finally {
    server.close();
  }
});

// ---------- Mehrfachauswahl: Excel-Export und Teilen ----------
import { inflateRawSync } from 'node:zlib';
import { crc32, colName, excelDate, buildXlsx } from '../wohnungen/lib/xlsx.js';
import { listingsToRows, exportXlsx, berlinWallTime, COLUMNS, createExportStore } from '../wohnungen/lib/export.js';
import { shareText } from '../wohnungen/lib/common.js';

// Dateien aus einem ZIP lesen (nur so viel, wie unser eigener Schreiber erzeugt)
function unzip(buf) {
  const out = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const name = buf.subarray(i + 30, i + 30 + nameLen).toString();
    const data = inflateRawSync(buf.subarray(i + 30 + nameLen, i + 30 + nameLen + size));
    assert.equal(crc32(data), buf.readUInt32LE(i + 14), `CRC ${name}`);
    out[name] = data.toString();
    i += 30 + nameLen + size;
  }
  return out;
}

const L1 = {
  id: 'immoscout:1', source: 'immoscout', angebot: 'miete', objekt: 'wohnung', title: 'Altbau <schön> & hell',
  url: 'https://www.immobilienscout24.de/expose/1', price: 900, priceText: '900 €', area: 75, rooms: 3,
  address: 'Musterstr. 1, 04109 Leipzig', lat: 51.34, lon: 12.37, published: '2026-07-01T10:00:00Z', private: true,
  description: 'Mit Balkon', alsoOn: [{ source: 'kleinanzeigen', url: 'https://www.kleinanzeigen.de/s-anzeige/x/2' }],
};

test('xlsx: Hilfsfunktionen', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(colName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
  assert.equal(excelDate(new Date(Date.UTC(1900, 0, 1))), 2);
  assert.equal(excelDate(new Date(Date.UTC(2026, 0, 1, 12))), 46023.5);
});

test('xlsx: gültiges Archiv mit Text, Zahlen, Links und Sonderzeichen', () => {
  const files = unzip(buildXlsx({
    sheetName: 'Test',
    columns: [{ header: 'Text' }, { header: 'Preis', type: 'eur' }, { header: 'Link', type: 'link' }],
    rows: [['a & <b> \u0001ü', 1234, 'https://example.org/?a=1&b=2'], [null, NaN, '']],
  }));
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) assert.ok(files[f], f);
  const sheet = files['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /a &amp; &lt;b&gt; ü/);
  assert.doesNotMatch(sheet, /\u0001/);
  assert.match(sheet, /<c r="B2" s="2"><v>1234<\/v><\/c>/);
  assert.match(sheet, /<hyperlink ref="C2" r:id="rId1"\/>/);
  assert.match(files['xl/worksheets/_rels/sheet1.xml.rels'], /Target="https:\/\/example.org\/\?a=1&amp;b=2"/);
  assert.match(sheet, /<row r="3"><\/row>/); // leere Werte = leere Zellen
  assert.match(sheet, /<autoFilter ref="A1:C3"\/>/);
});

test('Export: Zeilen enthalten alle Daten', () => {
  const rows = listingsToRows([{ listing: L1, fav: { addedBy: 'Anna', note: 'anrufen' } }, null, { title: '' }, { ...L1, id: 'immoscout:2', angebot: 'kauf', objekt: 'haus' }]);
  assert.equal(rows.length, 2);
  const r = Object.fromEntries(COLUMNS.map((c, i) => [c.header, rows[0][i]]));
  assert.equal(r['Nr.'], 1);
  assert.equal(r.Portal, 'ImmoScout24');
  assert.equal(r.Angebot, 'Miete');
  assert.equal(r.Preis, 900);
  assert.equal(r['€/m²'], 12);
  assert.equal(r.PLZ, '04109');
  assert.equal(r.Privat, 'ja');
  assert.equal(r['Auch bei'], 'Kleinanzeigen');
  assert.equal(r.Beschreibung, 'Mit Balkon');
  assert.equal(r['Gemerkt von'], 'Anna');
  assert.equal(r.Notiz, 'anrufen');
  assert.match(r.Karte, /mlat=51.34/);
  assert.deepEqual(r['Veröffentlicht'], new Date(Date.UTC(2026, 6, 1, 12, 0))); // Sommerzeit: 10 Uhr UTC = 12 Uhr Berlin
  assert.deepEqual([rows[1][3], rows[1][4]], ['Kauf', 'Haus']);
  assert.equal(berlinWallTime('quatsch'), null);
  assert.ok(unzip(exportXlsx([L1]))['xl/worksheets/sheet1.xml'].includes('Altbau &lt;schön&gt; &amp; hell'));
});

test('Teilen: Text mit allen Angeboten', () => {
  const text = shareText([L1, { ...L1, id: 'x:2', angebot: 'kauf', title: 'Zweite', price: 250000, url: 'https://e.org/2' }]);
  assert.match(text, /^🏠 2 Wohnungen/);
  assert.match(text, /1\. Altbau <schön> & hell\n.*900 €\/Monat · 75 m² · 3 Zi\./);
  assert.match(text, /2\. Zweite\n.*250\.000 €(?!\/Monat)/);
  assert.match(text, /https:\/\/www.immobilienscout24.de\/expose\/1/);
  assert.match(shareText([{ ...L1, objekt: 'haus' }]), /^🏠 1 Haus/);
});

test('Export: Ablage vergisst alte Dateien', async () => {
  const store = createExportStore({ ttlMs: 30, max: 2 });
  const a = store.add(Buffer.from('a'), 'a.xlsx');
  const b = store.add(Buffer.from('b'), 'b.xlsx');
  store.add(Buffer.from('c'), 'c.xlsx');
  assert.equal(store.get(a), null); // höchstens 2
  assert.equal(store.get(b).filename, 'b.xlsx');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(store.get(b), null); // abgelaufen
});

test('Export: HTTP-Schnittstelle', async () => {
  const server = createServer({ merkliste: createMerkliste(await tmpFile()) }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  try {
    const post = await fetch(`${base}api/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ listing: L1 }] }) });
    assert.equal(post.status, 200);
    const info = await post.json();
    assert.equal(info.count, 1);
    assert.match(info.url, /^api\/export\/[0-9a-f-]{36}$/); // relativ, wegen Home-Assistant-Ingress
    const file = await fetch(base + info.url);
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-type'), /spreadsheetml/);
    assert.match(file.headers.get('content-disposition'), /attachment; filename="wohnungen-\d{4}-\d{2}-\d{2}\.xlsx"/);
    assert.ok(unzip(Buffer.from(await file.arrayBuffer()))['xl/worksheets/sheet1.xml'].includes('Musterstr. 1'));
    assert.equal((await fetch(`${base}api/export/00000000-0000-0000-0000-000000000000`)).status, 404);
    const empty = await fetch(`${base}api/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [] }) });
    assert.equal(empty.status, 400);
  } finally {
    server.close();
  }
});
