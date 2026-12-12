// Modelos de IA que corren DENTRO del móvil (transformers.js). Se descargan una vez y quedan en caché.
import {
  env, pipeline, AutoProcessor, CLIPVisionModelWithProjection, RawImage,
  type ProgressInfo,
} from '@huggingface/transformers';
import textEmb from './clip-text.json';
import rasgosEmb from './clip-rasgos.json';
import type { Cat, Word } from '../types';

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

/**
 * ¿Se cerró la app la última vez a mitad de escuchar tu voz? (en el iPhone es por falta de memoria).
 * Si pasó, desde entonces se usa el transcriptor ligero, que gasta mucha menos memoria.
 */
export function revisarCierre(): boolean {
  if (!localStorage.getItem(EN_CURSO)) return false;
  localStorage.removeItem(EN_CURSO);
  if (esIOS) localStorage.setItem(LIGERO, '1');
  return true;
}
export const transcriptorLigero = () => esIOS && !!localStorage.getItem(LIGERO);

export async function cargarWhisper(p?: Progreso, ligero = false) {
  if (asr && asrLigero !== ligero) { try { await asr.dispose?.(); } catch { /* */ } asr = null; }
  if (!asr) {
    asr = await pipeline('automatic-speech-recognition', ligero ? 'onnx-community/whisper-tiny_timestamped' : 'onnx-community/whisper-base_timestamped', {
      // en el iPhone, el codificador ligero (q8): con el completo Safari se queda sin memoria y cierra la app
      dtype: { encoder_model: esIOS ? 'q8' : 'fp32', decoder_model_merged: 'q4' } as any,
      progress_callback: cbDescarga('el transcriptor de voz', p),
    });
    asrLigero = ligero;
  }
  return asr;
}

export async function transcribir(audio16k: Float32Array, p?: Progreso, ligero?: boolean): Promise<Word[]> {
  revisarCierre();
  // marca «escuchando»: si el iPhone cierra la app a mitad, la próxima vez se usa el transcriptor ligero
  localStorage.setItem(EN_CURSO, String(Date.now()));
  try { return await escuchar(audio16k, p, ligero ?? transcriptorLigero()); } finally { localStorage.removeItem(EN_CURSO); }
}

async function escuchar(audio16k: Float32Array, p: Progreso | undefined, ligero: boolean): Promise<Word[]> {
  const t = await cargarWhisper(p, ligero);
  p?.('Escuchando tu voz…');
  const r = await t(audio16k, {
    language: 'spanish', task: 'transcribe', return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5,
  });
  // libera el transcriptor en cuanto termina: en el iPhone la memoria es justa
  try { await asr?.dispose?.(); } catch { /* */ }
  asr = null;
  const chunks: { text: string; timestamp: [number, number | null] }[] = r.chunks ?? [];
  return chunks
    .map((c) => ({ w: c.text.trim(), a: c.timestamp[0], b: c.timestamp[1] ?? c.timestamp[0] + 0.3 }))
    .filter((x) => x.w);
}

/** Libera memoria (importante en iPhone). */
export async function liberar() {
  try { await clip?.model?.dispose?.(); } catch { /* */ }
  clip = null;
}
