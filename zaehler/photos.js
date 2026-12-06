// Fotos der Zählerstände: auf dem Server (Raspberry Pi), sonst in IndexedDB (localStorage wäre zu klein).
import { isRemote } from './store.js';

const DB = 'zaehlerstand';
const STORE = 'photos';
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result?.result);
    t.onerror = () => reject(t.error);
  });
}

const url = (id) => `api/photos/${encodeURIComponent(id)}`;
async function ok(res) {
  if (!res.ok) throw new Error(`Foto: Fehler ${res.status}`);
  return res;
}

export async function putPhoto(id, blob) {
  if (!isRemote()) return tx('readwrite', (s) => s.put(blob, id));
  await ok(await fetch(url(id), { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob }));
}
export async function getPhoto(id) {
  if (!isRemote()) return tx('readonly', (s) => s.get(id));
  const res = await fetch(url(id), { cache: 'no-store' });
  return res.ok ? res.blob() : null;
}
export async function deletePhoto(id) {
  if (!isRemote()) return tx('readwrite', (s) => s.delete(id));
  await fetch(url(id), { method: 'DELETE' });
}
export async function photoKeys() {
  if (!isRemote()) return tx('readonly', (s) => s.getAllKeys());
  return (await ok(await fetch('api/photos', { cache: 'no-store' }))).json();
}
export async function clearPhotos() {
  if (!isRemote()) return tx('readwrite', (s) => s.clear());
  for (const id of await photoKeys()) await deletePhoto(id);
}
/** Fotos aus dem Browser (IndexedDB) – zum Übernehmen auf den Server. */
export const localPhoto = (id) => tx('readonly', (s) => s.get(id));

/** Foto verkleinern (längste Seite 1400 px) und als JPEG speichern – reicht zum Ablesen, spart Platz. */
export async function shrink(file, maxSide = 1400) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.8));
  return { blob, canvas };
}

export const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function dataUrlToBlob(url) {
  return (await fetch(url)).blob();
}
