// Dibuja un fotograma del vídeo final. Lo usan la vista previa y la exportación (mismo resultado).
import type { Project, Rotulo, SectionId, Segment, Word } from '../types';
import { rangos } from './autoedit';
import { rangoRotulo, rotulosDe } from './rotulos';
import { ajustes } from './ajustes';
import { INTRO, bandera, ciudadDe, conMoneda, diaDe, fueraDeCasa, tiemposLugar } from './serie';

export const W = 1080, H = 1920;
export const ZS = { x0: 120, x1: 900, y0: 250, y1: 1250 }; // zona segura TikTok + Reels
const CX = (ZS.x0 + ZS.x1) / 2;
const VERDE = '#A8E063';
const FUENTE = '-apple-system, "SF Pro Display", "Segoe UI", "Arial Black", Arial, sans-serif';
const f = (px: number, peso = 900) => `${peso} ${px}px ${FUENTE}`;

const tieneFiltro = typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;

type Ctx = CanvasRenderingContext2D;

export function zoomEn(seg: Segment, local: number) {
  const k = seg.dur > 0 ? Math.min(1, local / seg.dur) : 0;
  const e = k * k * (3 - 2 * k); // suavizado
  switch (seg.zoom) {
    case 'in': return 1 + 0.1 * e;
    case 'out': return 1.12 - 0.12 * e;
    case 'golpe': return 1.16;
    case 'paneo': return 1.18;
    default: return 1;
  }
}

/** Dibuja la imagen del clip recortada a 9:16 con zoom y foco. */
export function dibujarPlano(ctx: Ctx, img: CanvasImageSource, iw: number, ih: number, seg: Segment, local: number) {
  const z = zoomEn(seg, local) * seg.crop;
  const escala = Math.max(W / iw, H / ih) * z;
  const dw = iw * escala, dh = ih * escala;
  const c01 = (v: number) => Math.max(0, Math.min(1, v));
  let fx = seg.focus[0], fy = seg.focus[1];
  if (seg.sujeto) {
    // encuadre: la cara o el matcha queda centrado (un poco por encima del centro, donde se mira)
    if (dw > W + 1) fx = c01((seg.sujeto[0] * dw - 0.5 * W) / (dw - W));
    if (dh > H + 1) fy = c01((seg.sujeto[1] * dh - 0.42 * H) / (dh - H));
  }
  if (seg.zoom === 'paneo') {
    // barrido lateral suave (para enseñar el local)
    const k = seg.dur > 0 ? Math.min(1, local / seg.dur) : 0;
    fx = c01(fx - 0.35 + 0.7 * (k * k * (3 - 2 * k)));
  }
  const x = (W - dw) * fx;
  const y = (H - dh) * fy;
  ctx.save();
  if (tieneFiltro) ctx.filter = seg.bw ? 'grayscale(1) contrast(1.15)' : 'saturate(1.12) contrast(1.05)';
  ctx.drawImage(img, x, y, dw, dh);
  ctx.restore();
  if (seg.bw && !tieneFiltro) {
    const d = ctx.getImageData(0, 0, W, H);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      p[i] = p[i + 1] = p[i + 2] = Math.min(255, (l - 128) * 1.15 + 128);
    }
    ctx.putImageData(d, 0, 0);
  }
}

// ------------------------------------------------------------------ utilidades de texto
function lineas(ctx: Ctx, txt: string, maxw: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of txt.split(/\s+/)) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= maxw || !cur) cur = t;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out;
}

// ------------------------------------------------------------------ dónde ha quedado cada texto
// (para poder tocarlo en el vídeo y moverlo): se apunta el recuadro de cada tarjeta, en píxeles del canvas.
export interface Recuadro { x0: number; y0: number; x1: number; y1: number }
const recuadros = new WeakMap<Ctx, Map<string, Recuadro>>();
let apuntando: { m: Map<string, Recuadro>; id: string } | null = null;
/** Recuadros de los textos dibujados la última vez en ese canvas (el último, el de encima). */
export function recuadrosDe(ctx: Ctx) { return recuadros.get(ctx) ?? new Map<string, Recuadro>(); }

function apuntar(ctx: Ctx, x0: number, y0: number, x1: number, y1: number) {
  if (!apuntando) return;
  const m = ctx.getTransform();
  const xs: number[] = [], ys: number[] = [];
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { xs.push(m.a * x + m.c * y + m.e); ys.push(m.b * x + m.d * y + m.f); }
  const r = apuntando.m.get(apuntando.id);
  const n = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  apuntando.m.set(apuntando.id, r ? { x0: Math.min(r.x0, n.x0), y0: Math.min(r.y0, n.y0), x1: Math.max(r.x1, n.x1), y1: Math.max(r.y1, n.y1) } : n);
}

// ------------------------------------------------------------------ tarjetas (estilo de la serie)
// Tipografías del iPhone, sin descargar nada:
// la de la intro es redondita e inclinada (como en tu Día 1), la del sitio una Didot fina en cursiva,
// y las notas van «a mano».
const F_SERIE = '"Chalkboard SE", "Comic Sans MS", "Marker Felt", cursive';
const F_ELEG = 'Didot, "Bodoni 72", "Bodoni MT", "Times New Roman", serif';
const F_MANO = '"Noteworthy", "Marker Felt", "Chalkboard SE", cursive';
const AMARILLO = '#F4EE86';
const XC = W / 2;

const c01 = (x: number) => Math.max(0, Math.min(1, x));
const atras = (k: number) => { const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); }; // rebote al aparecer
/** aleatorio fijo (siempre igual para el mismo número): los papelitos no «bailan» entre fotogramas */
const azar = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** ¿Es un color claro? (para elegir el contorno o el texto de encima) */
function claro(color: string) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color.trim());
  if (!m) return true;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.55;
}
const contornoPara = (color: string) => (claro(color) ? 'rgba(20,20,16,.75)' : 'rgba(255,255,255,.9)');
/** Colores para elegir en los textos. */
export const COLORES = ['#FFFFFF', '#F4EE86', '#A8E063', '#F7A8C4', '#FF8A5C', '#7FB3FF', '#26461C', '#1E1E1C'];

/** Inclina el texto (cursiva) alrededor de su línea base. */
function inclinado(ctx: Ctx, y: number, k: number, dibujar: () => void) {
  ctx.save(); ctx.transform(1, 0, -k, 1, k * y, 0); dibujar(); ctx.restore();
}

/** La intro de la serie, igual que en tu Día 1. */
function introSerie(ctx: Ctx, p: Project, t: number, ini: number) {
  const loc = t - ini;
  const a = ajustes();
  const l1 = a.serie1, l2 = a.serie2, l3 = `Día ${diaDe(p)}`;
  ctx.save();
  // tu letra del Día 1 es estrecha y alta: la misma fuente, más grande y comprimida a lo ancho
  ctx.translate(XC, 0); ctx.scale(0.84, 1); ctx.translate(-XC, 0);
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  // --- línea 1: letras a máquina sobre tiras de papel blanco
  const y1 = 958;
  ctx.font = `bold 120px ${F_SERIE}`;
  const ch1 = [...l1];
  const w1 = ctx.measureText(l1).width;
  const x1 = XC - w1 / 2;
  const xs = ch1.map((_, i) => x1 + ctx.measureText(ch1.slice(0, i).join('')).width);
  const tc = (i: number) => INTRO.l1[0] + i * (INTRO.l1[1] - INTRO.l1[0]) / Math.max(1, ch1.length - 1);
  // trozos de papel (2-4 letras cada uno, como cinta rota)
  const trozos: [number, number][] = [];
  for (let i = 0; i < ch1.length;) {
    if (ch1[i] === ' ') { i++; continue; }
    const n = 2 + Math.floor(azar(i) * 3);
    let j = i; while (j < ch1.length && j < i + n && ch1[j] !== ' ') j++;
    trozos.push([i, j]); i = j;
  }
  apuntar(ctx, x1 - 30, y1 - 70, x1 + w1 + 30, 1380);
  trozos.forEach(([i, j], k) => {
    const al = c01((loc - tc(i)) / 0.06);
    if (al <= 0) return;
    const xa = xs[i] - 12 - azar(k + 9) * 6, xb = (j < xs.length ? xs[j] : x1 + w1) + 8 + azar(k + 3) * 8;
    const dy = (azar(k + 5) - 0.5) * 10, alto = 64 + azar(k + 7) * 8;
    ctx.save();
    ctx.globalAlpha = al * 0.96;
    ctx.translate((xa + xb) / 2, y1 + dy); ctx.rotate((azar(k + 11) - 0.5) * 0.035);
    ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#F3F2EC';
    const hw = (xb - xa) / 2;
    ctx.beginPath();
    // bordes de papel rasgado a los lados
    ctx.moveTo(-hw, -alto);
    ctx.lineTo(hw, -alto);
    for (let q = 0; q <= 6; q++) ctx.lineTo(hw + (q % 2 ? 5 : -2), -alto + (2 * alto * q) / 6);
    ctx.lineTo(-hw, alto);
    for (let q = 6; q >= 0; q--) ctx.lineTo(-hw + (q % 2 ? -5 : 2), -alto + (2 * alto * q) / 6);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  });
  inclinado(ctx, y1, 0.17, () => {
    ch1.forEach((c, i) => {
      const al = c01((loc - tc(i)) / 0.08);
      if (al <= 0 || c === ' ') return;
      ctx.globalAlpha = al;
      ctx.fillStyle = '#1E1E1C';
      ctx.fillText(c, xs[i], y1 + 2);
    });
  });
  ctx.globalAlpha = 1;
  // --- línea 2: «Matchas» en amarillo, cayendo letra a letra
  const y2 = 1092;
  ctx.font = `bold 136px ${F_SERIE}`;
  const ch2 = [...l2];
  const w2 = ctx.measureText(l2).width, x2 = XC - w2 / 2;
  inclinado(ctx, y2, 0.17, () => {
    ch2.forEach((c, i) => {
      const t0 = INTRO.l2[0] + i * (INTRO.l2[1] - INTRO.l2[0]) / Math.max(1, ch2.length - 1);
      const k = c01((loc - t0) / 0.12);
      if (k <= 0) return;
      const x = x2 + ctx.measureText(ch2.slice(0, i).join('')).width;
      const y = y2 - 34 * (1 - k) * (1 - k);
      ctx.globalAlpha = k;
      ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(48,44,16,.85)';
      ctx.strokeText(c, x, y);
      ctx.fillStyle = AMARILLO; ctx.fillText(c, x, y);
    });
  });
  // --- línea 3: «Día N», blanco con sombra difuminada
  const k3 = c01((loc - INTRO.dia) / 0.16);
  if (k3 > 0) {
    const y3 = 1322;
    ctx.save();
    ctx.globalAlpha = k3;
    ctx.translate(XC, y3); const sc = 1 + 0.3 * (1 - atras(k3 < 1 ? k3 : 1)) * -1; ctx.scale(sc, sc); ctx.translate(-XC, -y3);
    ctx.font = `bold 116px ${F_SERIE}`; ctx.textAlign = 'center';
    inclinado(ctx, y3, 0.17, () => {
      ctx.shadowColor = 'rgba(0,0,0,.95)'; ctx.shadowBlur = 40;
      ctx.fillStyle = '#fff';
      ctx.fillText(l3, XC, y3); ctx.fillText(l3, XC, y3);
    });
    ctx.restore();
  }
  ctx.restore();
  // grabando fuera (p. ej. «🇬🇧 En Londres»): una etiqueta encima de la intro
  if (fueraDeCasa(p)) etiquetaCiudad(ctx, p, loc - INTRO.dia - 0.15, XC, 735);
}

/** Etiqueta con la bandera y la ciudad, como una pegatina. */
function etiquetaCiudad(ctx: Ctx, p: Project, loc: number, cx: number, cy: number) {
  if (loc < 0) return;
  const e = c01(loc / 0.3);
  const c = ciudadDe(p), b = bandera(c);
  const txt = `En ${c}`;
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(-0.06); const sc = 0.3 + 0.7 * atras(e); ctx.scale(sc, sc);
  ctx.globalAlpha = c01(e * 3);
  ctx.font = `bold 64px ${F_SERIE}`;
  const wt = ctx.measureText(txt).width;
  ctx.font = `60px ${FUENTE}`;
  const wb = b ? ctx.measureText(b).width + 18 : 0;
  const w = wt + wb + 70;
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.roundRect(-w / 2, -56, w, 112, 56); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  let x = -w / 2 + 35;
  if (b) { ctx.fillText(b, x, 4); x += wb; }
  ctx.font = `bold 64px ${F_SERIE}`; ctx.fillStyle = '#26261F'; ctx.fillText(txt, x, 4);
  apuntar(ctx, -w / 2, -56, w / 2, 56);
  ctx.restore();
}

/** El nombre del sitio y su dirección, a máquina con cursor (Didot fina en cursiva, como en el Día 1). */
function tarjetaLugar(ctx: Ctx, p: Project, t: number, ini: number, color = '#fff') {
  const nombre = (p.info.lugar || '').trim().toUpperCase();
  const dir = (p.info.zona || '').trim();
  if (!nombre) return;
  const loc = t - ini;
  const tl = tiemposLugar(nombre, dir);
  ctx.save();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.shadowColor = claro(color) ? 'rgba(0,0,0,.8)' : 'rgba(255,255,255,.7)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 3;
  ctx.fillStyle = color;
  const cursor = (x: number, y: number, px: number) => {
    if (Math.floor(loc * 4) % 2) return;
    ctx.fillRect(x + 6, y - px * 0.42, 3, px * 0.84);
  };
  const linea = (txt: string, ts: number[], y: number, px: number, maxw: number, conPin: boolean) => {
    let tam = px;
    ctx.font = `italic ${tam}px ${F_ELEG}`;
    while (ctx.measureText(txt).width > maxw && tam > 40) { tam -= 4; ctx.font = `italic ${tam}px ${F_ELEG}`; }
    const n = ts.filter((x) => x <= loc).length;
    if (!n) return false;
    const vis = [...txt].slice(0, n).join('');
    const ancho = ctx.measureText(txt).width;
    const x0 = XC - ancho / 2 + (conPin ? 30 : 0);
    apuntar(ctx, x0 - (conPin ? 80 : 20), y - tam * 0.6, x0 + ancho + 20, y + tam * 0.6);
    // contorno fino oscuro: se lee aunque el cartel o la pared sean blancos
    ctx.save(); ctx.shadowColor = 'transparent'; ctx.lineJoin = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = claro(color) ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.6)';
    ctx.strokeText(vis, x0, y); ctx.restore();
    ctx.fillText(vis, x0, y);
    if (conPin) { ctx.font = `${Math.round(tam * 0.8)}px ${FUENTE}`; ctx.fillText('📍', x0 - 76, y); ctx.font = `italic ${tam}px ${F_ELEG}`; }
    const escribiendo = n < ts.length || loc < ts[ts.length - 1] + 0.5;
    return escribiendo ? x0 + ctx.measureText(vis).width : false;
  };
  const xn = linea(nombre, tl.nombre, 1180, 96, 860, false);
  const xd = dir ? linea(dir, tl.dir, 1290, 74, 820, true) : false;
  // el cursor va al final de lo que se está escribiendo
  if (xd !== false && loc >= tl.dir[0]) cursor(xd, 1290, 74);
  else if (xn !== false && (!dir || loc < (tl.dir[0] ?? 0))) cursor(xn, 1180, 96);
  ctx.restore();
}

/** Dónde va cada pegatina (centro y giro): la bebida arriba a la izquierda, la comida debajo a la derecha. */
const SITIO_PEGATINA = [[470, 560, -0.07], [610, 800, 0.05]] as const;

/**
 * Pegatina con lo que pediste y su precio (encima de la carta). k = 0 la bebida, 1 la comida.
 * El precio va en un círculo amarillo pegado a la derecha, sin tapar nunca el nombre.
 */
function tarjetaCarta(ctx: Ctx, p: Project, t: number, ini: number, k: 0 | 1, color = '#FFFFFF') {
  const i = p.info, ciudad = ciudadDe(p);
  const it = k === 0
    ? (i.precio ? { txt: i.bebida || 'Mi matcha', precio: conMoneda(i.precio, ciudad) } : null)
    : (i.comida && i.precioComida ? { txt: i.comida, precio: conMoneda(i.precioComida, ciudad) } : null);
  if (!it) return;
  const lt = t - ini - 0.15 - k * 0.35;
  if (lt < 0) return;
  const e = c01(lt / 0.32);
  const [cx, cy, rot] = SITIO_PEGATINA[k];
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(rot); const sc = 0.2 + 0.8 * atras(e); ctx.scale(sc, sc);
  ctx.globalAlpha = c01(e * 3);
  ctx.textBaseline = 'middle';
  ctx.font = `bold 62px ${F_SERIE}`;
  const r = Math.max(88, ctx.measureText(it.precio).width / 2 + 26);
  ctx.font = `bold 56px ${F_SERIE}`;
  const ls = lineas(ctx, it.txt, 500).slice(0, 2);
  const tw = Math.max(...ls.map((l) => ctx.measureText(l).width));
  const padL = 40, padR = Math.max(50, 0.4 * r + 12);
  const ancho = padL + tw + padR;
  const alto = ls.length * 66 + 56;
  const bx = ancho + 0.6 * r, by = -alto / 2 + 14; // centro del círculo del precio
  ctx.translate(-(bx + r) / 2, 0); // todo el conjunto centrado
  // pegatina (blanca, o del color que elijas)
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(0, -alto / 2, ancho, alto, 28); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = claro(color) ? '#26261F' : '#fff'; ctx.textAlign = 'left';
  ls.forEach((l, q) => ctx.fillText(l, padL, -((ls.length - 1) * 66) / 2 + q * 66 + 2));
  apuntar(ctx, 0, Math.min(-alto / 2, by - r), bx + r, Math.max(alto / 2, by + r));
  // el precio
  ctx.save();
  ctx.translate(bx, by); ctx.rotate(0.12);
  ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;
  ctx.fillStyle = AMARILLO; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.font = `bold 62px ${F_SERIE}`; ctx.textAlign = 'center';
  ctx.fillStyle = '#26261F'; ctx.fillText(it.precio, 0, 2);
  ctx.restore();
  ctx.restore();
}

export const ETIQUETA: Partial<Record<Rotulo['tipo'], string>> = {
  sitio: 'el sitio', bueno: '¿está bueno?', calidad: 'la calidad', consejo: 'mi consejo', comida: 'para picar',
  color: 'el color', textura: 'la textura', sabor: 'el sabor',
};

/** Una nota a mano: etiqueta subrayada en amarillo y tu frase escribiéndose. */
function notaMano(ctx: Ctx, etiqueta: string, texto: string, t: number, ini: number, cy = 440, rot = -0.04, color = '#FFFFFF') {
  if (!texto.trim()) return;
  const loc = t - ini;
  ctx.save();
  ctx.translate(XC, cy); ctx.rotate(rot); ctx.translate(-XC, -cy);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  // etiqueta con rotulador amarillo
  let y = cy;
  if (etiqueta) {
    ctx.font = `bold 44px ${F_MANO}`;
    const we = ctx.measureText(etiqueta).width;
    const x = XC - we / 2;
    const k = c01((loc - 0.05) / 0.25);
    ctx.fillStyle = AMARILLO; ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.moveTo(x - 16, y + 4); ctx.lineTo(x - 16 + (we + 32) * k, y - 2); ctx.lineTo(x - 12 + (we + 28) * k, y + 30); ctx.lineTo(x - 18, y + 34);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = c01((loc - 0.05) / 0.15);
    ctx.fillStyle = '#26261F'; ctx.fillText(etiqueta, x, y + 10);
    ctx.globalAlpha = 1;
    apuntar(ctx, x - 20, y - 30, x + we + 20, y + 40);
    y += 92;
  }
  // la frase, en blanco con sombra, apareciendo de izquierda a derecha como si la escribieras
  ctx.font = `bold 66px ${F_MANO}`;
  const ls = lineas(ctx, texto.trim(), 820).slice(0, 3);
  const total = ls.join(' ').length;
  const prog = c01((loc - 0.25) / (0.3 + total * 0.025)) * total;
  let hecho = 0;
  ls.forEach((l, q) => {
    const w = ctx.measureText(l).width;
    const x = XC - w / 2, yy = y + q * 80;
    const frac = c01((prog - hecho) / Math.max(1, l.length));
    hecho += l.length + 1;
    apuntar(ctx, x - 10, yy - 44, x + w + 10, yy + 44);
    if (frac <= 0) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(x - 10, yy - 60, (w + 20) * frac, 130); ctx.clip();
    ctx.lineJoin = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = contornoPara(color);
    ctx.strokeText(l, x, yy);
    ctx.fillStyle = color; ctx.fillText(l, x, yy);
    ctx.restore();
  });
  ctx.restore();
}

/** Tu nota, a mano y rodeada con un círculo. */
function tarjetaVeredicto(ctx: Ctx, p: Project, t: number, ini: number, color = '#FFFFFF') {
  const nota = (p.info.nota || '').trim();
  if (!nota) return;
  const loc = t - ini;
  const cy = 600;
  ctx.save();
  ctx.translate(XC, cy); ctx.rotate(-0.05);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.globalAlpha = c01(loc / 0.15);
  ctx.font = `bold 50px ${F_MANO}`;
  ctx.lineJoin = 'round'; ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(20,20,16,.75)';
  ctx.strokeText('mi nota', 0, -170); ctx.fillStyle = '#fff'; ctx.fillText('mi nota', 0, -170);
  const e = c01((loc - 0.1) / 0.3);
  const sc = 0.3 + 0.7 * atras(e);
  ctx.save(); ctx.scale(sc, sc);
  ctx.font = `bold 190px ${F_SERIE}`;
  ctx.lineWidth = 14; ctx.strokeStyle = contornoPara(color); ctx.strokeText(nota, 0, 10);
  ctx.fillStyle = color; ctx.fillText(nota, 0, 10);
  const wn = ctx.measureText(nota).width;
  ctx.restore();
  // círculo de rotulador, dibujándose
  const kc = c01((loc - 0.4) / 0.5);
  if (kc > 0) {
    ctx.strokeStyle = AMARILLO; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath();
    const rx = wn / 2 + 60, ry = 150;
    const pasos = Math.max(2, Math.round(64 * kc));
    for (let q = 0; q <= pasos; q++) {
      const a = -2.2 + (q / 64) * Math.PI * 2.15;
      const wob = 1 + 0.04 * Math.sin(q * 0.7);
      const x = Math.cos(a) * rx * wob, y = Math.sin(a) * ry * wob + 10 + q * 0.25;
      if (q === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  apuntar(ctx, -wn / 2 - 80, -220, wn / 2 + 80, 180);
  ctx.restore();
}

/** Texto libre: sale en el centro del vídeo al momento, con letra a mano y el color que elijas. */
function tarjetaLibre(ctx: Ctx, txt: string, t: number, ini: number, color = '#FFFFFF') {
  const texto = txt.trim() || 'Escribe aquí';
  const e = c01((t - ini) / 0.18);
  const cy = 960;
  ctx.save();
  ctx.translate(XC, cy); ctx.rotate(-0.03); const sc = 0.85 + 0.15 * e; ctx.scale(sc, sc); ctx.translate(-XC, -cy);
  ctx.globalAlpha = 0.4 + 0.6 * e;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `bold 96px ${F_MANO}`;
  const ls = lineas(ctx, texto, 900).slice(0, 4);
  const y0 = cy - ((ls.length - 1) * 112) / 2;
  ls.forEach((l, q) => {
    const w = ctx.measureText(l).width, y = y0 + q * 112;
    apuntar(ctx, XC - w / 2 - 16, y - 62, XC + w / 2 + 16, y + 62);
    ctx.lineJoin = 'round'; ctx.lineWidth = 13; ctx.strokeStyle = contornoPara(color);
    ctx.strokeText(l, XC, y);
    ctx.fillStyle = color; ctx.fillText(l, XC, y);
  });
  ctx.restore();
}

/** Altura del centro de cada tarjeta (su sitio de siempre). */
export const CENTRO_ROTULO: Record<Rotulo['tipo'], number> = {
  gancho: 1100, lugar: 1230, carta: 560, carta2: 800, ciudad: 760, sitio: 520, bueno: 520, calidad: 520, consejo: 520, comida: 520,
  color: 520, textura: 520, sabor: 520, veredicto: 600, libre: 960,
};

function dibujarRotulo(ctx: Ctx, p: Project, r: Rotulo, t: number, ini: number) {
  const e = r.escala ?? 1, [dx, dy] = r.pos ?? [0, 0];
  if (e === 1 && !dx && !dy) return tarjeta(ctx, p, r, t, ini);
  const cy = CENTRO_ROTULO[r.tipo];
  ctx.save();
  ctx.translate(XC + dx, cy + dy); ctx.scale(e, e); ctx.translate(-XC, -cy);
  tarjeta(ctx, p, r, t, ini);
  ctx.restore();
}

function tarjeta(ctx: Ctx, p: Project, r: Rotulo, t: number, ini: number) {
  const i = p.info, col = r.color;
  const etq = r.etiqueta ?? ETIQUETA[r.tipo] ?? '';
  switch (r.tipo) {
    case 'gancho': return introSerie(ctx, p, t, ini);
    case 'lugar': return tarjetaLugar(ctx, p, t, ini, col);
    case 'carta': return tarjetaCarta(ctx, p, t, ini, 0, col);
    case 'carta2': return tarjetaCarta(ctx, p, t, ini, 1, col);
    case 'veredicto': return tarjetaVeredicto(ctx, p, t, ini, col);
    case 'libre': return tarjetaLibre(ctx, r.texto ?? '', t, ini, col);
    case 'ciudad': return etiquetaCiudad(ctx, p, t - ini, XC, CENTRO_ROTULO.ciudad!);
    case 'comida': return notaMano(ctx, etq, [i.comida, i.precioComida && conMoneda(i.precioComida, ciudadDe(p))].filter(Boolean).join(' · '), t, ini, 440, -0.04, col);
    default: return notaMano(ctx, etq, (i as any)[r.tipo] ?? '', t, ini, 440, -0.04, col);
  }
}

// ------------------------------------------------------------------ subtítulos palabra a palabra
export function grupos(ws: Word[]): Word[][] {
  const out: Word[][] = [];
  let cur: Word[] = [];
  ws.forEach((w, i) => {
    cur.push(w);
    const car = cur.reduce((s, x) => s + x.w.length + 1, 0);
    const hueco = i + 1 < ws.length ? ws[i + 1].a - w.b : 9;
    if (cur.length >= 3 || car >= 15 || /[.,!?;:]$/.test(w.w) || hueco > 0.35) { out.push(cur); cur = []; }
  });
  if (cur.length) out.push(cur);
  return out;
}

/** Sitio de siempre de los subtítulos (centro de la línea). */
export const SUBS0 = { x: CX, y: 1120 };
const TAM_SUBS = { s: 0.75, m: 1, l: 1.3, xl: 1.6 } as const;
// arriba: por encima de las notas a mano (que empiezan hacia y=390), dentro de la zona segura;
// abajo: abajo del todo, justo encima de donde TikTok e Instagram ponen tu nombre y la descripción
export const Y_SUBS = { arriba: 310, centro: 960, abajo: 1480 } as const;

/** Cómo van los subtítulos en una escena: tamaño, cuánto se han movido y si se quitan. */
export function estiloSubs(p: Project, sec?: SectionId): { escala: number; pos?: [number, number]; no: boolean } {
  const e = (sec && p.subsEstilo?.[sec]) || {};
  const pos: [number, number] | undefined = Array.isArray(e.pos) ? e.pos : e.pos ? [0, Y_SUBS[e.pos] - SUBS0.y] : undefined;
  return { escala: e.escala ?? (e.tam ? TAM_SUBS[e.tam] : 1), pos, no: !!e.no };
}

/** La escena en la que cae el instante t. */
export function escenaEn(segs: Segment[], t: number): SectionId | undefined {
  return (Object.entries(rangos(segs)) as [SectionId, [number, number]][]).find(([, [a, b]]) => t >= a && t < b)?.[0];
}

/**
 * Subtítulos palabra a palabra. Si `fijo` es el tramo de una escena (la que estás editando),
 * aunque en ese instante no se diga nada se ve la frase más cercana, para poder moverla.
 */
function subtitulos(ctx: Ctx, gs: Word[][], t: number, y: number, escala = 1, cx = CX, fijo?: [number, number]) {
  let elegido = -1;
  for (let gi = 0; gi < gs.length; gi++) {
    const g = gs[gi];
    const fin = Math.min(g[g.length - 1].b + 0.25, gs[gi + 1]?.[0].a ?? 1e9);
    if (t >= g[0].a && t < fin) { elegido = gi; break; }
  }
  if (elegido < 0 && fijo) {
    let mejor = 1e9;
    gs.forEach((g, gi) => { if (g[0].a >= fijo[0] - 0.05 && g[0].a < fijo[1]) { const d = Math.abs(g[0].a - t); if (d < mejor) { mejor = d; elegido = gi; } } });
  }
  for (let gi = Math.max(0, elegido); gi <= elegido; gi++) {
    const g = gs[gi];
    const fin = Math.min(g[g.length - 1].b + 0.25, gs[gi + 1]?.[0].a ?? 1e9);
    const act = g.findIndex((w, k) => t >= w.a && t < (g[k + 1]?.a ?? fin));
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
    let px = Math.round(82 * escala);
    const pal = g.map((w) => w.w.toUpperCase());
    const medir = () => { ctx.font = f(px); return pal.reduce((s, w) => s + ctx.measureText(w + ' ').width, 0); };
    while (medir() > ZS.x1 - ZS.x0 && px > 40) px -= 4;
    const ancho = medir();
    let x = cx - ancho / 2;
    apuntar(ctx, x, y - px * 0.62, x + ancho, y + px * 0.62);
    pal.forEach((w, k) => {
      const activa = k === act;
      ctx.font = f(activa ? px * 1.1 : px);
      ctx.lineWidth = 14; ctx.strokeStyle = '#000'; ctx.strokeText(w, x, y);
      ctx.fillStyle = activa ? VERDE : '#fff'; ctx.fillText(w, x, y);
      x += ctx.measureText(w + ' ').width;
    });
    ctx.restore();
    return;
  }
}

export function zonaSegura(ctx: Ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,0,80,.18)';
  ctx.fillRect(0, 0, W, ZS.y0); ctx.fillRect(0, ZS.y1, W, H - ZS.y1);
  ctx.fillRect(0, ZS.y0, ZS.x0, ZS.y1 - ZS.y0); ctx.fillRect(ZS.x1, ZS.y0, W - ZS.x1, ZS.y1 - ZS.y0);
  ctx.restore();
}

/** Superposiciones (textos, tarjetas, subtítulos) para el instante t. */
export function dibujarCapas(ctx: Ctx, p: Project, t: number, gs: Word[][], completo: string | null = null) {
  const r = rangos(p.segments);
  const m = new Map<string, Recuadro>();
  recuadros.set(ctx, m);
  // la parte graciosa va limpia: sin textos automáticos ni subtítulos (solo los que añadas tú)
  const enTomas = !!r.tomas && t >= r.tomas[0] && t < r.tomas[1];
  let conLugar = false;
  for (const ro of rotulosDe(p)) {
    if (enTomas && ro.tipo !== 'libre') continue;
    const [a, b] = rangoRotulo(p.segments, ro);
    if (t < a || t >= b) continue;
    apuntando = { m, id: ro.id };
    // el texto que estás editando se ve ya entero (sin esperar a su animación)
    try { dibujarRotulo(ctx, p, ro, ro.id === completo ? Math.max(t, a + 8) : t, a); } finally { apuntando = null; }
    if (ro.tipo === 'lugar' && !ro.pos) conLugar = true;
  }
  if (enTomas) return;
  if (!p.subsOn || !gs.length) return;
  // el estilo que has elegido para esta escena (tamaño y sitio)
  const sec = (Object.entries(r) as [SectionId, [number, number]][]).find(([, [a, b]]) => t >= a && t < b)?.[0];
  const e = estiloSubs(p, sec);
  if (e.no) return;
  // con el nombre del sitio abajo, los subtítulos suben para no pisarlo (si no los has movido tú)
  const [dx, dy] = e.pos ?? [0, conLugar ? 820 - SUBS0.y : 0];
  const id = sec ? `subs:${sec}` : '';
  apuntando = id ? { m, id } : null;
  try { subtitulos(ctx, gs, t, SUBS0.y + dy, e.escala, SUBS0.x + dx, completo === id && sec ? r[sec] : undefined); } finally { apuntando = null; }
}

// ------------------------------------------------------------------ portada
/**
 * Portada del vídeo (1080×1920): tu foto, la intro de la serie arriba, el nombre del sitio y, abajo,
 * el precio y tu nota en pegatinas. Todo lo importante cae dentro del recorte 4:5 de la cuadrícula de Instagram.
 */
export function dibujarPortada(ctx: Ctx, img: CanvasImageSource, iw: number, ih: number, p: Project, titulo: string, sujeto?: [number, number]) {
  const seg = { id: '', clipId: '', section: 'gancho', start: 0, dur: 1, speed: 1, zoom: 'fijo', focus: [0.5, 0.45], crop: 1, bw: false, clipVol: 0, sujeto } as Segment;
  ctx.save();
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  dibujarPlano(ctx, img, iw, ih, seg, 0);
  // oscurece un poco arriba y abajo para que se lean los textos
  let g = ctx.createLinearGradient(0, 250, 0, 950);
  g.addColorStop(0, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 950);
  g = ctx.createLinearGradient(0, 1050, 0, 1700);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 1050, W, 870);
  // la intro de la serie, completa, en la parte de arriba
  ctx.save(); ctx.translate(0, -600); introSerie(ctx, p, 99, 0); ctx.restore();
  // el sitio
  const tit = (titulo || p.info.lugar || '').trim();
  if (tit) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 18;
    let px = 130;
    ctx.font = `italic ${px}px ${F_ELEG}`;
    while (ctx.measureText(tit.toUpperCase()).width > 920 && px > 60) { px -= 6; ctx.font = `italic ${px}px ${F_ELEG}`; }
    ctx.fillStyle = '#fff'; ctx.fillText(tit.toUpperCase(), XC, 1250);
    if (p.info.zona) { ctx.font = `italic 56px ${F_ELEG}`; ctx.fillText(p.info.zona, XC, 1250 + px * 0.5 + 40); }
    ctx.restore();
  }
  if (fueraDeCasa(p)) etiquetaCiudad(ctx, p, 9, XC, 1110);
  // pegatinas: precio y nota
  const pegas: { txt: string; amarillo: boolean }[] = [];
  if (p.info.precio) pegas.push({ txt: conMoneda(p.info.precio, ciudadDe(p)), amarillo: true });
  if (p.info.nota) pegas.push({ txt: p.info.nota, amarillo: false });
  pegas.forEach((pg, k) => {
    const cx = pegas.length === 1 ? XC : k === 0 ? 360 : 720, cy = 1500, rot = k === 0 ? -0.09 : 0.07;
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(rot);
    ctx.font = `bold 72px ${F_SERIE}`;
    const w = ctx.measureText(pg.txt).width + 70;
    ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8;
    ctx.fillStyle = pg.amarillo ? AMARILLO : '#fff';
    ctx.beginPath(); ctx.roundRect(-w / 2, -64, w, 128, 64); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#26261F'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(pg.txt, 0, 4);
    ctx.restore();
  });
  ctx.restore();
}
