// El formato de la serie, copiado de tu vídeo del Día 1 (tiempos en segundos).
import type { Project } from '../types';
import { ajustes } from './ajustes';

/** Lo que dura la intro (tu matcha de cerca con «21 días probando / Matchas / Día N»). */
export const INTRO_DUR = 2.65;

/** Cuándo se escribe cada línea de la intro (desde el principio del vídeo). */
export const INTRO = {
  l1: [0.22, 0.72] as const,   // «21 días probando», letra a letra, a máquina
  l2: [0.9, 1.05] as const,    // «Matchas», en amarillo, cayendo letra a letra
  dia: 1.72,                   // «Día N» aparece de golpe
  ding: 2.15,                  // campanita de la máquina de escribir
};

/** Clics de la máquina de escribir en la intro (si no tienes tu audio guardado se generan con estos tiempos). */
export const CLICS_INTRO = [0.24, 0.35, 0.39, 0.47, 0.54, 0.68, 0.92, 0.98];

/** Instante en que aparece cada letra del nombre y de la dirección (desde que sale el plano de la fachada). */
export function tiemposLugar(nombre: string, dir: string) {
  const n = [...nombre].map((_, i) => 0.08 + i * 0.03);
  const ini = (n[n.length - 1] ?? 0.08) + 0.15;
  const d = [...dir].map((_, i) => ini + i * 0.045);
  return { nombre: n, dir: d, fin: (d[d.length - 1] ?? ini) + 0.05 };
}

/** Número de día de la serie («21 días probando matchas · Día 4» → 4). */
export function diaDe(p: Project): number {
  if (p.info.dia) return p.info.dia;
  const m = /d[ií]a\s*(\d+)/i.exec(p.info.serie || '');
  return m ? +m[1] : 1;
}

/** Ciudad del vídeo (la de Ajustes si no dices otra). */
export function ciudadDe(p: Project): string {
  return (p.info.ciudad || ajustes().ciudad || 'Madrid').trim();
}
const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** ¿Es otra ciudad, distinta a la tuya de siempre? */
export function fueraDeCasa(p: Project) { return norm(ciudadDe(p)) !== norm(ajustes().ciudad || 'Madrid'); }

const BANDERAS: [RegExp, string][] = [
  [/londres|london|manchester|edimburgo|edinburgh|liverpool|oxford|cambridge|brighton|bristol|reino unido|uk|inglaterra/, '🇬🇧'],
  [/paris|lyon|niza|marsella|burdeos|francia/, '🇫🇷'], [/roma|milan|florencia|venecia|napoles|italia/, '🇮🇹'],
  [/lisboa|oporto|porto|portugal/, '🇵🇹'], [/berlin|munich|hamburgo|alemania/, '🇩🇪'], [/amsterdam|holanda|paises bajos/, '🇳🇱'],
  [/copenhague|dinamarca/, '🇩🇰'], [/estocolmo|suecia/, '🇸🇪'], [/viena|austria/, '🇦🇹'], [/bruselas|belgica/, '🇧🇪'],
  [/dublin|irlanda/, '🇮🇪'], [/zurich|ginebra|suiza/, '🇨🇭'], [/praga|chequia/, '🇨🇿'], [/tokio|kioto|osaka|japon/, '🇯🇵'],
  [/seul|corea/, '🇰🇷'], [/nueva york|new york|los angeles|miami|chicago|san francisco|estados unidos|eeuu/, '🇺🇸'],
  [/mexico|cdmx/, '🇲🇽'], [/buenos aires|argentina/, '🇦🇷'], [/bogota|medellin|colombia/, '🇨🇴'], [/santiago de chile|chile/, '🇨🇱'],
];
/** Bandera de la ciudad (vacío si es de España o no la conozco). */
export function bandera(ciudad: string) { const c = norm(ciudad); return BANDERAS.find(([r]) => r.test(c))?.[1] ?? ''; }

/** En libras si el vídeo es en Reino Unido. */
export function enLibras(ciudad?: string) { return bandera(ciudad || '') === '🇬🇧'; }

/** Precio con su moneda: «3,8» → «3,80 €» (o «£3.80» en Londres). */
export function conMoneda(precio: string, ciudad?: string) {
  const t = precio.trim();
  if (!t) return '';
  if (!enLibras(ciudad)) return conEuro(t);
  if (/£|libra/i.test(t)) return t;
  return /^\d+([.,]\d{1,2})?$/.test(t) ? '£' + (+t.replace(',', '.')).toFixed(2) : t;
}

/** «3,8» → «3,80 €». */
export function conEuro(precio: string) {
  const t = precio.trim();
  if (!t) return '';
  if (/€|eur/i.test(t)) return t.replace(/\s*€/, ' €');
  return /^\d+([.,]\d{1,2})?$/.test(t) ? t.replace('.', ',').replace(/^(\d+),(\d)$/, '$1,$20') + ' €' : t;
}

/** Precio en número (para el ranking y las frases del guion). */
export function precioNum(precio: string) {
  const m = /(\d+(?:[.,]\d+)?)/.exec(precio || '');
  return m ? parseFloat(m[1].replace(',', '.')) : NaN;
}

export function notaNum(nota: string) {
  const m = /(\d+(?:[.,]\d+)?)/.exec(nota || '');
  return m ? parseFloat(m[1].replace(',', '.')) : NaN;
}
