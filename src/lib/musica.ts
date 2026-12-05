// Música de fondo generada en el móvil: lo-fi, bossa o chill. Es original cada vez (nadie tiene
// sus derechos), así que TikTok e Instagram no la silencian por copyright.
import type { Musica } from '../types';

export const SR = 48000;

export const ESTILOS: { id: Musica['estilo']; nombre: string }[] = [
  { id: 'lofi', nombre: '☕ Lo-fi' },
  { id: 'bossa', nombre: '🌿 Bossa' },
  { id: 'chill', nombre: '☁️ Chill' },
];

/** Aleatorio con semilla: la misma semilla da siempre la misma canción. */
function rng(semilla: number) {
  let a = semilla >>> 0 || 1;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const nota = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// Progresiones jazz suaves (grados en semitonos desde la tónica; acordes de 4 notas con 7ª)
const PROGRESIONES: number[][][] = [
  [[0, 4, 7, 11], [9, 12, 16, 19], [2, 5, 9, 12], [7, 11, 14, 17]],    // Imaj7 vi7 ii7 V7
  [[5, 9, 12, 16], [4, 7, 11, 14], [2, 5, 9, 12], [0, 4, 7, 11]],      // IVmaj7 iii7 ii7 Imaj7
  [[2, 5, 9, 12], [7, 11, 14, 17], [0, 4, 7, 11], [0, 4, 7, 11]],      // ii V I I
  [[9, 12, 16, 19], [5, 9, 12, 16], [0, 4, 7, 11], [7, 11, 14, 17]],   // vi IV I V
  [[0, 4, 7, 11], [5, 9, 12, 16], [4, 7, 11, 14], [9, 12, 16, 19]],
];
const PENTA = [0, 2, 4, 7, 9];

export async function generarMusica(dur: number, m: Musica): Promise<AudioBuffer> {
  const r = rng(m.semilla * 7919 + m.estilo.length);
  const len = Math.max(1, Math.ceil((dur + 0.5) * SR));
  const ac = new OfflineAudioContext(2, len, SR);
  const bpm = m.estilo === 'lofi' ? 76 + Math.floor(r() * 12) : m.estilo === 'bossa' ? 118 + Math.floor(r() * 14) : 68 + Math.floor(r() * 10);
  const negra = 60 / bpm;
  const compas = negra * 4;
  const tonica = 50 + Math.floor(r() * 7); // re–la grave
  const prog = PROGRESIONES[Math.floor(r() * PROGRESIONES.length)];

  // cadena de salida: filtro (sonido "cálido") + compresor suave
  const master = ac.createGain();
  master.gain.value = 0.9;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = m.estilo === 'lofi' ? 3800 : 7000;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -18; comp.ratio.value = 3;
  master.connect(lp).connect(comp).connect(ac.destination);

  // ruido reutilizable (caja, platillos, vinilo)
  const ruido = ac.createBuffer(1, SR * 2, SR);
  const rd = ruido.getChannelData(0);
  for (let i = 0; i < rd.length; i++) rd[i] = Math.random() * 2 - 1;

  const piano = (f: number, t: number, d: number, v: number, pan = 0) => {
    // piano eléctrico: seno + un poco de FM, ataque suave y caída larga
    const o = ac.createOscillator(); o.frequency.value = f;
    const mod = ac.createOscillator(); mod.frequency.value = f * 2;
    const mg = ac.createGain(); mg.gain.value = f * 0.6;
    mod.connect(mg).connect(o.frequency);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.012);
    g.gain.exponentialRampToValueAtTime(v * 0.35, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0005, t + d + 0.6);
    const p = ac.createStereoPanner(); p.pan.value = pan;
    o.connect(g).connect(p).connect(master);
    o.start(t); mod.start(t); o.stop(t + d + 0.7); mod.stop(t + d + 0.7);
  };
  const pad = (f: number, t: number, d: number, v: number) => {
    const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = (r() - 0.5) * 12;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + d * 0.35);
    g.gain.linearRampToValueAtTime(0, t + d);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + d + 0.05);
  };
  const bajo = (f: number, t: number, d: number, v: number) => {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + d + 0.05);
  };
  const bombo = (t: number, v: number) => {
    const o = ac.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const g = ac.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.4);
  };
  const ruidoCorto = (t: number, d: number, v: number, tipo: BiquadFilterType, f: number) => {
    const s = ac.createBufferSource(); s.buffer = ruido;
    const fl = ac.createBiquadFilter(); fl.type = tipo; fl.frequency.value = f;
    const g = ac.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(fl).connect(g).connect(master);
    s.start(t, r() * 1.5); s.stop(t + d + 0.02);
  };

  const swing = m.estilo === 'lofi' ? 0.09 : 0;
  for (let c = 0, t0 = 0.05; t0 < dur; c++, t0 += compas) {
    const ac7 = prog[c % prog.length].map((x) => tonica + 12 + x);
    const raiz = tonica - 12 + prog[c % prog.length][0];
    if (m.estilo === 'chill') {
      ac7.forEach((x, k) => pad(nota(x), t0, compas + 0.2, 0.05 - k * 0.006));
      piano(nota(ac7[0] + 12), t0, compas * 0.8, 0.05, -0.2);
      bajo(nota(raiz), t0, compas * 0.9, 0.22);
      if (c % 2 === 1) bombo(t0, 0.25);
    } else if (m.estilo === 'lofi') {
      // acorde al principio y un recuerdo a contratiempo
      ac7.forEach((x, k) => piano(nota(x), t0 + k * 0.012, negra * 2.5, 0.07, (k - 1.5) * 0.25));
      if (r() < 0.6) ac7.slice(1).forEach((x, k) => piano(nota(x), t0 + negra * 2.5 + swing, negra, 0.04, (k - 1) * 0.3));
      bajo(nota(raiz), t0, negra * 1.8, 0.28);
      bajo(nota(raiz + 7), t0 + negra * 2.5 + swing, negra, 0.2);
      bombo(t0, 0.55); bombo(t0 + negra * 2.5 + swing, 0.4);
      ruidoCorto(t0 + negra, 0.18, 0.13, 'bandpass', 1800);
      ruidoCorto(t0 + negra * 3, 0.18, 0.13, 'bandpass', 1800);
      for (let k = 0; k < 8; k++) ruidoCorto(t0 + k * negra / 2 + (k % 2 ? swing : 0), 0.04, k % 2 ? 0.025 : 0.04, 'highpass', 7000);
    } else {
      // bossa: bajo en 1 y 3 con quinta, acordes sincopados, rim y shaker
      const sinc = [0, 1.5, 2.5, 3.5];
      for (const s of sinc) ac7.forEach((x, k) => piano(nota(x), t0 + s * negra + k * 0.01, negra * 0.6, 0.045, (k - 1.5) * 0.2));
      bajo(nota(raiz), t0, negra * 1.4, 0.26); bajo(nota(raiz + 7), t0 + negra * 1.5, negra * 0.5, 0.18);
      bajo(nota(raiz + 7), t0 + negra * 2, negra * 1.4, 0.22); bajo(nota(raiz), t0 + negra * 3.5, negra * 0.5, 0.18);
      for (const s of [0, 1.5, 3]) ruidoCorto(t0 + s * negra, 0.05, 0.08, 'bandpass', 2600);
      for (let k = 0; k < 8; k++) ruidoCorto(t0 + k * negra / 2, 0.05, k % 2 ? 0.03 : 0.02, 'highpass', 6000);
    }
    // melodía: notas sueltas de la escala pentatónica, muy de vez en cuando
    for (let k = 0; k < 4; k++) if (r() < (m.estilo === 'chill' ? 0.3 : 0.22)) {
      piano(nota(tonica + 24 + PENTA[Math.floor(r() * PENTA.length)]), t0 + k * negra + (k % 2 ? swing : 0), negra * 0.9, 0.035, 0.3);
    }
  }
  // crujido de vinilo (solo lo-fi)
  if (m.estilo === 'lofi') {
    const s = ac.createBufferSource(); s.buffer = ruido; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3000; f.Q.value = 0.6;
    const g = ac.createGain(); g.gain.value = 0.012;
    s.connect(f).connect(g).connect(ac.destination);
    s.start(0); s.stop(dur + 0.5);
    for (let t = 0; t < dur; t += 0.05 + r() * 0.4) ruidoCorto(t, 0.004, 0.05 + r() * 0.08, 'highpass', 2000);
  }
  return ac.startRendering();
}
