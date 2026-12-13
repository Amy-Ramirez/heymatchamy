// Cómo escuchar bien con Whisper: trozos de frases, sin bucles ni frases inventadas.
// Sin nada del navegador, para poder probarlo aparte.
import type { Word } from '../types';

export const SR = 16000;
/**
 * Corta el audio en trozos de frases (de 20 s como mucho), por los silencios.
 * Whisper se lía con trozos largos o cortados a mitad de palabra: se pone a repetir la misma frase.
 */
export function trozosDeVoz(x: Float32Array): [number, number][] {
  const F = 320, fps = SR / F, n = Math.floor(x.length / F);
  if (!n) return [];
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * F; k < (i + 1) * F; k++) s += x[k] * x[k]; rms[i] = Math.sqrt(s / F); }
  const ord = Array.from(rms).sort((a, b) => a - b);
  const bajo = ord[Math.floor(n * 0.1)], alto = ord[Math.floor(n * 0.95)];
  const um = Math.max(0.003, bajo + (alto - bajo) * 0.12);
  // energía suavizada (0,3 s) para cortar donde menos se habla
  const suave = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - 7); k <= Math.min(n - 1, i + 7); k++) { s += rms[k]; c++; } suave[i] = s / c; }
  const brutos: [number, number][] = [];
  let i = 0;
  while (i < n) {
    while (i < n && rms[i] <= um) i++;
    if (i >= n) break;
    const ini = i;
    let j = i, ultima = i, callado = 0, voz = 0;
    while (j < n) {
      if (rms[j] > um) { ultima = j; callado = 0; voz++; } else if (++callado >= 1.2 * fps) break;   // un silencio largo: se acaba el trozo
      if (j - ini >= 20 * fps) {                                                                     // muy largo: se corta donde menos se habla
        let m = ini + 8 * fps;
        for (let k = m; k <= j; k++) if (suave[k] < suave[m]) m = k;
        ultima = m - 1; break;
      }
      j++;
    }
    if (voz >= 0.25 * fps) brutos.push([ini / fps, (ultima + 1) / fps]);
    i = Math.max(ultima + 1, ini + 1);
  }
  // un poco de margen, sin pisar el trozo de al lado, y se juntan los trozos cortos y seguidos
  const out: [number, number][] = [];
  const fin = x.length / SR;
  for (const [a0, b0] of brutos) {
    const u = out[out.length - 1];
    const a = Math.max(0, a0 - 0.25, u ? u[1] : 0), b = Math.min(fin, b0 + 0.25);
    if (u && a - u[1] < 1.2 && b - u[0] <= 20) u[1] = b;
    else out.push([a, b]);
  }
  return out;
}

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]/g, '');

/**
 * Quita lo que Whisper repite en bucle («la parte de la parte de la parte de…»).
 * Devuelve lo que vale y, si había un bucle, desde cuándo hay que volver a escuchar.
 */
export function sinBucles(ws: Word[]): { ws: Word[]; desde?: number } {
  const k = ws.map((w) => normal(w.w));
  for (let i = 0; i < ws.length; i++) for (let n = 1; n <= 8 && i + 2 * n <= ws.length; n++) {
    let reps = 1;
    const igual = (x: number) => { for (let m = 0; m < n; m++) if (k[i + m] !== k[x + m]) return false; return true; };
    while (i + (reps + 1) * n <= ws.length && igual(i + reps * n)) reps++;
    if (reps >= (n === 1 ? 4 : 3)) return { ws: ws.slice(0, i + n), desde: ws[i + n - 1].b };
  }
  return { ws };
}

/** Frases que Whisper se inventa con música o silencio (vienen de los subtítulos de YouTube con los que aprendió). */
export const INVENTADO = /amara\.org|suscr[ií]b|subt[ií]tulos (realizados|por|hechos)/i;

/** Lo que dice Whisper cuando solo hay música o ruido (si es lo único que oye en un trozo, se descarta). */
const RELLENO = /^(gracias( por ver(lo|me)?| a todos)?|m[uú]sica|aplausos|risas|ah+|oh+|mmm+|hmm+)$/i;
export function esRelleno(ws: { w: string }[]): boolean {
  const t = ws.map((w) => w.w).join(' ').replace(/[¡!¿?.,…"«»()\[\]]/g, '').trim();
  return !t || RELLENO.test(t);
}

