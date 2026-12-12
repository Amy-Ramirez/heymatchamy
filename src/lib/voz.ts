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

/**
 * Subtítulos sacados del guion (cuando no hay voz): cada parte del guion se reparte por su parte del vídeo.
 * Así el vídeo ya se ve terminado y se entiende sin grabar nada.
 */
export function subsDeGuion(p: Project, sinTocar: [number, number][] = []): Word[] {
  const r = rangos(p.segments);
  const out: Word[] = [];
  // las partes en las que has grabado algo llevan tus palabras, no el guion
  for (const s of ORDEN_VOZ) { const ra = r[s]; if (ra && !pisa(sinTocar, ra[0], ra[1])) out.push(...guionEn(p, s, ra[0], ra[1])); }
  return out;
}

/** El guion de una parte, repartido entre a y b (al ritmo al que lo leerías). */
function guionEn(p: Project, s: SectionId, ini: number, fin: number): Word[] {
  const ws = palabras(p.guion[s] ?? '');
  if (!ws.length) return [];
  const a = ini + 0.15, b = Math.min(fin - 0.1, a + lectura(ws.length));
  const peso = ws.map((w) => w.length + 2), tot = peso.reduce((x, y) => x + y, 0);
  const out: Word[] = [];
  let t = a;
  ws.forEach((w, k) => { const d = ((b - a) * peso[k]) / tot; out.push({ w, a: +t.toFixed(3), b: +(t + d - 0.02).toFixed(3) }); t += d; });
  return out;
}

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
  const a = n.en, b = n.en + n.dur, out: TomaVoz[] = [];
  for (const t of tomas) {
    const ta = t.en, tb = t.en + t.dur;
    if (tb <= a + 0.05 || ta >= b - 0.05) { out.push(t); continue; }        // no se tocan
    if (ta < a - 0.05) out.push({ ...t, dur: +(a - ta).toFixed(3) });        // se queda lo de antes
    if (tb > b + 0.05) {                                                        // y lo de después
      const c = b - ta;
      out.push({ ...t, id: t.id + 'b', en: +b.toFixed(3), desde: +(t.desde + c).toFixed(3), dur: +(tb - b).toFixed(3) });
    }
  }
  out.push(n);
  return out.sort((x, y) => x.en - y.en);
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

/** Subtítulos que salen en el vídeo: los de tu voz y, donde no hay voz, el guion. */
export function palabrasDe(p: Project): Word[] {
  if (p.modo === 'editado') return p.palabras;
  if (vozGuion(p)) return palabrasVoz(p);
  const tomas = palabrasTomas(p);
  return [...subsDeGuion(p, cubiertos(p)), ...tomas].sort((x, y) => x.a - y.a);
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
    // una parte que aún no has grabado lleva el guion en subtítulos (si le quitaste la voz, nada)
    if (tr.src === 'nada') { if (!sin.has(tr.sec)) pal.push(...guionEn(q, tr.sec, tr.en, tr.en + tr.dur)); continue; }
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
