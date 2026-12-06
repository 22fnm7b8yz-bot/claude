// Ziffern vom Zählerfoto lesen – mit Tesseract.js direkt im Browser (das Bild verlässt das Gerät nicht).
// Es wird nur der markierte Ausschnitt gelesen. Die Ziffern werden freigestellt (egal ob weiß auf schwarzen
// Rollen oder dunkel auf einer Anzeige); Rahmen und Spalten zwischen den Rollen werden entfernt.

const CDN = 'https://cdn.jsdelivr.net/npm';
const TESSERACT_URL = `${CDN}/tesseract.js@5.1.1/dist/tesseract.min.js`;
const WORKER_OPTIONS = {
  workerPath: `${CDN}/tesseract.js@5.1.1/dist/worker.min.js`,
  corePath: `${CDN}/tesseract.js-core@5.1.1`,
  langPath: `${CDN}/@tesseract.js-data/eng@1.0.0/4.0.0_best_int`,
};

let workerPromise = null;
let progressCb = () => {};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Texterkennung konnte nicht geladen werden (offline?)'));
    document.head.appendChild(s);
  });
}

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript(TESSERACT_URL);
      const worker = await window.Tesseract.createWorker('eng', 1, { ...WORKER_OPTIONS, logger: (m) => progressCb(m) });
      await worker.setParameters({
        tessedit_char_whitelist: '0123456789.,',
        tessedit_pageseg_mode: '7', // eine Textzeile
      });
      return worker;
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

/** Ausschnitt (in Bildpixeln) vergrößert in Graustufen holen. */
function crop(source, rect) {
  const targetH = 120;
  const scale = Math.min(4, Math.max(0.3, targetH / rect.h));
  const w = Math.max(1, Math.round(rect.w * scale));
  const h = Math.max(1, Math.round(rect.h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) gray[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return { w, h, gray };
}

/** Schwellwert nach Otsu: trennt hell und dunkel möglichst sauber. */
function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (const g of gray) hist[Math.max(0, Math.min(255, g | 0))]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

/**
 * Ziffern als Vordergrund bestimmen (die seltenere Farbe), dann alles entfernen, was keine Ziffer sein kann:
 * Flächen am Rand, die breit sind (Rahmen, Gehäuse), und durchgehende senkrechte Streifen (Spalten zwischen den Rollen).
 */
function cleanMask({ w, h, gray }) {
  const t = otsu(gray);
  let dark = 0;
  for (const g of gray) if (g <= t) dark++;
  const fgIsDark = dark < gray.length / 2;
  const fg = new Uint8Array(w * h);
  for (let j = 0; j < fg.length; j++) fg[j] = (gray[j] <= t) === fgIsDark ? 1 : 0;
  const seen = new Int32Array(w * h).fill(-1);
  const stack = [];
  for (let start = 0; start < fg.length; start++) {
    if (!fg[start] || seen[start] !== -1) continue;
    const pixels = [];
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    stack.push(start);
    seen[start] = start;
    while (stack.length) {
      const p = stack.pop();
      pixels.push(p);
      const x = p % w;
      const y = (p - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && fg[q] && seen[q] === -1) { seen[q] = start; stack.push(q); }
      }
    }
    const bw = maxX - minX + 1;
    const touches = minX === 0 || minY === 0 || maxX === w - 1 || maxY === h - 1;
    const tiny = pixels.length < (w * h) / 4000 + 4;
    const wide = touches && bw > w * 0.4;
    const strip = minY === 0 && maxY === h - 1 && bw < h * 0.12;
    if (tiny || wide || strip) for (const p of pixels) fg[p] = 0;
  }
  return fg;
}

/** Maske bzw. Graustufen als Bild mit weißem Rand – Tesseract mag dunkle Schrift auf hellem Grund. */
function toCanvas(w, h, pixel) {
  const pad = 24;
  const canvas = document.createElement('canvas');
  canvas.width = w + pad * 2;
  canvas.height = h + pad * 2;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const img = ctx.createImageData(w, h);
  for (let j = 0; j < w * h; j++) {
    const v = pixel(j);
    img.data[j * 4] = img.data[j * 4 + 1] = img.data[j * 4 + 2] = v;
    img.data[j * 4 + 3] = 255;
  }
  ctx.putImageData(img, pad, pad);
  return canvas;
}

/** Varianten für die Erkennung: bereinigt, und Graustufen normal/invertiert als Rückfall. */
function variants(source, rect) {
  const c = crop(source, rect);
  const mask = cleanMask(c);
  let lo = 255;
  let hi = 0;
  for (const g of c.gray) { if (g < lo) lo = g; if (g > hi) hi = g; }
  const norm = (g) => ((g - lo) / Math.max(1, hi - lo)) * 255;
  return [
    toCanvas(c.w, c.h, (j) => (mask[j] ? 0 : 255)),
    toCanvas(c.w, c.h, (j) => norm(c.gray[j])),
    toCanvas(c.w, c.h, (j) => 255 - norm(c.gray[j])),
  ];
}

/**
 * Text aus einem Bildausschnitt lesen. `source` ist ein Bild/Canvas, `rect` der markierte Bereich in Bildpixeln.
 * Liefert die Texte aller Varianten, die bessere (höhere Sicherheit) zuerst.
 */
export async function readDigits(source, rect, onProgress = () => {}) {
  progressCb = (m) => {
    if (m.status === 'recognizing text') onProgress('Ziffern werden gelesen …', m.progress);
    else if (m.status) onProgress('Texterkennung wird geladen …', m.progress || 0);
  };
  onProgress('Texterkennung wird geladen …', 0);
  const worker = await getWorker();
  const results = [];
  const list = variants(source, rect);
  for (const [i, canvas] of list.entries()) {
    const { data } = await worker.recognize(canvas);
    // Die bereinigte Variante bekommt einen kleinen Vorsprung
    results.push({ text: data.text.trim(), confidence: data.confidence + (i === 0 ? 10 : 0) });
  }
  results.sort((a, b) => b.confidence - a.confidence);
  return results;
}
