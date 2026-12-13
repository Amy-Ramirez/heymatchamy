// Corregir los subtítulos escribiendo: cambias el texto como quieras (varias palabras, frases enteras)
// y cada palabra conserva su momento; lo que añades se reparte en el hueco de lo que había.
import type { Project, Word } from '../types';
import { vozGuion, cubiertos } from './voz';

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]/g, '');

function parecido(a: string, b: string) {
  if (a === b) return 0;
  if (!a || !b) return 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length] / Math.max(a.length, b.length);
}

/** Texto para leer y corregir: una línea por frase (se corta en las pausas y al acabar una frase). */
export function textoDe(ws: Word[]): string {
  const lineas: string[][] = [];
  let cur: string[] = [];
  ws.forEach((w, i) => {
    cur.push(w.w);
    const pausa = i + 1 < ws.length ? ws[i + 1].a - w.b : 9;
    if (pausa > 0.6 || /[.!?…]$/.test(w.w) || cur.length >= 14) { lineas.push(cur); cur = []; }
  });
  if (cur.length) lineas.push(cur);
  return lineas.map((l) => l.join(' ')).join('\n');
}

/**
 * Pone el texto nuevo sobre las palabras de antes: empareja palabra con palabra (como un «control de cambios»),
 * lo que se queda o se corrige conserva su momento, y lo que añades ocupa el hueco de lo que quitas o el de al lado.
 * Cada palabra nueva lleva `de`: la palabra vieja de la que sale (o la de al lado, si es añadida).
 */
export function reescribir<T extends Word>(viejas: T[], texto: string): (Word & { de?: T })[] {
  // las palabras, sabiendo cuáles empiezan línea (para saber con qué frase van las que añades)
  const nuevas: string[] = [], linea: boolean[] = [];
  texto.split('\n').forEach((l) => l.split(/\s+/).filter(Boolean).forEach((w, i) => { nuevas.push(w); linea.push(i === 0); }));
  const n = viejas.length, m = nuevas.length;
  const kv = viejas.map((w) => normal(w.w)), kn = nuevas.map(normal);
  // distancia de edición palabra a palabra
  const d = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
  for (let i = 0; i <= n; i++) d[i][0] = i;
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const c = kv[i - 1] === kn[j - 1] ? 0 : parecido(kv[i - 1], kn[j - 1]) < 0.5 ? 0.6 : 1;
    d[i][j] = Math.min(d[i - 1][j - 1] + c, d[i - 1][j] + 1, d[i][j - 1] + 1);
  }
  // camino de vuelta: pares (vieja, nueva); -1 = no hay
  const pares: [number, number][] = [];
  for (let i = n, j = m; i > 0 || j > 0;) {
    if (i > 0 && j > 0) {
      const c = kv[i - 1] === kn[j - 1] ? 0 : parecido(kv[i - 1], kn[j - 1]) < 0.5 ? 0.6 : 1;
      if (Math.abs(d[i][j] - (d[i - 1][j - 1] + c)) < 1e-4) { pares.push([i - 1, j - 1]); i--; j--; continue; }
    }
    if (i > 0 && Math.abs(d[i][j] - (d[i - 1][j] + 1)) < 1e-4) { pares.push([i - 1, -1]); i--; continue; }
    pares.push([-1, j - 1]); j--;
  }
  pares.reverse();
  type Sal = { w: string; a: number; b: number; j: number; de?: T; hueco?: { a: number; b: number } };
  const out: Sal[] = [];
  let hueco = { a: Infinity, b: -Infinity };
  for (const [i, j] of pares) {
    if (i >= 0 && j < 0) { hueco.a = Math.min(hueco.a, viejas[i].a); hueco.b = Math.max(hueco.b, viejas[i].b); continue; }
    if (i >= 0) {
      // una palabra cambiada justo después de otras que quitas («ais macha» → «matcha»): ocupa también su hueco
      const junta = kv[i] !== kn[j] && isFinite(hueco.a) && viejas[i].a - hueco.b < 0.5;
      out.push({ w: nuevas[j], a: junta ? hueco.a : viejas[i].a, b: viejas[i].b, j, de: viejas[i] });
      hueco = { a: Infinity, b: -Infinity }; continue;
    }
    out.push({ w: nuevas[j], a: NaN, b: NaN, j, hueco });
  }
  // las palabras añadidas: en el hueco entre la de antes y la de después (o en el de lo que quitaste)
  for (let k = 0; k < out.length;) {
    if (!isNaN(out[k].a)) { k++; continue; }
    let e = k;
    while (e < out.length && isNaN(out[e].a)) e++;
    const cuantas = e - k, h = out[k].hueco!, P = 0.3;
    let antes: Sal | undefined = out[k - 1], despues: Sal | undefined = out[e];
    let lo = antes ? antes.b : isFinite(h.a) ? h.a : despues ? Math.max(0, despues.a - P * cuantas) : 0;
    let hi = despues ? despues.a : isFinite(h.b) ? Math.max(h.b, lo + 0.1) : lo + P * cuantas;
    // en una pausa larga (o entre dos grabaciones distintas), lo añadido va pegado a la palabra con la que lo escribiste:
    // a la de después si empieza línea, si no a la de antes
    if (antes && despues && (hi - lo > P * cuantas + 0.3 || antes.de !== despues.de)) {
      if (linea[out[k].j]) {
        lo = Math.max(lo, hi - P * cuantas); antes = undefined;
      } else { hi = Math.min(hi, lo + P * cuantas); despues = undefined; }
    }
    let desde = k;
    // sin sitio: se comparte el tiempo de la palabra de antes
    if (hi - lo < 0.12 * cuantas && antes) { lo = antes.a; desde = k - 1; }
    const paso = Math.max(0.02, (hi - lo) / (e - desde));
    for (let x = desde; x < e; x++) {
      out[x].a = +(lo + (x - desde) * paso).toFixed(3);
      out[x].b = +(lo + (x - desde + 1) * paso).toFixed(3);
      if (x >= k) out[x].de = antes?.de ?? despues?.de;
    }
    k = e;
  }
  return out.map(({ w, a, b, de }) => ({ w, a, b, de }));
}

type Suya = Word & { toma?: string; base?: boolean };

/** Lo que sale en los subtítulos entre desde y hasta (tiempo del vídeo), sabiendo de dónde sale cada palabra. */
function subsConDueno(p: Project, desde: number, hasta: number): Suya[] {
  const dentro = (w: Word) => w.a >= desde - 1e-3 && w.a < hasta;
  if (p.modo === 'editado') return p.palabras.filter(dentro).map((w) => ({ ...w, base: true }));
  const out: Suya[] = [];
  if (vozGuion(p)) {
    const cub = cubiertos(p);
    for (const w of p.palabras) if (!cub.some(([x, y]) => w.a < y && w.b > x) && dentro(w)) out.push({ ...w, base: true });
  }
  for (const t of p.tomas ?? []) for (const w of t.dicho ?? []) {
    if (w.a < t.desde - 0.05 || w.a >= t.desde + t.dur) continue;
    const v = { w: w.w, a: +(w.a - t.desde + t.en).toFixed(3), b: +(Math.min(w.b, t.desde + t.dur) - t.desde + t.en).toFixed(3), toma: t.id };
    if (dentro(v)) out.push(v);
  }
  return out.sort((x, y) => x.a - y.a);
}

/** El texto de los subtítulos entre desde y hasta. */
export function textoSubs(p: Project, desde = 0, hasta = Infinity) { return textoDe(subsConDueno(p, desde, hasta)); }

/** Cambia el texto de los subtítulos entre desde y hasta por el que has escrito. */
export function cambiarTexto(q: Project, texto: string, desde = 0, hasta = Infinity) {
  const viejas = subsConDueno(q, desde, hasta);
  const nuevas = reescribir(viejas, texto);
  // si antes no había nada, lo que escribes va a la toma que haya en ese tramo
  const solo = !viejas.length ? (q.tomas ?? []).find((t) => t.en < hasta && t.en + t.dur > desde) : undefined;
  const dentro = (w: Word) => w.a >= desde - 1e-3 && w.a < hasta;
  // lo de base (tu vídeo ya editado, o la voz antigua que lee el guion)
  if (q.modo === 'editado' || viejas.some((w) => w.base)) {
    const fuera = q.modo === 'editado' ? q.palabras.filter((w) => !dentro(w)) : q.palabras.filter((w) => !viejas.some((v) => v.base && v.a === w.a && v.w === w.w));
    const mias = nuevas.filter((w) => q.modo === 'editado' || w.de?.base).map(({ w, a, b }) => ({ w, a, b }));
    q.palabras = [...fuera, ...mias].sort((x, y) => x.a - y.a);
  }
  if (q.modo === 'editado') return;
  for (const t of q.tomas ?? []) {
    const visible = (w: Word) => w.a >= t.desde - 0.05 && w.a < t.desde + t.dur;
    const tocadas = viejas.some((v) => v.toma === t.id) || solo === t;
    if (!tocadas) continue;
    const rel = (x: number) => +(x - t.en + t.desde).toFixed(3);
    const quedan = (t.dicho ?? []).filter((w) => !(visible(w) && dentro({ ...w, a: w.a - t.desde + t.en })));
    const mias = nuevas.filter((w) => w.de?.toma === t.id || solo === t)
      .map(({ w, a, b }) => ({ w, a: Math.min(Math.max(rel(a), t.desde), t.desde + t.dur - 0.02), b: Math.min(Math.max(rel(b), t.desde + 0.02), t.desde + t.dur) }));
    t.dicho = [...quedan, ...mias].sort((x, y) => x.a - y.a);
    t.fallo = undefined;
  }
}
