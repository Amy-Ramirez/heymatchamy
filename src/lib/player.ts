// Vista previa en tiempo real: <video> por clip + canvas + audio mezclado.
import type { Project } from '../types';
import { W, H, dibujarPlano, dibujarCapas, grupos, zonaSegura } from './render';
import { duracionTotal, enInstante } from './autoedit';

export class Player {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  videos = new Map<string, HTMLVideoElement>();
  urls = new Map<string, string>();
  p: Project;
  t = 0;
  playing = false;
  mezcla: AudioBuffer | null = null;
  ac: AudioContext | null = null;
  src: AudioBufferSourceNode | null = null;
  inicio = 0;
  raf = 0;
  zona = false;
  silenciar = false;
  onTime?: (t: number) => void;
  onEnd?: () => void;
  private gs: ReturnType<typeof grupos> = [];

  constructor(canvas: HTMLCanvasElement, p: Project, blobs: Map<string, Blob>) {
    this.canvas = canvas;
    canvas.width = W / 2; canvas.height = H / 2;
    this.ctx = canvas.getContext('2d')!;
    this.p = p;
    for (const [id, b] of blobs) this.anadirVideo(id, b);
    this.setProject(p);
  }

  anadirVideo(id: string, b: Blob) {
    if (this.videos.has(id)) return;
    const url = URL.createObjectURL(b);
    const v = document.createElement('video');
    v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('playsinline', '');
    v.addEventListener('seeked', () => { if (!this.playing) this.dibujar(); });
    v.addEventListener('loadeddata', () => { if (!this.playing) this.dibujar(); });
    this.videos.set(id, v); this.urls.set(id, url);
  }

  setProject(p: Project) {
    this.p = p;
    this.gs = grupos(p.palabras);
    this.mezcla = null;
    if (!this.playing) this.seek(Math.min(this.t, duracionTotal(p.segments)));
  }

  get total() { return duracionTotal(this.p.segments); }

  private colocar(t: number, reproducir: boolean) {
    const e = enInstante(this.p.segments, t);
    if (!e) return null;
    const v = this.videos.get(e.seg.clipId);
    if (!v) return null;
    const objetivo = e.seg.start + e.local * e.seg.speed;
    for (const [id, o] of this.videos) if (id !== e.seg.clipId && !o.paused) o.pause();
    if (Math.abs(v.currentTime - objetivo) > (reproducir ? 0.3 : 0.04)) v.currentTime = objetivo;
    v.playbackRate = e.seg.speed;
    if (reproducir && v.paused) v.play().catch(() => {});
    if (!reproducir && !v.paused) v.pause();
    return { e, v };
  }

  dibujar() {
    const c = this.ctx;
    c.setTransform(0.5, 0, 0, 0.5, 0, 0);
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    const r = this.colocar(this.t, this.playing);
    if (r && r.v.readyState >= 2) dibujarPlano(c, r.v, r.v.videoWidth, r.v.videoHeight, r.e.seg, r.e.local);
    dibujarCapas(c, this.p, this.t, this.gs);
    if (this.zona) zonaSegura(c);
  }

  seek(t: number) {
    this.t = Math.max(0, Math.min(t, this.total - 0.01));
    if (this.playing) this.arrancarAudio();
    this.dibujar();
    this.onTime?.(this.t);
  }

  setMezcla(b: AudioBuffer | null) { this.mezcla = b; }

  private arrancarAudio() {
    this.src?.stop(); this.src = null;
    if (!this.ac) this.ac = new (window.AudioContext || (window as any).webkitAudioContext)();
    this.ac.resume();
    this.inicio = this.ac.currentTime - this.t;
    if (this.mezcla && !this.silenciar) {
      const s = this.ac.createBufferSource();
      s.buffer = this.mezcla; s.connect(this.ac.destination);
      s.start(0, this.t);
      this.src = s;
    }
  }

  play() {
    if (this.playing) return;
    if (this.t >= this.total - 0.05) this.t = 0;
    this.playing = true;
    this.arrancarAudio();
    const loop = () => {
      if (!this.playing) return;
      this.t = this.ac!.currentTime - this.inicio;
      if (this.t >= this.total) { this.pause(); this.t = 0; this.dibujar(); this.onEnd?.(); return; }
      this.dibujar();
      this.onTime?.(this.t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.src?.stop(); this.src = null;
    for (const v of this.videos.values()) v.pause();
    this.dibujar();
  }

  destruir() {
    this.pause();
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.ac?.close();
  }
}
