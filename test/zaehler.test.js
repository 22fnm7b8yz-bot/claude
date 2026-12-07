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
  // Abrechnungswert vom Zähler in den Vertrag übertragen
  assert.equal(n.contracts[0].factor, 10.8);
  assert.equal(n.meters[0].factor, 10.5);
  assert.equal(n.readings.length, 1);
  assert.equal(n.readings[0].value, 12.5);
  assert.equal(n.contracts[0].end, '2026-12-31');
  assert.match(toCsv(n), /Gas Keller;Gas;;02\.01\.2026;12,500;m³/);
});

// ---------- Server (Raspberry Pi / Home-Assistant-Add-on) ----------

import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../zaehler/server.js';
import { haClient, createNotifier, serviceName } from '../zaehler/notify.js';

/** Simuliertes Home Assistant: merkt sich gesendete Benachrichtigungen. */
function fakeHa({ fail = false } = {}) {
  const sent = [];
  const fetch = async (url, opts) => {
    if (url.endsWith('/services') && opts.method === 'GET') {
      return new Response(JSON.stringify([
        { domain: 'light', services: { turn_on: {} } },
        { domain: 'notify', services: { notify: {}, mobile_app_pixel_7: {}, send_message: {}, mobile_app_iphone_von_anna: {} } },
      ]));
    }
    const m = url.match(/\/services\/notify\/(\w+)$/);
    if (m && opts.method === 'POST') {
      if (fail) return new Response('Service not found', { status: 400 });
      sent.push({ service: m[1], auth: opts.headers.Authorization, ...JSON.parse(opts.body) });
      return new Response('[]');
    }
    return new Response('nope', { status: 404 });
  };
  return { sent, client: haClient({ url: 'http://supervisor/core/api', token: 'geheim', fetch }) };
}

test('Home Assistant: Geräte auflisten und Benachrichtigung senden', async () => {
  const { sent, client } = fakeHa();
  const list = await client.services();
  assert.deepEqual(list.map((s) => s.id), ['mobile_app_iphone_von_anna', 'mobile_app_pixel_7', 'notify']);
  assert.equal(serviceName('mobile_app_pixel_7'), 'Pixel 7');
  await client.send('mobile_app_pixel_7', { title: 'T', message: 'M' });
  assert.deepEqual(sent[0], { service: 'mobile_app_pixel_7', auth: 'Bearer geheim', title: 'T', message: 'M' });
  await assert.rejects(client.send('../x', { title: '', message: '' }), /Ungültiger Dienst/);
  assert.equal(haClient({}).available, false);
});

test('Geplante Benachrichtigung wird zur Zeit gesendet und übersteht Neustart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'zaehler-'));
  const { sent, client } = fakeHa();
  let clock = Date.parse('2026-12-06T10:00:00Z');
  const file = join(dir, 'n.json');
  const n1 = createNotifier({ file, ha: client, now: () => clock });
  const job = await n1.schedule({ service: 'mobile_app_pixel_7', at: '2026-12-06T10:30:00Z', title: 'Test', message: 'Hallo' });
  assert.equal(job.status, 'planned');
  await n1.tick();
  assert.equal(sent.length, 0);
  // „Neustart“: neuer Notifier liest die Datei
  clock = Date.parse('2026-12-06T10:30:05Z');
  const n2 = createNotifier({ file, ha: client, now: () => clock });
  await n2.tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message, 'Hallo');
  assert.equal((await n2.list())[0].status, 'sent');
  // sofort senden, mit Fehler von Home Assistant
  const bad = createNotifier({ file: join(dir, 'b.json'), ha: fakeHa({ fail: true }).client, now: () => clock });
  const j = await bad.schedule({ service: 'mobile_app_x', at: clock });
  assert.equal(j.status, 'failed');
  assert.match(j.error, /400/);
  await assert.rejects(bad.schedule({ service: '', at: clock }), /Gerät/);
});

test('Server: Daten, Fotos und Benachrichtigungen über die API', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'zaehler-'));
  const { sent, client } = fakeHa();
  const server = createServer({ dataDir: dir, ha: client }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const j = async (p, opts) => { const r = await fetch(base + p, opts); return { status: r.status, body: await r.json() }; };
  const put = (p, body) => j(p, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.deepEqual((await j('/api/info')).body, { server: true, homeAssistant: true });
    assert.deepEqual((await j('/api/state')).body, { rev: 0, data: null });
    assert.equal((await put('/api/state', { rev: 0, data: { readings: [1] } })).body.rev, 1);
    const conflict = await put('/api/state', { rev: 0, data: { readings: [2] } }); // altes Gerät
    assert.equal(conflict.status, 409);
    assert.deepEqual(conflict.body.data, { readings: [1] });
    assert.equal((await put('/api/state', { rev: 1, data: { readings: [1, 2] } })).body.rev, 2);

    const img = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    assert.equal((await fetch(`${base}/api/photos/abc123`, { method: 'PUT', body: img })).status, 200);
    assert.deepEqual(Buffer.from(await (await fetch(`${base}/api/photos/abc123`)).arrayBuffer()), img);
    assert.deepEqual((await j('/api/photos')).body, ['abc123']);
    assert.equal((await fetch(`${base}/api/photos/..%2Fstate`)).status, 400);
    await fetch(`${base}/api/photos/abc123`, { method: 'DELETE' });
    assert.equal((await fetch(`${base}/api/photos/abc123`)).status, 404);

    assert.equal((await j('/api/notify/services')).body[0].id, 'mobile_app_iphone_von_anna');
    const now = await j('/api/notify', { method: 'POST', body: JSON.stringify({ service: 'mobile_app_pixel_7', at: Date.now(), message: 'Jetzt' }) });
    assert.equal(now.body.status, 'sent');
    assert.equal(sent[0].message, 'Jetzt');
    const later = await j('/api/notify', { method: 'POST', body: JSON.stringify({ service: 'mobile_app_pixel_7', at: Date.now() + 3600e3 }) });
    assert.equal(later.body.status, 'planned');
    assert.equal((await j('/api/notify')).body.jobs.length, 2);
    await fetch(`${base}/api/notify/${later.body.id}`, { method: 'DELETE' });
    assert.equal((await j('/api/notify')).body.jobs.length, 1);

    assert.equal((await fetch(`${base}/`)).headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal((await fetch(`${base}/server.js`)).status, 404); // Server-Code wird nicht ausgeliefert
  } finally {
    server.close();
  }
});

// ---------- Erinnerung vor Vertragsende ----------

import { reminderDate, zonedTime, dueReminders, reminderKey, reminderText, normalizeReminder, nextCheckAt,
  parseNotice, noticeDeadline, noticeText, relevantContract } from '../zaehler/lib.js';

const contractState = (reminder, extra = {}, contract = {}) => normalizeState({
  meters: [{ id: 'strom', type: 'strom', name: 'Strom' }],
  contracts: [{ id: 'c1', meterId: 'strom', provider: 'Stadtwerke', start: '2026-01-01', end: '2026-12-31', reminder, ...contract }],
  settings: { notifyService: 'mobile_app_pixel_7', timeZone: 'Europe/Berlin', ...extra },
});

test('Erinnerung: Termin, Zeitzone und Standardwerte', () => {
  assert.deepEqual(normalizeReminder(undefined), { enabled: true, days: 30 });
  assert.deepEqual(normalizeReminder({ enabled: false, days: '30' }), { enabled: false, days: 30 });
  const st = contractState({ days: 30 });
  assert.equal(st.settings.checkTime, '09:00');
  assert.equal(reminderDate(st.contracts[0]), '2026-12-01');
  assert.equal(new Date(zonedTime('2026-12-01', '08:15', 'Europe/Berlin')).toISOString(), '2026-12-01T07:15:00.000Z');
  assert.equal(new Date(zonedTime('2026-07-01', '08:15', 'Europe/Berlin')).toISOString(), '2026-07-01T06:15:00.000Z');
  const { title, message } = reminderText(st, st.contracts[0], '2026-12-01');
  assert.match(title, /Strom \(Stadtwerke\): Vertrag endet bald/);
  assert.match(message, /31\.12\.2026 – in 31 Tagen\. Jetzt/);
});

test('Kündigungsfrist: lesen, Kündigungstermin, Erinnerung davor', () => {
  assert.deepEqual(parseNotice('3 Monate zum Laufzeitende'), { n: 3, unit: 'monate' });
  assert.deepEqual(parseNotice('6 Wochen'), { n: 6, unit: 'wochen' });
  assert.deepEqual(parseNotice('14 Tage'), { n: 14, unit: 'tage' });
  assert.deepEqual(parseNotice('1 Jahr'), { n: 12, unit: 'monate' });
  assert.equal(parseNotice('jederzeit'), null);
  // alter Freitext wird übernommen
  const st = contractState({ days: 30 }, {}, { notice: '3 Monate zum Laufzeitende' });
  const c = st.contracts[0];
  assert.deepEqual(c.noticePeriod, { n: 3, unit: 'monate' });
  assert.equal(noticeDeadline(c), '2026-09-30');
  assert.equal(reminderDate(c), '2026-08-31');
  assert.equal(noticeText(c), '3 Monate zum Vertragsende');
  assert.equal(noticeDeadline({ end: '2026-12-31', noticePeriod: { n: 2, unit: 'wochen' } }), '2026-12-17');
  assert.equal(noticeDeadline({ end: '2026-12-31', noticePeriod: { n: 1, unit: 'monate' } }), '2026-11-30');
  assert.equal(normalizeState({ meters: [{ id: 's', type: 'strom' }], contracts: [{ meterId: 's', start: '2026-01-01', noticePeriod: { n: 0, unit: 'monate' } }] }).contracts[0].noticePeriod, null);
  const { title, message } = reminderText(st, c, '2026-08-31');
  assert.match(title, /Kündigungsfrist läuft ab/);
  assert.match(message, /Kündigen bis spätestens 30\.09\.2026 – noch 31 Tage \(Frist 3 Monate zum Vertragsende am 31\.12\.2026\)/);
  // fällig ab Erinnerungstag, nach dem Kündigungstermin nicht mehr
  const at = (iso) => Date.parse(iso);
  assert.equal(dueReminders(st, at('2026-08-31T07:00:00Z'), new Set()).length, 1);
  assert.equal(dueReminders(st, at('2026-10-01T07:00:00Z'), new Set()).length, 0);
});

test('Erinnerung: relevanter Vertrag eines Zählers', () => {
  const st = normalizeState({ meters: [{ id: 'g', type: 'gas' }], contracts: [
    { id: 'alt', meterId: 'g', start: '2025-01-01', end: '2025-12-31' },
    { id: 'jetzt', meterId: 'g', start: '2026-01-01', end: '2026-12-31' },
    { id: 'neu', meterId: 'g', start: '2027-01-01', end: '2027-12-31' }] });
  assert.equal(relevantContract(st, 'g', '2026-05-01').id, 'jetzt');
  assert.equal(relevantContract(st, 'g', '2024-05-01').id, 'alt');
  assert.equal(relevantContract(st, 'g', '2028-05-01').id, 'neu');
  assert.equal(relevantContract(st, 'x', '2026-05-01'), null);
});

test('Erinnerung: fällig erst ab Termin, nur einmal, nicht nach Vertragsende, nicht wenn aus', () => {
  const st = contractState({ days: 30 });
  const at = (iso) => Date.parse(iso);
  assert.equal(dueReminders(st, at('2026-12-01T07:59:00Z'), new Set()).length, 0); // 08:59 in Berlin
  assert.equal(dueReminders(st, at('2026-12-01T08:00:00Z'), new Set()).length, 1);
  assert.equal(dueReminders(st, at('2026-12-01T08:00:00Z'), new Set([reminderKey(st.contracts[0])])).length, 0);
  assert.equal(dueReminders(st, at('2027-01-01T10:00:00Z'), new Set()).length, 0); // Vertrag vorbei
  assert.equal(dueReminders(contractState({ enabled: false }), at('2026-12-15T10:00:00Z'), new Set()).length, 0);
  // Termin geändert → neuer Schlüssel → erneut fällig
  const st2 = contractState({ days: 20 });
  assert.notEqual(reminderKey(st2.contracts[0]), reminderKey(st.contracts[0]));
});

test('Tägliche Prüfung: nächster Termin zur Prüfzeit in der Zeitzone', () => {
  const s = { timeZone: 'Europe/Berlin', checkTime: '09:00' };
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(iso(nextCheckAt(s, Date.parse('2026-12-01T07:00:00Z'))), '2026-12-01T08:00:00.000Z'); // 08:00 → heute 09:00
  assert.equal(iso(nextCheckAt(s, Date.parse('2026-12-01T08:00:00Z'))), '2026-12-02T08:00:00.000Z'); // genau 09:00 → morgen
  assert.equal(iso(nextCheckAt(s, Date.parse('2026-12-01T23:30:00Z'))), '2026-12-02T08:00:00.000Z'); // 00:30 Ortszeit
  assert.equal(iso(nextCheckAt({ ...s, checkTime: '18:30' }, Date.parse('2026-07-01T10:00:00Z'))), '2026-07-01T16:30:00.000Z');
  const st = contractState({ days: 30 }, { checkTime: '18:00' });
  assert.equal(dueReminders(st, Date.parse('2026-12-01T10:00:00Z'), new Set()).length, 0); // 11:00, Prüfzeit 18:00
  assert.equal(dueReminders(st, Date.parse('2026-12-01T17:00:00Z'), new Set()).length, 1);
});

test('Server plant die Prüfung einmal täglich', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'zaehler-'));
  const clock = Date.parse('2026-12-01T07:00:00Z');
  const server = createServer({ dataDir: dir, ha: fakeHa().client, now: () => clock }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const data = contractState({ days: 30 }, { checkTime: '07:30' });
    await fetch(`${base}/api/state`, { method: 'PUT', body: JSON.stringify({ rev: 0, data }) });
    await server.scheduleDaily();
    assert.equal(new Date(server.nextCheck).toISOString(), '2026-12-02T06:30:00.000Z'); // 07:30 Berlin ist heute schon vorbei
    assert.equal((await (await fetch(`${base}/api/reminders`)).json()).nextCheck, server.nextCheck);
  } finally {
    server.close();
  }
});

test('Server verschickt Vertragserinnerung über Home Assistant, einmal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'zaehler-'));
  const { sent, client } = fakeHa();
  let clock = Date.parse('2026-12-01T07:00:00Z');
  const server = createServer({ dataDir: dir, ha: client, now: () => clock }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const data = contractState({ days: 30 });
    await fetch(`${base}/api/state`, { method: 'PUT', body: JSON.stringify({ rev: 0, data }) });
    await server.checkReminders();
    assert.equal(sent.length, 0); // noch 08:00 in Berlin
    clock = Date.parse('2026-12-01T08:00:30Z');
    await server.checkReminders();
    await server.checkReminders();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].service, 'mobile_app_pixel_7');
    assert.match(sent[0].title, /Vertrag endet bald/);
    assert.deepEqual((await (await fetch(`${base}/api/reminders`)).json()).sent, [reminderKey(data.contracts[0])]);
    const hist = (await (await fetch(`${base}/api/notify`)).json()).jobs;
    assert.equal(hist[0].kind, 'vertrag');
    // Test-Knopf
    const t = await fetch(`${base}/api/reminders/test`, { method: 'POST', body: JSON.stringify({ contractId: 'c1' }) });
    assert.equal(t.status, 200);
    assert.match(sent[1].title, /^🧪/);
    assert.equal((await fetch(`${base}/api/reminders/test`, { method: 'POST', body: JSON.stringify({ contractId: 'x' }) })).status, 404);
  } finally {
    server.close();
  }
});

test('Gas: Faktor aus dem Vertrag, sonst geschätzt – mit Notiz', async () => {
  const { gasFactorInfo, energyBetween } = await import('../zaehler/lib.js');
  const st = normalizeState({
    meters: [{ id: 'g', type: 'gas', name: 'Gas' }],
    contracts: [
      { id: 'a', meterId: 'g', provider: 'GasAG', start: '2025-01-01', end: '2025-12-31', factor: 10, brennwert: 10.5, zustand: 0.9524 },
      { id: 'b', meterId: 'g', provider: 'Stadtwerke', start: '2026-01-01', end: '2026-06-30' }, // ohne Faktor
    ],
  });
  const [m] = st.meters;
  const a = gasFactorInfo(m, st.contracts, '2025-05-01');
  assert.equal(a.factor, 10);
  assert.equal(a.estimated, false);
  assert.match(a.note, /Brennwert 10,5 × Zustandszahl 0,9524, aus Vertrag „GasAG“ \(01\.01\.2025–31\.12\.2025\)/);
  const b = gasFactorInfo(m, st.contracts, '2026-03-01');
  assert.equal(b.estimated, true);
  assert.match(b.note, /geschätzt \(Vertrag „Stadtwerke“ .* ohne Umrechnungswert\) – Wert aus Vertrag „GasAG“/);
  const none = gasFactorInfo(m, st.contracts, '2027-03-01');
  assert.match(none.note, /kein Vertrag für diesen Zeitraum/);
  assert.equal(none.factor, 10); // zeitlich nächster Vertrag mit Faktor
  assert.match(gasFactorInfo(m, [], '2027-03-01').note, /Durchschnittswert 10,5/);
  // Zähler ohne Verträge: alter Zählerwert bleibt als Schätzung
  const legacy = normalizeState({ meters: [{ id: 'g', type: 'gas', factor: 11 }] });
  assert.equal(legacy.meters[0].factor, 11);
  assert.match(gasFactorInfo(legacy.meters[0], [], '2026-01-01').note, /früher am Zähler/);

  // kWh je Abschnitt mit dem jeweils gültigen Faktor: 1 m³/Tag über den Jahreswechsel
  const series = cumulative([R('2025-12-22', 0), R('2026-01-11', 20)]);
  const st2 = normalizeState({ meters: [{ id: 'g', type: 'gas' }], contracts: [
    { id: 'a', meterId: 'g', start: '2025-01-01', end: '2025-12-31', factor: 10 },
    { id: 'b', meterId: 'g', start: '2026-01-01', end: '2026-12-31', factor: 11 },
  ] });
  const e = energyBetween(st2.meters[0], st2.contracts, series, '2025-12-22', '2026-01-11');
  close(e.m3, 20);
  close(e.energy, 10 * 10 + 10 * 11);
  assert.equal(e.parts.length, 2);
  assert.equal(e.estimated, false);
});

test('Gas: übernommener Zählerwert ist im Vertrag als „vom Zähler übernommen“ gekennzeichnet', async () => {
  const { gasFactorInfo } = await import('../zaehler/lib.js');
  const st = normalizeState({ meters: [{ id: 'g', type: 'gas', factor: 10.9 }], contracts: [{ id: 'b', meterId: 'g', start: '2026-01-01', end: '2026-12-31' }] });
  assert.equal(st.contracts[0].factorOrigin, 'zaehler');
  assert.match(gasFactorInfo(st.meters[0], st.contracts, '2026-05-01').note, /vom Zähler übernommen/);
  // zweites Normalisieren ändert nichts mehr
  assert.deepEqual(normalizeState(st).contracts, st.contracts);
});

import { parseDateInput } from '../zaehler/lib.js';

test('Datum eintippen oder einfügen', () => {
  const t = '2026-12-07';
  assert.equal(parseDateInput('06.12.2026', t), '2026-12-06');
  assert.equal(parseDateInput(' 6.12.26 ', t), '2026-12-06');
  assert.equal(parseDateInput('06/12/2026', t), '2026-12-06');
  assert.equal(parseDateInput('06-12-2026', t), '2026-12-06');
  assert.equal(parseDateInput('2026-12-06', t), '2026-12-06');
  assert.equal(parseDateInput('2026-12-06T10:00:00Z', t), '2026-12-06');
  assert.equal(parseDateInput('06122026', t), '2026-12-06');
  assert.equal(parseDateInput('6.12.', t), '2026-12-06');
  assert.equal(parseDateInput('6.12', t), '2026-12-06');
  assert.equal(parseDateInput('Heute', t), t);
  assert.equal(parseDateInput('gestern', t), '2026-12-06');
  assert.equal(parseDateInput('31.02.2026', t), null);
  assert.equal(parseDateInput('abc', t), null);
  assert.equal(parseDateInput('', t), null);
});
