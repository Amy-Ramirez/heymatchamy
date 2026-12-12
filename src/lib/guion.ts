// Guion de voz en off y sincronización de la voz con las secciones del vídeo.
import type { Info, Project, SectionId, Word } from '../types';
import { ajustes } from './ajustes';
import { conMoneda, enLibras, precioNum } from './serie';
import { guionAprendido } from './aprender';

/** Partes que lees con tu voz, en el orden del vídeo (la intro no: esa es siempre tu audio del Día 1). */
export const ORDEN_VOZ: SectionId[] = ['lugar', 'carta', 'sorbo', 'ficha', 'comida', 'veredicto', 'ambiente', 'preparacion'];

const conArt = (b: string) => (/^(un|una|el|la|unos|unas)\s/i.test(b) ? b : 'un ' + b);
const frase = (t: string) => { const x = t.trim(); return x ? x.charAt(0).toUpperCase() + x.slice(1).replace(/([^.!?…])$/, '$1.') : ''; };
/** «muy pequeño y acogedor» va con «un sitio»; «bastante mona e íntima», con «una cafetería». */
const NO_GENERO = /^(muy|poco|bastante|como|todo|demasiado|algo|mejor|peor|menor|mayor|por|color|sabor|interior|exterior|centro|barrio|ambiente|precio|ruido|trabajo|rato|o)$/i;
const masculino = (t: string) => t.split(/[\s,]+/).some((w) => /^[a-záéíóúñ]+(?:o|os|or|ores)$/i.test(w) && !NO_GENERO.test(w));

const ciudadInfo = (i: Info) => (i.ciudad || ajustes().ciudad || 'Madrid').trim();

/** Lo que dices del precio, como en tu Día 1 («Así de feliz estaba por haber pagado menos de 5 euros…»). */
function sobrePrecio(i: Info) {
  const precio = i.precio, n = precioNum(precio), c = ciudadInfo(i);
  if (!precio || isNaN(n)) return '';
  const pr = conMoneda(precio, c);
  if (enLibras(c)) {
    if (n < 4.5) return `Y ${pr}, que para ser ${c} es casi un regalo.`;
    if (n < 6) return `${pr}, lo normal aquí en ${c}.`;
    return `Eso sí, ${pr}… mi cartera todavía se está recuperando.`;
  }
  if (n < 5) return `Y ${pr}. Así de feliz estaba por haber pagado menos de 5 euros por un matcha en ${c}.`;
  if (n < 6.5) return `${pr}, que para ${c} no está nada mal.`;
  return `Eso sí, ${pr}… mi cartera todavía se está recuperando.`;
}

/**
 * Guion de la voz en off con tu forma de hablar (sacada de tu Día 1):
 * «Hoy hemos venido a…, una cafetería… Yo me pedí… Esa soy yo disfrutando del matcha, que me pareció…»
 */
export function guionPorDefecto(i: Info, _frases: Partial<Record<SectionId, string>> = {}, aprender = true): Partial<Record<SectionId, string>> {
  const nota = i.nota ? i.nota.replace('/10', ' sobre diez').replace(',', ' coma ') : '';
  const g: Partial<Record<SectionId, string>> = {
    lugar: `Hoy hemos venido a ${i.lugar || 'esta cafetería'}${i.sitio ? `, ${masculino(i.sitio) ? 'un sitio' : 'una cafetería'} ${minus(i.sitio)}` : ''}.`,
    carta: `Yo me pedí ${conArt(minus(i.bebida || 'matcha latte'))}${i.comida ? ` y para compartir ${minus(i.comida)}` : ''}.`,
    sorbo: `Esa soy yo disfrutando del matcha, que me pareció que estaba ${i.bueno ? minus(i.bueno).replace(/[.!]$/, '') : 'bastante bueno'}.`,
    ficha: i.calidad ? frase(i.calidad) : '',
    comida: '',
    veredicto: [sobrePrecio(i), nota && `Mi nota: un ${nota}.`].filter(Boolean).join(' '),
    ambiente: i.consejo ? `Mi consejo: ${minus(i.consejo).replace(/[.!]$/, '')}.` : '',
    preparacion: 'Nos vemos en el siguiente.',
  };
  // si en tus vídeos terminados reescribiste alguna parte, se usa tu versión (con los datos de este vídeo)
  if (aprender) for (const s of ORDEN_VOZ) { const t = guionAprendido(s, i, ciudadInfo(i)); if (t) g[s] = t; }
  return g;
}

/** Ideas de gancho a partir de los datos y de lo que se ve en los vídeos (máx. 7 palabras). */
export function ideasGancho(i: Info, deVideos: string[] = []): string[] {
  const b = i.bebida || 'matcha';
  const out = [
    ...deVideos,
    i.precio && `¿${i.precio} por un ${b.toLowerCase()}?`,
    i.lugar && `${i.lugar}: ¿merece la pena?`,
    `El ${b.toLowerCase()} que no sabías que necesitabas`,
    i.nota && `Le doy un ${i.nota} a este matcha`,
    /pes|gram|precis/i.test(i.destacado) && 'Aquí te pesan el matcha al gramo',
    /arte|galer|cuadro/i.test(i.destacado) && 'Una galería de arte… que sirve matcha',
    /foto|instagram/i.test(i.destacado) && `La cafetería más instagrameable de ${ajustes().ciudad}`,
  ].filter(Boolean) as string[];
  return [...new Set(out)];
}

export function palabras(t: string) {
  return t.split(/\s+/).filter((w) => norm(w));
}

export function norm(w: string) {
  return w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]/g, '');
}

/** Distancia de edición (para palabras cortas). */
function lev(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** ¿Es la misma palabra aunque Whisper la haya escrito un poco mal? ("precisia" ≈ "precision") */
export function parecida(a: string, b: string) {
  if (!a || !b) return false;
  if (a === b) return true;
  const n = Math.max(a.length, b.length);
  if (Math.min(a.length, b.length) < 4) return false;
  return 1 - lev(a, b) / n >= 0.7;
}

/** Alineamiento tipo LCS entre guion y lo dicho. Devuelve pares [iGuion, iDicho]. */
function lcs(a: string[], b: string[]): [number, number][] {
  const n = a.length, m = b.length;
  const ok = Array.from({ length: n }, (_, i) => Uint8Array.from(b, (w) => (parecida(a[i], w) ? 1 : 0)));
  const dp = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = ok[i][j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: [number, number][] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (ok[i][j] && dp[i][j] === dp[i + 1][j + 1] + 1) { out.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}

/**
 * Sincroniza: devuelve el instante en que empieza cada sección y los subtítulos corregidos
 * (con la grafía del guion donde Whisper se equivoca; lo improvisado se respeta).
 */
export function alinear(p: Project, dicho: Word[]) {
  const gw: string[] = [], dueno: SectionId[] = [];
  for (const s of ORDEN_VOZ) for (const w of palabras(p.guion[s] ?? '')) { gw.push(w); dueno.push(s); }
  const pares = lcs(gw.map(norm), dicho.map((w) => norm(w.w)));
  const tG = new Map<number, number>();
  const subs: Word[] = [];
  let pg = 0, pd = 0;
  const bloque = (g1: number, d1: number) => {
    const ng = g1 - pg, nd = d1 - pd;
    if (nd > 0 && ng > 0 && nd / ng >= 0.5 && nd / ng <= 2) {
      const a = dicho[pd].a, b = dicho[d1 - 1].b;
      for (let k = 0; k < ng; k++) {
        const t0 = a + (b - a) * k / ng;
        tG.set(pg + k, t0);
        subs.push({ w: gw[pg + k], a: t0, b: a + (b - a) * (k + 1) / ng - 0.02 });
      }
    } else {
      if (nd > 0 && ng > 0) tG.set(pg, dicho[pd].a);
      subs.push(...dicho.slice(pd, d1));
    }
  };
  for (const [g, d] of pares) {
    bloque(g, d);
    tG.set(g, dicho[d].a);
    subs.push({ w: gw[g], a: dicho[d].a, b: dicho[d].b });
    pg = g + 1; pd = d + 1;
  }
  bloque(gw.length, dicho.length);

  const inicios: Partial<Record<SectionId, number>> = {};
  for (const s of ORDEN_VOZ) {
    const idx = gw.findIndex((_, k) => dueno[k] === s && tG.has(k));
    if (idx >= 0) inicios[s] = tG.get(idx)!;
  }
  subs.sort((x, y) => x.a - y.a);
  return { inicios, subs };
}

/** Duración que debe tener cada sección para que encaje con la voz. */
export function duracionesDesdeVoz(p: Project, inicios: Partial<Record<SectionId, number>>, finVoz: number, base = 0) {
  const presentes = ORDEN_VOZ.filter((s) => p.segments.some((x) => x.section === s));
  const t: number[] = [];
  presentes.forEach((s, k) => {
    let v = k === 0 ? base : inicios[s];
    if (v === undefined) v = NaN;
    t.push(v);
  });
  // rellenar huecos interpolando
  for (let k = 1; k < t.length; k++) if (!(t[k] > t[k - 1])) {
    const sig = t.slice(k + 1).find((x) => x > t[k - 1]);
    t[k] = sig !== undefined ? (t[k - 1] + sig) / 2 : t[k - 1] + 1.6;
  }
  const corte = t.map((x, k) => (k === 0 ? base : Math.max(t[k - 1] + 0.9, x - 0.12)));
  const fin = Math.max(finVoz + 0.6, corte[corte.length - 1] + 2.5);
  const durs: Partial<Record<SectionId, number>> = {};
  presentes.forEach((s, k) => { durs[s] = (corte[k + 1] ?? fin) - corte[k]; });
  return durs;
}

export type Red = 'tiktok' | 'instagram';

/** Hashtags por defecto: tus fijos + ciudad + cafetería. TikTok funciona como buscador; Instagram admite pocos. */
export function hashtags(i: Info, red: Red): string {
  const a = ajustes();
  const c = norm(ciudadInfo(i));
  const fijos = (red === 'tiktok' ? a.hashtagsTikTok : a.hashtagsInsta).split(/\s+/).filter(Boolean);
  const extra = [
    `#matcha${c}`, `#cafeterias${c}`, i.lugar && '#' + norm(i.lugar), red === 'tiktok' && `#planes${c}`,
    red === 'tiktok' && (i.comida ? '#brunch' + c : '#matchatok'),
  ].filter(Boolean) as string[];
  const todos = [...new Set([...fijos, ...extra])];
  return todos.slice(0, red === 'instagram' ? 5 : 8).join(' ');
}

/**
 * Texto de la publicación, corto y como lo escribirías tú: dónde, qué pediste y cuánto costó,
 * qué te pareció, tu nota y tu consejo. Sin listas de emojis ni frases de anuncio.
 */
export function textoPublicacion(i: Info, red: Red = 'tiktok', dia?: number) {
  const a = ajustes();
  const serie = `${a.serie1} ${a.serie2.toLowerCase()}`;
  const cab = `${dia ? `Día ${dia} · ` : ''}${serie} 🍵`;
  const c = ciudadInfo(i);
  const donde = `Hoy: ${i.lugar || 'una cafetería nueva'}${i.zona ? `, en ${i.zona}` : ''} (${c}).`;
  const pedido = [
    `Me pedí ${conArt(minus(i.bebida || 'matcha latte'))}${i.precio ? ` (${conMoneda(i.precio, c)})` : ''}`,
    i.comida && `${i.precioComida ? `y ${minus(i.comida)} (${conMoneda(i.precioComida, c)})` : `y para compartir ${minus(i.comida)}`}`,
  ].filter(Boolean).join(' ') + '.';
  const opinion = [
    i.bueno && frase(`Estaba ${minus(i.bueno).replace(/[.!]$/, '')}`),
    i.calidad && frase(i.calidad),
    i.sitio && frase(`El sitio, ${minus(i.sitio).replace(/[.!]$/, '')}`),
  ].filter(Boolean).join(' ');
  const nota = i.nota ? `Mi nota: ${i.nota}` : '';
  const consejo = i.consejo ? `Consejo: ${minus(i.consejo).replace(/[.!]$/, '')}.` : '';
  return [cab, [donde, pedido].join('\n'), opinion, nota, consejo, hashtags(i, red)].filter(Boolean).join('\n\n');
}

/** Primera letra en minúscula (salvo siglas o nombres como "Strawberry"). */
function minus(t: string) {
  return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(t) && !/^(Strawberry|Matcha tonic)/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}
