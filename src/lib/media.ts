// Lectura de vídeos con Mediabunny (decodifica fotograma a fotograma en el móvil).
import { Input, BlobSource, ALL_FORMATS, CanvasSink, AudioBufferSink } from 'mediabunny';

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

/** Devuelve fotogramas pequeños en los instantes pedidos. */
export async function* fotogramas(a: Abierto, tiempos: number[], ancho = 224) {
  const sink = new CanvasSink(a.video, { width: ancho, poolSize: 2 });
  for await (const c of sink.canvasesAtTimestamps(tiempos)) yield c;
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
