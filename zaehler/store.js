// Speicherort der Daten: läuft die App mit ihrem Server (Raspberry Pi / Home-Assistant-Add-on), liegen Zählerstände,
// Verträge und Fotos dort – für alle Geräte gleich. Ohne Server (z. B. GitHub Pages) bleibt alles im Browser.

let remote = false;
let rev = 0;
let info = null;
let queue = Promise.resolve();

export async function detectServer() {
  if (location.protocol === 'file:') return null;
  try {
    const res = await fetch('api/info', { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    const j = await res.json();
    if (j && j.server) { remote = true; info = j; return j; }
  } catch { /* kein Server */ }
  return null;
}

export const isRemote = () => remote;
export const serverInfo = () => info;
export const currentRev = () => rev;

export async function api(path, opts = {}) {
  const res = await fetch(path, { cache: 'no-store', ...opts });
  const type = res.headers.get('content-type') || '';
  const body = type.includes('json') ? await res.json() : await res.blob();
  if (!res.ok) throw Object.assign(new Error(body?.error || `Fehler ${res.status}`), { status: res.status, body });
  return body;
}

export async function loadRemote() {
  const j = await api('api/state');
  rev = j.rev || 0;
  return j.data;
}

/** Ganzen Datenstand speichern. Bei Konflikt (anderes Gerät war schneller) wird der Server-Stand geliefert. */
export function saveRemote(data) {
  const snapshot = JSON.stringify(data); // Stand zum Zeitpunkt des Speicherns
  queue = queue.then(async () => {
    try {
      const body = `{"rev":${rev},"data":${snapshot}}`; // rev erst hier, nach dem vorigen Speichern
      const j = await api('api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
      rev = j.rev;
      return { ok: true };
    } catch (e) {
      if (e.status === 409) { rev = e.body.rev; return { ok: false, conflict: true, data: e.body.data }; }
      return { ok: false, error: e.message };
    }
  });
  return queue;
}
