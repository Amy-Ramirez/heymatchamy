// Mezcla final de audio: sonido de los clips (bajo), tu voz, y el pitido de las tomas falsas.
import type { Project } from '../types';
import { abrir, audioClip, type Abierto } from './media';
import { duracionTotal, rangos } from './autoedit';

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
  p: Project, blobs: Map<string, Blob>, voz: AudioBuffer | null,
): Promise<AudioBuffer> {
  const total = duracionTotal(p.segments);
  const off = new OfflineAudioContext(2, Math.ceil(total * SR) + 1, SR);
  const abiertos = new Map<string, Abierto>();
  let t = 0;
  for (const s of p.segments) {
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
          n.connect(g).connect(off.destination);
          n.start(t, 0, s.dur);
        }
      }
    }
    t += s.dur;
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
    n.connect(hp).connect(comp).connect(g).connect(off.destination);
    const r = rangos(p.segments);
    const finVoz = r.tomas ? r.tomas[0] : total;
    n.start(0, p.voz.offset, Math.max(0, finVoz));
  }

  // pitido de las tomas falsas
  const r = rangos(p.segments);
  if (r.tomas) {
    const o = off.createOscillator();
    o.frequency.value = 1000;
    const g = off.createGain();
    const a = r.tomas[0];
    g.gain.setValueAtTime(0, a);
    g.gain.linearRampToValueAtTime(0.22, a + 0.01);
    g.gain.setValueAtTime(0.22, a + 0.4);
    g.gain.linearRampToValueAtTime(0, a + 0.42);
    o.connect(g).connect(off.destination);
    o.start(a); o.stop(a + 0.45);
  }
  return off.startRendering();
}
