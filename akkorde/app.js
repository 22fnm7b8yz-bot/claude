import {
  transposeText, extractChords, transposeChord, chordNotes, guitarChord, isChordLine, GUITAR_TUNING, noteName, SCALES, scaleNotes, diatonicChords, parseChord,
} from './chords.js';

const $ = (id) => document.getElementById(id);
const STORE = 'griffbild:v1';

const PRESETS = {
  lied: `[Strophe]
C            G             Am          F
Ich hab die Akkorde einmal aufgeschrieben,
C            G                F     G
heute klingen sie ein Stück zu tief.

[Refrain]
F       G       Em      Am
Plus und Minus, alles rückt mit,
Dm7          G7          Cmaj7
und jeder Griff bleibt, wo er stand.`,
  pop: 'C  G  Am  F',
  blues: '| A7  | D7  | A7  | A7  |\n| D7  | D7  | A7  | A7  |\n| E7  | D7  | A7  | E7  |',
  jazz: '| Dm7  | G7   | Cmaj7 | Cmaj7 |\n| Em7b5 | A7  | Dm7   | G7    |',
};

let lastPairs = [];
const state = { songId: null, libOpen: true, mBpm: 90, mSig: '4/4', mSub: 1, mAccent: true, scRoot: null, scScale: 'major', scLabels: 'names', fbChord: '', fbLabels: 'names', fbShape: true, title: '', text: PRESETS.lied, offset: 0, instrument: 'guitar', notation: 'de', spelling: 'auto' };
try {
  Object.assign(state, JSON.parse(localStorage.getItem(STORE) || '{}'));
} catch { /* ohne Speicher weiter */ }

const save = () => {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* egal */ }
};
const opts = () => ({ german: state.notation === 'de', spelling: state.spelling });
const mod12 = (n) => ((n % 12) + 12) % 12;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Darstellung ----------

function renderOutput(text) {
  const o = opts();
  const html = text.split('\n').map((line) => {
    if (!isChordLine(line, o)) return esc(line);
    return line.replace(/[^\s|]+/g, (tok) => {
      const core = tok.replace(/^[(\[]/, '').replace(/[)\],.:;]+$/, '');
      return transposeChord(core, 0, o) != null || transposeChord(tok, 0, o) != null
        ? `<span class="ch">${esc(tok)}</span>` : esc(tok);
    });
  }).join('\n');
  $('output').innerHTML = html || '<span style="color:var(--muted)">Hier erscheinen deine Akkorde in der neuen Tonart.</span>';
}

function guitarSvg(g) {
  const used = g.frets.filter((f) => f != null && f > 0);
  const max = used.length ? Math.max(...used) : 0;
  const min = used.length ? Math.min(...used) : 0;
  const start = max <= 4 ? 1 : min;
  const rows = Math.max(4, max - start + 1);
  const x = (s) => 22 + s * 16;
  const y0 = 30;
  const fh = 22;
  const yFret = (f) => y0 + (f - start + 0.5) * fh;
  const parts = [];
  for (let r = 0; r <= rows; r++) {
    parts.push(`<line class="g-line" x1="${x(0)}" x2="${x(5)}" y1="${y0 + r * fh}" y2="${y0 + r * fh}" stroke-width="1"/>`);
  }
  if (start === 1) parts.push(`<line class="g-nut" x1="${x(0) - 1}" x2="${x(5) + 1}" y1="${y0}" y2="${y0}" stroke-width="4" stroke-linecap="round"/>`);
  else parts.push(`<text class="g-label" x="${x(0) - 10}" y="${yFret(start) + 3.5}" text-anchor="end">${start}</text>`);
  for (let s = 0; s < 6; s++) {
    parts.push(`<line class="g-line" x1="${x(s)}" x2="${x(s)}" y1="${y0}" y2="${y0 + rows * fh}" stroke-width="${1.6 - s * 0.15}"/>`);
  }
  if (g.barre) {
    parts.push(`<rect class="g-dot" x="${x(g.barre.from) - 6}" y="${yFret(g.barre.fret) - 6}" width="${x(g.barre.to) - x(g.barre.from) + 12}" height="12" rx="6"/>`);
  }
  g.frets.forEach((f, s) => {
    if (f == null) {
      parts.push(`<path class="g-mark" d="M${x(s) - 4} 12 l8 8 M${x(s) + 4} 12 l-8 8"/>`);
    } else if (f === 0) {
      parts.push(`<circle class="g-mark ${g.rootStrings.includes(s) ? 'g-root-ring' : ''}" cx="${x(s)}" cy="16" r="4.5" ${g.rootStrings.includes(s) ? 'style="stroke:var(--accent)"' : ''}/>`);
    } else if (!(g.barre && f === g.barre.fret && s >= g.barre.from && s <= g.barre.to && !g.rootStrings.includes(s))) {
      parts.push(`<circle class="${g.rootStrings.includes(s) ? 'g-root' : 'g-dot'}" cx="${x(s)}" cy="${yFret(f)}" r="6.5"/>`);
    }
  });
  const h = y0 + rows * fh + 6;
  return `<svg class="diagram guitar" viewBox="0 0 120 ${h}" role="img" aria-label="Griffbild">${parts.join('')}</svg>`;
}

function pianoSvg(info) {
  // Enge Lage ab dem Grundton, Basston (Slash-Akkord) darunter
  const pcs = [...new Set(info.notes.map((n) => n.pc))];
  const positions = info.positions ? [...info.positions] : [];
  let r = info.root;
  if (info.bass && info.bass.pc !== info.root) {
    positions.push({ pos: info.bass.pc, bass: true });
    r = info.bass.pc + mod12(info.root - info.bass.pc);
  }
  if (!info.positions) for (const pc of pcs) positions.push({ pos: r + mod12(pc - info.root), root: pc === info.root });
  positions.sort((a, b) => a.pos - b.pos);
  const lo = Math.floor(positions[0].pos / 12) * 12;
  const hi = Math.ceil((positions[positions.length - 1].pos + 1) / 12) * 12;
  const span = Math.max(24, hi - lo);
  const whiteIdx = [0, 2, 4, 5, 7, 9, 11];
  const blackIdx = [1, 3, 6, 8, 10];
  const ww = 14;
  const whites = [];
  const blacks = [];
  const on = new Map(positions.map((p) => [p.pos, p]));
  let wx = 0;
  const keyX = {};
  for (let n = lo; n < lo + span; n++) {
    const pc = mod12(n);
    if (whiteIdx.includes(pc)) { keyX[n] = wx; wx += ww; }
  }
  for (let n = lo; n < lo + span; n++) {
    const pc = mod12(n);
    const hit = on.get(n);
    const cls = hit ? (hit.bass ? 'k-bass' : hit.root ? 'k-on-root' : 'k-on') : null;
    if (whiteIdx.includes(pc)) {
      whites.push(`<rect class="k-white" x="${keyX[n]}" y="0" width="${ww}" height="60" rx="2"/>`);
      if (cls) whites.push(`<circle class="${cls}" cx="${keyX[n] + ww / 2}" cy="48" r="4.5"/>`);
    } else if (blackIdx.includes(pc)) {
      const bx = keyX[n - 1] + ww - 4.5;
      blacks.push(`<rect class="k-black" x="${bx}" y="0" width="9" height="37" rx="1.5"/>`);
      if (cls) blacks.push(`<circle class="${cls}${cls === 'k-on' ? ' k-on-black' : ''}" cx="${bx + 4.5}" cy="29" r="3.6" style="stroke:var(--key-white);stroke-width:1"/>`);
    }
  }
  const p = { midi: positions.map((x) => 48 + x.pos) };
  return { svg: `<svg class="diagram" viewBox="-1 -1 ${wx + 2} 62" role="img" aria-label="Klaviatur">${whites.join('')}${blacks.join('')}</svg>`, midi: p.midi };
}

const PLAY_ICON = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9-5.5z" fill="currentColor"/></svg>';

// ---------- Griffbrett ----------

const FRETS = 15;
const STRING_NAMES = ['E', 'A', 'D', 'G', 'H', 'e'];

function fretboardSvg({ info, shape, labels, o }) {
  const fw = 50; const nutX = 58; const top = 22; const sh = 26;
  const X = (f) => (f === 0 ? 34 : nutX + (f - 0.5) * fw);
  const Y = (s) => top + (5 - s) * sh; // hohe e-Saite oben, wie in Tabulatur
  const width = nutX + FRETS * fw + 12;
  const height = top + 5 * sh + 34;
  const parts = [];
  // Bundmarkierungen
  for (const f of [3, 5, 7, 9, 15]) parts.push(`<circle class="fb-inlay" cx="${X(f)}" cy="${top + 2.5 * sh}" r="5"/>`);
  parts.push(`<circle class="fb-inlay" cx="${X(12)}" cy="${top + 1.5 * sh}" r="5"/><circle class="fb-inlay" cx="${X(12)}" cy="${top + 3.5 * sh}" r="5"/>`);
  for (let f = 1; f <= FRETS; f++) {
    parts.push(`<line class="g-line" x1="${nutX + f * fw}" x2="${nutX + f * fw}" y1="${top}" y2="${top + 5 * sh}" stroke-width="1.2"/>`);
    parts.push(`<text class="g-label" x="${X(f)}" y="${top + 5 * sh + 22}" text-anchor="middle">${f}</text>`);
  }
  parts.push(`<line class="g-nut" x1="${nutX}" x2="${nutX}" y1="${top - 1}" y2="${top + 5 * sh + 1}" stroke-width="5"/>`);
  for (let s = 0; s < 6; s++) {
    parts.push(`<line class="g-line" x1="${nutX}" x2="${width - 12}" y1="${Y(s)}" y2="${Y(s)}" stroke-width="${1 + (5 - s) * 0.3}"/>`);
    parts.push(`<text class="g-label" x="4" y="${Y(s) + 3.5}">${STRING_NAMES[s]}</text>`);
  }
  const chordPcs = new Map((info?.notes || []).map((n) => [n.pc, n]));
  if (info?.bass && !chordPcs.has(info.bass.pc)) chordPcs.set(info.bass.pc, { pc: info.bass.pc, name: info.bass.name, label: 'B', interval: -1 });
  const preferFlat = info ? info.notes.some((n) => /b$/.test(n.name) || (o.german && n.name === 'B')) : undefined;
  for (let s = 0; s < 6; s++) {
    for (let f = 0; f <= FRETS; f++) {
      const midi = GUITAR_TUNING[s] + f;
      const pc = midi % 12;
      const hit = chordPcs.get(pc);
      if (info && !hit) continue;
      const inShape = shape && shape.frets[s] === f;
      const cls = !info ? 'fb-note' : hit.interval === 0 ? 'fb-root' : hit.interval === -1 ? 'fb-bass' : 'fb-tone';
      const text = labels === 'intervals' && hit ? hit.label : hit ? hit.name : noteName(pc, { ...o, preferFlat });
      parts.push(`<g class="fb-dot ${cls}${inShape ? ' fb-in-shape' : ''}" data-midi="${midi}" tabindex="0" role="button" aria-label="${text}, Saite ${STRING_NAMES[s]}, Bund ${f}">`
        + `<circle cx="${X(f)}" cy="${Y(s)}" r="10.5"/><text x="${X(f)}" y="${Y(s) + 3.5}" text-anchor="middle">${esc(text)}</text></g>`);
    }
  }
  return `<svg class="fretboard" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Griffbrett">${parts.join('')}</svg>`;
}

function renderFretboard(pairs) {
  const o = opts();
  const names = pairs.map((p) => p.to);
  if (state.fbChord && state.fbChord !== '*' && !names.includes(state.fbChord)) state.fbChord = names[0] || '*';
  if (!state.fbChord) state.fbChord = names[0] || '*';
  const sel = state.fbChord;
  $('fb-chords').innerHTML = names.map((n) => `<button type="button" class="chip${n === sel ? ' on' : ''}" data-fb="${esc(n)}">${esc(n)}</button>`).join('')
    + `<button type="button" class="chip${sel === '*' ? ' on' : ''}" data-fb="*">Alle Töne</button>`;
  const info = sel === '*' ? null : chordNotes(sel, o);
  const shape = info && state.fbShape ? guitarChord(sel, o) : null;
  $('fb-board').innerHTML = fretboardSvg({ info, shape, labels: state.fbLabels, o });
  $('fb-labels').hidden = !info;
  $('fb-shape-wrap').hidden = !info;
  document.querySelectorAll('input[name="fb-labels"]').forEach((r) => { r.checked = r.value === state.fbLabels; });
  $('fb-shape').checked = state.fbShape;
  $('fb-sub').textContent = info
    ? `Alle Töne von ${sel} bis zum ${FRETS}. Bund: ${info.notes.map((n) => n.name).join(' ')}${shape ? ' · Umrandet: der Griff von oben' : ''}`
    : `Alle Töne bis zum ${FRETS}. Bund · Tippe auf einen Ton zum Anhören`;
}

// ---------- Tonleitern ----------

const scaleById = (id) => SCALES.find((x) => x.id === id) || SCALES[0];

// Tonart des Lieds grob schätzen: erster Akkord = Grundton, Moll oder Dur
function songKey(pairs) {
  const c = pairs[0] && parseChord(pairs[0].to, opts());
  if (!c) return null;
  const minor = /^m(?!aj)/.test(c.suffix);
  return { root: c.root, scale: minor ? 'minor' : 'major' };
}

function scaleMidi(root, steps) {
  const base = state.instrument === 'guitar' ? 45 + mod12(root - 9) : 48 + root;
  return [...steps, 12].map((iv) => base + iv);
}

function chordMidi(name) {
  const o = opts();
  if (state.instrument === 'guitar') {
    const g = guitarChord(name, o);
    if (g) return g.frets.map((f, s) => (f == null ? null : GUITAR_TUNING[s] + f)).filter((m) => m != null);
  }
  const info = chordNotes(name, o);
  return info ? info.notes.map((n) => 48 + info.root + (n.interval % 12) + (n.interval >= 12 ? 12 : 0)) : [];
}

function renderScales(pairs) {
  const o = opts();
  const key = songKey(pairs);
  if (state.scRoot == null) {
    state.scRoot = key ? key.root : 0;
    if (key) state.scScale = key.scale;
  }
  const scale = scaleById(state.scScale);
  const root = state.scRoot;
  // Grundton-Auswahl
  $('sc-roots').innerHTML = Array.from({ length: 12 }, (_, pc) => {
    const n = noteName(pc, { ...o, minor: !!scale.minor });
    return `<button type="button" class="chip${pc === root ? ' on' : ''}" data-root="${pc}" aria-pressed="${pc === root}">${esc(n)}</button>`;
  }).join('');
  const sel = $('sc-scale');
  if (!sel.options.length) {
    const groups = [...new Set(SCALES.map((x) => x.group))];
    sel.innerHTML = groups.map((g) => `<optgroup label="${esc(g)}">${SCALES.filter((x) => x.group === g).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</optgroup>`).join('');
  }
  sel.value = scale.id;
  const songBtn = $('sc-song');
  songBtn.hidden = !key;
  if (key) songBtn.textContent = `Tonart des Lieds: ${noteName(key.root, { ...o, minor: key.scale === 'minor' })}-${key.scale === 'minor' ? 'Moll' : 'Dur'}`;

  const notes = scaleNotes(root, scale.id, o);
  const title = `${notes[0].name} ${scale.name}`;
  $('sc-name').textContent = title;
  $('sc-play').setAttribute('aria-label', `${title} anhören`);
  $('sc-play').dataset.midi = scaleMidi(root, scale.steps).join(',');
  $('sc-notes').innerHTML = notes.map((n) => `<span class="note${n.interval === 0 ? ' root' : ''}">${esc(n.name)}<small>${n.label}</small></span>`).join('');
  const steps = scale.steps.slice(1).concat(12).map((iv, i) => iv - scale.steps[i]);
  $('sc-steps').textContent = `Schritte: ${steps.map((d) => (d === 1 ? 'H' : d === 2 ? 'G' : d === 3 ? '1½' : d)).join(' – ')}  (H = Halbton, G = Ganzton)`;
  const positions = [...scale.steps, 12].map((iv) => ({ pos: root + iv, root: iv % 12 === 0 }));
  $('sc-piano').innerHTML = pianoSvg({ root, notes, positions }).svg;

  const chords = diatonicChords(root, scale.id, o);
  $('sc-chords-wrap').hidden = !chords.length;
  $('sc-chords').innerHTML = chords.map((c) => `<div class="sc-chord">
      <span class="roman">${esc(c.roman)}</span>
      <button type="button" class="chip" data-chord="${esc(c.triad)}">${esc(c.triad)}</button>
      ${c.seventh ? `<button type="button" class="chip quiet" data-chord="${esc(c.seventh)}">${esc(c.seventh)}</button>` : ''}
    </div>`).join('');

  document.querySelectorAll('input[name="sc-labels"]').forEach((r) => { r.checked = r.value === state.scLabels; });
  $('sc-board').innerHTML = fretboardSvg({ info: { notes, bass: null }, shape: null, labels: state.scLabels, o });
  $('sc-sub').textContent = `${notes.length} Töne · ${scale.group}`;
}

function renderCards(pairs) {
  const o = opts();
  const cards = $('cards');
  if (!pairs.length) {
    cards.innerHTML = '<div class="empty">Noch keine Akkorde erkannt. Tippe oben z. B. <b>C G Am F</b> ein oder lade ein Beispiel.</div>';
    $('cards-sub').textContent = '';
    return;
  }
  const items = pairs.map(({ from, to }) => {
    const info = chordNotes(to, o);
    if (!info) return '';
    let diagram = '';
    let midi = [];
    const hints = [];
    if (state.instrument === 'guitar') {
      const g = guitarChord(to, o);
      if (g) {
        g.rootStrings = g.frets.map((f, s) => (f != null && mod12(GUITAR_TUNING[s] + f) === info.root ? s : -1)).filter((s) => s >= 0);
        diagram = guitarSvg(g);
        midi = g.frets.map((f, s) => (f == null ? null : GUITAR_TUNING[s] + f)).filter((m) => m != null);
        if (g.barre) hints.push(`Barré im ${g.barre.fret}. Bund`);
        if (g.simplified) hints.push('vereinfachter Griff');
        if (!g.bassPlaced && info.bass) hints.push(`Bass ${info.bass.name} extra greifen`);
      } else {
        hints.push('Kein Griff hinterlegt');
      }
    } else {
      const p = pianoSvg(info);
      diagram = p.svg;
      midi = p.midi;
    }
    if (!info.known) hints.push('Zusatz nur teilweise erkannt');
    const notes = info.notes.map((n) => `<span class="note${n.interval === 0 ? ' root' : ''}">${esc(n.name)}<small>${n.label}</small></span>`).join('')
      + (info.bass ? `<span class="note">${esc(info.bass.name)}<small>Bass</small></span>` : '');
    return `<article class="card">
      <div class="card-top">
        <div><div class="name">${esc(to)}</div>${state.offset && from !== to ? `<div class="from">aus ${esc(from)}</div>` : ''}</div>
        <button class="play" type="button" data-midi="${midi.join(',')}" aria-label="${esc(to)} anhören" title="Anhören">${PLAY_ICON}</button>
      </div>
      ${diagram}
      <div class="notes">${notes}</div>
      ${hints.length ? `<div class="hint">${hints.join(' · ')}</div>` : ''}
    </article>`;
  });
  cards.innerHTML = items.join('');
  $('cards-sub').textContent = `${pairs.length} ${pairs.length === 1 ? 'Akkord' : 'Akkorde'} · ${state.instrument === 'guitar' ? 'Standardstimmung E A D G H E' : 'enge Lage ab dem Grundton'}`;
}

function render() {
  const o = opts();
  const n = state.offset;
  const out = transposeText(state.text, n, o);
  renderOutput(out);
  const original = extractChords(state.text, o);
  const pairs = [];
  const seen = new Set();
  for (const c of original) {
    const t = transposeChord(c, n, o);
    if (t && !seen.has(t)) { seen.add(t); pairs.push({ from: c, to: t }); }
  }
  lastPairs = pairs;
  renderCards(pairs);
  renderFretboard(pairs);
  renderScales(pairs);

  $('offset').textContent = n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
  $('offset-unit').textContent = Math.abs(n) === 1 ? 'Halbton' : 'Halbtöne';
  $('reset').disabled = n === 0;
  $('result-badge').textContent = n ? (n > 0 ? `+${n}` : `−${-n}`) : '';
  const m = mod12(n);
  let sub = 'Originaltonart';
  if (n !== 0 && pairs.length) sub = `${pairs[0].from} → ${pairs[0].to}`;
  if (n !== 0 && m === 0) sub = 'gleiche Tonart, eine Oktave versetzt';
  else if (n !== 0 && state.instrument === 'guitar' && m >= 1 && m <= 7) sub += ` · oder Kapo im ${m}. Bund`;
  $('offset-sub').textContent = sub;
  save();
}

// ---------- Ton ----------

// Klang wird vorab als WAV berechnet und über ein <audio>-Element abgespielt.
// Das funktioniert auch dort, wo Web Audio stumm bleibt (z. B. iPhone mit Lautlos-Schalter).
const RATE = 22050;

function synth(midi, guitar, gap) {
  const step = gap ?? (guitar ? 0.04 : 0);
  const len = Math.floor(RATE * ((guitar ? 2.2 : 2.6) + step * (midi.length - 1)));
  const out = new Float32Array(len);
  midi.forEach((m, i) => {
    const f = 440 * 2 ** ((m - 69) / 12);
    const start = Math.floor(i * step * RATE);
    if (guitar) {
      // Karplus-Strong: gezupfte Saite
      const n = Math.max(2, Math.round(RATE / f));
      const buf = new Float32Array(n);
      for (let k = 0; k < n; k++) buf[k] = Math.random() * 2 - 1;
      let idx = 0;
      for (let t = start; t < len; t++) {
        const next = (idx + 1) % n;
        const v = buf[idx];
        buf[idx] = 0.996 * 0.5 * (v + buf[next]);
        out[t] += v * 0.5;
        idx = next;
      }
    } else {
      for (let t = start; t < len; t++) {
        const s = (t - start) / RATE;
        const env = Math.min(1, s / 0.01) * Math.exp(-s * 1.6);
        const w = 2 * Math.PI * f * s;
        out[t] += env * (Math.sin(w) + 0.35 * Math.sin(2 * w) + 0.12 * Math.sin(3 * w)) * 0.5;
      }
    }
  });
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? 0.85 / peak : 0;
  const fade = Math.floor(RATE * 0.15);
  for (let t = 0; t < len; t++) out[t] *= gain * (t > len - fade ? (len - t) / fade : 1);
  return out;
}

function wavDataUri(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const dv = new DataView(bytes.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, RATE, true); dv.setUint32(28, RATE * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(bin);
}

const sounds = new Map();
let player;
let ctx;

function playWebAudio(samples) {
  ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  const buf = ctx.createBuffer(1, samples.length, RATE);
  buf.getChannelData(0).set(samples);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
}

function play(midi, { gap } = {}) {
  if (!midi.length) return Promise.resolve(false);
  const guitar = state.instrument === 'guitar';
  const key = (guitar ? 'g' : 'p') + (gap ?? '') + ':' + midi.join(',');
  let s = sounds.get(key);
  if (!s) {
    const samples = synth(midi, guitar, gap);
    s = { samples, uri: wavDataUri(samples) };
    sounds.set(key, s);
  }
  try {
    if (player) player.pause();
    player = new Audio(s.uri);
    return player.play().then(() => true, () => {
      try { playWebAudio(s.samples); return true; } catch { return false; }
    });
  } catch {
    try { playWebAudio(s.samples); return Promise.resolve(true); } catch { return Promise.resolve(false); }
  }
}

// ---------- Metronom ----------

const TEMPO_NAMES = [[40, 'Grave'], [60, 'Largo'], [66, 'Larghetto'], [76, 'Adagio'], [108, 'Andante'], [120, 'Moderato'], [156, 'Allegro'], [176, 'Vivace'], [200, 'Presto'], [Infinity, 'Prestissimo']];
const tempoName = (bpm) => TEMPO_NAMES.find(([max]) => bpm < max)[1];
const SUBS = { 1: 'Viertel', 2: 'Achtel', 3: 'Triolen', 4: 'Sechzehntel' };

const metro = { running: false, nextTime: 0, beat: 0, sub: 0, timer: null, queue: [], raf: null, wake: null, taps: [] };

function metroSig() {
  const [beats, unit] = state.mSig.split('/').map(Number);
  // Betonungen: 6/8 und 12/8 in Dreiergruppen, 5/4 als 3+2, 7/8 als 2+2+3
  const medium = unit === 8 && beats % 3 === 0 ? Array.from({ length: beats / 3 }, (_, i) => i * 3)
    : beats === 5 ? [3] : beats === 7 ? [2, 4] : beats === 4 ? [2] : [];
  return { beats, unit, medium };
}

function unlockAudio() {
  // iPhone: Wiedergabe als Medien-Audio anmelden, damit der Lautlos-Schalter nicht stumm schaltet
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* egal */ }
  try {
    const silent = new Audio(wavDataUri(new Float32Array(2205)));
    silent.play().catch(() => {});
  } catch { /* egal */ }
  ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function click(time, level) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = level === 3 ? 'square' : 'sine';
  osc.frequency.value = level === 3 ? 1760 : level === 2 ? 1320 : level === 1 ? 1000 : 760;
  const vol = level === 3 ? 0.35 : level === 2 ? 0.7 : level === 1 ? 0.6 : 0.32;
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(vol, time + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, time + (level >= 2 ? 0.07 : 0.045));
  osc.connect(g).connect(ctx.destination);
  osc.start(time);
  osc.stop(time + 0.09);
}

function schedule() {
  const { beats, medium } = metroSig();
  const sub = Number(state.mSub);
  const interval = 60 / state.mBpm / sub;
  while (metro.nextTime < ctx.currentTime + 0.12) {
    let level = metro.sub === 0 ? 1 : 0;
    if (metro.sub === 0 && state.mAccent) {
      if (metro.beat === 0) level = 3;
      else if (medium.includes(metro.beat)) level = 2;
    }
    click(metro.nextTime, level);
    if (metro.sub === 0) metro.queue.push({ time: metro.nextTime, beat: metro.beat });
    metro.nextTime += interval;
    metro.sub += 1;
    if (metro.sub >= sub) {
      metro.sub = 0;
      metro.beat = (metro.beat + 1) % beats;
    }
  }
  metro.timer = setTimeout(schedule, 25);
}

function drawBeats() {
  const now = ctx ? ctx.currentTime : 0;
  let current = null;
  while (metro.queue.length && metro.queue[0].time <= now) current = metro.queue.shift();
  if (current) {
    document.querySelectorAll('#m-beats .m-dot').forEach((d, i) => d.classList.toggle('now', i === current.beat));
  }
  if (metro.running) metro.raf = requestAnimationFrame(drawBeats);
}

async function metroStart() {
  try { unlockAudio(); } catch { toast('Ton ist in dieser Ansicht nicht verfügbar'); return; }
  metro.running = true;
  metro.beat = 0;
  metro.sub = 0;
  metro.queue = [];
  metro.nextTime = ctx.currentTime + 0.08;
  schedule();
  drawBeats();
  try { metro.wake = await navigator.wakeLock?.request('screen'); } catch { metro.wake = null; }
  renderMetro();
}

function metroStop() {
  metro.running = false;
  clearTimeout(metro.timer);
  cancelAnimationFrame(metro.raf);
  metro.queue = [];
  try { metro.wake?.release(); } catch { /* egal */ }
  metro.wake = null;
  document.querySelectorAll('#m-beats .m-dot').forEach((d) => d.classList.remove('now'));
  renderMetro();
}

function setBpm(v) {
  state.mBpm = Math.max(30, Math.min(250, Math.round(v)));
  renderMetro();
  save();
}

function renderMetro() {
  const { beats, unit, medium } = metroSig();
  $('m-bpm').textContent = state.mBpm;
  $('m-name').textContent = tempoName(state.mBpm);
  $('m-range').value = state.mBpm;
  $('m-sig').value = state.mSig;
  $('m-subdiv').value = String(state.mSub);
  $('m-accent').checked = state.mAccent;
  const dots = $('m-beats');
  if (dots.children.length !== beats || dots.dataset.sig !== state.mSig) {
    dots.dataset.sig = state.mSig;
    dots.innerHTML = Array.from({ length: beats }, (_, i) => `<span class="m-dot${i === 0 ? ' first' : medium.includes(i) ? ' mid' : ''}">${i + 1}</span>`).join('');
  }
  dots.classList.toggle('no-accent', !state.mAccent);
  const btn = $('m-start');
  btn.textContent = metro.running ? 'Stopp' : 'Start';
  btn.classList.toggle('running', metro.running);
  btn.setAttribute('aria-pressed', String(metro.running));
  $('m-sub').textContent = `${state.mSig} · ${SUBS[state.mSub]}${unit === 8 ? ' · Tempo zählt Achtel' : ''}`;
}

// ---------- Bedienung ----------

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 1600);
}

const step = (d) => {
  state.offset = Math.max(-24, Math.min(24, state.offset + d));
  render();
};

$('up').addEventListener('click', () => step(1));
$('down').addEventListener('click', () => step(-1));
$('reset').addEventListener('click', () => { state.offset = 0; render(); });

const input = $('input');
const fit = () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; };
input.value = state.text;
input.addEventListener('input', () => { state.text = input.value; fit(); render(); });
$('clear').addEventListener('click', () => { state.songId = null; state.text = ''; input.value = ''; state.offset = 0; render(); input.focus(); });

document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
  state.songId = null;
  state.text = PRESETS[b.dataset.preset];
  state.offset = 0;
  input.value = state.text;
  fit();
  render();
}));

$('apply').addEventListener('click', () => {
  if (!state.offset) { toast('Schon in der Originaltonart'); return; }
  state.text = transposeText(state.text, state.offset, opts());
  state.offset = 0;
  input.value = state.text;
  fit();
  render();
  toast('Als neue Eingabe übernommen');
});

$('copy').addEventListener('click', () => {
  const text = transposeText(state.text, state.offset, opts());
  const fallback = () => {
    const r = document.createRange();
    r.selectNodeContents($('output'));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    toast('Markiert – jetzt kopieren');
  };
  try {
    navigator.clipboard.writeText(text).then(() => toast('Kopiert'), fallback);
  } catch { fallback(); }
});

$('cards').addEventListener('click', (e) => {
  const b = e.target.closest('.play');
  if (!b) return;
  b.classList.remove('playing');
  void b.offsetWidth;
  b.classList.add('playing');
  play(b.dataset.midi.split(',').filter(Boolean).map(Number)).then((ok) => {
    if (!ok) toast('Ton wird hier blockiert – Lautstärke und Lautlos-Schalter prüfen');
  });
});

for (const name of ['instrument', 'notation', 'spelling']) {
  document.querySelectorAll(`input[name="${name}"]`).forEach((r) => {
    r.checked = r.value === state[name];
    r.addEventListener('change', () => { state[name] = r.value; render(); });
  });
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('textarea, input:not([type=radio])')) return;
  if (e.key === 'ArrowUp' || e.key === '+') { e.preventDefault(); step(1); }
  if (e.key === 'ArrowDown' || e.key === '-') { e.preventDefault(); step(-1); }
});

// ---------- Lied suchen ----------

const songInput = $('song');
songInput.value = state.title || '';
songInput.addEventListener('input', () => { state.title = songInput.value; save(); });

function updateWebLinks() {
  const q = songInput.value.trim();
  $('web-links').hidden = !q;
  $('web-ug').href = `https://www.ultimate-guitar.com/search.php?search_type=title&value=${encodeURIComponent(q)}`;
  $('web-google').href = `https://www.google.com/search?q=${encodeURIComponent(`${q} Akkorde chords`)}`;
}
songInput.addEventListener('input', updateWebLinks);
updateWebLinks();

let sampleFn = null;
let searchCtl = null;
const setSearchStatus = (msg, kind = '') => {
  const el = $('search-status');
  el.textContent = msg;
  el.dataset.kind = kind;
  el.hidden = !msg;
};

const SEARCH_ERRORS = {
  not_granted: 'Du hast der Seite nicht erlaubt, Claude zu fragen. Nutze die Websuche daneben.',
  sampling_disabled: 'Claude ist für dein Konto hier nicht verfügbar. Nutze die Websuche daneben.',
  rate_limited: 'Gerade zu viele Anfragen. Versuch es in ein paar Minuten noch einmal.',
  session_expired: 'Bitte melde dich bei Claude neu an und versuch es dann noch einmal.',
  invalid_json: 'Die Antwort war unvollständig. Versuch es noch einmal.',
  refused: 'Zu diesem Lied gab es keine Antwort. Probier die Websuche.',
};

async function searchSong(e) {
  e.preventDefault();
  const q = songInput.value.trim();
  if (!q) { songInput.focus(); return; }
  if (!sampleFn) { setSearchStatus('Die automatische Suche geht nur in der claude.ai-Ansicht. Nutze die Websuche.', 'warn'); return; }
  searchCtl?.abort();
  searchCtl = new AbortController();
  const btn = $('search-btn');
  btn.disabled = true;
  setSearchStatus('Claude sucht die Akkorde …', 'busy');
  const prompt = `Gib die Akkordfolge des Lieds "${q}" an.
Regeln:
- Nur Akkorde, KEIN Liedtext (urheberrechtlich geschützt).
- Internationale Schreibweise: B für H, Bb für das deutsche B, Kreuze als #, z. B. F#m, Bb, Ebmaj7, C/E.
- Gliedere nach Teilen (Intro, Strophe, Refrain, Bridge, Outro …) in der Reihenfolge, wie sie im Lied vorkommen; wiederholte Teile nur einmal angeben.
- Pro Teil die Akkorde in Takten: "| C  G  | Am  F  |", höchstens 4 Takte pro Zeile, mehrere Zeilen mit \n getrennt.
- Wenn du das Lied nicht sicher kennst, setze "found" auf false und lass "sections" leer. Erfinde nichts.
Antworte nur mit JSON in dieser Form:
{"found": true, "title": "Titel", "artist": "Interpret", "key": "G", "capo": 0, "sections": [{"name": "Strophe", "chords": "| G  D  | Em  C  |"}], "note": "kurzer Hinweis oder leer"}`;
  try {
    const r = await sampleFn.json(prompt, { signal: searchCtl.signal, cache: { gcTime: 24 * 3600 * 1000 } });
    if (!r || !r.found || !Array.isArray(r.sections) || !r.sections.length) {
      setSearchStatus(`„${q}“ kennt Claude nicht sicher genug. Nutze die Websuche und kopiere die Akkorde ins Feld.`, 'warn');
      return;
    }
    let text = r.sections
      .filter((sec) => sec && sec.chords)
      .map((sec) => `[${String(sec.name || 'Teil')}]\n${String(sec.chords).trim()}`)
      .join('\n\n');
    // Von internationaler Schreibweise in die gewählte umwandeln
    text = transposeText(text, 0, { ...opts(), parseGerman: false });
    const title = [r.title, r.artist].filter(Boolean).join(' – ') || q;
    state.title = title;
    state.songId = null;
    songInput.value = title;
    state.text = text;
    state.offset = 0;
    input.value = text;
    fit();
    render();
    const extra = [r.key && `Tonart ${transposeChord(String(r.key), 0, { ...opts(), parseGerman: false }) || r.key}`, r.capo ? `Kapo ${r.capo}. Bund` : '', r.note].filter(Boolean).join(' · ');
    setSearchStatus(`Eingetragen: ${title}${extra ? ` (${extra})` : ''}. Aus Claudes Wissen, bitte mit dem Original vergleichen.`, 'ok');
  } catch (err) {
    if (err?.code === 'cancelled') return;
    setSearchStatus(SEARCH_ERRORS[err?.code] || 'Die Suche hat nicht geklappt. Versuch es noch einmal oder nutze die Websuche.', 'warn');
    if (err?.code === 'not_granted' || err?.code === 'sampling_disabled') sampleFn = null;
  } finally {
    btn.disabled = false;
  }
}
$('search-form').addEventListener('submit', searchSong);

// ---------- PDF ----------

let downloadsApi = null;
const JSPDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const loadScript = (src) => new Promise((resolve, reject) => {
  const sc = document.createElement('script');
  sc.src = src;
  sc.onload = resolve;
  sc.onerror = reject;
  document.head.appendChild(sc);
});
async function loadJsPdf() {
  if (window.jspdf) return window.jspdf.jsPDF;
  // Im Home-Assistant-Add-on liegt jsPDF lokal bei (funktioniert ohne Internet)
  const sources = lib.mode === 'server' ? ['vendor/jspdf.umd.min.js', JSPDF_CDN] : [JSPDF_CDN];
  for (const src of sources) {
    try { await loadScript(src); } catch { continue; }
    if (window.jspdf) return window.jspdf.jsPDF;
  }
  throw new Error('jsPDF konnte nicht geladen werden');
}

const ACCENT = [223, 84, 16];
const INK = [22, 26, 36];
const MUTED = [110, 118, 135];
// jsPDF-Standardschriften kennen nur Westeuropäisch: Sonderzeichen ersetzen
const pdfSafe = (t) => t.replace(/[♯]/g, '#').replace(/[♭]/g, 'b').replace(/[−–—]/g, '-').replace(/[„“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x00-\xff]/g, '?');

function pdfGuitar(doc, g, x, y, rootPc) {
  const used = g.frets.filter((f) => f != null && f > 0);
  const max = used.length ? Math.max(...used) : 0;
  const min = used.length ? Math.min(...used) : 0;
  const start = max <= 4 ? 1 : min;
  const rows = Math.max(4, max - start + 1);
  const sx = 3.4; const fh = 4.4; const top = y + 5;
  const X = (s) => x + 4 + s * sx;
  const Y = (f) => top + (f - start + 0.5) * fh;
  const roots = g.frets.map((f, s) => (f != null && mod12(GUITAR_TUNING[s] + f) === rootPc ? s : -1)).filter((s) => s >= 0);
  doc.setDrawColor(...MUTED); doc.setLineWidth(0.2);
  for (let r = 0; r <= rows; r++) doc.line(X(0), top + r * fh, X(5), top + r * fh);
  for (let s = 0; s < 6; s++) doc.line(X(s), top, X(s), top + rows * fh);
  if (start === 1) { doc.setDrawColor(...INK); doc.setLineWidth(0.9); doc.line(X(0), top, X(5), top); }
  else { doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text(String(start), X(0) - 1.6, Y(start) + 1, { align: 'right' }); }
  if (g.barre) { doc.setFillColor(...INK); doc.roundedRect(X(g.barre.from) - 1.3, Y(g.barre.fret) - 1.3, X(g.barre.to) - X(g.barre.from) + 2.6, 2.6, 1.3, 1.3, 'F'); }
  doc.setLineWidth(0.3);
  g.frets.forEach((f, s) => {
    const isRoot = roots.includes(s);
    if (f == null) { doc.setDrawColor(...MUTED); doc.line(X(s) - 0.9, y + 1.6, X(s) + 0.9, y + 3.4); doc.line(X(s) + 0.9, y + 1.6, X(s) - 0.9, y + 3.4); }
    else if (f === 0) { doc.setDrawColor(...(isRoot ? ACCENT : MUTED)); doc.circle(X(s), y + 2.5, 1, 'S'); }
    else if (!(g.barre && f === g.barre.fret && s >= g.barre.from && s <= g.barre.to && !isRoot)) {
      doc.setFillColor(...(isRoot ? ACCENT : INK)); doc.circle(X(s), Y(f), 1.35, 'F');
    }
  });
  return top + rows * fh;
}

function pdfPiano(doc, info, x, y, w) {
  const pcs = [...new Set(info.notes.map((n) => n.pc))];
  const whiteIdx = [0, 2, 4, 5, 7, 9, 11];
  const ww = w / 14; const h = 13;
  const on = new Map();
  let r = info.root;
  if (info.bass && info.bass.pc !== info.root) { on.set(info.bass.pc, 'bass'); r = info.bass.pc + mod12(info.root - info.bass.pc); }
  for (const pc of pcs) on.set(r + mod12(pc - info.root), pc === info.root ? 'root' : 'on');
  const lo = Math.floor(Math.min(...on.keys()) / 12) * 12;
  const keyX = {}; let wx = 0;
  for (let n = lo; n < lo + 24; n++) if (whiteIdx.includes(mod12(n))) { keyX[n] = x + wx; wx += ww; }
  doc.setDrawColor(...MUTED); doc.setLineWidth(0.15);
  const mark = (kind, cx, cy, rad) => {
    doc.setFillColor(...(kind === 'root' ? ACCENT : kind === 'bass' ? MUTED : INK));
    doc.circle(cx, cy, rad, 'F');
  };
  for (let n = lo; n < lo + 24; n++) if (keyX[n] != null) { doc.setFillColor(255, 255, 255); doc.rect(keyX[n], y, ww, h, 'FD'); if (on.has(n)) mark(on.get(n), keyX[n] + ww / 2, y + h - 2.2, 0.9); }
  for (let n = lo; n < lo + 24; n++) if (keyX[n] == null) {
    const bx = keyX[n - 1] + ww * 0.68; doc.setFillColor(...INK); doc.rect(bx, y, ww * 0.64, h * 0.6, 'F');
    if (on.has(n)) { doc.setFillColor(255, 255, 255); doc.circle(bx + ww * 0.32, y + h * 0.6 - 1.6, 1, 'F'); mark(on.get(n), bx + ww * 0.32, y + h * 0.6 - 1.6, 0.75); }
  }
  return y + h;
}

async function makePdf() {
  const jsPDF = await loadJsPdf();
  const o = opts();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210; const M = 15; const H = 297;
  let y = M + 4;
  const title = pdfSafe(state.title.trim() || 'Akkorde');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...INK);
  doc.text(doc.splitTextToSize(title, W - 2 * M), M, y);
  y += 8;
  const n = state.offset;
  const keyInfo = n === 0 ? 'Originaltonart' : `Transponiert um ${n > 0 ? '+' : '-'}${Math.abs(n)} ${Math.abs(n) === 1 ? 'Halbton' : 'Halbtöne'}${lastPairs[0] ? ` (${lastPairs[0].from} -> ${lastPairs[0].to})` : ''}`;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...MUTED);
  doc.text(pdfSafe(keyInfo), M, y);
  y += 4;
  doc.setDrawColor(...ACCENT); doc.setLineWidth(0.6); doc.line(M, y, M + 24, y);
  y += 7;

  const lines = transposeText(state.text, n, o).split('\n');
  const longest = Math.max(20, ...lines.map((l) => l.length));
  const size = Math.min(11, (W - 2 * M) / (longest * 0.6 * 0.3528));
  const lh = size * 0.3528 * 1.45;
  for (const line of lines) {
    if (y > H - M) { doc.addPage(); y = M + 4; }
    const chordLine = isChordLine(line, o);
    doc.setFont('courier', chordLine ? 'bold' : 'normal'); doc.setFontSize(size);
    doc.setTextColor(...(chordLine ? ACCENT : INK));
    doc.text(pdfSafe(line), M, y);
    y += lh;
  }

  if (lastPairs.length) {
    const cols = 6; const cw = (W - 2 * M) / cols; const ch = state.instrument === 'guitar' ? 48 : 34;
    y += 6;
    if (y + 8 + ch > H - M) { doc.addPage(); y = M + 4; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...INK);
    doc.text(state.instrument === 'guitar' ? 'Griffbilder (Gitarre)' : 'Griffbilder (Klavier)', M, y);
    y += 6;
    lastPairs.forEach((pair, i) => {
      const col = i % cols;
      if (col === 0 && i > 0) y += ch;
      if (col === 0 && y + ch > H - M) { doc.addPage(); y = M + 4; }
      const x = M + col * cw;
      const info = chordNotes(pair.to, o);
      if (!info) return;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...INK);
      doc.text(pdfSafe(pair.to), x + 2, y + 4);
      let bottom = y + 6;
      if (state.instrument === 'guitar') {
        const g = guitarChord(pair.to, o);
        if (g) bottom = pdfGuitar(doc, g, x, y + 6, info.root);
      } else {
        bottom = pdfPiano(doc, info, x + 2, y + 7, cw - 5);
      }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
      const noteLine = info.notes.map((nn) => nn.name).join(' ') + (info.bass ? ` / ${info.bass.name}` : '');
      doc.text(pdfSafe(noteLine), x + 2, bottom + 4);
    });
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
    doc.text(`Griffbild · Seite ${p}/${pages}`, W - M, H - 8, { align: 'right' });
  }
  return doc.output('blob');
}

const pdfName = () => {
  const base = (state.title.trim() || 'Akkorde').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Akkorde';
  const n = state.offset;
  return `${base}${n ? ` (${n > 0 ? '+' : '-'}${Math.abs(n)})` : ''}.pdf`;
};

$('pdf').addEventListener('click', async () => {
  const btn = $('pdf');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'PDF wird erstellt …';
  try {
    const blob = await makePdf();
    if (downloadsApi) {
      try {
        await downloadsApi.save({ filename: pdfName(), data: blob });
        toast('PDF gespeichert');
      } catch (err) {
        if (err?.code === 'declined') return;
        if (err?.code === 'rate_limited') { toast('Es ist schon ein Speichern-Dialog offen'); return; }
        toast('Speichern ist in dieser Ansicht nicht möglich');
      }
    } else if (window.claude) {
      toast('Speichern ist in dieser Ansicht nicht möglich');
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = pdfName();
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast('PDF heruntergeladen');
    }
  } catch {
    toast('PDF konnte nicht erstellt werden. Bitte Internetverbindung prüfen.');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

// Fähigkeiten der claude.ai-Ansicht (fehlen außerhalb: dann Websuche und normaler Download)
if (window.claude?.use) {
  window.claude.use('sample').then((s) => { sampleFn = s; $('search-btn').hidden = !s; }).catch(() => {});
  window.claude.use('downloads').then((d) => { downloadsApi = d; }).catch(() => {});
} else {
  $('search-btn').hidden = true;
}

$('fb-chords').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fb]');
  if (!b) return;
  state.fbChord = b.dataset.fb;
  render();
});
document.querySelectorAll('input[name="fb-labels"]').forEach((r) => r.addEventListener('change', () => { state.fbLabels = r.value; render(); }));
$('fb-shape').addEventListener('change', () => { state.fbShape = $('fb-shape').checked; render(); });
const playDot = (e) => {
  const d = e.target.closest('.fb-dot');
  if (!d) return;
  d.classList.remove('playing');
  void d.getBoundingClientRect();
  d.classList.add('playing');
  const prev = state.instrument;
  state.instrument = 'guitar';
  play([Number(d.dataset.midi)]);
  state.instrument = prev;
};
$('fb-board').addEventListener('click', playDot);
$('fb-board').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playDot(e); } });
// Klick auf einen Akkordnamen in den Griffbildern zeigt ihn auf dem Griffbrett
$('cards').addEventListener('click', (e) => {
  const n = e.target.closest('.name');
  if (!n) return;
  state.fbChord = n.textContent;
  render();
  $('fretboard-title').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
});

$('sc-roots').addEventListener('click', (e) => {
  const b = e.target.closest('[data-root]');
  if (!b) return;
  state.scRoot = Number(b.dataset.root);
  render();
});
$('sc-scale').addEventListener('change', (e) => { state.scScale = e.target.value; render(); });
$('sc-song').addEventListener('click', () => {
  const key = songKey(lastPairs);
  if (!key) return;
  state.scRoot = key.root;
  state.scScale = key.scale;
  render();
});
document.querySelectorAll('input[name="sc-labels"]').forEach((r) => r.addEventListener('change', () => { state.scLabels = r.value; render(); }));
$('sc-play').addEventListener('click', () => {
  const b = $('sc-play');
  b.classList.remove('playing'); void b.offsetWidth; b.classList.add('playing');
  play(b.dataset.midi.split(',').map(Number), { gap: 0.3 }).then((ok) => { if (!ok) toast('Ton wird hier blockiert – Lautstärke und Lautlos-Schalter prüfen'); });
});
$('sc-chords').addEventListener('click', (e) => {
  const b = e.target.closest('[data-chord]');
  if (b) play(chordMidi(b.dataset.chord));
});
$('sc-board').addEventListener('click', playDot);
$('sc-board').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playDot(e); } });

$('m-start').addEventListener('click', () => (metro.running ? metroStop() : metroStart()));
$('m-up').addEventListener('click', () => setBpm(state.mBpm + 1));
$('m-down').addEventListener('click', () => setBpm(state.mBpm - 1));
$('m-up5').addEventListener('click', () => setBpm(state.mBpm + 5));
$('m-down5').addEventListener('click', () => setBpm(state.mBpm - 5));
$('m-range').addEventListener('input', (e) => setBpm(Number(e.target.value)));
$('m-sig').addEventListener('change', (e) => { state.mSig = e.target.value; metro.beat = 0; metro.sub = 0; renderMetro(); save(); });
$('m-subdiv').addEventListener('change', (e) => { state.mSub = Number(e.target.value); metro.sub = 0; renderMetro(); save(); });
$('m-accent').addEventListener('change', (e) => { state.mAccent = e.target.checked; renderMetro(); save(); });
$('m-tap').addEventListener('click', () => {
  const now = performance.now();
  metro.taps = metro.taps.filter((t) => now - t < 2500);
  metro.taps.push(now);
  if (metro.taps.length > 5) metro.taps.shift();
  if (metro.taps.length >= 2) {
    const gaps = metro.taps.slice(1).map((t, i) => t - metro.taps[i]);
    setBpm(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length));
  } else {
    toast('Weiter im Takt tippen');
  }
});
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && metro.running && !metro.wake) {
    try { metro.wake = await navigator.wakeLock?.request('screen'); } catch { /* egal */ }
  }
});
renderMetro();

// ---------- Meine Lieder ----------

const LOCAL_SONGS = 'griffbild:songs';
const lib = { db: null, uid: null, col: null, songs: [], mode: 'loading', armed: null, timer: null };

const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
const fmtDate = (ms) => {
  try { return new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); } catch { return ''; }
};
const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function loadLocalSongs() {
  try { return JSON.parse(localStorage.getItem(LOCAL_SONGS) || '[]'); } catch { return []; }
}
function saveLocalSongs(list) {
  try { localStorage.setItem(LOCAL_SONGS, JSON.stringify(list)); return true; } catch { return false; }
}

function currentSong() {
  return {
    title: state.title.trim(),
    text: state.text,
    offset: state.offset,
    notation: state.notation,
    updatedAt: Date.now(),
  };
}

async function saveSong() {
  const song = currentSong();
  if (!song.title) {
    toast('Bitte gib oben bei „Lied“ einen Titel ein');
    songInput.focus();
    return;
  }
  if (!song.text.trim()) { toast('Das Eingabefeld ist leer'); return; }
  // Gleiches Lied (gleiche ID und gleicher Titel) wird aktualisiert, sonst neu angelegt
  const existing = lib.songs.find((x) => x.id === state.songId);
  const id = existing && fold(existing.title) === fold(song.title) ? existing.id : newId();
  song.createdAt = existing && existing.id === id ? existing.createdAt || song.updatedAt : song.updatedAt;
  const btn = $('lib-save');
  btn.disabled = true;
  try {
    if (lib.mode === 'cloud') {
      await lib.col.doc(id).set(song);
    } else if (lib.mode === 'server' || (lib.mode === 'offline' && !window.claude?.use)) {
      await serverApi.put(id, song);
      await refreshServerSongs();
    } else {
      const list = loadLocalSongs().filter((x) => x.id !== id);
      list.push({ id, ...song });
      if (!saveLocalSongs(list)) throw new Error('local');
      lib.songs = list;
      renderLibrary();
    }
    state.songId = id;
    save();
    renderLibrary();
    toast(existing && existing.id === id ? 'Lied aktualisiert' : 'Lied gespeichert');
  } catch (err) {
    toast(err?.code === 'quota_exceeded' ? 'Speicher voll – lösche alte Lieder' : 'Speichern hat nicht geklappt');
  } finally {
    btn.disabled = false;
  }
}

async function deleteSong(id) {
  try {
    if (lib.mode === 'cloud') await lib.col.doc(id).delete();
    else if (lib.mode === 'server') { await serverApi.remove(id); await refreshServerSongs(); }
    else { lib.songs = loadLocalSongs().filter((x) => x.id !== id); saveLocalSongs(lib.songs); renderLibrary(); }
    if (state.songId === id) state.songId = null;
    toast('Lied gelöscht');
  } catch { toast('Löschen hat nicht geklappt'); }
}

function openSong(id) {
  const song = lib.songs.find((x) => x.id === id);
  if (!song) return;
  state.songId = song.id;
  state.title = song.title;
  songInput.value = song.title;
  updateWebLinks();
  // Gespeicherten Text in der Schreibweise lesen, in der er gespeichert wurde
  const savedGerman = (song.notation || 'de') === 'de';
  state.text = savedGerman === (state.notation === 'de') ? song.text : transposeText(song.text, 0, { ...opts(), parseGerman: savedGerman });
  state.offset = Number(song.offset) || 0;
  input.value = state.text;
  fit();
  render();
  setSearchStatus('', '');
  renderLibrary();
  toast(`„${song.title}“ geladen`);
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function renderLibrary() {
  const q = fold($('lib-search').value.trim());
  const sorted = [...lib.songs].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const list = q ? sorted.filter((x) => fold(x.title).includes(q) || fold(x.text).includes(q)) : sorted;
  $('lib-count').textContent = lib.songs.length ? `(${lib.songs.length})` : '';
  const note = $('lib-note');
  if (lib.mode === 'loading') note.textContent = 'Lieder werden geladen …';
  else if (lib.mode === 'cloud') note.textContent = 'In deinem Claude-Konto gespeichert, nur für dich sichtbar.';
  else if (lib.mode === 'server') note.textContent = 'Auf deinem Home Assistant gespeichert und in dessen Backups enthalten.';
  else if (lib.mode === 'offline') note.textContent = 'Der Speicher antwortet gerade nicht. Gespeicherte Lieder erscheinen, sobald er erreichbar ist.';
  else note.textContent = 'Nur in diesem Browser gespeichert. In der claude.ai-Ansicht werden Lieder in deinem Konto gespeichert.';
  const box = $('lib-list');
  if (!lib.songs.length) {
    box.innerHTML = `<p class="lib-empty">${lib.mode === 'loading' ? '' : 'Noch keine Lieder gespeichert. Lade ein Lied, gib oben einen Titel ein und tippe auf <b>Lied speichern</b>.'}</p>`;
    return;
  }
  if (!list.length) { box.innerHTML = `<p class="lib-empty">Kein Lied passt zu „${esc($('lib-search').value.trim())}“.</p>`; return; }
  const o = opts();
  box.innerHTML = list.map((x) => {
    const chords = extractChords(x.text, { ...o, parseGerman: (x.notation || 'de') === 'de' }).slice(0, 8).join(' ');
    const off = Number(x.offset) || 0;
    const armed = lib.armed === x.id;
    return `<div class="lib-item${x.id === state.songId ? ' current' : ''}">
      <button type="button" class="lib-open" data-open="${esc(x.id)}">
        <span class="lib-title">${esc(x.title)}</span>
        <span class="lib-meta">${esc(chords || 'ohne Akkorde')}</span>
        <span class="lib-date">${off ? `<b>${off > 0 ? '+' : '−'}${Math.abs(off)}</b> · ` : ''}${fmtDate(x.updatedAt)}</span>
      </button>
      <button type="button" class="lib-del${armed ? ' armed' : ''}" data-del="${esc(x.id)}" aria-label="${esc(x.title)} löschen">${armed ? 'Wirklich löschen?' : 'Löschen'}</button>
    </div>`;
  }).join('');
}

// Speicher auf dem Server (Home-Assistant-Add-on): relative Adressen, damit Ingress funktioniert
const serverApi = {
  async list() {
    const r = await fetch('api/songs', { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error('keine Liste');
    return data;
  },
  async put(id, song) {
    const r = await fetch(`api/songs/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(song) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
  async remove(id) {
    const r = await fetch(`api/songs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!r.ok && r.status !== 404) throw new Error(`HTTP ${r.status}`);
  },
};

async function refreshServerSongs() {
  try {
    lib.songs = (await serverApi.list()).filter((x) => x && typeof x.text === 'string');
    lib.mode = 'server';
  } catch {
    lib.mode = 'offline';
  }
  renderLibrary();
}

function useLocalLibrary() {
  lib.mode = 'local';
  lib.songs = loadLocalSongs();
  renderLibrary();
}

async function initLibrary() {
  renderLibrary();
  if (!window.claude?.use) {
    // Läuft die App im Home-Assistant-Add-on, antwortet dessen Speicher unter api/songs
    try {
      lib.songs = (await serverApi.list()).filter((x) => x && typeof x.text === 'string');
      lib.mode = 'server';
      renderLibrary();
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshServerSongs(); });
      return;
    } catch { /* kein Server: im Browser speichern */ }
    useLocalLibrary();
    return;
  }
  try {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    const uid = db && user ? await user.id() : null;
    if (!db || !uid) { useLocalLibrary(); return; }
    lib.db = db;
    lib.uid = uid;
    lib.col = db.collection(`data/users/${uid}`);
    lib.timer = setTimeout(() => { if (lib.mode === 'loading') { lib.mode = 'offline'; renderLibrary(); } }, 10000);
    lib.col.limit(1000).onSnapshot((snap) => {
      lib.songs = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() })).filter((x) => typeof x.text === 'string');
      if (!snap.metadata.fromCache) { clearTimeout(lib.timer); lib.mode = 'cloud'; }
      else if (lib.mode === 'loading') lib.mode = 'cloud';
      renderLibrary();
    }, () => {
      clearTimeout(lib.timer);
      useLocalLibrary();
    });
  } catch {
    useLocalLibrary();
  }
}

$('lib-save').addEventListener('click', saveSong);
$('lib-search').addEventListener('input', renderLibrary);
$('lib-list').addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  if (open) { openSong(open.dataset.open); return; }
  const del = e.target.closest('[data-del]');
  if (!del) return;
  if (lib.armed === del.dataset.del) { lib.armed = null; deleteSong(del.dataset.del); return; }
  lib.armed = del.dataset.del;
  renderLibrary();
  setTimeout(() => { if (lib.armed === del.dataset.del) { lib.armed = null; renderLibrary(); } }, 4000);
});
const libBox = $('library');
libBox.open = state.libOpen !== false;
libBox.addEventListener('toggle', () => { state.libOpen = libBox.open; save(); });
initLibrary();

render();
fit();
window.addEventListener('resize', fit);
