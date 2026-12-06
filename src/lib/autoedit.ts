// Monta el vídeo automáticamente a partir del análisis, siguiendo la fórmula de la cuenta.
import type { Cat, ClipInfo, FrameInfo, Project, Segment, SectionId, Zoom } from '../types';

export const uid = () => Math.random().toString(36).slice(2, 10);

interface Hueco {
  section: SectionId; cats: Cat[]; dur: number; zoom: Zoom; speed?: number; movimiento?: 'bueno' | 'malo';
  /** solo entra si hay un plano que de verdad sea de eso (si no, se salta) */
  minimo?: number;
  /** de un clip distinto a los ya usados en la sección (para que se vea el local entero, no el mismo rincón) */
  distinto?: boolean;
  /** premia lo que se mueve y llama la atención (vertidos, el matcha en movimiento) */
  llamativo?: boolean;
}

// Plantilla de ~26 s + la parte graciosa. Ritmo variado como en los vídeos que funcionan:
// planos rápidos (0,5–0,8 s) para el local y los detalles, y planos largos para el vertido a cámara lenta,
// el sorbo y el veredicto. Al grabar la voz, cada sección se estira o encoge entera (se mantiene el ritmo).
const PLANTILLA: Hueco[] = [
  // GANCHO: lo más llamativo primero y dos flashes rápidos
  { section: 'gancho', cats: ['vertido', 'matcha'], dur: 1.5, zoom: 'in', movimiento: 'bueno', llamativo: true },
  { section: 'gancho', cats: ['matcha', 'arte', 'interior'], dur: 0.5, zoom: 'golpe', llamativo: true, distinto: true, minimo: 0.15 },
  { section: 'gancho', cats: ['persona', 'matcha'], dur: 0.6, zoom: 'golpe', llamativo: true, distinto: true, minimo: 0.15 },
  // LUGAR: la fachada con el nombre y el precio
  { section: 'lugar', cats: ['fachada'], dur: 1.8, zoom: 'in', distinto: true },
  { section: 'lugar', cats: ['carta', 'fachada'], dur: 0.9, zoom: 'golpe', distinto: true, minimo: 0.15 },
  // AMBIENTE: montaje rápido del local, cada plano de un vídeo distinto
  { section: 'ambiente', cats: ['interior', 'arte'], dur: 1.1, zoom: 'in', distinto: true },
  { section: 'ambiente', cats: ['arte', 'interior'], dur: 0.6, zoom: 'golpe', distinto: true, minimo: 0.16 },
  { section: 'ambiente', cats: ['interior', 'fachada'], dur: 0.7, zoom: 'out', distinto: true, minimo: 0.16 },
  { section: 'ambiente', cats: ['interior', 'arte'], dur: 0.6, zoom: 'golpe', distinto: true, minimo: 0.16 },
  { section: 'ambiente', cats: ['interior', 'arte', 'fachada'], dur: 1.0, zoom: 'in', distinto: true, minimo: 0.16 },
  // PREPARACIÓN: detalles rápidos y el vertido a cámara lenta (el plano estrella)
  { section: 'preparacion', cats: ['preparacion'], dur: 1.1, zoom: 'in', movimiento: 'bueno' },
  { section: 'preparacion', cats: ['preparacion', 'vertido'], dur: 0.7, zoom: 'golpe', movimiento: 'bueno', distinto: true },
  { section: 'preparacion', cats: ['vertido', 'preparacion'], dur: 2.4, zoom: 'in', speed: 0.5, movimiento: 'bueno', llamativo: true },
  // SORBO
  { section: 'sorbo', cats: ['persona'], dur: 1.7, zoom: 'in' },
  { section: 'sorbo', cats: ['persona'], dur: 0.8, zoom: 'golpe', distinto: true },
  // FICHA: planos del matcha alternando cerca / lejos
  { section: 'ficha', cats: ['matcha', 'vertido'], dur: 1.3, zoom: 'in' },
  { section: 'ficha', cats: ['matcha', 'persona'], dur: 0.8, zoom: 'golpe', distinto: true },
  { section: 'ficha', cats: ['matcha', 'vertido'], dur: 1.5, zoom: 'out' },
  { section: 'ficha', cats: ['matcha', 'arte'], dur: 0.7, zoom: 'golpe', distinto: true },
  { section: 'ficha', cats: ['matcha', 'persona'], dur: 1.4, zoom: 'in' },
  // COMIDA: solo si de verdad hay planos de comida
  { section: 'comida', cats: ['comida'], dur: 1.3, zoom: 'in', minimo: 0.22 },
  { section: 'comida', cats: ['comida'], dur: 0.8, zoom: 'golpe', minimo: 0.22, distinto: true },
  { section: 'veredicto', cats: ['persona', 'matcha'], dur: 2.6, zoom: 'out' },
];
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
  if (g && p.clips.some((c) => c.id === g.clipId)) {
    return { id: uid(), clipId: g.clipId, section: 'tomas', start: g.start, dur: g.dur, speed: 1, zoom: 'fijo', focus: [0.5, 0.45], crop: 1, bw: true, clipVol: 1 };
  }
  const t = p.tomasCands[p.tomasIdx % Math.max(1, p.tomasCands.length)];
  if (!t) return null;
  return { id: uid(), clipId: t.clipId, section: 'tomas', start: t.start, dur: t.dur, speed: 1, zoom: 'fijo', focus: [0.5, 0.45], crop: 1, bw: true, clipVol: 1 };
}

export const PLANTILLA_V = 2;

export function montar(p: Project): Segment[] {
  p.plantilla = PLANTILLA_V;
  const usado: Usado = new Map();
  const tomas = p.graciosa ?? p.tomasCands[p.tomasIdx];
  if (tomas) usado.set(tomas.clipId, [[tomas.start, tomas.start + tomas.dur]]);
  const clips = p.clips.filter((c) => !c.soloGraciosa);
  const segs: Segment[] = [];
  const enSeccion = new Map<SectionId, Set<string>>();
  for (const h of PLANTILLA) {
    const speed = h.speed ?? 1;
    let vs = mejoresVentanas(clips, h.cats, h.dur * speed, usado, h.movimiento, h.llamativo);
    // nunca dos planos seguidos del mismo vídeo (parece un salto), y en las secciones "distinto", vídeos nuevos
    const ya = new Set(h.distinto ? enSeccion.get(h.section) ?? [] : []);
    const previo = segs[segs.length - 1]?.clipId;
    if (previo) ya.add(previo);
    const otros = vs.filter((x) => !ya.has(x.clip.id));
    if (otros.length && otros[0].score >= (vs[0]?.score ?? 0) * 0.5) vs = otros;
    let v = vs[0];
    if (h.minimo !== undefined) { if (!v || v.score < h.minimo) continue; }
    else if (!v) v = mejoresVentanas(clips, ['matcha', 'persona', 'interior'], h.dur * speed, usado)[0];
    if (!v) continue;
    const disp = v.clip.dur - v.start;
    const sp = Math.max(0.5, Math.min(speed, disp / h.dur));
    const f = framesEn(v.clip, v.start, v.start + h.dur * sp)[0];
    // foco: hacia el matcha si es un plano de bebida (aprox. centro algo bajo)
    const focus: [number, number] = h.cats[0] === 'persona' ? [0.5, 0.35] : [0.5, f && f.green > 0.05 ? 0.55 : 0.5];
    segs.push({
      id: uid(), clipId: v.clip.id, section: h.section, start: v.start, dur: h.dur, speed: sp, zoom: h.zoom,
      // en la preparación se oye un poco más el sonido real (batidor, vertido): el "ASMR" engancha
      focus, crop: h.section === 'ficha' ? 1.15 : 1, bw: false, clipVol: h.section === 'preparacion' && sp > 0.95 ? 0.4 : 0.15,
    });
    const u = usado.get(v.clip.id) ?? [];
    u.push([v.start, v.start + h.dur * sp]);
    usado.set(v.clip.id, u);
    if (!enSeccion.has(h.section)) enSeccion.set(h.section, new Set());
    enSeccion.get(h.section)!.add(v.clip.id);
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
      const usado: Usado = new Map();
      for (const x of p.segments) {
        const u = usado.get(x.clipId) ?? [];
        u.push([x.start, x.start + x.dur * x.speed]);
        usado.set(x.clipId, u);
      }
      const mitad = s.dur / 2;
      const cats: Cat[] = sec === 'sorbo' || sec === 'veredicto' ? ['persona', 'matcha'] : sec === 'lugar' ? ['fachada', 'interior'] : sec === 'comida' ? ['comida', 'matcha'] : ['matcha', 'preparacion', 'interior'];
      const v = mejoresVentanas(p.clips.filter((c) => !c.soloGraciosa), cats, mitad, usado)[0];
      if (!v) continue;
      s.dur = mitad;
      const nuevo: Segment = { ...s, id: uid(), clipId: v.clip.id, start: v.start, dur: mitad, speed: Math.min(1, (v.clip.dur - v.start) / mitad), zoom: s.zoom === 'golpe' ? 'in' : 'golpe' };
      p.segments.splice(p.segments.indexOf(s) + 1, 0, nuevo);
    }
  }
}
