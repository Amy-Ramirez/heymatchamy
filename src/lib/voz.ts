// Tu voz en off, parte por parte: la grabación entera, las partes que regrabas aparte y las que dejas sin voz.
// Si aún no has grabado nada, el vídeo sale igual de terminado, con el guion como subtítulos.
import type { Project, SectionId, TomaVoz, TrozoVoz, Word } from '../types';
import { ajustarSecciones, duracionTotal, rangos } from './autoedit';
import { alinear, duracionesDesdeVoz, ORDEN_VOZ } from './guion';

/** ¿Hay una voz que lee el guion (la de ElevenLabs, o una grabación de la versión anterior)? El vídeo se ajusta a ella. */
export const vozGuion = (p: Project) => !!p.voz || Object.keys(p.partes ?? {}).length > 0;
/** ¿Se oye alguna voz (la que lee el guion o lo que has grabado tú encima)? */
export const hayVoz = (p: Project) => vozGuion(p) || (p.tomas?.length ?? 0) > 0;

const palabras = (t: string) => t.split(/\s+/).map((w) => w.trim()).filter(Boolean);
/** Lo mínimo que dura una parte con voz (para que se vea lo que sale). */
const MIN_PARTE = 1.6;
/** Lo que se tarda en leer en voz alta (unas 2,7 palabras por segundo, como hablas tú). */
const lectura = (n: number) => 0.5 + n * 0.37;

// ------------------------------------------------------------------ lo que grabas tú encima del vídeo
/** Tramos del vídeo que tienen una toma tuya (ordenados y unidos). */
export function cubiertos(p: Project): [number, number][] {
  const r = (p.tomas ?? []).map((t) => [t.en, t.en + t.dur] as [number, number]).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of r) { const u = out[out.length - 1]; if (u && a <= u[1] + 0.05) u[1] = Math.max(u[1], b); else out.push([a, b]); }
  return out;
}
const pisa = (cub: [number, number][], a: number, b: number) => cub.some(([x, y]) => a < y && b > x);

/** Lo que dices en tus tomas, ya en su sitio del vídeo. */
export function palabrasTomas(p: Project): Word[] {
  const out: Word[] = [];
  for (const t of p.tomas ?? []) for (const w of t.dicho ?? []) {
    if (w.a < t.desde - 0.05 || w.a >= t.desde + t.dur) continue;
    out.push({ w: w.w, a: +(w.a - t.desde + t.en).toFixed(3), b: +(Math.min(w.b, t.desde + t.dur) - t.desde + t.en).toFixed(3) });
  }
  return out;
}

/** Solo lo que se oye de voz (sin el guion de las partes sin voz): para los subtítulos y para bajar la música. */
export function palabrasVoz(p: Project): Word[] {
  const cub = cubiertos(p);
  const base = vozGuion(p) ? p.palabras.filter((w) => !pisa(cub, w.a, w.b)) : [];
  return [...base, ...palabrasTomas(p)].sort((x, y) => x.a - y.a);
}

/**
 * Pone una toma nueva encima de lo que hubiera: lo que ya estaba grabado en ese tramo se corta.
 * Devuelve la lista nueva (las tomas que quedan, recortadas, más la nueva).
 */
export function ponerToma(tomas: TomaVoz[], n: TomaVoz): TomaVoz[] {
  return [...quitarTramo(tomas, n.en, n.en + n.dur), n].sort((x, y) => x.en - y.en);
}

/** Quita tu voz de un tramo del vídeo (p. ej. de una parte): lo de antes y lo de después se queda. */
export function quitarTramo(tomas: TomaVoz[], a: number, b: number): TomaVoz[] {
  const out: TomaVoz[] = [];
  for (const t of tomas) {
    const ta = t.en, tb = t.en + t.dur;
    if (tb <= a + 0.05 || ta >= b - 0.05) { out.push(t); continue; }        // no se tocan
    if (ta < a - 0.05) out.push({ ...t, dur: +(a - ta).toFixed(3) });        // se queda lo de antes
    if (tb > b + 0.05) {                                                        // y lo de después
      const c = b - ta;
      out.push({ ...t, id: t.id + 'b', en: +b.toFixed(3), desde: +(t.desde + c).toFixed(3), dur: +(tb - b).toFixed(3) });
    }
  }
  return out.filter((t) => t.dur > 0.15);
}

// ------------------------------------------------------------------ editar tu voz como en CapCut
const r3 = (x: number) => +x.toFixed(3);
const entre = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** Lo más corto que puede quedar un trozo de voz. */
export const MIN_TROZO = 0.2;

/** Dónde puede ir tu voz: después de la intro (que ya lleva la del Día 1) y antes de las tomas falsas. */
export function zonaVoz(p: Project): [number, number] {
  const r = rangos(p.segments);
  return [r.gancho?.[1] ?? 0, r.tomas?.[0] ?? duracionTotal(p.segments)];
}

/** Hueco libre alrededor de un trozo: del final del anterior al principio del siguiente. */
export function huecoToma(p: Project, id: string): [number, number] {
  const tk = (p.tomas ?? []).find((x) => x.id === id);
  let [lo, hi] = zonaVoz(p);
  if (!tk) return [lo, hi];
  lo = Math.min(lo, tk.en); hi = Math.max(hi, tk.en + tk.dur);
  for (const o of p.tomas ?? []) {
    if (o.id === id) continue;
    if (o.en + o.dur <= tk.en + 0.01) lo = Math.max(lo, o.en + o.dur);
    else if (o.en >= tk.en - 0.01) hi = Math.min(hi, o.en);
  }
  return [lo, hi];
}

/** Lleva un trozo de voz a otro momento del vídeo (sin pisar los de al lado). */
export function moverToma(q: Project, id: string, en: number) {
  const x = q.tomas?.find((y) => y.id === id);
  if (!x) return;
  const [lo, hi] = huecoToma(q, id);
  x.en = r3(entre(en, lo, Math.max(lo, hi - x.dur)));
}

/**
 * Recorta un trozo por el principio o el final: `nuevo` es dónde queda ese borde en el vídeo.
 * `largo` es lo que dura la grabación (no se puede alargar más allá de lo grabado).
 */
export function recortarToma(q: Project, id: string, lado: 'ini' | 'fin', nuevo: number, largo: number) {
  const x = q.tomas?.find((y) => y.id === id);
  if (!x) return;
  const [lo, hi] = huecoToma(q, id);
  if (lado === 'ini') {
    const a = entre(nuevo, Math.max(lo, x.en - x.desde), x.en + x.dur - MIN_TROZO);
    const d = a - x.en;
    x.en = r3(a); x.desde = r3(x.desde + d); x.dur = r3(x.dur - d);
  } else {
    const b = entre(nuevo, x.en + MIN_TROZO, Math.min(hi, x.en + largo - x.desde));
    x.dur = r3(b - x.en);
  }
}

/** Corta un trozo en dos en el instante `en` del vídeo. Devuelve el id del segundo trozo (o null). */
export function dividirToma(q: Project, id: string, en: number): string | null {
  const l = q.tomas ?? [];
  const i = l.findIndex((y) => y.id === id);
  const x = l[i];
  if (!x) return null;
  const c = en - x.en;
  if (c < MIN_TROZO || c > x.dur - MIN_TROZO) return null;
  const nid = x.id.slice(0, 12) + '-' + Math.random().toString(36).slice(2, 6);
  l.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(x)), id: nid, en: r3(en), desde: r3(x.desde + c), dur: r3(x.dur - c) });
  x.dur = r3(c);
  return nid;
}

/** Trozos de la grabación en los que hablas (en segundos de la grabación), sin los silencios largos. */
export function tramosConVoz(buf: AudioBuffer, desde: number, dur: number, minSilencio = 0.45, margen = 0.12): [number, number][] {
  const sr = buf.sampleRate, d = buf.getChannelData(0), PASO = 0.02, n = Math.round(sr * PASO);
  const i0 = Math.max(0, Math.floor(desde * sr)), i1 = Math.min(d.length, Math.floor((desde + dur) * sr));
  const rms: number[] = [];
  for (let i = i0; i < i1; i += n) {
    let s = 0;
    const e = Math.min(i1, i + n);
    for (let k = i; k < e; k++) s += d[k] * d[k];
    rms.push(Math.sqrt(s / Math.max(1, e - i)));
  }
  if (!rms.length) return [];
  const ord = [...rms].sort((a, b) => a - b);
  const bajo = ord[Math.floor(ord.length * 0.1)], alto = ord[Math.floor(ord.length * 0.95)];
  const umbral = Math.max(0.003, bajo + (alto - bajo) * 0.12);
  const habla = rms.map((v) => v > umbral);
  const out: [number, number][] = [];
  let ini = -1, ultimo = -1;
  for (let k = 0; k < habla.length; k++) {
    if (!habla[k]) continue;
    if (ini < 0) ini = k;
    else if ((k - ultimo - 1) * PASO >= minSilencio) { out.push([ini, ultimo + 1]); ini = k; }
    ultimo = k;
  }
  if (ini >= 0) out.push([ini, ultimo + 1]);
  const fin = desde + dur;
  return out.map(([a, b]) => [r3(Math.max(desde, desde + a * PASO - margen)), r3(Math.min(fin, desde + b * PASO + margen))]);
}

/**
 * Quita los silencios largos de un trozo: el primer trozo empieza donde empiezas a hablar
 * y el resto va seguido, sin las pausas. Devuelve los trozos nuevos (o el mismo si no hay nada que quitar).
 */
export function quitarSilencios(x: TomaVoz, buf: AudioBuffer): TomaVoz[] {
  const tr = tramosConVoz(buf, x.desde, x.dur);
  if (!tr.length) return [x];
  const quita = x.dur - tr.reduce((s, [a, b]) => s + b - a, 0);
  if (quita < 0.3) return [x];
  let en = x.en + (tr[0][0] - x.desde);
  return tr.map(([a, b], k) => {
    const n: TomaVoz = { ...JSON.parse(JSON.stringify(x)), id: k ? x.id.slice(0, 12) + '-' + Math.random().toString(36).slice(2, 6) : x.id, en: r3(en), desde: a, dur: r3(b - a) };
    en += b - a;
    return n;
  });
}

/** Cuánto de un tramo tiene tu voz (0..1). */
export function conVoz(p: Project, a: number, b: number): number {
  let s = 0;
  for (const [x, y] of cubiertos(p)) s += Math.max(0, Math.min(b, y) - Math.max(a, x));
  return b > a ? s / (b - a) : 0;
}

/** Corrige (o quita, si nuevo está vacío) una palabra de los subtítulos, esté en la voz del guion o en una toma. */
export function corregirPalabra(q: Project, w: Word, nuevo: string) {
  const n = nuevo.trim();
  const i = q.palabras.findIndex((x) => Math.abs(x.a - w.a) < 0.002 && x.w === w.w);
  if (i >= 0) { if (n) q.palabras[i].w = n; else q.palabras.splice(i, 1); return; }
  for (const t of q.tomas ?? []) {
    const k = (t.dicho ?? []).findIndex((x) => x.w === w.w && Math.abs(x.a - t.desde + t.en - w.a) < 0.002);
    if (k >= 0) { if (n) t.dicho![k].w = n; else t.dicho!.splice(k, 1); return; }
  }
}

/**
 * Las voces grabadas con la versión anterior (que encogían el vídeo a tu voz) pasan a ser tomas encima del vídeo,
 * cada trozo donde sonaba. Devuelve las copias de archivo que hay que hacer (de → a).
 */
export function migrarVoz(q: Project, uid: () => string): { de: string; a: string }[] {
  if (!(q.voz && !q.voz.ia) && !Object.keys(q.partes ?? {}).length) return [];
  const copias: { de: string; a: string }[] = [];
  const nuevo = (de: string) => { let c = copias.find((x) => x.de === de); if (!c) { c = { de, a: 'toma-' + uid() }; copias.push(c); } return c.a; };
  const tomas: TomaVoz[] = [];
  const tr = (q.vozMapa ?? []).filter((x) => x.src !== 'nada');
  if (tr.length) {
    for (const x of tr) {
      const de = x.src === 'voz' ? 'voz' : `voz-${x.sec}`;
      const aprox = x.src === 'voz' ? q.dichoAprox : q.partes?.[x.sec]?.aprox;
      // los subtítulos que tenías (ya corregidos), llevados al tiempo de la grabación
      const dicho = aprox ? undefined : q.palabras.filter((w) => w.a >= x.en - 0.01 && w.a < x.en + x.dur)
        .map((w) => ({ w: w.w, a: +(w.a - x.en + x.desde).toFixed(3), b: +(w.b - x.en + x.desde).toFixed(3) }));
      tomas.push({ id: 'm' + tomas.length, archivo: nuevo(de), en: x.en, desde: x.desde, dur: x.voz ?? x.dur, dicho });
    }
  } else if (q.voz) {
    const r = rangos(q.segments);
    const en = r.gancho?.[1] ?? 0, fin = r.tomas?.[0] ?? duracionTotal(q.segments);
    tomas.push({ id: 'm0', archivo: nuevo('voz'), en, desde: q.voz.offset, dur: +Math.max(0.5, Math.min(q.voz.dur - q.voz.offset, fin - en)).toFixed(3) });
  }
  q.tomas = [...(q.tomas ?? []), ...tomas].sort((x, y) => x.en - y.en);
  q.voz = undefined; q.dicho = undefined; q.dichoAprox = undefined; q.partes = undefined; q.sinVoz = undefined; q.vozMapa = undefined; q.palabras = [];
  return copias;
}

/** Subtítulos que salen en el vídeo: solo lo que dices tú (sin voz, no hay subtítulos). */
export function palabrasDe(p: Project): Word[] {
  if (p.modo === 'editado') return p.palabras;
  return palabrasVoz(p);
}

/** Alarga las partes que se quedan cortas para que el guion se pueda leer (como si lo dijeras tú). */
export function ajustarAlGuion(q: Project) {
  const r = rangos(q.segments);
  const durs: Partial<Record<SectionId, number>> = {};
  for (const s of ORDEN_VOZ) {
    const ra = r[s];
    const n = palabras(q.guion[s] ?? '').length;
    if (!ra || !n) continue;
    const quiero = lectura(n) + 0.35;
    if (quiero > ra[1] - ra[0] + 0.05) durs[s] = Math.min(quiero, 9);
  }
  if (Object.keys(durs).length) ajustarSecciones(q, durs);
}

/**
 * Ajusta el vídeo a tu voz: cada parte del vídeo dura lo que tardas en decirla.
 * La voz se monta a trozos (uno por parte): de la grabación entera, de la parte regrabada o sin voz.
 */
export function aplicarVoz(q: Project) {
  const partes = q.partes ?? {};
  const sin = new Set(q.sinVoz ?? []);
  if (!(q.voz && q.dicho) && !Object.keys(partes).length) { q.vozMapa = undefined; return; }
  const r = rangos(q.segments);
  // tu voz en off empieza al acabar la intro (la intro ya lleva tu audio del Día 1)
  const base = r.gancho?.[1] ?? 0;
  const presentes = ORDEN_VOZ.filter((s) => r[s]);

  // la grabación entera: dónde empieza y acaba cada parte (en segundos de la grabación)
  const cortes: Partial<Record<SectionId, [number, number]>> = {};
  let subsVoz: Word[] = [];
  if (q.voz && q.dicho) {
    const off = q.voz.offset;
    const d = q.dicho.filter((w) => w.b > off);
    const { inicios, subs } = alinear(q, d);
    subsVoz = subs;
    const fin = d.length ? d[d.length - 1].b : q.voz.dur;
    const durs = duracionesDesdeVoz(q, inicios, fin, off);
    let t = off;
    for (const s of presentes) { const du = durs[s]; if (du === undefined) continue; cortes[s] = [t, t + du]; t += du; }
  }

  const trozos: TrozoVoz[] = [];
  let en = base;
  for (const s of presentes) {
    const ra = r[s]!;
    const pa = partes[s];
    let tr: TrozoVoz;
    if (sin.has(s)) tr = { sec: s, src: 'nada', desde: 0, dur: ra[1] - ra[0], en };
    else if (pa) {
      const fin = pa.dicho.length ? pa.dicho[pa.dicho.length - 1].b : pa.dur;
      tr = { sec: s, src: 'parte', desde: Math.max(0, pa.offset - 0.05), dur: Math.max(1.2, fin - pa.offset + 0.45), en };
    } else if (cortes[s]) tr = { sec: s, src: 'voz', desde: cortes[s]![0], dur: cortes[s]![1] - cortes[s]![0], en };
    else tr = { sec: s, src: 'nada', desde: 0, dur: ra[1] - ra[0], en };
    // ninguna parte se queda en un flash: si la frase es muy corta, la parte dura un poco más (en silencio)
    if (tr.src !== 'nada' && tr.dur < MIN_PARTE) { tr.voz = +tr.dur.toFixed(3); tr.dur = MIN_PARTE; }
    tr.dur = +tr.dur.toFixed(3);
    trozos.push(tr);
    en += tr.dur;
  }
  ajustarSecciones(q, Object.fromEntries(trozos.map((t) => [t.sec, t.dur])));

  // subtítulos: las palabras de cada trozo, llevadas a su sitio en el vídeo
  const pal: Word[] = [];
  for (const tr of trozos) {
    // una parte sin voz no lleva subtítulos
    if (tr.src === 'nada') continue;
    const fuente = tr.src === 'voz' ? subsVoz : alinear(q, partes[tr.sec]!.dicho).subs;
    const suena = tr.voz ?? tr.dur;
    for (const w of fuente) {
      if (w.a < tr.desde - 0.05 || w.a >= tr.desde + suena) continue;
      pal.push({ w: w.w, a: +(w.a - tr.desde + tr.en).toFixed(3), b: +(Math.min(w.b, tr.desde + suena) - tr.desde + tr.en).toFixed(3) });
    }
  }
  q.palabras = pal;
  q.vozMapa = trozos;
  if (!q.rotulosEditados) q.rotulos = undefined; // los textos automáticos se recolocan con la voz
}
