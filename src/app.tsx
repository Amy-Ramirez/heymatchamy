import { useEffect, useRef, useState } from 'preact/hooks';
import type { Info, Project, Segment, SectionId, Word, Zoom } from './types';
import { SECCIONES } from './types';
import { guardarProyecto, cargarProyecto, listarProyectos, borrarProyecto, guardarArchivo, cargarArchivo } from './lib/db';
import { analizarTodo } from './lib/analyze';
import { montar, candidatasTomas, segTomas, uid, rangos, ajustarSecciones, duracionTotal } from './lib/autoedit';
import { guionPorDefecto, ideasGancho, alinear, duracionesDesdeVoz, textoPublicacion, ORDEN_VOZ } from './lib/guion';
import { Player } from './lib/player';
import { mezclar, decodificar, inicioVoz } from './lib/audio';
import { transcribir } from './lib/ai';
import { exportar } from './lib/export';
import { W, H, dibujarPlano, dibujarCapas, grupos } from './lib/render';

type Pantalla = { k: 'inicio' } | { k: 'nuevo' } | { k: 'analizando' } | { k: 'editor'; id: string };

const INFO0 = (n: number): Info => ({
  lugar: '', zona: '', bebida: '', precio: '', serie: `21 días probando matchas · Día ${n}`, gancho: '',
  color: '', textura: '', sabor: '', notaColor: 0, notaTextura: 0, notaSabor: 0, nota: '', volveria: true, destacado: '',
});

export function App() {
  const [pant, setPant] = useState<Pantalla>({ k: 'inicio' });
  const [prog, setProg] = useState({ msg: '', f: 0 });
  const [nuevo, setNuevo] = useState<{ info: Info; files: File[] } | null>(null);

  async function crear(info: Info, files: File[]) {
    const p: Project = {
      id: uid(), creado: Date.now(), info, clips: [], segments: [], guion: {}, palabras: [], subsOn: true,
      tomasIdx: 0, tomasCands: [], analizado: false,
    };
    setPant({ k: 'analizando' });
    const archivos = files.map((f) => ({ id: uid(), name: f.name, blob: f as Blob }));
    setProg({ msg: 'Guardando tus vídeos en el móvil…', f: 0 });
    for (const a of archivos) await guardarArchivo(`${p.id}/${a.id}`, a.blob);
    await guardarProyecto(p);
    try {
      p.clips = await analizarTodo(archivos, (msg, f) => setProg((x) => ({ msg, f: f ?? x.f })));
    } catch (e) {
      alert('Algo falló al analizar: ' + (e as Error).message);
      setPant({ k: 'inicio' });
      return;
    }
    setProg({ msg: 'Montando tu vídeo…', f: 1 });
    p.tomasCands = candidatasTomas(p.clips);
    p.segments = montar(p);
    p.guion = guionPorDefecto(p.info);
    p.analizado = true;
    await guardarProyecto(p);
    setPant({ k: 'editor', id: p.id });
  }

  if (pant.k === 'inicio') return <Inicio abrir={(id) => setPant({ k: 'editor', id })} nuevo={() => { setNuevo(null); setPant({ k: 'nuevo' }); }} />;
  if (pant.k === 'nuevo') return <Nuevo inicial={nuevo} volver={() => setPant({ k: 'inicio' })} crear={(i, f) => { setNuevo({ info: i, files: f }); crear(i, f); }} />;
  if (pant.k === 'analizando') return <Analizando msg={prog.msg} f={prog.f} />;
  return <Editor id={pant.id} salir={() => setPant({ k: 'inicio' })} />;
}

// ====================================================================== INICIO
function Inicio({ abrir, nuevo }: { abrir: (id: string) => void; nuevo: () => void }) {
  const [ps, setPs] = useState<Project[]>([]);
  const [tips, setTips] = useState(false);
  useEffect(() => { listarProyectos().then((x) => setPs(x.sort((a, b) => b.creado - a.creado))); }, []);
  return (
    <div class="pant">
      <header class="cab"><h1>🍵 heymatchamy</h1><p>Tu estudio de vídeos de matcha</p></header>
      <button class="btn grande" onClick={nuevo}>＋ Nuevo vídeo</button>
      <button class="btn sec" onClick={() => setTips(!tips)}>📋 Qué grabar en cada cafetería</button>
      {tips && <ListaPlanos />}
      <h2>Tus vídeos</h2>
      {!ps.length && <p class="suave">Todavía no hay ninguno. Pulsa «Nuevo vídeo» y sube los clips de tu última cafetería.</p>}
      <div class="lista">
        {ps.map((p) => (
          <div class="item" key={p.id}>
            <div class="item-main" onClick={() => p.analizado ? abrir(p.id) : alert('Este vídeo no terminó de analizarse (se cerró la app). Bórralo y vuelve a crearlo.')}>
              {p.clips[0]?.thumb ? <img src={p.clips[0].thumb} /> : <div class="ph">🍵</div>}
              <div><b>{p.info.lugar || 'Sin nombre'}</b><br /><span class="suave">{new Date(p.creado).toLocaleDateString('es-ES')} · {p.clips.length} clips{p.info.nota ? ' · ' + p.info.nota : ''}</span></div>
            </div>
            <button class="mini" onClick={async () => { if (confirm(`¿Borrar «${p.info.lugar}» y sus vídeos de la app? Los de tu carrete no se tocan.`)) { await borrarProyecto(p); setPs(ps.filter((x) => x.id !== p.id)); } }}>🗑</button>
          </div>
        ))}
      </div>
      <p class="pie">Tus vídeos se quedan en este móvil. Nada se sube a internet.</p>
    </div>
  );
}

function ListaPlanos() {
  return (
    <ol class="tarjeta planos">
      <li><b>Fachada</b>: 3 s, con el móvil quieto (y el cartel si lo hay).</li>
      <li><b>Preparación</b>: el barista, la báscula, el vertido del matcha. A cámara lenta queda genial.</li>
      <li><b>Tu matcha de cerca</b>, junto a la ventana: 5 s, removiendo o con el hielo.</li>
      <li><b>Tu primer sorbo y tu reacción</b>: lo más importante. Apoya el móvil o pide que te graben.</li>
      <li><b>La carta con el precio</b>: 2 s.</li>
      <li><b>Detalles</b>: decoración, comida, lo que te llame la atención.</li>
      <li><b>Tomas falsas</b>: deja grabando mientras charlas o te ríes. La app busca las risas para el final en blanco y negro.</li>
    </ol>
  );
}

// ====================================================================== NUEVO
const CHIPS = {
  color: ['Verde intenso', 'Verde clarito', 'Verde amarillento', 'Beige'],
  textura: ['Cremosa', 'Sedosa', 'Con espumita', 'Aguada', 'Con grumos'],
  sabor: ['Equilibrado', 'Dulce', 'Amargo', 'Terroso', 'Sabe a leche'],
};

function Nuevo({ inicial, volver, crear }: { inicial: { info: Info; files: File[] } | null; volver: () => void; crear: (i: Info, f: File[]) => void }) {
  const [n, setN] = useState(3);
  const [info, setInfo] = useState<Info>(inicial?.info ?? INFO0(3));
  const [files, setFiles] = useState<File[]>(inicial?.files ?? []);
  useEffect(() => {
    listarProyectos().then((ps) => { const k = ps.length + 3; setN(k); if (!inicial) setInfo((i) => ({ ...i, serie: `21 días probando matchas · Día ${k}` })); });
  }, []);
  const set = (k: keyof Info, v: any) => setInfo((i) => ({ ...i, [k]: v }));
  const dur = files.length;

  async function demo() {
    const r = await fetch('/demo/lista');
    const nombres: string[] = await r.json();
    const fs = await Promise.all(nombres.map(async (nm) => new File([await (await fetch('/demo/' + nm)).blob()], nm, { type: 'video/mp4' })));
    setFiles(fs);
    setInfo((i) => ({ ...i, lugar: 'Jade', zona: 'Madrid', bebida: 'Cinnamon honey con avena', nota: '9/10', color: 'Verde intenso', sabor: 'Canela y miel', gancho: 'Aquí te pesan el matcha al gramo', destacado: 'Pesan los ingredientes con mucha precisión. Es una galería de arte muy instagrameable.' }));
  }

  return (
    <div class="pant">
      <button class="volver" onClick={volver}>‹ Volver</button>
      <h1>Nuevo vídeo</h1>
      <label class="subir">
        <input type="file" accept="video/*" multiple onChange={(e) => setFiles([...((e.target as HTMLInputElement).files ?? [])])} />
        <span>🎬 {dur ? `${dur} clips elegidos · cambiar` : 'Elegir los vídeos de la cafetería'}</span>
        <small>Todos, en cualquier orden y duración. La app elige lo mejor.</small>
      </label>
      {import.meta.env.DEV && <button class="btn sec" onClick={demo}>🧪 Cargar clips de prueba (Jade)</button>}

      <div class="tarjeta">
        <Campo l="Cafetería" v={info.lugar} on={(v) => set('lugar', v)} ph="Jade" />
        <Campo l="Barrio o calle" v={info.zona} on={(v) => set('zona', v)} ph="Salamanca" />
        <Campo l="Qué pediste" v={info.bebida} on={(v) => set('bebida', v)} ph="Cinnamon honey con avena" />
        <Campo l="Precio" v={info.precio} on={(v) => set('precio', v)} ph="6,50 €" />
      </div>

      <div class="tarjeta">
        <h3>Tu veredicto</h3>
        <div class="chips">{['6/10', '7/10', '7,5/10', '8/10', '8,5/10', '9/10', '9,5/10', '10/10'].map((x) => <button class={info.nota === x ? 'chip on' : 'chip'} onClick={() => set('nota', x)}>{x}</button>)}</div>
        <div class="chips"><button class={info.volveria ? 'chip on' : 'chip'} onClick={() => set('volveria', true)}>Volvería 👍</button><button class={!info.volveria ? 'chip on' : 'chip'} onClick={() => set('volveria', false)}>No volvería 👎</button></div>
      </div>

      <div class="tarjeta">
        <h3>Ficha del matcha</h3>
        {(['color', 'textura', 'sabor'] as const).map((k) => (
          <div class="ficha-campo">
            <Campo l={k === 'color' ? '🎨 Color' : k === 'textura' ? '🥛 Textura' : '👅 Sabor'} v={info[k]} on={(v) => set(k, v)} ph="Escribe o elige" />
            <div class="chips">{CHIPS[k].map((c) => <button class={info[k] === c ? 'chip on' : 'chip'} onClick={() => set(k, c)}>{c}</button>)}</div>
            <Hojas v={info[k === 'color' ? 'notaColor' : k === 'textura' ? 'notaTextura' : 'notaSabor']} on={(v) => set(k === 'color' ? 'notaColor' : k === 'textura' ? 'notaTextura' : 'notaSabor', v)} />
          </div>
        ))}
      </div>

      <div class="tarjeta">
        <h3>¿Qué es lo que más te gustó?</h3>
        <textarea rows={3} value={info.destacado} onInput={(e) => set('destacado', (e.target as HTMLTextAreaElement).value)} placeholder="Pesan los ingredientes al gramo, es una galería de arte…" />
        <small class="suave">Lo uso para el gancho y el guion.</small>
      </div>

      <div class="tarjeta">
        <Campo l="Serie" v={info.serie} on={(v) => set('serie', v)} ph={`21 días probando matchas · Día ${n}`} />
      </div>

      <button class="btn grande" disabled={!files.length} onClick={() => crear(info, files)}>✨ Montar mi vídeo</button>
      <p class="pie">La primera vez descarga unos 300 MB de "cerebro" (mejor con wifi). Luego queda guardado.</p>
    </div>
  );
}

function Campo({ l, v, on, ph }: { l: string; v: string; on: (v: string) => void; ph?: string }) {
  return <label class="campo"><span>{l}</span><input value={v} placeholder={ph} onInput={(e) => on((e.target as HTMLInputElement).value)} /></label>;
}

function Hojas({ v, on }: { v: number; on: (v: number) => void }) {
  return (
    <div class="hojas">
      <small>Puntuación (opcional):</small>
      {[1, 2, 3, 4, 5].map((k) => <button class={k <= v ? 'hoja on' : 'hoja'} onClick={() => on(v === k ? 0 : k)}>🍃</button>)}
    </div>
  );
}

function Analizando({ msg, f }: { msg: string; f: number }) {
  return (
    <div class="pant centro">
      <div class="taza">🍵</div>
      <h2>Montando tu vídeo</h2>
      <div class="barra"><div style={{ width: `${Math.round(f * 100)}%` }} /></div>
      <p>{msg}</p>
      <p class="suave">Estoy viendo cada clip: dónde está el matcha, la fachada, tu sorbo, las risas para las tomas falsas… No cierres la app.</p>
    </div>
  );
}

// ====================================================================== EDITOR
type Tab = 'planos' | 'textos' | 'voz' | 'exportar';

function Editor({ id, salir }: { id: string; salir: () => void }) {
  const [p, setP] = useState<Project | null>(null);
  const [blobs, setBlobs] = useState<Map<string, Blob>>(new Map());
  const [tab, setTab] = useState<Tab>('planos');
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [zona, setZona] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const cv = useRef<HTMLCanvasElement>(null);
  const pl = useRef<Player | null>(null);
  const voz = useRef<AudioBuffer | null>(null);

  useEffect(() => {
    (async () => {
      const pr = await cargarProyecto(id);
      if (!pr) return salir();
      const m = new Map<string, Blob>();
      for (const c of pr.clips) { const b = await cargarArchivo(`${pr.id}/${c.id}`); if (b) m.set(c.id, b); }
      const vb = await cargarArchivo(`${pr.id}/voz`);
      if (vb && pr.voz) voz.current = await decodificar(vb).catch(() => null);
      setBlobs(m); setP(pr);
    })();
    return () => pl.current?.destruir();
  }, [id]);

  useEffect(() => {
    if (!p || !cv.current) return;
    if (!pl.current) {
      pl.current = new Player(cv.current, p, blobs);
      pl.current.onTime = setT;
      pl.current.onEnd = () => setPlaying(false);
      if (import.meta.env.DEV) (window as any).__player = pl.current;
    } else pl.current.setProject(p);
  }, [p, blobs]);

  useEffect(() => { if (pl.current) { pl.current.zona = zona; pl.current.dibujar(); } }, [zona]);

  function cambiar(fn: (q: Project) => void) {
    if (!p) return;
    const q: Project = JSON.parse(JSON.stringify(p));
    fn(q);
    setP(q);
    guardarProyecto(q);
  }

  async function play() {
    const x = pl.current!;
    if (playing) { x.pause(); setPlaying(false); return; }
    if (!x.mezcla) {
      setOcupado('Preparando el sonido…');
      try { x.setMezcla(await mezclar(p!, blobs, voz.current)); } catch (e) { console.warn(e); }
      setOcupado('');
    }
    x.play(); setPlaying(true);
  }

  if (!p) return <div class="pant centro"><p>Cargando…</p></div>;
  const total = duracionTotal(p.segments);
  const segSel = p.segments.find((s) => s.id === sel) ?? null;

  return (
    <div class="editor">
      <div class="top">
        <button class="volver" onClick={() => { pl.current?.pause(); salir(); }}>‹</button>
        <b>{p.info.lugar || 'Vídeo'}</b>
        <span class="suave">{total.toFixed(1)} s</span>
      </div>
      <div class="visor">
        <canvas ref={cv} onClick={play} />
        {ocupado && <div class="ocupado">{ocupado}</div>}
      </div>
      <div class="controles">
        <button class="redondo" onClick={play}>{playing ? '❚❚' : '▶'}</button>
        <input type="range" min={0} max={total} step={0.01} value={t} onInput={(e) => { pl.current?.seek(+(e.target as HTMLInputElement).value); }} />
        <button class={zona ? 'mini on' : 'mini'} title="Zona segura" onClick={() => setZona(!zona)}>▣</button>
      </div>
      <Linea p={p} t={t} sel={sel} onSel={(sid, ini) => { setSel(sid); setTab('planos'); pl.current?.seek(ini + 0.01); }} />
      <nav class="tabs">
        {(['planos', 'textos', 'voz', 'exportar'] as Tab[]).map((k) => <button class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{{ planos: '🎬 Planos', textos: '✏️ Textos', voz: '🎙 Voz', exportar: '⬇️ Exportar' }[k]}</button>)}
      </nav>
      <div class="panel">
        {tab === 'planos' && <PanelPlanos p={p} seg={segSel} cambiar={cambiar} blobs={blobs} />}
        {tab === 'textos' && <PanelTextos p={p} cambiar={cambiar} />}
        {tab === 'voz' && <PanelVoz p={p} cambiar={cambiar} vozRef={voz} player={pl} setOcupado={setOcupado} />}
        {tab === 'exportar' && <PanelExportar p={p} blobs={blobs} voz={voz.current} />}
      </div>
    </div>
  );
}

function Linea({ p, t, sel, onSel }: { p: Project; t: number; sel: string | null; onSel: (id: string, ini: number) => void }) {
  const total = duracionTotal(p.segments);
  const clips = new Map(p.clips.map((c) => [c.id, c]));
  let ini = 0;
  return (
    <div class="linea">
      <div class="cursor" style={{ left: `${(t / total) * 100}%` }} />
      {p.segments.map((s) => {
        const a = ini; ini += s.dur;
        const sec = SECCIONES.find((x) => x.id === s.section)!;
        return (
          <div key={s.id} class={sel === s.id ? 'seg on' : 'seg'} style={{ flexGrow: s.dur, borderTopColor: sec.color }} onClick={() => onSel(s.id, a)}>
            <img src={clips.get(s.clipId)?.thumb} style={{ filter: s.bw ? 'grayscale(1)' : '' }} />
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ Planos
function PanelPlanos({ p, seg, cambiar }: { p: Project; seg: Segment | null; cambiar: (fn: (q: Project) => void) => void; blobs: Map<string, Blob> }) {
  const r = rangos(p.segments);
  const mod = (fn: (s: Segment, q: Project) => void) => cambiar((q) => { const s = q.segments.find((x) => x.id === seg!.id); if (s) fn(s, q); });
  return (
    <div>
      <div class="leyenda">{SECCIONES.filter((s) => r[s.id]).map((s) => <span><i style={{ background: s.color }} />{s.nombre}</span>)}</div>
      {!seg && (
        <div class="acciones">
          <p class="suave">Toca un plano de la línea de tiempo para cambiarlo.</p>
          <button class="btn sec" onClick={() => cambiar((q) => { q.segments = montar(q); aplicarVoz(q); })}>🔀 Rehacer el montaje</button>
          <button class="btn sec" disabled={p.tomasCands.length < 2} onClick={() => cambiar((q) => {
            q.tomasIdx = (q.tomasIdx + 1) % q.tomasCands.length;
            q.segments = q.segments.filter((s) => s.section !== 'tomas');
            const s = segTomas(q); if (s) q.segments.push(s);
          })}>🙈 Probar otra toma falsa ({p.tomasIdx + 1}/{p.tomasCands.length})</button>
          {!r.tomas && <button class="btn sec" onClick={() => cambiar((q) => { const s = segTomas(q); if (s) q.segments.push(s); })}>➕ Añadir tomas falsas</button>}
        </div>
      )}
      {seg && <EditarPlano p={p} seg={seg} mod={mod} cambiar={cambiar} />}
    </div>
  );
}

function EditarPlano({ p, seg, mod, cambiar }: { p: Project; seg: Segment; mod: (fn: (s: Segment, q: Project) => void) => void; cambiar: (fn: (q: Project) => void) => void }) {
  const clip = p.clips.find((c) => c.id === seg.clipId)!;
  const maxStart = Math.max(0, clip.dur - seg.dur * seg.speed);
  return (
    <div class="editar">
      <div class="fila">
        <b>{SECCIONES.find((x) => x.id === seg.section)?.nombre}</b>
        <select value={seg.section} onChange={(e) => mod((s) => { s.section = (e.target as HTMLSelectElement).value as SectionId; })}>
          {SECCIONES.map((x) => <option value={x.id}>{x.nombre}</option>)}
        </select>
      </div>
      <label class="campo"><span>Momento del clip ({seg.start.toFixed(1)} s)</span>
        <input type="range" min={0} max={maxStart} step={0.05} value={seg.start} onInput={(e) => mod((s) => { s.start = +(e.target as HTMLInputElement).value; })} /></label>
      <label class="campo"><span>Duración ({seg.dur.toFixed(1)} s)</span>
        <input type="range" min={0.5} max={4} step={0.1} value={seg.dur} onInput={(e) => mod((s) => { s.dur = +(e.target as HTMLInputElement).value; if (s.start + s.dur * s.speed > clip.dur) s.start = Math.max(0, clip.dur - s.dur * s.speed); })} /></label>
      <label class="campo"><span>Encuadre vertical</span>
        <input type="range" min={0} max={1} step={0.05} value={seg.focus[1]} onInput={(e) => mod((s) => { s.focus = [s.focus[0], +(e.target as HTMLInputElement).value]; })} /></label>
      <label class="campo"><span>Encuadre horizontal</span>
        <input type="range" min={0} max={1} step={0.05} value={seg.focus[0]} onInput={(e) => mod((s) => { s.focus = [+(e.target as HTMLInputElement).value, s.focus[1]]; })} /></label>
      <label class="campo"><span>Acercar ({seg.crop.toFixed(2)}x)</span>
        <input type="range" min={1} max={2} step={0.05} value={seg.crop} onInput={(e) => mod((s) => { s.crop = +(e.target as HTMLInputElement).value; })} /></label>
      <div class="chips">
        {(['in', 'out', 'golpe', 'fijo'] as Zoom[]).map((z) => <button class={seg.zoom === z ? 'chip on' : 'chip'} onClick={() => mod((s) => { s.zoom = z; })}>{{ in: 'Zoom ↗', out: 'Zoom ↘', golpe: 'Golpe', fijo: 'Fijo' }[z]}</button>)}
      </div>
      <div class="chips">
        {[1, 0.6].map((v) => <button class={seg.speed === v ? 'chip on' : 'chip'} onClick={() => mod((s) => { s.speed = v; if (s.start + s.dur * v > clip.dur) s.start = Math.max(0, clip.dur - s.dur * v); })}>{v === 1 ? 'Velocidad normal' : 'Cámara lenta'}</button>)}
        <button class={seg.bw ? 'chip on' : 'chip'} onClick={() => mod((s) => { s.bw = !s.bw; })}>Blanco y negro</button>
        <button class={seg.clipVol > 0.5 ? 'chip on' : 'chip'} onClick={() => mod((s) => { s.clipVol = s.clipVol > 0.5 ? 0.15 : 1; })}>🔊 Sonido original</button>
      </div>
      <h4>Cambiar por otro clip</h4>
      <div class="galeria">
        {p.clips.map((c) => (
          <img src={c.thumb} class={c.id === seg.clipId ? 'on' : ''} onClick={() => mod((s) => { s.clipId = c.id; s.start = Math.min(s.start, Math.max(0, c.dur - s.dur * s.speed)); })} />
        ))}
      </div>
      <div class="fila">
        <button class="btn sec" onClick={() => cambiar((q) => { const i = q.segments.findIndex((x) => x.id === seg.id); if (i > 0) [q.segments[i - 1], q.segments[i]] = [q.segments[i], q.segments[i - 1]]; })}>◀ Mover</button>
        <button class="btn sec" onClick={() => cambiar((q) => { const i = q.segments.findIndex((x) => x.id === seg.id); if (i < q.segments.length - 1) [q.segments[i + 1], q.segments[i]] = [q.segments[i], q.segments[i + 1]]; })}>Mover ▶</button>
        <button class="btn sec" onClick={() => cambiar((q) => { const i = q.segments.findIndex((x) => x.id === seg.id); q.segments.splice(i + 1, 0, { ...seg, id: uid() }); })}>Duplicar</button>
        <button class="btn peligro" onClick={() => cambiar((q) => { q.segments = q.segments.filter((x) => x.id !== seg.id); })}>Quitar</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Textos
function PanelTextos({ p, cambiar }: { p: Project; cambiar: (fn: (q: Project) => void) => void }) {
  const set = (k: keyof Info, v: any) => cambiar((q) => { (q.info as any)[k] = v; });
  return (
    <div>
      <label class="campo"><span>Gancho (primer segundo, máx. 7 palabras)</span>
        <input value={p.info.gancho} onInput={(e) => set('gancho', (e.target as HTMLInputElement).value)} placeholder="Escribe o elige una idea" /></label>
      <div class="chips">{ideasGancho(p.info).map((g) => <button class="chip" onClick={() => set('gancho', g)}>{g}</button>)}</div>
      <Campo l="Serie" v={p.info.serie} on={(v) => set('serie', v)} />
      <Campo l="Cafetería" v={p.info.lugar} on={(v) => set('lugar', v)} />
      <Campo l="Barrio o calle" v={p.info.zona} on={(v) => set('zona', v)} />
      <Campo l="🎨 Color" v={p.info.color} on={(v) => set('color', v)} />
      <Campo l="🥛 Textura" v={p.info.textura} on={(v) => set('textura', v)} />
      <Campo l="👅 Sabor" v={p.info.sabor} on={(v) => set('sabor', v)} />
      <Campo l="Nota" v={p.info.nota} on={(v) => set('nota', v)} />
      <Campo l="Precio" v={p.info.precio} on={(v) => set('precio', v)} />
      <div class="chips">
        <button class={p.info.volveria ? 'chip on' : 'chip'} onClick={() => set('volveria', !p.info.volveria)}>{p.info.volveria ? 'Volvería 👍' : 'No volvería 👎'}</button>
        <button class={p.subsOn ? 'chip on' : 'chip'} onClick={() => cambiar((q) => { q.subsOn = !q.subsOn; })}>Subtítulos {p.subsOn ? 'sí' : 'no'}</button>
      </div>
      {p.palabras.length > 0 && <>
        <h4>Subtítulos (toca una palabra para corregirla)</h4>
        <div class="subs">{p.palabras.map((w, i) => <span onClick={() => { const n = prompt('Corregir palabra', w.w); if (n !== null) cambiar((q) => { if (n.trim()) q.palabras[i].w = n.trim(); else q.palabras.splice(i, 1); }); }}>{w.w} </span>)}</div>
      </>}
    </div>
  );
}

// ------------------------------------------------------------------ Voz
function PanelVoz({ p, cambiar, vozRef, player, setOcupado }: {
  p: Project; cambiar: (fn: (q: Project) => void) => void; vozRef: { current: AudioBuffer | null };
  player: { current: Player | null }; setOcupado: (s: string) => void;
}) {
  const [grabando, setGrabando] = useState(false);
  const [estado, setEstado] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  const trozos = useRef<Blob[]>([]);
  const r = rangos(p.segments);

  async function procesar(blob: Blob) {
    setEstado('Guardando tu voz…');
    await guardarArchivo(`${p.id}/voz`, blob);
    const buf = await decodificar(blob);
    vozRef.current = buf;
    const off = inicioVoz(buf);
    // 16 kHz mono para Whisper
    const oc = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000);
    const s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start();
    const mono = (await oc.startRendering()).getChannelData(0);
    const dicho = await transcribir(mono, (m) => setEstado(m));
    setEstado('Sincronizando el vídeo con tu voz…');
    cambiar((q) => {
      q.voz = { offset: off, dur: buf.duration };
      q.dicho = dicho;
      aplicarVoz(q);
    });
    setEstado('¡Listo! Dale al ▶ para verlo con tu voz y subtítulos.');
  }

  if (import.meta.env.DEV) (window as any).__procesarVoz = (b: Blob) => procesar(b);

  async function grabar() {
    if (grabando) { rec.current?.stop(); return; }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
    const tipo = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
    const m = new MediaRecorder(stream, { mimeType: tipo });
    trozos.current = [];
    m.ondataavailable = (e) => trozos.current.push(e.data);
    m.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setGrabando(false);
      player.current?.pause();
      procesar(new Blob(trozos.current, { type: tipo })).catch((e) => setEstado('Error: ' + e.message));
    };
    rec.current = m;
    m.start();
    setGrabando(true);
    // el vídeo suena en silencio mientras grabas, para que veas por dónde vas
    if (player.current) { player.current.silenciar = true; player.current.seek(0); player.current.play(); player.current.silenciar = false; }
  }

  return (
    <div>
      <p class="suave">Lee el guion con tu tono normal. No hace falta clavarlo: el vídeo se ajusta a tu voz y lo que improvises sale en los subtítulos.</p>
      <div class="guion">
        {ORDEN_VOZ.filter((s) => r[s]).map((s) => (
          <label class="campo"><span>{SECCIONES.find((x) => x.id === s)!.nombre}</span>
            <textarea rows={2} value={p.guion[s] ?? ''} onInput={(e) => cambiar((q) => { q.guion[s] = (e.target as HTMLTextAreaElement).value; })} /></label>
        ))}
      </div>
      <button class="btn sec" onClick={() => cambiar((q) => { q.guion = guionPorDefecto(q.info); })}>↺ Regenerar guion con los textos</button>
      <button class={grabando ? 'btn grande rec' : 'btn grande'} onClick={grabar}>{grabando ? '■ Parar' : '🎙 Grabar voz'}</button>
      <label class="btn sec subir-audio">📁 Subir nota de voz<input type="file" accept="audio/*,video/*" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) procesar(f).catch((er) => setEstado('Error: ' + er.message)); }} /></label>
      {estado && <p class="estado">{estado}</p>}
      {p.voz && <button class="btn peligro" onClick={() => { vozRef.current = null; cambiar((q) => { q.voz = undefined; q.palabras = []; q.dicho = undefined; }); setOcupado(''); }}>Quitar la voz</button>}
    </div>
  );
}

/** Ajusta secciones y subtítulos a la voz ya transcrita. */
export function aplicarVoz(q: Project) {
  if (!q.dicho || !q.voz) return;
  const dicho = q.dicho.map((w) => ({ ...w, a: w.a - q.voz!.offset, b: w.b - q.voz!.offset })).filter((w) => w.b > 0);
  const { inicios, subs } = alinear(q, dicho);
  const fin = dicho.length ? dicho[dicho.length - 1].b : q.voz.dur - q.voz.offset;
  ajustarSecciones(q, duracionesDesdeVoz(q, inicios, fin));
  q.palabras = subs as Word[];
}

// ------------------------------------------------------------------ Exportar
function PanelExportar({ p, blobs, voz }: { p: Project; blobs: Map<string, Blob>; voz: AudioBuffer | null }) {
  const [f, setF] = useState(-1);
  const [msg, setMsg] = useState('');
  const [video, setVideo] = useState<Blob | null>(null);
  const [texto, setTexto] = useState(textoPublicacion(p.info));
  const url = video ? URL.createObjectURL(video) : '';
  const nombre = `heymatchamy-${(p.info.lugar || 'video').toLowerCase().replace(/\s+/g, '-')}.mp4`;

  async function crear() {
    setF(0); setMsg('Preparando el sonido…');
    try {
      const mez = await mezclar(p, blobs, voz);
      const b = await exportar(p, blobs, mez, (x, m) => { setF(x); setMsg(m); });
      setVideo(b);
    } catch (e) {
      setMsg('No se pudo crear: ' + (e as Error).message);
    }
  }

  async function compartir() {
    const file = new File([video!], nombre, { type: 'video/mp4' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: texto }).catch(() => {});
    else descargar(video!, nombre);
  }

  async function portada() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    const s = p.segments[0];
    const b = blobs.get(s.clipId)!;
    const v = document.createElement('video');
    v.src = URL.createObjectURL(b); v.muted = true; v.playsInline = true;
    await new Promise((r) => { v.onloadeddata = r; });
    v.currentTime = s.start + 0.5;
    await new Promise((r) => { v.onseeked = r; });
    dibujarPlano(ctx, v, v.videoWidth, v.videoHeight, s, 0.5);
    dibujarCapas(ctx, p, 0.6, grupos([]));
    c.toBlob((bl) => bl && descargar(bl, nombre.replace('.mp4', '-portada.jpg')), 'image/jpeg', 0.92);
  }

  return (
    <div>
      {!video && f < 0 && <>
        <p class="suave">Crea el MP4 final: 1080×1920, sin marcas de agua, listo para TikTok e Instagram. La música en tendencia añádela desde la app al publicar.</p>
        {!p.voz && <p class="aviso">Todavía no has grabado la voz. Puedes exportarlo igual (sin voz ni subtítulos).</p>}
        <button class="btn grande" onClick={crear}>⬇️ Crear vídeo final</button>
      </>}
      {f >= 0 && !video && <><div class="barra"><div style={{ width: `${Math.round(f * 100)}%` }} /></div><p>{msg}</p><p class="suave">Mantén la app abierta y la pantalla encendida.</p></>}
      {video && <>
        <video src={url} controls playsInline class="resultado" />
        <button class="btn grande" onClick={compartir}>📤 Guardar o compartir</button>
        <button class="btn sec" onClick={() => descargar(video, nombre)}>Descargar archivo</button>
        <button class="btn sec" onClick={() => { setVideo(null); setF(-1); }}>Volver a crear</button>
      </>}
      <button class="btn sec" onClick={portada}>🖼 Descargar portada (para Instagram)</button>
      <h4>Texto de la publicación</h4>
      <textarea rows={8} value={texto} onInput={(e) => setTexto((e.target as HTMLTextAreaElement).value)} />
      <button class="btn sec" onClick={() => navigator.clipboard.writeText(texto).then(() => alert('Copiado'))}>📋 Copiar texto y hashtags</button>
    </div>
  );
}

function descargar(b: Blob, nombre: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
