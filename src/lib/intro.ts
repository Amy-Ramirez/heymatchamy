// Tu intro con voz: «21 días probando matchas» + la máquina de escribir, sacada UNA vez de tu vídeo del Día 1
// y guardada en el móvil (no se sube a ningún sitio). Desde entonces, todos los vídeos empiezan igual.
import { cargarArchivo, guardarArchivo, borrarArchivo } from './db';
import { decodificar } from './audio';
import { abrir, audioClip } from './media';

const CLAVE = 'serie/intro';
let cache: AudioBuffer | null | undefined;

export async function cargarIntro(): Promise<AudioBuffer | null> {
  if (cache !== undefined) return cache;
  const b = await cargarArchivo(CLAVE);
  cache = b ? await decodificar(b).catch(() => null) : null;
  return cache;
}

export async function hayIntro() { return !!(await cargarIntro()); }

export async function quitarIntro() { cache = null; await borrarArchivo(CLAVE); }

/**
 * Busca la intro en tu vídeo: empieza justo antes del primer sonido (el primer clic de la máquina)
 * y acaba en la pausa que hay antes de tu voz en off. Devuelve cuánto dura.
 */
export async function extraerIntro(video: Blob): Promise<number> {
  // el sonido de los primeros segundos (si el navegador no sabe leerlo directamente, se saca del vídeo)
  let buf: AudioBuffer | null = await decodificar(video).catch(() => null);
  if (!buf) {
    const a = await abrir(video);
    try { buf = await audioClip(a, 0, Math.min(a.dur, 8)); } finally { a.input.dispose?.(); }
  }
  if (!buf) throw new Error('El vídeo no tiene sonido');
  const sr = buf.sampleRate;
  const n = buf.length;
  const d = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) { const x = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] += x[i] / buf.numberOfChannels; }
  const win = Math.round(sr * 0.01);
  const e: number[] = [];
  for (let i = 0; i + win <= Math.min(n, sr * 8); i += win) {
    let s = 0;
    for (let k = i; k < i + win; k++) s += d[k] * d[k];
    e.push(Math.sqrt(s / win));
  }
  const pico = Math.max(...e, 1e-6);
  const k0 = e.findIndex((v) => v > pico * 0.05);
  if (k0 < 0) throw new Error('El vídeo no tiene sonido');
  const t0 = Math.max(0, k0 * 0.01 - 0.24);
  // fin: primer silencio de 0,15 s después de la frase
  let t1 = t0 + 2.6;
  for (let k = Math.round((t0 + 1.8) * 100); k + 15 < e.length; k++) {
    if (e.slice(k, k + 15).every((v) => v < pico * 0.02)) { t1 = k * 0.01 + 0.1; break; }
  }
  t1 = Math.min(t1, t0 + 4);
  const a = Math.round(t0 * sr), b = Math.min(n, Math.round(t1 * sr));
  const wav = aWav(d.subarray(a, b), sr);
  await guardarArchivo(CLAVE, wav);
  cache = undefined;
  await cargarIntro();
  return (b - a) / sr;
}

function aWav(x: Float32Array, sr: number): Blob {
  const ab = new ArrayBuffer(44 + x.length * 2), v = new DataView(ab);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); w(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Blob([ab], { type: 'audio/wav' });
}

/** Clic de máquina de escribir (por si aún no tienes tu intro guardada, y para la dirección del sitio). */
export function clic(ac: BaseAudioContext, dest: AudioNode, t: number, vol = 0.5) {
  const len = Math.round(ac.sampleRate * 0.04);
  const b = ac.createBuffer(1, len, ac.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.12));
  const s = ac.createBufferSource(); s.buffer = b;
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2800 + Math.random() * 900; f.Q.value = 1.2;
  const g = ac.createGain(); g.gain.value = vol;
  s.connect(f).connect(g).connect(dest);
  s.start(t);
}

/** La campanita del final de línea. */
export function ding(ac: BaseAudioContext, dest: AudioNode, t: number, vol = 0.18) {
  for (const [fr, v] of [[2093, 1], [4186, 0.35]] as const) {
    const o = ac.createOscillator(); o.frequency.value = fr;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g).connect(dest); o.start(t); o.stop(t + 0.62);
  }
}
