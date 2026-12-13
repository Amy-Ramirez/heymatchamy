// Grabar tu voz sin perderla: se graba a la vez de dos formas, comprimida (la de siempre) y en crudo.
// En el iPhone, a veces la comprimida no se puede leer o sale casi vacía; entonces se usa la cruda,
// que no hace falta leer (ya son las muestras del micrófono).
import { decodificar } from './audio';

export interface Grabado {
  blob: Blob | null;
  buf: AudioBuffer | null;
  /** segundos que has estado grabando */
  seg: number;
  /** volumen más alto (0–1): casi 0 es que el micrófono ha grabado en silencio */
  pico: number;
  /** qué ha pasado, en corto, por si algo falla */
  diag: string;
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
      const srMic = this.stream.getAudioTracks()[0]?.getSettings?.().sampleRate;
      let ac: AudioContext;
      try { ac = srMic ? new AC({ sampleRate: srMic }) : new AC(); } catch { ac = new AC(); }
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
        let blob: Blob | null = null, buf: AudioBuffer | null = null;
        if (this.trozos.length) {
          blob = new Blob(this.trozos, { type: this.tipo });
          buf = await decodificar(blob).catch((e) => { this.notas.push('leer: ' + (e as Error).message); return null; });
        }
        const crudo = this.bufCrudo();
        const dComp = buf?.duration ?? 0, dCrudo = crudo?.duration ?? 0;
        // la comprimida no vale (o se ha quedado corta): la cruda
        if (crudo && dCrudo >= 0.3 && (!buf || dComp < Math.min(seg, dCrudo) - 0.5)) { buf = crudo; blob = aWav(crudo); }
        const pico = buf ? picoDe(buf) : 0;
        const diag = `${seg.toFixed(1)} s grabando · comprimida ${dComp.toFixed(1)} s (${Math.round((this.trozos.reduce((s, x) => s + x.size, 0)) / 1024)} KB) · cruda ${dCrudo.toFixed(1)} s · micro ${estadoMic}${this.notas.length ? ' · ' + this.notas.join(' · ') : ''}`;
        ok({ blob, buf, seg, pico, diag });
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

function picoDe(b: AudioBuffer) {
  let p = 0;
  for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i += 4) { const v = Math.abs(d[i]); if (v > p) p = v; } }
  return p;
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
