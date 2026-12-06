// Textos en pantalla con su propio momento (pista de textos, como en CapCut).
// Cada texto va "pegado" a los planos donde empieza y acaba: si alargas, acortas o mueves
// esos planos, el texto se mueve con ellos.
import type { Ancla, Project, Rotulo, Segment, TipoRotulo } from '../types';

export const NOMBRE_ROTULO: Record<TipoRotulo, string> = {
  gancho: 'Gancho', lugar: 'Sitio y precio', comida: 'Comida', color: 'Color', textura: 'Textura',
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

/** Textos automáticos según las secciones del montaje (gancho, sitio, ficha, nota…). */
export function rotulosPorDefecto(p: Project): Rotulo[] {
  const segs = p.segments;
  const sec = (id: string) => segs.filter((s) => s.section === id);
  const out: Rotulo[] = [];
  const poner = (tipo: TipoRotulo, ss: Segment[]) => {
    if (!ss.length) return;
    const a = ss[0], b = ss[ss.length - 1];
    out.push({ id: 'auto-' + tipo, tipo, a: { seg: a.id, off: 0, t: 0 }, b: { seg: b.id, off: b.dur, t: 0 } });
  };
  poner('gancho', sec('gancho'));
  if (p.info.lugar) poner('lugar', sec('lugar'));
  if (p.info.comida) poner('comida', sec('comida'));
  // la ficha: un texto por punto que tenga contenido, repartidos a partes iguales
  const ficha = sec('ficha');
  const items = (['color', 'textura', 'sabor'] as const).filter((k) => p.info[k]);
  if (ficha.length && items.length) {
    const { m } = inicios(segs);
    const t0 = m.get(ficha[0].id)!, t1 = m.get(ficha[ficha.length - 1].id)! + ficha[ficha.length - 1].dur;
    items.forEach((k, i) => {
      const a = t0 + (t1 - t0) * i / items.length, b = t0 + (t1 - t0) * (i + 1) / items.length;
      out.push({ id: 'auto-' + k, tipo: k, a: anclaEn(segs, a), b: anclaEn(segs, b, true) });
    });
  }
  poner('veredicto', sec('veredicto'));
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
