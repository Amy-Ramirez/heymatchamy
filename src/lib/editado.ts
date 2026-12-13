// Vídeos que ya editaste tú (como el Día 1): no se tocan. Solo se buscan sus cortes para saber
// dónde está la carta (para las pegatinas de precio), y se sacan los subtítulos de su propio audio.
import type { Cat, ClipInfo, Segment, SectionId, Word } from '../types';
import { abrir, audioMono, fotogramas } from './media';
import { clasificar, liberar, transcribir, type Progreso } from './ai';
import { uid } from './autoedit';

const SECCION: Record<Cat, SectionId> = {
  fachada: 'lugar', interior: 'ambiente', arte: 'ambiente', carta: 'carta', comida: 'comida',
  persona: 'sorbo', matcha: 'ficha', vertido: 'ficha', preparacion: 'preparacion', nada: 'ambiente',
};

/** Huella de color 4×4 y saturación media de un fotograma pequeño. */
function huella(c: HTMLCanvasElement | OffscreenCanvas) {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const { width: w, height: h } = c;
  const d = ctx.getImageData(0, 0, w, h).data;
  const f: number[] = [];
  let sat = 0, n = 0;
  for (let by = 0; by < 4; by++) for (let bx = 0; bx < 4; bx++) {
    let r = 0, g = 0, b = 0, k = 0;
    for (let y = Math.floor(by * h / 4); y < Math.floor((by + 1) * h / 4); y += 2) for (let x = Math.floor(bx * w / 4); x < Math.floor((bx + 1) * w / 4); x += 2) {
      const i = (y * w + x) * 4;
      r += d[i]; g += d[i + 1]; b += d[i + 2]; k++;
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      sat += mx ? (mx - mn) / mx : 0; n++;
    }
    f.push(r / Math.max(1, k), g / Math.max(1, k), b / Math.max(1, k));
  }
  return { f, sat: sat / Math.max(1, n) };
}
const dist = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;

/** Huellas en esos instantes (el lector reutiliza sus lienzos: se calcula al momento). */
async function huellas(a: Awaited<ReturnType<typeof abrir>>, ts: number[]) {
  const out: ReturnType<typeof huella>[] = [];
  for await (const wc of fotogramas(a, ts, 48)) out.push(wc ? huella(wc.canvas) : { f: [], sat: 0 });
  return out;
}

/**
 * Sin subtítulos en tu intro (ya lleva el «21 días probando matchas» escrito)
 * ni en la parte en blanco y negro del final (igual que en los vídeos de la serie).
 */
export function recortarSubs(ws: Word[], segs: Segment[]) {
  let t = 0, ini = 0, fin = Infinity;
  for (const s of segs) {
    if (s.section === 'gancho') ini = t + s.dur;
    if (s.section === 'tomas' && fin === Infinity) fin = t;
    t += s.dur;
  }
  return ws.filter((w) => w.a >= ini - 0.1 && w.a < fin);
}

const sinTildes = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]/g, '');
function lev(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/**
 * Corrige lo que el transcriptor suele oír mal: «macha» → «matcha», y el nombre de la cafetería,
 * la bebida y la comida tal como los escribiste (aunque los oiga partidos en dos palabras).
 */
export function corregirSubs(ws: Word[], nombres: string[]): Word[] {
  const out = ws.map((w) => ({ ...w, w: w.w.replace(/^(m[ae]t?chas?|m[ae]tch|mancha)(?=[.,!?…]*$)/i, (m) => (m[0] === 'M' ? 'M' : 'm') + 'atcha' + (/s$/i.test(m) ? 's' : '')) }));
  // precios partidos: «3 -80» / «3 .80» → «3,80»
  for (let i = out.length - 2; i >= 0; i--) {
    const a = out[i].w, b = out[i + 1].w;
    if (/^\d{1,2}$/.test(a) && /^[-.,'´]\d{2}[.,!?…]*$/.test(b)) out.splice(i, 2, { ...out[i], w: a + ',' + b.slice(1), b: out[i + 1].b });
  }
  for (const nombre of nombres.map((n) => n.trim()).filter((n) => n.length >= 3)) {
    const objetivo = sinTildes(nombre), n = nombre.split(/\s+/).length;
    for (let i = 0; i < out.length; i++) {
      for (const k of [n, n + 1, n - 1].filter((x) => x >= 1)) {
        if (i + k > out.length) continue;
        const trozo = out.slice(i, i + k);
        const junto = sinTildes(trozo.map((w) => w.w).join(''));
        const tope = objetivo.length < 6 ? 0 : Math.floor(objetivo.length / 4);
        const dist = lev(junto, objetivo);
        if (junto.length < 3 || dist > tope || junto === objetivo && trozo.map((w) => w.w).join(' ').replace(/[.,!?…]+$/, '') === nombre) continue;
        // no comerse la palabra de al lado («un iced matcha latte» no es el nombre entero)
        if (k > 1 && [trozo.slice(1), trozo.slice(0, -1)].some((x) => lev(sinTildes(x.map((w) => w.w).join('')), objetivo) <= dist)) continue;
        const punt = (trozo[k - 1].w.match(/[.,!?…]+$/) ?? [''])[0];
        const pal = nombre.split(/\s+/);
        // reparte el nombre en las palabras que ocupaba (para no descuadrar los tiempos)
        const rep: Word[] = pal.length === k ? trozo.map((w, j) => ({ ...w, w: pal[j] })) : [{ ...trozo[0], w: nombre, b: trozo[k - 1].b }];
        rep[rep.length - 1].w += punt;
        out.splice(i, k, ...rep);
        break;
      }
    }
  }
  return out;
}

export async function prepararEditado(clipId: string, name: string, blob: Blob, prog: Progreso, conSubs = true): Promise<{ clip: ClipInfo; segments: Segment[]; palabras: Word[] }> {
  const a = await abrir(blob);
  let mono: Float32Array | null = null;
  let hecho: { clip: ClipInfo; segments: Segment[] };
  try {
    const dur = a.dur;
    // 1) cortes: fotogramas pequeñitos cada 0,2 s y dónde cambia de golpe la imagen
    prog('Buscando los cortes de tu vídeo…', 0.05);
    const paso = 0.2;
    const ts = Array.from({ length: Math.max(2, Math.floor((dur - 0.05) / paso)) }, (_, i) => +(i * paso).toFixed(3));
    const hs = await huellas(a, ts);
    const ds = hs.map((h, i) => (i && h.f.length && hs[i - 1].f.length ? dist(h.f, hs[i - 1].f) : 0));
    const med = [...ds].sort((x, y) => x - y)[Math.floor(ds.length / 2)] || 1;
    const umbral = Math.max(16, med * 4);
    const toscos: number[] = [];
    for (let i = 1; i < ds.length; i++) if (ds[i] > umbral && ds[i] >= (ds[i - 1] ?? 0) && ds[i] >= (ds[i + 1] ?? 0)) toscos.push(i);
    // 2) afinar cada corte al fotograma (1/30 s)
    prog('Afinando los cortes…', 0.25);
    const cortes: number[] = [];
    for (const i of toscos) {
      const t0 = ts[i - 1], fino = Array.from({ length: 7 }, (_, k) => +(t0 + (k * paso) / 6).toFixed(3));
      const hf = await huellas(a, fino);
      let mejor = 1, dm = -1;
      for (let k = 1; k < hf.length; k++) { const d = hf[k].f.length && hf[k - 1].f.length ? dist(hf[k].f, hf[k - 1].f) : 0; if (d > dm) { dm = d; mejor = k; } }
      cortes.push(fino[mejor]);
    }
    // 3) planos (los de menos de medio segundo se juntan con el anterior)
    const bordes = [0, ...cortes, dur];
    const planos: [number, number][] = [];
    for (let k = 0; k + 1 < bordes.length; k++) {
      const p: [number, number] = [bordes[k], bordes[k + 1]];
      if (planos.length && p[1] - p[0] < 0.5) planos[planos.length - 1][1] = p[1];
      else planos.push(p);
    }
    // un primer «plano» de un instante (un fotograma suelto al empezar) va con el siguiente
    if (planos.length > 1 && planos[0][1] - planos[0][0] < 0.5) { planos[1][0] = 0; planos.shift(); }
    // 4) qué se ve en cada plano (el fotograma del medio)
    prog(`Viendo qué sale en cada uno de los ${planos.length} planos…`, 0.4);
    const mids = planos.map(([x, y]) => +((x + y) / 2).toFixed(3));
    const lienzos: HTMLCanvasElement[] = [];
    for await (const wc of fotogramas(a, mids, 224)) {
      const c = document.createElement('canvas');
      if (wc) { c.width = wc.canvas.width; c.height = wc.canvas.height; c.getContext('2d')!.drawImage(wc.canvas as CanvasImageSource, 0, 0); }
      lienzos.push(c);
    }
    const res = await clasificar(lienzos);
    const satMid = lienzos.map((c) => (c.width ? huella(c).sat : 1));
    const thumbC = lienzos[Math.min(1, lienzos.length - 1)];
    const thumb = (() => {
      const t = document.createElement('canvas'); t.width = 90; t.height = 160;
      if (thumbC?.width) { const s = Math.max(90 / thumbC.width, 160 / thumbC.height); t.getContext('2d')!.drawImage(thumbC, (90 - thumbC.width * s) / 2, (160 - thumbC.height * s) / 2, thumbC.width * s, thumbC.height * s); }
      return t.toDataURL('image/jpeg', 0.6);
    })();
    await liberar();
    const segments: Segment[] = planos.map(([x, y], k) => {
      const cats = res[k]?.cats;
      const mejor = cats ? (Object.entries(cats) as [Cat, number][]).sort((p, q) => q[1] - p[1])[0][0] : 'nada';
      let section: SectionId = SECCION[mejor];
      if (k === 0 && x < 0.1 && y <= 4.5) section = 'gancho';                 // tu intro
      else if (k >= planos.length - 2 && satMid[k] < 0.06) section = 'tomas';  // final en blanco y negro
      return { id: uid(), clipId, section, start: +x.toFixed(3), dur: +(y - x).toFixed(3), speed: 1, zoom: 'fijo', focus: [0.5, 0.5], crop: 1, bw: false, clipVol: 1 };
    });
    // 5) el sonido, para los subtítulos con tu voz del propio vídeo
    if (a.hasAudio && conSubs) {
      prog('Sacando el sonido de tu vídeo…', 0.55);
      mono = await audioMono(a, 0, dur, 16000);
    }
    const clip: ClipInfo = { id: clipId, name, dur, w: a.w, h: a.h, hasAudio: a.hasAudio, thumb, frames: [], audio: [] };
    hecho = { clip, segments };
  } finally {
    a.input.dispose?.();
  }
  // con el vídeo ya cerrado (deja memoria al transcriptor)
  let palabras: Word[] = [];
  if (mono) {
    prog('Escuchando tu voz para los subtítulos…', 0.6);
    palabras = recortarSubs(await transcribir(mono, (m, f) => prog(m, 0.6 + 0.38 * (f ?? 0))), hecho.segments);
  }
  return { ...hecho, palabras };
}

/** Saca el sonido del vídeo ya editado (a 16 kHz, para el transcriptor) y lo cierra. */
export async function sonidoDe(blob: Blob): Promise<Float32Array | null> {
  const a = await abrir(blob);
  try { return a.hasAudio ? await audioMono(a, 0, a.dur, 16000) : null; } finally { a.input.dispose?.(); }
}
