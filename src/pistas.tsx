// Editor tipo CapCut: línea de tiempo con el cursor fijo en el centro y pistas de vídeo, textos, tu voz y subtítulos.
// Cada clip se alarga o acorta arrastrando sus bordes; los textos y tu voz igual (tu voz, además, se mueve arrastrándola).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Info, Project, Rotulo, Segment, SectionId, TomaVoz, Zoom } from './types';
import { SECCIONES } from './types';
import { duracionTotal, rangos, uid } from './lib/autoedit';
import { moverToma, palabrasDe, palabrasTomas, recortarToma, zonaVoz } from './lib/voz';
import { anclaEn, NOMBRE_ROTULO, rangoRotulo, rotulosDe, tiempoAncla } from './lib/rotulos';
import { COLORES, ETIQUETA } from './lib/render';
import { restaurarParte } from './lib/restaurar';

export type Cambiar = (fn: (q: Project) => void, guardar?: boolean) => void | Promise<unknown>;

const PX = 60; // píxeles por segundo en la línea de tiempo
const MIN = 0.3; // duración mínima de un clip o de un texto

/** Inicio de cada plano en el vídeo final. */
export function inicioDe(segs: Segment[], id: string) {
  let a = 0;
  for (const s of segs) { if (s.id === id) return a; a += s.dur; }
  return 0;
}

/** Recorta un plano por el principio o el final, sin pasarse de lo que dura el vídeo original. */
function recortar(s: Segment, clipDur: number, lado: 'ini' | 'fin', d: number): Segment {
  const x = { ...s };
  if (lado === 'fin') {
    x.dur = Math.max(MIN, Math.min(s.dur + d, (clipDur - s.start) / s.speed));
  } else {
    const dd = Math.max(-s.start / s.speed, Math.min(d, s.dur - MIN));
    x.start = s.start + dd * s.speed;
    x.dur = s.dur - dd;
  }
  x.dur = +x.dur.toFixed(3); x.start = +x.start.toFixed(3);
  return x;
}

/** Textos editables: si aún son los automáticos, se copian al proyecto para poder cambiarlos. */
export function conRotulos(q: Project) {
  if (!q.rotulos) q.rotulos = JSON.parse(JSON.stringify(rotulosDe(q)));
  q.rotulosEditados = true;
  return q.rotulos!;
}

/** Lo que estás grabando ahora (o acabas de grabar, sin guardar): se ve en la pista de tu voz. */
export type Grabacion = { a: number; b: number; pend: boolean } | null;

/** Picos de una grabación, uno por cada píxel de la línea de tiempo. */
const picosCache = new WeakMap<AudioBuffer, Float32Array>();
function picos(buf: AudioBuffer) {
  let pk = picosCache.get(buf);
  if (pk) return pk;
  const d = buf.getChannelData(0), n = Math.ceil(buf.duration * PX), paso = buf.sampleRate / PX;
  pk = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    const e = Math.min(d.length, Math.floor((i + 1) * paso));
    for (let k = Math.floor(i * paso); k < e; k += 4) { const v = Math.abs(d[k]); if (v > m) m = v; }
    pk[i] = m;
  }
  picosCache.set(buf, pk);
  return pk;
}

/** La onda de un trozo de tu voz. */
function Onda({ buf, desde, dur }: { buf?: AudioBuffer; desde: number; dur: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !buf) return;
    const w = Math.max(1, Math.round(dur * PX)), h = 30;
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    const pk = picos(buf), i0 = Math.round(desde * PX);
    let max = 0.04;
    for (let i = 0; i < w; i++) max = Math.max(max, pk[i0 + i] ?? 0);
    g.fillStyle = 'rgba(255,255,255,.55)';
    for (let i = 0; i < w; i++) { const a = Math.max(1, ((pk[i0 + i] ?? 0) / max) * (h - 4)); g.fillRect(i, (h - a) / 2, 1, a); }
  }, [buf, desde, dur]);
  return <canvas ref={ref} class="onda" style={{ width: `${dur * PX}px` }} />;
}

export function Pistas({ p, t, playing, sel, selR, selV, onSel, onSelR, onSelV, seek, cambiar, bufs, grab }: {
  p: Project; t: number; playing: boolean; sel: string | null; selR: string | null; selV: string | null;
  onSel: (id: string | null) => void; onSelR: (id: string | null) => void; onSelV: (id: string | null) => void;
  seek: (t: number) => void; cambiar: Cambiar; bufs: Map<string, AudioBuffer>; grab: Grabacion;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const prog = useRef(-1); // posición que hemos puesto nosotros (para no confundirla con tu dedo)
  const arrastrando = useRef(false);
  const [ancho, setAncho] = useState(360);
  const total = duracionTotal(p.segments);
  const clips = new Map(p.clips.map((c) => [c.id, c]));
  const rs = rotulosDe(p);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setAncho(el.clientWidth);
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, []);
  // la línea de tiempo sigue al cursor (que está fijo en el centro)
  useEffect(() => {
    const el = ref.current;
    if (!el || arrastrando.current) return;
    const x = t * PX;
    if (Math.abs(el.scrollLeft - x) > 1) { el.scrollLeft = x; prog.current = el.scrollLeft; }
  }, [t, ancho]);

  function alDesplazar() {
    const el = ref.current!;
    if (Math.abs(el.scrollLeft - prog.current) < 2) return;
    prog.current = -1;
    if (!playing && !arrastrando.current) seek(Math.min(total, el.scrollLeft / PX));
  }

  /** Arrastrar un borde (de un clip o de un texto). */
  function tirador(e: PointerEvent, aplicar: (d: number, q: Project, base: Project) => void) {
    e.stopPropagation(); e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    try { el.setPointerCapture?.(e.pointerId); } catch { /* sin captura también funciona */ }
    const x0 = e.clientX;
    const base: Project = JSON.parse(JSON.stringify(p));
    arrastrando.current = true;
    const mover = (ev: PointerEvent) => cambiar((q) => aplicar((ev.clientX - x0) / PX, q, base), false);
    const soltar = () => {
      arrastrando.current = false;
      el.removeEventListener('pointermove', mover);
      el.removeEventListener('pointerup', soltar);
      el.removeEventListener('pointercancel', soltar);
      cambiar(() => {}, true);
    };
    el.addEventListener('pointermove', mover);
    el.addEventListener('pointerup', soltar);
    el.addEventListener('pointercancel', soltar);
  }

  const bordeClip = (s: Segment, lado: 'ini' | 'fin') => (e: PointerEvent) => tirador(e, (d, q, base) => {
    const i = base.segments.findIndex((x) => x.id === s.id);
    const c = clips.get(s.clipId);
    if (i < 0 || !c) return;
    q.segments[i] = recortar(base.segments[i], c.dur, lado, d);
    // si los textos son los automáticos, se recolocan solos; si no, van pegados a sus planos
  });

  const bordeTexto = (r: Rotulo, lado: 'a' | 'b') => (e: PointerEvent) => tirador(e, (d, q, base) => {
    const bs = rotulosDe(base);
    const br = bs.find((x) => x.id === r.id);
    if (!br) return;
    const [a, b] = rangoRotulo(base.segments, br);
    const lista = conRotulos(q);
    const qr = lista.find((x) => x.id === r.id);
    if (!qr) return;
    if (lado === 'a') qr.a = anclaEn(q.segments, Math.max(0, Math.min(b - MIN, a + d)));
    else qr.b = anclaEn(q.segments, Math.min(total, Math.max(a + MIN, b + d)), true);
  });

  // tu voz: arrastrar un borde la recorta; arrastrar el trozo (ya elegido) lo mueve
  const bordeVoz = (tk: TomaVoz, lado: 'ini' | 'fin') => (e: PointerEvent) => tirador(e, (d, q, base) => {
    const b = base.tomas?.find((y) => y.id === tk.id);
    if (!b) return;
    q.tomas = JSON.parse(JSON.stringify(base.tomas));
    recortarToma(q, tk.id, lado, lado === 'ini' ? b.en + d : b.en + b.dur + d, bufs.get(tk.archivo)?.duration ?? b.desde + b.dur);
  });
  const moverVoz = (tk: TomaVoz) => (e: PointerEvent) => tirador(e, (d, q, base) => {
    const b = base.tomas?.find((y) => y.id === tk.id);
    if (!b) return;
    q.tomas = JSON.parse(JSON.stringify(base.tomas));
    moverToma(q, tk.id, b.en + d);
  });
  const tomas = p.tomas ?? [];
  const r = rangos(p.segments);
  const [z0] = zonaVoz(p);
  const dejado = tomas.reduce((m, y) => Math.max(m, y.en + y.dur), 0);
  // subtítulos: un bloque por escena (lo que va de la primera a la última palabra)
  const subs = palabrasDe(p);
  const escenas = p.subsOn === false ? [] : (Object.entries(r) as [SectionId, [number, number]][])
    .filter(([s]) => s !== 'tomas')
    .map(([s, [a, b]]) => { const ws = subs.filter((w) => w.a >= a - 0.01 && w.a < b); return ws.length ? { s, a: ws[0].a, b: Math.min(b, ws[ws.length - 1].b + 0.25) } : null; })
    .filter(Boolean) as { s: SectionId; a: number; b: number }[];

  let x = 0;
  return (
    <div class="pistas-caja">
      <div class="pistas" ref={ref} onScroll={alDesplazar} onClick={() => { onSel(null); onSelR(null); onSelV(null); }}>
        <div class="pistas-dentro" style={{ width: `${total * PX + ancho}px`, paddingLeft: `${ancho / 2}px`, paddingRight: `${ancho / 2}px` }}>
          <div class="pista-video">
            {p.segments.map((s) => {
              const a = x; x += s.dur;
              const c = clips.get(s.clipId);
              const color = SECCIONES.find((z) => z.id === s.section)?.color;
              const on = sel === s.id;
              return (
                <div key={s.id} class={on ? 'clip on' : 'clip'}
                  style={{ width: `${s.dur * PX}px`, borderTopColor: color, backgroundImage: c ? `url(${c.thumb})` : '', filter: s.bw ? 'grayscale(1)' : '' }}
                  onClick={(e) => { e.stopPropagation(); onSelR(null); onSelV(null); onSel(s.id); seek(a + 0.01); }}>
                  <span class="clip-dur">{s.dur.toFixed(1)}s{s.speed !== 1 ? ` · ${+s.speed.toFixed(2)}×` : ''}{s.clipVol > 1.05 ? ' 🔊' : ''}</span>
                  {on && <><div class="tirador izq" onPointerDown={bordeClip(s, 'ini')} /><div class="tirador der" onPointerDown={bordeClip(s, 'fin')} /></>}
                </div>
              );
            })}
          </div>
          <div class="pista-textos">
            {rs.map((r) => {
              const [a, b] = rangoRotulo(p.segments, r);
              const on = selR === r.id;
              return (
                <div key={r.id} class={on ? 'texto on' : 'texto'} style={{ left: `${a * PX}px`, width: `${(b - a) * PX}px` }}
                  onClick={(e) => { e.stopPropagation(); onSel(null); onSelV(null); onSelR(r.id); seek(a + 0.01); }}>
                  <span>T · {r.tipo === 'libre' ? (r.texto || 'Texto') : NOMBRE_ROTULO[r.tipo]}</span>
                  {on && <><div class="tirador izq" onPointerDown={bordeTexto(r, 'a')} /><div class="tirador der" onPointerDown={bordeTexto(r, 'b')} /></>}
                </div>
              );
            })}
          </div>
          {p.modo !== 'editado' && <div class="pista-voz">
            {r.gancho && <div class="voz-fija" style={{ left: 0, width: `${r.gancho[1] * PX}px` }}><span>🎙 Intro</span></div>}
            {r.tomas && <div class="voz-fija" style={{ left: `${r.tomas[0] * PX}px`, width: `${(r.tomas[1] - r.tomas[0]) * PX}px` }}><span>🔊 Su sonido</span></div>}
            {!tomas.length && !grab && <div class="voz-vacia" style={{ left: `${z0 * PX}px` }}>🎙 Aquí irá tu voz</div>}
            {tomas.map((tk) => {
              const on = selV === tk.id;
              const ws = palabrasTomas({ ...p, tomas: [tk] });
              return (
                <div key={tk.id} class={on ? 'voz on' : 'voz'} style={{ left: `${tk.en * PX}px`, width: `${tk.dur * PX}px` }}
                  onPointerDown={on ? moverVoz(tk) : undefined}
                  onClick={(e) => { e.stopPropagation(); onSel(null); onSelR(null); onSelV(tk.id); if (!on && (t < tk.en || t > tk.en + tk.dur)) seek(tk.en + 0.01); }}>
                  <Onda buf={bufs.get(tk.archivo)} desde={tk.desde} dur={tk.dur} />
                  {ws.map((w, k) => <i class="pal" style={{ left: `${(w.a - tk.en) * PX}px`, maxWidth: `${Math.max(8, ((ws[k + 1]?.a ?? tk.en + tk.dur) - w.a) * PX - 2)}px` }}>{w.w}</i>)}
                  {!tk.dicho && <i class="pal sin">{tk.fallo ? '⚠️' : '…'}</i>}
                  {on && <><div class="tirador izq" onPointerDown={bordeVoz(tk, 'ini')} /><div class="tirador der" onPointerDown={bordeVoz(tk, 'fin')} /></>}
                </div>
              );
            })}
            {grab && <div class={grab.pend ? 'voz-grab pend' : 'voz-grab'} style={{ left: `${grab.a * PX}px`, width: `${Math.max(2, grab.b - grab.a) * PX}px` }}>{grab.pend ? 'Sin guardar' : '● Grabando'}</div>}
            {tomas.length > 0 && !grab && dejado < (r.tomas?.[0] ?? total) - 0.3 && <div class="dejado" style={{ left: `${dejado * PX}px` }} title="Aquí lo dejaste"><span>Aquí lo dejaste</span></div>}
          </div>}
          {escenas.length > 0 && <div class="pista-subs">
            {escenas.map(({ s, a, b }) => (
              <div class={selR === `subs:${s}` ? 'subs on' : 'subs'} style={{ left: `${a * PX}px`, width: `${(b - a) * PX}px` }}
                onClick={(e) => { e.stopPropagation(); onSel(null); onSelV(null); onSelR(`subs:${s}`); if (t < a || t >= b) seek(a + 0.01); }}>
                <span>💬 {SECCIONES.find((z) => z.id === s)?.nombre ?? s}</span>
              </div>
            ))}
          </div>}
        </div>
      </div>
      <div class="cabezal" />
      <div class="tiempo">{t.toFixed(1)} / {total.toFixed(1)} s</div>
    </div>
  );
}

// ------------------------------------------------------------------ herramientas del clip elegido
// ------------------------------------------------------------------ el clip entero, para elegir qué trozo sale
const TIRA = 10; // fotogramas de la tira
const tiras = new Map<string, string[]>();

/** Fotogramas repartidos por todo el vídeo (se hacen una vez por clip y se guardan). */
async function hacerTira(clipId: string, blob: Blob, dur: number): Promise<string[]> {
  const ya = tiras.get(clipId);
  if (ya) return ya;
  const u = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
  const out: string[] = [];
  try {
    await new Promise<void>((ok, ko) => { v.onloadeddata = () => ok(); v.onerror = () => ko(new Error('vídeo')); setTimeout(() => ko(new Error('tiempo')), 8000); });
    const c = document.createElement('canvas');
    const alto = 96;
    c.height = alto; c.width = Math.max(30, Math.round(alto * (v.videoWidth || 9) / (v.videoHeight || 16)));
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < TIRA; i++) {
      await new Promise<void>((ok) => { v.onseeked = () => ok(); v.currentTime = Math.min(dur - 0.05, (i + 0.5) * dur / TIRA); setTimeout(ok, 1500); });
      ctx.drawImage(v, 0, 0, c.width, c.height);
      out.push(c.toDataURL('image/jpeg', 0.6));
    }
    tiras.set(clipId, out);
  } finally {
    v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u);
  }
  return out;
}

/**
 * Todo el vídeo original en una tira: el recuadro blanco es el trozo que sale en el montaje.
 * Arrastra el recuadro para elegir otro momento, o sus bordes para empezar antes/después o acabar antes/después.
 */
function Recorte({ p, seg, t, blob, cambiar, verEn }: { p: Project; seg: Segment; t: number; blob?: Blob; cambiar: Cambiar; verEn: (x: number) => void }) {
  const clip = p.clips.find((c) => c.id === seg.clipId)!;
  const [fotos, setFotos] = useState<string[]>(() => tiras.get(clip.id) ?? []);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let vivo = true;
    setFotos(tiras.get(clip.id) ?? []);
    if (blob && !tiras.has(clip.id)) hacerTira(clip.id, blob, clip.dur).then((f) => { if (vivo) setFotos(f); }).catch(() => {});
    return () => { vivo = false; };
  }, [clip.id, blob]);

  const D = clip.dur;
  const fin = Math.min(D, seg.start + seg.dur * seg.speed);
  const ini = inicioDe(p.segments, seg.id);
  const local = t - ini;
  const cursor = local >= 0 && local <= seg.dur ? seg.start + local * seg.speed : null;
  const pct = (x: number) => `${(x / D) * 100}%`;

  function arrastrar(e: PointerEvent, modo: 'mover' | 'ini' | 'fin') {
    e.stopPropagation(); e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    const ancho = caja.current?.getBoundingClientRect().width || 1;
    const x0 = e.clientX;
    const b = { ...seg };
    const bFin = b.start + b.dur * b.speed;
    const minLen = MIN * b.speed;
    // que el vídeo de arriba enseñe el fotograma que estás tocando
    verEn(modo === 'fin' ? ini + b.dur - 0.04 : ini + 0.01);
    const mover = (ev: PointerEvent) => {
      const d = ((ev.clientX - x0) / ancho) * D;
      let nIni = b.start, nFin = bFin;
      if (modo === 'mover') { nIni = Math.max(0, Math.min(D - (bFin - b.start), b.start + d)); nFin = nIni + (bFin - b.start); }
      else if (modo === 'ini') nIni = Math.max(0, Math.min(bFin - minLen, b.start + d));
      else nFin = Math.max(b.start + minLen, Math.min(D, bFin + d));
      const nDur = +((nFin - nIni) / b.speed).toFixed(3);
      cambiar((q) => { const s = q.segments.find((x) => x.id === seg.id); if (s) { s.start = +nIni.toFixed(3); s.dur = nDur; } }, false);
      if (modo === 'fin') verEn(ini + nDur - 0.04);
    };
    const soltar = () => {
      el.removeEventListener('pointermove', mover); el.removeEventListener('pointerup', soltar); el.removeEventListener('pointercancel', soltar);
      cambiar(() => {}, true);
    };
    el.addEventListener('pointermove', mover); el.addEventListener('pointerup', soltar); el.addEventListener('pointercancel', soltar);
  }

  return (
    <div class="tira-clip">
      <h4>🎞 El vídeo entero ({D.toFixed(1)} s): elige el trozo</h4>
      <div class="recorte-tira" ref={caja}>
        <div class="recorte-fotos">
          {fotos.length ? fotos.map((f) => <img src={f} />) : Array.from({ length: TIRA }, () => <img src={clip.thumb} class="borrosa" />)}
        </div>
        <div class="recorte-fuera" style={{ left: 0, width: pct(seg.start) }} />
        <div class="recorte-fuera" style={{ left: pct(fin), right: 0 }} />
        <div class="recorte-ventana" style={{ left: pct(seg.start), width: pct(fin - seg.start) }} onPointerDown={(e) => arrastrar(e as any, 'mover')}>
          <span class="recorte-asa izq" onPointerDown={(e) => arrastrar(e as any, 'ini')} />
          <span class="recorte-asa der" onPointerDown={(e) => arrastrar(e as any, 'fin')} />
        </div>
        {cursor !== null && <div class="recorte-cursor" style={{ left: pct(cursor) }} />}
      </div>
      <div class="recorte-datos"><span>Desde {seg.start.toFixed(1)} s</span><b>Sale {seg.dur.toFixed(1)} s</b><span>Hasta {fin.toFixed(1)} s</span></div>
      <small class="suave">Arrastra el recuadro para elegir otro momento del vídeo, o sus bordes para que empiece o acabe antes o después.</small>
    </div>
  );
}

/** Quita un plano y apunta ese trozo del vídeo para que el montaje automático no lo vuelva a poner. */
export function quitarPlano(q: Project, seg: Segment) {
  q.segments = q.segments.filter((x) => x.id !== seg.id);
  q.descartes = [...(q.descartes ?? []), { clipId: seg.clipId, a: +seg.start.toFixed(3), b: +(seg.start + seg.dur * seg.speed).toFixed(3) }];
}
/** Quita un vídeo entero del proyecto: sus planos fuera y no vuelve a salir. */
export function quitarVideo(q: Project, clipId: string) {
  const c = q.clips.find((x) => x.id === clipId);
  if (c) c.fuera = true;
  q.segments = q.segments.filter((x) => x.clipId !== clipId);
  if (q.graciosa?.clipId === clipId) q.graciosa = undefined;
  if (q.portada?.clipId === clipId) q.portada = undefined;
}

export function EditarPlano({ p, seg, t, cambiar, cerrar, blob, verEn }: { p: Project; seg: Segment; t: number; cambiar: Cambiar; cerrar: () => void; blob?: Blob; verEn: (x: number) => void }) {
  const clip = p.clips.find((c) => c.id === seg.clipId)!;
  const [encuadre, setEncuadre] = useState(false);
  const mod = (fn: (s: Segment, q: Project) => void) => cambiar((q) => { const s = q.segments.find((x) => x.id === seg.id); if (s) fn(s, q); });
  const ini = inicioDe(p.segments, seg.id);
  const local = t - ini;
  const maxDur = (clip.dur - seg.start) / seg.speed;
  const durar = (d: number) => mod((s) => { s.dur = +Math.max(MIN, Math.min(s.dur + d, (clip.dur - s.start) / s.speed)).toFixed(2); });
  const velocidad = (v: number) => mod((s) => {
    s.speed = v;
    if (s.start + s.dur * v > clip.dur) { s.start = Math.max(0, clip.dur - s.dur * v); if (s.dur * v > clip.dur) s.dur = +(clip.dur / v).toFixed(2); }
  });
  return (
    <div class="herramientas">
      <div class="fila">
        <b class="crece">🎬 {SECCIONES.find((x) => x.id === seg.section)?.nombre}</b>
        <select value={seg.section} onChange={(e) => mod((s) => { s.section = (e.target as HTMLSelectElement).value as SectionId; })}>
          {SECCIONES.map((x) => <option value={x.id}>{x.nombre}</option>)}
        </select>
        <button class="mini" onClick={cerrar}>✕</button>
      </div>

      <div class="botonera">
        <button disabled={local < MIN || local > seg.dur - MIN} onClick={() => cambiar((q) => {
          const i = q.segments.findIndex((x) => x.id === seg.id);
          const s = q.segments[i];
          const b: Segment = { ...s, id: uid(), start: +(s.start + local * s.speed).toFixed(3), dur: +(s.dur - local).toFixed(3) };
          s.dur = +local.toFixed(3);
          q.segments.splice(i + 1, 0, b);
        })}>✂️<small>Dividir</small></button>
        <button onClick={() => cambiar((q) => { const i = q.segments.findIndex((x) => x.id === seg.id); if (i > 0) [q.segments[i - 1], q.segments[i]] = [q.segments[i], q.segments[i - 1]]; })}>◀<small>Mover</small></button>
        <button onClick={() => cambiar((q) => { const i = q.segments.findIndex((x) => x.id === seg.id); if (i < q.segments.length - 1) [q.segments[i + 1], q.segments[i]] = [q.segments[i], q.segments[i + 1]]; })}>▶<small>Mover</small></button>
        <button onClick={() => cambiar((q) => { const i = q.segments.findIndex((x) => x.id === seg.id); q.segments.splice(i + 1, 0, { ...seg, id: uid() }); })}>⧉<small>Duplicar</small></button>
        <button class="rojo" onClick={() => { cambiar((q) => { quitarPlano(q, seg); }); cerrar(); }}>🗑<small>Eliminar</small></button>
      </div>
      <div class="fila">
        <button class="btn sec" onClick={() => { if (confirm(`¿Vuelvo a dejar «${SECCIONES.find((x) => x.id === seg.section)?.nombre}» como la montó la app al principio? El resto del vídeo no cambia.`)) { cambiar((q) => { restaurarParte(q, seg.section); }); cerrar(); } }}>↺ Esta parte como al principio</button>
        <button class="btn sec rojo-txt" onClick={() => { if (confirm('¿Quito este vídeo entero? No vuelve a salir en ninguna parte (por ejemplo, si es de otra cafetería).')) { cambiar((q) => { quitarVideo(q, seg.clipId); }); cerrar(); } }}>🚫 Quitar este vídeo entero</button>
      </div>

      <Recorte p={p} seg={seg} t={t} blob={blob} cambiar={cambiar} verEn={verEn} />

      <h4>⏱ Duración: {seg.dur.toFixed(1)} s</h4>
      <div class="fila">
        <button class="btn sec" onClick={() => durar(-0.5)}>−0,5</button>
        <button class="btn sec" onClick={() => durar(-0.1)}>−0,1</button>
        <button class="btn sec" disabled={seg.dur >= maxDur - 0.01} onClick={() => durar(0.1)}>+0,1</button>
        <button class="btn sec" disabled={seg.dur >= maxDur - 0.01} onClick={() => durar(0.5)}>+0,5</button>
      </div>
      <small class="suave">También puedes arrastrar los bordes blancos del clip en la línea de tiempo.{seg.dur >= maxDur - 0.01 ? ' Este clip ya no da para más: elige antes la parte del vídeo o ponlo más lento.' : ''}</small>

      <label class="campo"><span>🔊 Volumen del sonido del clip: {Math.round(seg.clipVol * 100)} %</span>
        <input type="range" min={0} max={3} step={0.05} value={seg.clipVol} onInput={(e) => mod((s) => { s.clipVol = +(e.target as HTMLInputElement).value; })} /></label>
      <div class="chips">
        {[0, 0.15, 1, 2, 3].map((v) => <button class={Math.abs(seg.clipVol - v) < 0.01 ? 'chip on' : 'chip'} onClick={() => mod((s) => { s.clipVol = v; })}>{v === 0 ? '🔇 Sin sonido' : `${Math.round(v * 100)} %`}</button>)}
      </div>
      {seg.speed !== 1 && seg.clipVol > 0 && <small class="suave">Con la velocidad cambiada no se oye el sonido del clip (sonaría raro). Ponlo a 1× para oírlo.</small>}

      <h4>⚡ Velocidad</h4>
      <div class="chips">{[0.5, 0.75, 1, 1.5, 2].map((v) => <button class={seg.speed === v ? 'chip on' : 'chip'} onClick={() => velocidad(v)}>{v}×{v === 0.5 ? ' lenta' : ''}</button>)}</div>

      <h4>✨ Efecto</h4>
      <div class="chips">
        {(['in', 'out', 'golpe', 'paneo', 'fijo'] as Zoom[]).map((z) => <button class={seg.zoom === z ? 'chip on' : 'chip'} onClick={() => mod((s) => { s.zoom = z; })}>{{ in: 'Acercar', out: 'Alejar', golpe: 'Zoom golpe', paneo: 'Barrido', fijo: 'Sin efecto' }[z]}</button>)}
        <button class={seg.bw ? 'chip on' : 'chip'} onClick={() => mod((s) => { s.bw = !s.bw; })}>Blanco y negro</button>
      </div>

      <button class="btn sec" onClick={() => setEncuadre(!encuadre)}>🔲 Encuadre {encuadre ? '▲' : '▼'}</button>
      {encuadre && <div class="tarjeta">
        {seg.sujeto && <p class="suave">Ahora está centrado en {seg.sujeto && (p.clips.find((c) => c.id === seg.clipId)?.frames.some((f) => (f.face ?? 0) > 0.3) ? 'tu cara' : 'el matcha')}. Si lo mueves, mandas tú.</p>}
        <label class="campo"><span>Arriba / abajo</span>
          <input type="range" min={0} max={1} step={0.05} value={seg.focus[1]} onInput={(e) => mod((s) => { s.sujeto = undefined; s.focus = [s.focus[0], +(e.target as HTMLInputElement).value]; })} /></label>
        <label class="campo"><span>Izquierda / derecha</span>
          <input type="range" min={0} max={1} step={0.05} value={seg.focus[0]} onInput={(e) => mod((s) => { s.sujeto = undefined; s.focus = [+(e.target as HTMLInputElement).value, s.focus[1]]; })} /></label>
        <label class="campo"><span>Acercar ({seg.crop.toFixed(2)}×)</span>
          <input type="range" min={1} max={2} step={0.05} value={seg.crop} onInput={(e) => mod((s) => { s.crop = +(e.target as HTMLInputElement).value; })} /></label>
      </div>}

      <h4>🔁 Cambiar por otro vídeo</h4>
      <div class="galeria">
        {p.clips.filter((c) => !c.fuera).map((c) => (
          <img src={c.thumb} class={c.id === seg.clipId ? 'on' : ''} onClick={() => mod((s) => { s.clipId = c.id; s.sujeto = undefined; s.start = Math.min(s.start, Math.max(0, c.dur - s.dur * s.speed)); if (s.dur * s.speed > c.dur) s.dur = +(c.dur / s.speed).toFixed(2); })} />
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ herramientas del texto elegido
export function EditarRotulo({ p, r, t, cambiar, cerrar }: { p: Project; r: Rotulo; t: number; cambiar: Cambiar; cerrar: () => void }) {
  const segs = p.segments;
  const [a, b] = rangoRotulo(segs, r);
  const mod = (fn: (x: Rotulo, q: Project) => void) => cambiar((q) => { const x = conRotulos(q).find((y) => y.id === r.id); if (x) fn(x, q); });
  const setInfo = (k: keyof Info, v: string) => cambiar((q) => { (q.info as any)[k] = v; });
  // planos: para mover el principio o el final de plano en plano
  const cortes = [0];
  for (const s of segs) cortes.push(cortes[cortes.length - 1] + s.dur);
  const total = cortes[cortes.length - 1];
  const sigCorte = (x: number) => cortes.find((c) => c > x + 0.05) ?? total;
  const antCorte = (x: number) => [...cortes].reverse().find((c) => c < x - 0.05) ?? 0;
  const ponA = (v: number) => mod((x, q) => { x.a = anclaEn(q.segments, Math.max(0, Math.min(v, tiempoAncla(q.segments, x.b) - MIN))); });
  const ponB = (v: number) => mod((x, q) => { x.b = anclaEn(q.segments, Math.min(total, Math.max(v, tiempoAncla(q.segments, x.a) + MIN)), true); });
  const esNota = (['sitio', 'bueno', 'calidad', 'consejo', 'comida', 'color', 'textura', 'sabor'] as const).includes(r.tipo as any);
  const campo = (k: keyof Info, l: string) => (
    <label class="campo"><span>{l}</span><input value={(p.info as any)[k] ?? ''} onInput={(e) => setInfo(k, (e.target as HTMLInputElement).value)} /></label>
  );
  return (
    <div class="herramientas">
      <div class="fila">
        <b class="crece">T · {NOMBRE_ROTULO[r.tipo]}</b>
        <button class="mini" onClick={cerrar}>✕</button>
      </div>
      {r.tipo === 'libre' && <label class="campo"><span>Texto</span><textarea rows={2} value={r.texto === 'Escribe aquí' ? '' : r.texto ?? ''} placeholder="Escribe aquí" ref={(el) => { if (el && r.texto === 'Escribe aquí' && document.activeElement !== el && !el.dataset.visto) { el.dataset.visto = '1'; el.focus(); } }} onInput={(e) => mod((x) => { x.texto = (e.target as HTMLTextAreaElement).value || 'Escribe aquí'; })} /></label>}
      {r.tipo === 'gancho' && <>
        <p class="suave">La intro es siempre igual (tu voz del Día 1). Solo cambia el día; las líneas de la serie, en Ajustes.</p>
        <label class="campo"><span>Día</span><input type="number" min={1} value={p.info.dia ?? 1} onInput={(e) => cambiar((q) => { q.info.dia = Math.max(1, +(e.target as HTMLInputElement).value || 1); })} /></label>
      </>}
      {r.tipo === 'lugar' && <>{campo('lugar', 'Cafetería')}{campo('zona', 'Dirección')}</>}
      {r.tipo === 'carta' && <>{campo('bebida', 'Bebida')}{campo('precio', 'Precio')}</>}
      {r.tipo === 'carta2' && <>{campo('comida', 'Comida')}{campo('precioComida', 'Precio de la comida')}</>}
      {(r.tipo === 'carta' || r.tipo === 'carta2') && <small class="suave">Cada pegatina se mueve sola: arrástrala en el vídeo. Puedes ponerla encima de la otra.</small>}
      {r.tipo === 'comida' && campo('comida', 'Comida')}
      {esNota && <>
        <label class="campo"><span>Título (lo del rotulador amarillo)</span>
          <input value={r.etiqueta ?? ETIQUETA[r.tipo] ?? ''} placeholder="Sin título" onInput={(e) => mod((x) => { x.etiqueta = (e.target as HTMLInputElement).value; })} /></label>
        <div class="chips">{['para comer', 'la comida', 'el sitio', '¿está bueno?', 'la calidad', 'mi consejo', 'ojo', 'el precio'].map((t) => <button class={(r.etiqueta ?? ETIQUETA[r.tipo]) === t ? 'chip on' : 'chip'} onClick={() => mod((x) => { x.etiqueta = t; })}>{t}</button>)}
          <button class={r.etiqueta === '' ? 'chip on' : 'chip'} onClick={() => mod((x) => { x.etiqueta = ''; })}>Sin título</button></div>
        {r.tipo === 'comida' ? campo('comida', 'Texto') : campo(r.tipo as keyof Info, 'Texto')}
      </>}
      {r.tipo === 'veredicto' && campo('nota', 'Nota')}

      {r.tipo === 'ciudad' && <small class="suave">Sale porque este vídeo es en otra ciudad (cámbiala en «Textos»). Arrástrala en el vídeo para moverla.</small>}
      {r.tipo !== 'gancho' && r.tipo !== 'ciudad' && <>
        <h4>🎨 {r.tipo === 'carta' || r.tipo === 'carta2' ? 'Color de la pegatina' : 'Color'}</h4>
        <div class="colores">
          {COLORES.map((c) => <button class={(r.color ?? '#FFFFFF').toUpperCase() === c ? 'color on' : 'color'} style={{ background: c }} aria-label={c} onClick={() => mod((x) => { x.color = c === '#FFFFFF' ? undefined : c; })} />)}
          <label class="color otro" title="Otro color"><input type="color" value={r.color ?? '#ffffff'} onInput={(e) => mod((x) => { x.color = (e.target as HTMLInputElement).value; })} />＋</label>
        </div>
      </>}

      <h4>✋ Posición y tamaño</h4>
      <small class="suave">Arrastra el texto en el vídeo de arriba para ponerlo donde quieras (si no se ve, mueve el cursor a cuando sale).</small>
      <label class="campo"><span>Tamaño: {Math.round((r.escala ?? 1) * 100)} %</span>
        <input type="range" min={0.6} max={1.6} step={0.05} value={r.escala ?? 1}
          onInput={(e) => cambiar((q) => { const x = conRotulos(q).find((y) => y.id === r.id); if (x) x.escala = +(e.target as HTMLInputElement).value; }, false)}
          onChange={() => cambiar(() => {}, true)} /></label>
      <div class="fila">
        <button class="btn sec" onClick={() => cambiar((q) => { const l = conRotulos(q); const i = l.findIndex((y) => y.id === r.id); if (i >= 0) l.push(...l.splice(i, 1)); })}>⬆ Poner delante</button>
        {(r.pos || (r.escala ?? 1) !== 1) && <button class="btn sec" onClick={() => mod((x) => { x.pos = undefined; x.escala = undefined; })}>↺ A su sitio</button>}
      </div>

      <h4>⏱ Sale de {a.toFixed(1)} s a {b.toFixed(1)} s ({(b - a).toFixed(1)} s)</h4>
      <div class="fila"><span class="etq">Empieza</span>
        <button class="btn sec" onClick={() => ponA(antCorte(a))}>⏮ plano antes</button>
        <button class="btn sec" onClick={() => ponA(a - 0.2)}>−0,2</button>
        <button class="btn sec" onClick={() => ponA(a + 0.2)}>+0,2</button>
        <button class="btn sec" onClick={() => ponA(sigCorte(a))}>plano después ⏭</button>
      </div>
      <div class="fila"><span class="etq">Acaba</span>
        <button class="btn sec" onClick={() => ponB(antCorte(b))}>⏮ plano antes</button>
        <button class="btn sec" onClick={() => ponB(b - 0.2)}>−0,2</button>
        <button class="btn sec" onClick={() => ponB(b + 0.2)}>+0,2</button>
        <button class="btn sec" onClick={() => ponB(sigCorte(b))}>plano después ⏭</button>
      </div>
      <button class="btn sec" onClick={() => { const c0 = antCorte(t + 0.06), c1 = sigCorte(t); mod((x, q) => { x.a = anclaEn(q.segments, c0); x.b = anclaEn(q.segments, c1, true); }); }}>📍 Que salga solo en el plano donde está el cursor</button>
      <small class="suave">También puedes arrastrar sus bordes en la pista de textos (la de abajo).</small>
      <button class="btn peligro" onClick={() => { cambiar((q) => { q.rotulos = conRotulos(q).filter((x) => x.id !== r.id); }); cerrar(); }}>🗑 Quitar este texto</button>
    </div>
  );
}

/** Añade un texto libre en el plano donde está el cursor. */
export function nuevoTexto(q: Project, t: number): string {
  const lista = conRotulos(q);
  const total = duracionTotal(q.segments);
  // sale justo donde está el cursor (en el centro del vídeo) y dura hasta el final del plano, mínimo 2,5 s
  let a1 = total;
  let x = 0;
  for (const s of q.segments) { if (t < x + s.dur) { a1 = x + s.dur; break; } x += s.dur; }
  const a0 = Math.min(Math.max(0, t), Math.max(0, total - 0.5));
  a1 = Math.min(total, Math.max(a1, a0 + 2.5));
  const id = uid();
  lista.push({ id, tipo: 'libre', texto: 'Escribe aquí', a: anclaEn(q.segments, a0), b: anclaEn(q.segments, a1, true) });
  return id;
}
