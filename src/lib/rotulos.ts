// Textos en pantalla con su propio momento (pista de textos, como en CapCut).
// Cada texto va "pegado" a los planos donde empieza y acaba: si alargas, acortas o mueves
// esos planos, el texto se mueve con ellos.
import type { Ancla, Project, Rotulo, Segment, TipoRotulo } from '../types';

export const NOMBRE_ROTULO: Record<TipoRotulo, string> = {
  gancho: 'Intro', lugar: 'Nombre y dirección', carta: 'Precios', sitio: 'El sitio', bueno: '¿Está bueno?',
  calidad: 'Calidad', consejo: 'Consejo', comida: 'Comida', color: 'Color', textura: 'Textura',
  sabor: 'Sabor', veredicto: 'Nota', libre: 'Texto',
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
export function rotulosPorDefecto(p: Project): Rotulo[] {
  const segs = p.segments;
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
    if (sec('carta').length) { poner('carta', sec('carta')); usadas.add('carta'); }
    else if (sec('sorbo').length) { poner('carta', sec('sorbo').slice(0, 1)); usadas.add('sorbo'); }
  }
  if (i.bueno) en('bueno', ['sorbo', 'ficha', 'veredicto']);
  if (i.calidad) en('calidad', ['ficha', 'sorbo', 'comida']);
  if (i.comida && !i.precioComida) en('comida', ['comida']);
  if (i.nota) en('veredicto', ['veredicto']);
  if (i.consejo) en('consejo', ['preparacion', 'ambiente', 'comida']);
  return normalizar(segs, out);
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
