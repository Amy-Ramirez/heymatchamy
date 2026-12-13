// Lectura de vídeos con Mediabunny (decodifica fotograma a fotograma en el móvil).
import { Input, BlobSource, ALL_FORMATS, CanvasSink, AudioBufferSink, EncodedPacketSink, type EncodedPacket } from 'mediabunny';

export interface Abierto {
  input: Input;
  dur: number;
  w: number;
  h: number;
  hasAudio: boolean;
  video: NonNullable<Awaited<ReturnType<Input['getPrimaryVideoTrack']>>>;
  audio: Awaited<ReturnType<Input['getPrimaryAudioTrack']>>;
}

export async function abrir(blob: Blob): Promise<Abierto> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  if (!video) throw new Error('El archivo no tiene vídeo');
  const audio = await input.getPrimaryAudioTrack();
  const dur = await input.computeDuration();
  let w = video.displayWidth, h = video.displayHeight;
  return { input, dur, w, h, hasAudio: !!audio && (await audio.canDecode()), video, audio };
}

/**
 * Un audio entero (p. ej. lo que grabas con el micrófono), leído con el mismo lector que el sonido de tus clips.
 * Sirve cuando Safari no sabe leerlo (o lo lee a medias).
 */
export async function audioCompleto(blob: Blob): Promise<AudioBuffer | null> {
  let input: Input | null = null;
  try {
    input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const pista = await input.getPrimaryAudioTrack();
    if (!pista || !(await pista.canDecode())) return null;
    const trozos: { b: AudioBuffer; t: number }[] = [];
    for await (const { buffer, timestamp } of new AudioBufferSink(pista).buffers()) trozos.push({ b: buffer, t: timestamp });
    if (!trozos.length) return null;
    const sr = trozos[0].b.sampleRate;
    const fin = Math.max(...trozos.map((x) => Math.max(0, x.t) + x.b.duration));
    const out = new AudioBuffer({ length: Math.max(1, Math.ceil(fin * sr)), numberOfChannels: 1, sampleRate: sr });
    const d = out.getChannelData(0);
    for (const { b, t } of trozos) {
      const o = Math.round(Math.max(0, t) * sr), chs = Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));
      for (let i = 0; i < b.length && o + i < d.length; i++) { let s = 0; for (const ch of chs) s += ch[i]; d[o + i] = s / chs.length; }
    }
    return out;
  } catch { return null; } finally { (input as any)?.dispose?.(); }
}

/** Devuelve fotogramas pequeños en los instantes pedidos. */
export async function* fotogramas(a: Abierto, tiempos: number[], ancho = 224) {
  const sink = new CanvasSink(a.video, { width: ancho, poolSize: 2 });
  for await (const c of sink.canvasesAtTimestamps(tiempos)) yield c;
}

/**
 * Rápido: decodifica solo los fotogramas clave más cercanos a los instantes pedidos.
 * Un vídeo del iPhone tiene uno cada ~1 s; ir a un instante cualquiera obliga a decodificar
 * todos los anteriores hasta el clave, así que esto es 10–30 veces más rápido.
 * Devuelve null si el navegador no puede (entonces se usa el método normal).
 */
export async function fotogramasClave(a: Abierto, tiempos: number[], ancho = 224): Promise<{ t: number; c: HTMLCanvasElement; mov?: number }[] | null> {
  let dec: VideoDecoder | null = null;
  try {
    if (typeof VideoDecoder === 'undefined') return null;
    const cfg = await a.video.getDecoderConfig();
    if (!cfg || !(await VideoDecoder.isConfigSupported(cfg)).supported) return null;
    const sink = new EncodedPacketSink(a.video);
    const paquetes: EncodedPacket[] = [];
    const vistos = new Set<number>();
    for (const t of tiempos) {
      const p = (await sink.getKeyPacket(t, { verifyKeyPackets: true })) ?? (await sink.getFirstPacket());
      if (p && !vistos.has(p.timestamp)) { vistos.add(p.timestamp); paquetes.push(p); }
    }
    // muy pocos fotogramas clave (algunos vídeos solo tienen uno): mejor el método normal
    if (paquetes.length < Math.min(3, tiempos.length)) return null;
    let salida: VideoFrame[] = [];
    let fallo: unknown = null;
    dec = new VideoDecoder({ output: (f) => { salida.push(f); }, error: (e) => { fallo = e; } });
    dec.configure(cfg);
    const out: { t: number; c: HTMLCanvasElement; mov?: number }[] = [];
    const rot = a.video.rotation;
    const gira = rot === 90 || rot === 270;
    const pintar = (f: VideoFrame, ancho2: number) => {
      const fw = f.displayWidth, fh = f.displayHeight;
      const dw = gira ? fh : fw, dh = gira ? fw : fh;
      const c = document.createElement('canvas');
      c.width = ancho2; c.height = Math.max(1, Math.round(ancho2 * dh / dw));
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.translate(c.width / 2, c.height / 2);
      x.rotate((rot * Math.PI) / 180);
      const w = gira ? c.height : c.width, h = gira ? c.width : c.height;
      x.drawImage(f, -w / 2, -h / 2, w, h);
      return c;
    };
    const gris = (c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const g = new Float32Array(d.length / 4);
      for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      return g;
    };
    for (const p of paquetes) {
      // el fotograma clave y ~0,15 s después: la diferencia dice cuánto se mueve de verdad la escena
      dec.decode(p.toEncodedVideoChunk());
      let q: EncodedPacket | null = p;
      for (let k = 0; k < 4 && q; k++) {
        q = await sink.getNextPacket(q);
        if (q && !q.type.startsWith('key')) dec.decode(q.toEncodedVideoChunk()); else break;
      }
      await dec.flush();
      if (fallo) throw fallo;
      const fs = salida.sort((x, y) => x.timestamp - y.timestamp);
      salida = [];
      if (!fs.length) continue;
      const f0 = fs[0], f1 = fs[fs.length - 1];
      const c = pintar(f0, ancho);
      let mov: number | undefined;
      if (f1 !== f0) {
        const g0 = gris(pintar(f0, 48)), g1 = gris(pintar(f1, 48));
        let s = 0;
        for (let i = 0; i < g0.length; i++) s += Math.abs(g0[i] - g1[i]);
        mov = Math.min(1, s / g0.length / 60); // ~0,15 típico; >0,3 = mucho movimiento
      }
      for (const f of fs) f.close();
      out.push({ t: p.timestamp, c, mov });
    }
    return out.length ? out : null;
  } catch (e) {
    console.warn('[analisis] fotogramas clave no disponibles, uso el método normal', e);
    return null;
  } finally {
    // libera el decodificador de vídeo del iPhone siempre, aunque falle
    try { if (dec && dec.state !== 'closed') dec.close(); } catch { /* */ }
  }
}

/** Sonido del clip entre a y b, mezclado a mono y remuestreado. */
export async function audioMono(a: Abierto, desde: number, hasta: number, sr = 16000): Promise<Float32Array> {
  if (!a.audio || !a.hasAudio) return new Float32Array(Math.round((hasta - desde) * sr));
  const sink = new AudioBufferSink(a.audio);
  const trozos: AudioBuffer[] = [];
  let t0 = -1;
  for await (const { buffer, timestamp } of sink.buffers(desde, hasta)) {
    if (t0 < 0) t0 = timestamp;
    trozos.push(buffer);
  }
  if (!trozos.length) return new Float32Array(Math.round((hasta - desde) * sr));
  const srcSr = trozos[0].sampleRate;
  const total = trozos.reduce((s, b) => s + b.length, 0);
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(total / srcSr * sr)), sr);
  let t = 0;
  for (const b of trozos) {
    const n = off.createBufferSource();
    n.buffer = b;
    n.connect(off.destination);
    n.start(t);
    t += b.duration;
  }
  const r = await off.startRendering();
  const pre = Math.max(0, Math.round((desde - t0) * sr));
  return r.getChannelData(0).slice(pre, pre + Math.round((hasta - desde) * sr));
}

/** AudioBuffer estéreo 48 kHz del clip entre a y b (para la mezcla final). */
export async function audioClip(a: Abierto, desde: number, hasta: number): Promise<AudioBuffer | null> {
  if (!a.audio || !a.hasAudio) return null;
  const sink = new AudioBufferSink(a.audio);
  const trozos: { b: AudioBuffer; t: number }[] = [];
  for await (const { buffer, timestamp } of sink.buffers(desde, hasta)) trozos.push({ b: buffer, t: timestamp });
  if (!trozos.length) return null;
  const sr = 48000;
  const off = new OfflineAudioContext(2, Math.max(1, Math.ceil((hasta - desde) * sr)), sr);
  for (const { b, t } of trozos) {
    const n = off.createBufferSource();
    n.buffer = b;
    n.connect(off.destination);
    const cuando = t - desde;
    if (cuando >= 0) n.start(cuando);
    else n.start(0, -cuando);
  }
  return off.startRendering();
}
