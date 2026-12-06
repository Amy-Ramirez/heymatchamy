// Mezcla final de audio: sonido de los clips (bajo), tu voz, y el pitido de las tomas falsas.
import type { Musica, Project } from '../types';
import { abrir, audioClip, type Abierto } from './media';
import { duracionTotal, rangos } from './autoedit';
import { generarMusica } from './musica';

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
  const ac = new (window.AudioContext || (window as any).webkitAudioContext)();
  try { return await ac.decodeAudioData(await blob.arrayBuffer()); } finally { ac.close(); }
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
): Promise<AudioBuffer> {
  const total = duracionTotal(p.segments);
  const off = new OfflineAudioContext(2, Math.ceil(total * SR) + 1, SR);
  // limitador final: puedes subir mucho el sonido de un clip (p. ej. la parte graciosa) sin que se distorsione
  const salida = off.createDynamicsCompressor();
  salida.threshold.value = -2; salida.knee.value = 2; salida.ratio.value = 20; salida.attack.value = 0.002; salida.release.value = 0.12;
  salida.connect(off.destination);
  const abiertos = new Map<string, Abierto>();
  const ultimo = new Map<string, number>();
  p.segments.forEach((s, k) => ultimo.set(s.clipId, k));
  let t = 0;
  for (const [si, s] of p.segments.entries()) {
    const lento = Math.abs(s.speed - 1) > 0.05;
    if (s.clipVol > 0 && !lento) {
      const b = blobs.get(s.clipId);
      if (b) {
        let a = abiertos.get(s.clipId);
        if (!a) { a = await abrir(b); abiertos.set(s.clipId, a); }
        const buf = await audioClip(a, s.start, s.start + s.dur);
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
    if (ultimo.get(s.clipId) === si) { abiertos.get(s.clipId)?.input.dispose?.(); abiertos.delete(s.clipId); }
  }
  for (const a of abiertos.values()) a.input.dispose?.();

  if (voz && p.voz) {
    const n = off.createBufferSource();
    n.buffer = voz;
    const comp = off.createDynamicsCompressor();
    comp.threshold.value = -22; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.12;
    const hp = off.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 80;
    const g = off.createGain();
    g.gain.value = 1.6;
    n.connect(hp).connect(comp).connect(g).connect(salida);
    const r = rangos(p.segments);
    const finVoz = r.tomas ? r.tomas[0] : total;
    n.start(0, p.voz.offset, Math.max(0, finVoz));
  }

  const r = rangos(p.segments);

  // música de fondo, bajita; baja más mientras hablas y se corta en el pitido de las tomas falsas
  const m = p.musica ?? MUSICA0;
  const finMus = r.tomas ? r.tomas[0] : total;
  if (m.on && finMus > 1) {
    const buf = (m.propia && propia) ? propia : await musicaPara(p, finMus);
    const n = off.createBufferSource();
    n.buffer = buf;
    n.loop = buf.duration < finMus;
    const g = off.createGain();
    const hayVoz = !!(voz && p.voz && p.palabras.length);
    const alto = (hayVoz ? 0.2 : 0.3) * m.vol, bajo = 0.09 * m.vol;
    g.gain.setValueAtTime(0, 0);
    g.gain.linearRampToValueAtTime(alto, 0.4);
    if (hayVoz) {
      // tramos con voz (uniendo pausas cortas)
      const tramos: [number, number][] = [];
      for (const w of p.palabras) {
        const a = Math.max(0.4, w.a - 0.12), b = w.b + 0.3;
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
    g.gain.setValueAtTime(alto, Math.max(0.5, finMus - 0.45));
    g.gain.linearRampToValueAtTime(0, finMus);
    n.connect(g).connect(salida);
    n.start(0);
    n.stop(finMus + 0.05);
  }

  // pitido de las tomas falsas
  if (r.tomas) {
    const o = off.createOscillator();
    o.frequency.value = 1000;
    const g = off.createGain();
    const a = r.tomas[0];
    g.gain.setValueAtTime(0, a);
    g.gain.linearRampToValueAtTime(0.22, a + 0.01);
    g.gain.setValueAtTime(0.22, a + 0.4);
    g.gain.linearRampToValueAtTime(0, a + 0.42);
    o.connect(g).connect(salida);
    o.start(a); o.stop(a + 0.45);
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
