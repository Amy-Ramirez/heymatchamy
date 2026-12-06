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
const TEXTURA: Record<string, [string, string]> = { // [helado, caliente]
  latte: ['Ligera y sedosa', 'Cremosa, con microespuma'],
  solo: ['Con espumita fina', 'Con espumita fina'],
  fresa: ['Cremosa, con la fresa en el fondo', 'Cremosa'],
  crema: ['Muy cremosa por la espuma de arriba', 'Muy cremosa'],
  frappe: ['Granizada y espesa', 'Granizada y espesa'],
  tonica: ['Ligera y con burbujas', 'Ligera y con burbujas'],
  coco: ['Cremosa y suave', 'Cremosa y suave'],
};
const SABOR: Record<string, string> = {
  latte: 'Suave y equilibrado', solo: 'Intenso y umami, un pelín amargo', fresa: 'Dulce y afrutado',
  crema: 'Dulce y cremoso', frappe: 'Dulce, casi de postre', tonica: 'Refrescante y cítrico', coco: 'Suave, con toque de coco',
};
const SABOR_FRASE: Record<string, string> = {
  latte: 'está muy equilibrado: se nota el matcha sin que amargue',
  solo: 'sabe a matcha de verdad, intenso y con ese punto umami',
  fresa: 'mezcla genial el dulzor de la fresa con el matcha',
  crema: 'es súper cremoso, casi como un postre',
  frappe: 'es fresquito y dulce, ideal para el calor',
  tonica: 'es refrescante y diferente, con burbujas y un toque cítrico',
  coco: 'es suave y el coco le queda muy bien',
};
const COMIDA: Record<string, string> = {
  croissant: 'un croissant', tarta: 'una tarta', galleta: 'una cookie', tostada: 'una tostada', tortitas: 'unas tortitas',
  japones: 'dulces japoneses', bowl: 'un bowl', bollo: 'un bollo dulce', sandwich: 'un sándwich',
};
const LOCAL: Record<string, string> = {
  minimalista: 'El local es minimalista y súper cuidado',
  plantas: 'El local está lleno de plantas',
  japones: 'Tiene un rollo japonés muy auténtico',
  acogedor: 'El sitio es pequeñito y muy acogedor',
  industrial: 'Tiene un estilo industrial muy chulo',
  luminoso: 'Es muy luminoso, con mucha luz natural',
  galeria: 'Es a la vez una galería de arte',
  rosa: 'Todo es en tonos pastel, muy cuqui',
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

  // ---- ficha
  const color = colorDe(p, tipo, r, w);
  const textura = tipo ? TEXTURA[tipo][helado ? 0 : 1] : '';
  const sabor = tipo ? SABOR[tipo] : '';

  // ---- comida
  const comidas = hay('comida', 0.6) ? top(r.comida).filter(([, v], k) => k === 0 ? v > 0.2 : v > 0.3).slice(0, 2).map(([o]) => COMIDA[o]) : [];
  const comida = comidas.length ? mayus(unir(comidas)) : '';

  // ---- local y preparación
  const estilos = hay('local', 0.6) ? top(r.local).filter(([, v], k) => k === 0 ? v > 0.2 : v > 0.3).slice(0, 2).map(([o]) => o) : [];
  const terraza = hay('fuera', 0.5) && (r.fuera?.terraza ?? 0) > 0.55;
  const prep = hay('prep', 0.5) ? top(r.prep).filter(([o, v]) => v > 0.3 && o !== 'maquina').map(([o]) => o) : [];

  const frasesDest: string[] = [];
  if (prep.includes('batidor')) frasesDest.push('Lo baten a mano con el batidor de bambú, delante de ti.');
  else if (prep.includes('bascula')) frasesDest.push('Pesan el matcha al gramo, con mucha precisión.');
  else if (prep.includes('vertido')) frasesDest.push('El vertido del matcha sobre la leche es hipnótico.');
  if (estilos[0]) frasesDest.push(LOCAL[estilos[0]] + (terraza ? ', y además tiene terraza.' : '.'));
  else if (terraza) frasesDest.push('Tiene una terraza muy agradable.');
  if (arte) frasesDest.push('Te lo sirven con latte art.');
  else if ((r.vaso?.ceramica ?? 0) > 0.55 && hay('vaso')) frasesDest.push('Lo sirven en una taza de cerámica preciosa.');
  else if (helado && (r.vaso?.cristal ?? 0) > 0.55 && hay('vaso')) frasesDest.push('En vaso de cristal, se ven las capas perfectas.');
  if (estilos[1]) frasesDest.push(LOCAL[estilos[1]].replace(/^El local es|^El sitio es|^Es /, (m) => m === 'Es ' ? 'También es ' : 'Además es') + '.');
  if (tipo) frasesDest.push(`El ${(bebida || 'matcha').toLowerCase()} ${SABOR_FRASE[tipo]}.`);
  if (comida) frasesDest.push(`Lo acompañé con ${comidas.join(' y ')}.`);
  if (estilos.some((e) => ['acogedor', 'luminoso', 'plantas', 'minimalista'].includes(e))) frasesDest.push('Perfecto para ir con calma, a charlar o a trabajar un rato.');
  const destacado = frasesDest.slice(0, 5).join(' ');

  // ---- frases del guion (voz en off)
  const frases: Partial<Record<SectionId, string>> = {};
  if (estilos[0]) frases.ambiente = LOCAL[estilos[0]] + (terraza ? ', y con terraza.' : '.');
  else if (terraza) frases.ambiente = 'Y tiene terraza.';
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

  return {
    info: { bebida, color, textura, sabor, comida, destacado, gancho: ganchos[0] },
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
