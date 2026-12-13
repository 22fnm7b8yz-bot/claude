#!/usr/bin/env node
// Autosuche – kleiner Server ohne Abhängigkeiten (Node 18+).
// Fragt die Portale ab (Browser dürfen das wegen CORS nicht direkt) und liefert die Oberfläche aus.
//
//   node autos/server.js            → http://localhost:8092
//   PORT=3000 node autos/server.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readCriteria, applyFilters, mergeDuplicates, interleave, fahrzeugLabel, MARKEN } from './lib/common.js';
import { geocode } from './lib/geo.js';
import * as autoscout from './lib/autoscout.js';
import * as kleinanzeigen from './lib/kleinanzeigen.js';
import * as mobile from './lib/mobile.js';
import { marktpreise } from './lib/bewertung.js';
import { createBenutzerDaten, userIdFrom } from './lib/benutzer.js';
import { createMerkliste, userFrom } from './lib/merkliste.js';
import { exportXlsx, createExportStore } from './lib/export.js';

export const SOURCES = { [autoscout.id]: autoscout, [kleinanzeigen.id]: kleinanzeigen, [mobile.id]: mobile };

const DIR = path.dirname(fileURLToPath(import.meta.url));
const JS = 'text/javascript; charset=utf-8';
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', JS],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/lib/common.js': ['lib/common.js', JS],
  '/lib/bewertung.js': ['lib/bewertung.js', JS],
};

// Gemeinsame Merkliste: im Home-Assistant-Add-on unter /data (bleibt bei Updates erhalten)
const DATA_DIR = process.env.DATA_DIR || (existsSync('/data') ? '/data' : path.join(DIR, 'data'));

const CACHE_MS = 5 * 60e3;
const TIMEOUT_MS = 40e3;
const cache = new Map();
const detailCache = new Map();

const fail = (status, message) => Object.assign(new Error(message), { status });

/** Höchstens n Aufgaben gleichzeitig (schont die Portale bei mehreren Fahrzeugen) */
async function pool(tasks, n) {
  const out = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (next < tasks.length) { const i = next++; out[i] = await tasks[i](); }
  }));
  return out;
}

/**
 * Alle gewählten Portale abfragen – bei mehreren Fahrzeugen jedes Fahrzeug bei jedem Portal.
 * Ein Fehler bei einem Portal stoppt die anderen nicht.
 */
export async function runSearch(c, sourceIds, { fetch = globalThis.fetch, geocoder = geocode } = {}) {
  const anyFilter = c.fahrzeuge?.length || c.stichwort || c.ort || c.preisMin || c.preisMax || c.ezMin || c.ezMax || c.kmMax
    || c.psMin || c.psMax || c.kraftstoff?.length || c.getriebe?.length || c.karosserie?.length || c.ausstattung?.length || c.ohneFz?.length;
  if (!anyFilter) throw fail(400, 'Bitte ein Fahrzeug oder mindestens einen Filter angeben.');
    const entries = c.fahrzeuge?.length ? c.fahrzeuge : [{ marke: '', modell: '' }];
  const signal = AbortSignal.timeout(TIMEOUT_MS + (entries.length - 1) * 12e3);
  let geo = null;
  if (c.ort) {
    geo = await geocoder(c.ort, { fetch, signal }).catch(() => null);
    if (!geo && !/^\d{5}$/.test(c.ort)) throw fail(404, `Ort „${c.ort}“ wurde nicht gefunden.`);
  }
  // viele Fahrzeuge → weniger Seiten je Fahrzeug, damit die Suche nicht ewig dauert
  const seiten = entries.length > 3 ? Math.min(c.seiten, 2) : c.seiten;
  const wanted = sourceIds.filter((s) => SOURCES[s]);
  const jobs = entries.flatMap((e) => wanted.map((sid) => async () => {
    const src = SOURCES[sid];
    // Ohne Marke/Modell, aber mit Suchbegriff: der Begriff dient als Modell (Freitext)
    const crit = { ...c, ...e, seiten, ...(!e.marke && !e.modell && c.stichwort ? { modell: c.stichwort } : {}) };
    const label = fahrzeugLabel(e);
    const started = Date.now();
    try {
      const r = await src.search(crit, geo, { fetch, signal });
      r.listings.forEach((l) => { l.group = label; });
      return { sid, label, ok: true, count: r.listings.length, total: r.total, url: r.url, ms: Date.now() - started, listings: r.listings };
    } catch (err) {
      const msg = err.name === 'TimeoutError' ? 'Zeitüberschreitung' : err.message;
      if (!err.skip) console.warn(`[${sid}] ${label}: ${msg}`);
      let url;
      try { url = src.buildUrl(crit, { geo }); } catch { /* ohne Link */ }
      return { sid, label, ok: false, error: msg, blocked: !!(err.blocked || err.skip), url, count: 0, ms: Date.now() - started, listings: [] };
    }
  }));
  const results = await pool(jobs, 4);

  // Je Portal zusammenfassen; bei mehreren Fahrzeugen mit Einzelergebnissen (parts)
  const sources = wanted.map((sid) => {
    const parts = results.filter((r) => r.sid === sid).map(({ listings: _, sid: __, ...r }) => r);
    const ok = parts.filter((p) => p.ok);
    return {
      id: sid,
      name: SOURCES[sid].name,
      ok: ok.length > 0,
      count: ok.reduce((a, p) => a + p.count, 0),
      total: ok.reduce((a, p) => a + (p.total || 0), 0),
      url: parts.length === 1 ? parts[0].url : undefined,
      error: ok.length ? undefined : parts[0]?.error,
      blocked: !ok.length && parts.every((p) => p.blocked),
      ms: Math.max(0, ...parts.map((p) => p.ms)),
      parts: parts.length > 1 ? parts : undefined,
    };
  });

  // Portale liefern "neueste zuerst" – abwechselnd mischen, Reihenfolge merken (Sortierung "neu");
  // dieselbe Anzeige nur einmal (Top-Anzeigen, oder ein Auto passt zu zwei gewählten Fahrzeugen)
  const ids = new Set();
  const mixed = interleave(results.map((r) => r.listings)).filter((l) => !ids.has(l.id) && ids.add(l.id));
  mixed.forEach((l, i) => { l.rank = i; });
  const listings = applyFilters(mergeDuplicates(mixed), c);
  // Marktpreis-Schätzung je Fahrzeug (Golf mit Golf vergleichen, nicht mit Octavia)
  const groups = new Map();
  for (const l of listings) groups.set(l.group, [...(groups.get(l.group) || []), l]);
  for (const g of groups.values()) marktpreise(g);
  return {
    criteria: c,
    location: geo ? { label: geo.label, lat: geo.lat, lon: geo.lon, city: geo.city } : null,
    sources,
    listings,
    fetchedAt: new Date().toISOString(),
  };
}

/** Detailseite einer Anzeige (für den Vergleich), 30 Minuten gemerkt */
export async function loadDetails(url, { fetch = globalThis.fetch } = {}) {
  const src = url.startsWith('https://www.autoscout24.de/') ? autoscout
    : url.startsWith('https://www.kleinanzeigen.de/') ? kleinanzeigen
    : url.startsWith('https://suchen.mobile.de/') ? mobile : null;
  if (!src) throw fail(400, 'Unbekanntes Portal');
  const hit = detailCache.get(url);
  if (hit && Date.now() - hit.at < 30 * 60e3) return hit.data;
  const data = await src.details(url, { fetch, signal: AbortSignal.timeout(20e3) });
  detailCache.set(url, { at: Date.now(), data });
  if (detailCache.size > 300) detailCache.delete(detailCache.keys().next().value);
  return data;
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req, limit = 100e3) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw fail(413, 'Anfrage zu groß');
  }
  try { return body ? JSON.parse(body) : {}; } catch { throw fail(400, 'Ungültiges JSON'); }
}

export function createServer({
  merkliste = createMerkliste(path.join(DATA_DIR, 'merkliste.json')),
  benutzer = createBenutzerDaten(path.join(DATA_DIR, 'benutzer')),
  exports = createExportStore(),
  fetch = globalThis.fetch,
} = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/search') {
        const c = readCriteria((k) => url.searchParams.get(k));
        const sources = (url.searchParams.get('quellen') || Object.keys(SOURCES).join(',')).split(',');
        const key = JSON.stringify([c, sources.sort()]);
        const hit = cache.get(key);
        if (hit && Date.now() - hit.at < CACHE_MS && url.searchParams.get('frisch') !== '1') return send(res, 200, hit.data);
        const data = await runSearch(c, sources, { fetch });
        if (data.sources.some((s) => s.ok)) cache.set(key, { at: Date.now(), data });
        if (cache.size > 100) cache.delete(cache.keys().next().value);
        return send(res, 200, data);
      }
      if (url.pathname === '/api/modelle') {
        const marke = url.searchParams.get('marke');
        if (!MARKEN.some(([k]) => k === marke)) return send(res, 400, { error: 'Unbekannte Marke' });
        const list = await kleinanzeigen.models(marke, { fetch, signal: AbortSignal.timeout(15e3) }).catch(() => []);
        return send(res, 200, list);
      }
      if (url.pathname === '/api/details') {
        return send(res, 200, await loadDetails(url.searchParams.get('url') || '', { fetch }));
      }
      // Excel-Export: Auswahl per POST schicken, Datei danach per GET (normaler Download-Link) holen
      if (url.pathname === '/api/export' && req.method === 'POST') {
        const { items } = await readJson(req, 5e6);
        if (!Array.isArray(items) || !items.length) return send(res, 400, { error: 'Keine Autos ausgewählt' });
        const filename = `autos-${new Date().toISOString().slice(0, 10)}.xlsx`;
        const id = exports.add(exportXlsx(items), filename);
        return send(res, 200, { url: `api/export/${id}`, filename, count: Math.min(items.length, 1000) });
      }
      const ex = url.pathname.match(/^\/api\/export\/([0-9a-f-]{36})$/);
      if (ex && req.method === 'GET') {
        const file = exports.get(ex[1]);
        if (!file) return send(res, 404, { error: 'Export abgelaufen – bitte erneut exportieren' });
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${file.filename}"`,
          'Content-Length': file.buffer.length,
          'Cache-Control': 'no-store',
        });
        return res.end(file.buffer);
      }
      // Gespeicherte Suchen und "gesehen"-Markierungen – pro Home-Assistant-Benutzer
      if (url.pathname === '/api/benutzer') {
        const id = userIdFrom(req);
        if (req.method === 'GET') return send(res, 200, { ...(await benutzer.get(id)), user: userFrom(req) });
        if (req.method === 'PUT') return send(res, 200, await benutzer.put(id, await readJson(req, 2e6)));
        return send(res, 405, { error: 'Methode nicht erlaubt' });
      }
      if (url.pathname === '/api/merkliste' && req.method === 'GET') {
        return send(res, 200, { items: await merkliste.list(), user: userFrom(req) });
      }
      const m = url.pathname.match(/^\/api\/merkliste\/([^/]+)$/);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (req.method === 'PUT') {
          const item = await merkliste.upsert(id, await readJson(req, 300e3), userFrom(req));
          return send(res, 200, { item, items: await merkliste.list() });
        }
        if (req.method === 'DELETE') {
          await merkliste.remove(id);
          return send(res, 200, { items: await merkliste.list() });
        }
        return send(res, 405, { error: 'Methode nicht erlaubt' });
      }
      const file = STATIC[url.pathname];
      if (file) return send(res, 200, await readFile(path.join(DIR, file[0])), file[1]);
      send(res, 404, { error: 'Nicht gefunden' });
    } catch (e) {
      send(res, e.status || 500, { error: e.name === 'TimeoutError' ? 'Zeitüberschreitung' : e.message || 'Fehler' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8092;
  const host = process.env.HOST || '127.0.0.1';
  createServer().listen(port, host, () => {
    console.log(`Autosuche läuft: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  });
}
