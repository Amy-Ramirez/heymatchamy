// Modelos de IA que corren DENTRO del móvil (transformers.js). Se descargan una vez y quedan en caché.
import {
  env, pipeline, AutoProcessor, CLIPVisionModelWithProjection, RawImage,
  type ProgressInfo,
} from '@huggingface/transformers';
import textEmb from './clip-text.json';
import rasgosEmb from './clip-rasgos.json';
import type { Cat, Word } from '../types';
import { INVENTADO, SR, esRelleno, sinBucles, trozosDeVoz } from './oido';
import { ErrorNube, hayNube, transcribirNube } from './nube';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated && env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 2);
}

/** GPU del móvil si está disponible (iOS 26 / Chrome), si no CPU. */
let gpu: Promise<boolean> | null = null;
export function hayGPU(): Promise<boolean> {
  if (!gpu) gpu = (async () => {
    try { return !!(await (navigator as any).gpu?.requestAdapter()); } catch { return false; }
  })();
  return gpu;
}
/** iPhone / iPad (los iPad nuevos dicen ser un Mac con pantalla táctil). */
export const esIOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
async function opciones() {
  // En el iPhone, CPU: la GPU (WebGPU) gasta tanta memoria que iOS cierra la app a mitad de analizar.
  return !esIOS && (await hayGPU()) ? { device: 'webgpu' as const, dtype: 'fp16' as const } : { device: 'wasm' as const, dtype: 'q8' as const };
}

export type Progreso = (msg: string, frac?: number) => void;

function cbDescarga(nombre: string, p?: Progreso) {
  const archivos: Record<string, { l: number; t: number }> = {};
  return (i: ProgressInfo) => {
    if (i.status === 'progress' && 'file' in i) {
      archivos[i.file] = { l: i.loaded, t: i.total };
      const l = Object.values(archivos).reduce((s, x) => s + x.l, 0);
      const t = Object.values(archivos).reduce((s, x) => s + x.t, 0);
      p?.(`Descargando ${nombre} (solo la primera vez): ${(l / 1e6).toFixed(0)} de ${(t / 1e6).toFixed(0)} MB`, t ? l / t : undefined);
    }
  };
}

// ------------------------------------------------------------------ CLIP: ¿qué hay en el plano?
const CLIP = 'Xenova/clip-vit-base-patch32';
let clip: { proc: any; model: any } | null = null;

export async function cargarClip(p?: Progreso) {
  if (clip) return clip;
  const cb = cbDescarga('el reconocedor de planos', p);
  const proc = await AutoProcessor.from_pretrained(CLIP, { progress_callback: cb });
  let model;
  try {
    model = await CLIPVisionModelWithProjection.from_pretrained(CLIP, { ...(await opciones()), progress_callback: cb });
  } catch {
    model = await CLIPVisionModelWithProjection.from_pretrained(CLIP, { device: 'wasm', dtype: 'q8', progress_callback: cb });
  }
  clip = { proc, model };
  return clip;
}

const CATS = Object.keys(textEmb) as Cat[];

type Rasgos = Record<string, Record<string, number>>;
const RASGOS = rasgosEmb as unknown as Record<string, Record<string, number[][]>>;

function softmax(logits: number[]) {
  const m = Math.max(...logits);
  const ex = logits.map((l) => Math.exp(l - m));
  const z = ex.reduce((a, b) => a + b, 0);
  return ex.map((e) => e / z);
}
const sim = (embs: number[][], v: number[]) => Math.max(...embs.map((e) => e.reduce((s, x, i) => s + x * v[i], 0))) * 100;

/**
 * Qué hay en cada fotograma (categorías del plano) y sus rasgos (tipo de matcha, comida,
 * estilo del local…), todo de una pasada de CLIP por lotes.
 */
export async function clasificar(canvases: (HTMLCanvasElement | OffscreenCanvas)[]): Promise<{ cats: Record<Cat, number>; rasgos: Rasgos }[]> {
  if (!canvases.length) return [];
  const { proc, model } = await cargarClip();
  const imgs = canvases.map((c) => RawImage.fromCanvas(c));
  const inputs = await proc(imgs);
  const { image_embeds } = await model(inputs);
  const d = image_embeds.dims[1];
  const data = image_embeds.data as Float32Array;
  return canvases.map((_, k) => {
    const raw = Array.from(data.subarray(k * d, (k + 1) * d), Number);
    const n = Math.hypot(...raw);
    const v = raw.map((x) => x / n);
    const ps = softmax(CATS.map((c) => sim((textEmb as Record<string, number[][]>)[c], v)));
    const cats = Object.fromEntries(CATS.map((c, i) => [c, ps[i]])) as Record<Cat, number>;
    const rasgos: Rasgos = {};
    for (const [g, ops] of Object.entries(RASGOS)) {
      const nombres = Object.keys(ops);
      const pr = softmax(nombres.map((o) => sim(ops[o], v)));
      rasgos[g] = Object.fromEntries(nombres.map((o, i) => [o, pr[i]]));
    }
    return { cats, rasgos };
  });
}

// ------------------------------------------------------------------ Whisper: subtítulos palabra a palabra
let asr: any = null;
let asrLigero = false;
const EN_CURSO = 'transcribiendo', LIGERO = 'transcriptorLigero';

// el transcriptor «tiny» entiende muy mal el español (y se queda repitiendo frases): ya no se usa
if (typeof localStorage !== 'undefined') localStorage.removeItem(LIGERO);
// y se borran del móvil los transcriptores de antes (ocupan más de 100 MB)
if (typeof caches !== 'undefined') caches.open('transformers-cache').then(async (c) => {
  for (const r of await c.keys()) {
    if (/whisper-tiny/.test(r.url) || /whisper-base_timestamped\/.*\/(encoder_model\.onnx|decoder_model_merged_q4\.onnx)$/.test(r.url)) await c.delete(r);
  }
}).catch(() => { /* */ });

/** ¿Se cerró la app la última vez a mitad de escuchar tu voz? (en el iPhone es por falta de memoria). */
export function revisarCierre(): boolean {
  if (!localStorage.getItem(EN_CURSO)) return false;
  localStorage.removeItem(EN_CURSO);
  return true;
}

/**
 * El transcriptor: el «small» de Whisper, que entiende bien el español (unos 250 MB, se descarga una vez).
 * Con `ligero`, el «base» (75 MB y menos memoria, pero se equivoca más): solo si el iPhone se queda sin memoria con el bueno.
 * Los dos en q8 (8 bits): la mitad de memoria que el normal y casi igual de bien.
 */
export async function cargarWhisper(p?: Progreso, ligero = false) {
  if (asr && asrLigero !== ligero) { try { await asr.dispose?.(); } catch { /* */ } asr = null; }
  // si se corta la descarga (pasa en el móvil), se reintenta: lo ya descargado no se vuelve a bajar
  for (let intento = 1; !asr; intento++) {
    try {
      asr = await pipeline('automatic-speech-recognition', ligero ? 'onnx-community/whisper-base_timestamped' : 'onnx-community/whisper-small_timestamped', {
        dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } as any,
        progress_callback: cbDescarga('el transcriptor de voz', p),
      });
    } catch (e) {
      if (!esDeRed(e) || intento >= 3) throw e;
      p?.('Se ha cortado la descarga: lo intento otra vez…');
      await new Promise((ok) => setTimeout(ok, 2000 * intento));
    }
  }
  asrLigero = ligero;
  return asr;
}

/** ¿Es un fallo de conexión (descarga cortada)? */
export const esDeRed = (e: unknown) => /load failed|failed to fetch|network|fetch|conexi|offline|internet/i.test(String((e as Error)?.message ?? e));
/** ¿Se ha quedado sin memoria? */
export const esDeMemoria = (e: unknown) => /memory|memoria|allocation|abort|RangeError|wasm|out of bounds/i.test(String((e as Error)?.message ?? e));

/** El error explicado (para que se entienda qué ha pasado y qué hacer). */
export function explicar(e: unknown): string {
  if (e instanceof ErrorNube) return e.message;
  const m = String((e as Error)?.message ?? e);
  if (esDeRed(e)) return 'Se ha cortado la conexión mientras descargaba el transcriptor. Conéctate a una wifi y dale otra vez (lo ya descargado no se vuelve a bajar).';
  if (esDeMemoria(e)) return 'El móvil se ha quedado sin memoria. Cierra las otras apps y dale otra vez.';
  return `Algo ha fallado (${m.slice(0, 120)}). Dale otra vez.`;
}

/** Lo que se dice en un audio (16 kHz), palabra a palabra. */
export async function transcribir(audio16k: Float32Array, p?: Progreso, ligero = false): Promise<Word[]> {
  return (await transcribirVarios([audio16k], p, ligero))[0];
}

/**
 * Lo que se dice en varios audios, cargando el transcriptor una sola vez (cargarlo es lo que más tarda).
 * Al acabar lo suelta: en el iPhone la memoria es justa.
 */
export async function transcribirVarios(audios: Float32Array[], p?: Progreso, ligero = false): Promise<Word[][]> {
  // con Groq conectado: en sus servidores (mejor y sin gastar memoria del móvil)
  if (hayNube()) {
    const res: Word[][] = [];
    for (const [i, x] of audios.entries()) res.push(await transcribirNube(x, (m, f) => p?.(audios.length > 1 ? `${m} (${i + 1} de ${audios.length})` : m, (i + (f ?? 0)) / audios.length)));
    return res;
  }
  revisarCierre();
  // marca «escuchando»: así se sabe si el iPhone cierra la app a mitad
  localStorage.setItem(EN_CURSO, String(Date.now()));
  try {
    const t = await cargarWhisper(p, ligero);
    const trozos = audios.map(trozosDeVoz);
    const total = trozos.reduce((s, x) => s + x.length, 0);
    let hechos = 0;
    const res: Word[][] = [];
    for (const [i, x] of audios.entries()) {
      const out: Word[] = [];
      for (const [a, b] of trozos[i]) {
        p?.(total > 1 ? `Escuchando tu voz (${hechos + 1} de ${total})…` : 'Escuchando tu voz…', hechos / total);
        const ws = await oir(t, x, a, b, false);
        const u = out[out.length - 1];
        out.push(...ws.filter((w) => !u || w.a >= u.a + 0.02));
        hechos++;
      }
      res.push(out);
    }
    p?.('Escuchando tu voz…', 1);
    return res;
  } finally {
    localStorage.removeItem(EN_CURSO);
    try { await asr?.dispose?.(); } catch { /* */ }
    asr = null;
  }
}

/** Escucha un trozo (de a a b segundos) del audio. */
async function oir(t: any, x: Float32Array, a: number, b: number, otraVez: boolean): Promise<Word[]> {
  const r = await t(x.subarray(Math.floor(a * SR), Math.ceil(b * SR)), {
    language: 'spanish', task: 'transcribe', return_timestamps: 'word',
    // tope de palabras para lo que dura (un bucle no puede ser infinito); a la segunda, sin repetir grupos de palabras
    max_new_tokens: Math.min(440, Math.round((b - a) * 9 + 24)),
    ...(otraVez ? { no_repeat_ngram_size: 4 } : {}),
  });
  const chunks: { text: string; timestamp: [number, number | null] }[] = r.chunks ?? [];
  let ws = chunks
    .map((c) => ({ w: c.text.trim(), a: +(a + c.timestamp[0]).toFixed(3), b: +(a + (c.timestamp[1] ?? c.timestamp[0] + 0.3)).toFixed(3) }))
    .filter((w) => w.w && w.a < b + 0.3);
  if (INVENTADO.test(ws.map((w) => w.w).join(' ')) && ws.length < 8 || esRelleno(ws)) ws = [];
  const s = sinBucles(ws);
  // se ha quedado en bucle: lo que falta se escucha otra vez, aparte
  if (s.desde !== undefined && !otraVez && b - s.desde > 1) return [...s.ws, ...await oir(t, x, Math.max(a, s.desde - 0.1), b, true)];
  return s.ws;
}

/** Libera memoria (importante en iPhone). */
export async function liberar() {
  try { await clip?.model?.dispose?.(); } catch { /* */ }
  clip = null;
}
