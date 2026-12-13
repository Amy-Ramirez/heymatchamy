// Grabar tu voz sin perderla: se graba a la vez de dos formas, comprimida (la de siempre) y en crudo.
// En el iPhone, a veces la comprimida no se puede leer, sale casi vacía o en silencio: se usa la que
// de verdad tenga tu voz. Si ninguna la tiene, se dice claro (nunca se guarda un silencio sin avisar).
import { decodificar } from './audio';
import { audioCompleto } from './media';

export interface Grabado {
  blob: Blob | null;
  buf: AudioBuffer | null;
  /** segundos que has estado grabando */
  seg: number;
  /** volumen más alto (0–1): casi 0 es que el micrófono ha grabado en silencio */
  pico: number;
  /** no se oye tu voz en ninguna de las dos formas */
  silencio: boolean;
  /** cómo se oye, para enseñártelo: «bien», «flojito» o «nada» */
  nivel: 'bien' | 'flojito' | 'nada';
  /** qué ha pasado, en corto, por si algo falla */
  diag: string;
}

const AC = () => window.AudioContext || (window as any).webkitAudioContext;
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** ¿Llega algo de sonido por el micrófono? Si no se puede saber, se da por bueno. */
async function oyeAlgo(s: MediaStream, ms = 1200): Promise<boolean> {
  const pista = s.getAudioTracks()[0];
  if (!pista || pista.readyState !== 'live') return false;
  let ac: AudioContext | null = null;
  try {
    ac = new (AC())();
    await ac.resume().catch(() => {});
    const an = ac.createAnalyser();
    an.fftSize = 2048;
    ac.createMediaStreamSource(s).connect(an);
    const d = new Float32Array(an.fftSize);
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      await dormir(100);
      an.getFloatTimeDomainData(d);
      for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 1e-5) return true;
    }
    // un micrófono de verdad nunca da ceros exactos: si el sonido corre y solo hay ceros, no llega nada
    return ac.state !== 'running';
  } catch { return true; } finally { ac?.close().catch(() => {}); }
}

/**
 * Abre el micrófono y comprueba que llega sonido. En el iPhone a veces llega en silencio
 * (sobre todo en la app de la pantalla de inicio al volver a abrirla): se cierra y se abre de otra forma.
 */
export async function abrirMicrofono(): Promise<{ stream: MediaStream; oye: boolean; diag: string }> {
  const formas: [string, MediaStreamConstraints][] = [
    ['normal', { audio: true }],
    ['sin eco', { audio: { echoCancellation: false, noiseSuppression: true } }],
    ['normal otra vez', { audio: true }],
  ];
  const notas: string[] = [];
  let ultimo: MediaStream | null = null;
  for (const [i, [nombre, c]] of formas.entries()) {
    const s = await navigator.mediaDevices.getUserMedia(c);
    const pista = s.getAudioTracks()[0];
    const oye = await oyeAlgo(s);
    notas.push(`${nombre}: ${oye ? 'se oye' : 'silencio'}${pista?.muted ? ' (silenciado)' : ''}`);
    if (oye) return { stream: s, oye: true, diag: notas.join(' · ') };
    // se cierra antes de abrirlo de otra forma (con los dos abiertos el iPhone deja los dos en silencio)
    if (i < formas.length - 1) { s.getTracks().forEach((x) => x.stop()); await dormir(300); } else ultimo = s;
  }
  return { stream: ultimo!, oye: false, diag: notas.join(' · ') };
}

/** En el iPhone: decir que vamos a grabar (y volver a lo normal al acabar). */
export function sesionGrabar(si: boolean) {
  try { const ses = (navigator as any).audioSession; if (ses) ses.type = si ? 'play-and-record' : 'auto'; } catch { /* */ }
}

export class Grabadora {
  private m: MediaRecorder | null = null;
  private trozos: Blob[] = [];
  private tipo = '';
  private ac: AudioContext | null = null;
  private crudo: Float32Array[] = [];
  private sr = 48000;
  private capturando = false;
  private t0 = 0;
  private notas: string[] = [];
  private cerrada: Promise<Grabado> | null = null;

  private stream: MediaStream;
  constructor(stream: MediaStream) { this.stream = stream; }

  /** Empieza a grabar y avisa (una vez) en cuanto está grabando de verdad. */
  empezar(alEmpezar: () => void) {
    let avisado = false;
    const avisar = () => { if (avisado) return; avisado = true; this.t0 = performance.now(); this.capturando = true; alEmpezar(); };
    // en crudo: las muestras del micrófono tal cual
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const ac: AudioContext = new AC();
      const src = ac.createMediaStreamSource(this.stream);
      const sp = ac.createScriptProcessor(4096, 1, 1);
      const cero = ac.createGain(); cero.gain.value = 0; // no se oye por el altavoz
      sp.onaudioprocess = (e) => { if (this.capturando) this.crudo.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
      src.connect(sp); sp.connect(cero); cero.connect(ac.destination);
      ac.resume().catch(() => {});
      this.ac = ac; this.sr = ac.sampleRate;
    } catch (e) { this.notas.push('crudo: ' + (e as Error).message); }
    // comprimida (la de siempre)
    try {
      this.tipo = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
      const m = new MediaRecorder(this.stream, { mimeType: this.tipo });
      m.ondataavailable = (e) => { if (e.data?.size) this.trozos.push(e.data); };
      m.onstart = avisar;
      m.start();
      this.m = m;
      // si el iPhone tarda en avisar de que ha empezado, no se espera más
      setTimeout(avisar, 1500);
    } catch (e) { this.notas.push('grabadora: ' + (e as Error).message); avisar(); }
  }

  get grabando() { return this.capturando; }

  /** Para y devuelve lo grabado (la mejor de las dos formas). Se puede llamar varias veces. */
  parar(): Promise<Grabado> {
    if (this.cerrada) return this.cerrada;
    this.cerrada = new Promise<Grabado>((ok) => {
      const fin = async () => {
        const seg = this.t0 ? (performance.now() - this.t0) / 1000 : 0;
        this.capturando = false;
        const pista = this.stream.getAudioTracks()[0];
        const estadoMic = pista ? `${pista.readyState}${pista.muted ? ', silenciado' : ''}` : 'sin micrófono';
        this.stream.getTracks().forEach((x) => x.stop());
        this.ac?.close().catch(() => {});
        // las dos formas, y se elige la que tiene tu voz
        const opciones: { via: string; blob: Blob; buf: AudioBuffer }[] = [];
        let kb = 0;
        if (this.trozos.length) {
          const comp = new Blob(this.trozos, { type: this.tipo });
          kb = Math.round(comp.size / 1024);
          let b = await decodificar(comp).catch((e) => { this.notas.push('leer: ' + (e as Error).message); return null; });
          // Safari la ha leído a medias: con el otro lector
          if (!b || b.duration < seg - 0.5) { const m = await audioCompleto(comp); if (m && m.duration > (b?.duration ?? 0)) b = m; }
          if (b) opciones.push({ via: 'comprimida', blob: comp, buf: b });
        }
        const crudo = this.bufCrudo();
        if (crudo) opciones.push({ via: 'cruda', blob: aWav(crudo), buf: crudo });
        const medidas = opciones.map((o) => ({ ...o, ...medir(o.buf) }));
        const entera = (d: number) => d >= Math.max(0.3, Math.min(seg - 0.5, seg * 0.8));
        const elegida = medidas.find((o) => entera(o.buf.duration) && o.voz)
          ?? medidas.find((o) => o.voz && o.buf.duration >= 0.3)
          ?? [...medidas].filter((o) => o.buf.duration >= 0.3).sort((x, y) => y.rms - x.rms)[0];
        const blob = elegida?.blob ?? null, buf = elegida?.buf ?? null;
        const pico = elegida?.pico ?? 0, silencio = !!elegida && !elegida.voz;
        const nivel = !elegida || silencio ? 'nada' : elegida.rms < 0.01 ? 'flojito' : 'bien';
        const diag = `${seg.toFixed(1)} s · ${medidas.map((o) => `${o.via} ${o.buf.duration.toFixed(1)} s vol ${(o.rms * 100).toFixed(1)}`).join(' · ') || 'nada grabado'} · ${kb} KB · micro ${estadoMic}${elegida ? ' · uso ' + elegida.via : ''}${this.notas.length ? ' · ' + this.notas.join(' · ') : ''}`;
        ok({ blob, buf, seg, pico, silencio, nivel, diag });
      };
      if (this.m && this.m.state !== 'inactive') {
        this.m.onstop = () => { fin(); };
        try { this.m.stop(); } catch { fin(); }
      } else fin();
    });
    return this.cerrada;
  }

  /** Para sin quedarse con nada (al cancelar la cuenta atrás). */
  cancelar() {
    this.capturando = false;
    try { if (this.m && this.m.state !== 'inactive') this.m.stop(); } catch { /* */ }
    this.stream.getTracks().forEach((x) => x.stop());
    this.ac?.close().catch(() => {});
  }

  private bufCrudo(): AudioBuffer | null {
    const n = this.crudo.reduce((s, x) => s + x.length, 0);
    if (!n) return null;
    try {
      const b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: this.sr });
      const d = b.getChannelData(0);
      let o = 0;
      for (const x of this.crudo) { d.set(x, o); o += x.length; }
      return b;
    } catch (e) { this.notas.push('crudo: ' + (e as Error).message); return null; }
  }
}

/** Volumen de una grabación: el más alto y el medio. Por debajo de esto no hay voz (silencio o solo ruido). */
function medir(b: AudioBuffer) {
  let pico = 0, s = 0, n = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i += 4) { const v = Math.abs(d[i]); if (v > pico) pico = v; s += v * v; n++; }
  }
  const rms = Math.sqrt(s / Math.max(1, n));
  return { pico, rms, voz: pico > 0.03 || rms > 0.004 };
}

/** WAV de 16 bits, una pista (lo que se guarda cuando se usa la grabación en crudo). */
function aWav(b: AudioBuffer): Blob {
  const x = b.getChannelData(0), sr = b.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + x.length * 2));
  const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); out.setUint32(4, 36 + x.length * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  txt(36, 'data'); out.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) { const v = Math.max(-1, Math.min(1, x[i])); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
