// Guion de voz en off y sincronización de la voz con las secciones del vídeo.
import type { Info, Project, SectionId, Word } from '../types';
import { ajustes } from './ajustes';

export const ORDEN_VOZ: SectionId[] = ['gancho', 'lugar', 'ambiente', 'preparacion', 'sorbo', 'ficha', 'comida', 'veredicto'];

export function guionPorDefecto(i: Info, frases: Partial<Record<SectionId, string>> = {}): Partial<Record<SectionId, string>> {
  const nota = i.nota ? i.nota.replace('/10', ' sobre diez').replace(',', ' coma ') : '';
  return {
    gancho: i.gancho || `¿Merece la pena ${i.lugar}?`,
    lugar: `Hoy vengo a ${i.lugar || 'esta cafetería'}${i.zona ? `, en ${i.zona}` : ''}.`,
    ambiente: frases.ambiente || (i.destacado ? i.destacado.split(/(?<=[.!?])\s/)[0] : 'Mirad qué sitio.'),
    preparacion: frases.preparacion || 'Y mirad cómo lo preparan.',
    sorbo: `Me pedí ${i.bebida ? 'un ' + minus(i.bebida) : 'el matcha'}${i.precio ? `, ${i.precio.replace(/\s*€/, ' euros')}` : ''}.`,
    comida: frases.comida || (i.comida ? `Y para acompañar, ${i.comida.charAt(0).toLowerCase() + i.comida.slice(1)}.` : ''),
    ficha: [i.color && `De color, ${i.color.toLowerCase()}.`, i.textura && `De textura, ${i.textura.toLowerCase()}.`, i.sabor && `Y de sabor, ${i.sabor.toLowerCase()}.`].filter(Boolean).join(' '),
    veredicto: nota ? `Mi nota: un ${nota}.` : '',
  };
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
export function duracionesDesdeVoz(p: Project, inicios: Partial<Record<SectionId, number>>, finVoz: number) {
  const presentes = ORDEN_VOZ.filter((s) => p.segments.some((x) => x.section === s));
  const t: number[] = [];
  presentes.forEach((s, k) => {
    let v = k === 0 ? 0 : inicios[s];
    if (v === undefined) v = NaN;
    t.push(v);
  });
  // rellenar huecos interpolando
  for (let k = 1; k < t.length; k++) if (!(t[k] > t[k - 1])) {
    const sig = t.slice(k + 1).find((x) => x > t[k - 1]);
    t[k] = sig !== undefined ? (t[k - 1] + sig) / 2 : t[k - 1] + 1.6;
  }
  const corte = t.map((x, k) => (k === 0 ? 0 : Math.max(t[k - 1] + 0.9, x - 0.12)));
  const fin = Math.max(finVoz + 0.6, corte[corte.length - 1] + 2.5);
  const durs: Partial<Record<SectionId, number>> = {};
  presentes.forEach((s, k) => { durs[s] = (corte[k + 1] ?? fin) - corte[k]; });
  return durs;
}

export type Red = 'tiktok' | 'instagram';

/** Hashtags por defecto: tus fijos + ciudad + cafetería. TikTok funciona como buscador; Instagram admite pocos. */
export function hashtags(i: Info, red: Red): string {
  const a = ajustes();
  const c = norm(a.ciudad);
  const fijos = (red === 'tiktok' ? a.hashtagsTikTok : a.hashtagsInsta).split(/\s+/).filter(Boolean);
  const extra = [
    `#matcha${c}`, `#cafeterias${c}`, i.lugar && '#' + norm(i.lugar), red === 'tiktok' && `#planes${c}`,
    red === 'tiktok' && (i.comida ? '#brunch' + c : '#matchatok'),
  ].filter(Boolean) as string[];
  const todos = [...new Set([...fijos, ...extra])];
  return todos.slice(0, red === 'instagram' ? 5 : 8).join(' ');
}

export function textoPublicacion(i: Info, red: Red = 'tiktok') {
  const ciudad = ajustes().ciudad;
  const sitio = i.lugar || 'esta cafetería';
  const bebida = i.bebida ? minus(i.bebida) : 'matcha';
  const donde = i.zona ? `${i.zona}, ${ciudad}` : ciudad;
  const titulo = `${i.lugar ? i.lugar.toUpperCase() : 'MATCHA'} 🍵${i.nota ? ` · ${i.nota}` : ''}`;
  // un párrafo contado como lo dirías tú, con todo lo que la gente busca: dónde, qué, cuánto y qué tal
  const frases = [
    `Hoy os traigo ${i.lugar ? sitio : 'una cafetería'} en ${donde}, y me pedí ${/^(un|una|el|la)\s/i.test(bebida) ? bebida : 'un ' + bebida}${i.precio ? ` (${i.precio})` : ''}.`,
    i.destacado,
    i.comida && `Para acompañar, ${minus(i.comida)}.`,
  ].filter(Boolean).map((x) => x!.trim().replace(/([^.!?…])$/, '$1.'));
  const ficha = [
    i.color && `🎨 Color: ${minus(i.color)}${i.notaColor ? ` ${'🍃'.repeat(i.notaColor)}` : ''}`,
    i.textura && `🥛 Textura: ${minus(i.textura)}${i.notaTextura ? ` ${'🍃'.repeat(i.notaTextura)}` : ''}`,
    i.sabor && `👅 Sabor: ${minus(i.sabor)}${i.notaSabor ? ` ${'🍃'.repeat(i.notaSabor)}` : ''}`,
  ].filter(Boolean);
  const datos = [
    `📍 ${i.lugar || 'Cafetería'}${i.zona ? ` · ${i.zona}` : ''} (${ciudad})`,
    i.precio && `💸 ${i.bebida || 'Matcha'}: ${i.precio}`,
    i.nota && `⭐ Mi nota: ${i.nota}`,
  ].filter(Boolean);
  const cta = red === 'tiktok' ? '📌 Guárdalo para tu próximo plan matcha.' : '📌 Guárdalo para tu próximo plan y compártelo con quien irías.';
  return [
    titulo,
    frases.join(' '),
    ficha.join('\n'),
    datos.join('\n'),
    [i.serie && `${i.serie}.`, cta].filter(Boolean).join(' '),
    hashtags(i, red),
  ].filter(Boolean).join('\n\n');
}

/** Primera letra en minúscula (salvo siglas o nombres como "Strawberry"). */
function minus(t: string) {
  return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(t) && !/^(Strawberry|Matcha tonic)/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}
