import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNumber, cumulative, cumAt, consumption, intervals, periodSeries, contractReport, checkReading,
  readingCandidates, pickReading, normalizeState, monthsBetween, addMonths, toEnergy, toCsv, dailyRate,
} from '../zaehler/lib.js';

const R = (date, value, extra = {}) => ({ id: date + value, meterId: 'strom', date, value, reset: false, created: 0, note: '', ...extra });
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('Zahlen in deutscher und englischer Schreibweise', () => {
  assert.equal(parseNumber('12.345,6'), 12345.6);
  assert.equal(parseNumber('12345,6'), 12345.6);
  assert.equal(parseNumber('12345.6'), 12345.6);
  assert.equal(parseNumber('1.234.567'), 1234567);
  assert.equal(parseNumber('12 345,678'), 12345.678);
  assert.equal(parseNumber('1,234.5'), 1234.5);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('abc'), null);
});

test('Monate und Laufzeit', () => {
  assert.equal(monthsBetween('2026-01-01', '2026-12-31'), 12);
  assert.equal(monthsBetween('2026-03-15', '2027-03-14'), 12);
  assert.equal(monthsBetween('2026-01-01', '2027-12-31'), 24);
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
});

test('Verbrauchskurve, Zwischenwerte und Zählerwechsel', () => {
  const s = cumulative([R('2026-01-01', 1000), R('2026-01-11', 1100), R('2026-01-21', 50, { reset: true }), R('2026-01-31', 150)]);
  assert.deepEqual(s.map((p) => p.cum), [0, 100, 100, 200]);
  close(cumAt(s, '2026-01-06'), 50);
  assert.equal(cumAt(s, '2025-12-01'), null);
  close(consumption(s, '2026-01-01', '2026-01-31'), 200);
  close(dailyRate(s), 200 / 30);
  close(cumAt(s, '2026-02-03', { extrapolate: true }), 220);
  const iv = intervals([R('2026-01-01', 1000), R('2026-01-11', 1100)]);
  assert.equal(iv[1].delta, 100);
  assert.equal(iv[1].perDay, 10);
});

test('Verbrauch je Monat und Jahr', () => {
  // 1 kWh pro Tag
  const s = cumulative([R('2026-01-01', 0), R('2026-03-01', 59), R('2026-04-16', 105)]);
  const months = periodSeries(s);
  assert.deepEqual(months.map((m) => m.key), ['2026-01', '2026-02', '2026-03', '2026-04']);
  close(months[0].amount, 31);
  close(months[1].amount, 28);
  close(months[2].amount, 31);
  close(months[3].amount, 15);
  close(months[3].share, 0.5);
  const years = periodSeries(s, { unit: 'year' });
  assert.equal(years.length, 1);
  close(years[0].amount, 105);
});

test('Gas: Umrechnung m³ in kWh mit Faktor, Vertrag vor Zähler', () => {
  const meter = { type: 'gas', factor: 10 };
  assert.equal(toEnergy(meter, 100), 1000);
  assert.equal(toEnergy(meter, 100, { factor: 11 }), 1100);
  assert.equal(toEnergy({ type: 'strom' }, 100), 100);
});

test('Vertrag: Kosten, Abschläge und Prognose', () => {
  const meter = { type: 'strom', factor: null };
  // 10 kWh pro Tag, Vertrag 2026, 30 ct/kWh, 10 €/Monat Grundpreis, 100 € Abschlag
  const s = cumulative([R('2026-01-01', 0), R('2026-07-01', 1810)]);
  const contract = { start: '2026-01-01', end: '2026-12-31', price: 30, basePrice: 10, advance: 100, factor: null };
  const rep = contractReport(meter, contract, s, '2026-07-01');
  assert.equal(rep.months, 12);
  assert.equal(rep.status, 'running');
  close(rep.measured, 1810);
  close(rep.projected, 3650);
  close(rep.projectedCost, 3650 * 0.3 + 120);
  assert.equal(rep.advanceTotal, 1200);
  close(rep.balance, 1200 - (1095 + 120));
  assert.equal(rep.suggestedAdvance, Math.ceil((1095 + 120) / 12));
  close(rep.untilToday, 1810);
});

test('Vertrag: Prognose nutzt den Vorjahreszeitraum (Gas im Winter)', () => {
  const meter = { type: 'gas', factor: 10 };
  // Vorjahr: Jan–Jun 600 m³, Jul–Dez 300 m³ – dieses Jahr Jan–Jun wieder 600
  const s = cumulative([R('2025-01-01', 0), R('2025-07-01', 600), R('2026-01-01', 900), R('2026-07-01', 1500)]);
  const contract = { start: '2026-01-01', end: '2026-12-31', price: 10, basePrice: 0, advance: 0, factor: null };
  const rep = contractReport(meter, contract, s, '2026-07-01');
  close(rep.projected, 900, 2);
  close(rep.projectedEnergy, 9000, 20);
});

test('Prüfen: kleiner als vorher, Zählerwechsel, Ausreißer', () => {
  const list = [R('2026-01-01', 1000), R('2026-02-01', 1310)];
  assert.equal(checkReading(list, R('2026-03-01', 1200))[0].level, 'error');
  assert.equal(checkReading(list, R('2026-03-01', 5, { reset: true })).length, 0);
  assert.equal(checkReading(list, R('2026-03-01', 1590)).length, 0);
  assert.equal(checkReading(list, R('2026-03-01', 5000))[0].level, 'warn');
  assert.equal(checkReading(list, R('2026-01-15', 1400))[0].level, 'error'); // größer als späterer Stand
});

test('Texterkennung: Zählerstand aus erkanntem Text', () => {
  assert.deepEqual(readingCandidates('0 1 2 3 4 5 6', 1).map((c) => c.value), [12345.6, 123456]);
  assert.equal(pickReading('Zähler Nr 1ESY1160 \n 012345,6 kWh', { decimals: 1 }), 12345.6);
  assert.equal(pickReading('00I234O7', { decimals: 1, last: 12000 }), 12340.7);
  assert.equal(pickReading('4711\n 0 2 3 4 5 6', { decimals: 3, last: 23.1 }), 23.456);
  assert.equal(pickReading('', {}), null);
});

test('Daten normalisieren und CSV', () => {
  const st = normalizeState(null);
  assert.equal(st.meters.length, 3);
  const n = normalizeState({
    meters: [{ id: 'g', type: 'gas', name: 'Gas Keller', factor: '10,8' }, { type: 'unbekannt' }],
    readings: [{ meterId: 'g', date: '2026-01-02', value: '12,5' }, { meterId: 'x', date: '2026-01-01', value: 1 }],
    contracts: [{ meterId: 'g', start: '2026-01-01', price: '9,5' }],
  });
  assert.equal(n.meters.length, 1);
  assert.equal(n.meters[0].factor, 10.8);
  assert.equal(n.readings.length, 1);
  assert.equal(n.readings[0].value, 12.5);
  assert.equal(n.contracts[0].end, '2026-12-31');
  assert.match(toCsv(n), /Gas Keller;Gas;;02\.01\.2026;12,500;m³/);
});
