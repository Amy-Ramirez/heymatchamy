// La app aprende de los vídeos que das por terminados (todo se queda en este móvil):
// dónde pones cada texto, su tamaño y color, lo que sueles quitar, tu música, tus frases
// y cómo cambias el guion. Así cada vídeo nuevo sale más parecido a como lo dejas tú.
import type { Info, Musica, Project, Rotulo, SectionId, TipoRotulo } from '../types';
import { rangos } from './autoedit';
import { ciudadDe, conEuro, conMoneda } from './serie';

type Opinion = 'bueno' | 'calidad' | 'sitio' | 'consejo';
type Estilo = { pos?: [number, number]; escala?: number; color?: string };

interface Terminado {
  fecha: number;
  dia: number;
  ofrecidos: TipoRotulo[];  // textos que puso la app
  quitados: TipoRotulo[];   // de esos, los que quitaste
  estilo: Partial<Record<TipoRotulo, Estilo>>;
  ofrecidas: SectionId[];   // partes que montó la app
  secQuitadas: SectionId[]; // de esas, las que quitaste
  musica?: Pick<Musica, 'on' | 'estilo' | 'vol'>;
  subsOn: boolean;
  frases: Partial<Record<Opinion, string>>;
  guion: Partial<Record<SectionId, string>>; // cómo reescribiste el guion (con huecos: {lugar}, {bebida}…)
  dicho: Partial<Record<SectionId, string>>; // lo que dijiste de verdad al grabar
}

const CLAVE = 'aprendido';
export function terminados(): Terminado[] {
  try { return JSON.parse(localStorage.getItem(CLAVE) || '[]'); } catch { return []; }
}
export function olvidar() { localStorage.removeItem(CLAVE); }

const minus = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const sinPunto = (s: string) => s.trim().replace(/[.!]+$/, '');
const notaVoz = (n: string) => n.replace('/10', ' sobre diez').replace(',', ' coma ');

/** Huecos que se rellenan con los datos de cada vídeo (de más largo a más corto para no pisarse). */
function huecos(i: Info, ciudad: string): [string, string][] {
  const h: [string, string][] = [
    ['lugar', i.lugar], ['zona', i.zona], ['bebida', minus(i.bebida)], ['comida', minus(i.comida ?? '')],
    ['sitio', sinPunto(minus(i.sitio ?? ''))], ['bueno', sinPunto(minus(i.bueno ?? ''))],
    ['calidad', sinPunto(i.calidad ?? '')], ['consejo', sinPunto(minus(i.consejo ?? ''))],
    ['nota', i.nota ? notaVoz(i.nota) : ''], ['nota', i.nota], ['precio', i.precio ? conEuro(i.precio) : ''],
    ['precio', i.precio ? conMoneda(i.precio, ciudad) : ''], ['ciudad', ciudad],
  ];
  return h.filter(([, v]) => v && v.trim().length > 1).sort((a, b) => b[1].length - a[1].length);
}
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** «Hoy hemos venido a Jade, …» → «Hoy hemos venido a {lugar}, …» */
function aPlantilla(txt: string, i: Info, ciudad: string) {
  let t = ' ' + txt.trim() + ' ';
  for (const [k, v] of huecos(i, ciudad)) t = t.replace(new RegExp(escapar(v.trim()), 'gi'), `{${k}}`);
  return t.trim();
}

/** Rellena una plantilla con los datos del vídeo nuevo (null si le falta algo o queda algún número suelto). */
export function rellenar(pl: string, i: Info, ciudad: string): string | null {
  const v: Record<string, string> = {};
  for (const [k, x] of huecos(i, ciudad).reverse()) v[k] = x;
  if (i.nota) v.nota = notaVoz(i.nota);
  if (i.precio) v.precio = conMoneda(i.precio, ciudad);
  let ok = true;
  const t = pl.replace(/\{(\w+)\}/g, (_, k) => { if (!v[k]) ok = false; return v[k] ?? ''; });
  // si la plantilla tiene algún número suelto, era de otro vídeo (un precio o una nota que no reconocí): no vale
  if (!ok || /\d/.test(pl)) return null;
  return t;
}

/**
 * Da por bueno el vídeo y apunta lo que has hecho. defRot / defGuion: lo que la app habría puesto sola
 * (para saber qué has cambiado tú). Devuelve, en palabras, lo que ha aprendido.
 */
export function aprenderDe(p: Project, defRot: Rotulo[], defGuion: Partial<Record<SectionId, string>>): string[] {
  const ciudad = ciudadDe(p);
  const rs = p.rotulos ?? defRot;
  const ofrecidos = [...new Set(defRot.map((r) => r.tipo))];
  const tipos = new Set(rs.map((r) => r.tipo));
  const quitados = ofrecidos.filter((t) => !tipos.has(t) && t !== 'gancho');
  const estilo: Terminado['estilo'] = {};
  for (const r of rs) if (r.tipo !== 'libre') estilo[r.tipo] = { pos: r.pos, escala: r.escala, color: r.color };
  const hay = new Set(p.segments.map((s) => s.section));
  const ofrecidas = p.seccionesMontaje ?? [];
  const secQuitadas = ofrecidas.filter((s) => !hay.has(s) && s !== 'gancho' && s !== 'veredicto');
  const frases: Terminado['frases'] = {};
  for (const k of ['bueno', 'calidad', 'sitio', 'consejo'] as Opinion[]) if (p.info[k]?.trim()) frases[k] = p.info[k]!.trim();
  // el guion que reescribiste (solo las partes que cambiaste)
  const guion: Terminado['guion'] = {};
  for (const [s, txt] of Object.entries(p.guion) as [SectionId, string][]) {
    if (!txt?.trim() || txt.trim() === (defGuion[s] ?? '').trim()) continue;
    guion[s] = aPlantilla(txt, p.info, ciudad);
  }
  // lo que dijiste de verdad en cada parte
  const dicho: Terminado['dicho'] = {};
  const r = rangos(p.segments);
  // solo las partes con tu voz de verdad (las demás llevan el guion en subtítulos)
  const conVoz = new Set((p.vozMapa ?? []).filter((t) => t.src !== 'nada').map((t) => t.sec));
  if (p.palabras.length && conVoz.size) {
    for (const [s, ra] of Object.entries(r) as [SectionId, [number, number]][]) {
      if (!conVoz.has(s)) continue;
      const ws = p.palabras.filter((w) => w.a >= ra[0] - 0.05 && w.a < ra[1]).map((w) => w.w);
      if (ws.length >= 3 && ws.length <= 45) dicho[s] = aPlantilla(ws.join(' '), p.info, ciudad);
    }
  }
  const nuevo: Terminado = {
    fecha: Date.now(), dia: p.info.dia ?? 0, ofrecidos, quitados, estilo, ofrecidas, secQuitadas,
    musica: p.musica && { on: p.musica.on, estilo: p.musica.estilo, vol: p.musica.vol }, subsOn: p.subsOn, frases, guion, dicho,
  };
  const lista = [nuevo, ...terminados().filter((x) => !(x.dia && x.dia === nuevo.dia))].slice(0, 12);
  localStorage.setItem(CLAVE, JSON.stringify(lista));

  const out: string[] = [];
  const movidos = Object.entries(estilo).filter(([, e]) => e?.pos || (e?.escala ?? 1) !== 1 || e?.color).length;
  if (movidos) out.push(`dónde pones ${movidos === 1 ? 'un texto' : `${movidos} textos`}, su tamaño y color`);
  if (quitados.length) out.push('los textos que quitas');
  if (secQuitadas.length) out.push('las partes del vídeo que quitas');
  if (Object.keys(guion).length) out.push(`cómo cambias el guion (${Object.keys(guion).length} ${Object.keys(guion).length === 1 ? 'parte' : 'partes'})`);
  if (Object.keys(dicho).length) out.push('lo que dices al grabar (te lo propondrá como frases)');
  if (p.musica) out.push('tu música');
  return out;
}

/** Los últimos vídeos terminados en los que salía algo. */
const ultimos = <T,>(f: (t: Terminado) => T | undefined, n = 3) => terminados().map(f).filter((x) => x !== undefined).slice(0, n) as T[];

/** Estilo de cada texto (posición media si lo moviste en 2 de los 3 últimos) y los que sueles quitar. */
export function prefTextos(): { estilo: Partial<Record<TipoRotulo, Estilo>>; quitar: Set<TipoRotulo> } {
  const ts = terminados();
  const estilo: Partial<Record<TipoRotulo, Estilo>> = {};
  const quitar = new Set<TipoRotulo>();
  const tiposVistos = new Set(ts.flatMap((t) => Object.keys(t.estilo) as TipoRotulo[]));
  for (const tipo of tiposVistos) {
    const es = ultimos((t) => t.estilo[tipo]);
    const conPos = es.filter((e) => e.pos);
    const e: Estilo = {};
    if (conPos.length >= 2 || (conPos.length === 1 && es.length === 1)) e.pos = [0, 1].map((k) => Math.round(conPos.reduce((s, x) => s + x.pos![k], 0) / conPos.length)) as [number, number];
    const conEsc = es.filter((x) => (x.escala ?? 1) !== 1);
    if (conEsc.length >= 2 || (conEsc.length === 1 && es.length === 1)) e.escala = +(conEsc.reduce((s, x) => s + x.escala!, 0) / conEsc.length).toFixed(2);
    if (es[0]?.color) e.color = es[0].color;
    if (Object.keys(e).length) estilo[tipo] = e;
  }
  const ofrecidos = new Set(ts.flatMap((t) => t.ofrecidos));
  for (const tipo of ofrecidos) {
    const q = ultimos((t) => (t.ofrecidos.includes(tipo) ? t.quitados.includes(tipo) : undefined));
    if (q.filter(Boolean).length >= 2) quitar.add(tipo);
  }
  return { estilo, quitar };
}

/** Partes del vídeo que sueles quitar (en 2 de los 3 últimos). */
export function prefSecciones(): Set<SectionId> {
  const out = new Set<SectionId>();
  const ts = terminados();
  for (const s of new Set(ts.flatMap((t) => t.ofrecidas))) {
    const q = ultimos((t) => (t.ofrecidas.includes(s) ? t.secQuitadas.includes(s) : undefined));
    if (q.filter(Boolean).length >= 2) out.add(s);
  }
  return out;
}

export function prefMusica() { return terminados()[0]?.musica; }
export function prefSubs() { return terminados()[0]?.subsOn; }

/** Tus frases de otros vídeos (para tocarlas en vez de escribir). */
export function frasesTuyas(k: Opinion): string[] {
  return [...new Set(terminados().map((t) => t.frases[k]).filter(Boolean) as string[])].slice(0, 4);
}

/** Tu forma de decir esa parte del guion (la última vez que la cambiaste), con los datos del vídeo nuevo. */
export function guionAprendido(s: SectionId, i: Info, ciudad: string): string | null {
  for (const t of terminados()) {
    const pl = t.guion[s];
    if (!pl) continue;
    return rellenar(pl, i, ciudad);
  }
  return null;
}

/** Lo que dijiste en esa parte en otros vídeos (frases para elegir). */
export function dichoAntes(s: SectionId, i: Info, ciudad: string): { dia: number; txt: string }[] {
  const out: { dia: number; txt: string }[] = [];
  for (const t of terminados()) {
    const pl = t.dicho[s];
    const txt = pl && rellenar(pl, i, ciudad);
    if (txt && !out.some((x) => x.txt === txt)) out.push({ dia: t.dia, txt });
  }
  return out.slice(0, 3);
}

/** Resumen para Ajustes. */
export function resumenAprendido(): string[] {
  const ts = terminados();
  if (!ts.length) return [];
  const { estilo, quitar } = prefTextos();
  const out = [`${ts.length} ${ts.length === 1 ? 'vídeo terminado' : 'vídeos terminados'}`];
  if (Object.keys(estilo).length) out.push(`Posición, tamaño o color de ${Object.keys(estilo).length} tipos de texto`);
  if (quitar.size) out.push(`No pone: ${[...quitar].join(', ')}`);
  const sq = prefSecciones();
  if (sq.size) out.push(`No monta: ${[...sq].join(', ')}`);
  const g = new Set(ts.flatMap((t) => Object.keys(t.guion)));
  if (g.size) out.push(`Tu forma de escribir el guion en ${g.size} ${g.size === 1 ? 'parte' : 'partes'}`);
  if (ts[0].musica) out.push(`Tu música: ${ts[0].musica.on ? ts[0].musica.estilo : 'sin música'}`);
  return out;
}
