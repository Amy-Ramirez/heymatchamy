// Textos en pantalla con su propio momento (pista de textos, como en CapCut).
// Cada texto va "pegado" a los planos donde empieza y acaba: si alargas, acortas o mueves
// esos planos, el texto se mueve con ellos.
import type { Ancla, Project, Rotulo, Segment, TipoRotulo } from '../types';
import { prefTextos } from './aprender';
import { fueraDeCasa } from './serie';

export const NOMBRE_ROTULO: Record<TipoRotulo, string> = {
  gancho: 'Intro', lugar: 'Nombre y dirección', carta: 'Precio de la bebida', carta2: 'Precio de la comida', sitio: 'El sitio', bueno: '¿Está bueno?',
  calidad: 'Calidad', consejo: 'Consejo', comida: 'Comida', color: 'Color', textura: 'Textura',
  sabor: 'Sabor', veredicto: 'Nota', libre: 'Texto', ciudad: 'En otra ciudad',
};

/** Inicio de cada plano en el vídeo final. */
function inicios(segs: Segment[]) {
  const m = new Map<string, number>();
  let a = 0;
  for (const s of segs) { m.set(s.id, a); a += s.dur; }
  return { m, total: a };
}

/** Instante (en el vídeo final) de un ancla. Si su plano ya no existe, usa el último instante conocido. */
export function tiempoAncla(segs: Segment[], an: Ancla, ini = inicios(segs)) {
  const s = segs.find((x) => x.id === an.seg);
  if (!s) return Math.min(an.t, ini.total);
  return ini.m.get(s.id)! + Math.min(Math.max(0, an.off), s.dur);
}

/** Ancla para el instante t (pegada al plano que se ve en ese momento). */
export function anclaEn(segs: Segment[], t: number, alFinal = false): Ancla {
  let a = 0;
  for (const [k, s] of segs.entries()) {
    const fin = a + s.dur;
    // un final justo en un corte se pega al final del plano anterior (no al principio del siguiente)
    if (t < fin - (alFinal ? -1e-3 : 1e-3) || k === segs.length - 1) return { seg: s.id, off: Math.max(0, Math.min(s.dur, t - a)), t };
    a = fin;
  }
  return { seg: segs[0]?.id ?? '', off: 0, t };
}

export function rangoRotulo(segs: Segment[], r: Rotulo): [number, number] {
  const ini = inicios(segs);
  const a = tiempoAncla(segs, r.a, ini);
  return [a, Math.max(a + 0.2, tiempoAncla(segs, r.b, ini))];
}

/**
 * Textos automáticos, como en tu Día 1: la intro, el nombre y la dirección en la fachada, las pegatinas de precio
 * en la carta y, solo si los has escrito, tus comentarios a mano (cada uno en su parte del vídeo, sin pisarse).
 */
export function rotulosPorDefecto(p: Project, aprender = true): Rotulo[] {
  const segs = p.segments;
  if (p.modo === 'editado') return normalizar(segs, pegatinasEditado(p));
  const i = p.info;
  const sec = (id: string) => segs.filter((s) => s.section === id);
  const out: Rotulo[] = [];
  const usadas = new Set<string>();
  const poner = (tipo: TipoRotulo, ss: Segment[]) => {
    if (!ss.length) return false;
    const a = ss[0], b = ss[ss.length - 1];
    out.push({ id: 'auto-' + tipo, tipo, a: { seg: a.id, off: 0, t: 0 }, b: { seg: b.id, off: b.dur, t: 0 } });
    return true;
  };
  /** en la primera parte libre de la lista */
  const en = (tipo: TipoRotulo, prefs: string[]) => {
    for (const id of prefs) if (!usadas.has(id) && poner(tipo, sec(id))) { usadas.add(id); return; }
  };
  poner('gancho', sec('gancho'));
  const lug = sec('lugar');
  if (i.lugar && lug.length) poner('lugar', [lug[0]]);
  if (i.sitio) {
    if (lug.length > 1) poner('sitio', lug.slice(1));
    else en('sitio', ['ambiente']);
  }
  if (i.precio || (i.comida && i.precioComida)) {
    // si no grabaste la carta, las pegatinas salen cuando bebes
    const donde = sec('carta').length ? 'carta' : sec('sorbo').length ? 'sorbo' : '';
    const ss = donde === 'carta' ? sec('carta') : sec('sorbo').slice(0, 1);
    if (donde) {
      if (i.precio) poner('carta', ss);
      if (i.comida && i.precioComida) poner('carta2', ss);
      usadas.add(donde);
    }
  }
  if (i.bueno) en('bueno', ['sorbo', 'ficha', 'veredicto']);
  if (i.calidad) en('calidad', ['ficha', 'sorbo', 'comida']);
  if (i.comida && !i.precioComida) en('comida', ['comida']);
  if (i.nota) en('veredicto', ['veredicto']);
  if (i.consejo) en('consejo', ['preparacion', 'ambiente', 'comida']);
  return normalizar(segs, aprender ? conLoAprendido(out) : out);
}

/** Lo que has hecho en tus vídeos terminados: dónde sueles poner cada texto, su tamaño y color, y los que sueles quitar. */
function conLoAprendido(rs: Rotulo[]): Rotulo[] {
  const pref = prefTextos();
  return rs.filter((r) => !pref.quitar.has(r.tipo)).map((r) => ({ ...r, ...(pref.estilo[r.tipo] ?? {}) }));
}

/** Vídeo ya editado por ti: solo las pegatinas de precio, en la carta (o donde bebes, o hacia el principio). */
function pegatinasEditado(p: Project): Rotulo[] {
  const i = p.info, segs = p.segments;
  const out: Rotulo[] = [];
  // la primera vez que sale la carta (solo ese tramo seguido)
  const k = segs.findIndex((s) => s.section === 'carta');
  let ss: Segment[] = [];
  if (k >= 0) { ss = [segs[k]]; for (let j = k + 1; j < segs.length && segs[j].section === 'carta'; j++) ss.push(segs[j]); }
  if (!ss.length) ss = segs.filter((s) => s.section === 'sorbo' || s.section === 'ficha').slice(0, 1);
  const total = segs.reduce((a, s) => a + s.dur, 0);
  const pon = (tipo: TipoRotulo) => {
    if (ss.length) out.push({ id: 'auto-' + tipo, tipo, a: { seg: ss[0].id, off: 0, t: 0 }, b: { seg: ss[ss.length - 1].id, off: ss[ss.length - 1].dur, t: 0 } });
    else out.push({ id: 'auto-' + tipo, tipo, a: anclaEn(segs, total * 0.25), b: anclaEn(segs, total * 0.25 + 2.8, true) });
  };
  if (i.precio) pon('carta');
  if (i.comida && i.precioComida) pon('carta2');
  // grabando fuera (p. ej. Londres): «🇬🇧 En Londres» sobre tu intro
  if (fueraDeCasa(p)) {
    const g = segs.find((s) => s.section === 'gancho') ?? segs[0];
    if (g) out.push({ id: 'auto-ciudad', tipo: 'ciudad', a: { seg: g.id, off: Math.min(0.6, g.dur / 3), t: 0 }, b: { seg: g.id, off: g.dur, t: 0 } });
  }
  return conLoAprendido(out);
}

/** Guarda en cada ancla su instante actual (por si luego se borra su plano). */
export function normalizar(segs: Segment[], rs: Rotulo[]) {
  const ini = inicios(segs);
  for (const r of rs) { r.a.t = tiempoAncla(segs, r.a, ini); r.b.t = tiempoAncla(segs, r.b, ini); }
  return rs;
}

/** Textos del proyecto (los automáticos si aún no hay). */
const cache = new WeakMap<Segment[], Rotulo[]>();
export function rotulosDe(p: Project): Rotulo[] {
  if (p.rotulos) return p.rotulos;
  let r = cache.get(p.segments);
  if (!r) { r = rotulosPorDefecto(p); cache.set(p.segments, r); }
  return r;
}
