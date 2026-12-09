// Escribe los textos solos a partir de lo que se ve en tus vídeos (todo dentro del móvil).
// Si no tocas un texto, se va mejorando según se analizan más vídeos; si lo cambias, se respeta.
import type { Info, Project, SectionId } from '../types';
import { ajustes } from './ajustes';

export interface Sugerencia {
  info: Partial<Info>;
  frases: Partial<Record<SectionId, string>>;
  ganchos: string[];
}

/** Rasgos de todos los clips juntos: {grupo: {opción: prob}} y la evidencia de cada grupo. */
export function rasgosProyecto(p: Project) {
  const r: Record<string, Record<string, number>> = {};
  const w: Record<string, number> = {};
  for (const c of p.clips) {
    if (c.soloGraciosa || !c.rasgos || !c.peso) continue;
    for (const [k, v] of Object.entries(c.rasgos)) {
      const [g, o] = k.split('.');
      const pg = c.peso[g] ?? 0;
      (r[g] ??= {})[o] = (r[g][o] ?? 0) + v * pg;
    }
    for (const [g, pg] of Object.entries(c.peso)) w[g] = (w[g] ?? 0) + pg;
  }
  for (const g of Object.keys(r)) for (const o of Object.keys(r[g])) r[g][o] /= w[g] || 1;
  return { r, w };
}

const top = (ops: Record<string, number> | undefined) =>
  Object.entries(ops ?? {}).sort((a, b) => b[1] - a[1]);

const BEBIDA: Record<string, string> = {
  latte: 'Matcha latte', solo: 'Matcha ceremonial batido', fresa: 'Strawberry matcha latte', crema: 'Matcha latte con cold foam',
  frappe: 'Matcha frappé', tonica: 'Matcha tonic', coco: 'Matcha latte con coco',
};
const COMIDA: Record<string, string> = {
  croissant: 'un croissant', tarta: 'una tarta', galleta: 'una cookie', tostada: 'una tostada', tortitas: 'unas tortitas',
  japones: 'dulces japoneses', bowl: 'un bowl', bollo: 'un bollo dulce', sandwich: 'un sándwich',
};
const BONITOS = ['minimalista', 'plantas', 'japones', 'luminoso', 'galeria', 'rosa'];

const COLOR: Record<string, string> = { intenso: 'Verde intenso', clarito: 'Verde clarito', amarillento: 'Verde amarillento', beige: 'Beige, con poco matcha' };

function colorDe(p: Project, tipo: string, r: Record<string, Record<string, number>>, w: Record<string, number>): string {
  // primero lo que reconoce CLIP (entiende de colores); si no hay planos de bebida, los píxeles verdes
  if ((w.color ?? 0) >= 0.4 && r.color) {
    const [[c, v]] = top(r.color);
    if (v > 0.35) return COLOR[c];
  }
  const vs = p.clips.filter((c) => c.verde && !c.soloGraciosa).map((c) => c.verde!);
  if (!vs.length) return tipo === 'solo' ? 'Verde intenso' : tipo ? 'Verde clarito' : '';
  const n = vs.reduce((s, v) => s + v.n, 0);
  const h = vs.reduce((s, v) => s + v.h * v.n, 0) / n;
  const sa = vs.reduce((s, v) => s + v.s * v.n, 0) / n;
  const l = vs.reduce((s, v) => s + v.l * v.n, 0) / n;
  if (h < 76) return 'Verde amarillento';
  if (sa >= 0.5 && l <= 0.5) return 'Verde intenso';
  if (l >= 0.6) return 'Verde clarito, tipo pastel';
  if (sa < 0.35) return 'Verde suave';
  return 'Verde vivo';
}

const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const unir = (xs: string[]) => xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1];

export function sugerir(p: Project): Sugerencia {
  const { r, w } = rasgosProyecto(p);
  const i = p.info;
  const ciudad = ajustes().ciudad;
  const hay = (g: string, min = 0.5) => (w[g] ?? 0) >= min;

  // ---- bebida
  let tipo = '';
  if (hay('tipo', 0.4)) {
    const [[t1, p1]] = top(r.tipo);
    tipo = t1 !== 'latte' && p1 < 0.4 ? 'latte' : t1;
  }
  const helado = hay('temp', 0.4) ? (r.temp?.helado ?? 0.5) >= 0.5 : true;
  const arte = !helado && (r.arte?.si ?? 0) > 0.6;
  let bebida = '';
  if (tipo) {
    bebida = BEBIDA[tipo];
    if (['latte', 'fresa', 'coco', 'crema'].includes(tipo)) bebida += helado ? ' con hielo' : ' caliente';
    if (arte) bebida += ' con latte art';
  }

  const color = colorDe(p, tipo, r, w);

  // ---- comida
  const comidas = hay('comida', 0.6) ? top(r.comida).filter(([, v], k) => k === 0 ? v > 0.2 : v > 0.3).slice(0, 2).map(([o]) => COMIDA[o]) : [];
  const comida = comidas.length ? mayus(unir(comidas)) : '';

  // ---- local y preparación
  const estilos = hay('local', 0.6) ? top(r.local).filter(([, v], k) => k === 0 ? v > 0.2 : v > 0.3).slice(0, 2).map(([o]) => o) : [];
  const terraza = hay('fuera', 0.5) && (r.fuera?.terraza ?? 0) > 0.55;
  const prep = hay('prep', 0.5) ? top(r.prep).filter(([o, v]) => v > 0.3 && o !== 'maquina').map(([o]) => o) : [];


  // ---- frases del guion (voz en off)
  const frases: Partial<Record<SectionId, string>> = {};
  frases.preparacion = prep.includes('batidor') ? 'Aquí lo baten a mano, con el batidor de bambú.'
    : prep.includes('bascula') ? 'Pesan el matcha al gramo.'
    : prep.includes('vertido') ? 'Y mirad este vertido.' : 'Y mirad cómo lo preparan.';
  if (comida) frases.comida = `Y para acompañar, ${comidas.join(' y ')}.`;

  // ---- ganchos (máx. 7 palabras, formatos que funcionan en vídeos de cafeterías)
  const b = (i.bebida || bebida || 'matcha').toLowerCase();
  const ganchos = [
    i.precio && `¿${i.precio} por este matcha?`,
    prep.includes('batidor') && 'Aquí baten el matcha a mano',
    prep.includes('bascula') && 'Aquí te pesan el matcha al gramo',
    ['fresa', 'crema', 'coco'].includes(tipo) && `El ${b} más bonito de ${ciudad}`,
    arte && 'El latte art más bonito que he visto',
    estilos[0] === 'galeria' && 'Una galería de arte… que sirve matcha',
    BONITOS.includes(estilos[0]) && `La cafetería más bonita de ${i.zona || ciudad}`,
    i.lugar && `${i.lugar}: ¿merece la pena?`,
    comida && `Matcha y ${comidas[0]}: plan perfecto`,
    i.nota && `Le doy un ${i.nota} a este matcha`,
    `¿El mejor ${b} de ${ciudad}?`,
    'POV: encuentras tu nuevo matcha favorito',
  ].filter(Boolean) as string[];

  // ---- tu opinión, con palabras normales (solo lo que se ve; lo que se saborea lo eliges tú)
  const SITIO: Record<string, string> = {
    minimalista: 'muy minimalista y cuidada', plantas: 'llena de plantas', japones: 'con rollo japonés',
    acogedor: 'pequeñita y muy acogedora', industrial: 'con un estilo industrial muy chulo', luminoso: 'con muchísima luz',
    galeria: 'que además es galería de arte', rosa: 'toda en tonos pastel',
  };
  const sitio = estilos.length ? unir(estilos.slice(0, 2).map((e) => SITIO[e]).filter(Boolean)) + (terraza ? ' y con terraza' : '') : terraza ? 'con terraza' : '';
  const calidad = color === 'Verde intenso' || color === 'Verde vivo' ? 'Verde intenso, se nota que es buen matcha'
    : /amarillento/i.test(color) ? 'Un poco amarillento, matcha normalito'
    : /clarito|suave|pastel/i.test(color) ? 'Lleva bastante leche, el matcha se nota poco' : '';

  return {
    info: { bebida, comida, sitio, calidad },
    frases,
    ganchos: [...new Set(ganchos)],
  };
}

/** Rellena los textos con la sugerencia, sin tocar los que has cambiado tú. */
export function aplicarSugerencia(p: Project, s: { info: Partial<Info>; frases?: Partial<Record<SectionId, string>>; ganchos?: string[] }, forzar = false) {
  p.auto ??= {};
  for (const [k, v] of Object.entries(s.info) as [keyof Info, string][]) {
    if (typeof v !== 'string' || !v) continue;
    const actual = p.info[k];
    if (forzar || !actual || actual === p.auto[k]) {
      (p.info as any)[k] = v;
      p.auto[k] = v;
    }
  }
  if (s.frases) p.frases = { ...p.frases, ...Object.fromEntries(Object.entries(s.frases).filter(([, v]) => v)) };
  if (s.ganchos?.length) p.ganchos = [...new Set([...s.ganchos, ...(p.ganchos ?? [])])].slice(0, 8);
}
