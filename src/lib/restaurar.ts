// Volver atrás: una parte del vídeo, o todo, como lo montó la app al principio (sin los planos que has quitado).
import { SECCIONES, type Project, type SectionId } from '../types';
import { montar } from './autoedit';
import { ajustarAlGuion, aplicarVoz, vozGuion } from './voz';

const ORDEN = SECCIONES.map((s) => s.id);

/** Tras cambiar los planos: el vídeo se ajusta a la voz que lee el guion o, si no hay, a lo que se tarda en leerlo. */
export function reajustar(q: Project) { if (vozGuion(q)) aplicarVoz(q); else ajustarAlGuion(q); }

/** Todo el vídeo como al principio. */
export function volverAlPrincipio(q: Project) {
  q.segments = montar(q);
  q.rotulos = undefined; q.rotulosEditados = false;
  reajustar(q);
}

/** Una parte como al principio; el resto se queda como lo tienes. */
export function restaurarParte(q: Project, sec: SectionId) {
  const nuevos = montar(JSON.parse(JSON.stringify(q)) as Project).filter((s) => s.section === sec);
  let pos = q.segments.findIndex((s) => s.section === sec);
  q.segments = q.segments.filter((s) => s.section !== sec);
  if (pos < 0) {
    // la parte ya no estaba: vuelve a su sitio en el orden de la serie
    const k = ORDEN.indexOf(sec);
    pos = q.segments.findIndex((s) => ORDEN.indexOf(s.section) > k);
    if (pos < 0) pos = q.segments.length;
  }
  q.segments.splice(pos, 0, ...nuevos);
  if (!q.rotulosEditados) q.rotulos = undefined;
  reajustar(q);
  return nuevos.length > 0;
}
