// Exporta el MP4 final (1080x1920, 30 fps, H.264 + AAC), sin marcas de agua.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, CanvasSink, canEncodeAudio } from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';
import type { Project } from '../types';
import { abrir, type Abierto } from './media';
import { W, H, dibujarPlano, dibujarCapas, grupos, dibujarPortada } from './render';
import { palabrasDe } from './voz';
import { duracionTotal } from './autoedit';
import { archivoDe, desdeDe } from './cortes';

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
  const gs = grupos(palabrasDe(p));
  // las tomas de un mismo vídeo comparten archivo: se abre una vez
  const clips = new Map(p.clips.map((c) => [c.id, c]));
  const llave = (id: string) => { const c = clips.get(id); return c ? archivoDe(c) : id; };
  const abiertos = new Map<string, Abierto>();
  // cada vídeo se cierra en cuanto deja de hacer falta (con 26 clips abiertos el iPhone se queda sin memoria)
  const ultimo = new Map<string, number>();
  p.segments.forEach((s, k) => ultimo.set(llave(s.clipId), k));
  // último fotograma bueno: si un instante no se puede leer, se repite (nunca negro ni textos encima de textos)
  const base = document.createElement('canvas');
  base.width = W; base.height = H;
  const bctx = base.getContext('2d')!;
  bctx.fillStyle = '#000'; bctx.fillRect(0, 0, W, H);
  let n = 0;
  let t0 = 0;
  for (const [si, s] of p.segments.entries()) {
    const b = blobs.get(s.clipId);
    if (!b) { t0 += s.dur; continue; }
    const k0 = llave(s.clipId);
    let a = abiertos.get(k0);
    if (!a) { a = await abrir(b); abiertos.set(k0, a); }
    const ancho = Math.min(a.w, 1440);
    // dónde empieza la toma en su archivo; nunca se pasa a la toma de después (se queda en su último fotograma)
    const c = clips.get(s.clipId), d = desdeDe(c), finToma = c ? d + c.dur - 0.04 : Infinity;
    const sink = new CanvasSink(a.video, { width: ancho, poolSize: 2 });
    const fin = Math.round((t0 + s.dur) * FPS);
    const n0 = n;
    const tiempos: number[] = [];
    for (let k = n0; k < fin; k++) tiempos.push(Math.min(a.dur - 0.02, finToma, d + s.start + (k / FPS - t0) * s.speed));
    let k = 0;
    for await (const wc of sink.canvasesAtTimestamps(tiempos)) {
      const t = (n0 + k) / FPS;
      if (wc) {
        bctx.fillStyle = '#000'; bctx.fillRect(0, 0, W, H);
        dibujarPlano(bctx, wc.canvas as CanvasImageSource, wc.canvas.width, wc.canvas.height, s, t - t0);
      }
      ctx.drawImage(base, 0, 0);
      dibujarCapas(ctx, p, t, gs);
      await video.add(t, 1 / FPS);
      k++; n++;
      if (n % 10 === 0) prog(n / nTotal * 0.95, `Creando el vídeo… ${Math.round(n / nTotal * 100)} %`);
    }
    t0 += s.dur;
    n = Math.max(n, fin);
    if (ultimo.get(k0) === si) { a.input.dispose?.(); abiertos.delete(k0); }
  }
  for (const a of abiertos.values()) a.input.dispose?.();
  // la portada, un instante al final: así puedes elegirla como portada en TikTok
  const po = p.portada;
  const bp = po?.enVideo ? blobs.get(po.clipId) : undefined;
  if (po && bp) {
    const a = await abrir(bp);
    try {
      const sink = new CanvasSink(a.video, { width: Math.min(a.w, 1440), poolSize: 1 });
      for await (const wc of sink.canvasesAtTimestamps([Math.min(a.dur - 0.05, desdeDe(clips.get(po.clipId)) + po.t)])) {
        if (wc) dibujarPortada(ctx, wc.canvas as CanvasImageSource, wc.canvas.width, wc.canvas.height, p, po.titulo ?? p.info.lugar,
          p.segments.find((s) => s.clipId === po.clipId)?.sujeto);
      }
      for (let k = 0; k < 3; k++) { await video.add((n + k) / FPS, 1 / FPS); }
    } finally { a.input.dispose?.(); }
  }
  video.close();
  prog(0.96, 'Añadiendo el audio…');
  await audio.add(mezcla);
  audio.close();
  await output.finalize();
  prog(1, 'Listo');
  return new Blob([(output.target as BufferTarget).buffer!], { type: 'video/mp4' });
}
