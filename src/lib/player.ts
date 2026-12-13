// Vista previa en tiempo real: canvas + audio mezclado.
// Solo hay 3 <video> a la vez (el plano actual y los dos siguientes, ya colocados en su segundo):
// el iPhone no aguanta un reproductor por clip (se queda sin memoria y cierra la app),
// y así entre plano y plano no hay negro.
import type { ClipInfo, Project } from '../types';
import { desdeDe } from './cortes';
import { W, H, dibujarPlano, dibujarCapas, grupos, zonaSegura, recuadrosDe } from './render';
import { palabrasDe } from './voz';
import { duracionTotal, enInstante } from './autoedit';

interface Hueco { v: HTMLVideoElement; src: string | null; idx: number }

export class Player {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** último fotograma bueno: si el siguiente plano aún no está listo, se queda este (nunca negro) */
  private base: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private hayBase = false;
  private blobs = new Map<string, Blob>();
  /** una dirección por archivo (las tomas de un mismo vídeo comparten archivo y reproductor) */
  private urls = new Map<Blob, string>();
  private clips = new Map<string, ClipInfo>();
  private pool: Hueco[] = [];
  p: Project;
  t = 0;
  playing = false;
  mezcla: AudioBuffer | null = null;
  ac: AudioContext | null = null;
  src: AudioBufferSourceNode | null = null;
  inicio = 0;
  /** reloj del sistema: mientras grabas tu voz el iPhone puede parar el sonido, y el vídeo tiene que seguir */
  private perf0 = 0;
  private sistema = false;
  raf = 0;
  zona = false;
  silenciar = false;
  /** texto elegido en el editor: se marca con un recuadro (solo en la vista previa) */
  marcado: string | null = null;
  onTime?: (t: number) => void;
  onEnd?: () => void;
  private gs: ReturnType<typeof grupos> = [];

  constructor(canvas: HTMLCanvasElement, p: Project, blobs: Map<string, Blob>) {
    this.canvas = canvas;
    canvas.width = W / 2; canvas.height = H / 2;
    this.ctx = canvas.getContext('2d')!;
    this.base = document.createElement('canvas');
    this.base.width = W / 2; this.base.height = H / 2;
    this.bctx = this.base.getContext('2d')!;
    for (const [id, b] of blobs) this.blobs.set(id, b);
    for (let k = 0; k < 3; k++) {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
      const redibujar = () => { if (!this.playing) this.dibujar(); };
      v.addEventListener('seeked', redibujar);
      v.addEventListener('loadeddata', redibujar);
      this.pool.push({ v, src: null, idx: -1 });
    }
    this.p = p;
    this.setProject(p);
  }

  anadirVideo(id: string, b: Blob) { this.blobs.set(id, b); }

  private url(id: string) {
    const b = this.blobs.get(id);
    if (!b) return null;
    let u = this.urls.get(b);
    if (!u) { u = URL.createObjectURL(b); this.urls.set(b, u); }
    return u;
  }

  /** Dónde empieza el clip en su archivo y dónde se acaba (una toma nunca enseña la siguiente). */
  private tramo(clipId: string) {
    const c = this.clips.get(clipId);
    const d = desdeDe(c);
    return { d, fin: c ? d + c.dur - 0.04 : Infinity };
  }

  /** Reproductor para el plano idx, ya en su primer segundo. Nunca quita el de los planos en `proteger`. */
  private hueco(idx: number, proteger: number[]): HTMLVideoElement | null {
    const seg = this.p.segments[idx];
    if (!seg) return null;
    const u = this.url(seg.clipId);
    if (!u) return null;
    let h = this.pool.find((x) => x.idx === idx && x.src === u);
    if (h) return h.v;
    h = this.pool.find((x) => !proteger.includes(x.idx) && x.src === u)
      ?? this.pool.find((x) => !proteger.includes(x.idx))
      ?? this.pool.find((x) => x.idx !== proteger[0]);
    if (!h) return null;
    h.idx = idx;
    if (!h.v.paused) h.v.pause();
    const ini = this.tramo(seg.clipId).d + seg.start;
    const colocar = () => { if (h!.idx === idx) { try { h!.v.currentTime = ini; } catch { /* */ } } };
    if (h.src !== u) {
      h.src = u;
      h.v.src = u;
      h.v.addEventListener('loadedmetadata', colocar, { once: true });
      h.v.load();
    } else colocar();
    return h.v;
  }

  setProject(p: Project) {
    this.p = p;
    this.gs = grupos(palabrasDe(p));
    this.clips = new Map(p.clips.map((c) => [c.id, c]));
    this.mezcla = null;
    for (const h of this.pool) h.idx = -1; // los planos pueden haber cambiado
    if (!this.playing) this.seek(Math.min(this.t, duracionTotal(p.segments)));
  }

  get total() { return duracionTotal(this.p.segments); }

  private colocar(t: number, reproducir: boolean) {
    const e = enInstante(this.p.segments, t);
    if (!e) return null;
    const prot = [e.idx, e.idx + 1, e.idx + 2];
    const v = this.hueco(e.idx, prot);
    // los dos siguientes se preparan ya, parados en su primer fotograma
    this.hueco(e.idx + 1, prot);
    this.hueco(e.idx + 2, prot);
    for (const h of this.pool) if (h.v !== v && !h.v.paused) h.v.pause();
    if (!v) return null;
    const { d, fin } = this.tramo(e.seg.clipId);
    let objetivo = d + e.seg.start + e.local * e.seg.speed;
    // el plano dura más que su toma: se queda quieto en su último fotograma (nunca sigue con la toma de después)
    const pasado = objetivo > fin;
    if (pasado) objetivo = fin;
    if (v.readyState >= 1 && Math.abs(v.currentTime - objetivo) > (reproducir && !pasado ? 0.3 : 0.04)) {
      try { v.currentTime = objetivo; } catch { /* aún cargando */ }
    }
    v.playbackRate = e.seg.speed;
    if (reproducir && !pasado && v.paused) v.play().catch(() => {});
    if ((!reproducir || pasado) && !v.paused) v.pause();
    return { e, v, fin };
  }

  dibujar() {
    const r = this.colocar(this.t, this.playing);
    if (r && r.v.readyState >= 2 && !r.v.seeking && r.v.currentTime <= r.fin + 0.02) {
      const b = this.bctx;
      b.setTransform(0.5, 0, 0, 0.5, 0, 0);
      b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
      dibujarPlano(b, r.v, r.v.videoWidth, r.v.videoHeight, r.e.seg, r.e.local);
      this.hayBase = true;
    }
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (this.hayBase) c.drawImage(this.base, 0, 0);
    else { c.fillStyle = '#000'; c.fillRect(0, 0, W / 2, H / 2); }
    c.setTransform(0.5, 0, 0, 0.5, 0, 0);
    dibujarCapas(c, this.p, this.t, this.gs, this.playing ? null : this.marcado);
    if (this.zona) zonaSegura(c);
    const b = this.marcado ? recuadrosDe(c).get(this.marcado) : undefined;
    if (b) {
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
      c.setLineDash([8, 6]); c.lineWidth = 3; c.strokeStyle = '#fff';
      c.strokeRect(b.x0 - 6, b.y0 - 6, b.x1 - b.x0 + 12, b.y1 - b.y0 + 12);
      c.restore();
    }
  }

  seek(t: number) {
    this.t = Math.max(0, Math.min(t, this.total - 0.01));
    if (this.playing) this.arrancarAudio();
    this.dibujar();
    this.onTime?.(this.t);
  }

  setMezcla(b: AudioBuffer | null) { this.mezcla = b; }

  /** Suelta el sonido antes de usar el micrófono (en el iPhone, si no, puede grabar en silencio). Se vuelve a abrir solo al reproducir. */
  soltarSonido() { this.src?.stop(); this.src = null; this.ac?.close().catch(() => {}); this.ac = null; }

  private arrancarAudio() {
    this.src?.stop(); this.src = null;
    this.perf0 = performance.now() - this.t * 1000;
    this.sistema = this.silenciar;
    if (this.silenciar) return;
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
      this.t = this.sistema || !this.ac ? (performance.now() - this.perf0) / 1000 : this.ac.currentTime - this.inicio;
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
    for (const h of this.pool) h.v.pause();
    this.dibujar();
  }

  /** Suelta los vídeos y el sonido (para dejar memoria a otra tarea pesada). Se recargan solos al volver a usarlo. */
  dormir() {
    this.pause();
    this.mezcla = null;
    for (const h of this.pool) { h.v.removeAttribute('src'); h.v.load(); h.src = null; h.idx = -1; }
  }

  destruir() {
    this.pause();
    for (const h of this.pool) { h.v.removeAttribute('src'); h.v.load(); }
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.ac?.close();
  }
}
