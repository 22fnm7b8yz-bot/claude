#!/usr/bin/env node
// ZählerStand – kleiner Server ohne Abhängigkeiten (Node 18+), z. B. als Home-Assistant-Add-on auf dem Raspberry Pi.
// Liefert die Oberfläche aus, speichert Zählerstände, Verträge und Fotos zentral (für alle Geräte gleich)
// und schickt Benachrichtigungen über Home Assistant an die Companion App.
//
//   node zaehler/server.js            → http://localhost:8091
//   PORT=3000 DATA_DIR=./daten node zaehler/server.js
import http from 'node:http';
import { readFile, writeFile, rename, mkdir, unlink, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { haClient, createNotifier } from './notify.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const FILES = ['index.html', 'app.js', 'lib.js', 'ocr.js', 'photos.js', 'store.js', 'style.css', 'sw.js',
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const ID_RE = /^[a-z0-9_-]{1,64}$/i;

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Anfrage zu groß'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readJson(req, limit = 5e6) {
  const body = (await readBody(req, limit)).toString('utf8');
  try { return body ? JSON.parse(body) : {}; } catch { throw Object.assign(new Error('Ungültiges JSON'), { status: 400 }); }
}
async function writeAtomic(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

export function createServer({
  dataDir = process.env.DATA_DIR || (existsSync('/data') ? '/data' : path.join(DIR, 'data')),
  ha = haClient({
    url: process.env.HA_URL || (process.env.SUPERVISOR_TOKEN ? 'http://supervisor/core/api' : ''),
    token: process.env.SUPERVISOR_TOKEN || process.env.HA_TOKEN,
  }),
  now = Date.now,
} = {}) {
  const stateFile = path.join(dataDir, 'state.json');
  const photoDir = path.join(dataDir, 'photos');
  const notifier = createNotifier({ file: path.join(dataDir, 'notifications.json'), ha, now });

  async function loadState() {
    try { return JSON.parse(await readFile(stateFile, 'utf8')); } catch { return { rev: 0, data: null }; }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    try {
      if (p === '/api/info') return send(res, 200, { server: true, homeAssistant: ha.available });

      // Zählerstände & Verträge als ein Dokument; rev verhindert, dass ein Gerät Änderungen eines anderen überschreibt
      if (p === '/api/state') {
        if (req.method === 'GET') return send(res, 200, await loadState());
        if (req.method === 'PUT') {
          const body = await readJson(req);
          const current = await loadState();
          if (body.rev !== current.rev) return send(res, 409, { error: 'Daten wurden inzwischen auf einem anderen Gerät geändert.', ...current });
          if (!body.data || typeof body.data !== 'object') return send(res, 400, { error: 'Daten fehlen' });
          const next = { rev: current.rev + 1, saved: new Date(now()).toISOString(), data: body.data };
          await writeAtomic(stateFile, JSON.stringify(next));
          return send(res, 200, { rev: next.rev });
        }
        return send(res, 405, { error: 'Methode nicht erlaubt' });
      }

      if (p === '/api/photos' && req.method === 'GET') {
        const names = existsSync(photoDir) ? await readdir(photoDir) : [];
        return send(res, 200, names.filter((n) => n.endsWith('.jpg')).map((n) => n.slice(0, -4)));
      }
      const photo = p.match(/^\/api\/photos\/([^/]+)$/);
      if (photo) {
        const id = decodeURIComponent(photo[1]);
        if (!ID_RE.test(id)) return send(res, 400, { error: 'Ungültige ID' });
        const file = path.join(photoDir, `${id}.jpg`);
        if (req.method === 'GET') {
          if (!existsSync(file)) return send(res, 404, { error: 'Foto nicht gefunden' });
          return send(res, 200, await readFile(file), 'image/jpeg');
        }
        if (req.method === 'PUT') {
          await writeAtomic(file, await readBody(req, 15e6));
          return send(res, 200, { ok: true });
        }
        if (req.method === 'DELETE') {
          await unlink(file).catch(() => {});
          return send(res, 200, { ok: true });
        }
        return send(res, 405, { error: 'Methode nicht erlaubt' });
      }

      if (p === '/api/notify/services') return send(res, 200, await ha.services());
      if (p === '/api/notify') {
        if (req.method === 'GET') return send(res, 200, { now: now(), jobs: await notifier.list() });
        if (req.method === 'POST') return send(res, 200, await notifier.schedule(await readJson(req, 10e3)));
        return send(res, 405, { error: 'Methode nicht erlaubt' });
      }
      const job = p.match(/^\/api\/notify\/([^/]+)$/);
      if (job && req.method === 'DELETE') {
        await notifier.remove(decodeURIComponent(job[1]));
        return send(res, 200, { ok: true });
      }

      const name = p === '/' ? 'index.html' : p.slice(1);
      if (FILES.includes(name)) return send(res, 200, await readFile(path.join(DIR, name)), TYPES[path.extname(name)]);
      send(res, 404, { error: 'Nicht gefunden' });
    } catch (e) {
      send(res, e.status || 500, { error: e.message || 'Fehler' });
    }
  });
  server.notifier = notifier;
  server.on('listening', () => notifier.start());
  server.on('close', () => notifier.stop());
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8091;
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.listen(port, host, () => {
    console.log(`ZählerStand läuft: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(process.env.SUPERVISOR_TOKEN || process.env.HA_TOKEN ? 'Home Assistant: verbunden über die API' : 'Home Assistant: nicht eingerichtet (Benachrichtigungen aus)');
  });
}
