// Daten pro Benutzer auf dem Server: gespeicherte Suchen, ausgeblendete Angebote, "gesehen"-Markierungen.
// Früher lagen sie im Browser – dort gehen sie verloren, wenn das iPhone nach Tagen ohne Nutzung
// Website-Daten löscht oder Home Assistant mal über eine andere Adresse (zuhause/unterwegs) geöffnet wird.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';

const ID_RE = /^[a-z0-9]+:[\w-]{1,40}$/;
export const LIMITS = { saved: 50, hidden: 2000, seenKeys: 12, seenIds: 1500 };

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Nur erlaubte Felder und Größen übernehmen – die Daten kommen vom Browser */
export function cleanUserData(d) {
  if (!d || typeof d !== 'object') d = {};
  const saved = (Array.isArray(d.saved) ? d.saved : [])
    .filter((s) => s && typeof s.query === 'string' && s.query)
    .slice(0, LIMITS.saved)
    .map((s) => ({
      name: str(s.name, 120) || 'Suche',
      query: str(s.query, 1500),
      lastRun: str(s.lastRun, 40) || null,
      lastCount: num(s.lastCount),
      lastNew: num(s.lastNew) || 0,
    }));
  const hidden = [...new Set((Array.isArray(d.hidden) ? d.hidden : []).filter((id) => typeof id === 'string' && ID_RE.test(id)))]
    .slice(-LIMITS.hidden);
  const seen = {};
  const entries = d.seen && typeof d.seen === 'object' && !Array.isArray(d.seen) ? Object.entries(d.seen) : [];
  for (const [key, ids] of entries.slice(-LIMITS.seenKeys)) {
    if (!Array.isArray(ids)) continue;
    seen[str(key, 200)] = ids.filter((id) => typeof id === 'string' && ID_RE.test(id)).slice(-LIMITS.seenIds);
  }
  return { saved, hidden, seen };
}

/** Benutzer-ID, die Home Assistant über Ingress mitschickt (ohne Home Assistant: "standard") */
export function userIdFrom(req) {
  const id = req.headers['x-remote-user-id'];
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : 'standard';
}

export function createBenutzerDaten(dir) {
  let queue = Promise.resolve();
  const file = (userId) => path.join(dir, `${userId}.json`);

  async function get(userId) {
    try {
      return cleanUserData(JSON.parse(await readFile(file(userId), 'utf8')));
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn(`Benutzerdaten ${userId} nicht lesbar (${e.message})`);
      return cleanUserData();
    }
  }

  // nacheinander und über temporäre Datei schreiben, damit nie eine halbe Datei entsteht
  function put(userId, data) {
    const clean = cleanUserData(data);
    const run = queue.then(async () => {
      await mkdir(dir, { recursive: true });
      const tmp = `${file(userId)}.tmp`;
      await writeFile(tmp, JSON.stringify(clean));
      await rename(tmp, file(userId));
      return clean;
    });
    queue = run.catch(() => {});
    return run;
  }

  return { get, put };
}
