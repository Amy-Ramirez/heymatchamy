import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Cat, EstiloSubs, Info, Project, Segment, SectionId, TomaVoz } from './types';
import { SECCIONES } from './types';
import { guardarProyecto, cargarProyecto, listarProyectos, borrarProyecto, guardarArchivo, cargarArchivo, actualizarProyecto, borrarArchivo } from './lib/db';
import { anadirVideos, arrancar, esperarFin, pantallaEncendida, recuperar, suscribir, type Estado } from './lib/trabajo';
import { ajustes, guardarAjustes, guardarVolAmbiente, volAmbiente, type Ajustes } from './lib/ajustes';
import { ESTILOS } from './lib/musica';
import { montar, candidatasTomas, segTomas, uid, rangos, duracionTotal, mejoresVentanas, PLANTILLA_V } from './lib/autoedit';
import { guionPorDefecto, textoPublicacion, type Red } from './lib/guion';
import { aplicarVoz, ajustarAlGuion, dividirToma, hayVoz, migrarVoz, MIN_TROZO, moverToma, palabrasTomas, palabrasVoz, ponerToma, quitarSilencios, recortarToma, zonaVoz } from './lib/voz';
import { volverAlPrincipio, restaurarParte } from './lib/restaurar';
import { aprenderDe, frasesTuyas, olvidar, prefMusica, prefSubs, resumenAprendido } from './lib/aprender';
import { corregirSubs, prepararEditado, recortarSubs, sonidoDe } from './lib/editado';
import { cambiarTexto, textoSubs } from './lib/textosubs';
import { archivosSinSubs, escucharTomas, ponerDicho } from './lib/subsvoz';
import { bandera, ciudadDe, conMoneda, diaDe, notaNum } from './lib/serie';
import { extraerIntro, hayIntro, quitarIntro, cargarIntro } from './lib/intro';
import { Player } from './lib/player';
import { Pistas, EditarPlano, EditarRotulo, nuevoTexto, conRotulos, quitarVideo, type Cambiar, type Grabacion } from './pistas';
import { rotulosDe, normalizar, rotulosPorDefecto } from './lib/rotulos';
import { aplicarSugerencia, sugerir } from './lib/sugerencias';
import { mezclar, decodificar, MUSICA0 } from './lib/audio';
import { esIOS, explicar, revisarCierre, transcribir } from './lib/ai';
import { claveGroq, guardarClaveGroq, hayNube, probarClave } from './lib/nube';
import { acabarSubs, guardarPendiente, modoLimpio, pedirSubsLimpio, subsPendientes, type Pendiente } from './lib/subslimpio';
import { exportar } from './lib/export';
import { Grabadora, abrirMicrofono, sesionGrabar } from './lib/grabadora';
import { conectarCopia, copiarTodo, desconectarCopia, hayCopia, listaDrive, pausarCopia, recuperarDeDrive, suscribirCopia, urlCopia, type EnDrive, type EstadoCopia } from './lib/copia';
import { archivoDe, buscarCortes, desdeDe, nVideos, partirClip, ponerTomas, tramosDe } from './lib/cortes';
import { miniatura } from './lib/analyze';
import { abrir, fotogramas } from './lib/media';
import { W, H, recuadrosDe, CENTRO_ROTULO, dibujarPortada, escenaEn, estiloSubs, SUBS0, Y_SUBS } from './lib/render';

type Pantalla = { k: 'inicio' } | { k: 'nuevo'; id?: string } | { k: 'montando'; id: string } | { k: 'editor'; id: string; inicio?: InicioEditor } | { k: 'ajustes' }
  | { k: 'editado' } | { k: 'preparando'; id: string } | { k: 'subs'; pend: Pendiente };
/** Cómo se abre el editor al volver de poner los subtítulos: en qué pestaña, en qué instante y con qué aviso. */
type InicioEditor = { tab?: Tab; t?: number; aviso?: string };

const INFO0 = (n: number): Info => ({
  lugar: '', zona: '', bebida: '', precio: '', serie: '21 días probando matchas', gancho: '',
  color: '', textura: '', sabor: '', notaColor: 0, notaTextura: 0, notaSabor: 0, nota: '', volveria: true, destacado: '', comida: '',
  dia: n, precioComida: '', bueno: '', calidad: '', sitio: '', consejo: '',
});

/** Frases para tocar y no tener que escribir (encajan en el guion: «…que me pareció que estaba ___»). */
const OPINION: Record<'bueno' | 'calidad' | 'sitio' | 'consejo', { l: string; ph: string; chips: string[] }> = {
  bueno: { l: '¿Está bueno?', ph: 'bastante bueno', chips: ['buenísimo', 'bastante bueno', 'rico, aunque un poco amargo para mi gusto', 'muy suave', 'demasiado dulce', 'normalito', 'sabía más a leche que a matcha'] },
  calidad: { l: '¿Se nota buen matcha?', ph: 'Se nota que es matcha de calidad', chips: ['Se nota que es matcha de calidad', 'Matcha ceremonial, y se nota', 'Verde intenso, buena señal', 'Le faltaba un poco de matcha', 'Matcha normalito, nada especial'] },
  sitio: { l: 'Cómo es el sitio', ph: 'bastante mona e íntima', chips: ['bastante mona e íntima', 'pequeñita y muy acogedora', 'súper luminosa', 'llena de plantas', 'muy minimalista', 'con terraza', 'perfecta para ir con portátil', 'con mucho ambiente'] },
  consejo: { l: 'Tu consejo', ph: 'pídelo con leche de avena', chips: ['pídelo con leche de avena', 've entre semana, el finde hay cola', 'pídelo sin azúcar', 'prueba también la comida', 'mejor para tomar allí con calma', 'pide el tamaño grande'] },
};

export function App() {
  // si la app se ha recargado para poner subtítulos, lo primero es eso
  const [pant, setPant] = useState<Pantalla>(() => { const pend = subsPendientes(); return pend ? { k: 'subs', pend } : { k: 'inicio' }; });
  document.body.dataset.pantalla = pant.k; // para actualizar la app solo desde el inicio
  if (pant.k === 'inicio') return <Inicio abrir={(p) => setPant(p.analizado ? { k: 'editor', id: p.id } : p.modo === 'editado' ? { k: 'preparando', id: p.id } : { k: 'nuevo', id: p.id })}
    nuevo={() => setPant({ k: 'nuevo' })} editado={() => setPant({ k: 'editado' })} ajustes={() => setPant({ k: 'ajustes' })} />;
  if (pant.k === 'editado') return <NuevoEditado volver={() => setPant({ k: 'inicio' })} preparar={(id) => setPant({ k: 'preparando', id })} />;
  if (pant.k === 'preparando') return <PreparandoEditado id={pant.id} listo={(inicio) => setPant({ k: 'editor', id: pant.id, inicio })} volver={() => setPant({ k: 'inicio' })} />;
  if (pant.k === 'ajustes') return <PantAjustes volver={() => setPant({ k: 'inicio' })} />;
  if (pant.k === 'nuevo') return <Nuevo id={pant.id} volver={() => setPant({ k: 'inicio' })} montar={(id) => setPant({ k: 'montando', id })} />;
  if (pant.k === 'montando') return <Montando id={pant.id} listo={() => setPant({ k: 'editor', id: pant.id })} volver={() => setPant({ k: 'nuevo', id: pant.id })} />;
  if (pant.k === 'subs') { const pend = pant.pend; return <PantSubs pend={pend} listo={(aviso) => setPant(pend.pid ? { k: 'editor', id: pend.pid, inicio: { tab: (pend.tab as Tab) ?? 'voz', t: pend.t, aviso } } : { k: 'inicio' })} />; }
  return <Editor id={pant.id} inicio={pant.inicio} salir={() => setPant({ k: 'inicio' })} />;
}

/**
 * Pone los subtítulos que faltan con la app recién abierta (sin vídeos ni nada más en memoria).
 * Si el iPhone la cierra igualmente, la siguiente vez lo intenta con el transcriptor que gasta menos; a la tercera, lo deja.
 */
const DESCARGANDO = 'subsDescargando';
function PantSubs({ pend, listo }: { pend: Pendiente; listo: (aviso?: string) => void }) {
  const [msg, setMsg] = useState('Preparando…');
  const [frac, setFrac] = useState<number | undefined>();
  const [caida, setCaida] = useState(false);
  const [nube, setNube] = useState(hayNube());
  useEffect(() => {
    localStorage.removeItem(DESCARGANDO);
    revisarCierre();
    // Se cerró a mitad (en el iPhone, por falta de memoria). No se vuelve a intentar solo:
    // se cerraría otra vez y Safari diría «se ha producido un problema repetidamente».
    if (pend.intentos >= 1 && !hayNube()) setCaida(true);
    else correr();
  }, []);
  function correr() {
    setCaida(false);
    const prog = (m: string, f?: number) => {
      if (m.startsWith('Descargando')) localStorage.setItem(DESCARGANDO, '1'); else localStorage.removeItem(DESCARGANDO);
      setMsg(m); setFrac(f);
    };
    // en el iPhone, el transcriptor que gasta menos memoria (con el bueno, iOS cierra la app)
    const ligero = esIOS;
    (async () => {
      const intentos = pend.intentos + 1;
      guardarPendiente({ ...pend, intentos });
      const pr = await cargarProyecto(pend.pid);
      if (!pr) { acabarSubs(); return listo(); }
      // vídeo ya editado: se escucha el sonido del propio vídeo
      if (pr.modo === 'editado') {
        const b = pr.clips[0] && await cargarArchivo(`${pend.pid}/${pr.clips[0].id}`);
        if (!b) { acabarSubs(); return listo('No encuentro tu vídeo para ponerle subtítulos.'); }
        setMsg('Sacando el sonido de tu vídeo…');
        const mono = await sonidoDe(b);
        if (!mono) { acabarSubs(); return listo('Tu vídeo no tiene sonido: no hay voz que poner en subtítulos.'); }
        const ws = await transcribir(mono, prog, ligero);
        await actualizarProyecto(pend.pid, (q) => { q.palabras = corregirSubs(recortarSubs(ws, q.segments), nombresDe(q)); q.subsOn = true; });
        acabarSubs();
        return listo(!ws.length ? 'No he oído palabras en tu vídeo.' : ligero && !hayNube() ? 'Subtítulos puestos con el transcriptor del móvil (se equivoca más que Groq): repasa el texto en «Todos los subtítulos».' : undefined);
      }
      // tu voz: todas las grabaciones de una vez
      const archivos = archivosSinSubs(pr, pend.todas);
      const dichos = await escucharTomas(pend.pid, archivos, prog, ligero);
      await actualizarProyecto(pend.pid, (q) => ponerDicho(q, dichos));
      acabarSubs();
      const n = [...dichos.values()].reduce((s, x) => s + x.length, 0);
      listo(archivos.length && !dichos.size ? 'No he encontrado lo que grabaste para ponerle subtítulos.'
        : archivos.length && !n ? 'No he oído palabras en lo que has grabado.'
        : ligero && !hayNube() ? 'Subtítulos puestos con el transcriptor del móvil (se equivoca más que Groq): repásalos.' : undefined);
    })().catch(async (e) => {
      localStorage.removeItem(DESCARGANDO);
      console.error('[subtítulos]', e);
      const m = explicar(e);
      await actualizarProyecto(pend.pid, (q) => { for (const x of q.tomas ?? []) if (!x.dicho) x.fallo = m; }).catch(() => {});
      acabarSubs();
      listo(`No he podido poner los subtítulos. ${m}`);
    });
  }
  if (caida) return (
    <div class="pant centro">
      <div class="tarjeta subs-limpio">
        <h3>😵 El iPhone ha cerrado la app</h3>
        <p>Se ha quedado sin memoria escuchando tu voz. Tu vídeo está bien guardado.</p>
        {!nube && <SinNube cambio={() => setNube(hayNube())} />}
        {nube && <button class="btn" onClick={() => correr()}>🔤 Poner los subtítulos ahora</button>}
        {!nube && <button class="btn sec" onClick={() => correr()}>Intentarlo otra vez sin Groq (puede volver a cerrarse)</button>}
        <button class="btn sec" onClick={() => { acabarSubs(); listo(); }}>Volver a mi vídeo sin subtítulos</button>
      </div>
    </div>
  );
  return (
    <div class="pant centro">
      <div class="tarjeta subs-limpio">
        <h3>✍️ Poniendo los subtítulos</h3>
        <p>{msg}</p>
        {frac !== undefined && <div class="barra"><div style={{ width: `${Math.round(frac * 100)}%` }} /></div>}
        <p class="suave">No cierres la app: en cuanto acabe, vuelves a tu vídeo donde lo dejaste.</p>
      </div>
    </div>
  );
}

// ====================================================================== INICIO
function Inicio({ abrir, nuevo, editado, ajustes: irAjustes }: { abrir: (p: Project) => void; nuevo: () => void; editado: () => void; ajustes: () => void }) {
  const [ps, setPs] = useState<Project[]>([]);
  const [tips, setTips] = useState(false);
  const [intro, setIntro] = useState(true);
  const [rank, setRank] = useState(false);
  useEffect(() => { listarProyectos().then((x) => setPs(x.sort((a, b) => b.creado - a.creado))); hayIntro().then(setIntro); }, []);
  const ranking = ps.filter((p) => !isNaN(notaNum(p.info.nota))).sort((a, b) => notaNum(b.info.nota) - notaNum(a.info.nota));
  return (
    <div class="pant">
      <header class="cab"><button class="mini ajustes" onClick={irAjustes} aria-label="Ajustes">⚙️</button><h1>🍵 heymatchamy</h1><p>Tu estudio de vídeos de matcha</p></header>
      {!hayCopia() && <div class="tarjeta aviso-intro" onClick={irAjustes}>
        <b>☁️ Tus vídeos aún no tienen copia de seguridad</b>
        <p>Si el iPhone borra la app, se pierde todo. Conecta tu Google Drive (una vez) y se copia solo cada vez que cambias algo.</p>
        <span class="enlace">Conectar en Ajustes ›</span>
      </div>}
      {hayCopia() && <EstadoDrive />}
      {!intro && <div class="tarjeta aviso-intro" onClick={irAjustes}>
        <b>🎙 Falta un paso (solo una vez)</b>
        <p>Sube tu vídeo del Día 1 en Ajustes: copio de ahí tu voz diciendo «21 días probando matchas» con la máquina de escribir, y así todos los vídeos empiezan igual.</p>
        <span class="enlace">Ir a Ajustes ›</span>
      </div>}
      <button class="btn grande" onClick={nuevo}>＋ Nuevo vídeo</button>
      <button class="btn sec" onClick={editado}>📼 Ya tengo el vídeo editado <small class="suave">(solo pegatinas, subtítulos y portada)</small></button>
      <ol class="pasos-inicio"><li>Sube los vídeos de la cafetería</li><li>Toca lo que pediste y qué te pareció</li><li>Ya sale terminado: si quieres, graba tu voz (entera o por partes)</li><li>Descarga el vídeo y la portada, y dalo por terminado</li></ol>
      <button class="btn sec" onClick={() => setTips(!tips)}>📋 Qué grabar en cada cafetería</button>
      {tips && <ListaPlanos />}
      {ranking.length > 1 && <>
        <button class="btn sec" onClick={() => setRank(!rank)}>🏆 Tu ranking de la serie ({ranking.length})</button>
        {rank && <ol class="tarjeta ranking">{ranking.map((p) => <li><b>{p.info.nota}</b> {p.info.lugar || 'Sin nombre'} <span class="suave">· Día {diaDe(p)}{p.info.precio ? ' · ' + conMoneda(p.info.precio, ciudadDe(p)) : ''}{bandera(ciudadDe(p)) ? ' ' + bandera(ciudadDe(p)) : ''}</span></li>)}</ol>}
      </>}
      <h2>Tus vídeos</h2>
      {!ps.length && <p class="suave">Todavía no hay ninguno. Pulsa «Nuevo vídeo» y sube los clips de tu última cafetería.</p>}
      <div class="lista">
        {ps.map((p) => {
          const falta = (p.pendientes?.length ?? 0);
          const sub = p.analizado
            ? `Día ${diaDe(p)} · ${new Date(p.creado).toLocaleDateString('es-ES')}${p.info.nota ? ' · ' + p.info.nota : ''}${p.terminado ? ' · ✅ terminado' : p.finalCreado ? ' · descargado' : ''}${p.modo === 'editado' ? ' · ya editado' : ''}`
            : falta ? `Sin terminar · ${nVideos(p)} de ${nVideos(p) + falta} vídeos analizados · toca para seguir` : 'Sin terminar · toca para seguir';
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
      <p class="pie">Tus vídeos se quedan en este móvil{hayCopia() ? ', con copia en tu Google Drive' : ''}.<br />Versión del {__VERSION__}</p>
    </div>
  );
}

function ListaPlanos() {
  return (
    <ol class="tarjeta planos">
      <li><b>Tu matcha de cerca</b> removiendo con la pajita (que se mueva el hielo), 4-5 s: es la intro.</li>
      <li><b>La fachada</b> con el nombre, 3 s, caminando despacio.</li>
      <li><b>El local por dentro</b>: 2-3 planos (mesas, decoración, la barra).</li>
      <li><b>La carta</b>, de cerca y quieta 2 s (y el ticket si quieres).</li>
      <li><b>Tú bebiendo</b>: apoya el móvil o pide que te graben.</li>
      <li><b>Tú removiendo el matcha</b> en el vaso, otra vez de cerca.</li>
      <li><b>La comida</b> si pides algo (cortándola queda genial).</li>
      <li><b>Tú hablando a cámara</b> o con el pulgar arriba: tu opinión.</li>
      <li><b>Cómo lo preparan</b>: el barista, el batidor, el vertido.</li>
      <li><b>La parte graciosa</b>: deja grabando mientras charlas o te ríes.</li>
    </ol>
  );
}

/** Cuánto hace de algo, en corto. */
const haceCuanto = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'ahora mismo' : m < 60 ? `hace ${m} min` : m < 60 * 24 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`; };

function textoCopia(e: EstadoCopia) {
  if (e.subiendo) return `☁️ Copiando en tu Drive${e.ahora ? `: ${e.ahora}` : '…'} · faltan ${e.falta}`;
  if (e.error) return `⏳ ${e.error}${e.falta ? ` (faltan ${e.falta})` : ''}`;
  if (e.falta) return `⏳ Faltan ${e.falta} por copiar: se copian solos con la app abierta.`;
  return `✅ Todo copiado en tu Drive${e.ultimo ? ` · ${haceCuanto(e.ultimo)}` : ''}`;
}

/** Una línea en el inicio: cómo va la copia en tu Drive. */
function EstadoDrive() {
  const [e, setE] = useState<EstadoCopia | null>(null);
  useEffect(() => suscribirCopia(setE), []);
  return e ? <p class="copia-estado">{textoCopia(e)}</p> : null;
}

/** Conectar tu Google Drive (con un script tuyo) y recuperar lo que hay en él. */
function ConfigCopia() {
  const [e, setE] = useState<EstadoCopia | null>(null);
  useEffect(() => suscribirCopia(setE), []);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState('');
  const [codigo, setCodigo] = useState('');
  const [probando, setProbando] = useState(false);
  const [lista, setLista] = useState<EnDrive[] | null>(null);
  const [rec, setRec] = useState('');
  const DIR = 'amy-ramirez.github.io/heymatchamy/copia-drive.txt';
  useEffect(() => { fetch(import.meta.env.BASE_URL + 'copia-drive.txt').then((r) => r.text()).then(setCodigo).catch(() => {}); }, []);
  async function copiarCodigo() {
    try { await navigator.clipboard.writeText(codigo); setMsg('✅ Código copiado. Pégalo en script.google.com.'); }
    catch { setMsg('No he podido copiarlo: mantén el dedo sobre el código, «Seleccionar todo» y «Copiar».'); }
  }
  async function conectar() {
    setProbando(true); setMsg('Comprobando tu script…');
    try {
      await conectarCopia(url); setUrl('');
      const ps = await listarProyectos();
      setMsg(ps.length ? '✅ Conectado. Ya se está copiando todo en tu Drive (con la app abierta).' : '✅ Conectado. Mira abajo lo que tienes en tu Drive para traerlo al móvil.');
      if (!ps.length) verDrive();
    } catch (x) { setMsg((x as Error).message); } finally { setProbando(false); }
  }
  async function verDrive() {
    setRec('Mirando tu Drive…'); setLista(null);
    try { setLista(await listaDrive()); setRec(''); } catch (x) { setRec('No he podido mirar tu Drive: ' + (x as Error).message); }
  }
  async function traer(ids: string[]) {
    for (const [i, id] of ids.entries()) {
      try { await recuperarDeDrive(id, (m) => setRec(`${ids.length > 1 ? `Vídeo ${i + 1} de ${ids.length}: ` : ''}${m}`)); }
      catch (x) { setRec('No he podido traerlo: ' + (x as Error).message); return; }
    }
    setRec(`✅ ${ids.length === 1 ? 'Ya está' : 'Ya están'} en el móvil: míralo en «Tus vídeos».`);
    setLista(await listaDrive().catch(() => lista));
  }
  if (!e) return null;
  if (e.activa) return (
    <div class="groq">
      <p>{textoCopia(e)}</p>
      <p class="suave">Se copia todo lo de la app (tus clips, tu voz, la música y cada cambio) en la carpeta «heymatchamy - copia de seguridad» de tu Drive. Si algún día se borra la app, desde aquí lo traes de vuelta.</p>
      <button class="btn" onClick={verDrive}>📥 Traer vídeos de mi Drive</button>
      {rec && <p class="estado">{rec}</p>}
      {lista && !lista.length && <p class="suave">Todavía no hay nada copiado en tu Drive.</p>}
      {lista && lista.length > 0 && <>
        {lista.some((x) => !x.enMovil) && <button class="btn sec" onClick={() => traer(lista.filter((x) => !x.enMovil).map((x) => x.id))}>Traer todos los que faltan ({lista.filter((x) => !x.enMovil).length})</button>}
        <div class="lista">{lista.map((x) => (
          <div class="item"><div class="item-main"><div class="ph">🍵</div><div><b>{x.lugar || 'Sin nombre'}</b><br /><span class="suave">{x.dia ? `Día ${x.dia} · ` : ''}{new Date(x.creado).toLocaleDateString('es-ES')} · {x.mb} MB · {x.enMovil ? 'ya está en el móvil' : 'no está en el móvil'}</span></div></div>
            <button class="mini" onClick={() => { if (!x.enMovil || confirm(`«${x.lugar || 'Este vídeo'}» ya está en el móvil. ¿Lo cambio por el de tu Drive?`)) traer([x.id]); }}>📥</button></div>
        ))}</div>
      </>}
      <button class="btn sec" onClick={() => { copiarTodo(); setMsg('Lo reviso todo y subo lo que falte.'); }}>🔄 Comprobar que está todo copiado</button>
      {msg && <p class="estado">{msg}</p>}
      <button class="btn sec" onClick={() => { if (confirm('¿Desconecto tu Google Drive? Lo que ya está copiado se queda en tu Drive, pero lo nuevo ya no se copiará.')) { desconectarCopia(); setMsg(''); setLista(null); } }}>Desconectar</button>
      <small class="suave">Script conectado: {urlCopia().slice(0, 48)}…</small>
    </div>
  );
  return (
    <div class="groq">
      <p class="suave">Una vez y tarda 5 minutos: creas en tu cuenta de Google un script que guarda las copias en tu Drive. Es tuyo: solo escribe en la carpeta «heymatchamy - copia de seguridad».</p>
      <ol class="pasos">
        <li>Mejor en el ordenador: abre <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">script.google.com</a> con tu Gmail personal (si no se abre un proyecto, pulsa «Nuevo proyecto»).</li>
        <li>Borra lo que hay escrito y pega el código de abajo (en el ordenador está en <b>{DIR}</b>). Pulsa 💾 para guardar.</li>
        <li>Pulsa <b>Implementar → Nueva implementación</b>. En la rueda ⚙️ elige <b>Aplicación web</b>; en «Quién tiene acceso», <b>Cualquier usuario</b>. Pulsa <b>Implementar</b>.</li>
        <li>Pulsa <b>Autorizar acceso</b> y elige tu cuenta. Google avisa de que no está verificada (es tuya): <b>Configuración avanzada → Ir a … (no seguro) → Permitir</b>.</li>
        <li>Copia la <b>URL de la aplicación web</b> (acaba en /exec), pégala aquí y pulsa <b>Conectar</b>.</li>
      </ol>
      <button class="btn sec" disabled={!codigo} onClick={copiarCodigo}>📋 Copiar el código</button>
      <textarea class="codigo" readOnly value={codigo} rows={5} />
      <input type="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec" value={url} onInput={(x) => setUrl((x.target as HTMLInputElement).value)} />
      <button class="btn" disabled={!url.trim() || probando} onClick={conectar}>{probando ? 'Comprobando…' : '🔗 Conectar'}</button>
      {msg && <p class="estado">{msg}</p>}
    </div>
  );
}

// ====================================================================== AJUSTES
function PantAjustes({ volver }: { volver: () => void }) {
  const [a, setA] = useState<Ajustes>(ajustes());
  const set = (k: keyof Ajustes, v: string) => { const n = { ...a, [k]: v }; setA(n); guardarAjustes(n); };
  const [intro, setIntro] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [vol, setVol] = useState(volAmbiente());
  useEffect(() => { cargarIntro().then((b) => setIntro(b ? b.duration : 0)); }, []);
  async function subir(f: File) {
    setMsg('Buscando tu intro en el vídeo…');
    try { const d = await extraerIntro(f); setIntro(d); setMsg(`✅ Guardada (${d.toFixed(1)} s). Escúchala para comprobarla.`); }
    catch (e) { setMsg('No he podido sacar el sonido de ese vídeo: ' + (e as Error).message); }
  }
  async function escuchar() {
    const b = await cargarIntro();
    if (!b) return;
    const ac = new AudioContext();
    const n = ac.createBufferSource(); n.buffer = b; n.connect(ac.destination); n.start();
    n.onended = () => ac.close();
  }
  return (
    <div class="pant">
      <button class="volver" onClick={volver}>‹ Volver</button>
      <h1>Ajustes</h1>
      <div class="tarjeta">
        <h3>☁️ Copia de seguridad en tu Google Drive</h3>
        <ConfigCopia />
      </div>
      <div class="tarjeta">
        <h3>✍️ Subtítulos con Groq</h3>
        <ConfigGroq />
      </div>
      <div class="tarjeta">
        <h3>🔊 Sonido de la cafetería</h3>
        <p class="suave">Lo que se oye de fondo en tus clips (la música y el ruido del sitio) en los vídeos nuevos. La preparación del matcha suena un poco más (el batidor engancha).</p>
        <div class="chips">{[0, 0.05, 0.1, 0.15, 0.25].map((v) => <button class={Math.abs(vol - v) < 0.001 ? 'chip on' : 'chip'} onClick={() => { guardarVolAmbiente(v); setVol(v); }}>{v ? `${Math.round(v * 100)} %` : '🔇 Nada'}</button>)}</div>
      </div>
      <div class="tarjeta">
        <h3>🎙 Tu intro de la serie</h3>
        <p class="suave">Todos los vídeos empiezan como tu Día 1: tu voz diciendo «21 días probando matchas», la máquina de escribir y las letras. Sube ese vídeo una vez y copio el audio del principio (se queda en el móvil).</p>
        {intro ? <p class="estado">✅ Tienes tu intro guardada ({intro.toFixed(1)} s)</p> : intro === 0 ? <p class="aviso">Aún no la tienes: mientras tanto, la intro sale solo con la máquina de escribir.</p> : null}
        <label class="btn sec subir-audio">📎 {intro ? 'Cambiar' : 'Subir'} mi vídeo del Día 1<input type="file" accept="video/*,audio/*" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) subir(f); (e.target as HTMLInputElement).value = ''; }} /></label>
        {!!intro && <div class="fila"><button class="btn sec" onClick={escuchar}>▶ Escuchar</button><button class="btn sec" onClick={async () => { await quitarIntro(); setIntro(0); setMsg(''); }}>Quitar</button></div>}
        {msg && <p class="estado">{msg}</p>}
        <Campo l="Primera línea" v={a.serie1} on={(v) => set('serie1', v)} />
        <Campo l="Segunda línea (en amarillo)" v={a.serie2} on={(v) => set('serie2', v)} />
      </div>
      <div class="tarjeta">
        <Campo l="Tu ciudad de siempre" v={a.ciudad} on={(v) => set('ciudad', v)} ph="Madrid" />
        <small class="suave">Si grabas en otra (p. ej. Londres), elígela en cada vídeo: saldrá «En Londres» con su bandera y los precios en libras.</small>
      </div>
      <Aprendido />
      <div class="tarjeta">
        <h3>Hashtags que van siempre</h3>
        <Campo l="TikTok" v={a.hashtagsTikTok} on={(v) => set('hashtagsTikTok', v)} />
        <Campo l="Instagram (máximo 5 en total)" v={a.hashtagsInsta} on={(v) => set('hashtagsInsta', v)} />
        <small class="suave">La app añade sola los de la ciudad y la cafetería.</small>
      </div>
    </div>
  );
}

/** Lo que la app ha aprendido de tus vídeos terminados. */
function Aprendido() {
  const [r, setR] = useState(resumenAprendido());
  return (
    <div class="tarjeta">
      <h3>🧠 Lo que ha aprendido de tus vídeos</h3>
      {r.length ? <ul class="aprendido">{r.map((x) => <li>{x}</li>)}</ul>
        : <p class="suave">Aún nada. Cuando des un vídeo por terminado (en «Descargar»), la app aprende dónde pones los textos, qué quitas, tu música y cómo cambias el guion, y los siguientes salen más a tu gusto.</p>}
      {r.length > 0 && <button class="btn sec" onClick={() => { if (confirm('¿Olvidar todo lo aprendido?')) { olvidar(); setR([]); } }}>Olvidar lo aprendido</button>}
    </div>
  );
}

/** Ciudades para elegir: la tuya, Londres y las que ya has usado. */
function Ciudad({ v, on }: { v: string; on: (v: string) => void }) {
  const casa = ajustes().ciudad || 'Madrid';
  const [otras, setOtras] = useState<string[]>([]);
  useEffect(() => { listarProyectos().then((ps) => setOtras([...new Set(ps.map((p) => p.info.ciudad).filter(Boolean) as string[])])); }, []);
  const ops = [...new Set([casa, 'Londres', ...otras])];
  const actual = v || casa;
  return (
    <div>
      <span class="etq-campo">Ciudad</span>
      <div class="chips">
        {ops.map((c) => <button class={actual === c ? 'chip on' : 'chip'} onClick={() => on(c === casa ? '' : c)}>{bandera(c) ? bandera(c) + ' ' : ''}{c}</button>)}
        <button class="chip" onClick={() => { const n = prompt('¿En qué ciudad?'); if (n?.trim()) on(n.trim()); }}>Otra…</button>
      </div>
      {actual !== casa && <small class="suave">En la intro sale «{bandera(actual)} En {actual}»{bandera(actual) === '🇬🇧' ? ' y los precios van en libras' : ''}.</small>}
    </div>
  );
}

// ====================================================================== NUEVO

function Nuevo({ id, volver, montar: irMontar }: { id?: string; volver: () => void; montar: (id: string) => void }) {
  const [pid, setPid] = useState<string | null>(id ?? null);
  const [p, setP] = useState<Project | null>(null);
  const [info, setInfo] = useState<Info>(INFO0(2));
  const [est, setEst] = useState<Estado | null>(null);
  const [recorte, setRecorte] = useState<{ blob: Blob; clipId: string; desde?: number; largo?: number; inicial?: { start: number; dur: number } } | null>(null);
  const infoRef = useRef(info); infoRef.current = info;
  const autoRef = useRef<Project['auto']>({});

  // proyecto existente (reanudar) o número de día para uno nuevo
  useEffect(() => {
    (async () => {
      if (id) {
        const q = await cargarProyecto(id);
        if (!q) return volver();
        setP(q); setInfo({ ...INFO0(diaDe(q)), ...q.info }); autoRef.current = q.auto ?? {};
        if (q.pendientes?.length) arrancar(id);
      } else {
        // el día siguiente al último que hiciste (el Día 1 ya está publicado)
        const ps = await listarProyectos();
        const ult = Math.max(1, ...ps.map(diaDe));
        // la ciudad del último vídeo (si estás de viaje, sigue en esa ciudad hasta que la cambies)
        const ultimo = ps.filter((p) => p.modo !== 'editado').sort((a, b) => b.creado - a.creado)[0];
        setInfo((i) => ({ ...i, dia: ult + 1, ciudad: ultimo?.info.ciudad ?? '' }));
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
    const c = p?.clips.find((x) => x.id === clipId);
    const b = await cargarArchivo(`${pid}/${c ? archivoDe(c) : clipId}`);
    if (b) setRecorte({ blob: b, clipId, desde: desdeDe(c), largo: c?.dur, inicial: p?.graciosa?.clipId === clipId ? p.graciosa : undefined });
  }



  async function demo() {
    const nombres: string[] = await (await fetch('/demo/lista')).json();
    const fs = await Promise.all(nombres.map(async (nm) => new File([await (await fetch('/demo/' + nm)).blob()], nm, { type: 'video/mp4' })));
    elegirVideos(fs);
  }

  const analizados = p?.clips.filter((c) => !c.soloGraciosa) ?? [];
  const total = (p ? nVideos(p) : 0) + (p?.fallidos?.length ?? 0) + (p?.pendientes?.length ?? 0);
  const hechos = (p ? nVideos(p) : 0) + (p?.fallidos?.length ?? 0);
  const trabajando = !!pid && (est?.activo || hechos < total);
  const auto = (k: keyof Info) => !!info[k] && autoRef.current?.[k] === info[k];
  const graciosa = p?.graciosa;
  const clipGraciosa = graciosa && p?.clips.find((c) => c.id === graciosa.clipId);
  const ph = trabajando ? 'Se escribe solo al analizar tus vídeos…' : 'Escribe aquí';

  const opinion = (k: keyof typeof OPINION) => {
    const o = OPINION[k];
    const sug = p?.auto?.[k];
    const ops = [...new Set([...frasesTuyas(k), sug, ...o.chips].filter(Boolean) as string[])];
    return (
      <div class="ficha-campo">
        <Campo l={o.l} v={info[k] ?? ''} on={(v) => set(k, v)} ph={o.ph} auto={auto(k)} />
        <div class="chips">{ops.map((c) => <button class={info[k] === c ? 'chip on' : 'chip'} onClick={() => set(k, info[k] === c ? '' : c)}>{c}</button>)}</div>
      </div>
    );
  };

  return (
    <div class="pant">
      <button class="volver" onClick={volver}>‹ Volver</button>
      <div class="fila titulo-nuevo">
        <h1 class="crece">Nuevo vídeo</h1>
        <div class="dia">
          <button class="mini" onClick={() => set('dia', Math.max(1, (info.dia ?? 2) - 1))}>−</button>
          <b>Día {info.dia ?? 2}</b>
          <button class="mini" onClick={() => set('dia', (info.dia ?? 2) + 1)}>+</button>
        </div>
      </div>

      <h3 class="paso"><i>1</i> Tus vídeos</h3>
      <label class="subir">
        <input type="file" accept="video/*" multiple onChange={(e) => { const i = e.target as HTMLInputElement; elegirVideos([...(i.files ?? [])]); i.value = ''; }} />
        <span>🎬 {total ? `${total} vídeos · añadir más` : 'Elegir los vídeos de la cafetería'}</span>
        <small>Todos, en cualquier orden. Mientras los preparo, rellena lo de abajo (son toques).</small>
      </label>
      {import.meta.env.DEV && !total && <button class="btn sec" onClick={demo}>🧪 Cargar clips de prueba (Jade)</button>}
      {pid && total > 0 && (
        <div class="tarjeta progreso">
          <div class="barra"><div style={{ width: `${Math.round((hechos / Math.max(1, total)) * 100)}%` }} /></div>
          <small class="suave">{trabajando ? (est?.msg || 'Preparando…') : `✅ ${new Set(analizados.map(archivoDe)).size} vídeos listos`}{p?.fallidos?.length ? ` · ${p.fallidos.length} no se pudieron leer (vuelve a añadirlos)` : ''}</small>
          {analizados.length > 0 && <div class="galeria peque">{analizados.map((c) => <img src={c.thumb} title={c.name} />)}</div>}
        </div>
      )}

      <h3 class="paso"><i>2</i> El sitio</h3>
      <div class="tarjeta">
        <Campo l="Cafetería" v={info.lugar} on={(v) => set('lugar', v)} ph="Nombre de la cafetería" />
        <Campo l="Dirección (sale debajo del nombre)" v={info.zona} on={(v) => set('zona', v)} ph="Calle y número" />
        <Ciudad v={info.ciudad ?? ''} on={(v) => set('ciudad', v)} />
      </div>

      <h3 class="paso"><i>3</i> Lo que pediste</h3>
      <div class="tarjeta">
        <div class="fila dos">
          <Campo l="Bebida" v={info.bebida} on={(v) => set('bebida', v)} ph={trabajando ? ph : 'Iced matcha latte'} auto={auto('bebida')} />
          <Campo l="Precio" v={info.precio} on={(v) => set('precio', v)} ph="3,80" />
        </div>
        <div class="fila dos">
          <Campo l="Comida (si pediste)" v={info.comida ?? ''} on={(v) => set('comida', v)} ph={trabajando ? ph : 'Nada'} auto={auto('comida')} />
          <Campo l="Precio" v={info.precioComida ?? ''} on={(v) => set('precioComida', v)} ph="8,00" />
        </div>
        <small class="suave">Los precios salen como pegatinas encima de la carta: es lo que más pregunta la gente.</small>
      </div>

      <h3 class="paso"><i>4</i> Qué te pareció</h3>
      <div class="tarjeta">
        <span class="etq-campo">Tu nota</span>
        <div class="chips">{['6/10', '7/10', '7,5/10', '8/10', '8,5/10', '9/10', '9,5/10', '10/10'].map((x) => <button class={info.nota === x ? 'chip on' : 'chip'} onClick={() => set('nota', info.nota === x ? '' : x)}>{x}</button>)}</div>
        {opinion('bueno')}
        {opinion('calidad')}
        {opinion('sitio')}
        {opinion('consejo')}
        <small class="suave">Salen en el vídeo como notas escritas a mano y en tu guion, con tus palabras. Lo que dejes vacío no sale.</small>
      </div>

      <h3 class="paso"><i>5</i> La parte graciosa <span class="suave">(opcional)</span></h3>
      <div class="tarjeta">
        <p class="suave">Va al final, después del pitido, en blanco y negro y con su sonido.</p>
        {clipGraciosa && graciosa ? (
          <div class="fila graciosa">
            <img src={clipGraciosa.thumb} />
            <div class="crece"><b>Del {graciosa.start.toFixed(1)} s al {(graciosa.start + graciosa.dur).toFixed(1)} s</b><br /><small class="suave">{graciosa.dur.toFixed(1)} s · {clipGraciosa.name}</small></div>
            <button class="mini" onClick={() => elegirGraciosaDe(graciosa.clipId)}>✂️</button>
            <button class="mini" onClick={() => pid && actualizarProyecto(pid, (q) => { q.graciosa = undefined; }).then((q) => q && setP(q))}>✕</button>
          </div>
        ) : graciosa ? <p class="suave">Preparando el vídeo gracioso…</p> : (
          <>
            <label class="btn sec subir-audio">📎 Subir el vídeo gracioso<input type="file" accept="video/*" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) subirGraciosa(f); (e.target as HTMLInputElement).value = ''; }} /></label>
            {analizados.length > 0 && <><small class="suave">…o tócalo si ya está entre los que has subido:</small>
              <div class="galeria peque">{analizados.map((c) => <img src={c.thumb} onClick={() => elegirGraciosaDe(c.id)} />)}</div></>}
            <small class="suave">Si no eliges ninguna, busco yo un momento en el que salgas tú riéndote.</small>
          </>
        )}
      </div>

      <button class="btn grande" disabled={!pid || !total} onClick={() => pid && irMontar(pid)}>✨ Montar mi vídeo</button>
      {trabajando && <p class="pie">Si le das ya, termino de preparar los vídeos y lo monto. No bloquees el móvil mientras tanto.</p>}
      <p class="pie">La primera vez descarga unos 150 MB de "cerebro" (mejor con wifi). Luego queda guardado.</p>
      {recorte && pid && <Recortador blob={recorte.blob} desde={recorte.desde} largo={recorte.largo} inicial={recorte.inicial} cancelar={() => setRecorte(null)}
        listo={(start, dur) => { const g = { clipId: recorte.clipId, start, dur }; setRecorte(null); actualizarProyecto(pid, (q) => { q.graciosa = g; }).then((q) => q && setP(q)); }} />}
    </div>
  );
}

function Campo({ l, v, on, ph, auto }: { l: string; v: string; on: (v: string) => void; ph?: string; auto?: boolean }) {
  return <label class="campo"><span>{l} {auto && <span class="auto">✨ de tus vídeos</span>}</span><input value={v} placeholder={ph} onInput={(e) => on((e.target as HTMLInputElement).value)} /></label>;
}

/** Para elegir los segundos exactos de la parte graciosa. */
/** Elegir unos segundos de un vídeo (o de una de sus tomas: `desde` y `largo` en el archivo); los tiempos van desde el principio de la toma. */
function Recortador({ blob, inicial, listo, cancelar, desde = 0, largo }: { blob: Blob; inicial?: { start: number; dur: number }; listo: (start: number, dur: number) => void; cancelar: () => void; desde?: number; largo?: number }) {
  const v = useRef<HTMLVideoElement>(null);
  const [url] = useState(() => URL.createObjectURL(blob));
  const [dur, setDur] = useState(0);
  const [a, setA] = useState(inicial?.start ?? 0);
  const [b, setB] = useState(inicial ? inicial.start + inicial.dur : 0);
  const [viendo, setViendo] = useState(false);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const MAX = 10;
  function cargado() {
    const d = largo ?? Math.max(0, (v.current!.duration || 0) - desde);
    setDur(d);
    if (!inicial) { const ini = Math.max(0, d - Math.min(3, d)); setA(ini); setB(d); if (v.current) v.current.currentTime = desde + ini; }
    else if (v.current) v.current.currentTime = desde + inicial.start;
  }
  function mover(k: 'a' | 'b', x: number) {
    if (k === 'a') { const na = Math.min(x, b - 0.5); setA(na); if (b - na > MAX) setB(na + MAX); if (v.current) v.current.currentTime = desde + na; }
    else { const nb = Math.max(x, a + 0.5); setB(nb); if (nb - a > MAX) setA(nb - MAX); if (v.current) v.current.currentTime = desde + nb; }
    v.current?.pause(); setViendo(false);
  }
  function ver() {
    const x = v.current!;
    if (viendo) { x.pause(); setViendo(false); return; }
    x.currentTime = desde + a; x.muted = false; x.play(); setViendo(true);
  }
  return (
    <div class="modal">
      <div class="modal-caja">
        <h3>✂️ Recorta la parte graciosa</h3>
        <video ref={v} src={url} playsInline preload="auto" class="recorte" onLoadedMetadata={cargado}
          onTimeUpdate={() => { const x = v.current!; if (viendo && x.currentTime >= desde + b) { x.pause(); setViendo(false); } }} />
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
        q.rotulos = undefined; q.rotulosEditados = false;
        q.guion = guionPorDefecto(q.info, q.frases);
        q.seccionesMontaje = [...new Set(q.segments.map((s) => s.section))];
        // ya terminado aunque no grabes: cada parte dura lo que se tarda en leer su guion (que sale en subtítulos)
        ajustarAlGuion(q);
        const pm = prefMusica();
        q.musica ??= { ...MUSICA0, ...(pm ?? {}), semilla: Math.floor(Math.random() * 1000) };
        const ps = prefSubs();
        if (ps !== undefined) q.subsOn = ps;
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

// ====================================================================== VÍDEO YA EDITADO
/** Un vídeo que ya editaste tú: no se toca; solo se le ponen las pegatinas de precio, los subtítulos y la portada. */
function NuevoEditado({ volver, preparar }: { volver: () => void; preparar: (id: string) => void }) {
  const [f, setF] = useState<File | null>(null);
  const [info, setInfo] = useState<Info>({ ...INFO0(1), dia: 1 });
  const [guardando, setGuardando] = useState(false);
  const set = (k: keyof Info, v: any) => setInfo((i) => ({ ...i, [k]: v }));
  async function empezar() {
    if (!f) return;
    setGuardando(true);
    const clipId = uid();
    const q: Project = {
      id: uid(), creado: Date.now(), info, clips: [], segments: [], guion: {}, palabras: [], subsOn: true,
      tomasIdx: 0, tomasCands: [], analizado: false, modo: 'editado', plantilla: PLANTILLA_V,
      pendientes: [{ id: clipId, name: f.name }], musica: { ...MUSICA0, on: false },
    };
    // primero se guarda el vídeo en la app (si se cierra a medias, al volver sigue)
    await guardarArchivo(`${q.id}/${clipId}`, f);
    await guardarProyecto(q);
    preparar(q.id);
  }
  return (
    <div class="pant">
      <button class="volver" onClick={volver}>‹ Volver</button>
      <h1>Vídeo ya editado</h1>
      <p class="suave">Para vídeos que ya tienes como te gustan (como tu Día 1). No cambio nada del montaje ni del sonido: solo añado las pegatinas con los precios, los subtítulos con tu voz y te hago la portada.</p>
      <label class="subir">
        <input type="file" accept="video/*" onChange={(e) => { const x = (e.target as HTMLInputElement).files?.[0]; if (x) setF(x); (e.target as HTMLInputElement).value = ''; }} />
        <span>📼 {f ? f.name : 'Elegir tu vídeo terminado'}</span>
        <small>{f ? `${(f.size / 1e6).toFixed(1)} MB · toca para cambiarlo` : 'Uno solo, tal cual lo publicarías'}</small>
      </label>
      <div class="tarjeta">
        <div class="fila titulo-nuevo">
          <span class="crece etq-campo">Día de la serie</span>
          <div class="dia"><button class="mini" onClick={() => set('dia', Math.max(1, (info.dia ?? 1) - 1))}>−</button><b>Día {info.dia ?? 1}</b><button class="mini" onClick={() => set('dia', (info.dia ?? 1) + 1)}>+</button></div>
        </div>
        <Campo l="Cafetería (para la portada)" v={info.lugar} on={(v) => set('lugar', v)} ph="Nombre de la cafetería" />
        <Campo l="Dirección" v={info.zona} on={(v) => set('zona', v)} ph="Calle y número" />
        <Ciudad v={info.ciudad ?? ''} on={(v) => set('ciudad', v)} />
      </div>
      <div class="tarjeta">
        <div class="fila dos"><Campo l="Bebida" v={info.bebida} on={(v) => set('bebida', v)} ph="Iced matcha latte" /><Campo l="Precio" v={info.precio} on={(v) => set('precio', v)} ph="3,80" /></div>
        <div class="fila dos"><Campo l="Comida (si pediste)" v={info.comida ?? ''} on={(v) => set('comida', v)} ph="Nada" /><Campo l="Precio" v={info.precioComida ?? ''} on={(v) => set('precioComida', v)} ph="8,00" /></div>
        <span class="etq-campo">Tu nota (para la portada)</span>
        <div class="chips">{['6/10', '7/10', '7,5/10', '8/10', '8,5/10', '9/10', '9,5/10', '10/10'].map((x) => <button class={info.nota === x ? 'chip on' : 'chip'} onClick={() => set('nota', info.nota === x ? '' : x)}>{x}</button>)}</div>
        <small class="suave">Las pegatinas salen solas cuando aparece la carta en tu vídeo. Luego las puedes mover.</small>
      </div>
      <button class="btn grande" disabled={!f || guardando} onClick={empezar}>{guardando ? 'Guardando el vídeo…' : '✨ Poner pegatinas y subtítulos'}</button>
    </div>
  );
}

/** Lo que escribiste (sitio, bebida, comida y precios): si el transcriptor lo oye parecido, se pone como tú lo escribiste. */
const nombresDe = (q: Project) => [q.info.lugar, q.info.bebida, q.info.comida ?? '', q.info.precio, q.info.precioComida ?? ''].filter((x) => x && (!/\d/.test(x) || /\d[.,]\d/.test(x)));

const PREPARANDO = 'preparandoEditado';
function PreparandoEditado({ id, listo, volver }: { id: string; listo: (inicio?: InicioEditor) => void; volver: () => void }) {
  const [msg, setMsg] = useState('Abriendo tu vídeo…');
  const [f, setF] = useState(0);
  const [fallo, setFallo] = useState('');
  useEffect(() => {
    let vivo = true;
    (async () => {
      await pantallaEncendida(true);
      try {
        const p = await cargarProyecto(id);
        const pend = p?.pendientes?.[0];
        const blob = pend && await cargarArchivo(`${id}/${pend.id}`);
        if (!p || !pend || !blob) { setFallo('No encuentro el vídeo guardado. Vuelve a elegirlo.'); return; }
        const limpio = modoLimpio(), nube = hayNube();
        // si la otra vez el iPhone cerró la app preparándolo, ahora sin lo que más memoria gasta
        const cayo = localStorage.getItem(PREPARANDO) === id;
        localStorage.setItem(PREPARANDO, id);
        const prog = (m: string, x?: number) => { if (!vivo) return; setMsg(m); if (x !== undefined) setF(x); };
        const r = await prepararEditado(pend.id, pend.name, blob, prog, !limpio && !nube, cayo);
        localStorage.removeItem(PREPARANDO);
        await actualizarProyecto(id, (q) => {
          q.clips = [r.clip]; q.segments = r.segments; q.palabras = corregirSubs(r.palabras, nombresDe(q)); q.pendientes = [];
          q.rotulos = undefined; q.rotulosEditados = false; q.analizado = true; q.plantilla = PLANTILLA_V;
        });
        const ligero = cayo ? 'El iPhone se quedó sin memoria la otra vez, así que he preparado tu vídeo en modo ligero: revisa dónde salen las pegatinas.' : '';
        let aviso = ligero;
        if (nube) {
          // con Groq: los subtítulos ya, sin gastar memoria del móvil
          try {
            prog('Sacando el sonido de tu vídeo…');
            const mono = await sonidoDe(blob);
            const ws = mono ? await transcribir(mono, prog) : [];
            await actualizarProyecto(id, (q) => { q.palabras = corregirSubs(recortarSubs(ws, q.segments), nombresDe(q)); q.subsOn = true; });
          } catch (e) { aviso = `Tu vídeo está listo, pero no he podido poner los subtítulos. ${explicar(e)} Luego dale a «🔤 Poner los subtítulos».${ligero ? ' ' + ligero : ''}`; }
        } else if (esIOS) {
          // sin Groq, en el iPhone no se escucha la voz sola: es lo que hacía que se cerrara la app
          aviso = `✅ Tu vídeo está listo. Para los subtítulos, conecta Groq aquí abajo (gratis): dentro del iPhone no hay memoria para sacarlos bien.${ligero ? ' ' + ligero : ''}`;
        } else if (limpio && vivo) { setMsg('Ahora, los subtítulos…'); pedirSubsLimpio(id, { tab: 'voz' }); return; }
        if (vivo) listo(aviso ? { tab: 'voz', aviso } : undefined);
      } catch (e) {
        localStorage.removeItem(PREPARANDO);
        console.error('[preparar]', e);
        setFallo('No he podido prepararlo. ' + explicar(e) + ' (' + String((e as Error)?.message ?? e).slice(0, 140) + ')');
      } finally {
        await pantallaEncendida(false);
      }
    })();
    return () => { vivo = false; };
  }, [id]);
  return (
    <div class="pant centro">
      <div class="taza">📼</div>
      <h2>Preparando tu vídeo</h2>
      {fallo ? <><p>{fallo}</p><button class="btn" onClick={volver}>Volver</button></> : <>
        <div class="barra"><div style={{ width: `${Math.round(f * 100)}%` }} /></div>
        <p>{msg}</p>
        <p class="suave">Busco dónde sale la carta para poner los precios y escucho tu voz para los subtítulos. Deja la app abierta y el móvil sin bloquear.</p>
      </>}
    </div>
  );
}

// ====================================================================== EDITOR
type Tab = 'planos' | 'voz' | 'publicar' | 'textos' | 'musica';

/** El editor abierto ahora (para que lo que termina en segundo plano, como los subtítulos, escriba en él y no lo pise). */
const editorVivo: { id: string | null; cambiar: Cambiar | null } = { id: null, cambiar: null };
/** Escribe en el proyecto: en el editor si está abierto (así no se pisan los cambios), si no, directamente en el móvil. */
const escribirEn = (pid: string, fn: (q: Project) => void) => editorVivo.id === pid && editorVivo.cambiar ? editorVivo.cambiar(fn) : actualizarProyecto(pid, fn);
/** Solo se escucha una voz a la vez (dos a la vez dejan al iPhone sin memoria). */
let escuchandoVoz = false;
/** Grabando tu voz: mientras, no se hace nada pesado por detrás. */
let grabandoVoz = false;
/** En la pestaña de tu voz: tampoco se revisan tus vídeos por detrás (en el iPhone dejaba el micrófono en silencio). */
let enVoz = false;

function Editor({ id, salir, inicio }: { id: string; salir: () => void; inicio?: InicioEditor }) {
  const [p, setP] = useState<Project | null>(null);
  const [blobs, setBlobs] = useState<Map<string, Blob>>(new Map());
  const [tab, setTab] = useState<Tab>(inicio?.tab ?? 'planos');
  const [aviso, setAviso] = useState(inicio?.aviso ?? '');
  // vista en grande: cómo quedará en el móvil, con lo que tapan los botones de TikTok o Instagram
  const [grande, setGrande] = useState<null | 'tiktok' | 'instagram' | 'limpio'>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [selR, setSelR] = useState<string | null>(null);
  // trozo de tu voz elegido en la línea de tiempo, y lo que estás grabando (se ve en la pista)
  const [selV, setSelV] = useState<string | null>(null);
  const [grab, setGrab] = useState<Grabacion>(null);
  const [zona, setZona] = useState(false);
  const [ocupado, setOcupado] = useState('');
  // alto del vídeo: arrastrando la barrita de debajo se hace pequeño y las opciones ocupan más pantalla
  const altoNormal = () => Math.min(window.innerHeight * 0.46, 560);
  const [altoVisor, setAltoVisor] = useState(() => { const v = +(localStorage.getItem('altoVisor') ?? 0); return v ? Math.min(v, altoNormal()) : altoNormal(); });
  const cv = useRef<HTMLCanvasElement>(null);
  const pl = useRef<Player | null>(null);
  const voz = useRef<AudioBuffer | null>(null);
  const propia = useRef<AudioBuffer | null>(null);
  const partes = useRef<Map<string, AudioBuffer>>(new Map());
  const tomas = useRef<Map<string, AudioBuffer>>(new Map());

  useEffect(() => {
    (async () => {
      let pr = await cargarProyecto(id);
      if (!pr) return salir();
      // vídeos montados con una versión anterior: se rehacen con el formato de la serie (como el Día 1)
      if (pr.modo !== 'editado' && (pr.plantilla ?? 1) < PLANTILLA_V) {
        pr = (await actualizarProyecto(id, (q) => {
          q.info.dia ??= diaDe(q);
          aplicarSugerencia(q, sugerir(q)); // bebida, comida, cómo es el sitio (solo lo que no has escrito tú)
          q.segments = montar(q);
          q.rotulos = undefined; q.rotulosEditados = false;
          q.guion = guionPorDefecto(q.info, q.frases);
          aplicarVoz(q);
        })) ?? pr;
      }
      // la pegatina de la comida ahora va aparte (para poder moverla sola)
      if (pr.rotulos?.some((r) => r.tipo === 'carta') && !pr.rotulos.some((r) => r.tipo === 'carta2') && pr.info.comida && pr.info.precioComida) {
        pr = (await actualizarProyecto(id, (q) => {
          const c = q.rotulos!.find((r) => r.tipo === 'carta')!;
          q.rotulos!.push({ ...JSON.parse(JSON.stringify(c)), id: 'auto-carta2', tipo: 'carta2', pos: undefined, escala: undefined });
        })) ?? pr;
      }
      // voz grabada con la versión anterior (encogía el vídeo a tu voz): pasa a ser grabaciones encima del vídeo, donde sonaban
      if (pr.modo !== 'editado' && ((pr.voz && !pr.voz.ia) || Object.keys(pr.partes ?? {}).length)) {
        const q = JSON.parse(JSON.stringify(pr)) as Project;
        const copias = migrarVoz(q, uid);
        for (const c of copias) { const b = await cargarArchivo(`${pr.id}/${c.de}`); if (b) await guardarArchivo(`${pr.id}/${c.a}`, b); }
        await guardarProyecto(q);
        for (const c of copias) await borrarArchivo(`${pr.id}/${c.de}`).catch(() => {});
        pr = q;
      }
      const m = new Map<string, Blob>();
      const porArchivo = new Map<string, Blob>();
      for (const c of pr.clips) {
        const k = archivoDe(c);
        const b = porArchivo.get(k) ?? await cargarArchivo(`${pr.id}/${k}`);
        if (b) { porArchivo.set(k, b); m.set(c.id, b); }
      }
      for (const sec of Object.keys(pr.partes ?? {})) {
        const b = await cargarArchivo(`${pr.id}/voz-${sec}`);
        const buf = b && await decodificar(b).catch(() => null);
        if (buf) partes.current.set(sec, buf);
      }
      const vb = await cargarArchivo(`${pr.id}/voz`);
      if (vb && pr.voz) voz.current = await decodificar(vb).catch(() => null);
      for (const a of new Set((pr.tomas ?? []).map((x) => x.archivo))) {
        const b = await cargarArchivo(`${pr.id}/${a}`);
        const buf = b && await decodificar(b).catch(() => null);
        if (buf) tomas.current.set(a, buf);
      }
      const mb = pr.musica?.propia ? await cargarArchivo(`${pr.id}/musica`) : undefined;
      if (mb) propia.current = await decodificar(mb).catch(() => null);
      setBlobs(m); setP(pr);
      revisarTomas(pr, m);
    })();
    return () => { cerrado.current = true; pl.current?.destruir(); };
  }, [id]);

  /**
   * Vídeos de antes, sin revisar: se buscan por detrás cortes dentro de cada uno. Si alguno trae varias tomas
   * (descargado, de la cámara de TikTok o Instagram…), se separan para que ningún plano cambie de imagen a mitad.
   */
  const cerrado = useRef(false);
  async function revisarTomas(pr: Project, m: Map<string, Blob>) {
    const MARCA = 'revisandoTomas';
    if (pr.modo === 'editado' || pr.sinRevisarCortes) return;
    const pend = pr.clips.filter((c) => !c.cortes && !c.soloGraciosa);
    if (!pend.length) return;
    // si la otra vez el iPhone cerró la app revisándolos, no se vuelve a intentar
    if (localStorage.getItem(MARCA) === pr.id) { localStorage.removeItem(MARCA); cambiar((q) => { q.sinRevisarCortes = true; }); return; }
    localStorage.setItem(MARCA, pr.id);
    let partidos = 0;
    try {
      const quieto = () => grabandoVoz || enVoz;
      // mientras espera no lleva la marca: cerrar la app estando en tu voz no es que se haya colgado
      const libre = async () => {
        if (!quieto()) return;
        localStorage.removeItem(MARCA);
        while (quieto() && !cerrado.current) await new Promise((ok) => setTimeout(ok, 500));
        if (!cerrado.current) localStorage.setItem(MARCA, pr.id);
      };
      for (let i = 0; i < pend.length; i++) {
        const c = pend[i];
        await libre();
        if (cerrado.current) return;
        const b = m.get(c.id);
        if (!b) continue;
        const a = await abrir(b);
        let piezas: Project['clips'] = [];
        try {
          // se para a mitad si vas a tu voz; ese vídeo se revisa después, entero
          const tramos = tramosDe(await buscarCortes(a, () => quieto() || cerrado.current), c.dur);
          const thumbs: string[] = [];
          if (tramos.length > 1 || tramos[0][0] > 0.01) for await (const wc of fotogramas(a, tramos.map(([x, y]) => (x + y) / 2), 180)) thumbs.push(wc ? miniatura(wc.canvas) : c.thumb);
          piezas = partirClip(c, tramos, thumbs);
        } catch (e) {
          if ((e as Error).message !== 'pausa') throw e;
          i--; continue;
        } finally { a.input.dispose?.(); }
        await libre();
        if (cerrado.current) return;
        if (piezas.length > 1 || piezas[0]?.desde) {
          for (const z of piezas) { m.set(z.id, b); pl.current?.anadirVideo(z.id, b); }
          setBlobs(new Map(m));
          await cambiar((q) => ponerTomas(q, c.id, piezas));
          partidos++;
        } else await cambiar((q) => { const x = q.clips.find((y) => y.id === c.id); if (x) x.cortes = []; });
      }
    } catch (e) { console.warn('[cortes]', e); }
    finally { localStorage.removeItem(MARCA); }
    if (partidos) setAviso(`✂️ ${partidos === 1 ? 'Uno de tus vídeos traía' : `${partidos} de tus vídeos traían`} varias tomas dentro: los he separado para que ningún plano cambie de imagen a mitad. Repasa los planos que usaban ${partidos === 1 ? 'ese vídeo' : 'esos vídeos'}.`);
  }

  /** Vuelve a leer el proyecto (tras analizar un vídeo nuevo o completar con IA). */
  async function recargar() {
    const pr = await cargarProyecto(id);
    if (!pr) return;
    const m = new Map(blobs);
    for (const c of pr.clips) {
      if (m.has(c.id)) continue;
      // una toma de un vídeo ya cargado usa el mismo archivo
      const hermano = pr.clips.find((x) => x.id !== c.id && archivoDe(x) === archivoDe(c) && m.has(x.id));
      const b = hermano ? m.get(hermano.id) : await cargarArchivo(`${pr.id}/${archivoDe(c)}`);
      if (b) { m.set(c.id, b); pl.current?.anadirVideo(c.id, b); }
    }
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
    if (verPend.current !== null) { pl.current.seek(verPend.current); verPend.current = null; }
  }, [p, blobs]);
  /** Lleva el vídeo a ese instante en cuanto el reproductor tenga el último cambio (al recortar un clip). */
  const verPend = useRef<number | null>(inicio?.t ?? null);
  const verEn = (x: number) => { verPend.current = x; pl.current?.seek(x); };

  useEffect(() => { if (pl.current) { pl.current.zona = zona; pl.current.dibujar(); } }, [zona]);
  useEffect(() => { enVoz = tab === 'voz'; return () => { enVoz = false; }; }, [tab]);

  // siempre sobre la última versión (al arrastrar llegan muchos cambios seguidos)
  const pRef = useRef<Project | null>(null);
  pRef.current = p;
  const cambiar: Cambiar = (fn, guardar = true) => {
    const actual = pRef.current;
    if (!actual) return;
    const q: Project = JSON.parse(JSON.stringify(actual));
    fn(q);
    q.editado = Date.now();
    if (q.rotulos) normalizar(q.segments, q.rotulos);
    pRef.current = q;
    setP(q);
    if (guardar) return guardarProyecto(q);
  };
  editorVivo.id = id; editorVivo.cambiar = cambiar;
  useEffect(() => () => { if (editorVivo.id === id) { editorVivo.id = null; editorVivo.cambiar = null; } }, []);

  useEffect(() => { if (pl.current) { pl.current.marcado = selR; if (!playing) pl.current.dibujar(); } }, [selR, p]);
  // las grabaciones que ya no usa ningún trozo de tu voz se borran del móvil
  useEffect(() => {
    if (!p) return;
    const usados = new Set((p.tomas ?? []).map((x) => x.archivo));
    for (const a of [...tomas.current.keys()]) if (!usados.has(a)) { tomas.current.delete(a); borrarArchivo(`${p.id}/${a}`).catch(() => {}); }
  }, [p?.tomas]);

  /** Tocar el vídeo: si tocas un texto, lo eliges y lo puedes arrastrar; si no, play/pausa. */
  function tocarVideo(e: PointerEvent) {
    const c = cv.current, x = pl.current;
    if (!c || !x) return;
    const rc = c.getBoundingClientRect();
    const px = (e.clientX - rc.left) * c.width / rc.width, py = (e.clientY - rc.top) * c.height / rc.height;
    const hit = [...recuadrosDe(x.ctx).entries()].reverse().find(([, b]) => px >= b.x0 - 10 && px <= b.x1 + 10 && py >= b.y0 - 10 && py <= b.y1 + 10)?.[0];
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    const x0 = e.clientX, y0 = e.clientY;
    let movido = false;
    const r0 = hit ? rotulosDe(pRef.current!).find((r) => r.id === hit) : undefined;
    if (hit) { e.preventDefault(); if (playing) { x.pause(); setPlaying(false); } setSel(null); setSelV(null); setSelR(hit); }
    // los subtítulos de una escena: se arrastran igual que un texto
    const sec = hit?.startsWith('subs:') ? hit.slice(5) as SectionId : null;
    const caja = hit ? recuadrosDe(x.ctx).get(hit) : undefined;
    const baseS: [number, number] = caja ? [(caja.x0 + caja.x1) / 2 * W / c.width - SUBS0.x, (caja.y0 + caja.y1) / 2 * H / c.height - SUBS0.y] : [0, 0];
    const base = r0?.pos ?? [0, 0];
    const cy = r0 ? CENTRO_ROTULO[r0.tipo] : 0;
    const mover = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) movido = true;
      if (!hit || !movido) return;
      const dx = (ev.clientX - x0) * W / rc.width, dy = (ev.clientY - y0) * H / rc.height;
      if (sec) {
        const nx = Math.max(-W * 0.3, Math.min(W * 0.3, baseS[0] + dx));
        const ny = Math.max(260 - SUBS0.y, Math.min(H - 160 - SUBS0.y, baseS[1] + dy));
        cambiar((q) => { q.subsEstilo = { ...q.subsEstilo, [sec]: { ...q.subsEstilo?.[sec], pos: [Math.round(nx), Math.round(ny)] } }; }, false);
        return;
      }
      const nx = Math.max(-W * 0.42, Math.min(W * 0.42, base[0] + dx));
      const ny = Math.max(120 - cy, Math.min(H - 120 - cy, base[1] + dy));
      cambiar((q) => { const r = conRotulos(q).find((y) => y.id === hit); if (r) r.pos = [Math.round(nx), Math.round(ny)]; }, false);
    };
    const soltar = () => {
      el.removeEventListener('pointermove', mover); el.removeEventListener('pointerup', soltar); el.removeEventListener('pointercancel', soltar);
      if (hit) { if (movido) cambiar(() => {}, true); }
      else if (!movido) play();
    };
    el.addEventListener('pointermove', mover); el.addEventListener('pointerup', soltar); el.addEventListener('pointercancel', soltar);
  }

  async function play() {
    const x = pl.current!;
    if (playing) { x.pause(); setPlaying(false); return; }
    if (!x.mezcla) {
      setOcupado('Preparando el sonido…');
      try { x.setMezcla(await mezclar(p!, blobs, voz.current, propia.current, partes.current, tomas.current)); } catch (e) { console.warn(e); }
      setOcupado('');
    }
    x.play(); setPlaying(true);
  }

  function irA(k: Tab) { pl.current?.pause(); setPlaying(false); setSel(null); setSelR(null); setSelV(null); setTab(k); }

  if (!p) return <div class="pant centro"><p>Cargando…</p></div>;
  const total = duracionTotal(p.segments);
  const segSel = p.segments.find((s) => s.id === sel) ?? null;
  const rotSel = rotulosDe(p).find((r) => r.id === selR) ?? null;
  const subsSel = selR?.startsWith('subs:') ? selR.slice(5) as SectionId : null;
  const tomaSel = (p.tomas ?? []).find((x) => x.id === selV) ?? null;
  // sin nada elegido en la línea de tiempo: se ve la pestaña
  const libre = !segSel && !rotSel && !subsSel && !tomaSel;
  const editado = p.modo === 'editado';

  return (
    <div class="editor">
      <div class="top">
        <button class="volver" onClick={() => { pl.current?.pause(); salir(); }}>‹</button>
        <b>{p.info.lugar || 'Vídeo'}</b>
        <span class="suave">{total.toFixed(1)} s</span>
      </div>
      <div class={grande ? 'visor grande' : 'visor'}>
        <div class="lienzo">
          <canvas ref={cv} onPointerDown={grande ? () => play() : tocarVideo} style={{ height: grande ? '' : altoVisor + 'px' }} />
          {grande && grande !== 'limpio' && <UiRed red={grande} p={p} />}
          {grande && <div class="progreso"><i style={{ width: `${(t / Math.max(0.1, total)) * 100}%` }} /></div>}
          {grande && !playing && !ocupado && <div class="play-grande">▶</div>}
        </div>
        {grande && !playing && <div class="barra-grande">
          <button class="cerrar" onClick={() => setGrande(null)}>✕</button>
          {(['tiktok', 'instagram', 'limpio'] as const).map((k) => <button class={grande === k ? 'chip on' : 'chip'} onClick={() => setGrande(k)}>{{ tiktok: 'TikTok', instagram: 'Instagram', limpio: 'Sin nada' }[k]}</button>)}
        </div>}
        {ocupado && <div class="ocupado">{ocupado}</div>}
      </div>
      <div class="agarre" title="Arrastra para ver más opciones" onPointerDown={(e) => {
        const el = e.currentTarget as HTMLElement;
        el.setPointerCapture(e.pointerId);
        const y0 = e.clientY, h0 = altoVisor;
        const min = 110, max = altoNormal();
        let movido = false, h = h0;
        const mover = (ev: PointerEvent) => {
          if (Math.abs(ev.clientY - y0) > 4) movido = true;
          h = Math.max(min, Math.min(max, h0 + ev.clientY - y0));
          setAltoVisor(h);
        };
        const soltar = () => {
          el.removeEventListener('pointermove', mover); el.removeEventListener('pointerup', soltar); el.removeEventListener('pointercancel', soltar);
          if (!movido) h = h0 > min + 20 ? min : max; // un toque: plegar / desplegar
          setAltoVisor(h);
          localStorage.setItem('altoVisor', String(Math.round(h)));
          requestAnimationFrame(() => pl.current?.dibujar());
        };
        el.addEventListener('pointermove', mover); el.addEventListener('pointerup', soltar); el.addEventListener('pointercancel', soltar);
      }}><i /></div>
      <div class="controles">
        <button class="redondo" onClick={play}>{playing ? '❚❚' : '▶'}</button>
        <input type="range" min={0} max={total} step={0.01} value={t} onInput={(e) => { pl.current?.seek(+(e.target as HTMLInputElement).value); }} />
        <button class={zona ? 'mini on' : 'mini'} title="Zona segura" onClick={() => setZona(!zona)}>▣</button>
        <button class="mini" title="Ver en grande, como en TikTok e Instagram" onClick={() => { setSel(null); setSelR(null); setGrande('tiktok'); }}>⛶</button>
      </div>
      <Pistas p={p} t={t} playing={playing} sel={sel} selR={selR} selV={selV} cambiar={cambiar} bufs={tomas.current} grab={grab}
        onSel={setSel} onSelR={setSelR} onSelV={setSelV} seek={(x) => pl.current?.seek(x)} />
      <nav class="tabs">
        {(['planos', 'voz', 'publicar', 'textos', 'musica'] as Tab[]).map((k) => <button class={tab === k && libre ? 'on' : ''} onClick={() => irA(k)}>{{ planos: '🎬 Vídeo', voz: editado ? '💬 Subtítulos' : hayVoz(p) ? '🎙 Voz ✓' : '🎙 Voz', publicar: p.terminado ? '✅ Terminado' : p.finalCreado ? '🚀 Listo ✓' : '🚀 Descargar', textos: '✏️ Textos', musica: '🎵 Música' }[k]}</button>)}
      </nav>
      <div class="panel">
        {aviso && <p class="aviso" onClick={() => setAviso('')}>{aviso} <b>✕</b></p>}
        {segSel && <EditarPlano p={p} seg={segSel} t={t} cambiar={cambiar} cerrar={() => setSel(null)} blob={blobs.get(segSel.clipId)} verEn={verEn} />}
        {!segSel && rotSel && <EditarRotulo p={p} r={rotSel} t={t} cambiar={cambiar} cerrar={() => setSelR(null)} />}
        {!segSel && !rotSel && subsSel && <EditarSubs p={p} sec={subsSel} cambiar={cambiar} cerrar={() => setSelR(null)} />}
        {!segSel && !rotSel && !subsSel && tomaSel && <EditarVoz p={p} tk={tomaSel} t={t} cambiar={cambiar} cerrar={() => setSelV(null)} bufs={tomas.current} seek={(x) => pl.current?.seek(x)} elegir={setSelV} />}
        {libre && tab === 'planos' && (
          editado
            ? <button class="siguiente" onClick={() => irA('publicar')}>✅ Tu vídeo tal cual, con las pegatinas y {p.palabras.length ? 'los subtítulos' : 'sin subtítulos (no oí voz)'}. Míralo con ▶ y, si te gusta, <b>siguiente: descargar →</b></button>
            : hayVoz(p)
              ? <button class="siguiente" onClick={() => irA('publicar')}>✅ Vídeo montado y con tu voz. <b>Siguiente: descargarlo →</b></button>
              : <button class="siguiente" onClick={() => irA('voz')}>✅ Ya está montado, con música. Míralo con ▶. <b>Siguiente: graba tu voz →</b></button>
        )}
        {libre && tab === 'voz' && !editado && hayVoz(p) && palabrasVoz(p).length > 0 && !(p.tomas ?? []).some((x) => !x.dicho) && <button class="siguiente" onClick={() => irA('publicar')}>✅ Voz y subtítulos listos. <b>Siguiente: descargar →</b></button>}
        {/* la pestaña de la voz no se cierra aunque elijas algo (para no perder lo que estás grabando) */}
        {tab === 'voz' && !editado && <div style={{ display: libre ? '' : 'none' }}><PanelVoz p={p} t={t} cambiar={cambiar} vozRef={voz} tomasRef={tomas} player={pl} setGrab={setGrab} verVideo={() => setAltoVisor(altoNormal())} /></div>}
        {libre && <>
        {tab === 'planos' && <PanelPlanos p={p} cambiar={cambiar} recargar={recargar} setOcupado={setOcupado} anadirTexto={() => { let id = ''; cambiar((q) => { id = nuevoTexto(q, t); }); setTimeout(() => setSelR(id)); }} />}
        {tab === 'textos' && <PanelTextos p={p} cambiar={cambiar} anadirTexto={() => { let id = ''; cambiar((q) => { id = nuevoTexto(q, t); }); setTimeout(() => setSelR(id)); }} />}
        {tab === 'voz' && editado && <PanelSubsEditado p={p} t={t} cambiar={cambiar} blobs={blobs} player={pl} />}
        {tab === 'musica' && <PanelMusica p={p} cambiar={cambiar} propia={propia} />}
        {tab === 'publicar' && <PanelPublicar p={p} blobs={blobs} voz={voz.current} propia={propia.current} partes={partes.current} tomas={tomas.current} cambiar={cambiar} />}
        </>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Planos
function PanelPlanos({ p, cambiar, recargar, setOcupado, anadirTexto }: { p: Project; cambiar: Cambiar; recargar: () => Promise<Project | undefined>; setOcupado: (s: string) => void; anadirTexto: () => void }) {
  const seg: Segment | null = null;
  const r = rangos(p.segments);
  const [recorte, setRecorte] = useState<{ blob: Blob; clipId: string; desde?: number; largo?: number; inicial?: { start: number; dur: number } } | null>(null);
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
    // si el vídeo traía varias tomas, el mejor trozo de cualquiera de ellas
    const v = mejoresVentanas(pr.clips.filter((c) => archivoDe(c) === cid), [cat ?? 'matcha'], Math.min(1.6, clip.dur - 0.1), new Map())[0];
    const elegido = v?.clip ?? clip;
    const nuevo: Segment = { id: uid(), clipId: elegido.id, section, start: v?.start ?? 0, dur: Math.min(1.6, Math.max(0.5, elegido.dur - 0.1)), speed: 1, zoom: 'in', focus: [0.5, 0.5], crop: 1, bw: false, clipVol: volAmbiente() };
    const base = JSON.parse(JSON.stringify(pr)) as Project;
    let i = seg ? base.segments.findIndex((x) => x.id === seg.id) + 1 : base.segments.findIndex((x) => x.section === 'veredicto');
    if (i < 0) i = base.segments.length;
    base.segments.splice(i, 0, nuevo);
    base.editado = Date.now();
    await guardarProyecto(base);
    await recargar();
  }

  async function graciosaDe(clipId: string) {
    const c = p.clips.find((x) => x.id === clipId);
    const b = await cargarArchivo(`${p.id}/${c ? archivoDe(c) : clipId}`);
    setElegir(false);
    if (b) setRecorte({ blob: b, clipId, desde: desdeDe(c), largo: c?.dur, inicial: p.graciosa?.clipId === clipId ? p.graciosa : undefined });
  }
  return (
    <div>
      <div class="leyenda">{SECCIONES.filter((s) => r[s.id]).map((s) => <span><i style={{ background: s.color }} />{s.nombre}</span>)}</div>
      {!seg && (
        <div class="acciones">
          {p.modo === 'editado'
            ? <p class="suave">Tu vídeo va tal cual. Los colores de la línea de tiempo son las partes que he reconocido (la carta es donde salen los precios). Desliza la línea para moverte por el vídeo.</p>
            : <p class="suave">Toca un clip en la línea de tiempo para alargarlo, acortarlo, quitarlo, cambiar su volumen o su efecto. Desliza la línea para moverte por el vídeo.</p>}
          <button class="btn sec" onClick={anadirTexto}>➕ Añadir texto aquí</button>
          {p.modo !== 'editado' && <>
          <div class="tarjeta volver">
            <b>↺ Volver a como estaba</b>
            <p class="suave">Como lo montó la app al principio, sin los planos ni los vídeos que has quitado. Una parte sola (el resto no cambia) o todo el vídeo:</p>
            <div class="chips">{SECCIONES.filter((s) => s.id !== 'tomas' && (r[s.id] || p.seccionesMontaje?.includes(s.id))).map((s) => (
              <button class="chip" onClick={() => { if (confirm(`¿Vuelvo a dejar «${s.nombre}» como al principio? El resto del vídeo no cambia.`)) cambiar((q) => { if (!restaurarParte(q, s.id)) alert(`No hay planos buenos para «${s.nombre}» en tus vídeos.`); }); }}><i style={{ background: s.color }} />↺ {s.nombre}</button>
            ))}</div>
            <button class="btn sec" onClick={() => { if (confirm('¿Vuelvo a dejar todo el vídeo como al principio? Se deshacen los cambios en los planos y los textos (tu voz se queda).')) cambiar((q) => { volverAlPrincipio(q); }); }}>↺ Todo el vídeo como al principio</button>
          </div>
          <details class="tus-videos">
            <summary>🎞 Tus vídeos ({p.clips.filter((c) => !c.fuera).length}): quita los que no son de este sitio</summary>
            <div class="galeria quitar">{p.clips.filter((c) => !c.fuera).map((c) => (
              <span><img src={c.thumb} /><button class="mini" title="Quitar este vídeo" onClick={() => { if (confirm('¿Quito este vídeo? Sus planos salen del montaje y no vuelve a salir.')) cambiar((q) => { quitarVideo(q, c.id); }); }}>✕</button></span>
            ))}</div>
            {p.clips.some((c) => c.fuera) && <button class="btn sec" onClick={() => cambiar((q) => { for (const c of q.clips) c.fuera = undefined; q.descartes = undefined; })}>Recuperar los vídeos y planos que quité</button>}
          </details>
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
          </>}
        </div>
      )}
      {recorte && <Recortador blob={recorte.blob} desde={recorte.desde} largo={recorte.largo} inicial={recorte.inicial} cancelar={() => setRecorte(null)} listo={(start, dur) => {
        const clipId = recorte.clipId;
        setRecorte(null);
        cambiar((q) => {
          q.graciosa = { clipId, start, dur };
          q.segments = q.segments.filter((s) => s.section !== 'tomas');
          const s = segTomas(q); if (s) q.segments.push(s);
        });
      }} />}
    </div>
  );
}

// ------------------------------------------------------------------ Textos
function PanelTextos({ p, cambiar, anadirTexto }: { p: Project; cambiar: Cambiar; anadirTexto: () => void }) {
  const set = (k: keyof Info, v: any) => cambiar((q) => { (q.info as any)[k] = v; });
  const editado = p.modo === 'editado';
  const subs = editado ? p.palabras : palabrasVoz(p);
  return (
    <div>
      <p class="suave">Toca un texto en el vídeo para moverlo, o en la pista de textos para elegir cuándo sale. Aquí cambias lo que dicen.</p>
      <div class="fila">
        <button class="btn sec" onClick={anadirTexto}>➕ Añadir texto</button>
        {p.rotulosEditados && <button class="btn sec" onClick={() => cambiar((q) => { q.rotulos = undefined; q.rotulosEditados = false; })}>↺ Textos automáticos</button>}
      </div>
      <label class="campo"><span>Día de la serie</span><input type="number" min={1} value={diaDe(p)} onInput={(e) => set('dia', Math.max(1, +(e.target as HTMLInputElement).value || 1))} /></label>
      <Campo l="Cafetería" v={p.info.lugar} on={(v) => set('lugar', v)} />
      <Campo l="Dirección" v={p.info.zona} on={(v) => set('zona', v)} />
      <div class="fila dos"><Campo l="Bebida" v={p.info.bebida} on={(v) => set('bebida', v)} /><Campo l="Precio" v={p.info.precio} on={(v) => set('precio', v)} /></div>
      <div class="fila dos"><Campo l="Comida" v={p.info.comida ?? ''} on={(v) => set('comida', v)} ph="Nada" /><Campo l="Precio" v={p.info.precioComida ?? ''} on={(v) => set('precioComida', v)} /></div>
      <Campo l="Tu nota" v={p.info.nota} on={(v) => set('nota', v)} ph="8,5/10" />
      <Ciudad v={p.info.ciudad ?? ''} on={(v) => set('ciudad', v)} />
      {!editado && (['bueno', 'calidad', 'sitio', 'consejo'] as const).map((k) => (
        <div class="ficha-campo">
          <Campo l={OPINION[k].l} v={p.info[k] ?? ''} on={(v) => set(k, v)} ph={OPINION[k].ph} />
          <div class="chips">{OPINION[k].chips.map((c) => <button class={p.info[k] === c ? 'chip on' : 'chip'} onClick={() => set(k, p.info[k] === c ? '' : c)}>{c}</button>)}</div>
        </div>
      ))}
      <div class="chips">
        <button class={p.subsOn ? 'chip on' : 'chip'} onClick={() => cambiar((q) => { q.subsOn = !q.subsOn; })}>Subtítulos {p.subsOn ? 'sí' : 'no'}</button>
      </div>
      {subs.length > 0 && <>
        <h4>✏️ Todos los subtítulos</h4>
        <TextoSubs p={p} cambiar={cambiar} />
      </>}
    </div>
  );
}

// ------------------------------------------------------------------ Voz
const nombreSec = (s: SectionId) => SECCIONES.find((x) => x.id === s)?.nombre ?? s;

const mmss = (x: number) => `${Math.floor(Math.max(0, x) / 60)}:${String(Math.floor(Math.max(0, x) % 60)).padStart(2, '0')}`;

/** Minutos, segundos y décimas: 0:12,4 */
const mmssd = (x: number) => { const v = Math.max(0, x); return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')},${Math.floor((v * 10) % 10)}`; };

function PanelVoz({ p, t, cambiar, vozRef, tomasRef, player, setGrab, verVideo }: {
  p: Project; t: number; cambiar: Cambiar; vozRef: { current: AudioBuffer | null }; tomasRef: { current: Map<string, AudioBuffer> };
  player: { current: Player | null }; setGrab: (g: Grabacion) => void; verVideo: () => void;
}) {
  const [fase, setFase] = useState<'nada' | 'cuenta' | 'grabando'>('nada');
  const [cuenta, setCuenta] = useState(3);
  const [seg, setSeg] = useState(0);
  // lo que acabas de grabar, a falta de darle a guardar
  const [pendiente, setPendiente] = useState<{ blob: Blob; buf: AudioBuffer; en: number; dur: number; url: string; nivel?: 'bien' | 'flojito' | 'nada'; diag?: string } | null>(null);
  const [viendo, setViendo] = useState(false);
  const [estado, setEstado] = useState('');
  const [escuchando, setEscuchando] = useState(escuchandoVoz);
  const [nube, setNube] = useState(hayNube());
  // si se cerró la app la última vez mientras escuchaba tu voz (en el ordenador; en el iPhone lo lleva la pantalla de subtítulos)
  const [cerro] = useState(() => revisarCierre());
  const rec = useRef<(() => void) | null>(null);
  const cancelar = useRef<() => void>(() => {});
  const grabandoRef = useRef(false);
  const parar = useRef<() => void>(() => {});
  const [z0, z1] = zonaVoz(p);            // después de la intro (tu «21 días…») y antes de las tomas falsas
  const tomas = p.tomas ?? [];
  const fin = tomas.reduce((m, x) => Math.max(m, x.en + x.dur), 0);
  // dónde lo dejaste: el final de lo último que grabaste
  const dejado = tomas.length && fin < z1 - 0.3 ? fin : tomas.length ? null : z0;
  const enZona = t >= z0 - 0.05 && t < z1 - 0.3;
  const encima = tomas.some((x) => t >= x.en && t < x.en + x.dur - 0.05);
  const sec = escenaEn(p.segments, Math.max(t, z0));

  // ---- grabar mientras ves el vídeo (sin sonido), desde un punto exacto
  async function grabar(desde: number) {
    if (fase === 'grabando') { rec.current?.(); return; }
    if (fase === 'cuenta') { cancelar.current(); return; }
    const pl = player.current;
    if (!pl) return;
    desde = Math.max(z0, Math.min(desde, z1 - 0.3));
    // se para sola al llegar a lo siguiente que ya tienes grabado (para no borrarlo sin querer)
    const hasta = Math.min(z1, ...tomas.filter((x) => x.en > desde + 0.05).map((x) => x.en));
    // el sonido del vídeo se suelta y se avisa al iPhone de que vamos a grabar
    pl.pause(); pl.soltarSonido(); sesionGrabar(true);
    setEstado('🎙 Probando el micrófono…');
    let stream: MediaStream;
    try {
      const mic = await abrirMicrofono();
      if (!mic.oye) {
        mic.stream.getTracks().forEach((x) => x.stop()); sesionGrabar(false);
        setEstado(`🔇 El micrófono no le da sonido a la app: el iPhone lo da por encendido, pero llega en silencio (lo he probado de tres formas). Prueba esto, en orden: 1) Mira que ninguna otra app esté usando el micrófono (un punto naranja arriba en la pantalla) y que no estés en una llamada. 2) Reinicia el iPhone (apagar y encender). 3) En Ajustes → Apps → Safari → Micrófono, elige «Permitir». Detalle: ${mic.diag}`);
        return;
      }
      stream = mic.stream;
    } catch (e) { sesionGrabar(false); setEstado('No puedo usar el micrófono: ' + (e as Error).message); return; }
    // mientras grabas, nada pesado por detrás (revisar tus vídeos)
    grabandoVoz = true; pausarCopia(true);
    verVideo();
    pl.pause(); pl.seek(desde + 0.01);
    // cuenta atrás con el vídeo parado justo donde empieza, para que sepas qué viene
    setFase('cuenta'); setCuenta(3); setEstado('');
    const g = new Grabadora(stream);
    let n = 3;
    const iv = window.setInterval(() => { n--; if (n > 0) setCuenta(n); else { clearInterval(iv); empezar(); } }, 1000);
    cancelar.current = () => { clearInterval(iv); g.cancelar(); grabandoVoz = false; pausarCopia(false); sesionGrabar(false); setFase('nada'); };

    function empezar() {
      let vigila = 0, acabado = false;
      const acabar = async () => {
        if (acabado) return;
        acabado = true;
        clearInterval(vigila);
        const r = await g.parar();
        pl!.pause(); pl!.silenciar = false;
        grabandoRef.current = false; grabandoVoz = false; pausarCopia(false); sesionGrabar(false); setFase('nada');
        const dur = Math.min(r.seg, hasta - desde);
        pl!.seek(Math.min(desde + dur, z1 - 0.01));
        if (dur < 0.3) { setGrab(null); setEstado('Muy corto: no lo guardo. Prueba otra vez.'); return; }
        if (!r.buf || !r.blob || r.buf.duration < 0.3) {
          setGrab(null);
          setEstado(`No se ha grabado tu voz: el iPhone no ha dejado usar el micrófono. Cierra la app del todo (desliza hacia arriba para quitarla) y ábrela otra vez. Detalle: ${r.diag}`);
          return;
        }
        const d = +Math.min(r.buf.duration, dur + 0.2, hasta - desde).toFixed(3);
        setGrab({ a: desde, b: desde + d, pend: true });
        setPendiente({ blob: r.blob, buf: r.buf, en: desde, dur: d, url: URL.createObjectURL(r.blob), nivel: r.nivel, diag: r.diag });
      };
      g.empezar(() => {
        pl!.pause(); pl!.silenciar = true; pl!.seek(desde + 0.01); pl!.play();
        const t0 = performance.now();
        vigila = window.setInterval(() => {
          const s = (performance.now() - t0) / 1000;
          setSeg(s); setGrab({ a: desde, b: Math.min(hasta, desde + s), pend: false });
          // al llegar a lo siguiente, o si paras el vídeo (pero nunca nada más empezar)
          if (s >= hasta - desde - 0.05 || (!pl!.playing && s > 1)) acabar();
        }, 100);
      });
      rec.current = acabar;
      grabandoRef.current = true; setFase('grabando'); setSeg(0);
    }
  }

  /** Ver lo que acabas de grabar con el vídeo, antes de guardarlo. */
  function ver() {
    const pl = player.current;
    if (!pl || !pendiente) return;
    if (viendo) { parar.current(); return; }
    const a = new Audio(pendiente.url);
    pl.pause(); pl.silenciar = true; pl.seek(pendiente.en + 0.01); pl.play();
    a.play().catch(() => {});
    setViendo(true);
    const fin = pendiente.en + pendiente.dur;
    const iv = window.setInterval(() => { if (!pl.playing || pl.t >= fin) parar.current(); }, 100);
    parar.current = () => { clearInterval(iv); a.pause(); pl.pause(); pl.silenciar = false; setViendo(false); parar.current = () => {}; };
  }

  async function guardar() {
    const x = pendiente;
    if (!x) return;
    parar.current();
    setPendiente(null); setGrab(null); URL.revokeObjectURL(x.url);
    const id = uid(), archivo = 'toma-' + id;
    await guardarArchivo(`${p.id}/${archivo}`, x.blob);
    tomasRef.current.set(archivo, x.buf);
    await cambiar((q) => { q.tomas = ponerToma(q.tomas ?? [], { id, archivo, en: +x.en.toFixed(3), desde: 0, dur: x.dur }); });
    player.current?.seek(Math.min(x.en + x.dur, z1 - 0.01));
    setEstado(`✅ Guardado. Lo has dejado en ${mmssd(x.en + x.dur)} (la raya roja de la pista de tu voz). Cuando acabes de grabar todo, dale a «🔤 Generar subtítulos».`);
  }
  function descartar() { parar.current(); if (pendiente) URL.revokeObjectURL(pendiente.url); setPendiente(null); setGrab(null); setEstado(''); }

  /**
   * Los subtítulos de toda tu voz, de una vez (cuando acabas de grabar): el transcriptor se carga una sola vez.
   * Con `todas`, vuelve a escuchar también lo que ya tenía subtítulos (se pierde lo corregido a mano).
   */
  async function generar(todas = false) {
    if (escuchandoVoz) { setEstado('Ya estoy poniendo los subtítulos: espera a que acabe.'); return; }
    if (todas && !confirm('Vuelvo a escuchar toda tu voz y pongo los subtítulos de nuevo: se pierde lo que hayas corregido a mano. ¿Sigo?')) return;
    const archivos = archivosSinSubs(p, todas);
    if (!archivos.length) return;
    player.current?.pause();
    // en el iPhone, con la app recién abierta (con el vídeo cargado se queda sin memoria y se cierra)
    if (modoLimpio()) { pedirSubsLimpio(p.id, { tab: 'voz', t, todas }); return; }
    escuchandoVoz = true; setEscuchando(true);
    // suelta los vídeos del reproductor para dejar memoria al transcriptor (se recargan solos)
    player.current?.dormir();
    try {
      const d = await escucharTomas(p.id, archivos, (m) => setEstado(m), false, tomasRef.current);
      await escribirEn(p.id, (q) => ponerDicho(q, d));
      const n = [...d.values()].reduce((s, x) => s + x.length, 0);
      setEstado(n ? '✅ Subtítulos puestos. Repasa el texto de abajo por si hay que corregir algo.' : 'No he oído palabras en lo que has grabado.');
    } catch (e) {
      const msg = (e as Error).message;
      await escribirEn(p.id, (q) => { for (const x of q.tomas ?? []) if (!x.dicho && archivos.includes(x.archivo)) x.fallo = msg; });
      setEstado(`No he podido poner los subtítulos. ${explicar(e)}`);
    } finally { escuchandoVoz = false; setEscuchando(false); }
  }
  useEffect(() => () => { parar.current(); cancelar.current(); }, []);
  // al entrar, el cursor se pone donde lo dejaste
  useEffect(() => { if (dejado !== null && !player.current?.playing) player.current?.seek(dejado + 0.01); }, []);

  if (import.meta.env.DEV) {
    (window as any).__toma = (b: Blob, en: number, dur: number) => decodificar(b).then((buf) => { setGrab({ a: en, b: en + dur, pend: true }); setPendiente({ blob: b, buf, en, dur, url: URL.createObjectURL(b) }); });
    (window as any).__guardarToma = () => guardar();
  }

  const sinSubs = [...new Set(tomas.filter((x) => !x.dicho).map((x) => x.archivo))];
  const ocupado = fase !== 'nada' || !!pendiente;
  return (
    <div>
      {fase === 'nada' && !pendiente && <>
        {dejado !== null && <button class="btn grande" onClick={() => grabar(dejado)}>
          🎙 {tomas.length ? `Seguir desde ${mmssd(dejado)}, donde lo dejaste` : `Grabar mi voz (desde ${mmssd(dejado)})`}</button>}
        {enZona && (dejado === null || Math.abs(t - dejado) > 0.3) && <button class={dejado === null ? 'btn grande' : 'btn sec'} onClick={() => grabar(t)}>
          🎙 Grabar desde el cursor ({mmssd(t)}){encima ? ' · encima de tu voz' : ''}</button>}
        {dejado === null && !enZona && <p class="suave">Ya tienes voz hasta el final. Para grabar otra vez un trozo, pon el cursor donde quieras empezar.</p>}
        {sec && enZona && p.guion[sec] && !encima && <p class="suave idea">💡 {nombreSec(sec)}: {p.guion[sec]}</p>}
      </>}
      {fase === 'cuenta' && <button class="btn grande rec" onClick={() => grabar(0)}>Empieza en {cuenta}… (toca para cancelar)</button>}
      {fase === 'grabando' && <>
        <button class="btn grande rec" onClick={() => grabar(0)}>■ Parar ({mmss(seg)})</button>
        <p class="estado grabando">● Grabando… cuenta lo que ves. Se para sola al llegar {tomas.some((x) => x.en > t) ? 'a tu siguiente trozo de voz' : 'al final'}.</p>
      </>}
      {pendiente && <div class="tarjeta pendiente">
        <b>🎙 Has grabado de {mmssd(pendiente.en)} a {mmssd(pendiente.en + pendiente.dur)}</b>
        {pendiente.nivel === 'nada'
          ? <p class="aviso">🔇 <b>No se oye tu voz en esta grabación</b>: el micrófono ha grabado silencio. No la guardes: dale a «Repetir». Si vuelve a pasar: mira que ninguna otra app use el micrófono (un punto naranja arriba en la pantalla) y reinicia el iPhone (apagar y encender).<br /><small class="suave">Detalle: {pendiente.diag}</small></p>
          : <p class="suave">{pendiente.nivel === 'flojito' ? '🔈 Tu voz se oye flojita: si quieres, repítelo más cerca del móvil.' : '🔊 Tu voz se oye bien.'}</p>}
        <div class="fila">
          <button class="btn sec" onClick={ver}>{viendo ? '■ Parar' : '▶ Verlo con mi voz'}</button>
          <button class={pendiente.nivel === 'nada' ? 'btn grande' : 'btn sec'} onClick={descartar}>🗑 Repetir</button>
        </div>
        {pendiente.nivel === 'nada'
          ? <button class="btn sec" onClick={guardar}>Guardar igualmente</button>
          : <button class="btn grande" onClick={guardar}>✅ Guardar</button>}
        {estado && <p class="estado">{estado}</p>}
      </div>}
      {fase === 'nada' && !pendiente && estado && <p class="estado">{estado}</p>}
      {cerro && <p class="aviso">La última vez se cerró la app mientras ponía los subtítulos (le faltó memoria). Lo grabado está guardado: dale otra vez a «Generar subtítulos».</p>}
      {tomas.length > 0 && !ocupado && (sinSubs.length > 0
        ? <div class="tarjeta generar">
            <b>{tomas.some((x) => x.dicho) ? '🔤 Hay voz nueva sin subtítulos' : '🔤 Subtítulos'}</b>
            <p class="suave">{tomas.some((x) => x.dicho)
              ? 'Cuando acabes de grabar, ponle subtítulos a lo nuevo (lo que ya tenía subtítulos y lo que has corregido se queda igual).'
              : 'Graba toda tu voz y, cuando acabes, genera los subtítulos de todo el vídeo de una vez. La primera vez tarda más: descarga el transcriptor (unos 250 MB, solo una vez).'}</p>
            {esIOS && !hayNube() && !escuchando && <SinNube cambio={() => setNube(hayNube())} />}
            <button class={esIOS && !nube ? 'btn sec' : 'btn'} disabled={escuchando} onClick={() => generar()}>{escuchando ? 'Escuchando tu voz…' : esIOS && !nube ? 'Intentarlo sin Groq (puede cerrarse)' : '🔤 Generar subtítulos'}</button>
          </div>
        : <button class="btn sec" disabled={escuchando} onClick={() => generar(true)}>{escuchando ? 'Escuchando tu voz…' : '↺ Volver a generar los subtítulos'}</button>)}

      {palabrasVoz(p).length > 0 && !ocupado && !escuchando && <details class="corregir" open>
        <summary>✏️ Corregir el texto de los subtítulos</summary>
        <TextoSubs p={p} cambiar={cambiar} />
      </details>}
      {tomas.length > 0 && !ocupado && <>
        <p class="suave">✂️ Toca tu voz en la línea de tiempo (la pista verde) para dividirla, recortarla, moverla o borrar un trozo. Toca los subtítulos (la pista morada o en el vídeo) para moverlos o cambiarles el tamaño.</p>
        <div class="fila">
          <button class="btn sec" onClick={async () => {
            let quitado = 0;
            await cambiar((q) => {
              q.tomas = (q.tomas ?? []).flatMap((x) => { const b = tomasRef.current.get(x.archivo); if (!b) return [x]; const n = quitarSilencios(x, b); quitado += x.dur - n.reduce((s, y) => s + y.dur, 0); return n; });
            });
            setEstado(quitado > 0.2 ? `🤫 He quitado ${quitado.toFixed(1)} s de silencios.` : 'No he encontrado silencios largos.');
          }}>🤫 Quitar silencios</button>
          <button class="btn peligro" onClick={async () => {
            if (!confirm('¿Borro toda tu voz de este vídeo?')) return;
            vozRef.current = null;
            await cambiar((q) => { q.voz = undefined; q.palabras = []; q.dicho = undefined; q.dichoAprox = undefined; q.partes = undefined; q.sinVoz = undefined; q.vozMapa = undefined; q.tomas = undefined; });
            borrarArchivo(`${p.id}/voz`).catch(() => {});
            setEstado('');
          }}>🗑 Borrar toda mi voz</button>
        </div>
      </>}
    </div>
  );
}

/** Un trozo de tu voz elegido en la línea de tiempo: dividir, recortar, mover, quitar silencios o borrar. */
function EditarVoz({ p, tk, t, cambiar, cerrar, bufs, seek, elegir }: {
  p: Project; tk: TomaVoz; t: number; cambiar: Cambiar; cerrar: () => void; bufs: Map<string, AudioBuffer>; seek: (x: number) => void; elegir: (id: string | null) => void;
}) {
  const ws = palabrasTomas({ ...p, tomas: [tk] });
  // el cursor se pone justo antes de la palabra: así, al dividir, la palabra se va entera al trozo de después
  const antesDe = (k: number) => Math.max(ws[k].a - 0.05, k ? ws[k - 1].b : tk.en, tk.en);
  const act = ws.reduce((m, _w, k) => (t >= antesDe(k) - 0.005 ? k : m), -1);
  const dentro = t > tk.en + MIN_TROZO && t < tk.en + tk.dur - MIN_TROZO;
  const largo = bufs.get(tk.archivo)?.duration ?? tk.desde + tk.dur;
  const mover = (d: number) => cambiar((q) => moverToma(q, tk.id, tk.en + d));
  const borde = (lado: 'ini' | 'fin', x: number) => cambiar((q) => recortarToma(q, tk.id, lado, x, largo));
  const [msg, setMsg] = useState('');
  return (
    <div class="herramientas">
      <div class="fila">
        <b class="crece">🎙 Tu voz · {mmssd(tk.en)} – {mmssd(tk.en + tk.dur)} ({tk.dur.toFixed(1)} s)</b>
        <button class="mini" onClick={cerrar}>✕</button>
      </div>
      {ws.length > 0
        ? <><small class="suave">Toca una palabra para poner el cursor justo ahí (y dale al ▶ para oírlo):</small>
          <div class="palabras-voz">{ws.map((w, k) => <button class={k === act && t < w.b + 0.4 ? 'on' : ''} onClick={() => seek(antesDe(k))}>{w.w}</button>)}</div></>
        : <small class="suave">{tk.dicho ? 'Aquí no he oído palabras.' : 'Aún no tiene subtítulos.'}</small>}
      <div class="fila">
        <button class="btn sec" disabled={!dentro} onClick={() => { let nid: string | null = null; cambiar((q) => { nid = dividirToma(q, tk.id, t); }); setMsg(nid ? '✂️ Dividido en dos: ahora puedes borrar o mover cada trozo.' : ''); }}>✂️ Dividir en el cursor</button>
        <button class="btn sec" onClick={() => {
          const b = bufs.get(tk.archivo);
          if (!b) return;
          const n = quitarSilencios(tk, b);
          const q0 = tk.dur - n.reduce((s, y) => s + y.dur, 0);
          if (n.length === 1 && n[0] === tk) { setMsg('No he encontrado silencios largos en este trozo.'); return; }
          cambiar((q) => { q.tomas = (q.tomas ?? []).flatMap((y) => y.id === tk.id ? n : [y]); });
          setMsg(`🤫 He quitado ${q0.toFixed(1)} s de silencios.`);
        }}>🤫 Quitar silencios</button>
      </div>
      {!dentro && <small class="suave">Para dividir, pon el cursor dentro de este trozo (toca una palabra).</small>}
      {msg && <p class="estado">{msg}</p>}

      <h4>✂️ Recortar</h4>
      <div class="fila">
        <button class="btn sec" disabled={!dentro} onClick={() => borde('ini', t)}>Quitar lo de antes del cursor</button>
        <button class="btn sec" disabled={!dentro} onClick={() => borde('fin', t)}>Quitar lo de después del cursor</button>
      </div>
      <div class="fila"><span class="etq">Principio</span>
        <button class="btn sec" onClick={() => borde('ini', tk.en - 0.1)}>−0,1</button>
        <button class="btn sec" onClick={() => borde('ini', tk.en + 0.1)}>+0,1</button>
        <span class="etq">Final</span>
        <button class="btn sec" onClick={() => borde('fin', tk.en + tk.dur - 0.1)}>−0,1</button>
        <button class="btn sec" onClick={() => borde('fin', tk.en + tk.dur + 0.1)}>+0,1</button>
      </div>

      <h4>↔️ Mover (antes o después en el vídeo)</h4>
      <div class="fila">
        <button class="btn sec" onClick={() => mover(-1)}>⏪ 1 s</button>
        <button class="btn sec" onClick={() => mover(-0.1)}>−0,1</button>
        <button class="btn sec" onClick={() => mover(0.1)}>+0,1</button>
        <button class="btn sec" onClick={() => mover(1)}>1 s ⏩</button>
      </div>
      <button class="btn sec" onClick={() => mover(t - tk.en)}>📍 Que empiece en el cursor ({mmssd(t)})</button>
      <small class="suave">También puedes arrastrar el trozo verde para moverlo, o sus bordes blancos para recortarlo. No se monta encima de otro trozo.</small>
      <button class="btn peligro" onClick={() => { cambiar((q) => { q.tomas = (q.tomas ?? []).filter((y) => y.id !== tk.id); }); elegir(null); }}>🗑 Borrar este trozo</button>
    </div>
  );
}

/** Los subtítulos de una escena: tamaño, sitio o quitarlos (como un texto). */
function EditarSubs({ p, sec, cambiar, cerrar }: { p: Project; sec: SectionId; cambiar: Cambiar; cerrar: () => void }) {
  const e = estiloSubs(p, sec);
  const ra = rangos(p.segments)[sec];
  const mod = (c: EstiloSubs, guardar = true) => cambiar((q) => { q.subsEstilo = { ...q.subsEstilo, [sec]: { ...q.subsEstilo?.[sec], tam: undefined, ...c } }; }, guardar);
  const dy = e.pos?.[1] ?? 0;
  return (
    <div class="herramientas">
      <div class="fila">
        <b class="crece">💬 Subtítulos · {nombreSec(sec)}</b>
        <button class="mini" onClick={cerrar}>✕</button>
      </div>
      <small class="suave">Arrastra los subtítulos en el vídeo de arriba para ponerlos donde quieras. Solo cambia esta escena.</small>
      <label class="campo"><span>Tamaño: {Math.round(e.escala * 100)} %</span>
        <input type="range" min={0.6} max={1.8} step={0.05} value={e.escala} onInput={(ev) => mod({ escala: +(ev.target as HTMLInputElement).value }, false)} onChange={() => cambiar(() => {}, true)} /></label>
      <div class="chips">
        {([['arriba', '⬆ Arriba'], ['centro', '⏺ En medio'], ['abajo', '⬇ Abajo']] as const).map(([k, l]) => {
          const y = Y_SUBS[k] - SUBS0.y;
          return <button class={e.pos && Math.abs(dy - y) < 40 ? 'chip on' : 'chip'} onClick={() => mod({ pos: [e.pos?.[0] ?? 0, y] })}>{l}</button>;
        })}
      </div>
      <div class="fila">
        <button class="btn sec" onClick={() => cambiar((q) => { const c = { ...q.subsEstilo?.[sec], tam: undefined }; q.subsEstilo = Object.fromEntries(SECCIONES.map((s) => [s.id, { ...c }])); })}>Igual en todas las escenas</button>
        {(e.pos || e.escala !== 1) && <button class="btn sec" onClick={() => mod({ pos: undefined, escala: undefined })}>↺ A su sitio</button>}
      </div>
      <button class={e.no ? 'btn sec' : 'btn peligro'} onClick={() => mod({ no: !e.no })}>{e.no ? '👁 Volver a poner subtítulos aquí' : '🚫 Sin subtítulos en esta escena'}</button>
      {ra && <>
        <h4>✏️ Lo que dicen en esta escena</h4>
        <TextoSubs p={p} cambiar={cambiar} desde={ra[0] - 0.01} hasta={ra[1]} />
      </>}
    </div>
  );
}

/**
 * Todos los subtítulos en un texto para corregir lo que quieras de una vez (frases enteras, varias palabras…).
 * Al guardar, cada palabra se queda en su momento del vídeo; lo que añades va en el hueco de lo que quitas.
 */
function TextoSubs({ p, cambiar, desde = 0, hasta = Infinity }: { p: Project; cambiar: Cambiar; desde?: number; hasta?: number }) {
  const actual = useMemo(() => textoSubs(p, desde, hasta), [p, desde, hasta]);
  const [escrito, setEscrito] = useState<string | null>(null);
  const txt = escrito ?? actual;
  const cambiado = escrito !== null && escrito !== actual;
  return (
    <div class="texto-subs">
      <textarea rows={Math.min(16, Math.max(3, txt.split('\n').length + 1))} value={txt} placeholder="Aquí no hay subtítulos"
        onInput={(e) => setEscrito((e.target as HTMLTextAreaElement).value)} />
      {cambiado
        ? <div class="fila">
            <button class="btn" onClick={async () => { const x = escrito!; await cambiar((q) => cambiarTexto(q, x, desde, hasta)); setEscrito(null); }}>💾 Guardar el texto</button>
            <button class="btn sec" onClick={() => setEscrito(null)}>Deshacer</button>
          </div>
        : <small class="suave">Escribe encima lo que quieras cambiar (palabras sueltas o frases enteras) y dale a Guardar. Cada línea es una frase; las palabras se quedan en su momento del vídeo.</small>}
    </div>
  );
}

/** Lo que pone TikTok o Instagram encima del vídeo (botones, tu nombre, el texto): para ver qué se tapa. */
function UiRed({ red, p }: { red: 'tiktok' | 'instagram'; p: Project }) {
  const txt = (p.textos?.[red] ?? textoPublicacion(p.info, red, diaDe(p))).replace(/\s+/g, ' ').trim();
  if (red === 'tiktok') return (
    <div class="ui-red tiktok">
      <i class="sombra" />
      <div class="arriba"><span>Siguiendo</span><b>Para ti</b></div>
      <div class="lado">
        <span class="avatar" />
        <span>♥<small>12,3 mil</small></span>
        <span>💬<small>248</small></span>
        <span>🔖<small>1024</small></span>
        <span>↪<small>Compartir</small></span>
      </div>
      <div class="abajo"><b>@tu_usuario</b><p>{txt}</p><small>♫ sonido original</small></div>
    </div>
  );
  return (
    <div class="ui-red instagram">
      <i class="sombra" />
      <div class="arriba"><b>Reels</b><span>📷</span></div>
      <div class="lado">
        <span>♡<small>12,3 mil</small></span>
        <span>💬<small>248</small></span>
        <span>➤<small>310</small></span>
        <span>⋯</span>
      </div>
      <div class="abajo"><div class="quien"><span class="avatar" /><b>tu_usuario</b><span class="seguir">Seguir</span></div><p>{txt}</p><small>♫ Audio original</small></div>
    </div>
  );
}


/** En el iPhone sin Groq: por qué conviene conectarlo y cómo. */
function SinNube({ cambio }: { cambio: () => void }) {
  return (
    <div class="sin-nube">
      <b>✍️ Para que los subtítulos salgan bien en el iPhone</b>
      <p class="suave">El iPhone no tiene memoria para escuchar tu voz dentro de la app (por eso se cierra). Conecta Groq, gratis: escucha tu voz con el transcriptor grande, en 10 segundos y sin que se cierre nada. Se hace una vez y tarda 2 minutos.</p>
      <ConfigGroq cambio={cambio} />
    </div>
  );
}

/** Conectar Groq: la clave se pega aquí y se queda solo en este móvil. */
function ConfigGroq({ cambio }: { cambio?: () => void }) {
  const [k, setK] = useState('');
  const [hay, setHay] = useState(hayNube());
  const [msg, setMsg] = useState('');
  const [probando, setProbando] = useState(false);
  async function conectar() {
    setProbando(true); setMsg('Comprobando la clave…');
    try {
      if (!(await probarClave(k))) { setMsg('Esa clave no vale. Cópiala otra vez entera (empieza por gsk_).'); return; }
      guardarClaveGroq(k); setHay(true); setK(''); setMsg('✅ Conectado. Ya puedes generar los subtítulos.'); cambio?.();
    } catch { setMsg('No hay conexión a internet. Conéctate y prueba otra vez.'); } finally { setProbando(false); }
  }
  if (hay) return (
    <div class="groq">
      <p>✅ Groq conectado: los subtítulos se sacan con el transcriptor grande, sin que el móvil se quede sin memoria.</p>
      {msg && <p class="estado">{msg}</p>}
      <button class="btn sec" onClick={() => { if (!confirm('¿Desconecto Groq? Los subtítulos se volverán a hacer dentro del móvil.')) return; guardarClaveGroq(''); setHay(false); setMsg(''); cambio?.(); }}>Desconectar</button>
      <small class="suave">Clave guardada en este móvil: {claveGroq().slice(0, 8)}…</small>
    </div>
  );
  return (
    <div class="groq">
      <ol class="pasos">
        <li>Abre <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">console.groq.com/keys</a> y crea una cuenta gratis (con tu cuenta de Google o con tu email).</li>
        <li>Toca <b>Create API Key</b>, ponle de nombre «heymatchamy» y copia la clave (empieza por <b>gsk_</b>).</li>
        <li>Vuelve aquí, pégala y toca <b>Conectar</b>.</li>
      </ol>
      <input type="password" autocomplete="off" placeholder="Pega aquí tu clave (gsk_…)" value={k} onInput={(e) => setK((e.target as HTMLInputElement).value)} />
      <button class="btn" disabled={!k.trim() || probando} onClick={conectar}>{probando ? 'Comprobando…' : '🔗 Conectar'}</button>
      {msg && <p class="estado">{msg}</p>}
      <small class="suave">Solo se envía el sonido de tu voz para sacar el texto; tus vídeos se quedan en el móvil. Para lo que usas, es gratis.</small>
    </div>
  );
}

/** Subtítulos de un vídeo ya editado: salen de su propio audio. */
function PanelSubsEditado({ p, t, cambiar, blobs, player }: { p: Project; t: number; cambiar: Cambiar; blobs: Map<string, Blob>; player: { current: Player | null } }) {
  const [estado, setEstado] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [nube, setNube] = useState(hayNube());
  async function rehacer() {
    if (p.palabras.length && !confirm('Vuelvo a escuchar tu vídeo y pongo los subtítulos de nuevo (se pierde lo que hayas corregido). ¿Sigo?')) return;
    // en el iPhone, con la app recién abierta (con el vídeo cargado se queda sin memoria y se cierra)
    if (modoLimpio()) { player.current?.pause(); pedirSubsLimpio(p.id, { tab: 'voz', t }); return; }
    const b = blobs.get(p.clips[0]?.id ?? '');
    if (!b) { setEstado('No encuentro el vídeo.'); return; }
    setOcupado(true); setEstado('Sacando el sonido de tu vídeo…');
    player.current?.dormir();
    try {
      const mono = await sonidoDe(b);
      if (!mono) { setEstado('Tu vídeo no tiene sonido.'); return; }
      const ws = await transcribir(mono, setEstado);
      await cambiar((q) => { q.palabras = corregirSubs(recortarSubs(ws, q.segments), nombresDe(q)); });
      setEstado(ws.length ? '✅ Subtítulos puestos. Repasa el texto de abajo por si hay que corregir algo.' : 'No he oído palabras en tu vídeo.');
    } catch (e) { setEstado('No he podido poner los subtítulos. ' + explicar(e)); } finally { setOcupado(false); }
  }
  return (
    <div>
      <p class="suave">Los subtítulos salen de tu voz del propio vídeo (sin tocar tu intro ni la parte final en blanco y negro).</p>
      <div class="chips"><button class={p.subsOn ? 'chip on' : 'chip'} onClick={() => cambiar((q) => { q.subsOn = !q.subsOn; })}>Subtítulos {p.subsOn ? 'sí' : 'no'}</button></div>
      {estado && <p class="estado">{estado}</p>}
      {esIOS && !nube && !ocupado && <div class="tarjeta generar"><SinNube cambio={() => setNube(hayNube())} /></div>}
      {!ocupado && <>
        <h4>✏️ Todos los subtítulos</h4>
        <TextoSubs p={p} cambiar={cambiar} />
        <button class={esIOS && !nube ? 'btn sec' : 'btn'} onClick={() => rehacer()}>{esIOS && !nube ? 'Intentarlo sin Groq (puede cerrarse)' : p.palabras.length ? '↺ Volver a escuchar el vídeo' : '🔤 Poner los subtítulos'}</button>
      </>}
    </div>
  );
}

/**
 * El guion entero en un solo texto, para leerlo de corrido y editarlo.
 * Cada párrafo (separado por una línea en blanco) es una parte del vídeo, en orden:
 * así, al grabar, cada parte del vídeo se ajusta a cuando la dices.
 */

// ------------------------------------------------------------------ Música
function PanelMusica({ p, cambiar, propia }: { p: Project; cambiar: (fn: (q: Project) => void) => void; propia: { current: AudioBuffer | null } }) {
  const m = p.musica ?? MUSICA0;
  const set = (fn: (m: NonNullable<Project['musica']>) => void) => cambiar((q) => { q.musica = { ...(q.musica ?? MUSICA0) }; fn(q.musica); });
  return (
    <div>
      {p.modo !== 'editado' && (() => {
        // el sonido de fondo de los clips (la música y el ruido de la cafetería), en todos a la vez
        const de = (s: Segment) => s.section !== 'gancho' && s.section !== 'tomas' && s.section !== 'preparacion';
        const vols = [...new Set(p.segments.filter(de).map((s) => Math.round(s.clipVol * 100)))];
        return <>
          <h4>🔊 Sonido de la cafetería (en todos los clips)</h4>
          <div class="chips">{[0, 0.05, 0.1, 0.15].map((v) => <button class={vols.length === 1 && vols[0] === Math.round(v * 100) ? 'chip on' : 'chip'}
            onClick={() => cambiar((q) => { for (const s of q.segments) if (de(s)) s.clipVol = v; })}>{v ? `${Math.round(v * 100)} %` : '🔇 Nada'}</button>)}</div>
          <small class="suave">La preparación del matcha no cambia (el batidor se oye un poco más). Para los vídeos nuevos, elígelo en Ajustes.</small>
          <h4>🎵 Música de la app</h4>
        </>;
      })()}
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

function PanelPublicar({ p, blobs, voz, propia, partes, tomas, cambiar }: { p: Project; blobs: Map<string, Blob>; voz: AudioBuffer | null; propia: AudioBuffer | null; partes: Map<string, AudioBuffer>; tomas: Map<string, AudioBuffer>; cambiar: (fn: (q: Project) => void) => void }) {
  const [f, setF] = useState(-1);
  const [msg, setMsg] = useState('');
  const [video, setVideo] = useState<Blob | null>(null);
  const [red, setRed] = useState<Red>('tiktok');
  const [aviso, setAviso] = useState('');
  const texto = (r: Red) => p.textos?.[r] ?? textoPublicacion(p.info, r, diaDe(p));
  const [borrador, setBorrador] = useState(texto('tiktok'));
  const url = useMemo(() => (video ? URL.createObjectURL(video) : ''), [video]);
  const nombre = `heymatchamy-${(p.info.lugar || 'video').toLowerCase().replace(/\s+/g, '-')}.mp4`;
  const viejo = !!video && (p.editado ?? 0) > (p.finalCreado ?? 0);
  const editado = p.modo === 'editado';
  const [aprendido, setAprendido] = useState<string[] | null>(null);
  /** Lo das por bueno: la app aprende de cómo lo has dejado. */
  function terminar() {
    if (!editado) {
      const base: Project = { ...JSON.parse(JSON.stringify(p)), rotulos: undefined };
      setAprendido(aprenderDe(p, rotulosPorDefecto(base, false), guionPorDefecto(p.info, p.frases, false)));
    } else setAprendido([]);
    cambiar((q) => { q.terminado = Date.now() + 1000; });
  }

  useEffect(() => { cargarArchivo(`${p.id}/final`).then((b) => b && setVideo(b)); }, [p.id]);
  useEffect(() => { setBorrador(texto(red)); }, [red]);

  async function crear() {
    setF(0); setMsg('Preparando el sonido…');
    await pantallaEncendida(true);
    try {
      const mez = await mezclar(p, blobs, voz, propia, partes, tomas);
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

  return (
    <div>
      {!video && f < 0 && <>
        <p class="suave">{editado ? 'Crea el MP4 final: tu vídeo tal cual, con las pegatinas y los subtítulos. 1080×1920, sin marcas de agua.' : 'Crea el MP4 final: 1080×1920, sin marcas de agua, con tu intro, tu voz, subtítulos y música. Listo para TikTok e Instagram.'}</p>
        {!editado && !hayVoz(p) && <p class="suave">Sin voz grabada: sale con música y el guion en subtítulos.</p>}
        {!editado && p.subsOn && (p.tomas ?? []).some((x) => !x.dicho) && <p class="aviso">Parte de tu voz no tiene subtítulos todavía: ve a 🎙 Voz y dale a «🔤 Generar subtítulos».</p>}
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
      <Portada p={p} blobs={blobs} cambiar={cambiar} />
      <div class="tarjeta terminar">
        {p.terminado && (p.editado ?? 0) <= p.terminado
          ? <p>✅ Vídeo terminado.{aprendido?.length ? ` He aprendido ${aprendido.join(', ')}.` : editado ? '' : ' Lo que hiciste en él ya se usa en los siguientes.'}</p>
          : <>
            <p class="suave">{editado ? 'Márcalo como terminado cuando lo publiques.' : 'Cuando esté como te gusta, dalo por terminado: la app aprende de cómo lo has dejado (dónde pones los textos, lo que quitas, tu música, cómo cambias el guion y lo que dices) para que el siguiente salga más a tu gusto.'}</p>
            <button class="btn" onClick={terminar}>{p.terminado ? '✅ Volver a darlo por terminado (con tus cambios)' : '✅ Dar el vídeo por terminado'}</button>
          </>}
      </div>
      <h4>Texto de la publicación</h4>
      <div class="chips">{(['tiktok', 'instagram'] as Red[]).map((r) => <button class={red === r ? 'chip on' : 'chip'} onClick={() => setRed(r)}>{r === 'tiktok' ? 'TikTok' : 'Instagram'}</button>)}</div>
      <textarea rows={9} value={borrador} onInput={(e) => setBorrador((e.target as HTMLTextAreaElement).value)}
        onBlur={() => { if (borrador !== texto(red)) cambiar((q) => { q.textos = { ...q.textos, [red]: borrador }; }); }} />
      <div class="fila">
        <button class="btn sec" onClick={() => { copiarYa(borrador); alert('Copiado'); }}>📋 Copiar</button>
        {p.textos?.[red] && <button class="btn sec" onClick={() => cambiar((q) => { q.textos = { ...q.textos, [red]: undefined }; setTimeout(() => setBorrador(textoPublicacion(q.info, red, diaDe(q)))); })}>↺ Texto automático</button>}
      </div>
      <p class="suave">Consejo: publica a la misma hora cada día (a la hora de comer o por la noche suele funcionar) y responde a los primeros comentarios: eso empuja el vídeo.</p>
    </div>
  );
}

// ------------------------------------------------------------------ Portada
/** Fotos que pueden servir de portada: tu matcha de la intro, tú bebiendo, tu opinión, el matcha removiendo… */
function candidatasPortada(p: Project) {
  const orden: SectionId[] = ['sorbo', 'gancho', 'veredicto', 'ficha', 'lugar', 'comida'];
  const out: { clipId: string; t: number; sujeto?: [number, number] }[] = [];
  for (const sec of orden) for (const s of p.segments.filter((x) => x.section === sec)) {
    if (out.some((o) => o.clipId === s.clipId)) continue;
    out.push({ clipId: s.clipId, t: +(s.start + s.dur * s.speed * 0.5).toFixed(2), sujeto: s.sujeto });
  }
  return out.slice(0, 8);
}

/** Un fotograma de un vídeo (se libera solo cuando ya no hace falta). */
async function fotograma(blob: Blob, t: number) {
  const v = document.createElement('video');
  const u = URL.createObjectURL(blob);
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
  await new Promise<void>((ok, ko) => { v.onloadeddata = () => ok(); v.onerror = () => ko(new Error('vídeo')); });
  await new Promise<void>((ok) => { v.onseeked = () => ok(); v.currentTime = Math.min(t, Math.max(0, v.duration - 0.05)); setTimeout(ok, 2000); });
  return { v, liberar: () => { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); } };
}

function Portada({ p, blobs, cambiar }: { p: Project; blobs: Map<string, Blob>; cambiar: Cambiar }) {
  const cands = useMemo(() => candidatasPortada(p), [p.segments]);
  const sel = p.portada ?? cands[0];
  const titulo = p.portada?.titulo ?? p.info.lugar;
  const cv = useRef<HTMLCanvasElement>(null);
  const [msg, setMsg] = useState('');
  const sujeto = cands.find((c) => c.clipId === sel?.clipId)?.sujeto;

  async function pintar(ctx: CanvasRenderingContext2D) {
    const b = sel && blobs.get(sel.clipId);
    if (!b) return;
    const f = await fotograma(b, desdeDe(p.clips.find((c) => c.id === sel.clipId)) + sel.t);
    try { dibujarPortada(ctx, f.v, f.v.videoWidth, f.v.videoHeight, p, titulo, sujeto); } finally { f.liberar(); }
  }
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
    pintar(ctx).catch(() => {});
  }, [sel?.clipId, sel?.t, titulo, p.info.lugar, p.info.zona, p.info.precio, p.info.nota, p.info.dia]);

  const elegir = (c: { clipId: string; t: number }) => cambiar((q) => { q.portada = { ...q.portada, clipId: c.clipId, t: c.t }; });
  async function guardar() {
    setMsg('Creando la portada…');
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    await pintar(c.getContext('2d')!);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
    if (!b) { setMsg('No se pudo crear'); return; }
    const nombre = `portada-dia-${diaDe(p)}-${(p.info.lugar || 'matcha').toLowerCase().replace(/\s+/g, '-')}.jpg`;
    const file = new File([b], nombre, { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
    else descargar(b, nombre);
    setMsg('✅ Portada lista. En Instagram: al publicar el reel → «Editar portada» → «Añadir desde el carrete».');
  }
  if (!sel) return null;
  return (
    <div class="tarjeta portada">
      <h4>🖼 Portada</h4>
      <div class="portada-fila">
        <canvas ref={cv} width={270} height={480} />
        <div class="crece">
          <small class="suave">Toca una foto:</small>
          <div class="galeria peque">{cands.map((c) => {
            const clip = p.clips.find((x) => x.id === c.clipId);
            return <img src={clip?.thumb} class={sel.clipId === c.clipId ? 'on' : ''} onClick={() => elegir(c)} />;
          })}</div>
          <Campo l="Título" v={titulo} on={(v) => cambiar((q) => { q.portada = { ...(q.portada ?? sel), titulo: v }; })} />
        </div>
      </div>
      <button class="btn sec" onClick={guardar}>💾 Guardar portada en Fotos</button>
      <label class="check"><input type="checkbox" checked={!!p.portada?.enVideo} onChange={(e) => cambiar((q) => { q.portada = { ...(q.portada ?? sel), enVideo: (e.target as HTMLInputElement).checked }; })} />
        Ponerla también al final del vídeo (un instante), para poder elegirla de portada en TikTok</label>
      {msg && <p class="estado">{msg}</p>}
    </div>
  );
}

function descargar(b: Blob, nombre: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
