// Gemeinsame Merkliste: liegt als JSON-Datei auf dem Server (im Home-Assistant-Add-on unter /data,
// das bei Updates erhalten bleibt). Alle Benutzer und Geräte sehen dieselbe Liste.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';

const ID_RE = /^[a-z0-9]+:[\w-]{1,40}$/;
const MAX_ITEMS = 500;

const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const httpsOrNull = (v) => (typeof v === 'string' && /^https:\/\//.test(v) ? v.slice(0, 1000) : null);

/** Nur bekannte Felder übernehmen und prüfen – die Daten kommen vom Browser */
export function cleanListing(l = {}) {
  return {
    id: str(l.id, 60),
    source: str(l.source, 30),
    title: str(l.title, 300),
    url: httpsOrNull(l.url),
    price: numOrNull(l.price),
    priceText: str(l.priceText, 60),
    area: numOrNull(l.area),
    rooms: numOrNull(l.rooms),
    address: str(l.address, 200),
    lat: numOrNull(l.lat),
    lon: numOrNull(l.lon),
    image: httpsOrNull(l.image),
    published: str(l.published, 40) || null,
    publishedText: str(l.publishedText, 40),
    private: !!l.private,
    provider: str(l.provider, 120),
    tags: Array.isArray(l.tags) ? l.tags.slice(0, 6).map((t) => str(t, 30)) : [],
    angebot: l.angebot === 'kauf' ? 'kauf' : 'miete',
    objekt: l.objekt === 'haus' ? 'haus' : 'wohnung',
  };
}

export function createMerkliste(file) {
  let items = null; // id → { listing, note, addedAt, addedBy, noteBy, noteAt }
  let queue = Promise.resolve();

  async function load() {
    if (items) return items;
    try {
      const data = JSON.parse(await readFile(file, 'utf8'));
      items = data && typeof data.items === 'object' ? data.items : {};
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn(`Merkliste konnte nicht gelesen werden (${e.message}) – starte leer`);
      items = {};
    }
    return items;
  }

  // Schreiben über temporäre Datei + rename: die Datei ist nie halb geschrieben
  async function save() {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify({ version: 1, items }, null, 1));
    await rename(tmp, file);
  }

  // Änderungen nacheinander ausführen, damit sich gleichzeitige Klicks nicht überschreiben
  function change(fn) {
    const run = queue.then(async () => {
      await load();
      const result = fn(items);
      await save();
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    async list() { return { ...(await load()) }; },

    /** Angebot merken (oder Notiz ändern). note === undefined lässt die Notiz unverändert. */
    async upsert(id, { listing, note } = {}, user = '') {
      if (!ID_RE.test(id)) throw Object.assign(new Error('Ungültige Angebots-ID'), { status: 400 });
      return change((all) => {
        const now = new Date().toISOString();
        const cur = all[id];
        if (!cur) {
          if (Object.keys(all).length >= MAX_ITEMS) throw Object.assign(new Error(`Die Merkliste ist voll (${MAX_ITEMS} Einträge).`), { status: 400 });
          if (!listing) throw Object.assign(new Error('Angebotsdaten fehlen'), { status: 400 });
          all[id] = { listing: { ...cleanListing(listing), id }, note: '', addedAt: now, addedBy: str(user, 80) };
        }
        if (note !== undefined) {
          all[id].note = str(note, 1000).trim();
          all[id].noteBy = str(user, 80);
          all[id].noteAt = now;
        }
        return all[id];
      });
    },

    async remove(id) {
      return change((all) => { delete all[id]; return true; });
    },
  };
}

/** Name des angemeldeten Benutzers, den Home Assistant über Ingress mitschickt */
export function userFrom(req) {
  const h = req.headers;
  const raw = str(h['x-remote-user-display-name'] || h['x-remote-user-name'] || '', 80);
  // Node liest Header als Latin-1; Umlaute kommen als UTF-8-Bytes an ("JÃ¼rgen" → "Jürgen")
  const utf8 = Buffer.from(raw, 'latin1').toString('utf8');
  return utf8.includes('\uFFFD') ? raw : utf8;
}
