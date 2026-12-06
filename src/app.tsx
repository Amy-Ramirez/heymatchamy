import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Cat, Info, Project, Segment, SectionId, Word, Zoom } from './types';
import { SECCIONES } from './types';
import { guardarProyecto, cargarProyecto, listarProyectos, borrarProyecto, guardarArchivo, cargarArchivo, actualizarProyecto, borrarArchivo } from './lib/db';
import { anadirVideos, arrancar, esperarFin, pantallaEncendida, recuperar, suscribir, type Estado } from './lib/trabajo';
import { ajustes, guardarAjustes, type Ajustes } from './lib/ajustes';
import { ESTILOS } from './lib/musica';
import { montar, candidatasTomas, segTomas, uid, rangos, ajustarSecciones, duracionTotal, mejoresVentanas, PLANTILLA_V } from './lib/autoedit';
import { guionPorDefecto, ideasGancho, alinear, duracionesDesdeVoz, textoPublicacion, ORDEN_VOZ, type Red } from './lib/guion';
import { Player } from './lib/player';
import { aplicarSugerencia, sugerir } from './lib/sugerencias';
import { mezclar, decodificar, inicioVoz, MUSICA0 } from './lib/audio';
import { transcribir } from './lib/ai';
import { exportar } from './lib/export';
import { W, H, dibujarPlano, dibujarCapas, grupos } from './lib/render';

type Pantalla = { k: 'inicio' } | { k: 'nuevo'; id?: string } | { k: 'montando'; id: string } | { k: 'editor'; id: string } | { k: 'ajustes' };

const INFO0 = (n: number): Info => ({
  lugar: '', zona: '', bebida: '', precio: '', serie: `21 días probando matchas · Día ${n}`, gancho: '',
  color: '', textura: '', sabor: '', notaColor: 0, notaTextura: 0, notaSabor: 0, nota: '', volveria: true, destacado: '', comida: '',
});

export function App() {
  const [pant, setPant] = useState<Pantalla>({ k: 'inicio' });
  document.body.dataset.pantalla = pant.k; // para actualizar la app solo desde el inicio
  if (pant.k === 'inicio') return <Inicio abrir={(p) => setPant(p.analizado ? { k: 'editor', id: p.id } : { k: 'nuevo', id: p.id })} nuevo={() => setPant({ k: 'nuevo' })} ajustes={() => setPant({ k: 'ajustes' })} />;
  if (pant.k === 'ajustes') return <PantAjustes volver={() => setPant({ k: 'inicio' })} />;
  if (pant.k === 'nuevo') return <Nuevo id={pant.id} volver={() => setPant({ k: 'inicio' })} montar={(id) => setPant({ k: 'montando', id })} />;
  if (pant.k === 'montando') return <Montando id={pant.id} listo={() => setPant({ k: 'editor', id: pant.id })} volver={() => setPant({ k: 'nuevo', id: pant.id })} />;
  return <Editor id={pant.id} salir={() => setPant({ k: 'inicio' })} />;
}

// ====================================================================== INICIO
function Inicio({ abrir, nuevo, ajustes: irAjustes }: { abrir: (p: Project) => void; nuevo: () => void; ajustes: () => void }) {
  const [ps, setPs] = useState<Project[]>([]);
  const [tips, setTips] = useState(false);
  useEffect(() => { listarProyectos().then((x) => setPs(x.sort((a, b) => b.creado - a.creado))); }, []);
  return (
    <div class="pant">
      <header class="cab"><button class="mini ajustes" onClick={irAjustes} aria-label="Ajustes">⚙️</button><h1>🍵 heymatchamy</h1><p>Tu estudio de vídeos de matcha</p></header>
      <button class="btn grande" onClick={nuevo}>＋ Nuevo vídeo</button>
      <button class="btn sec" onClick={() => setTips(!tips)}>📋 Qué grabar en cada cafetería</button>
      {tips && <ListaPlanos />}
      <h2>Tus vídeos</h2>
      {!ps.length && <p class="suave">Todavía no hay ninguno. Pulsa «Nuevo vídeo» y sube los clips de tu última cafetería.</p>}
      <div class="lista">
        {ps.map((p) => {
          const falta = (p.pendientes?.length ?? 0);
          const sub = p.analizado
            ? `${new Date(p.creado).toLocaleDateString('es-ES')} · ${p.clips.length} clips${p.info.nota ? ' · ' + p.info.nota : ''}`
            : falta ? `Sin terminar · ${p.clips.length} de ${p.clips.length + falta} vídeos analizados · toca para seguir` : 'Sin terminar · toca para seguir';
          return (
            <div class="item" key={p.id}>
              <div class="item-main" onClick={async () => abrir(await recuperar(p))}>
                {p.clips[0]?.thumb ? <img src={p.clips[0].thumb} /> : <div class="ph">🍵</div>}
                <div><b>{p.info.lugar || 'Sin nombre'}</b><br /><span class={p.analizado ? 'suave' : 'suave pendiente'}>{sub}</span></div>
              </div>
              <button class="mini" onClick={async () => { if (confirm(`¿Borrar «${p.info.lugar || 'este vídeo'}» y sus vídeos de la app? Los de tu carrete no se tocan.`)) { await borrarProyecto(p); setPs(ps.filter((x) => x.id !== p.id)); } }}>🗑</button>
            </div>
          );
        })}
      </div>
      <p class="pie">Tus vídeos se quedan en este móvil. Nada se sube a internet.<br />Versión del {__VERSION__}</p>
    </div>
  );
}

function ListaPlanos() {
  return (
    <ol class="tarjeta planos">
      <li><b>El plano gancho</b>: el vertido del matcha sobre la leche o el hielo, de cerca. Es lo primero que se ve: que sea lo más bonito.</li>
      <li><b>Fachada</b>: 3 s, con el móvil quieto (y el cartel con el nombre: la app lo lee si activas la IA).</li>
      <li><b>Preparación</b>: el barista, la báscula, el batidor. Graba también el sonido: el «ASMR» del batido engancha.</li>
      <li><b>Tu matcha de cerca</b>, junto a la ventana: 5 s, removiendo o con el hielo.</li>
      <li><b>Tu primer sorbo y tu reacción</b>: lo más importante. Apoya el móvil o pide que te graben.</li>
      <li><b>La carta con el precio</b>: 2 s y legible. El precio es lo que más se comenta y se guarda.</li>
      <li><b>Comida y detalles</b>: si pides algo de comer, un plano de cerca; decoración, lo que te llame la atención.</li>
      <li><b>La parte graciosa</b>: deja grabando mientras charlas o te ríes. Luego eliges los segundos en la app.</li>
    </ol>
  );
}

// ====================================================================== AJUSTES
function PantAjustes({ volver }: { volver: () => void }) {
  const [a, setA] = useState<Ajustes>(ajustes());
  const set = (k: keyof Ajustes, v: string) => { const n = { ...a, [k]: v }; setA(n); guardarAjustes(n); };
  return (
    <div class="pant">
      <button class="volver" onClick={volver}>‹ Volver</button>
      <h1>Ajustes</h1>
      <div class="tarjeta">
        <Campo l="Ciudad (para los textos y hashtags)" v={a.ciudad} on={(v) => set('ciudad', v)} ph="Madrid" />
      </div>
      <div class="tarjeta">
        <h3>Hashtags que van siempre</h3>
        <Campo l="TikTok" v={a.hashtagsTikTok} on={(v) => set('hashtagsTikTok', v)} />
        <Campo l="Instagram (máximo 5 en total)" v={a.hashtagsInsta} on={(v) => set('hashtagsInsta', v)} />
        <small class="suave">La app añade sola los de la ciudad y la cafetería.</small>
      </div>
    </div>
  );
}

// ====================================================================== NUEVO
const CHIPS = {
  color: ['Verde intenso', 'Verde clarito', 'Verde amarillento', 'Beige'],
  textura: ['Cremosa', 'Sedosa', 'Con espumita', 'Aguada', 'Con grumos'],
  sabor: ['Equilibrado', 'Dulce', 'Amargo', 'Terroso', 'Sabe a leche'],
};

function Nuevo({ id, volver, montar: irMontar }: { id?: string; volver: () => void; montar: (id: string) => void }) {
  const [pid, setPid] = useState<string | null>(id ?? null);
  const [p, setP] = useState<Project | null>(null);
  const [info, setInfo] = useState<Info>(INFO0(3));
  const [est, setEst] = useState<Estado | null>(null);
  const [recorte, setRecorte] = useState<{ blob: Blob; clipId: string; inicial?: { start: number; dur: number } } | null>(null);
  const infoRef = useRef(info); infoRef.current = info;
  const autoRef = useRef<Project['auto']>({});

  // proyecto existente (reanudar) o número de día para uno nuevo
  useEffect(() => {
    (async () => {
      if (id) {
        const q = await cargarProyecto(id);
        if (!q) return volver();
        setP(q); setInfo({ ...INFO0(3), ...q.info }); autoRef.current = q.auto ?? {};
        if (q.pendientes?.length) arrancar(id);
      } else {
        const ps = await listarProyectos();
        setInfo((i) => ({ ...i, serie: `21 días probando matchas · Día ${ps.length + 3}` }));
      }
    })();
  }, [id]);

  // lo que va llegando del análisis en segundo plano
  useEffect(() => suscribir((e, q) => {
    if (!pid || e?.id !== pid) return;
    setEst(e);
    if (!q || q.id !== pid) return;
    setP(q);
    // los textos sugeridos entran solo donde no has escrito tú
    const local = infoRef.current, prevAuto = autoRef.current ?? {};
    const mezcla: Info = { ...local };
    for (const k of Object.keys(q.info) as (keyof Info)[]) {
      const v = local[k];
      if (v === '' || v === undefined || (typeof v === 'string' && v === prevAuto[k])) (mezcla as any)[k] = q.info[k];
    }
    autoRef.current = q.auto ?? {};
    setInfo(mezcla);
  }), [pid]);

  function set(k: keyof Info, v: any) {
    setInfo((i) => ({ ...i, [k]: v }));
    if (pid) actualizarProyecto(pid, (q) => { (q.info as any)[k] = v; });
  }

  async function asegurarProyecto(): Promise<string> {
    if (pid) return pid;
    const q: Project = {
      id: uid(), creado: Date.now(), info: infoRef.current, clips: [], segments: [], guion: {}, palabras: [], subsOn: true,
      tomasIdx: 0, tomasCands: [], analizado: false, pendientes: [],
    };
    await guardarProyecto(q);
    setPid(q.id); setP(q);
    return q.id;
  }

  async function elegirVideos(fs: File[]) {
    if (!fs.length) return;
    const id = await asegurarProyecto();
    anadirVideos(id, fs, fs.map((f) => f.name));
  }

  async function subirGraciosa(f: File) {
    const id = await asegurarProyecto();
    const [cid] = anadirVideos(id, [f], [f.name], true);
    setRecorte({ blob: f, clipId: cid });
  }

  async function elegirGraciosaDe(clipId: string) {
    const b = await cargarArchivo(`${pid}/${clipId}`);
    if (b) setRecorte({ blob: b, clipId, inicial: p?.graciosa?.clipId === clipId ? p.graciosa : undefined });
  }



  async function demo() {
    const nombres: string[] = await (await fetch('/demo/lista')).json();
    const fs = await Promise.all(nombres.map(async (nm) => new File([await (await fetch('/demo/' + nm)).blob()], nm, { type: 'video/mp4' })));
    elegirVideos(fs);
  }

  const analizados = p?.clips.filter((c) => !c.soloGraciosa) ?? [];
  const total = (p?.clips.length ?? 0) + (p?.fallidos?.length ?? 0) + (p?.pendientes?.length ?? 0);
  const hechos = (p?.clips.length ?? 0) + (p?.fallidos?.length ?? 0);
  const trabajando = !!pid && (est?.activo || hechos < total);
  const auto = (k: keyof Info) => !!info[k] && autoRef.current?.[k] === info[k];
  const graciosa = p?.graciosa;
  const clipGraciosa = graciosa && p?.clips.find((c) => c.id === graciosa.clipId);
  const ph = trabajando ? 'Se escribe solo al analizar tus vídeos…' : 'Escribe aquí';

  return (
    <div class="pant">
      <button class="volver" onClick={volver}>‹ Volver</button>
      <h1>Nuevo vídeo</h1>
      <label class="subir">
        <input type="file" accept="video/*" multiple onChange={(e) => { const i = e.target as HTMLInputElement; elegirVideos([...(i.files ?? [])]); i.value = ''; }} />
        <span>🎬 {total ? `${total} vídeos · añadir más` : 'Elegir los vídeos de la cafetería'}</span>
        <small>Todos, en cualquier orden y duración. Mientras los analizo, puedes ir rellenando lo de abajo.</small>
      </label>
      {import.meta.env.DEV && !total && <button class="btn sec" onClick={demo}>🧪 Cargar clips de prueba (Jade)</button>}
      {pid && total > 0 && (
        <div class="tarjeta progreso">
          <div class="barra"><div style={{ width: `${Math.round((hechos / Math.max(1, total)) * 100)}%` }} /></div>
          <small class="suave">{trabajando ? (est?.msg || 'Preparando…') : `✅ ${analizados.length} vídeos analizados`}{p?.fallidos?.length ? ` · ${p.fallidos.length} no se pudieron leer (vuelve a añadirlos)` : ''}</small>
          {analizados.length > 0 && <div class="galeria peque">{analizados.map((c) => <img src={c.thumb} title={c.name} />)}</div>}
        </div>
      )}

      <div class="tarjeta">
        <h3>😂 La parte graciosa del final</h3>
        <p class="suave">Sale después del pitido, en blanco y negro y con el sonido real. Elige el vídeo y recorta los segundos exactos.</p>
        {clipGraciosa && graciosa ? (
          <div class="fila graciosa">
            <img src={clipGraciosa.thumb} />
            <div class="crece"><b>Del {graciosa.start.toFixed(1)} s al {(graciosa.start + graciosa.dur).toFixed(1)} s</b><br /><small class="suave">{graciosa.dur.toFixed(1)} s · {clipGraciosa.name}</small></div>
            <button class="mini" onClick={() => elegirGraciosaDe(graciosa.clipId)}>✂️</button>
            <button class="mini" onClick={() => pid && actualizarProyecto(pid, (q) => { q.graciosa = undefined; }).then((q) => q && setP(q))}>✕</button>
          </div>
        ) : graciosa ? <p class="suave">Analizando el vídeo gracioso…</p> : (
          <>
            <label class="btn sec subir-audio">📎 Subir el vídeo gracioso<input type="file" accept="video/*" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) subirGraciosa(f); (e.target as HTMLInputElement).value = ''; }} /></label>
            {analizados.length > 0 && <><small class="suave">…o tócalo si ya está entre los que has subido:</small>
              <div class="galeria peque">{analizados.map((c) => <img src={c.thumb} onClick={() => elegirGraciosaDe(c.id)} />)}</div></>}
            <small class="suave">Si no eliges ninguna, busco yo un momento en el que salgas tú.</small>
          </>
        )}
      </div>

      <div class="tarjeta">
        <Campo l="Cafetería" v={info.lugar} on={(v) => set('lugar', v)} ph="Nombre de la cafetería" />
        <Campo l="Barrio o calle" v={info.zona} on={(v) => set('zona', v)} ph="Barrio" />
        <Campo l="Qué pediste" v={info.bebida} on={(v) => set('bebida', v)} ph={ph} auto={auto('bebida')} />
        <Campo l="Precio" v={info.precio} on={(v) => set('precio', v)} ph="p. ej. 5,50 €" />
        <Campo l="Qué comiste (si pediste algo)" v={info.comida ?? ''} on={(v) => set('comida', v)} ph={trabajando ? ph : 'Nada'} auto={auto('comida')} />
      </div>

      <div class="tarjeta">
        <h3>Tu veredicto</h3>
        <div class="chips">{['6/10', '7/10', '7,5/10', '8/10', '8,5/10', '9/10', '9,5/10', '10/10'].map((x) => <button class={info.nota === x ? 'chip on' : 'chip'} onClick={() => set('nota', x)}>{x}</button>)}</div>
      </div>

      <div class="tarjeta">
        <h3>Ficha del matcha</h3>
        {(['color', 'textura', 'sabor'] as const).map((k) => {
          const sug = p?.auto?.[k];
          const ops = [...new Set([sug, ...CHIPS[k]].filter(Boolean) as string[])];
          return (
            <div class="ficha-campo">
              <Campo l={k === 'color' ? '🎨 Color' : k === 'textura' ? '🥛 Textura' : '👅 Sabor'} v={info[k]} on={(v) => set(k, v)} ph={ph} auto={auto(k)} />
              <div class="chips">{ops.map((c) => <button class={info[k] === c ? 'chip on' : 'chip'} onClick={() => set(k, c)}>{c}</button>)}</div>
              {k === 'sabor' && auto('sabor') && <small class="suave">El sabor no se ve: lo intuyo por el tipo de matcha. Cámbialo si no es así.</small>}
              <Hojas v={info[k === 'color' ? 'notaColor' : k === 'textura' ? 'notaTextura' : 'notaSabor']} on={(v) => set(k === 'color' ? 'notaColor' : k === 'textura' ? 'notaTextura' : 'notaSabor', v)} />
            </div>
          );
        })}
      </div>

      <div class="tarjeta">
        <h3>¿Qué destacarías? {auto('destacado') && <span class="auto">✨ de tus vídeos</span>}</h3>
        <textarea rows={3} value={info.destacado} onInput={(e) => set('destacado', (e.target as HTMLTextAreaElement).value)} placeholder={ph} />
        <small class="suave">Lo uso para el guion y la descripción de la publicación.</small>
      </div>

      <div class="tarjeta">
        <label class="campo"><span>Gancho: el texto del primer segundo (máx. 7 palabras) {auto('gancho') && <span class="auto">✨</span>}</span>
          <input value={info.gancho} onInput={(e) => set('gancho', (e.target as HTMLInputElement).value)} placeholder={ph} /></label>
        <div class="chips">{ideasGancho(info, p?.ganchos).slice(0, 6).map((g) => <button class={info.gancho === g ? 'chip on' : 'chip'} onClick={() => set('gancho', g)}>{g}</button>)}</div>
        <Campo l="Serie" v={info.serie} on={(v) => set('serie', v)} />
      </div>

      <button class="btn grande" disabled={!pid || !total} onClick={() => pid && irMontar(pid)}>✨ Montar mi vídeo</button>
      {trabajando && <p class="pie">Si le das ya, termino de analizar y lo monto. No bloquees el móvil mientras tanto.</p>}
      <p class="pie">La primera vez descarga unos 150 MB de "cerebro" (mejor con wifi). Luego queda guardado.</p>
      {recorte && pid && <Recortador blob={recorte.blob} inicial={recorte.inicial} cancelar={() => setRecorte(null)}
        listo={(start, dur) => { const g = { clipId: recorte.clipId, start, dur }; setRecorte(null); actualizarProyecto(pid, (q) => { q.graciosa = g; }).then((q) => q && setP(q)); }} />}
    </div>
  );
}

function Campo({ l, v, on, ph, auto }: { l: string; v: string; on: (v: string) => void; ph?: string; auto?: boolean }) {
  return <label class="campo"><span>{l} {auto && <span class="auto">✨ de tus vídeos</span>}</span><input value={v} placeholder={ph} onInput={(e) => on((e.target as HTMLInputElement).value)} /></label>;
}

function Hojas({ v, on }: { v: number; on: (v: number) => void }) {
  return (
    <div class="hojas">
      <small>Puntuación (opcional):</small>
      {[1, 2, 3, 4, 5].map((k) => <button class={k <= v ? 'hoja on' : 'hoja'} onClick={() => on(v === k ? 0 : k)}>🍃</button>)}
    </div>
  );
}

/** Para elegir los segundos exactos de la parte graciosa. */
function Recortador({ blob, inicial, listo, cancelar }: { blob: Blob; inicial?: { start: number; dur: number }; listo: (start: number, dur: number) => void; cancelar: () => void }) {
  const v = useRef<HTMLVideoElement>(null);
  const [url] = useState(() => URL.createObjectURL(blob));
  const [dur, setDur] = useState(0);
  const [a, setA] = useState(inicial?.start ?? 0);
  const [b, setB] = useState(inicial ? inicial.start + inicial.dur : 0);
  const [viendo, setViendo] = useState(false);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const MAX = 10;
  function cargado() {
    const d = v.current!.duration || 0;
    setDur(d);
    if (!inicial) { const ini = Math.max(0, d - Math.min(3, d)); setA(ini); setB(d); if (v.current) v.current.currentTime = ini; }
    else if (v.current) v.current.currentTime = inicial.start;
  }
  function mover(k: 'a' | 'b', x: number) {
    if (k === 'a') { const na = Math.min(x, b - 0.5); setA(na); if (b - na > MAX) setB(na + MAX); if (v.current) v.current.currentTime = na; }
    else { const nb = Math.max(x, a + 0.5); setB(nb); if (nb - a > MAX) setA(nb - MAX); if (v.current) v.current.currentTime = nb; }
    v.current?.pause(); setViendo(false);
  }
  function ver() {
    const x = v.current!;
    if (viendo) { x.pause(); setViendo(false); return; }
    x.currentTime = a; x.muted = false; x.play(); setViendo(true);
  }
  return (
    <div class="modal">
      <div class="modal-caja">
        <h3>✂️ Recorta la parte graciosa</h3>
        <video ref={v} src={url} playsInline preload="auto" class="recorte" onLoadedMetadata={cargado}
          onTimeUpdate={() => { const x = v.current!; if (viendo && x.currentTime >= b) { x.pause(); setViendo(false); } }} />
        {dur > 0 ? <>
          <label class="campo"><span>Empieza en {a.toFixed(1)} s</span>
            <input type="range" min={0} max={dur} step={0.1} value={a} onInput={(e) => mover('a', +(e.target as HTMLInputElement).value)} /></label>
          <label class="campo"><span>Termina en {b.toFixed(1)} s</span>
            <input type="range" min={0} max={dur} step={0.1} value={b} onInput={(e) => mover('b', +(e.target as HTMLInputElement).value)} /></label>
          <p class="suave">Duración: {(b - a).toFixed(1)} s (lo ideal: unos 3 s; máximo {MAX} s)</p>
          <button class="btn sec" onClick={ver}>{viendo ? '❚❚ Parar' : '▶ Ver el trozo con sonido'}</button>
          <button class="btn" onClick={() => listo(+a.toFixed(2), +(b - a).toFixed(2))}>Usar estos segundos</button>
        </> : <p class="suave">Cargando el vídeo…</p>}
        <button class="btn sec" onClick={cancelar}>Cancelar</button>
      </div>
    </div>
  );
}

// ====================================================================== MONTANDO
function Montando({ id, listo, volver }: { id: string; listo: () => void; volver: () => void }) {
  const [e, setE] = useState<Estado | null>(null);
  const [fallo, setFallo] = useState('');
  useEffect(() => suscribir((x) => { if (x?.id === id) setE(x); }), [id]);
  useEffect(() => {
    let vivo = true;
    (async () => {
      await pantallaEncendida(true);
      const p = await esperarFin(id);
      if (!vivo) return;
      if (!p || !p.clips.some((c) => !c.soloGraciosa)) { setFallo('No he podido leer ninguno de los vídeos. Prueba a elegirlos otra vez.'); return; }
      await actualizarProyecto(id, (q) => {
        q.tomasCands = candidatasTomas(q.clips);
        q.segments = montar(q);
        q.guion = guionPorDefecto(q.info, q.frases);
        q.musica ??= { ...MUSICA0, semilla: Math.floor(Math.random() * 1000) };
        q.analizado = true;
      });
      await pantallaEncendida(false);
      if (vivo) listo();
    })();
    return () => { vivo = false; };
  }, [id]);
  const f = e && e.total ? e.hechos / e.total : 0;
  return (
    <div class="pant centro">
      <div class="taza">🍵</div>
      <h2>Montando tu vídeo</h2>
      {fallo ? <><p>{fallo}</p><button class="btn" onClick={volver}>Volver</button></> : <>
        <div class="barra"><div style={{ width: `${Math.round(f * 100)}%` }} /></div>
        <p>{e?.activo ? e.msg : 'Eligiendo los mejores planos…'}</p>
        <p class="suave">Estoy viendo cada clip: dónde está el matcha, la fachada, tu sorbo, la comida… Deja la app abierta y el móvil sin bloquear. Si se cierra, al volver sigue donde lo dejó.</p>
      </>}
    </div>
  );
}

// ====================================================================== EDITOR
type Tab = 'planos' | 'textos' | 'voz' | 'musica' | 'publicar';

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
  const propia = useRef<AudioBuffer | null>(null);

  useEffect(() => {
    (async () => {
      let pr = await cargarProyecto(id);
      if (!pr) return salir();
      // vídeos montados con la versión anterior: se rehacen con los cortes nuevos y sin «¿volvería?» ni «¿cuál pruebo ahora?»
      if ((pr.plantilla ?? 1) < PLANTILLA_V) {
        pr = (await actualizarProyecto(id, (q) => {
          aplicarSugerencia(q, sugerir(q)); // textos más largos (solo los que no has cambiado tú)
          q.segments = montar(q);
          if (/volver|pruebo ahora/i.test(q.guion.veredicto ?? '')) q.guion.veredicto = guionPorDefecto(q.info, q.frases).veredicto;
          aplicarVoz(q);
        })) ?? pr;
      }
      const m = new Map<string, Blob>();
      for (const c of pr.clips) { const b = await cargarArchivo(`${pr.id}/${c.id}`); if (b) m.set(c.id, b); }
      const vb = await cargarArchivo(`${pr.id}/voz`);
      if (vb && pr.voz) voz.current = await decodificar(vb).catch(() => null);
      const mb = pr.musica?.propia ? await cargarArchivo(`${pr.id}/musica`) : undefined;
      if (mb) propia.current = await decodificar(mb).catch(() => null);
      setBlobs(m); setP(pr);
    })();
    return () => pl.current?.destruir();
  }, [id]);

  /** Vuelve a leer el proyecto (tras analizar un vídeo nuevo o completar con IA). */
  async function recargar() {
    const pr = await cargarProyecto(id);
    if (!pr) return;
    const m = new Map(blobs);
    for (const c of pr.clips) if (!m.has(c.id)) { const b = await cargarArchivo(`${pr.id}/${c.id}`); if (b) { m.set(c.id, b); pl.current?.anadirVideo(c.id, b); } }
    setBlobs(m); setP(pr);
    return pr;
  }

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
    q.editado = Date.now();
    setP(q);
    guardarProyecto(q);
  }

  async function play() {
    const x = pl.current!;
    if (playing) { x.pause(); setPlaying(false); return; }
    if (!x.mezcla) {
      setOcupado('Preparando el sonido…');
      try { x.setMezcla(await mezclar(p!, blobs, voz.current, propia.current)); } catch (e) { console.warn(e); }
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
        {(['planos', 'textos', 'voz', 'musica', 'publicar'] as Tab[]).map((k) => <button class={tab === k ? 'on' : ''} onClick={() => { pl.current?.pause(); setPlaying(false); setTab(k); }}>{{ planos: '🎬 Planos', textos: '✏️ Textos', voz: '🎙 Voz', musica: '🎵 Música', publicar: '🚀 Publicar' }[k]}</button>)}
      </nav>
      <div class="panel">
        {tab === 'planos' && <PanelPlanos p={p} seg={segSel} cambiar={cambiar} recargar={recargar} setOcupado={setOcupado} />}
        {tab === 'textos' && <PanelTextos p={p} cambiar={cambiar} />}
        {tab === 'voz' && <PanelVoz p={p} cambiar={cambiar} vozRef={voz} player={pl} setOcupado={setOcupado} />}
        {tab === 'musica' && <PanelMusica p={p} cambiar={cambiar} propia={propia} />}
        {tab === 'publicar' && <PanelPublicar p={p} blobs={blobs} voz={voz.current} propia={propia.current} cambiar={cambiar} />}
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
function PanelPlanos({ p, seg, cambiar, recargar, setOcupado }: { p: Project; seg: Segment | null; cambiar: (fn: (q: Project) => void) => void; recargar: () => Promise<Project | undefined>; setOcupado: (s: string) => void }) {
  const r = rangos(p.segments);
  const [recorte, setRecorte] = useState<{ blob: Blob; clipId: string; inicial?: { start: number; dur: number } } | null>(null);
  const [elegir, setElegir] = useState(false);

  /** Añade un vídeo nuevo: lo analiza y mete su mejor trozo detrás del plano elegido (o antes del veredicto). */
  async function anadir(f: File, gracioso = false) {
    setOcupado('Analizando el vídeo nuevo…');
    await guardarProyecto(p);
    const [cid] = anadirVideos(p.id, [f], [f.name], gracioso);
    const q = await esperarFin(p.id);
    const pr = await recargar();
    setOcupado('');
    const clip = pr?.clips.find((c) => c.id === cid);
    if (!q || !pr || !clip) { alert('No he podido leer ese vídeo.'); return; }
    if (gracioso) { setRecorte({ blob: f, clipId: cid }); return; }
    // categoría más clara del clip → sección
    const sumas: Record<string, number> = {};
    for (const fr of clip.frames) for (const [k, v] of Object.entries(fr.cats)) sumas[k] = (sumas[k] ?? 0) + v;
    const cat = Object.entries(sumas).filter(([k]) => k !== 'nada').sort((a, b) => b[1] - a[1])[0]?.[0] as Cat;
    const SEC: Partial<Record<Cat, SectionId>> = { fachada: 'lugar', carta: 'lugar', interior: 'ambiente', arte: 'ambiente', preparacion: 'preparacion', vertido: 'preparacion', persona: 'sorbo', comida: 'comida', matcha: 'ficha' };
    const section = seg?.section ?? SEC[cat] ?? 'ambiente';
    const v = mejoresVentanas([clip], [cat ?? 'matcha'], Math.min(1.6, clip.dur - 0.1), new Map())[0];
    const nuevo: Segment = { id: uid(), clipId: cid, section, start: v?.start ?? 0, dur: Math.min(1.6, Math.max(0.5, clip.dur - 0.1)), speed: 1, zoom: 'in', focus: [0.5, 0.5], crop: 1, bw: false, clipVol: 0.15 };
    const base = JSON.parse(JSON.stringify(pr)) as Project;
    let i = seg ? base.segments.findIndex((x) => x.id === seg.id) + 1 : base.segments.findIndex((x) => x.section === 'veredicto');
    if (i < 0) i = base.segments.length;
    base.segments.splice(i, 0, nuevo);
    base.editado = Date.now();
    await guardarProyecto(base);
    await recargar();
  }

  async function graciosaDe(clipId: string) {
    const b = await cargarArchivo(`${p.id}/${clipId}`);
    setElegir(false);
    if (b) setRecorte({ blob: b, clipId, inicial: p.graciosa?.clipId === clipId ? p.graciosa : undefined });
  }
  const mod = (fn: (s: Segment, q: Project) => void) => cambiar((q) => { const s = q.segments.find((x) => x.id === seg!.id); if (s) fn(s, q); });
  return (
    <div>
      <div class="leyenda">{SECCIONES.filter((s) => r[s.id]).map((s) => <span><i style={{ background: s.color }} />{s.nombre}</span>)}</div>
      {!seg && (
        <div class="acciones">
          <p class="suave">Toca un plano de la línea de tiempo para cambiarlo.</p>
          <button class="btn sec" onClick={() => cambiar((q) => { q.segments = montar(q); aplicarVoz(q); })}>🔀 Rehacer el montaje</button>
          {!p.graciosa && <button class="btn sec" disabled={p.tomasCands.length < 2} onClick={() => cambiar((q) => {
            q.tomasIdx = (q.tomasIdx + 1) % q.tomasCands.length;
            q.segments = q.segments.filter((s) => s.section !== 'tomas');
            const s = segTomas(q); if (s) q.segments.push(s);
          })}>🙈 Probar otra toma falsa ({p.tomasIdx + 1}/{p.tomasCands.length})</button>}
          {!r.tomas && <button class="btn sec" onClick={() => cambiar((q) => { const s = segTomas(q); if (s) q.segments.push(s); })}>➕ Añadir tomas falsas</button>}
          <button class="btn sec" onClick={() => setElegir(!elegir)}>😂 Elegir y recortar la parte graciosa</button>
          {elegir && <div class="tarjeta">
            <label class="btn sec subir-audio">📎 Subir el vídeo gracioso<input type="file" accept="video/*" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) { setElegir(false); anadir(f, true); } }} /></label>
            <small class="suave">…o toca uno de tus vídeos:</small>
            <div class="galeria">{p.clips.map((c) => <img src={c.thumb} class={p.graciosa?.clipId === c.id ? 'on' : ''} onClick={() => graciosaDe(c.id)} />)}</div>
          </div>}
          <label class="btn sec subir-audio">➕ Añadir otro vídeo<input type="file" accept="video/*" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) anadir(f); (e.target as HTMLInputElement).value = ''; }} /></label>
          <p class="suave">Para quitar o recortar un vídeo, tócalo en la línea de tiempo.</p>
        </div>
      )}
      {recorte && <Recortador blob={recorte.blob} inicial={recorte.inicial} cancelar={() => setRecorte(null)} listo={(start, dur) => {
        const clipId = recorte.clipId;
        setRecorte(null);
        cambiar((q) => {
          q.graciosa = { clipId, start, dur };
          q.segments = q.segments.filter((s) => s.section !== 'tomas');
          const s = segTomas(q); if (s) q.segments.push(s);
        });
      }} />}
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
        <input type="range" min={0.5} max={seg.section === 'tomas' ? Math.max(4, Math.min(10, clip.dur)) : 4} step={0.1} value={seg.dur} onInput={(e) => mod((s) => { s.dur = +(e.target as HTMLInputElement).value; if (s.start + s.dur * s.speed > clip.dur) s.start = Math.max(0, clip.dur - s.dur * s.speed); })} /></label>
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
      <div class="chips">{ideasGancho(p.info, p.ganchos).slice(0, 8).map((g) => <button class="chip" onClick={() => set('gancho', g)}>{g}</button>)}</div>
      <Campo l="Serie" v={p.info.serie} on={(v) => set('serie', v)} />
      <Campo l="Cafetería" v={p.info.lugar} on={(v) => set('lugar', v)} />
      <Campo l="Barrio o calle" v={p.info.zona} on={(v) => set('zona', v)} />
      <Campo l="🎨 Color" v={p.info.color} on={(v) => set('color', v)} />
      <Campo l="🥛 Textura" v={p.info.textura} on={(v) => set('textura', v)} />
      <Campo l="👅 Sabor" v={p.info.sabor} on={(v) => set('sabor', v)} />
      <Campo l="🍰 Comida" v={p.info.comida ?? ''} on={(v) => set('comida', v)} ph="Nada" />
      <label class="campo"><span>Lo que destacarías</span>
        <textarea rows={3} value={p.info.destacado} onInput={(e) => set('destacado', (e.target as HTMLTextAreaElement).value)} /></label>
      <Campo l="Nota" v={p.info.nota} on={(v) => set('nota', v)} />
      <Campo l="Precio" v={p.info.precio} on={(v) => set('precio', v)} />
      <div class="chips">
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
      <GuionSeguido p={p} cambiar={cambiar} secciones={ORDEN_VOZ.filter((s) => r[s])} />
      <button class={grabando ? 'btn grande rec' : 'btn grande'} onClick={grabar}>{grabando ? '■ Parar' : '🎙 Grabar voz'}</button>
      <label class="btn sec subir-audio">📁 Subir nota de voz<input type="file" accept="audio/*,video/*" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) procesar(f).catch((er) => setEstado('Error: ' + er.message)); }} /></label>
      {estado && <p class="estado">{estado}</p>}
      {p.voz && <button class="btn peligro" onClick={() => { vozRef.current = null; cambiar((q) => { q.voz = undefined; q.palabras = []; q.dicho = undefined; }); setOcupado(''); }}>Quitar la voz</button>}
    </div>
  );
}

/**
 * El guion entero en un solo texto, para leerlo de corrido y editarlo.
 * Cada párrafo (separado por una línea en blanco) es una parte del vídeo, en orden:
 * así, al grabar, cada parte del vídeo se ajusta a cuando la dices.
 */
function GuionSeguido({ p, cambiar, secciones }: { p: Project; cambiar: (fn: (q: Project) => void) => void; secciones: SectionId[] }) {
  const unir = (q: Project) => secciones.map((s) => (q.guion[s] ?? '').trim()).filter(Boolean).join('\n\n');
  const [txt, setTxt] = useState(() => unir(p));
  const [version, setVersion] = useState(0);
  useEffect(() => { setTxt(unir(p)); }, [version]);
  function editar(v: string) {
    setTxt(v);
    const pars = v.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    // las partes que estaban vacías (p. ej. sin comida) no cuentan: se reparten los párrafos entre las que tienen texto
    const conTexto = secciones.filter((s) => (p.guion[s] ?? '').trim());
    const destino = conTexto.length >= pars.length ? conTexto : secciones;
    cambiar((q) => {
      for (const s of secciones) q.guion[s] = '';
      pars.forEach((x, k) => {
        const s = destino[Math.min(k, destino.length - 1)];
        q.guion[s] = q.guion[s] ? q.guion[s] + ' ' + x : x;
      });
    });
  }
  return (
    <div>
      <textarea class="guion-seguido" rows={14} value={txt} onInput={(e) => editar((e.target as HTMLTextAreaElement).value)} />
      <small class="suave">Cada párrafo es una parte del vídeo (gancho, sitio, local, preparación…). Cambia lo que quieras; deja una línea en blanco entre partes.</small>
      <button class="btn sec" onClick={() => { cambiar((q) => { q.guion = guionPorDefecto(q.info, q.frases); }); setTimeout(() => setVersion((x) => x + 1)); }}>↺ Volver al guion automático</button>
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

// ------------------------------------------------------------------ Música
function PanelMusica({ p, cambiar, propia }: { p: Project; cambiar: (fn: (q: Project) => void) => void; propia: { current: AudioBuffer | null } }) {
  const m = p.musica ?? MUSICA0;
  const set = (fn: (m: NonNullable<Project['musica']>) => void) => cambiar((q) => { q.musica = { ...(q.musica ?? MUSICA0) }; fn(q.musica); });
  return (
    <div>
      <p class="suave">Música de fondo bajita, compuesta por la app para cada vídeo: no es de nadie, así que TikTok e Instagram no la silencian por copyright. Baja sola mientras hablas y se corta en el pitido de la parte graciosa.</p>
      <div class="chips">
        <button class={m.on ? 'chip on' : 'chip'} onClick={() => set((x) => { x.on = !x.on; })}>{m.on ? '🎵 Con música' : '🔇 Sin música'}</button>
      </div>
      {m.on && <>
        <h4>Estilo</h4>
        <div class="chips">{ESTILOS.map((e) => <button class={m.estilo === e.id && !m.propia ? 'chip on' : 'chip'} onClick={() => set((x) => { x.estilo = e.id; x.propia = undefined; })}>{e.nombre}</button>)}</div>
        <button class="btn sec" onClick={() => set((x) => { x.semilla = (x.semilla + 1) % 100000; x.propia = undefined; })}>🎲 Otra canción</button>
        <label class="campo"><span>Volumen ({Math.round(m.vol * 100)} %)</span>
          <input type="range" min={0.2} max={2} step={0.05} value={m.vol} onChange={(e) => set((x) => { x.vol = +(e.target as HTMLInputElement).value; })} /></label>
        <label class="btn sec subir-audio">📁 Usar mi propia música (sin copyright)<input type="file" accept="audio/*" onChange={async (e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          if (!f) return;
          try {
            propia.current = await decodificar(f);
            await guardarArchivo(`${p.id}/musica`, f);
            set((x) => { x.propia = f.name; });
          } catch { alert('No he podido leer ese audio.'); }
        }} /></label>
        {m.propia && <p class="estado">Usando «{m.propia}». <a href="#" onClick={(e) => { e.preventDefault(); propia.current = null; borrarArchivo(`${p.id}/musica`); set((x) => { x.propia = undefined; }); }}>Volver a la música de la app</a></p>}
        <p class="suave">Dale al ▶ de arriba para escucharla con el vídeo.</p>
      </>}
    </div>
  );
}

// ------------------------------------------------------------------ Publicar
/** Copia texto al portapapeles sin perder el «toque» (para poder abrir después el menú de compartir en iOS). */
function copiarYa(t: string) {
  const ta = document.createElement('textarea');
  ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length);
  try { document.execCommand('copy'); } catch { /* */ }
  ta.remove();
  navigator.clipboard?.writeText(t).catch(() => {});
}

function PanelPublicar({ p, blobs, voz, propia, cambiar }: { p: Project; blobs: Map<string, Blob>; voz: AudioBuffer | null; propia: AudioBuffer | null; cambiar: (fn: (q: Project) => void) => void }) {
  const [f, setF] = useState(-1);
  const [msg, setMsg] = useState('');
  const [video, setVideo] = useState<Blob | null>(null);
  const [red, setRed] = useState<Red>('tiktok');
  const [aviso, setAviso] = useState('');
  const texto = (r: Red) => p.textos?.[r] ?? textoPublicacion(p.info, r);
  const [borrador, setBorrador] = useState(texto('tiktok'));
  const url = useMemo(() => (video ? URL.createObjectURL(video) : ''), [video]);
  const nombre = `heymatchamy-${(p.info.lugar || 'video').toLowerCase().replace(/\s+/g, '-')}.mp4`;
  const viejo = !!video && (p.editado ?? 0) > (p.finalCreado ?? 0);

  useEffect(() => { cargarArchivo(`${p.id}/final`).then((b) => b && setVideo(b)); }, [p.id]);
  useEffect(() => { setBorrador(texto(red)); }, [red]);

  async function crear() {
    setF(0); setMsg('Preparando el sonido…');
    await pantallaEncendida(true);
    try {
      const mez = await mezclar(p, blobs, voz, propia);
      const b = await exportar(p, blobs, mez, (x, m) => { setF(x); setMsg(m); });
      setVideo(b);
      await guardarArchivo(`${p.id}/final`, b);
      cambiar((q) => { q.finalCreado = Date.now() + 1000; });
    } catch (e) {
      setMsg('No se pudo crear: ' + (e as Error).message);
    }
    setF(-1);
    await pantallaEncendida(false);
  }

  async function publicar(r: Red | null) {
    const file = new File([video!], nombre, { type: 'video/mp4' });
    if (r) {
      copiarYa(texto(r));
      setAviso(`Texto y hashtags copiados ✅ En el menú elige ${r === 'tiktok' ? 'TikTok' : 'Instagram (Reels)'} y, al llegar a la descripción, mantén pulsado → Pegar.`);
    }
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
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
        <p class="suave">Crea el MP4 final: 1080×1920, sin marcas de agua, con tu voz, subtítulos y música. Listo para TikTok e Instagram.</p>
        {!p.voz && <p class="aviso">Todavía no has grabado la voz. Puedes crearlo igual (sin voz ni subtítulos).</p>}
        <button class="btn grande" onClick={crear}>🎬 Crear vídeo final</button>
        {msg && <p class="aviso">{msg}</p>}
      </>}
      {f >= 0 && <><div class="barra"><div style={{ width: `${Math.round(f * 100)}%` }} /></div><p>{msg}</p><p class="suave">Mantén la app abierta y la pantalla encendida.</p></>}
      {video && f < 0 && <>
        {viejo && <p class="aviso">Has cambiado cosas desde que lo creaste. <a href="#" onClick={(e) => { e.preventDefault(); crear(); }}>Vuelve a crearlo</a> para que salgan.</p>}
        <video src={url} controls playsInline class="resultado" />
        <div class="fila publicar">
          <button class="btn tiktok" onClick={() => publicar('tiktok')}>Publicar en TikTok</button>
          <button class="btn insta" onClick={() => publicar('instagram')}>Publicar en Instagram</button>
        </div>
        {aviso && <p class="estado">{aviso}</p>}
        <button class="btn sec" onClick={() => publicar(null)}>💾 Guardar en Fotos</button>
        <button class="btn sec" onClick={crear}>↺ Volver a crear</button>
      </>}
      <button class="btn sec" onClick={portada}>🖼 Descargar portada (para Instagram)</button>
      <h4>Texto de la publicación</h4>
      <div class="chips">{(['tiktok', 'instagram'] as Red[]).map((r) => <button class={red === r ? 'chip on' : 'chip'} onClick={() => setRed(r)}>{r === 'tiktok' ? 'TikTok' : 'Instagram'}</button>)}</div>
      <textarea rows={9} value={borrador} onInput={(e) => setBorrador((e.target as HTMLTextAreaElement).value)}
        onBlur={() => { if (borrador !== texto(red)) cambiar((q) => { q.textos = { ...q.textos, [red]: borrador }; }); }} />
      <div class="fila">
        <button class="btn sec" onClick={() => { copiarYa(borrador); alert('Copiado'); }}>📋 Copiar</button>
        {p.textos?.[red] && <button class="btn sec" onClick={() => cambiar((q) => { q.textos = { ...q.textos, [red]: undefined }; setTimeout(() => setBorrador(textoPublicacion(q.info, red))); })}>↺ Texto automático</button>}
      </div>
      <p class="suave">Consejo: publica a la misma hora cada día (a la hora de comer o por la noche suele funcionar) y responde a los primeros comentarios: eso empuja el vídeo.</p>
    </div>
  );
}

function descargar(b: Blob, nombre: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
