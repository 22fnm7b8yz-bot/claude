#!/usr/bin/env node
// Wohnungssuche – kleiner Server ohne Abhängigkeiten (Node 18+).
// Fragt die Portale ab (Browser dürfen das wegen CORS nicht direkt) und liefert die Oberfläche aus.
//
//   node wohnungen/server.js            → http://localhost:8090
//   PORT=3000 node wohnungen/server.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readCriteria, applyFilters, mergeDuplicates, sortListings } from './lib/common.js';
import { geocode } from './lib/geo.js';
import * as immoscout from './lib/immoscout.js';
import * as kleinanzeigen from './lib/kleinanzeigen.js';
import { createMerkliste, userFrom } from './lib/merkliste.js';
import { createBenutzerDaten, userIdFrom } from './lib/benutzer.js';
import { exportXlsx, createExportStore } from './lib/export.js';
import { existsSync } from 'node:fs';

export const SOURCES = { [immoscout.id]: immoscout, [kleinanzeigen.id]: kleinanzeigen };

const DIR = path.dirname(fileURLToPath(import.meta.url));
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/lib/common.js': ['lib/common.js', 'text/javascript; charset=utf-8'],
};

// Gemeinsame Merkliste: im Home-Assistant-Add-on unter /data (bleibt bei Updates erhalten)
const DATA_DIR = process.env.DATA_DIR || (existsSync('/data') ? '/data' : path.join(DIR, 'data'));

const CACHE_MS = 5 * 60e3;
const TIMEOUT_MS = 25e3;
const cache = new Map();

/** Alle gewählten Portale parallel abfragen; ein Fehler bei einem Portal stoppt die anderen nicht */
export async function runSearch(c, sourceIds, { fetch = globalThis.fetch, geocoder = geocode } = {}) {
  if (!c.ort) throw Object.assign(new Error('Bitte einen Ort oder eine PLZ eingeben.'), { status: 400 });
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const geo = await geocoder(c.ort, { fetch, signal });
  if (!geo) throw Object.assign(new Error(`Ort „${c.ort}“ wurde nicht gefunden.`), { status: 404 });

  const ids = sourceIds.filter((s) => SOURCES[s]);
  const results = await Promise.all(ids.map(async (sid) => {
    const src = SOURCES[sid];
    const started = Date.now();
    try {
      const r = await src.search(c, geo, { fetch, signal });
      return { id: sid, name: src.name, ok: true, count: r.listings.length, total: r.total, url: r.url, ms: Date.now() - started, listings: r.listings };
    } catch (e) {
      const msg = e.name === 'TimeoutError' ? 'Zeitüberschreitung' : e.message;
      console.warn(`[${sid}] ${msg}`);
      return { id: sid, name: src.name, ok: false, error: msg, count: 0, ms: Date.now() - started, listings: [] };
    }
  }));

  const merged = mergeDuplicates(results.flatMap((r) => r.listings));
  const listings = sortListings(applyFilters(merged, c), 'neu');
  return {
    criteria: c,
    location: { label: geo.label, lat: geo.lat, lon: geo.lon, city: geo.city },
    sources: results.map(({ listings: _, ...r }) => r),
    listings,
    fetchedAt: new Date().toISOString(),
  };
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req, limit = 100e3) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw Object.assign(new Error('Anfrage zu groß'), { status: 413 });
  }
  try { return body ? JSON.parse(body) : {}; } catch { throw Object.assign(new Error('Ungültiges JSON'), { status: 400 }); }
}

export function createServer({
  merkliste = createMerkliste(path.join(DATA_DIR, 'merkliste.json')),
  benutzer = createBenutzerDaten(path.join(DATA_DIR, 'benutzer')),
  exports = createExportStore(),
} = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      // Excel-Export: Auswahl per POST schicken, Datei danach per GET (normaler Download-Link) holen
      if (url.pathname === '/api/export' && req.method === 'POST') {
        const { items } = await readJson(req, 5e6);
        if (!Array.isArray(items) || !items.length) return send(res, 400, { error: 'Keine Angebote ausgewählt' });
        const filename = `wohnungen-${new Date().toISOString().slice(0, 10)}.xlsx`;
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
      // Gespeicherte Suchen, ausgeblendete und gesehene Angebote – pro Home-Assistant-Benutzer
      if (url.pathname === '/api/benutzer') {
        const id = userIdFrom(req);
        if (req.method === 'GET') return send(res, 200, { ...(await benutzer.get(id)), user: userFrom(req) });
        if (req.method === 'PUT') return send(res, 200, await benutzer.put(id, await readJson(req, 1e6)));
        return send(res, 405, { error: 'Methode nicht erlaubt' });
      }
      if (url.pathname === '/api/merkliste' && req.method === 'GET') {
        return send(res, 200, { items: await merkliste.list(), user: userFrom(req) });
      }
      const m = url.pathname.match(/^\/api\/merkliste\/([^/]+)$/);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (req.method === 'PUT') {
          const item = await merkliste.upsert(id, await readJson(req), userFrom(req));
          return send(res, 200, { item, items: await merkliste.list() });
        }
        if (req.method === 'DELETE') {
          await merkliste.remove(id);
          return send(res, 200, { items: await merkliste.list() });
        }
        return send(res, 405, { error: 'Methode nicht erlaubt' });
      }
      if (url.pathname === '/api/search') {
        const c = readCriteria((k) => url.searchParams.get(k));
        const sources = (url.searchParams.get('quellen') || Object.keys(SOURCES).join(',')).split(',');
        const key = JSON.stringify([c, sources.sort()]);
        const hit = cache.get(key);
        if (hit && Date.now() - hit.at < CACHE_MS && url.searchParams.get('frisch') !== '1') return send(res, 200, hit.data);
        const data = await runSearch(c, sources);
        if (data.sources.some((s) => s.ok)) cache.set(key, { at: Date.now(), data });
        return send(res, 200, data);
      }
      if (url.pathname === '/api/quellen') {
        return send(res, 200, Object.values(SOURCES).map((s) => ({ id: s.id, name: s.name })));
      }
      const file = STATIC[url.pathname];
      if (file) return send(res, 200, await readFile(path.join(DIR, file[0])), file[1]);
      send(res, 404, { error: 'Nicht gefunden' });
    } catch (e) {
      send(res, e.status || 500, { error: e.message || 'Fehler' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8090;
  const host = process.env.HOST || '127.0.0.1';
  createServer().listen(port, host, () => {
    console.log(`Wohnungssuche läuft: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  });
}
