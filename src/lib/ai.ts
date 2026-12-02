// Modelos de IA que corren DENTRO del móvil (transformers.js). Se descargan una vez y quedan en caché.
import {
  env, pipeline, AutoProcessor, CLIPVisionModelWithProjection, RawImage,
  type ProgressInfo,
} from '@huggingface/transformers';
import textEmb from './clip-text.json';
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
async function opciones() {
  return (await hayGPU()) ? { device: 'webgpu' as const, dtype: 'fp16' as const } : { device: 'wasm' as const, dtype: 'q8' as const };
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

/** Probabilidad de cada categoría para varios fotogramas a la vez (por lotes, más rápido). */
export async function clasificar(canvases: (HTMLCanvasElement | OffscreenCanvas)[]): Promise<Record<Cat, number>[]> {
  const { proc, model } = await cargarClip();
  const imgs = canvases.map((c) => RawImage.fromCanvas(c));
  const inputs = await proc(imgs);
  const { image_embeds } = await model(inputs);
  const d = image_embeds.dims[1];
  const data = image_embeds.data as Float32Array;
  return canvases.map((_, k) => {
    const v = Array.from(data.subarray(k * d, (k + 1) * d), Number);
    const n = Math.hypot(...v);
    const logits: number[] = CATS.map((c) => {
      const sims = (textEmb as Record<string, number[][]>)[c].map((e) => e.reduce((s, x, i) => s + x * v[i] / n, 0));
      return Math.max(...sims) * 100;
    });
    const m = Math.max(...logits);
    const ex = logits.map((l) => Math.exp(l - m));
    const z = ex.reduce((a, b) => a + b, 0);
    return Object.fromEntries(CATS.map((c, i) => [c, ex[i] / z])) as Record<Cat, number>;
  });
}

// ------------------------------------------------------------------ AST: risas y voz en el audio
let ast: any = null;
export async function cargarRisas(p?: Progreso) {
  if (!ast) {
    const cb = cbDescarga('el detector de risas', p);
    const M = 'Xenova/ast-finetuned-audioset-10-10-0.4593';
    try { ast = await pipeline('audio-classification', M, { ...(await opciones()), progress_callback: cb }); }
    catch { ast = await pipeline('audio-classification', M, { device: 'wasm', dtype: 'q8', progress_callback: cb }); }
  }
  return ast;
}

/** Devuelve {laugh, speech} para un trozo de audio mono a 16 kHz. */
export async function risasYVoz(audio: Float32Array): Promise<{ laugh: number; speech: number }> {
  const clf = await cargarRisas();
  const out: { label: string; score: number }[] = await clf(audio, { top_k: 40 });
  let laugh = 0, speech = 0;
  for (const { label, score } of out) {
    if (/laugh|giggle|chuckle|snicker|belly/i.test(label)) laugh += score;
    if (/^speech$|conversation|narration|female speech|male speech/i.test(label)) speech += score;
  }
  return { laugh: Math.min(1, laugh), speech: Math.min(1, speech) };
}

// ------------------------------------------------------------------ Whisper: subtítulos palabra a palabra
let asr: any = null;
export async function cargarWhisper(p?: Progreso) {
  if (!asr) asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base_timestamped', {
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } as any,
    progress_callback: cbDescarga('el transcriptor de voz', p),
  });
  return asr;
}

export async function transcribir(audio16k: Float32Array, p?: Progreso): Promise<Word[]> {
  const t = await cargarWhisper(p);
  p?.('Escuchando tu voz…');
  const r = await t(audio16k, {
    language: 'spanish', task: 'transcribe', return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5,
  });
  const chunks: { text: string; timestamp: [number, number | null] }[] = r.chunks ?? [];
  return chunks
    .map((c) => ({ w: c.text.trim(), a: c.timestamp[0], b: c.timestamp[1] ?? c.timestamp[0] + 0.3 }))
    .filter((x) => x.w);
}

/** Libera memoria (importante en iPhone). */
export async function liberar() {
  try { await clip?.model?.dispose?.(); } catch { /* */ }
  try { await ast?.dispose?.(); } catch { /* */ }
  clip = null; ast = null;
}
