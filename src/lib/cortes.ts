// Cortes dentro de un vídeo: un clip que ya trae varias tomas (descargado, de la cámara de TikTok o Instagram, de CapCut…)
// se trata como varios vídeos, uno por toma. Así un plano del montaje nunca cambia de imagen a mitad.
import type { AudioWin, ClipInfo, FrameInfo, Project } from '../types';
import { fotogramas, type Abierto } from './media';

/** Huella de color 4×4 y saturación media de un fotograma pequeño. */
export function huella(c: HTMLCanvasElement | OffscreenCanvas) {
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
export const dist = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;

/** Huellas en esos instantes (el lector reutiliza sus lienzos: se calcula al momento). */
export async function huellas(a: Abierto, ts: number[], parar?: () => boolean) {
  const out: ReturnType<typeof huella>[] = [];
  for await (const wc of fotogramas(a, ts, 48)) {
    if (parar?.()) throw new Error('pausa');
    out.push(wc ? huella(wc.canvas) : { f: [], sat: 0 });
  }
  return out;
}

/**
 * Instantes donde empieza una toma nueva. Un corte es un salto de golpe entre dos fotogramas seguidos
 * (mucho mayor que cualquier otro cambio a su alrededor); mover la cámara o cambiar la luz cambia la imagen
 * poco a poco y no cuenta.
 */
export async function buscarCortes(a: Abierto, parar?: () => boolean): Promise<number[]> {
  const paso = 0.2;
  if (a.dur < 1) return [];
  const ts = Array.from({ length: Math.max(2, Math.floor((a.dur - 0.05) / paso)) }, (_, i) => +(i * paso).toFixed(3));
  const hs = await huellas(a, ts, parar);
  const ds = hs.map((h, i) => (i && h.f.length && hs[i - 1].f.length ? dist(h.f, hs[i - 1].f) : 0));
  const med = [...ds].sort((x, y) => x - y)[Math.floor(ds.length / 2)] || 1;
  const umbral = Math.max(16, med * 4);
  const cortes: number[] = [];
  for (let i = 1; i < ds.length; i++) {
    if (!(ds[i] > umbral && ds[i] >= (ds[i - 1] ?? 0) && ds[i] >= (ds[i + 1] ?? 0))) continue;
    // fotograma a fotograma (1/30 s) en ese trozo: ¿hay un salto claramente mayor que los demás?
    const fino = Array.from({ length: 8 }, (_, k) => +(ts[i - 1] + k / 30).toFixed(3));
    const hf = await huellas(a, fino, parar);
    const df = hf.slice(1).map((h, k) => (h.f.length && hf[k].f.length ? dist(h.f, hf[k].f) : 0));
    const k = df.reduce((m, x, j) => (x > df[m] ? j : m), 0);
    const segundo = Math.max(...df.filter((_, j) => j !== k), 0);
    if (df[k] >= 16 && df[k] >= 6 * segundo) cortes.push(fino[k + 1]);
  }
  return cortes;
}

/** Las tomas (inicio y fin en el archivo) que dejan esos cortes; los trocitos de menos de medio segundo no sirven. */
export function tramosDe(cortes: number[], dur: number): [number, number][] {
  const bordes = [0, ...cortes, dur];
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < bordes.length; k++) {
    const a = k ? bordes[k] + 0.01 : 0;               // el primer fotograma de la toma nueva
    const b = k + 2 < bordes.length ? bordes[k + 1] - 1 / 30 : dur; // sin el fotograma del corte
    if (b - a >= 0.5) out.push([+a.toFixed(3), +b.toFixed(3)]);
  }
  return out.length ? out : [[0, dur]];
}

/** El archivo guardado de un clip (las tomas de un mismo vídeo comparten archivo) y dónde empieza en él. */
export const archivoDe = (c: ClipInfo) => c.archivo ?? c.id;
export const desdeDe = (c?: ClipInfo) => c?.desde ?? 0;
/** Cuántos vídeos subiste (no cuántas tomas salen de ellos). */
export const nVideos = (p: Project) => new Set(p.clips.map(archivoDe)).size;

/**
 * Un clip por toma. `thumbs`: la miniatura de cada toma (si no, la del vídeo entero).
 * Fotogramas y sonido van a su toma, con el tiempo contado desde el principio de la toma.
 */
export function partirClip(c: ClipInfo, tramos: [number, number][], thumbs?: string[]): ClipInfo[] {
  const base = c.desde ?? 0;
  const archivo = archivoDe(c);
  if (tramos.length === 1 && tramos[0][0] === 0 && Math.abs(tramos[0][1] - c.dur) < 0.02) return [{ ...c, cortes: [] }];
  return tramos.map(([a, b], k) => {
    const dentro = (t: number) => t >= a - 0.01 && t <= b + 0.01;
    let frames: FrameInfo[] = c.frames.filter((f) => dentro(f.t)).map((f) => ({ ...f, t: +Math.min(b - a, Math.max(0, f.t - a)).toFixed(3) }));
    // ninguna muestra en esta toma: la más cercana, en su centro (para que el montaje sepa qué hay)
    if (!frames.length && c.frames.length) {
      const m = (a + b) / 2;
      const f = [...c.frames].sort((x, y) => Math.abs(x.t - m) - Math.abs(y.t - m))[0];
      frames = [{ ...f, t: +((b - a) / 2).toFixed(3), motion: 0 }];
    }
    const audio: AudioWin[] = c.audio.filter((w) => w.t + w.dur > a && w.t < b)
      .map((w) => { const t0 = Math.max(a, w.t), t1 = Math.min(b, w.t + w.dur); return { ...w, t: +(t0 - a).toFixed(3), dur: +(t1 - t0).toFixed(3) }; })
      .filter((w) => w.dur > 0.3);
    return {
      ...c, id: k ? `${c.id}.${k}` : c.id, name: tramos.length > 1 ? `${c.name} (toma ${k + 1})` : c.name,
      archivo, desde: +(base + a).toFixed(3), dur: +(b - a).toFixed(3), thumb: thumbs?.[k] ?? c.thumb, frames, audio, cortes: [],
    };
  });
}

/**
 * Cambia en el proyecto un clip por sus tomas. Cada plano que lo usaba pasa a la toma donde más se veía,
 * con la misma duración (si la toma se queda corta, más lento; y si ni así, se queda quieto en su último fotograma):
 * el resto del vídeo y tu voz no se mueven.
 */
export function ponerTomas(q: Project, clipId: string, piezas: ClipInfo[]) {
  const viejo = q.clips.find((c) => c.id === clipId);
  if (!viejo) return;
  const d0 = desdeDe(viejo);
  const fin = (z: ClipInfo) => desdeDe(z) + z.dur;
  // la toma que más tiempo cubre de [a, b] (en tiempo del archivo)
  const toma = (a: number, b: number) => piezas.reduce((m, z) => {
    const ov = (x: ClipInfo) => Math.min(b, fin(x)) - Math.max(a, desdeDe(x));
    const dz = ov(z), dm = ov(m);
    if (Math.abs(dz - dm) > 1e-3) return dz > dm ? z : m;
    // ninguna (o igual): la más cercana
    const cerca = (x: ClipInfo) => Math.min(Math.abs(desdeDe(x) - a), Math.abs(fin(x) - b));
    return cerca(z) < cerca(m) ? z : m;
  });
  /** Un trozo de largo `L` que empezaba en `a` (tiempo del clip viejo): su toma y dónde empieza en ella. */
  const llevar = (a: number, L: number) => {
    const fa = d0 + a, z = toma(fa, fa + L);
    const ini = Math.max(0, Math.min(z.dur - Math.min(L, z.dur), fa - desdeDe(z)));
    return { z, ini: +ini.toFixed(3) };
  };
  for (const s of q.segments) {
    if (s.clipId !== clipId) continue;
    const L = s.dur * s.speed;
    const { z, ini } = llevar(s.start, L);
    s.clipId = z.id; s.start = ini;
    if (L > z.dur - ini) s.speed = Math.max(0.5, +((z.dur - ini) / s.dur).toFixed(2));
  }
  if (q.graciosa?.clipId === clipId) { const { z, ini } = llevar(q.graciosa.start, q.graciosa.dur); q.graciosa = { clipId: z.id, start: ini, dur: +Math.min(q.graciosa.dur, z.dur - ini).toFixed(3) }; }
  q.tomasCands = (q.tomasCands ?? []).map((x) => { if (x.clipId !== clipId) return x; const { z, ini } = llevar(x.start, x.dur); return { ...x, clipId: z.id, start: ini, dur: +Math.min(x.dur, z.dur - ini).toFixed(3) }; });
  q.descartes = q.descartes?.map((x) => { if (x.clipId !== clipId) return x; const { z, ini } = llevar(x.a, x.b - x.a); return { clipId: z.id, a: ini, b: +Math.min(z.dur, ini + x.b - x.a).toFixed(3) }; });
  if (q.portada?.clipId === clipId) { const { z, ini } = llevar(q.portada.t, 0.05); q.portada = { ...q.portada, clipId: z.id, t: ini }; }
  const i = q.clips.indexOf(viejo);
  q.clips.splice(i, 1, ...piezas);
}
