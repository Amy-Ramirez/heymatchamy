// Mezcla final de audio: sonido de los clips (bajo), tu voz, y el pitido de las tomas falsas.
import type { Musica, Project } from '../types';
import { abrir, audioClip, audioCompleto, type Abierto } from './media';
import { duracionTotal, rangos } from './autoedit';
import { generarMusica } from './musica';
import { cargarIntro, clic, ding } from './intro';
import { CLICS_INTRO, INTRO, tiemposLugar } from './serie';
import { rangoRotulo, rotulosDe } from './rotulos';
import { cubiertos, palabrasVoz } from './voz';
import { archivoDe, desdeDe } from './cortes';

export const MUSICA0: Musica = { on: true, estilo: 'lofi', semilla: 1, vol: 1 };

let memo: { k: string; b: AudioBuffer } | null = null;
async function musicaPara(p: Project, dur: number): Promise<AudioBuffer> {
  const m = p.musica ?? MUSICA0;
  const k = `${m.estilo}-${m.semilla}-${Math.ceil(dur)}`;
  if (memo?.k !== k) memo = { k, b: await generarMusica(Math.ceil(dur), m) };
  return memo.b;
}

export const SR = 48000;

export async function decodificar(blob: Blob): Promise<AudioBuffer> {
  let fallo: unknown = null;
  try {
    const ac = new (window.AudioContext || (window as any).webkitAudioContext)();
    try { const b = await ac.decodeAudioData(await blob.arrayBuffer()); if (b.duration > 0.05) return b; } finally { ac.close(); }
  } catch (e) { fallo = e; }
  // Safari a veces no sabe leer lo que graba el propio iPhone: con el lector de los clips sí
  const b = await audioCompleto(blob);
  if (b) return b;
  throw fallo ?? new Error('Audio vacío');
}

/** Audio a 16 kHz mono (lo que necesita el transcriptor), calculado a mano: funciona en cualquier Safari. */
export function a16k(buf: AudioBuffer): Float32Array {
  const n = buf.numberOfChannels, sr = buf.sampleRate, r = sr / 16000;
  const len = Math.floor(buf.duration * 16000);
  const chs = Array.from({ length: n }, (_, c) => buf.getChannelData(c));
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const a = Math.floor(i * r), b = Math.max(a + 1, Math.floor((i + 1) * r));
    let s = 0;
    for (const ch of chs) for (let k = a; k < b && k < ch.length; k++) s += ch[k];
    out[i] = s / ((b - a) * n);
  }
  return out;
}

/** Inicio de la primera palabra para quitar el silencio del principio de la nota de voz. */
export function inicioVoz(buf: AudioBuffer): number {
  const d = buf.getChannelData(0);
  const win = Math.round(buf.sampleRate * 0.02);
  let pico = 0;
  for (let i = 0; i < d.length; i++) pico = Math.max(pico, Math.abs(d[i]));
  for (let i = 0; i < d.length; i += win) {
    let s = 0;
    for (let k = i; k < Math.min(d.length, i + win); k++) s = Math.max(s, Math.abs(d[k]));
    if (s > pico * 0.12) return Math.max(0, i / buf.sampleRate - 0.15);
  }
  return 0;
}

export async function mezclar(
  p: Project, blobs: Map<string, Blob>, voz: AudioBuffer | null, propia: AudioBuffer | null = null,
  partes: Map<string, AudioBuffer> = new Map(), tomas: Map<string, AudioBuffer> = new Map(),
): Promise<AudioBuffer> {
  const total = duracionTotal(p.segments);
  // un vídeo que ya editaste tú suena tal cual: sin intro, sin música ni pitido añadidos
  const serie = p.modo !== 'editado';
  const off = new OfflineAudioContext(2, Math.ceil(total * SR) + 1, SR);
  // limitador final: puedes subir mucho el sonido de un clip (p. ej. la parte graciosa) sin que se distorsione
  const salida = off.createDynamicsCompressor();
  salida.threshold.value = -2; salida.knee.value = 2; salida.ratio.value = 20; salida.attack.value = 0.002; salida.release.value = 0.12;
  salida.connect(off.destination);
  // las tomas de un mismo vídeo comparten archivo: se abre una vez
  const clips = new Map(p.clips.map((c) => [c.id, c]));
  const llave = (id: string) => { const c = clips.get(id); return c ? archivoDe(c) : id; };
  const abiertos = new Map<string, Abierto>();
  const ultimo = new Map<string, number>();
  p.segments.forEach((s, k) => ultimo.set(llave(s.clipId), k));
  let t = 0;
  for (const [si, s] of p.segments.entries()) {
    const lento = Math.abs(s.speed - 1) > 0.05;
    if (s.clipVol > 0 && !lento) {
      const b = blobs.get(s.clipId);
      if (b) {
        let a = abiertos.get(llave(s.clipId));
        if (!a) { a = await abrir(b); abiertos.set(llave(s.clipId), a); }
        const c = clips.get(s.clipId), d = desdeDe(c);
        // el sonido de su toma, sin pasarse al de la toma de después
        const buf = await audioClip(a, d + s.start, Math.min(d + s.start + s.dur, c ? d + c.dur : Infinity));
        if (buf) {
          const n = off.createBufferSource();
          n.buffer = buf;
          const g = off.createGain();
          // fundidos cortos para que no haya "clics" en los cortes
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(s.clipVol, t + 0.04);
          g.gain.setValueAtTime(s.clipVol, Math.max(t + 0.04, t + s.dur - 0.05));
          g.gain.linearRampToValueAtTime(0, t + s.dur);
          n.connect(g).connect(salida);
          n.start(t, 0, s.dur);
        }
      }
    }
    t += s.dur;
    if (ultimo.get(llave(s.clipId)) === si) { abiertos.get(llave(s.clipId))?.input.dispose?.(); abiertos.delete(llave(s.clipId)); }
  }
  for (const a of abiertos.values()) a.input.dispose?.();

  const r0 = rangos(p.segments);
  // la intro: tu audio del Día 1 (voz + máquina de escribir); si aún no lo tienes, solo la máquina
  const introFin = r0.gancho ? r0.gancho[1] : 0;
  if (serie && r0.gancho) {
    const a = r0.gancho[0];
    const intro = await cargarIntro();
    if (intro) {
      const n = off.createBufferSource(); n.buffer = intro;
      const g = off.createGain();
      const d = Math.min(intro.duration, introFin - a + 0.25);
      g.gain.setValueAtTime(1, a); g.gain.setValueAtTime(1, a + d - 0.06); g.gain.linearRampToValueAtTime(0, a + d);
      n.connect(g).connect(salida); n.start(a, 0, d);
    } else {
      for (const c of CLICS_INTRO) clic(off, salida, a + c, 0.55);
      ding(off, salida, a + INTRO.ding);
    }
  }
  // la dirección se escribe a máquina (muy flojito, por debajo de tu voz)
  const rl = rotulosDe(p).find((x) => x.tipo === 'lugar');
  if (serie && rl && p.info.lugar) {
    const [a] = rangoRotulo(p.segments, rl);
    const tl = tiemposLugar(p.info.lugar.trim(), (p.info.zona || '').trim());
    [...tl.nombre, ...tl.dir].forEach((x, k) => { if (k % 2 === 0) clic(off, salida, a + x, 0.12); });
  }

  // tu voz: limpia de graves, comprimida y un poco más alta que el resto
  const cadenaVoz = () => {
    const comp = off.createDynamicsCompressor();
    comp.threshold.value = -22; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.12;
    const hp = off.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 80;
    const g = off.createGain();
    g.gain.value = 1.6;
    hp.connect(comp).connect(g).connect(salida);
    return hp;
  };
  // un trozo de voz en su sitio (con fundidos cortos para que no haya clics)
  const sonar = (entrada: AudioNode, b: AudioBuffer, en: number, desde: number, dur: number) => {
    if (dur <= 0.05) return;
    const n = off.createBufferSource();
    n.buffer = b;
    const g = off.createGain();
    g.gain.setValueAtTime(0, en);
    g.gain.linearRampToValueAtTime(1, en + 0.015);
    g.gain.setValueAtTime(1, en + Math.max(0.02, dur - 0.06));
    g.gain.linearRampToValueAtTime(0, en + dur);
    n.connect(g).connect(entrada);
    n.start(en, desde, dur);
  };
  // lo que grabas tú encima del vídeo manda: ahí no suena la voz que lee el guion
  const cub = cubiertos(p);
  const libre = (a: number, b: number): [number, number][] => {
    let r: [number, number][] = [[a, b]];
    for (const [x, y] of cub) {
      r = r.flatMap(([u, v]): [number, number][] => (y <= u || x >= v ? [[u, v]] : [[u, Math.min(v, x)], [Math.max(u, y), v]]));
      r = r.filter(([m, n]) => n - m > 0.05);
    }
    return r;
  };
  if (p.vozMapa?.length) {
    // a trozos: cada parte del vídeo con su trozo de voz (de la grabación entera o de la parte regrabada)
    const entrada = cadenaVoz();
    for (const tr of p.vozMapa) {
      const b = tr.src === 'voz' ? voz : tr.src === 'parte' ? partes.get(tr.sec) : null;
      if (!b) continue;
      for (const [a, z] of libre(tr.en, tr.en + (tr.voz ?? tr.dur))) sonar(entrada, b, a, tr.desde + (a - tr.en), z - a);
    }
  } else if (voz && p.voz) {
    const n = off.createBufferSource();
    n.buffer = voz;
    n.connect(cadenaVoz());
    // tu voz en off empieza justo después de la intro
    const finVoz = r0.tomas ? r0.tomas[0] : total;
    n.start(introFin, p.voz.offset, Math.max(0, finVoz - introFin));
  }
  if (p.tomas?.length) {
    const entrada = cadenaVoz();
    for (const t of p.tomas) { const b = tomas.get(t.archivo); if (b) sonar(entrada, b, t.en, t.desde, Math.min(t.dur, b.duration - t.desde)); }
  }

  const r = rangos(p.segments);

  // música de fondo, bajita; baja más mientras hablas y se corta en el pitido de las tomas falsas
  const m = p.musica ?? (serie ? MUSICA0 : { ...MUSICA0, on: false });
  const finMus = r.tomas ? r.tomas[0] : total;
  if (m.on && finMus > 1) {
    const buf = (m.propia && propia) ? propia : await musicaPara(p, finMus);
    const n = off.createBufferSource();
    n.buffer = buf;
    n.loop = buf.duration < finMus;
    const g = off.createGain();
    const dichas = palabrasVoz(p);
    const hayVoz = dichas.length > 0;
    const alto = (hayVoz ? 0.2 : 0.3) * m.vol, bajo = 0.09 * m.vol;
    // la música entra después de la intro (la intro suena tal cual, como en el Día 1)
    g.gain.setValueAtTime(0, 0);
    g.gain.setValueAtTime(0, introFin);
    g.gain.linearRampToValueAtTime(alto, introFin + 0.4);
    if (hayVoz) {
      // tramos con voz (uniendo pausas cortas)
      const tramos: [number, number][] = [];
      for (const w of dichas) {
        const a = Math.max(introFin + 0.4, w.a - 0.12), b = w.b + 0.3;
        const u = tramos[tramos.length - 1];
        if (u && a <= u[1] + 0.35) u[1] = Math.max(u[1], b); else tramos.push([a, b]);
      }
      for (const [a, b] of tramos) {
        if (a >= finMus - 0.5) break;
        g.gain.setValueAtTime(alto, a);
        g.gain.linearRampToValueAtTime(bajo, a + 0.12);
        g.gain.setValueAtTime(bajo, Math.min(b, finMus - 0.5));
        g.gain.linearRampToValueAtTime(alto, Math.min(b + 0.25, finMus - 0.45));
      }
    }
    g.gain.setValueAtTime(alto, Math.max(introFin + 0.5, finMus - 0.45));
    g.gain.linearRampToValueAtTime(0, finMus);
    n.connect(g).connect(salida);
    n.start(0);
    n.stop(finMus + 0.05);
  }

  // pitido de las tomas falsas
  if (serie && r.tomas) {
    const o = off.createOscillator();
    o.frequency.value = 1000;
    const g = off.createGain();
    const a = r.tomas[0];
    // el pitido, como en el Día 1: fuerte y de medio segundo
    g.gain.setValueAtTime(0, a);
    g.gain.linearRampToValueAtTime(0.32, a + 0.01);
    g.gain.setValueAtTime(0.32, a + 0.55);
    g.gain.linearRampToValueAtTime(0, a + 0.57);
    o.connect(g).connect(salida);
    o.start(a); o.stop(a + 0.6);
  }
  const buf = await off.startRendering();
  // recorte suave de los picos que se escapen al limitador (si subes mucho un clip, que no cruja)
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const v = d[i], av = Math.abs(v);
      if (av > 0.9) d[i] = Math.sign(v) * (0.9 + 0.09 * Math.tanh((av - 0.9) / 0.09));
    }
  }
  return buf;
}
