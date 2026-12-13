// Monta el vídeo automáticamente a partir del análisis, siguiendo la fórmula de la cuenta.
import { volAmbiente } from './ajustes';
import type { Cat, ClipInfo, FrameInfo, Project, Segment, SectionId, Zoom } from '../types';
import { INTRO_DUR } from './serie';
import { prefSecciones } from './aprender';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const DUR_TOMAS = 3.2;

function calidad(f: FrameInfo) {
  let q = 0.35 + 0.65 * f.sharp;
  if (f.bright < 0.15 || f.bright > 0.93) q *= 0.4;
  return q * (1 - 0.8 * f.cats.nada);
}

/** "persona" combina CLIP con el detector de caras (CLIP solo se fija en el matcha si ocupa el plano). */
export function catScore(f: FrameInfo, c: Cat) {
  if (c === 'persona') return Math.max(f.cats.persona, f.face ?? 0);
  // si hay una cara grande, el plano no es "de producto" aunque se vea el matcha
  if ((c === 'matcha' || c === 'vertido' || c === 'preparacion') && (f.face ?? 0) > 0.45) return f.cats[c] * 0.4;
  return f.cats[c];
}

function puntoCat(f: FrameInfo, cats: Cat[]) {
  let s = Math.max(...cats.map((c, i) => catScore(f, c) * (i === 0 ? 1 : 0.75)));
  if (cats.includes('matcha') || cats.includes('vertido')) s += Math.min(0.5, f.green * 2);
  return s * calidad(f);
}

interface Ventana { clip: ClipInfo; start: number; score: number }

function segundosCara(c: ClipInfo) {
  if (!c.frames.length) return 0;
  return c.frames.filter((f) => (f.face ?? 0) > 0.3).length / c.frames.length * c.dur;
}

function framesEn(c: ClipInfo, a: number, b: number) {
  const fs = c.frames.filter((f) => f.t >= a - 0.4 && f.t <= b + 0.4);
  if (fs.length) return fs;
  // el más cercano
  return [...c.frames].sort((x, y) => Math.abs(x.t - (a + b) / 2) - Math.abs(y.t - (a + b) / 2)).slice(0, 1);
}

type Usado = Map<string, [number, number][]>;

/** Los vídeos que se pueden usar en el montaje (ni los quitados ni los que son solo para la parte graciosa). */
export const usables = (p: Project) => p.clips.filter((c) => !c.soloGraciosa && !c.fuera);
/** Lo ya usado empieza con los planos que has quitado: así no vuelven a salir. */
function usadoInicial(p: Project): Usado {
  const u: Usado = new Map();
  for (const d of p.descartes ?? []) { const x = u.get(d.clipId) ?? []; x.push([d.a, d.b]); u.set(d.clipId, x); }
  return u;
}

function solapa(usado: Usado, id: string, a: number, b: number) {
  return (usado.get(id) ?? []).some(([x, y]) => a < y + 0.3 && b > x - 0.3);
}

export function mejoresVentanas(clips: ClipInfo[], cats: Cat[], fuente: number, usado: Usado, mov?: 'bueno' | 'malo', llamativo = false): Ventana[] {
  const out: Ventana[] = [];
  for (const c of clips) {
    if (c.dur < Math.min(fuente, 0.8)) continue;
    const len = Math.min(fuente, c.dur - 0.1);
    const paso = Math.max(0.25, (c.dur - len) / 12);
    const veces = (usado.get(c.id) ?? []).length;
    for (let s = Math.min(0.15, c.dur - len); s + len <= c.dur + 1e-3; s += paso) {
      if (solapa(usado, c.id, s, s + len)) continue;
      const fs = framesEn(c, s, s + len);
      let sc = fs.reduce((a, f) => a + puntoCat(f, cats), 0) / fs.length;
      const m = fs.reduce((a, f) => a + f.motion, 0) / fs.length;
      if (mov === 'bueno') sc *= 1 + Math.min(0.4, m);
      else sc *= 1 - Math.min(0.5, Math.max(0, m - 0.25));
      if (llamativo) {
        const g = fs.reduce((a, f) => a + f.green, 0) / fs.length;
        sc *= 1 + Math.min(0.6, m * 1.5) + Math.min(0.3, g * 3);
      }
      // la protagonista es quien más sale en cámara: premia los clips con más tiempo de cara
      if (cats[0] === 'persona') sc *= 1 + 0.15 * Math.log2(1 + segundosCara(c));
      sc *= Math.pow(0.82, veces);              // variedad: no abusar del mismo clip
      if (len < fuente) sc *= 0.85;              // clip corto: habrá que ralentizar
      out.push({ clip: c, start: s, score: sc });
      if (c.dur - len < 0.3) break;
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export function candidatasTomas(clips: ClipInfo[]): Project['tomasCands'] {
  const c: Project['tomasCands'] = [];
  for (const clip of clips) {
    for (const w of clip.audio) {
      const fs = framesEn(clip, w.t, w.t + w.dur);
      const persona = fs.reduce((a, f) => a + catScore(f, 'persona'), 0) / Math.max(1, fs.length);
      const mov = fs.reduce((a, f) => a + f.motion, 0) / Math.max(1, fs.length);
      const prota = 1 + 0.1 * Math.log2(1 + segundosCara(clip));
      const score = (w.laugh * 2.5 + w.speech * 0.6 + persona * 0.9 + Math.min(0.4, w.rms * 4) + mov * 0.3) * prota;
      const dur = Math.min(DUR_TOMAS, clip.dur);
      const start = Math.max(0, Math.min(clip.dur - dur, w.t + w.dur / 2 - dur / 2));
      c.push({ clipId: clip.id, start, dur, score });
    }
  }
  // sin audio útil: planos con persona y movimiento
  if (!c.length) for (const clip of clips) for (const f of clip.frames) {
    const dur = Math.min(DUR_TOMAS, clip.dur);
    c.push({ clipId: clip.id, start: Math.max(0, Math.min(clip.dur - dur, f.t - dur / 2)), dur, score: catScore(f, 'persona') + f.motion });
  }
  c.sort((a, b) => b.score - a.score);
  const dist: Project['tomasCands'] = [];
  for (const x of c) if (!dist.some((y) => y.clipId === x.clipId && Math.abs(y.start - x.start) < 2.5)) dist.push(x);
  return dist.slice(0, 6);
}

export function segTomas(p: Project): Segment | null {
  // la parte graciosa que has elegido tú manda
  const g = p.graciosa;
  if (g && p.clips.some((c) => c.id === g.clipId && !c.fuera)) {
    return { id: uid(), clipId: g.clipId, section: 'tomas', start: g.start, dur: g.dur, speed: 1, zoom: 'fijo', focus: [0.5, 0.45], crop: 1, bw: true, clipVol: 1 };
  }
  const cands = p.tomasCands.filter((x) => !p.clips.find((c) => c.id === x.clipId)?.fuera);
  const t = cands[p.tomasIdx % Math.max(1, cands.length)];
  if (!t) return null;
  return { id: uid(), clipId: t.clipId, section: 'tomas', start: t.start, dur: t.dur, speed: 1, zoom: 'fijo', focus: [0.5, 0.45], crop: 1, bw: true, clipVol: 1 };
}

export const PLANTILLA_V = 4;

/*
 * Montaje como lo haría una editora:
 * - Cada plano sale de un "momento" del clip (lo que de verdad pasa ahí) y dura lo que dura esa acción,
 *   dentro de unos márgenes por sección (nada de flashes de medio segundo ni planos eternos).
 * - Solo entra lo que aporta: si un plano no se ve claro (borroso, oscuro, no se sabe qué es), no se usa.
 *   Las secciones sin material bueno se saltan (salvo el gancho y el veredicto).
 * - Sin repetidos: cada vídeo se usa una vez (salvo que tenga dos momentos distintos) y no entran dos
 *   planos casi iguales aunque sean de vídeos distintos.
 * - Encuadre en la cara o en el matcha. Efectos solo donde suman: cámara lenta en vertidos y batidos,
 *   acercamiento suave en planos quietos, barrido para enseñar el local, alejamiento en el veredicto.
 * - Dentro de cada sección, los planos van en el orden en que los grabaste (se entiende mejor).
 */
interface Plan {
  section: SectionId; cats: Cat[];
  n: number;            // planos como mucho
  min: number; max: number; // duración de cada plano (s)
  total?: number;       // duración mínima de la sección (para que dé tiempo a leer los textos)
  obligatorio?: boolean;
  accion?: boolean;     // aquí pasa algo (preparar, verter): cámara lenta si se mueve mucho
  llamativo?: boolean;  // lo que más entra por los ojos
  umbral?: number;      // calidad mínima para entrar
  fija?: boolean;       // duración exacta (la intro dura siempre lo mismo que tu audio)
}
// El orden de la serie (como tu Día 1): intro con tu matcha de cerca → fachada y local → carta con el precio →
// tú bebiendo → removiendo el matcha (el hielo moviéndose) → comida → tu opinión → el local y cómo lo preparan →
// pitido y la parte graciosa en blanco y negro.
const PLAN: Plan[] = [
  { section: 'gancho', cats: ['matcha', 'vertido'], n: 1, min: INTRO_DUR, max: INTRO_DUR, obligatorio: true, llamativo: true, accion: true, fija: true },
  { section: 'lugar', cats: ['fachada'], n: 1, min: 2.2, max: 2.8, umbral: 0.12 },
  { section: 'lugar', cats: ['interior', 'arte'], n: 2, min: 1.4, max: 2.0, umbral: 0.16 },
  { section: 'carta', cats: ['carta'], n: 2, min: 1.6, max: 2.4, total: 2.6, umbral: 0.14 },
  { section: 'sorbo', cats: ['persona'], n: 1, min: 1.6, max: 2.4, umbral: 0.18 },
  { section: 'ficha', cats: ['matcha', 'vertido'], n: 2, min: 1.5, max: 2.2, total: 2.2, accion: true },
  { section: 'comida', cats: ['comida'], n: 2, min: 1.2, max: 2.0, umbral: 0.22 },
  { section: 'veredicto', cats: ['persona', 'matcha'], n: 2, min: 1.5, max: 2.6, total: 2.6, obligatorio: true },
  { section: 'ambiente', cats: ['interior', 'arte'], n: 2, min: 1.2, max: 2.0, umbral: 0.16 },
  { section: 'preparacion', cats: ['preparacion', 'vertido'], n: 2, min: 1.3, max: 2.4, accion: true, umbral: 0.15 },
];

interface Momento {
  clip: ClipInfo; a: number; b: number; score: number; mov: number;
  mejor: FrameInfo; frames: FrameInfo[];
}

/** Tramos de un clip donde se ve claramente lo que pide la sección. */
function momentos(c: ClipInfo, cats: Cat[]): Momento[] {
  const fs = [...c.frames].sort((x, y) => x.t - y.t);
  if (!fs.length) return [];
  const paso = c.dur / fs.length;
  const sc = fs.map((f) => puntoCat(f, cats));
  const tope = Math.max(...sc);
  if (tope < 0.08) return [];
  const out: Momento[] = [];
  let i = 0;
  while (i < fs.length) {
    if (sc[i] < Math.max(0.08, tope * 0.6)) { i++; continue; }
    let j = i;
    while (j + 1 < fs.length && sc[j + 1] >= Math.max(0.08, tope * 0.6)) j++;
    const run = fs.slice(i, j + 1);
    const k = run.reduce((m, _, x) => (sc[i + x] > sc[i + m] ? x : m), 0);
    out.push({
      clip: c, a: Math.max(0, run[0].t - paso / 2), b: Math.min(c.dur, run[run.length - 1].t + paso / 2),
      score: sc[i + k] * (1 + 0.12 * (j - i)), mov: run.reduce((s, f) => s + f.motion, 0) / run.length,
      mejor: run[k], frames: run,
    });
    i = j + 1;
  }
  return out;
}

/** ¿Dos planos casi iguales? (misma huella de color). Sin huella, solo se evita el mismo tramo del mismo vídeo. */
function parecidos(x: FrameInfo, y: FrameInfo) {
  if (x.firma && y.firma) {
    let d = 0;
    for (let i = 0; i < x.firma.length; i++) d += Math.abs(x.firma[i] - y.firma[i]);
    return d / x.firma.length < 16;
  }
  // vídeos analizados con la versión anterior (sin huella): lo que se ve, la luz y el verde casi iguales
  const ks = Object.keys(x.cats) as Cat[];
  let xy = 0, xx = 0, yy = 0;
  for (const k of ks) { xy += x.cats[k] * y.cats[k]; xx += x.cats[k] ** 2; yy += y.cats[k] ** 2; }
  const cos = xy / Math.sqrt(xx * yy || 1);
  return cos > 0.985 && Math.abs(x.bright - y.bright) < 0.035 && Math.abs(x.green - y.green) < 0.015 && Math.abs((x.face ?? 0) - (y.face ?? 0)) < 0.15;
}

export function montar(p: Project): Segment[] {
  p.plantilla = PLANTILLA_V;
  const usado = usadoInicial(p);
  const vistos: FrameInfo[] = [];      // fotogramas de los planos ya elegidos
  const veces = new Map<string, number>();
  const tomas = p.graciosa ?? p.tomasCands[p.tomasIdx];
  if (tomas) usado.set(tomas.clipId, [...(usado.get(tomas.clipId) ?? []), [tomas.start, tomas.start + tomas.dur]]);
  const clips = usables(p);
  const orden = new Map(p.clips.map((c, i) => [c.id, i]));
  const segs: Segment[] = [];
  // las partes que sueles quitar en tus vídeos terminados ya no se montan
  const saltar = prefSecciones();

  for (const pl of PLAN) {
    if (saltar.has(pl.section) && !pl.obligatorio) continue;
    const cands = clips.flatMap((c) => momentos(c, pl.cats))
      .map((m) => {
        let s = m.score;
        if (pl.llamativo) s *= 1 + Math.min(0.6, m.mov * 1.5) + Math.min(0.3, m.mejor.green * 3);
        if (pl.accion) s *= 1 + Math.min(0.4, m.mov);
        else s *= 1 - Math.min(0.4, Math.max(0, m.mov - 0.35)); // planos movidos/temblorosos, peor
        if (pl.cats[0] === 'persona') s *= 1 + 0.15 * Math.log2(1 + segundosCara(m.clip));
        s *= Math.pow(0.45, veces.get(m.clip.id) ?? 0); // cada vídeo, mejor una sola vez
        return { m, s };
      })
      .sort((x, y) => y.s - x.s);
    const elegidos: { m: Momento; dur: number; start: number; speed: number }[] = [];
    // segunda pasada (solo si la sección se queda corta para leer sus textos): algo menos exigente
    for (const relajado of [false, true]) {
    if (relajado && (!pl.total || elegidos.reduce((a, e) => a + e.dur, 0) >= pl.total * 0.9)) break;
    for (const { m, s } of cands) {
      if (elegidos.length >= pl.n) break;
      if (elegidos.some((e) => e.m === m)) continue;
      const primero = !elegidos.length && !segs.some((x) => x.section === pl.section);
      // solo lo que aporta: un mínimo de calidad, y los planos de más tienen que estar a la altura del primero
      const minimo = Math.max(pl.umbral ?? 0.12, elegidos.length && !relajado ? elegidos[0].m.score * 0.55 : 0);
      if (s < minimo && !(pl.obligatorio && primero)) continue;
      if (!relajado && elegidos.some((e) => e.m.clip.id === m.clip.id)) continue;
      if (vistos.some((f) => m.frames.some((g) => g !== f && parecidos(f, g)))) continue;
      // duración según lo que pasa: un plano quieto se "lee" enseguida; uno con acción dura lo que la acción;
      // y los mejores planos se quedan un poco más
      const natural = m.b - m.a;
      const intensidad = Math.min(1, m.mov / 0.3);
      const calidadRel = elegidos.length ? Math.min(1, s / (elegidos[0].m.score || s)) : 1;
      let dur = pl.min + (pl.max - pl.min) * Math.min(1, 0.2 + 0.55 * intensidad + 0.25 * calidadRel);
      dur = Math.max(pl.min, Math.min(dur, natural, pl.max));
      let speed = 1;
      if (pl.fija) { dur = pl.min; if (dur > m.clip.dur - 0.05) speed = Math.max(0.4, Math.floor(((m.clip.dur - 0.05) / dur) * 100) / 100); } // la intro, a velocidad real
      else if (pl.accion && m.mov > 0.18 && m.mejor.cats.vertido > 0.22) speed = 0.5;                       // vertido: cámara lenta
      else if (pl.section === 'preparacion' && natural > pl.max * 2 && m.mov < 0.2) speed = 1.5;       // acción larga y lenta: acelerar
      if (!pl.fija && dur * speed > m.clip.dur - 0.05) { dur = (m.clip.dur - 0.05) / speed; if (dur < pl.min * 0.8 && !(pl.obligatorio && primero)) continue; }
      // empieza un poco antes del mejor momento, sin salirse del clip
      let start = Math.max(0, Math.min(m.clip.dur - dur * speed - 0.02, m.mejor.t - dur * speed * 0.4));
      if (solapa(usado, m.clip.id, start, start + dur * speed)) continue;
      if (elegidos.some((e) => e.m.clip.id === m.clip.id && start < e.start + e.dur * e.speed + 0.3 && start + dur * speed > e.start - 0.3)) continue;
      elegidos.push({ m, dur, start, speed });
    }
    }
    if (!elegidos.length) continue;
    // que dé tiempo a leer: si la sección se queda corta, se alargan sus planos (si el clip da para ello)
    const suma = elegidos.reduce((a, e) => a + e.dur, 0);
    if (pl.total && suma < pl.total) {
      const f = pl.total / suma;
      for (const e of elegidos) {
        const cabe = (e.m.clip.dur - e.start) / e.speed;
        e.dur = Math.min(e.dur * f, Math.max(e.dur, cabe), pl.max * 1.3);
      }
    }
    elegidos.sort((x, y) => (orden.get(x.m.clip.id)! - orden.get(y.m.clip.id)!) || x.start - y.start);
    elegidos.forEach((e, k) => {
      const f = e.m.mejor;
      const persona = pl.cats[0] === 'persona' || (f.face ?? 0) > 0.45;
      const sujeto: [number, number] | undefined = persona && f.fx !== undefined ? [f.fx, f.fy!]
        : !persona && f.gx !== undefined && f.green > 0.03 ? [f.gx, f.gy!] : undefined;
      const quieto = e.m.mov < 0.2;
      const ancho = pl.section === 'ambiente' || pl.section === 'lugar';
      const zoom: Zoom = pl.fija || pl.section === 'lugar' && k === 0 ? 'fijo'
        : pl.section === 'veredicto' ? 'out'
        : e.speed !== 1 ? 'fijo'
        : !quieto ? 'fijo'
        : ancho && k % 2 === 1 ? 'paneo'
        : k % 2 === 1 ? 'golpe' : 'in';
      segs.push({
        id: uid(), clipId: e.m.clip.id, section: pl.section, start: +e.start.toFixed(3), dur: +e.dur.toFixed(3), speed: e.speed, zoom,
        focus: [0.5, persona ? 0.35 : 0.5], crop: sujeto ? 1.06 : 1, bw: false, sujeto,
        // en la preparación se oye un poco el sonido real (batidor, vertido): el "ASMR" engancha
        // en la intro solo suena tu intro (voz + máquina de escribir)
        clipVol: pl.fija ? 0 : pl.section === 'preparacion' && e.speed === 1 ? 0.4 : volAmbiente(),
      });
      const u = usado.get(e.m.clip.id) ?? [];
      u.push([e.start, e.start + e.dur * e.speed]);
      usado.set(e.m.clip.id, u);
      veces.set(e.m.clip.id, (veces.get(e.m.clip.id) ?? 0) + 1);
      vistos.push(...e.m.frames);
    });
  }
  const t = segTomas(p);
  if (t) segs.push(t);
  return segs;
}

// ------------------------------------------------------------------ línea de tiempo
export function duracionTotal(segs: Segment[]) {
  return segs.reduce((s, x) => s + x.dur, 0);
}

export function enInstante(segs: Segment[], t: number): { seg: Segment; local: number; ini: number; idx: number } | null {
  let a = 0;
  for (const [idx, s] of segs.entries()) {
    if (t < a + s.dur || idx === segs.length - 1) return { seg: s, local: Math.min(s.dur, Math.max(0, t - a)), ini: a, idx };
    a += s.dur;
  }
  return null;
}

/** Inicio y fin de cada sección en el vídeo final. */
export function rangos(segs: Segment[]): Partial<Record<SectionId, [number, number]>> {
  const r: Partial<Record<SectionId, [number, number]>> = {};
  let a = 0;
  for (const s of segs) {
    const x = r[s.section];
    r[s.section] = x ? [x[0], a + s.dur] : [a, a + s.dur];
    a += s.dur;
  }
  return r;
}

/** Ajusta la duración de cada sección (p. ej. para que encaje con la voz). */
export function ajustarSecciones(p: Project, durs: Partial<Record<SectionId, number>>) {
  const clips = new Map(p.clips.map((c) => [c.id, c]));
  for (const [sec, d] of Object.entries(durs) as [SectionId, number][]) {
    const ss = p.segments.filter((s) => s.section === sec);
    if (!ss.length || !d) continue;
    const actual = ss.reduce((a, s) => a + s.dur, 0);
    const f = d / actual;
    for (const s of ss) {
      s.dur = +(s.dur * f).toFixed(3);
      const c = clips.get(s.clipId);
      if (!c) continue;
      const disp = c.dur - s.start;
      if (s.dur * s.speed > disp) {
        // no hay suficiente clip: primero retrocede el inicio, luego cámara lenta
        s.start = Math.max(0, c.dur - s.dur * s.speed);
        if (s.dur * s.speed > c.dur - s.start) s.speed = Math.max(0.4, (c.dur - s.start) / s.dur);
      }
    }
    // planos de más de 3 s: partir en dos con otra toma
    for (const s of [...ss]) {
      if (s.dur <= 3.2) continue;
      const usado = usadoInicial(p);
      for (const x of p.segments) {
        const u = usado.get(x.clipId) ?? [];
        u.push([x.start, x.start + x.dur * x.speed]);
        usado.set(x.clipId, u);
      }
      const mitad = s.dur / 2;
      const cats: Cat[] = sec === 'sorbo' || sec === 'veredicto' ? ['persona', 'matcha'] : sec === 'lugar' ? ['fachada', 'interior'] : sec === 'comida' ? ['comida', 'matcha'] : ['matcha', 'preparacion', 'interior'];
      const v = mejoresVentanas(usables(p), cats, mitad, usado)[0];
      if (!v) continue;
      s.dur = mitad;
      const nuevo: Segment = { ...s, id: uid(), clipId: v.clip.id, start: v.start, dur: mitad, speed: Math.min(1, (v.clip.dur - v.start) / mitad), zoom: s.zoom === 'golpe' ? 'in' : 'golpe' };
      p.segments.splice(p.segments.indexOf(s) + 1, 0, nuevo);
    }
  }
}
