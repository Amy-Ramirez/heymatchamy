// Analiza cada clip: qué se ve (CLIP), calidad de imagen y si hay risas o voz.
import { abrir, fotogramas, audioMono } from './media';
import { clasificar, cargarClip, cargarRisas, risasYVoz, liberar, type Progreso } from './ai';
import type { ClipInfo, FrameInfo, AudioWin } from '../types';
import { caraEn, cargarCaras, liberarCaras } from './caras';

function rasgos(c: HTMLCanvasElement | OffscreenCanvas, prev: Uint8ClampedArray | null) {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const { width: w, height: h } = c;
  const d = ctx.getImageData(0, 0, w, h).data;
  let lum = 0, green = 0, lap = 0, mot = 0, n = 0;
  const L = new Float32Array(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    L[p] = l;
    lum += l;
    // "verde matcha": tono entre amarillo-verdoso y verde, algo saturado
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 40 && g === mx && (mx - mn) / mx > 0.18 && g > b + 12) green++;
    if (prev) mot += Math.abs(l - (0.299 * prev[i] + 0.587 * prev[i + 1] + 0.114 * prev[i + 2]));
    n++;
  }
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const p = y * w + x;
    lap += Math.abs(4 * L[p] - L[p - 1] - L[p + 1] - L[p - w] - L[p + w]);
  }
  return {
    bright: lum / n / 255,
    green: green / n,
    sharp: Math.min(1, lap / ((w * h) / 4) / 30),
    motion: prev ? Math.min(1, mot / n / 40) : 0,
    data: d,
  };
}

function miniatura(c: HTMLCanvasElement | OffscreenCanvas): string {
  const t = document.createElement('canvas');
  t.width = 90; t.height = 160;
  const x = t.getContext('2d')!;
  const s = Math.max(90 / c.width, 160 / c.height);
  x.drawImage(c as CanvasImageSource, (90 - c.width * s) / 2, (160 - c.height * s) / 2, c.width * s, c.height * s);
  return t.toDataURL('image/jpeg', 0.6);
}

export async function analizarClip(id: string, name: string, blob: Blob, p?: Progreso): Promise<ClipInfo> {
  const a = await abrir(blob);
  const t0 = performance.now();
  const n = Math.max(3, Math.min(12, Math.round(a.dur / 2)));
  const tiempos = Array.from({ length: n }, (_, i) => Math.min(a.dur - 0.05, (i + 0.5) * a.dur / n));
  const frames: FrameInfo[] = [];
  const copias: HTMLCanvasElement[] = [];
  let prev: Uint8ClampedArray | null = null;
  let thumb = '';
  let i = 0;
  for await (const wc of fotogramas(a, tiempos)) {
    const t = tiempos[i++];
    if (!wc) continue;
    // el sink reutiliza sus lienzos: copiamos cada fotograma
    const c = document.createElement('canvas');
    c.width = wc.canvas.width; c.height = wc.canvas.height;
    c.getContext('2d')!.drawImage(wc.canvas as CanvasImageSource, 0, 0);
    const r = rasgos(c, prev);
    prev = new Uint8ClampedArray(r.data);
    copias.push(c);
    frames.push({ t, sharp: r.sharp, bright: r.bright, motion: r.motion, green: r.green, face: await caraEn(c), cats: {} as FrameInfo['cats'] });
    if (!thumb || i === Math.ceil(n / 2)) thumb = miniatura(c);
  }
  const t1 = performance.now();
  p?.(`${name}: reconociendo ${frames.length} planos`);
  const cats = await clasificar(copias);
  cats.forEach((c, k) => { frames[k].cats = c; });
  const t2 = performance.now();
  const hayPersona = frames.some((f) => f.face > 0.3 || f.cats.persona > 0.3);
  // Audio: volumen por ventanas y risas/voz en los picos
  const audio: AudioWin[] = [];
  if (a.hasAudio) {
    const sr = 16000;
    const mono = await audioMono(a, 0, a.dur, sr);
    const win = 2;
    for (let t = 0; t + 0.5 < a.dur; t += win) {
      const seg = mono.subarray(Math.round(t * sr), Math.round(Math.min(a.dur, t + win) * sr));
      let s = 0;
      for (const v of seg) s += v * v;
      audio.push({ t, dur: Math.min(win, a.dur - t), rms: Math.sqrt(s / Math.max(1, seg.length)), laugh: 0, speech: 0 });
    }
    // solo las ventanas más fuertes (ahorra batería): máximo 8 por clip
    // risas solo donde sales tú (para las tomas falsas): máximo 3 ventanas por clip
    const fuertes = hayPersona ? [...audio].sort((x, y) => y.rms - x.rms).slice(0, 3).filter((w) => w.rms > 0.012) : [];
    for (const w of fuertes) {
      const ini = Math.max(0, w.t - 0.5), fin = Math.min(a.dur, w.t + w.dur + 0.5);
      const r = await risasYVoz(mono.slice(Math.round(ini * sr), Math.round(fin * sr)));
      w.laugh = r.laugh; w.speech = r.speech;
    }
  }
  a.input.dispose?.();
  console.info(`[analisis] ${name}: ${a.dur.toFixed(1)}s, ${frames.length} fotogramas · decodificar ${(t1 - t0).toFixed(0)} ms · CLIP ${(t2 - t1).toFixed(0)} ms · audio ${(performance.now() - t2).toFixed(0)} ms`);
  return { id, name, dur: a.dur, w: a.w, h: a.h, hasAudio: a.hasAudio, thumb, frames, audio };
}

export async function analizarTodo(
  archivos: { id: string; name: string; blob: Blob }[], p: Progreso,
): Promise<ClipInfo[]> {
  await cargarClip(p);
  await cargarRisas(p);
  await cargarCaras();
  const out: ClipInfo[] = [];
  for (const [k, f] of archivos.entries()) {
    p(`Analizando clip ${k + 1} de ${archivos.length}`, k / archivos.length);
    try {
      out.push(await analizarClip(f.id, f.name, f.blob, (m) => p(m, (k + 0.5) / archivos.length)));
    } catch (e) {
      console.warn('No se pudo analizar', f.name, e);
    }
  }
  await liberar();
  liberarCaras();
  return out;
}
