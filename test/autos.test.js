import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNumber, parseMonth, parsePower, ageYears, kmPerYear, readCriteria, applyFilters, sortListings,
  mergeDuplicates, interleave, compareRows, compareEquipment, compareText, containsModel, shareText,
} from '../autos/lib/common.js';
import * as autoscout from '../autos/lib/autoscout.js';
import * as kleinanzeigen from '../autos/lib/kleinanzeigen.js';
import * as mobile from '../autos/lib/mobile.js';
import { bewerte, kurve, marktModell, marktpreise, erklaerung, BEREICHE, KURVEN } from '../autos/lib/bewertung.js';
import { cleanListing, createMerkliste } from '../autos/lib/merkliste.js';
import { parseFahrzeuge, isExcluded, matchesMake, containsModel as cm, hatAusstattung, applyFilters as af } from '../autos/lib/common.js';
import { cleanUserData, createBenutzerDaten } from '../autos/lib/benutzer.js';
import { exportXlsx } from '../autos/lib/export.js';
import { runSearch, createServer } from '../autos/server.js';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const NOW = new Date('2026-12-13T12:00:00');
const crit = (o = {}) => readCriteria((k) => o[k]);

// ---------- Nachgebaute Portal-Antworten (Aufbau wie die echten Seiten) ----------
const asListing = (o = {}) => ({
  id: o.id || '9ad94934-8f36-4a31-beb1-588b459eb8ed',
  title: 'Volkswagen Golf',
  images: ['https://prod.pictures.autoscout24.net/listing-images/x.jpg/250x188.webp'],
  price: { priceFormatted: `€ ${o.price ?? 7499}`, priceRaw: o.price ?? 7499 },
  url: `/angebote/volkswagen-golf-${o.id || '9ad94934-8f36-4a31-beb1-588b459eb8ed'}`,
  vehicle: {
    make: o.make || 'Volkswagen', model: o.model || 'Golf', modelVersionInput: 'VII Variant Comfortline',
    subtitle: 'Sitzheizung, Navi', offerType: 'U', transmission: 'Schaltgetriebe', fuel: 'Diesel',
    mileageInKm: '135.793 km', engineDisplacementInCCM: '1.968 cm³',
  },
  location: { zip: '85276', city: 'Pfaffenhofen', street: 'Lebzelterstr. 7', distanceToSearchLocationInKm: 44 },
  seller: { type: o.private ? 'Private' : 'Dealer', companyName: 'MYAUTOCENTER OHG', phones: [{ formattedNumber: '+49 8441 1' }] },
  tracking: { firstRegistration: '02-2014', mileage: '135793', priceLabel: 'top-price' },
  vehicleDetails: [
    { data: '110 kW (150 PS)', iconName: 'speedometer' },
    { data: '4,2 l/100 km (komb.)', iconName: 'water_drop', name: 'fuelConsumptionExtended' },
    { data: '- (g/km)', iconName: 'leaf', name: 'co2Emission' },
  ],
  ...(o.isOcs ? { isOcs: true } : {}),
});
const asPage = (listings, extra = {}) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: { pageProps: { listings, numberOfResults: 2029, numberOfPages: 102, ...extra } },
})}</script></html>`;

// Kleinanzeigen verpackt jeden Wert als [0, wert] bzw. Listen als [1, [...]]
const wrap = (v) => {
  if (Array.isArray(v)) return [1, v.map(wrap)];
  if (v && typeof v === 'object') return [0, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrap(x)]))];
  return [0, v];
};
const island = (data) => `<astro-island props="${JSON.stringify(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, wrap(v)])))
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></astro-island>`;
const kaAd = (o = {}) => ({
  id: o.id || 3592774978,
  title: o.title || 'VW Golf 6 1.4TSI Highline 122PS Navigation',
  description: 'Zum Verkauf steht ein VW Golf …',
  seoLink: `/s-anzeige/vw-golf-6/${o.id || 3592774978}-216-239`,
  price: o.price || '4.950 € VB',
  posterType: o.posterType || 'PRIVATE',
  sortingDate: 'Gestern, 10:36',
  locationName: '17109',
  parentLocationName: 'Demmin',
  attributes: o.attributes || ['186.550 km', 'EZ 10/2010'],
  imageList: [{ xLargeUrl: 'https://img.kleinanzeigen.de/api/v1/prod-ads/images/e0/x?rule=$_59.AUTO' }],
  topAd: !!o.topAd,
});
const kaPage = (ads, total = '8.217') => `<html>
  <span id="srp-breadcrumb-summary" class="x">1 - 25 von ${total} VW Golf Gebrauchtwagen in Deutschland</span>
  ${island({ resultAds: ads.map((a) => ({ organicAdPreview: a })) })}</html>`;
const kaModelsPage = (list) => island({
  browse: list.map(([key, name, count]) => ({ key, localizedName: name, count, url: `/s-autos/c216+autos.marke_s:bmw+autos.model_s:${key}` })),
});

// ---------- Hilfsfunktionen ----------
test('Zahlen, Monate und Leistung lesen', () => {
  assert.equal(parseNumber('€ 17.200'), 17200);
  assert.equal(parseNumber('135.793 km'), 135793);
  assert.equal(parseNumber('4,2 l/100 km'), 4.2);
  assert.equal(parseNumber('VB'), null);
  assert.equal(parseMonth('06/2022'), '2022-06');
  assert.equal(parseMonth('02-2014'), '2014-02');
  assert.equal(parseMonth('EZ 10/2010'), '2010-10');
  assert.equal(parseMonth('Oktober 2010'), '2010-10');
  assert.equal(parseMonth('2022-06-01'), '2022-06');
  assert.equal(parseMonth('irgendwann'), null);
  assert.deepEqual(parsePower('110 kW (150 PS)'), { kw: 110, ps: 150 });
  assert.deepEqual(parsePower('Golf 1.4 TSI 122PS'), { kw: 90, ps: 122 });
  assert.deepEqual(parsePower('85 kW'), { kw: 85, ps: 116 });
  assert.equal(ageYears('2022-12', NOW), 4);
  assert.equal(kmPerYear({ firstReg: '2016-12', mileage: 100000 }, NOW), 10000);
});

test('readCriteria setzt Grenzen und prüft Listen', () => {
  const c = crit({ marke: 'bmw', radius: '9999', seiten: '50', kraftstoff: 'diesel,quatsch', ezMin: '1800', preisMax: '15.000' });
  assert.equal(c.marke, 'bmw');
  assert.equal(c.radius, 500);
  assert.equal(c.seiten, 10);
  assert.deepEqual(c.kraftstoff, ['diesel']);
  assert.equal(c.ezMin, null);
  assert.equal(c.preisMax, 15000);
  assert.equal(crit({ marke: 'gibtsnicht' }).marke, '');
});

test('containsModel prüft alle Wörter', () => {
  assert.ok(containsModel('VW Golf 7 GTI Performance', 'Golf GTI'));
  assert.ok(containsModel('Mercedes-Benz C-Klasse', 'c klasse'));
  assert.ok(!containsModel('VW Polo GTI', 'Golf GTI'));
});

const L = (o) => ({ id: `x:${Math.random().toString(36).slice(2)}`, source: 'autoscout', title: 'Auto', ...o });

test('applyFilters: fehlende Werte lassen das Auto durch', () => {
  const list = [
    L({ title: 'A', price: 9000, firstReg: '2018-01', mileage: 80000, ps: 150, fuel: 'diesel' }),
    L({ title: 'B', price: 20000, firstReg: '2012-05', mileage: 200000, ps: 90, fuel: 'benzin' }),
    L({ title: 'C Unfall', price: 5000, firstReg: null, mileage: null, ps: null, fuel: null }),
  ];
  const t = (c) => applyFilters(list, c).map((l) => l.title[0]);
  assert.deepEqual(t({ preisMax: 10000 }), ['A', 'C']);
  assert.deepEqual(t({ ezMin: 2015 }), ['A', 'C']);
  assert.deepEqual(t({ kmMax: 100000, psMin: 100 }), ['A', 'C']);
  assert.deepEqual(t({ kraftstoff: ['benzin'] }), ['B', 'C']);
  assert.deepEqual(t({ ohne: 'unfall' }), ['A', 'B']);
});

test('sortListings: Autos ohne Wert stehen immer hinten', () => {
  const list = [L({ title: 'a', price: 5000, mileage: null }), L({ title: 'b', price: null, mileage: 10 }), L({ title: 'c', price: 3000, mileage: 50 })];
  assert.deepEqual(sortListings(list, 'preis').map((l) => l.title), ['c', 'a', 'b']);
  assert.deepEqual(sortListings(list, 'preis-ab').map((l) => l.title), ['a', 'c', 'b']);
  assert.deepEqual(sortListings(list, 'km').map((l) => l.title), ['b', 'c', 'a']);
});

test('mergeDuplicates erkennt dasselbe Auto auf zwei Portalen', () => {
  const a = L({ source: 'autoscout', make: 'Volkswagen', title: 'Volkswagen Golf', price: 7499, mileage: 135793, firstReg: '2014-02', url: 'https://a' });
  const b = L({ source: 'kleinanzeigen', title: 'Volkswagen Golf VII Variant', price: 7499, mileage: 135800, firstReg: '2014-02', url: 'https://b' });
  const c = L({ source: 'kleinanzeigen', title: 'Volkswagen Golf', price: 7499, mileage: 99000, firstReg: '2014-02' });
  const out = mergeDuplicates([a, b, c]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].alsoOn, [{ source: 'kleinanzeigen', url: 'https://b' }]);
  assert.deepEqual(interleave([[1, 2, 3], ['a']]), [1, 'a', 2, 3]);
});

test('compareRows markiert besten und schlechtesten Wert', () => {
  const cars = [
    { price: 10000, mileage: 50000, firstReg: '2020-01', ps: 150, consumption: '4,2 l/100 km', equipment: ['Navi', 'AHK'] },
    { price: 8000, mileage: 90000, firstReg: '2018-01', ps: 110, consumption: '- (l/100 km)', equipment: ['Navi'] },
    { price: 8000, mileage: 70000, firstReg: '2019-06', ps: null, consumption: '' },
  ];
  const rows = Object.fromEntries(compareRows(cars, NOW).map((r) => [r.key, r]));
  assert.deepEqual(rows.price.best, [1, 2]);
  assert.deepEqual(rows.price.worst, [0]);
  assert.deepEqual(rows.mileage.best, [0]);
  assert.deepEqual(rows.firstReg.best, [0]);
  assert.deepEqual(rows.ps.best, [0]);
  assert.deepEqual(rows.consumption.best, [], 'nur ein Auto mit Verbrauch → nichts markieren');
  assert.equal(compareText(rows.mileage, cars[0], rows.mileage.values[0]), '50.000 km');
  const eq = compareEquipment(cars);
  assert.deepEqual(eq.common, ['Navi']);
  assert.deepEqual(eq.differing, ['AHK']);
});

test('shareText listet Autos mit Eckdaten und Link', () => {
  const t = shareText([{ title: 'VW Golf', price: 7499, firstReg: '2014-02', mileage: 135793, ps: 150, fuel: 'diesel', zip: '85276', city: 'Pfaffenhofen', url: 'https://x' }]);
  assert.match(t, /7\.499 € · EZ 02\/2014 · 135\.793 km · 150 PS · Diesel/);
  assert.match(t, /📍 85276 Pfaffenhofen/);
});

// ---------- AutoScout24 ----------
test('AutoScout24: Such-URL mit allen Filtern', () => {
  const c = crit({ marke: 'mercedes_benz', modell: 'C-Klasse', ort: 'München', radius: '50', preisMin: '5000', preisMax: '20000', ezMin: '2015', kmMax: '100000', psMin: '150', kraftstoff: 'diesel,hybrid', getriebe: 'automatik', karosserie: 'kombi', nurPrivat: '1' });
  const u = new URL(autoscout.buildUrl(c, { geo: { lat: 48.1, lon: 11.5 }, page: 2 }));
  assert.equal(u.pathname, '/lst/mercedes-benz/c-klasse');
  const p = Object.fromEntries(u.searchParams);
  assert.equal(p.lat, '48.1');
  assert.equal(p.zipr, '50');
  assert.equal(p.ocs_listing, 'exclude');
  assert.equal(p.pricefrom, '5000');
  assert.equal(p.priceto, '20000');
  assert.equal(p.fregfrom, '2015');
  assert.equal(p.kmto, '100000');
  assert.equal(p.powerfrom, '110');
  assert.equal(p.powertype, 'kw');
  assert.equal(p.fuel, 'D,2,3');
  assert.equal(p.gear, 'A,S');
  assert.equal(p.body, '5');
  assert.equal(p.custtype, 'P');
  assert.equal(p.page, '2');
  assert.equal(autoscout.modelSlug('Model 3'), 'model-3');
  assert.equal(autoscout.modelSlug('Škoda Citigo'), 'skoda-citigo');
});

test('AutoScout24: Trefferliste lesen', () => {
  const r = autoscout.parse(asPage([asListing(), asListing(), asListing({ id: 'ocs-1', isOcs: true })]));
  assert.equal(r.total, 2029);
  assert.equal(r.listings.length, 2, 'doppelte Anzeige nur einmal');
  const l = r.listings[0];
  assert.equal(l.id, 'autoscout:9ad94934-8f36-4a31-beb1-588b459eb8ed');
  assert.equal(l.url, 'https://www.autoscout24.de/angebote/volkswagen-golf-9ad94934-8f36-4a31-beb1-588b459eb8ed');
  assert.equal(l.price, 7499);
  assert.equal(l.firstReg, '2014-02');
  assert.equal(l.mileage, 135793);
  assert.equal(l.ps, 150);
  assert.equal(l.kw, 110);
  assert.equal(l.fuel, 'diesel');
  assert.equal(l.gear, 'manuell');
  assert.equal(l.consumption, '4,2 l/100 km (komb.)');
  assert.equal(l.co2, '', '"- (g/km)" heißt keine Angabe');
  assert.equal(l.ccm, 1968);
  assert.equal(l.priceRating, 'top-price');
  assert.equal(l.private, false);
  assert.equal(l.provider, 'MYAUTOCENTER OHG');
  assert.match(l.image, /480x360\.webp$/);
  assert.equal(r.listings[1].city, 'Lieferung');
  assert.throws(() => autoscout.parse('<html></html>'), /Trefferliste nicht gefunden/);
});

test('AutoScout24: unbekanntes Modell → nur Marke suchen und selbst filtern', async () => {
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    if (url.includes('/lst/volkswagen/golf-gti')) return new Response('', { status: 404 });
    return new Response(asPage([asListing({ id: 'a1', model: 'Golf' }), { ...asListing({ id: 'a2', model: 'Golf' }), vehicle: { ...asListing().vehicle, modelVersionInput: 'GTI Performance' } }], { numberOfPages: 1 }));
  };
  const r = await autoscout.search(crit({ marke: 'volkswagen', modell: 'Golf GTI' }), null, { fetch });
  assert.equal(urls.length, 2);
  assert.match(urls[1], /\/lst\/volkswagen\?/);
  assert.deepEqual(r.listings.map((l) => l.id), ['autoscout:a2']);
  await assert.rejects(autoscout.search(crit({ modell: 'Golf' }), null, { fetch }), (e) => e.skip && /mit einer Marke/.test(e.message));
});

test('AutoScout24: Detailseite lesen', () => {
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { listingDetails: {
    description: 'Gepflegt<br>Scheckheft &amp; TÜV neu',
    createdTimestampWithOffset: '2026-11-06T09:00:44.382Z',
    location: { latitude: 48.1, longitude: 11.6, street: 'Bothestr. 15' },
    prices: { public: { median: 17700 } },
    images: ['a', 'b'],
    vehicle: {
      bodyType: 'Limousine', bodyColor: 'Schwarz', bodyColorOriginal: 'Deep Black', numberOfDoors: 5, numberOfSeats: 5,
      driveTrain: 'Frontantrieb', noOfPreviousOwners: 2, nextVehicleSafetyInspection: '09/2027', hasFullServiceHistory: true,
      nonSmoking: true, hadAccident: false, environmentEuDirective: { formatted: 'Euro 6d' },
      fuelConsumptionCombined: { raw: 3.8, formatted: '3,80 l/100 km (komb.)' },
      equipment: { comfort: [{ id: 'Klimaautomatik' }, { id: 'Sitzheizung' }], safety: [{ id: 'ESP' }] },
    },
  } } } })}</script>`;
  const d = autoscout.parseDetails(html);
  assert.equal(d.owners, 2);
  assert.equal(d.hu, '2027-09');
  assert.equal(d.color, 'Deep Black');
  assert.equal(d.accidentFree, true);
  assert.equal(d.serviceBook, true);
  assert.equal(d.emissionClass, 'Euro 6d');
  assert.deepEqual(d.equipment, ['Klimaautomatik', 'Sitzheizung', 'ESP']);
  assert.equal(d.description, 'Gepflegt\nScheckheft & TÜV neu');
  assert.equal(d.priceMedian, 17700);
});

// ---------- Kleinanzeigen ----------
test('Kleinanzeigen: Such-URL mit Filtern, Modellen und Suchbegriff', () => {
  const c = crit({ marke: 'bmw', preisMax: '15000', ezMin: '2016', kmMax: '150000', psMin: '150', kraftstoff: 'diesel', getriebe: 'automatik', karosserie: 'kombi,suv', nurPrivat: '1', radius: '40' });
  assert.equal(kleinanzeigen.buildUrl(c, { locationId: 6411, modelKeys: ['320', '330'], page: 2 }),
    'https://www.kleinanzeigen.de/s-autos/anbieter:privat/preis::15000/seite:2/c216l6411r50+autos.marke_s:bmw+autos.model_s:320,330'
    + '+autos.ez_i:2016,+autos.km_i:,150000+autos.power_i:150,+autos.fuel_s:diesel+autos.shift_s:automatik+autos.typ_s:kombi,suv');
  assert.equal(kleinanzeigen.buildUrl(crit({}), { keyword: 'Golf GTI' }), 'https://www.kleinanzeigen.de/s-autos/golf-gti/k0c216');
});

test('Kleinanzeigen: Modellnamen auf Modell-Schlüssel abbilden', () => {
  const list = kleinanzeigen.parseModels(kaModelsPage([
    ['316', '316', 10], ['320', '320', 50], ['320_gran_turismo', '320 Gran Turismo', 5], ['3er', 'Weitere 3er', 7], ['420', '420', 3],
    ['golf', 'Golf', 100], ['golf_plus', 'Golf Plus', 9], ['c_200', 'C 200', 4], ['c_klasse', 'Weitere C-Klasse', 2], ['cla_200', 'CLA 200', 1],
    ['andere', 'Andere', 1],
  ]));
  assert.equal(list.length, 10, '"andere" wird weggelassen');
  const r = (t) => kleinanzeigen.resolveModel(t, list).sort();
  assert.deepEqual(r('3er'), ['316', '320', '320_gran_turismo', '3er']);
  assert.deepEqual(r('Golf'), ['golf', 'golf_plus']);
  assert.deepEqual(r('C-Klasse'), ['c_200', 'c_klasse']);
  assert.deepEqual(r('320 Gran Turismo'), ['320_gran_turismo']);
  assert.deepEqual(r('Phantasie'), []);
});

test('Kleinanzeigen: Trefferliste lesen', () => {
  const c = crit({ getriebe: 'automatik' });
  const r = kleinanzeigen.parse(kaPage([kaAd(), kaAd({ id: 2, title: 'Golf 2.0 TDI DSG', posterType: 'COMMERCIAL', price: '12.500 €', attributes: ['80.000 km', 'EZ 03/2018'] })]), c, NOW);
  assert.equal(r.total, 8217);
  const [a, b] = r.listings;
  assert.equal(a.id, 'kleinanzeigen:3592774978');
  assert.equal(a.url, 'https://www.kleinanzeigen.de/s-anzeige/vw-golf-6/3592774978-216-239');
  assert.equal(a.price, 4950);
  assert.deepEqual(a.tags, ['VB']);
  assert.equal(a.firstReg, '2010-10');
  assert.equal(a.mileage, 186550);
  assert.equal(a.ps, 122);
  assert.equal(a.gear, 'automatik', 'genau ein Getriebe gefiltert → steht fest');
  assert.equal(a.zip, '17109');
  assert.equal(a.city, 'Demmin');
  assert.equal(a.private, true);
  assert.equal(new Date(a.published).getDate(), 12);
  assert.equal(b.fuel, 'diesel', 'TDI im Titel');
  assert.equal(b.private, false);
  assert.throws(() => kleinanzeigen.parse('<html></html>', c), /Trefferliste nicht gefunden/);
});

test('Kleinanzeigen: Detailseite lesen', () => {
  const li = (k, v) => `<li class="addetailslist--detail"> ${k}<span class="addetailslist--detail--value" > ${v}</span> </li>`;
  const html = `<div class="addetailslist"><ul>${li('Marke', 'Volkswagen')}${li('Modell', 'Weitere Golf')}${li('Kilometerstand', '186.550 km')}
    ${li('Fahrzeugzustand', 'Unbeschädigtes Fahrzeug')}${li('Erstzulassung', 'Oktober 2010')}${li('Kraftstoffart', 'Benzin')}${li('Leistung', '122 PS')}
    ${li('Getriebe', 'Manuell')}${li('Fahrzeugtyp', 'Limousine')}${li('HU bis', 'November 2027')}${li('Außenfarbe', 'Schwarz')}${li('Anzahl der Fahrzeughalter', '1')}</ul></div>
    <span class="checktag">Klimaanlage</span><span class="checktag">Scheckheftgepflegt</span>
    <span id="street-address">Stavenhagener Str. 28,&nbsp; </span><span id="viewad-locality" itemprop="addressLocality"> 17109 Demmin</span>
    <div id="viewad-extra-info"><div><i></i><span>12.12.2026</span></div></div>
    <p id="viewad-description-text" class="x">Zum Verkauf<br/>steht ein Golf</p>`;
  const d = kleinanzeigen.parseDetails(html);
  assert.equal(d.model, 'Golf');
  assert.equal(d.firstReg, '2010-10');
  assert.equal(d.fuel, 'benzin');
  assert.equal(d.gear, 'manuell');
  assert.equal(d.hu, '2027-11');
  assert.equal(d.owners, 1);
  assert.equal(d.accidentFree, true);
  assert.equal(d.serviceBook, true);
  assert.deepEqual(d.equipment, ['Klimaanlage']);
  assert.equal(d.description, 'Zum Verkauf\nsteht ein Golf');
  assert.equal(d.zip, '17109');
  assert.equal(d.street, 'Stavenhagener Str. 28');
});

// ---------- Suche über beide Portale ----------
function fakeFetch() {
  return async (url) => {
    const u = String(url);
    if (u.includes('s-ort-empfehlungen')) return Response.json({ _0: 'Deutschland', _6411: 'München - Bayern' });
    if (u.includes('kleinanzeigen.de/s-autos/c216+autos.marke_s:volkswagen') && !u.includes('model_s')) return new Response(kaModelsPage([['golf', 'Golf', 10]]));
    if (u.includes('kleinanzeigen.de/s-autos')) {
      return new Response(kaPage([kaAd({ price: '7.499 €', attributes: ['135.800 km', 'EZ 02/2014'], title: 'Volkswagen Golf VII' }), kaAd({ id: 5 })], '2'));
    }
    if (u.includes('autoscout24.de/lst')) return new Response(asPage([asListing()], { numberOfPages: 1 }));
    throw new Error(`unerwartet: ${u}`);
  };
}

test('runSearch fragt beide Portale ab, mischt und fasst Dubletten zusammen', async () => {
  const geocoder = async () => ({ lat: 48.1, lon: 11.5, city: 'München', label: 'München' });
  const d = await runSearch(crit({ marke: 'volkswagen', modell: 'Golf', ort: 'München' }), ['autoscout', 'kleinanzeigen'], { fetch: fakeFetch(), geocoder });
  assert.deepEqual(d.sources.map((s) => [s.id, s.ok, s.count]), [['autoscout', true, 1], ['kleinanzeigen', true, 2]]);
  assert.equal(d.listings.length, 2, 'gleiches Auto auf beiden Portalen nur einmal');
  assert.equal(d.listings[0].alsoOn[0].source, 'kleinanzeigen');
  assert.ok(d.listings.every((l, i) => l.rank != null && (i === 0 || l.rank > d.listings[i - 1].rank)));
  await assert.rejects(runSearch(crit({}), ['autoscout']), /mindestens einen Filter/);
});

test('runSearch: ein Portal fällt aus, das andere läuft weiter', async () => {
  const base = fakeFetch();
  const fetch = async (url) => (String(url).includes('autoscout24') ? new Response('', { status: 503 }) : base(url));
  const d = await runSearch(crit({ marke: 'volkswagen', modell: 'Golf' }), ['autoscout', 'kleinanzeigen'], { fetch });
  assert.equal(d.sources[0].ok, false);
  assert.match(d.sources[0].error, /HTTP 503/);
  assert.equal(d.listings.length, 2);
});

// ---------- Merkliste & Excel ----------
test('cleanListing übernimmt nur erlaubte Werte', () => {
  const l = cleanListing({ id: 'autoscout:abc', title: 'x'.repeat(500), url: 'javascript:alert(1)', price: '1000', firstReg: '2014-02', hu: 'neu', equipment: ['A', 5, 'B'], evil: 1 });
  assert.equal(l.title.length, 300);
  assert.equal(l.url, null);
  assert.equal(l.price, null);
  assert.equal(l.firstReg, '2014-02');
  assert.equal(l.hu, 'neu');
  assert.deepEqual(l.equipment, ['A', 'B']);
  assert.equal(l.evil, undefined);
});

test('Merkliste: merken, Details nachtragen, Notiz, entfernen', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'autos-'));
  const m = createMerkliste(path.join(dir, 'm.json'));
  await m.upsert('autoscout:abc', { listing: { title: 'Golf', price: 7000 } }, 'Anna');
  await m.upsert('autoscout:abc', { listing: { title: 'Golf', price: 7000, owners: 2, detailsLoaded: true } });
  await m.upsert('autoscout:abc', { note: 'Probefahrt Samstag' }, 'Ben');
  const again = createMerkliste(path.join(dir, 'm.json'));
  const all = await again.list();
  assert.equal(all['autoscout:abc'].listing.owners, 2);
  assert.equal(all['autoscout:abc'].addedBy, 'Anna');
  assert.equal(all['autoscout:abc'].note, 'Probefahrt Samstag');
  await again.remove('autoscout:abc');
  assert.deepEqual(await again.list(), {});
});

// Inhalt einer Datei im .xlsx (ZIP) lesen – ohne Abhängigkeiten
function unzipEntry(buf, name) {
  for (let i = 0; i < buf.length - 4; i++) {
    if (buf.readUInt32LE(i) !== 0x04034b50) continue;
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extra = buf.readUInt16LE(i + 28);
    if (buf.toString('utf8', i + 30, i + 30 + nameLen) === name) {
      const start = i + 30 + nameLen + extra;
      return inflateRawSync(buf.subarray(start, start + size)).toString('utf8');
    }
  }
  return null;
}

test('Excel: Blatt "Autos" und ab zwei Autos Blatt "Vergleich"', () => {
  const a = { ...autoscout.parse(asPage([asListing()])).listings[0], owners: 2, equipment: ['Navi', 'AHK'] };
  const b = { ...kleinanzeigen.parse(kaPage([kaAd()]), {}, NOW).listings[0], equipment: ['Navi'] };
  const buf = exportXlsx([{ listing: a, fav: { addedBy: 'Anna', note: 'anrufen' } }, { listing: b }], { now: NOW });
  const wb = unzipEntry(buf, 'xl/workbook.xml');
  assert.match(wb, /name="Autos"/);
  assert.match(wb, /name="Vergleich"/);
  const s1 = unzipEntry(buf, 'xl/worksheets/sheet1.xml');
  assert.match(s1, /MYAUTOCENTER OHG/);
  assert.match(s1, /anrufen/);
  assert.match(s1, /<v>7499<\/v>/);
  const rels = unzipEntry(buf, 'xl/worksheets/_rels/sheet1.xml.rels');
  assert.match(rels, /https:\/\/www\.autoscout24\.de\/angebote\//);
  const s2 = unzipEntry(buf, 'xl/worksheets/sheet2.xml');
  assert.match(s2, /Kilometerstand/);
  assert.match(s2, /Ausstattung \(hat zusätzlich\)/);
  assert.match(s2, /s="9"/, 'beste Werte grün');
  assert.match(s2, /s="10"/, 'schlechteste Werte rot');
  const single = exportXlsx([{ listing: a }]);
  assert.doesNotMatch(unzipEntry(single, 'xl/workbook.xml'), /Vergleich/);
});

test('Server: Export per POST, Download per GET, Merkliste, Fehler', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'autos-'));
  const server = createServer({ merkliste: createMerkliste(path.join(dir, 'm.json')), benutzer: createBenutzerDaten(path.join(dir, 'b')), fetch: fakeFetch() });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const listing = autoscout.parse(asPage([asListing()])).listings[0];
    let res = await fetch(`${base}/api/export`, { method: 'POST', body: JSON.stringify({ items: [{ listing }] }) });
    const ex = await res.json();
    assert.equal(ex.count, 1);
    res = await fetch(`${base}/${ex.url}`);
    assert.equal(res.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(Buffer.from(await res.arrayBuffer()).readUInt32LE(0), 0x04034b50);
    res = await fetch(`${base}/api/export`, { method: 'POST', body: '{"items":[]}' });
    assert.equal(res.status, 400);
    res = await fetch(`${base}/api/merkliste/${encodeURIComponent(listing.id)}`, {
      method: 'PUT', body: JSON.stringify({ listing }), headers: { 'X-Remote-User-Display-Name': 'Anna' },
    });
    assert.equal((await res.json()).item.addedBy, 'Anna');
    res = await fetch(`${base}/api/modelle?marke=volkswagen`);
    assert.deepEqual(await res.json(), [{ key: 'golf', name: 'Golf', count: 10 }]);
    res = await fetch(`${base}/api/details?url=${encodeURIComponent('https://evil.example/')}`);
    assert.equal(res.status, 400);
    res = await fetch(`${base}/api/search`);
    assert.equal(res.status, 400);
    res = await fetch(`${base}/`);
    assert.match(await res.text(), /<title>Autosuche<\/title>/);
    res = await fetch(`${base}/lib/common.js`);
    assert.equal(res.status, 200);
    // gespeicherte Suchen: getrennt pro Home-Assistant-Benutzer
    const saved = [{ name: 'Golf München', query: 'marke=volkswagen&modell=Golf', lastNew: 3 }];
    res = await fetch(`${base}/api/benutzer`, { method: 'PUT', body: JSON.stringify({ saved, seen: { abc: ['autoscout:x1'] } }), headers: { 'X-Remote-User-Id': 'anna1' } });
    assert.equal(res.status, 200);
    res = await fetch(`${base}/api/benutzer`, { headers: { 'X-Remote-User-Id': 'anna1', 'X-Remote-User-Display-Name': 'Anna' } });
    const anna = await res.json();
    assert.equal(anna.saved[0].name, 'Golf München');
    assert.deepEqual(anna.seen, { abc: ['autoscout:x1'] });
    assert.equal(anna.user, 'Anna');
    res = await fetch(`${base}/api/benutzer`, { headers: { 'X-Remote-User-Id': 'ben2' } });
    assert.deepEqual((await res.json()).saved, []);
  } finally {
    server.close();
  }
});

// ---------- mobile.de ----------
function moPage(ads) {
  const state = { search: { srp: { data: { searchResults: { items: ads, numResultsTotal: 1234 } } } } };
  return `<html><head></head><body><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script>
    <h1>1.234 Angebote</h1></body></html>`;
}
const moAd = (o = {}) => ({
  id: 401234567, make: 'Volkswagen', model: 'Golf', title: 'Volkswagen Golf 1.5 TSI Life', subTitle: 'Navi, ACC',
  relativeUrl: '/fahrzeuge/details.html?id=401234567', price: { gross: '18.990 €', grossAmount: 18990 },
  attr: { fr: '03/2021', ml: '45.000 km', pw: '96 kW (131 PS)', ft: 'Benzin', tr: 'Schaltgetriebe' },
  contactInfo: { location: 'DE-80331 München', name: 'Autohaus Muster', sellerType: 'DEALER' },
  previewImage: { src: 'https://img.classistatic.de/api/v1/mo-prod/images/ab/abc?rule=mo-360.jpg' },
  priceRating: { rating: 'GOOD_PRICE' }, numImages: 12, ...o,
});

test('mobile.de: Such-URL mit Marke, Preis, EZ, km, Leistung, Ort', () => {
  const u = new URL(mobile.buildUrl(crit({ marke: 'volkswagen', preisMax: '20000', ezMin: '2018', kmMax: '100000', psMin: '150', kraftstoff: 'diesel', nurPrivat: '1', ort: 'München' }),
    { geo: { lat: 48.1, lon: 11.5, plz: '80331' }, page: 2 }));
  assert.equal(u.host, 'suchen.mobile.de');
  assert.equal(u.searchParams.get('ms'), '25200;;;');
  assert.equal(u.searchParams.get('p'), ':20000');
  assert.equal(u.searchParams.get('fr'), '2018:');
  assert.equal(u.searchParams.get('ml'), ':100000');
  assert.equal(u.searchParams.get('pw'), '110:');
  assert.equal(u.searchParams.get('st'), 'FSBO');
  assert.equal(u.searchParams.get('rd'), '50');
  assert.equal(u.searchParams.get('pageNumber'), '2');
});

test('mobile.de: Trefferliste aus den eingebetteten Daten lesen', () => {
  const r = mobile.parse(moPage([moAd(), moAd({ id: 2, title: 'Volkswagen Golf GTI', contactInfo: { location: 'DE-50667 Köln', sellerType: 'PRIVATE' } })]));
  assert.equal(r.total, 1234);
  assert.equal(r.listings.length, 2);
  const a = r.listings[0];
  assert.equal(a.id, 'mobile:401234567');
  assert.equal(a.url, 'https://suchen.mobile.de/fahrzeuge/details.html?id=401234567');
  assert.equal(a.price, 18990);
  assert.equal(a.firstReg, '2021-03');
  assert.equal(a.mileage, 45000);
  assert.equal(a.ps, 131);
  assert.equal(a.fuel, 'benzin');
  assert.equal(a.gear, 'manuell');
  assert.equal(a.zip, '80331');
  assert.equal(a.city, 'München');
  assert.equal(a.priceRating, 'good-price');
  assert.equal(a.provider, 'Autohaus Muster');
  assert.equal(r.listings[1].private, true);
  assert.throws(() => mobile.parse('<html><title>Zugriff verweigert</title></html>'), (e) => e.blocked);
});

test('mobile.de: falsche Marke und Modell werden aussortiert', async () => {
  const fetch = async () => new Response(moPage([moAd(), moAd({ id: 3, title: 'Volkswagen Polo', model: 'Polo' })]));
  const r = await mobile.search(crit({ marke: 'volkswagen', modell: 'Golf', seiten: '1' }), null, { fetch });
  assert.deepEqual(r.listings.map((l) => l.id), ['mobile:401234567']);
  const wrong = async () => new Response(moPage([moAd({ title: 'Opel Astra', make: 'Opel' }), moAd({ id: 4, title: 'Opel Corsa', make: 'Opel' })]));
  await assert.rejects(mobile.search(crit({ marke: 'volkswagen', seiten: '1' }), null, { fetch: wrong }), /Marke passt nicht/);
  await assert.rejects(mobile.search(crit({ modell: 'Golf' }), null, { fetch }), (e) => e.skip);
});

test('runSearch: mobile.de gesperrt → Hinweis mit Link, die anderen Portale laufen', async () => {
  const base = fakeFetch();
  const fetch = async (url) => (String(url).includes('mobile.de') ? new Response('Zugriff verweigert', { status: 403 }) : base(url));
  const d = await runSearch(crit({ marke: 'volkswagen', modell: 'Golf' }), ['autoscout', 'kleinanzeigen', 'mobile'], { fetch });
  const mo = d.sources.find((s) => s.id === 'mobile');
  assert.equal(mo.ok, false);
  assert.equal(mo.blocked, true);
  assert.match(mo.url, /^https:\/\/suchen\.mobile\.de\/fahrzeuge\/search\.html\?.*ms=25200/);
  assert.equal(d.listings.length, 2);
});

test('runSearch: dieselbe Anzeige nur einmal', async () => {
  const fetch = async (url) => (String(url).includes('kleinanzeigen.de/s-autos')
    ? new Response(kaPage([kaAd({ id: 7 }), kaAd({ id: 7 }), kaAd({ id: 8 })], '1')) : fakeFetch()(url));
  const d = await runSearch(crit({ marke: 'volkswagen', modell: 'Golf' }), ['kleinanzeigen'], { fetch });
  assert.deepEqual(d.listings.map((l) => l.id), ['kleinanzeigen:7', 'kleinanzeigen:8']);
});

test('Benutzerdaten: nur erlaubte Werte, Grenzen', () => {
  const d = cleanUserData({
    saved: [{ name: 'x'.repeat(300), query: 'marke=bmw', lastNew: 2, evil: 1 }, { name: 'leer' }],
    seen: { k: ['autoscout:abc', 'javascript:alert(1)', 5] }, hidden: ['a'],
  });
  assert.equal(d.saved.length, 1);
  assert.equal(d.saved[0].name.length, 120);
  assert.equal(d.saved[0].evil, undefined);
  assert.deepEqual(d.seen.k, ['autoscout:abc']);
  assert.equal(d.hidden, undefined);
});

// ---------- Bewertung ----------
const BNOW = new Date('2026-06-15T12:00:00Z');
const car = (o = {}) => ({
  id: 'x:1', title: 'VW Golf', price: 15000, marketPrice: 15000, marketN: 40, firstReg: '2020-06', mileage: 75000,
  ps: 116, imageCount: 12, private: false, version: '1.5 TSI', distance: 30, ...o,
});

test('Bewertung: Punkte-Kurven werden zwischen Stützpunkten verteilt', () => {
  assert.equal(kurve(125000, KURVEN.km), 62.5);
  assert.equal(kurve(-1, KURVEN.preis), 100);
  assert.equal(kurve(999, KURVEN.alter), 5);
  assert.equal(BEREICHE.reduce((a, b) => a + b.weight, 0), 100);
});

test('Bewertung: günstiges, junges Auto schlägt teures, altes', () => {
  const gut = bewerte(car({ price: 12500, firstReg: '2023-06', mileage: 30000, subtitle: 'Scheckheft, unfallfrei' }), BNOW);
  const schlecht = bewerte(car({ price: 19000, firstReg: '2012-06', mileage: 230000 }), BNOW);
  assert.ok(gut.total >= 80, `gut: ${gut.total}`);
  assert.equal(gut.stufe.label, 'Sehr gut');
  assert.ok(schlecht.total < 50, `schlecht: ${schlecht.total}`);
  const z = gut.parts.find((p) => p.key === 'zustand');
  assert.equal(z.score, 80);
  assert.match(z.detail, /\+15 unfallfrei/);
});

test('Bewertung: Unfall, Defekt, Datenlücken, verdächtig billig', () => {
  const unfall = bewerte(car({ title: 'Golf mit Unfallschaden', subtitle: 'Motorschaden' }), BNOW).parts.find((p) => p.key === 'zustand');
  assert.equal(unfall.score, 0);
  const frei = bewerte(car({ title: 'Golf, kein Unfall, keine Mängel' }), BNOW).parts.find((p) => p.key === 'zustand');
  assert.equal(frei.score, 65, 'kein Unfall zählt positiv, keine Mängel nicht negativ');
  const luecke = bewerte(car({ mileage: null, firstReg: null }), BNOW);
  assert.equal(luecke.parts.find((p) => p.key === 'laufleistung').score, 25);
  assert.equal(luecke.parts.find((p) => p.key === 'alter').score, 25);
  const billig = bewerte(car({ price: 8000 }), BNOW).parts.find((p) => p.key === 'preis');
  assert.equal(billig.score, 60);
  assert.match(billig.detail, /auffällig günstig/);
  const portal = bewerte(car({ priceRating: 'high-price' }), BNOW).parts.find((p) => p.key === 'preis');
  assert.equal(portal.score, Math.round((65 + 10) / 2));
});

test('Bewertung: fehlende Bereiche fallen heraus, Gewichte werden neu verteilt', () => {
  const b = bewerte(car({ distance: null, marketPrice: null }), BNOW);
  assert.equal(b.parts.find((p) => p.key === 'entfernung').score, null);
  assert.equal(b.parts.find((p) => p.key === 'preis').score, null);
  assert.equal(b.parts.find((p) => p.key === 'laufleistung').effWeight, 33.3);
});

test('Marktpreis-Schätzung aus den Treffern', () => {
  const list = [];
  for (let i = 0; i < 40; i++) {
    const age = 1 + (i % 10);
    const km = 15000 * age + (i % 3) * 10000;
    const ps = [90, 116, 150][i % 3];
    list.push({ id: `t:${i}`, price: Math.round(40000 * Math.exp(-0.11 * age - 0.15 * km / 100000) * (ps / 116) ** 0.6), firstReg: `${2026 - age}-06`, mileage: km, ps });
  }
  list.push({ id: 't:x', price: 999999, firstReg: '2020-06', mileage: 90000, ps: 116 }); // Ausreißer
  const m = marktModell(list, BNOW);
  const probe = { firstReg: '2021-06', mileage: 80000, ps: 116 };
  const soll = 40000 * Math.exp(-0.11 * 5 - 0.15 * 0.8);
  assert.ok(Math.abs(m.predict(probe).price / soll - 1) < 0.05, `${m.predict(probe).price} vs ${soll}`);
  assert.ok(m.predict({ firstReg: '2021-06', mileage: 80000 }).price > 0, 'auch ohne PS');
  marktpreise(list, BNOW);
  assert.ok(list[0].marketPrice > 0 && list[0].marketN >= 10);
  assert.equal(marktModell(list.slice(0, 5), BNOW), null, 'zu wenige Treffer');
});

test('Bewertung: Erklärtext nennt alle Bereiche mit Gewicht', () => {
  const text = JSON.stringify(erklaerung());
  for (const b of BEREICHE) assert.ok(text.includes(`${b.label} – ${b.weight} %`), b.label);
  assert.match(text, /50\.000 km → 95/);
});

test('Excel: Bewertung als Spalte und im Vergleich', () => {
  const a = { ...car(), url: 'https://www.autoscout24.de/angebote/a', source: 'autoscout' };
  const b = { ...car({ id: 'x:2', price: 18000 }), url: 'https://www.autoscout24.de/angebote/b', source: 'autoscout' };
  const buf = exportXlsx([{ listing: a }, { listing: b }], { now: BNOW });
  const s1 = unzipEntry(buf, 'xl/worksheets/sheet1.xml');
  assert.match(s1, /Bewertung \(0–100\)/);
  assert.match(s1, /Marktpreis \(Schätzung\)/);
  const s2 = unzipEntry(buf, 'xl/worksheets/sheet2.xml');
  assert.match(s2, /Preis im Marktvergleich \(35 %\)/);
  assert.match(s2, /s="9"><v>\d+<\/v>/, 'beste Punktzahl grün und als Zahl');
});

// ---------- Mehrere Fahrzeuge / Ausschlüsse ----------
test('Fahrzeuge lesen: mehrere, Komma-Modelle, alte Adressen', () => {
  const c = crit({ fz: 'volkswagen:Golf, Polo|skoda:Octavia|bmw:|unbekannt:Model 3|volkswagen:golf', ohneFz: 'fiat:|volkswagen:Polo' });
  assert.deepEqual(c.fahrzeuge, [
    { marke: 'volkswagen', modell: 'Golf' }, { marke: 'volkswagen', modell: 'Polo' }, { marke: 'skoda', modell: 'Octavia' },
    { marke: 'bmw', modell: '' }, { marke: '', modell: 'Model 3' },
  ]);
  assert.equal(c.marke, 'volkswagen');
  assert.equal(c.modell, 'Golf');
  assert.deepEqual(c.ohneFz, [{ marke: 'fiat', modell: '' }, { marke: 'volkswagen', modell: 'Polo' }]);
  assert.deepEqual(crit({ marke: 'bmw', modell: '3er' }).fahrzeuge, [{ marke: 'bmw', modell: '3er' }]);
  assert.equal(parseFahrzeuge(Array.from({ length: 20 }, (_, i) => `:M${i}`).join('|')).length, 8);
});

test('Baureihen und Marken im Titel erkennen', () => {
  assert.ok(cm('BMW 320d Touring', '3er') && cm('BMW M340i', '3er') && !cm('BMW 520d', '3er') && !cm('BMW X3 30d', '3er'));
  assert.ok(cm('Mercedes ML 350', 'ML-Klasse') && cm('Mercedes-Benz C220d', 'C-Klasse') && !cm('Mercedes-Benz GLC 300', 'C-Klasse'));
  assert.ok(matchesMake({ title: 'VW Golf 7' }, 'volkswagen'));
  assert.ok(matchesMake({ title: 'Mercedes-Benz C 200' }, 'mercedes_benz'));
  assert.ok(matchesMake({ title: 'Land Rover Defender' }, 'land_rover'));
  assert.ok(!matchesMake({ title: 'Golf mit Smart Key' }, 'smart'));
  assert.ok(matchesMake({ title: 'x', make: 'Fiat' }, 'fiat'));
});

test('Ausschlüsse: ganze Marke, Modell, Titel ohne Marke', () => {
  const gti = { marke: 'volkswagen', modell: 'Golf GTI' };
  assert.ok(isExcluded({ title: 'Fiat 500' }, { marke: 'fiat', modell: '' }));
  assert.ok(isExcluded({ title: 'Golf 7 GTI Performance' }, gti), 'Titel ohne Marke: Modell reicht');
  assert.ok(isExcluded({ title: 'VW Golf GTI' }, gti));
  assert.ok(!isExcluded({ title: 'Peugeot 208 GTi Golf-Paket' }, gti), 'andere Marke im Titel');
  assert.ok(!isExcluded({ title: 'VW Golf 7 TSI' }, gti));
  const list = [{ title: 'Fiat Tipo', price: 5 }, { title: 'Opel Astra', price: 5 }, { title: 'VW Golf GTI', price: 5 }];
  assert.deepEqual(applyFilters(list, crit({ ohneFz: 'fiat:|volkswagen:Golf GTI' })).map((l) => l.title), ['Opel Astra']);
});

test('runSearch: mehrere Fahrzeuge je Portal, gruppiert, mit Einzel-Links', async () => {
  const urls = [];
  const fetch = async (url) => {
    const u = String(url);
    urls.push(u);
    if (u.includes('autoscout24.de/lst/volkswagen/golf')) return new Response(asPage([asListing({ id: 'g1' })], { numberOfPages: 1 }));
    if (u.includes('autoscout24.de/lst/skoda/octavia')) return new Response(asPage([asListing({ id: 'o1', make: 'Skoda', model: 'Octavia' }), asListing({ id: 'g1' })], { numberOfPages: 1 }));
    throw new Error(`unerwartet: ${u}`);
  };
  const d = await runSearch(crit({ fz: 'volkswagen:Golf|skoda:Octavia' }), ['autoscout'], { fetch });
  const as = d.sources[0];
  assert.equal(as.parts.length, 2);
  assert.deepEqual(as.parts.map((p) => [p.label, p.ok, p.count]), [['Volkswagen Golf', true, 1], ['Škoda Octavia', true, 2]]);
  assert.equal(as.count, 3);
  assert.deepEqual(d.listings.map((l) => [l.id, l.group]), [['autoscout:g1', 'Volkswagen Golf'], ['autoscout:o1', 'Škoda Octavia']], 'doppelte Anzeige nur einmal');
});

test('runSearch: ohne Marke mit Filtern; mobile.de wird dann übersprungen', async () => {
  const fetch = async (url) => {
    const u = String(url);
    if (u.includes('autoscout24.de/lst?')) return new Response(asPage([asListing({ id: 'k1' }), asListing({ id: 'f1', make: 'Fiat', model: 'Tipo' })], { numberOfPages: 1 }));
    throw new Error(`unerwartet: ${u}`);
  };
  const d = await runSearch(crit({ karosserie: 'kombi', ohneFz: 'fiat:' }), ['autoscout', 'mobile'], { fetch });
  assert.deepEqual(d.listings.map((l) => l.id), ['autoscout:k1']);
  const mo = d.sources.find((s) => s.id === 'mobile');
  assert.equal(mo.blocked, true);
  assert.match(mo.error, /nur mit Marke/);
});

test('AutoScout24: Modellpfad-Alternativen für Baureihen', () => {
  assert.deepEqual(autoscout.modelSlugs('GLC-Klasse'), ['glc-klasse', 'glc', 'glc-class']);
  assert.deepEqual(autoscout.modelSlugs('ML-Klasse'), ['ml-klasse', 'ml', 'm-klasse']);
  assert.deepEqual(autoscout.modelSlugs('Golf'), ['golf']);
});

test('Ausstattung: Portal-Filter in den Adressen', () => {
  const c = crit({ marke: 'volkswagen', ausstattung: 'panorama,sitzheizung,schiebedach,scheckheft,quatsch' });
  assert.deepEqual(c.ausstattung, ['panorama', 'sitzheizung', 'schiebedach', 'scheckheft']);
  assert.equal(new URL(autoscout.buildUrl(c)).searchParams.get('eq'), '50,34,4');
  const ka = kleinanzeigen.buildUrl(c);
  assert.ok(ka.endsWith('+autos.sunroof_b:true+autos.seat_heating_b:true+autos.full_service_history_b:true'), ka);
  assert.equal(ka.match(/sunroof_b/g).length, 1);
});

test('Ausstattung: Textprüfung, wo das Portal nicht filtert', () => {
  const as = { source: 'autoscout', title: 'VW Golf', description: '' };
  const ka = { source: 'kleinanzeigen', title: 'VW Golf 7', description: 'Navi, Sitzheizung' };
  const mo = { source: 'mobile', title: 'VW Golf Panoramadach', description: '' };
  assert.ok(hatAusstattung(as, ['standheizung', 'panorama']));      // AutoScout filtert beides selbst
  assert.ok(hatAusstattung(ka, ['sitzheizung']));
  assert.ok(hatAusstattung(ka, ['standheizung']));                  // per Suchwort bei Kleinanzeigen gesucht
  assert.ok(!hatAusstattung(ka, ['acc']));                          // dafür gibt es weder Filter noch Suchwort
  assert.ok(hatAusstattung({ ...ka, description: 'ACC, Navi' }, ['acc']));
  assert.ok(hatAusstattung(mo, ['panorama']));
  assert.ok(!hatAusstattung(mo, ['ahk']));
  assert.ok(hatAusstattung({ ...mo, equipment: ['Anhängerkupplung'] }, ['ahk']));
  assert.ok(!hatAusstattung({ source: 'autoscout' }, ['scheckheft']));
  assert.equal(af([as, ka, mo], { ausstattung: ['standheizung'] }).length, 2);
});

test('Kleinanzeigen: Ausstattung als Suchwort, keine Treffer sind kein Fehler', async () => {
  const urls = [];
  const fetch = async (u) => { urls.push(String(u)); return new Response('<html>Es wurden leider keine Ergebnisse für „x“ gefunden.</html>'); };
  const r = await kleinanzeigen.search(crit({ ausstattung: 'standheizung,leder,navi' }), null, { fetch });
  assert.deepEqual(r.listings, []);
  assert.equal(r.total, 0);
  assert.match(urls[0], /\/standheizung-leder\/k0c216\+autos\.navi_b:true/);
});
