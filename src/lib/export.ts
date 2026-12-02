// Exporta el MP4 final (1080x1920, 30 fps, H.264 + AAC), sin marcas de agua.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, CanvasSink, canEncodeAudio } from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';
import type { Project } from '../types';
import { abrir, type Abierto } from './media';
import { W, H, dibujarPlano, dibujarCapas, grupos } from './render';
import { duracionTotal } from './autoedit';

export const FPS = 30;

export async function exportar(
  p: Project, blobs: Map<string, Blob>, mezcla: AudioBuffer, prog: (f: number, msg: string) => void,
): Promise<Blob> {
  if (!(await canEncodeAudio('aac'))) registerAacEncoder(); // iPhone antiguo: codificador AAC propio

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: false })!;

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: 9_000_000, keyFrameInterval: 1 });
  const audio = new AudioBufferSource({ codec: 'aac', bitrate: 192_000 });
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(audio);
  await output.start();

  const total = duracionTotal(p.segments);
  const nTotal = Math.round(total * FPS);
  const gs = grupos(p.palabras);
  const abiertos = new Map<string, Abierto>();
  let n = 0;
  let t0 = 0;
  for (const s of p.segments) {
    const b = blobs.get(s.clipId);
    if (!b) continue;
    let a = abiertos.get(s.clipId);
    if (!a) { a = await abrir(b); abiertos.set(s.clipId, a); }
    const ancho = Math.min(a.w, 1440);
    const sink = new CanvasSink(a.video, { width: ancho, poolSize: 2 });
    const fin = Math.round((t0 + s.dur) * FPS);
    const n0 = n;
    const tiempos: number[] = [];
    for (let k = n0; k < fin; k++) tiempos.push(Math.min(a.dur - 0.02, s.start + (k / FPS - t0) * s.speed));
    let k = 0;
    for await (const wc of sink.canvasesAtTimestamps(tiempos)) {
      const t = (n0 + k) / FPS;
      if (wc) {
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
        dibujarPlano(ctx, wc.canvas as CanvasImageSource, wc.canvas.width, wc.canvas.height, s, t - t0);
      }
      dibujarCapas(ctx, p, t, gs);
      await video.add(t, 1 / FPS);
      k++; n++;
      if (n % 10 === 0) prog(n / nTotal * 0.95, `Creando el vídeo… ${Math.round(n / nTotal * 100)} %`);
    }
    t0 += s.dur;
    n = Math.max(n, fin);
  }
  for (const a of abiertos.values()) a.input.dispose?.();
  video.close();
  prog(0.96, 'Añadiendo el audio…');
  await audio.add(mezcla);
  audio.close();
  await output.finalize();
  prog(1, 'Listo');
  return new Blob([(output.target as BufferTarget).buffer!], { type: 'video/mp4' });
}
