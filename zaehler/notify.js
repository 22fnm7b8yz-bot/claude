// Benachrichtigungen über Home Assistant (notify.mobile_app_… → Companion App).
// Läuft im Server (Node), ohne Abhängigkeiten. Geplante Benachrichtigungen werden in einer JSON-Datei gemerkt,
// damit sie einen Neustart des Add-ons überstehen.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';

const SERVICE_RE = /^[a-z0-9_]{1,100}$/;

/**
 * Zugang zur Home-Assistant-API. Im Add-on über den Supervisor (SUPERVISOR_TOKEN, `homeassistant_api: true`),
 * sonst mit HA_URL (z. B. http://homeassistant.local:8123/api) und einem langlebigen Token in HA_TOKEN.
 */
export function haClient({ url, token, fetch = globalThis.fetch } = {}) {
  const base = String(url || '').replace(/\/+$/, '');
  const available = !!(base && token);
  const call = async (method, p, body) => {
    if (!available) throw Object.assign(new Error('Keine Verbindung zu Home Assistant eingerichtet.'), { status: 503 });
    const res = await fetch(base + p, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15e3),
    });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`Home Assistant antwortet mit ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`), { status: 502 });
    try { return text ? JSON.parse(text) : null; } catch { return text; }
  };
  return {
    available,
    /** Alle notify-Dienste, Handys (mobile_app_…) zuerst. */
    async services() {
      const all = await call('GET', '/services');
      const notify = (Array.isArray(all) ? all : []).find((d) => d.domain === 'notify');
      return Object.keys(notify?.services || {})
        .filter((id) => id !== 'send_message' && id !== 'persistent_notification')
        .map((id) => ({ id, mobile: id.startsWith('mobile_app_'), name: serviceName(id) }))
        .sort((a, b) => (b.mobile - a.mobile) || a.name.localeCompare(b.name));
    },
    async send(service, { title, message, data }) {
      if (!SERVICE_RE.test(service)) throw Object.assign(new Error('Ungültiger Dienst'), { status: 400 });
      return call('POST', `/services/notify/${service}`, { title, message, ...(data ? { data } : {}) });
    },
  };
}

/** „mobile_app_pixel_7“ → „Pixel 7“ */
export function serviceName(id) {
  const s = id.replace(/^mobile_app_/, '').replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Geplante Benachrichtigungen: speichern, zur Zeit senden, Ergebnis merken. */
export function createNotifier({ file, ha, now = Date.now, keep = 20 }) {
  let jobs = null;
  let timer = null;
  let running = Promise.resolve();

  async function load() {
    if (jobs) return jobs;
    try { jobs = JSON.parse(await readFile(file, 'utf8')); } catch { jobs = []; }
    if (!Array.isArray(jobs)) jobs = [];
    return jobs;
  }
  async function persist() {
    // Nur die letzten erledigten behalten
    const done = jobs.filter((j) => j.status !== 'planned').sort((a, b) => b.at - a.at).slice(0, keep);
    jobs = [...jobs.filter((j) => j.status === 'planned'), ...done];
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(jobs, null, 1));
    await rename(tmp, file);
  }

  async function deliver(job) {
    try {
      await ha.send(job.service, { title: job.title, message: job.message, data: { tag: `zaehler-${job.id}` } });
      Object.assign(job, { status: 'sent', sentAt: now(), error: null });
    } catch (e) {
      Object.assign(job, { status: 'failed', sentAt: now(), error: e.message });
    }
  }

  /** Fällige Benachrichtigungen senden (auch verpasste, z. B. nach einem Neustart). */
  function tick() {
    running = running.then(async () => {
      await load();
      const due = jobs.filter((j) => j.status === 'planned' && j.at <= now());
      if (!due.length) return;
      for (const j of due) await deliver(j);
      await persist();
    }).catch((e) => console.warn('[notify]', e.message));
    return running;
  }

  return {
    async list() {
      await load();
      return [...jobs].sort((a, b) => b.at - a.at);
    },
    async schedule({ service, title, message, at }) {
      if (!SERVICE_RE.test(String(service || ''))) throw Object.assign(new Error('Bitte ein Gerät auswählen.'), { status: 400 });
      const time = typeof at === 'number' ? at : Date.parse(at);
      if (!Number.isFinite(time)) throw Object.assign(new Error('Ungültiger Zeitpunkt.'), { status: 400 });
      await load();
      const job = {
        id: now().toString(36) + Math.random().toString(36).slice(2, 6),
        service,
        title: String(title || 'ZählerStand').slice(0, 200),
        message: String(message || 'Test-Benachrichtigung').slice(0, 1000),
        at: Math.max(time, 0),
        created: now(),
        status: 'planned',
      };
      jobs.push(job);
      if (job.at <= now() + 1000) await deliver(job); // „Jetzt senden“: Ergebnis gleich zurückgeben
      await persist();
      return job;
    },
    /** Bereits erledigte Sendung (z. B. Vertragserinnerung) in den Verlauf schreiben. */
    async record(entry) {
      await load();
      const job = { id: now().toString(36) + Math.random().toString(36).slice(2, 6), created: now(), at: now(), ...entry };
      jobs.push(job);
      await persist();
      return job;
    },
    async remove(id) {
      await load();
      jobs = jobs.filter((j) => j.id !== id);
      await persist();
    },
    tick,
    start(interval = 10e3) {
      if (!timer) { timer = setInterval(tick, interval); timer.unref?.(); tick(); }
    },
    stop() { clearInterval(timer); timer = null; },
  };
}
