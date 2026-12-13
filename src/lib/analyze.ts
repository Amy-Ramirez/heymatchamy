// Analiza cada clip: qué se ve (CLIP), sus rasgos (tipo de matcha, comida, local), calidad de imagen y volumen.
import { abrir, fotogramas, fotogramasClave, audioMono } from './media';
import { clasificar, type Progreso } from './ai';
import type { ClipInfo, FrameInfo, AudioWin } from '../types';
import { caraEn } from './caras';
import { buscarCortes, partirClip, tramosDe } from './cortes';

function rasgosImagen(c: HTMLCanvasElement, prev: Uint8ClampedArray | null) {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const { width: w, height: h } = c;
  const d = ctx.getImageData(0, 0, w, h).data;
  let lum = 0, green = 0, lap = 0, mot = 0, n = 0;
  let gh = 0, gs = 0, gl = 0, gx = 0, gy = 0;
  const L = new Float32Array(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    L[p] = l;
    lum += l;
    // "verde matcha": tono entre amarillo-verdoso y verde, algo saturado
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 40 && g === mx && (mx - mn) / mx > 0.18 && g > b + 12) {
      green++;
      // HSL para describir el color del matcha
      const dl = (mx - mn) / 255, ll = (mx + mn) / 510;
      const hh = 60 * (((b - r) / Math.max(1, mx - mn)) + 2);
      gh += hh; gs += dl / Math.max(1e-3, 1 - Math.abs(2 * ll - 1)); gl += ll;
      gx += p % w; gy += Math.floor(p / w);
    }
    if (prev) mot += Math.abs(l - (0.299 * prev[i] + 0.587 * prev[i + 1] + 0.114 * prev[i + 2]));
    n++;
  }
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const p = y * w + x;
    lap += Math.abs(4 * L[p] - L[p - 1] - L[p + 1] - L[p - w] - L[p + w]);
  }
  // huella de color 4×4 para reconocer planos casi iguales
  const firma: number[] = [];
  for (let by = 0; by < 4; by++) for (let bx = 0; bx < 4; bx++) {
    let r = 0, g = 0, b = 0, k = 0;
    for (let y = Math.floor(by * h / 4); y < Math.floor((by + 1) * h / 4); y += 3) for (let x = Math.floor(bx * w / 4); x < Math.floor((bx + 1) * w / 4); x += 3) {
      const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; k++;
    }
    firma.push(Math.round(r / Math.max(1, k)), Math.round(g / Math.max(1, k)), Math.round(b / Math.max(1, k)));
  }
  return {
    firma,
    centroVerde: green > n * 0.01 ? [gx / green / w, gy / green / h] as [number, number] : null,
    bright: lum / n / 255,
    green: green / n,
    sharp: Math.min(1, lap / ((w * h) / 4) / 30),
    motion: prev ? Math.min(1, mot / n / 40) : 0,
    hsl: green ? { h: gh / green, s: Math.min(1, gs / green), l: gl / green, n: green } : null,
    data: d,
  };
}

export function miniatura(c: HTMLCanvasElement | OffscreenCanvas): string {
  const t = document.createElement('canvas');
  t.width = 90; t.height = 160;
  const x = t.getContext('2d')!;
  const s = Math.max(90 / c.width, 160 / c.height);
  x.drawImage(c as CanvasImageSource, (90 - c.width * s) / 2, (160 - c.height * s) / 2, c.width * s, c.height * s);
  return t.toDataURL('image/jpeg', 0.6);
}

/** De qué categoría del plano sale la evidencia para cada grupo de rasgos. */
function pesoGrupo(g: string, f: FrameInfo): number {
  const c = f.cats;
  const producto = Math.max(c.matcha, c.vertido) * ((f.face ?? 0) > 0.45 ? 0.5 : 1);
  switch (g) {
    case 'temp': case 'tipo': case 'arte': case 'vaso': case 'color': return producto;
    case 'prep': return Math.max(c.preparacion, c.vertido * 0.7);
    case 'comida': return c.comida;
    case 'local': return c.interior + c.arte * 0.5;
    case 'fuera': return c.fachada;
    default: return 0;
  }
}

/**
 * Analiza un vídeo. Si trae varias tomas dentro (cortes de imagen), devuelve un clip por toma
 * (todos con el mismo archivo), para que ningún plano del montaje cambie de imagen a mitad.
 */
export async function analizarClip(id: string, name: string, blob: Blob, p?: Progreso, partir = true): Promise<ClipInfo[]> {
  const a = await abrir(blob);
  const t0 = performance.now();
  let tramos: [number, number][] = [[0, a.dur]];
  if (partir) {
    try { p?.(`${name}: buscando cortes`); tramos = tramosDe(await buscarCortes(a), a.dur); }
    catch (e) { console.warn('[cortes]', name, e); }
  }
  const varias = tramos.length > 1 || tramos[0][0] > 0.01;
  const tramoDe = (t: number) => Math.max(0, tramos.findIndex(([x, y]) => t >= x - 0.02 && t <= y + 0.02));
  // un fotograma cada ~1,5 s (3–10): suficiente para saber qué pasa en cada momento del clip; con varias tomas, en cada una
  const n = Math.max(3, Math.min(10, Math.round(a.dur / 1.5)));
  const tiempos = !varias ? Array.from({ length: n }, (_, i) => Math.min(a.dur - 0.05, (i + 0.5) * a.dur / n))
    : tramos.flatMap(([x, y]) => { const k = Math.max(1, Math.min(8, Math.round((y - x) / 1.5))); return Array.from({ length: k }, (_, i) => +(x + (i + 0.5) * (y - x) / k).toFixed(3)); });
  // con varias tomas, los fotogramas exactos (el fotograma clave más cercano podría ser de la toma de antes)
  let lista: { t: number; c: HTMLCanvasElement; mov?: number }[] | null = varias ? null : await fotogramasClave(a, tiempos);
  if (!lista) {
    lista = [];
    let i = 0;
    for await (const wc of fotogramas(a, tiempos)) {
      const t = tiempos[i++];
      if (!wc) continue;
      // el sink reutiliza sus lienzos: copiamos cada fotograma
      const c = document.createElement('canvas');
      c.width = wc.canvas.width; c.height = wc.canvas.height;
      c.getContext('2d')!.drawImage(wc.canvas as CanvasImageSource, 0, 0);
      lista.push({ t, c });
    }
  }
  const frames: FrameInfo[] = [];
  const hsl: ({ h: number; s: number; l: number; n: number } | null)[] = [];
  let prev: Uint8ClampedArray | null = null;
  let tramoPrev = -1;
  for (const { t, c } of lista) {
    // el movimiento se mide dentro de cada toma (el salto de un corte no es movimiento)
    if (tramoDe(t) !== tramoPrev) { prev = null; tramoPrev = tramoDe(t); }
    const r = rasgosImagen(c, prev);
    prev = new Uint8ClampedArray(r.data);
    hsl.push(r.hsl);
    const cara = await caraEn(c);
    const mov = lista.find((x) => x.c === c)?.mov;
    frames.push({
      t, sharp: r.sharp, bright: r.bright, motion: mov ?? r.motion, green: r.green, face: cara.s, cats: {} as FrameInfo['cats'],
      fx: cara.x, fy: cara.y, gx: r.centroVerde?.[0], gy: r.centroVerde?.[1], firma: r.firma,
    });
  }
  const mitad = lista[Math.floor(lista.length / 2)]?.c;
  const thumb = mitad ? miniatura(mitad) : '';
  // la miniatura de cada toma: su fotograma del medio
  const thumbs = tramos.map((_, k) => { const de = lista!.filter((x) => tramoDe(x.t) === k); const c = de[Math.floor(de.length / 2)]?.c; return c ? miniatura(c) : thumb; });
  const t1 = performance.now();
  p?.(`${name}: reconociendo ${frames.length} planos`);
  const res = await clasificar(lista.map((x) => x.c));
  res.forEach((r, k) => { frames[k].cats = r.cats; });

  // rasgos del clip: media ponderada por lo que se ve en cada fotograma
  const rasgos: Record<string, number> = {}, peso: Record<string, number> = {};
  res.forEach((r, k) => {
    for (const [g, ops] of Object.entries(r.rasgos)) {
      const w = pesoGrupo(g, frames[k]);
      if (w < 0.08) continue;
      peso[g] = (peso[g] ?? 0) + w;
      for (const [o, v] of Object.entries(ops)) rasgos[`${g}.${o}`] = (rasgos[`${g}.${o}`] ?? 0) + w * v;
    }
  });
  for (const k of Object.keys(rasgos)) rasgos[k] /= peso[k.split('.')[0]];
  // color del matcha: solo en planos de bebida
  let verde: ClipInfo['verde'];
  const vs = hsl.map((x, k) => (x && pesoGrupo('tipo', frames[k]) > 0.3 && frames[k].green > 0.02 ? x : null)).filter(Boolean) as NonNullable<ClipInfo['verde']>[];
  if (vs.length) {
    const tot = vs.reduce((s, x) => s + x.n, 0);
    verde = { h: vs.reduce((s, x) => s + x.h * x.n, 0) / tot, s: vs.reduce((s, x) => s + x.s * x.n, 0) / tot, l: vs.reduce((s, x) => s + x.l * x.n, 0) / tot, n: vs.length };
  }
  const t2 = performance.now();

  // Audio: volumen por ventanas (para las tomas falsas automáticas, si no eliges tú la parte graciosa)
  const hayPersona = frames.some((f) => f.face > 0.3 || f.cats.persona > 0.3);
  const audio: AudioWin[] = [];
  if (a.hasAudio && hayPersona) {
    const sr = 8000;
    const mono = await audioMono(a, 0, a.dur, sr);
    const win = 2;
    for (let t = 0; t + 0.5 < a.dur; t += win) {
      const seg = mono.subarray(Math.round(t * sr), Math.round(Math.min(a.dur, t + win) * sr));
      let s = 0;
      for (const v of seg) s += v * v;
      audio.push({ t, dur: Math.min(win, a.dur - t), rms: Math.sqrt(s / Math.max(1, seg.length)), laugh: 0, speech: 0 });
    }
  }
  a.input.dispose?.();
  console.info(`[analisis] ${name}: ${a.dur.toFixed(1)}s, ${frames.length} fotogramas · decodificar ${(t1 - t0).toFixed(0)} ms · CLIP ${(t2 - t1).toFixed(0)} ms · audio ${(performance.now() - t2).toFixed(0)} ms`);
  const info: ClipInfo = { id, name, dur: a.dur, w: a.w, h: a.h, hasAudio: a.hasAudio, thumb, frames, audio, rasgos, peso, verde };
  if (!partir) return [info];
  if (varias) console.info(`[cortes] ${name}: ${tramos.length} tomas`, tramos);
  return partirClip(info, tramos, thumbs);
}
