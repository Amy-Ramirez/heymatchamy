// Dibuja un fotograma del vídeo final. Lo usan la vista previa y la exportación (mismo resultado).
import type { Project, Rotulo, Segment, Word } from '../types';
import { rangos } from './autoedit';
import { rangoRotulo, rotulosDe } from './rotulos';

export const W = 1080, H = 1920;
export const ZS = { x0: 120, x1: 900, y0: 250, y1: 1250 }; // zona segura TikTok + Reels
const CX = (ZS.x0 + ZS.x1) / 2;
const VERDE = '#A8E063', VERDE_OSC = '#26461C', CREMA = '#F6F2E6';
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

function ajustar(ctx: Ctx, txt: string, px: number, maxw: number, maxl = 3) {
  for (let s = px; s >= 36; s -= 4) {
    ctx.font = f(s);
    const ls = lineas(ctx, txt, maxw);
    if (ls.length <= maxl && ls.every((l) => ctx.measureText(l).width <= maxw)) return { px: s, ls };
  }
  ctx.font = f(36);
  return { px: 36, ls: lineas(ctx, txt, maxw) };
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

function caja(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, r = 34, sombra = true) {
  apuntar(ctx, x0, y0, x1, y1);
  ctx.save();
  if (sombra) { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x0, y0, x1 - x0, y1 - y0, r);
  ctx.fill();
  ctx.restore();
}

/** Animación de entrada "pop": escala 0.85→1 en 0.18 s. */
function pop(ctx: Ctx, t: number, ini: number, cx: number, cy: number, dibujar: () => void) {
  // el gancho (t=0) aparece ya en el primer fotograma, sin animación
  const k = ini <= 0.01 ? 1 : Math.min(1, Math.max(0, (t - ini) / 0.18));
  const s = 0.85 + 0.15 * (1 - Math.pow(1 - k, 3)) + (k < 1 ? 0 : 0);
  ctx.save();
  ctx.globalAlpha = Math.min(1, k * 1.6);
  ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
  dibujar();
  ctx.restore();
}

// ------------------------------------------------------------------ tarjetas
function tarjetaGancho(ctx: Ctx, p: Project, t: number, ini: number) {
  const i = p.info;
  pop(ctx, t, ini, CX, 520, () => {
    if (i.serie) {
      ctx.font = f(32, 800);
      const tw = ctx.measureText(i.serie).width;
      caja(ctx, CX - tw / 2 - 24, 268, CX + tw / 2 + 24, 330, VERDE_OSC, 30, false);
      ctx.fillStyle = CREMA; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(i.serie, CX, 300);
    }
    const { px, ls } = ajustar(ctx, (i.gancho || '').toUpperCase(), 92, ZS.x1 - ZS.x0 - 70);
    if (!ls.join('')) return;
    const alto = ls.length * px * 1.1;
    const y = 540 - alto / 2;
    caja(ctx, ZS.x0 + 6, y - 40, ZS.x1 - 6, y + alto + 30, CREMA);
    ctx.fillStyle = VERDE_OSC; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.font = f(px);
    ls.forEach((l, k) => ctx.fillText(l, CX, y + k * px * 1.1));
  });
}

function tarjetaLugar(ctx: Ctx, p: Project, t: number, ini: number) {
  const i = p.info;
  if (!i.lugar) return;
  pop(ctx, t, ini, CX, 900, () => {
    const { px, ls } = ajustar(ctx, '📍 ' + i.lugar.toUpperCase(), 80, ZS.x1 - ZS.x0 - 60, 2);
    const alto = ls.length * px * 1.1 + (i.zona ? 54 : 0);
    const y = 880;
    caja(ctx, ZS.x0 + 6, y - 34, ZS.x1 - 6, y + alto + 26, CREMA);
    ctx.fillStyle = VERDE_OSC; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.font = f(px);
    ls.forEach((l, k) => ctx.fillText(l, CX, y + k * px * 1.1));
    if (i.zona) { ctx.font = f(36, 700); ctx.fillStyle = '#5a5a50'; ctx.fillText(i.zona, CX, y + ls.length * px * 1.1 + 8); }
    // el precio pronto y bien visible: es lo que más se comenta y se guarda
    if (i.precio) {
      const txt = '💸 ' + i.precio;
      ctx.font = f(46);
      const tw = ctx.measureText(txt).width;
      const y2 = y + alto + 50;
      caja(ctx, CX - tw / 2 - 30, y2, CX + tw / 2 + 30, y2 + 78, VERDE, 39);
      ctx.fillStyle = VERDE_OSC; ctx.textBaseline = 'middle'; ctx.fillText(txt, CX, y2 + 41);
    }
  });
}

function tarjetaComida(ctx: Ctx, p: Project, t: number, ini: number) {
  const c = p.info.comida;
  if (!c) return;
  pop(ctx, t, ini, CX, 360, () => {
    const { px, ls } = ajustar(ctx, '🍰 ' + c.toUpperCase(), 64, ZS.x1 - ZS.x0 - 60, 2);
    const alto = ls.length * px * 1.1;
    const y = 320;
    caja(ctx, ZS.x0 + 6, y - 30, ZS.x1 - 6, y + alto + 24, CREMA);
    ctx.fillStyle = VERDE_OSC; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.font = f(px);
    ls.forEach((l, k) => ctx.fillText(l, CX, y + k * px * 1.1));
  });
}

const FICHA = [
  { k: 'color', nombre: '🎨 COLOR', nota: 'notaColor' },
  { k: 'textura', nombre: '🥛 TEXTURA', nota: 'notaTextura' },
  { k: 'sabor', nombre: '👅 SABOR', nota: 'notaSabor' },
] as const;

function tarjetaFicha(ctx: Ctx, p: Project, t: number, ini: number, idx: number) {
  const it = FICHA[idx];
  const valor = (p.info[it.k] || '').toUpperCase();
  const nota = p.info[it.nota];
  pop(ctx, t, ini, CX, 500, () => {
    const y = 330;
    // progreso 1/3
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = k <= idx ? VERDE : 'rgba(255,255,255,.55)';
      ctx.beginPath(); ctx.arc(CX - 40 + k * 40, y - 32, 10, 0, 7); ctx.fill();
    }
    ctx.font = f(40, 900);
    const tw = ctx.measureText(it.nombre).width;
    caja(ctx, CX - tw / 2 - 34, y, CX + tw / 2 + 34, y + 76, VERDE, 38);
    ctx.fillStyle = VERDE_OSC; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(it.nombre, CX, y + 40);
    if (!valor) return;
    const { px, ls } = ajustar(ctx, valor, 76, ZS.x1 - ZS.x0 - 70);
    const alto = ls.length * px * 1.1;
    const y2 = y + 110, extra = nota ? 80 : 0;
    caja(ctx, ZS.x0 + 6, y2, ZS.x1 - 6, y2 + alto + 60 + extra, CREMA);
    ctx.fillStyle = VERDE_OSC; ctx.textBaseline = 'top'; ctx.font = f(px);
    ls.forEach((l, k) => ctx.fillText(l, CX, y2 + 30 + k * px * 1.1));
    if (nota) {
      ctx.font = `60px ${FUENTE}`; ctx.textBaseline = 'middle';
      const hojas = '🍃'.repeat(nota) + '⚪'.repeat(5 - nota);
      ctx.fillText(hojas, CX, y2 + alto + 80);
    }
  });
}

function tarjetaVeredicto(ctx: Ctx, p: Project, t: number, ini: number) {
  const i = p.info;
  pop(ctx, t, ini, CX, 630, () => {
    const y0 = 300, y1 = 960;
    caja(ctx, ZS.x0 + 6, y0, ZS.x1 - 6, y1, CREMA, 44);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#6e785a'; ctx.font = f(40, 800); ctx.fillText('VEREDICTO', CX, y0 + 40);
    ctx.fillStyle = VERDE_OSC; ctx.font = f(220); ctx.fillText(i.nota || '?', CX, y0 + 105);
    const pie = [i.bebida, i.precio, i.lugar].filter(Boolean).join(' · ');
    const { px, ls } = ajustar(ctx, pie, 46, ZS.x1 - ZS.x0 - 80, 3);
    ctx.fillStyle = '#46463c'; ctx.textBaseline = 'top'; ctx.font = f(px, 800);
    ls.forEach((l, k) => ctx.fillText(l, CX, y0 + 420 + k * px * 1.15));
    // llamada a guardar (los guardados empujan el vídeo)
    const cta = '📌 GUÁRDALO PARA TU PRÓXIMO PLAN';
    ctx.font = f(34, 800);
    const cw = ctx.measureText(cta).width;
    caja(ctx, CX - cw / 2 - 26, y1 + 30, CX + cw / 2 + 26, y1 + 96, VERDE_OSC, 33, false);
    ctx.fillStyle = CREMA; ctx.textBaseline = 'middle'; ctx.fillText(cta, CX, y1 + 64);
  });
}

function tarjetaLibre(ctx: Ctx, txt: string, t: number, ini: number) {
  if (!txt.trim()) return;
  pop(ctx, t, ini, CX, 720, () => {
    const { px, ls } = ajustar(ctx, txt.toUpperCase(), 70, ZS.x1 - ZS.x0 - 70, 3);
    const alto = ls.length * px * 1.1;
    const y = 720 - alto / 2;
    caja(ctx, ZS.x0 + 6, y - 30, ZS.x1 - 6, y + alto + 24, CREMA);
    ctx.fillStyle = VERDE_OSC; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.font = f(px);
    ls.forEach((l, k) => ctx.fillText(l, CX, y + k * px * 1.1));
  });
}

/** Altura del centro de cada tarjeta (su sitio de siempre). */
export const CENTRO_ROTULO: Record<Rotulo['tipo'], number> = {
  gancho: 520, lugar: 900, comida: 360, color: 500, textura: 500, sabor: 500, veredicto: 630, libre: 720,
};

function dibujarRotulo(ctx: Ctx, p: Project, r: Rotulo, t: number, ini: number) {
  const e = r.escala ?? 1, [dx, dy] = r.pos ?? [0, 0];
  if (e === 1 && !dx && !dy) return tarjeta(ctx, p, r, t, ini);
  const cy = CENTRO_ROTULO[r.tipo];
  ctx.save();
  ctx.translate(CX + dx, cy + dy); ctx.scale(e, e); ctx.translate(-CX, -cy);
  tarjeta(ctx, p, r, t, ini);
  ctx.restore();
}

function tarjeta(ctx: Ctx, p: Project, r: Rotulo, t: number, ini: number) {
  switch (r.tipo) {
    case 'gancho': return tarjetaGancho(ctx, p, t, ini);
    case 'lugar': return tarjetaLugar(ctx, p, t, ini);
    case 'comida': return tarjetaComida(ctx, p, t, ini);
    case 'color': return tarjetaFicha(ctx, p, t, ini, 0);
    case 'textura': return tarjetaFicha(ctx, p, t, ini, 1);
    case 'sabor': return tarjetaFicha(ctx, p, t, ini, 2);
    case 'veredicto': return tarjetaVeredicto(ctx, p, t, ini);
    case 'libre': return tarjetaLibre(ctx, r.texto ?? '', t, ini);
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

function subtitulos(ctx: Ctx, gs: Word[][], t: number, y: number) {
  for (let gi = 0; gi < gs.length; gi++) {
    const g = gs[gi];
    const fin = Math.min(g[g.length - 1].b + 0.25, gs[gi + 1]?.[0].a ?? 1e9);
    if (t < g[0].a || t >= fin) continue;
    const act = g.findIndex((w, k) => t >= w.a && t < (g[k + 1]?.a ?? fin));
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
    let px = 82;
    const pal = g.map((w) => w.w.toUpperCase());
    const medir = () => { ctx.font = f(px); return pal.reduce((s, w) => s + ctx.measureText(w + ' ').width, 0); };
    while (medir() > ZS.x1 - ZS.x0 && px > 50) px -= 4;
    let x = CX - medir() / 2;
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
export function dibujarCapas(ctx: Ctx, p: Project, t: number, gs: Word[][]) {
  const r = rangos(p.segments);
  const m = new Map<string, Recuadro>();
  recuadros.set(ctx, m);
  // la parte graciosa va limpia: solo la imagen en blanco y negro, sin textos ni subtítulos
  if (r.tomas && t >= r.tomas[0] && t < r.tomas[1]) return;
  let conLugar = false;
  for (const ro of rotulosDe(p)) {
    const [a, b] = rangoRotulo(p.segments, ro);
    if (t < a || t >= b) continue;
    apuntando = { m, id: ro.id };
    try { dibujarRotulo(ctx, p, ro, t, a); } finally { apuntando = null; }
    if (ro.tipo === 'lugar' && !ro.pos) conLugar = true;
  }
  if (p.subsOn && gs.length) subtitulos(ctx, gs, t, conLugar ? 1190 : 1120);
}
