// Tu voz en off, parte por parte: la grabación entera, las partes que regrabas aparte y las que dejas sin voz.
// Si aún no has grabado nada, el vídeo sale igual de terminado, con el guion como subtítulos.
import type { Project, SectionId, TrozoVoz, Word } from '../types';
import { ajustarSecciones, rangos } from './autoedit';
import { alinear, duracionesDesdeVoz, ORDEN_VOZ } from './guion';

/** ¿Hay alguna voz grabada (entera o por partes)? */
export const hayVoz = (p: Project) => !!p.voz || Object.keys(p.partes ?? {}).length > 0;

const palabras = (t: string) => t.split(/\s+/).map((w) => w.trim()).filter(Boolean);
/** Lo que se tarda en leer en voz alta (unas 2,7 palabras por segundo, como hablas tú). */
const lectura = (n: number) => 0.5 + n * 0.37;

/**
 * Subtítulos sacados del guion (cuando no hay voz): cada parte del guion se reparte por su parte del vídeo.
 * Así el vídeo ya se ve terminado y se entiende sin grabar nada.
 */
export function subsDeGuion(p: Project): Word[] {
  const r = rangos(p.segments);
  const out: Word[] = [];
  for (const s of ORDEN_VOZ) { const ra = r[s]; if (ra) out.push(...guionEn(p, s, ra[0], ra[1])); }
  return out;
}

/** El guion de una parte, repartido entre a y b (al ritmo al que lo leerías). */
function guionEn(p: Project, s: SectionId, ini: number, fin: number): Word[] {
  const ws = palabras(p.guion[s] ?? '');
  if (!ws.length) return [];
  const a = ini + 0.15, b = Math.min(fin - 0.1, a + lectura(ws.length));
  const peso = ws.map((w) => w.length + 2), tot = peso.reduce((x, y) => x + y, 0);
  const out: Word[] = [];
  let t = a;
  ws.forEach((w, k) => { const d = ((b - a) * peso[k]) / tot; out.push({ w, a: +t.toFixed(3), b: +(t + d - 0.02).toFixed(3) }); t += d; });
  return out;
}

/**
 * Los tramos en los que hablas (por el volumen), en segundos de la grabación.
 * No necesita ningún «cerebro»: es instantáneo y no gasta memoria.
 */
export function tramosVoz(buf: AudioBuffer, desde = 0): [number, number][] {
  const sr = buf.sampleRate, x = buf.getChannelData(0), paso = Math.round(sr * 0.02);
  const e: number[] = [];
  for (let i = 0; i + paso <= x.length; i += paso) { let s = 0; for (let k = i; k < i + paso; k++) s += x[k] * x[k]; e.push(Math.sqrt(s / paso)); }
  if (!e.length) return [];
  const ord = [...e].sort((a, b) => a - b);
  const ruido = ord[Math.floor(ord.length * 0.2)], pico = ord[Math.floor(ord.length * 0.95)];
  const umbral = Math.max(0.004, ruido + (pico - ruido) * 0.18);
  const out: [number, number][] = [];
  e.forEach((v, i) => {
    const t = i * 0.02;
    if (t < desde || v < umbral) return;
    const u = out[out.length - 1];
    if (u && t - u[1] < 0.3) u[1] = t + 0.02; // pausas cortas: el mismo tramo
    else out.push([t, t + 0.02]);
  });
  return out.filter(([a, b]) => b - a >= 0.12);
}

/**
 * El guion de esas partes repartido al ritmo de tu voz: así los subtítulos salen al momento,
 * sin esperar a que la app escuche tus palabras exactas (que en el iPhone puede quedarse sin memoria).
 */
export function guionAlRitmo(q: Project, buf: AudioBuffer, secciones: SectionId[], desde = 0): Word[] {
  const ws = secciones.flatMap((s) => palabras(q.guion[s] ?? ''));
  const tr = tramosVoz(buf, desde);
  const total = tr.reduce((s, [a, b]) => s + b - a, 0);
  if (!ws.length || total < 0.3) return [];
  const peso = ws.map((w) => w.length + 2), tot = peso.reduce((x, y) => x + y, 0);
  // posición dentro del tiempo hablado → segundo de la grabación
  const aTiempo = (f: number) => {
    let r = f * total;
    for (const [a, b] of tr) { if (r <= b - a) return a + r; r -= b - a; }
    return tr[tr.length - 1][1];
  };
  const out: Word[] = [];
  let acc = 0;
  ws.forEach((w, k) => {
    const a = aTiempo(acc / tot); acc += peso[k];
    const b = aTiempo(acc / tot);
    out.push({ w, a: +a.toFixed(3), b: +Math.max(a + 0.05, b - 0.02).toFixed(3) });
  });
  return out;
}

/** Subtítulos que salen en el vídeo: los de tu voz o, si no hay voz, los del guion. */
export function palabrasDe(p: Project): Word[] {
  if (p.palabras.length || p.modo === 'editado' || hayVoz(p)) return p.palabras;
  return subsDeGuion(p);
}

/** Alarga las partes que se quedan cortas para que el guion se pueda leer (como si lo dijeras tú). */
export function ajustarAlGuion(q: Project) {
  const r = rangos(q.segments);
  const durs: Partial<Record<SectionId, number>> = {};
  for (const s of ORDEN_VOZ) {
    const ra = r[s];
    const n = palabras(q.guion[s] ?? '').length;
    if (!ra || !n) continue;
    const quiero = lectura(n) + 0.35;
    if (quiero > ra[1] - ra[0] + 0.05) durs[s] = Math.min(quiero, 9);
  }
  if (Object.keys(durs).length) ajustarSecciones(q, durs);
}

/**
 * Ajusta el vídeo a tu voz: cada parte del vídeo dura lo que tardas en decirla.
 * La voz se monta a trozos (uno por parte): de la grabación entera, de la parte regrabada o sin voz.
 */
export function aplicarVoz(q: Project) {
  const partes = q.partes ?? {};
  const sin = new Set(q.sinVoz ?? []);
  if (!(q.voz && q.dicho) && !Object.keys(partes).length) { q.vozMapa = undefined; return; }
  const r = rangos(q.segments);
  // tu voz en off empieza al acabar la intro (la intro ya lleva tu audio del Día 1)
  const base = r.gancho?.[1] ?? 0;
  const presentes = ORDEN_VOZ.filter((s) => r[s]);

  // la grabación entera: dónde empieza y acaba cada parte (en segundos de la grabación)
  const cortes: Partial<Record<SectionId, [number, number]>> = {};
  let subsVoz: Word[] = [];
  if (q.voz && q.dicho) {
    const off = q.voz.offset;
    const d = q.dicho.filter((w) => w.b > off);
    const { inicios, subs } = alinear(q, d);
    subsVoz = subs;
    const fin = d.length ? d[d.length - 1].b : q.voz.dur;
    const durs = duracionesDesdeVoz(q, inicios, fin, off);
    let t = off;
    for (const s of presentes) { const du = durs[s]; if (du === undefined) continue; cortes[s] = [t, t + du]; t += du; }
  }

  const trozos: TrozoVoz[] = [];
  let en = base;
  for (const s of presentes) {
    const ra = r[s]!;
    const pa = partes[s];
    let tr: TrozoVoz;
    if (sin.has(s)) tr = { sec: s, src: 'nada', desde: 0, dur: ra[1] - ra[0], en };
    else if (pa) {
      const fin = pa.dicho.length ? pa.dicho[pa.dicho.length - 1].b : pa.dur;
      tr = { sec: s, src: 'parte', desde: Math.max(0, pa.offset - 0.05), dur: Math.max(1.2, fin - pa.offset + 0.45), en };
    } else if (cortes[s]) tr = { sec: s, src: 'voz', desde: cortes[s]![0], dur: cortes[s]![1] - cortes[s]![0], en };
    else tr = { sec: s, src: 'nada', desde: 0, dur: ra[1] - ra[0], en };
    tr.dur = +tr.dur.toFixed(3);
    trozos.push(tr);
    en += tr.dur;
  }
  ajustarSecciones(q, Object.fromEntries(trozos.map((t) => [t.sec, t.dur])));

  // subtítulos: las palabras de cada trozo, llevadas a su sitio en el vídeo
  const pal: Word[] = [];
  for (const tr of trozos) {
    // una parte que aún no has grabado lleva el guion en subtítulos (si le quitaste la voz, nada)
    if (tr.src === 'nada') { if (!sin.has(tr.sec)) pal.push(...guionEn(q, tr.sec, tr.en, tr.en + tr.dur)); continue; }
    const fuente = tr.src === 'voz' ? subsVoz : alinear(q, partes[tr.sec]!.dicho).subs;
    for (const w of fuente) {
      if (w.a < tr.desde - 0.05 || w.a >= tr.desde + tr.dur) continue;
      pal.push({ w: w.w, a: +(w.a - tr.desde + tr.en).toFixed(3), b: +(Math.min(w.b, tr.desde + tr.dur) - tr.desde + tr.en).toFixed(3) });
    }
  }
  q.palabras = pal;
  q.vozMapa = trozos;
  if (!q.rotulosEditados) q.rotulos = undefined; // los textos automáticos se recolocan con la voz
}
