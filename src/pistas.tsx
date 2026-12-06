// Editor tipo CapCut: línea de tiempo con el cursor fijo en el centro, pista de vídeo y pista de textos.
// Cada clip se alarga o acorta arrastrando sus bordes; los textos igual.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Info, Project, Rotulo, Segment, SectionId, Zoom } from './types';
import { SECCIONES } from './types';
import { duracionTotal, uid } from './lib/autoedit';
import { anclaEn, NOMBRE_ROTULO, rangoRotulo, rotulosDe, tiempoAncla } from './lib/rotulos';

export type Cambiar = (fn: (q: Project) => void, guardar?: boolean) => void;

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

export function Pistas({ p, t, playing, sel, selR, onSel, onSelR, seek, cambiar }: {
  p: Project; t: number; playing: boolean; sel: string | null; selR: string | null;
  onSel: (id: string | null) => void; onSelR: (id: string | null) => void; seek: (t: number) => void; cambiar: Cambiar;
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
    el.setPointerCapture?.(e.pointerId);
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

  let x = 0;
  return (
    <div class="pistas-caja">
      <div class="pistas" ref={ref} onScroll={alDesplazar} onClick={() => { onSel(null); onSelR(null); }}>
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
                  onClick={(e) => { e.stopPropagation(); onSelR(null); onSel(s.id); seek(a + 0.01); }}>
                  <span class="clip-dur">{s.dur.toFixed(1)}s{s.speed !== 1 ? ` · ${s.speed}×` : ''}{s.clipVol > 1.05 ? ' 🔊' : ''}</span>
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
                  onClick={(e) => { e.stopPropagation(); onSel(null); onSelR(r.id); seek(a + 0.01); }}>
                  <span>T · {r.tipo === 'libre' ? (r.texto || 'Texto') : NOMBRE_ROTULO[r.tipo]}</span>
                  {on && <><div class="tirador izq" onPointerDown={bordeTexto(r, 'a')} /><div class="tirador der" onPointerDown={bordeTexto(r, 'b')} /></>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div class="cabezal" />
      <div class="tiempo">{t.toFixed(1)} / {total.toFixed(1)} s</div>
    </div>
  );
}

// ------------------------------------------------------------------ herramientas del clip elegido
export function EditarPlano({ p, seg, t, cambiar, cerrar }: { p: Project; seg: Segment; t: number; cambiar: Cambiar; cerrar: () => void }) {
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
        <button class="rojo" onClick={() => { cambiar((q) => { q.segments = q.segments.filter((x) => x.id !== seg.id); }); cerrar(); }}>🗑<small>Eliminar</small></button>
      </div>

      <h4>⏱ Duración: {seg.dur.toFixed(1)} s</h4>
      <div class="fila">
        <button class="btn sec" onClick={() => durar(-0.5)}>−0,5</button>
        <button class="btn sec" onClick={() => durar(-0.1)}>−0,1</button>
        <button class="btn sec" disabled={seg.dur >= maxDur - 0.01} onClick={() => durar(0.1)}>+0,1</button>
        <button class="btn sec" disabled={seg.dur >= maxDur - 0.01} onClick={() => durar(0.5)}>+0,5</button>
      </div>
      <small class="suave">También puedes arrastrar los bordes blancos del clip en la línea de tiempo.{seg.dur >= maxDur - 0.01 ? ' Este clip ya no da para más: elige antes la parte del vídeo o ponlo más lento.' : ''}</small>

      <label class="campo"><span>🎞 Qué parte del vídeo ({seg.start.toFixed(1)} s de {clip.dur.toFixed(1)} s)</span>
        <input type="range" min={0} max={Math.max(0, clip.dur - seg.dur * seg.speed)} step={0.05} value={seg.start}
          onInput={(e) => mod((s) => { s.start = +(e.target as HTMLInputElement).value; })} /></label>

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
        {p.clips.map((c) => (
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
  const campo = (k: keyof Info, l: string) => (
    <label class="campo"><span>{l}</span><input value={(p.info as any)[k] ?? ''} onInput={(e) => setInfo(k, (e.target as HTMLInputElement).value)} /></label>
  );
  return (
    <div class="herramientas">
      <div class="fila">
        <b class="crece">T · {NOMBRE_ROTULO[r.tipo]}</b>
        <button class="mini" onClick={cerrar}>✕</button>
      </div>
      {r.tipo === 'libre' && <label class="campo"><span>Texto</span><input value={r.texto ?? ''} onInput={(e) => mod((x) => { x.texto = (e.target as HTMLInputElement).value; })} /></label>}
      {r.tipo === 'gancho' && campo('gancho', 'Gancho')}
      {r.tipo === 'lugar' && <>{campo('lugar', 'Cafetería')}{campo('zona', 'Barrio')}{campo('precio', 'Precio')}</>}
      {r.tipo === 'comida' && campo('comida', 'Comida')}
      {(r.tipo === 'color' || r.tipo === 'textura' || r.tipo === 'sabor') && campo(r.tipo, NOMBRE_ROTULO[r.tipo])}
      {r.tipo === 'veredicto' && campo('nota', 'Nota')}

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
  let a0 = 0, a1 = q.segments[0]?.dur ?? 1;
  for (const s of q.segments) { if (t < a0 + s.dur) { a1 = a0 + s.dur; break; } a0 += s.dur; }
  const id = uid();
  lista.push({ id, tipo: 'libre', texto: 'Escribe aquí', a: anclaEn(q.segments, a0), b: anclaEn(q.segments, a1, true) });
  return id;
}
