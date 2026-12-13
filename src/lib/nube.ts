// Subtítulos con Groq: el transcriptor grande de Whisper (large-v3) en sus servidores.
// Entiende el español como el dictado del teclado y no gasta memoria del móvil (en el iPhone, el de dentro de la app lo cierra).
// Solo se envía el sonido de la voz; la clave se queda en este móvil.
import type { Word } from '../types';
import { INVENTADO, SR, sinBucles } from './oido';

const CLAVE = 'groq';
const API = 'https://api.groq.com/openai/v1';
export const claveGroq = () => (localStorage.getItem(CLAVE) ?? '').trim();
export const hayNube = () => !!claveGroq();
export function guardarClaveGroq(k: string) { if (k.trim()) localStorage.setItem(CLAVE, k.trim()); else localStorage.removeItem(CLAVE); }

/** Un fallo de Groq, ya explicado para entenderlo. */
export class ErrorNube extends Error {}

/** ¿Vale la clave? */
export async function probarClave(k: string): Promise<boolean> {
  const r = await fetch(`${API}/models`, { headers: { Authorization: `Bearer ${k.trim()}` } });
  return r.ok;
}

/** Audio a WAV (16 kHz, mono, 16 bits): pesa poco y Groq lo entiende siempre. */
function wav(x: Float32Array): Blob {
  const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b);
  const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true);
  v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 0x7fff, true);
  return new Blob([b], { type: 'audio/wav' });
}

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]/g, '');
// palabras que suelen salir (ayuda a escribirlas bien)
const PISTA = 'matcha, iced matcha latte, cafetería';

interface Resp {
  text?: string;
  words?: { word: string; start: number; end: number }[];
  segments?: { start: number; end: number; text: string; no_speech_prob?: number; avg_logprob?: number }[];
}

/** Lo que se dice en el audio (16 kHz), palabra a palabra, con su puntuación. */
export async function transcribirNube(x: Float32Array, prog?: (m: string, f?: number) => void): Promise<Word[]> {
  const k = claveGroq();
  if (!k) throw new ErrorNube('Falta conectar Groq (en Ajustes).');
  const MAX = 600 * SR;   // 10 minutos por envío (Groq admite hasta 25 MB)
  const out: Word[] = [];
  for (let i = 0; i < x.length; i += MAX) {
    const off = i / SR;
    prog?.('Sacando el texto de tu voz…', i / x.length);
    const fd = new FormData();
    fd.append('file', wav(x.subarray(i, i + MAX)), 'voz.wav');
    fd.append('model', 'whisper-large-v3');
    fd.append('language', 'es');
    fd.append('response_format', 'verbose_json');
    fd.append('timestamp_granularities[]', 'word');
    fd.append('timestamp_granularities[]', 'segment');
    fd.append('temperature', '0');
    fd.append('prompt', PISTA);
    let r: Response;
    try { r = await fetch(`${API}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${k}` }, body: fd }); }
    catch { throw new ErrorNube('No hay conexión a internet. Conéctate y dale otra vez.'); }
    if (r.status === 401) throw new ErrorNube('La clave de Groq no vale. Vuelve a copiarla en Ajustes.');
    if (r.status === 429) throw new ErrorNube('Has llegado al límite gratis de Groq por ahora. Espera unos minutos y dale otra vez.');
    if (!r.ok) throw new ErrorNube(`Groq ha fallado (error ${r.status}). Dale otra vez en un momento.`);
    out.push(...palabrasDe(await r.json() as Resp, off));
  }
  prog?.('Sacando el texto de tu voz…', 1);
  return sinBucles(out).ws;
}

/** Las palabras con su momento, con la puntuación y las mayúsculas del texto, sin lo que se inventa en la música. */
export function palabrasDe(j: Resp, off = 0): Word[] {
  const pista = normal(PISTA);
  const malos = (j.segments ?? []).filter((s) => INVENTADO.test(s.text) || pista.includes(normal(s.text))
    || (s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.7);
  const tokens = String(j.text ?? '').trim().split(/\s+/);
  let ti = 0;
  const ws: Word[] = [];
  for (const w of j.words ?? []) {
    if (malos.some((s) => w.start >= s.start - 0.02 && w.end <= s.end + 0.02)) continue;
    let texto = String(w.word).trim();
    const nk = normal(texto);
    for (let d = 0; d < 4 && ti + d < tokens.length; d++) if (nk && normal(tokens[ti + d]) === nk) { texto = tokens[ti + d]; ti += d + 1; break; }
    if (!texto) continue;
    const a = +(off + w.start).toFixed(3);
    ws.push({ w: texto, a, b: +Math.max(off + w.end, a + 0.05).toFixed(3) });
  }
  return ws;
}
