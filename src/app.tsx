import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Cat, Info, Project, Segment, SectionId, TomaVoz } from './types';
import { SECCIONES } from './types';
import { guardarProyecto, cargarProyecto, listarProyectos, borrarProyecto, guardarArchivo, cargarArchivo, actualizarProyecto, borrarArchivo } from './lib/db';
import { anadirVideos, arrancar, esperarFin, pantallaEncendida, recuperar, suscribir, type Estado } from './lib/trabajo';
import { ajustes, guardarAjustes, type Ajustes } from './lib/ajustes';
import { ESTILOS } from './lib/musica';
import { montar, candidatasTomas, segTomas, uid, rangos, duracionTotal, mejoresVentanas, PLANTILLA_V } from './lib/autoedit';
import { guionPorDefecto, textoPublicacion, ORDEN_VOZ, type Red } from './lib/guion';
import { aplicarVoz, ajustarAlGuion, corregirPalabra, hayVoz, migrarVoz, palabrasVoz, ponerToma, vozGuion } from './lib/voz';
import { volverAlPrincipio, restaurarParte } from './lib/restaurar';
import { borrarVoz, comprobarClave, configVoz, crearVoz, guardarConfigVoz, hablar, textoGuion, TEXTO_MUESTRA, vozLista, type ConfigVoz } from './lib/eleven';
import { aprenderDe, dichoAntes, frasesTuyas, olvidar, prefMusica, prefSubs, resumenAprendido } from './lib/aprender';
import { corregirSubs, prepararEditado, recortarSubs } from './lib/editado';
import { escucharNota } from './lib/nota';
import { bandera, ciudadDe, conMoneda, diaDe, notaNum } from './lib/serie';
import { extraerIntro, hayIntro, quitarIntro, cargarIntro } from './lib/intro';
import { Player } from './lib/player';
import { Pistas, EditarPlano, EditarRotulo, nuevoTexto, conRotulos, quitarVideo, type Cambiar } from './pistas';
import { rotulosDe, normalizar, rotulosPorDefecto } from './lib/rotulos';
import { aplicarSugerencia, sugerir } from './lib/sugerencias';
import { mezclar, decodificar, a16k, MUSICA0 } from './lib/audio';
import { revisarCierre, transcribir } from './lib/ai';
import { abrir, audioMono } from './lib/media';
import { exportar } from './lib/export';
import { W, H, recuadrosDe, CENTRO_ROTULO, dibujarPortada } from './lib/render';

type Pantalla = { k: 'inicio' } | { k: 'nuevo'; id?: string } | { k: 'montando'; id: string } | { k: 'editor'; id: string } | { k: 'ajustes'; vuelta?: string }
  | { k: 'editado' } | { k: 'preparando'; id: string };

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
  const [pant, setPant] = useState<Pantalla>({ k: 'inicio' });
  document.body.dataset.pantalla = pant.k; // para actualizar la app solo desde el inicio
  if (pant.k === 'inicio') return <Inicio abrir={(p) => setPant(p.analizado ? { k: 'editor', id: p.id } : p.modo === 'editado' ? { k: 'preparando', id: p.id } : { k: 'nuevo', id: p.id })}
    nuevo={() => setPant({ k: 'nuevo' })} editado={() => setPant({ k: 'editado' })} ajustes={() => setPant({ k: 'ajustes' })} />;
  if (pant.k === 'editado') return <NuevoEditado volver={() => setPant({ k: 'inicio' })} preparar={(id) => setPant({ k: 'preparando', id })} />;
  if (pant.k === 'preparando') return <PreparandoEditado id={pant.id} listo={() => setPant({ k: 'editor', id: pant.id })} volver={() => setPant({ k: 'inicio' })} />;
  if (pant.k === 'ajustes') { const v = pant.vuelta; return <PantAjustes volver={() => setPant(v ? { k: 'editor', id: v } : { k: 'inicio' })} />; }
  if (pant.k === 'nuevo') return <Nuevo id={pant.id} volver={() => setPant({ k: 'inicio' })} montar={(id) => setPant({ k: 'montando', id })} />;
  if (pant.k === 'montando') return <Montando id={pant.id} listo={() => setPant({ k: 'editor', id: pant.id })} volver={() => setPant({ k: 'nuevo', id: pant.id })} />;
  return <Editor id={pant.id} salir={() => setPant({ k: 'inicio' })} irAjustes={() => setPant({ k: 'ajustes', vuelta: pant.id })} />;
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
      {!intro && <div class="tarjeta aviso-intro" onClick={irAjustes}>
        <b>🎙 Falta un paso (solo una vez)</b>
        <p>Sube tu vídeo del Día 1 en Ajustes: copio de ahí tu voz diciendo «21 días probando matchas» con la máquina de escribir, y así todos los vídeos empiezan igual.</p>
        <span class="enlace">Ir a Ajustes ›</span>
      </div>}
      <button class="btn grande" onClick={nuevo}>＋ Nuevo vídeo</button>
      <button class="btn sec" onClick={editado}>📼 Ya tengo el vídeo editado <small class="suave">(solo pegatinas, subtítulos y portada)</small></button>
      <ol class="pasos-inicio"><li>Sube los vídeos de la cafetería</li><li>Toca lo que pediste y qué te pareció (o cuéntamelo en una nota de voz)</li><li>Ya sale terminado: si quieres, graba tu voz (entera o por partes)</li><li>Descarga el vídeo y la portada, y dalo por terminado</li></ol>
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

// ====================================================================== AJUSTES
function PantAjustes({ volver }: { volver: () => void }) {
  const [a, setA] = useState<Ajustes>(ajustes());
  const set = (k: keyof Ajustes, v: string) => { const n = { ...a, [k]: v }; setA(n); guardarAjustes(n); };
  const [intro, setIntro] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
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
      <VozIA />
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

/** Tu voz con IA (ElevenLabs): la clave y tu muestra de voz, una sola vez. */
function VozIA() {
  const [c, setC] = useState<ConfigVoz>(configVoz());
  const [msg, setMsg] = useState('');
  const [plan, setPlan] = useState('');
  const [grab, setGrab] = useState(false);
  const [seg, setSeg] = useState(0);
  const [muestra, setMuestra] = useState<{ b: Blob; dur: number; url: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const guardar = (n: ConfigVoz) => { setC(n); guardarConfigVoz(n); };
  async function comprobar() {
    setPlan('Comprobando…');
    try {
      const r = await comprobarClave();
      setPlan(r ? `✅ La clave vale. Plan ${r.plan || '—'}: has usado ${r.usados.toLocaleString('es')} de ${r.limite.toLocaleString('es')} caracteres este mes.` : '✅ La clave vale.');
    } catch (e) { setPlan('⚠️ ' + (e as Error).message); }
  }
  async function grabar() {
    if (grab) { rec.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
      const tipo = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
      const m = new MediaRecorder(stream, { mimeType: tipo });
      const trozos: Blob[] = [];
      const t0 = performance.now();
      const iv = window.setInterval(() => setSeg((performance.now() - t0) / 1000), 250);
      m.ondataavailable = (e) => trozos.push(e.data);
      m.onstop = async () => {
        clearInterval(iv); stream.getTracks().forEach((x) => x.stop()); setGrab(false);
        const b = new Blob(trozos, { type: tipo });
        const dur = (await decodificar(b).catch(() => null))?.duration ?? 0;
        if (muestra) URL.revokeObjectURL(muestra.url);
        setMuestra({ b, dur, url: URL.createObjectURL(b) });
      };
      rec.current = m; m.start(); setGrab(true); setSeg(0); setMsg('');
    } catch (e) { setMsg('No puedo usar el micrófono: ' + (e as Error).message); }
  }
  async function crear() {
    if (!muestra) return;
    setOcupado(true); setMsg('Creando tu voz en ElevenLabs…');
    try {
      if (c.voz) await borrarVoz(c.voz).catch(() => {});
      const voz = await crearVoz(muestra.b);
      guardar({ ...c, voz });
      setMsg('✅ ¡Tu voz está lista! Dale a «Probar» para oírla. En cada vídeo: Voz › ✨ Crear voz.');
      setMuestra(null);
    } catch (e) { setMsg('No he podido crear tu voz: ' + (e as Error).message); }
    setOcupado(false);
  }
  async function probar() {
    setOcupado(true); setMsg('Preparando una prueba…');
    try {
      const { audio } = await hablar('Hoy hemos venido a probar un matcha que me han recomendado muchísimo. ¿Os cuento qué tal estaba?');
      const a = new Audio(URL.createObjectURL(audio));
      await a.play();
      setMsg('🔊 Así suena tu voz.');
    } catch (e) { setMsg('No he podido probarla: ' + (e as Error).message); }
    setOcupado(false);
  }
  return (
    <div class="tarjeta voz-ia">
      <h3>🗣 Tu voz con IA (ElevenLabs)</h3>
      <p class="suave">Para que la app lea el guion de cada vídeo con tu voz, sin grabar. Se hace una vez:</p>
      <ol class="pasos-voz">
        <li>Crea una cuenta en <a href="https://elevenlabs.io" target="_blank" rel="noopener">elevenlabs.io</a> y elige el plan <b>Starter</b> (el gratis no copia voces).</li>
        <li>Allí: <b>Developers › API Keys › Create key</b> (con todos los permisos) y cópiala.</li>
        <li>Pégala aquí abajo.</li>
        <li>Graba un minuto leyendo el texto, con tu tono de los vídeos.</li>
      </ol>
      <label class="campo"><span>Tu clave de ElevenLabs</span>
        <input type="password" autocomplete="off" value={c.clave ?? ''} placeholder="sk_…" onInput={(e) => { guardar({ ...c, clave: (e.target as HTMLInputElement).value.trim() }); setPlan(''); }} /></label>
      <small class="suave">Se guarda solo en este móvil. Tu voz y el guion solo van a ElevenLabs.</small>
      {c.clave && <button class="btn sec" onClick={comprobar}>Comprobar la clave</button>}
      {plan && <p class="estado">{plan}</p>}
      {c.clave && <>
        <h4>{c.voz ? '✅ Tu voz está creada' : '🎙 Tu muestra de voz'}</h4>
        {c.voz && <div class="fila">
          <button class="btn sec" disabled={ocupado} onClick={probar}>▶ Probar</button>
          <button class="btn sec" disabled={ocupado} onClick={async () => { if (!confirm('¿Borro tu voz de ElevenLabs?')) return; setOcupado(true); try { await borrarVoz(c.voz!); guardar({ ...c, voz: undefined }); setMsg('Borrada.'); } catch (e) { setMsg((e as Error).message); } setOcupado(false); }}>🗑 Borrar mi voz</button>
        </div>}
        {(!c.voz || muestra || grab) ? <>
          <p class="suave">Lee esto en voz alta, tranquila y con tu tono de siempre, en un sitio sin ruido (mínimo 30 segundos; mejor un minuto):</p>
          <blockquote class="muestra">{TEXTO_MUESTRA}</blockquote>
        </> : <small class="suave">¿No se parece? Graba otra muestra (más larga y sin ruido) y la cambio:</small>}
        <button class={grab ? 'btn grande rec' : 'btn sec'} disabled={ocupado} onClick={grabar}>{grab ? `■ Parar (${Math.floor(seg)} s)` : muestra ? '🎙 Grabar otra vez' : c.voz ? '🎙 Grabar otra muestra' : '🎙 Grabar mi muestra'}</button>
        {muestra && !grab && <>
          <audio controls src={muestra.url} />
          {muestra.dur < 30 ? <p class="aviso">Es muy corta ({Math.round(muestra.dur)} s): lee el texto entero (mínimo 30 s).</p>
            : <button class="btn grande" disabled={ocupado} onClick={crear}>✨ {c.voz ? 'Cambiar mi voz' : 'Crear mi voz'} con esta grabación</button>}
        </>}
      </>}
      {msg && <p class="estado">{msg}</p>}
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
  const [recorte, setRecorte] = useState<{ blob: Blob; clipId: string; inicial?: { start: number; dur: number } } | null>(null);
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
          <small class="suave">{trabajando ? (est?.msg || 'Preparando…') : `✅ ${analizados.length} vídeos listos`}{p?.fallidos?.length ? ` · ${p.fallidos.length} no se pudieron leer (vuelve a añadirlos)` : ''}</small>
          {analizados.length > 0 && <div class="galeria peque">{analizados.map((c) => <img src={c.thumb} title={c.name} />)}</div>}
        </div>
      )}

      <p class="suave pista-nota">💡 ¿Sin ganas de rellenar lo de abajo? Déjalo y, cuando esté montado, en «🎙 Voz» → «Cuéntamelo» me lo dices en una nota de voz y lo relleno yo.</p>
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
      {recorte && pid && <Recortador blob={recorte.blob} inicial={recorte.inicial} cancelar={() => setRecorte(null)}
        listo={(start, dur) => { const g = { clipId: recorte.clipId, start, dur }; setRecorte(null); actualizarProyecto(pid, (q) => { q.graciosa = g; }).then((q) => q && setP(q)); }} />}
    </div>
  );
}

function Campo({ l, v, on, ph, auto }: { l: string; v: string; on: (v: string) => void; ph?: string; auto?: boolean }) {
  return <label class="campo"><span>{l} {auto && <span class="auto">✨ de tus vídeos</span>}</span><input value={v} placeholder={ph} onInput={(e) => on((e.target as HTMLInputElement).value)} /></label>;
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

const nombresDe = (q: Project) => [q.info.lugar, q.info.bebida, q.info.comida ?? ''];

function PreparandoEditado({ id, listo, volver }: { id: string; listo: () => void; volver: () => void }) {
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
        const r = await prepararEditado(pend.id, pend.name, blob, (m, x) => { if (!vivo) return; setMsg(m); if (x !== undefined) setF(x); });
        await actualizarProyecto(id, (q) => {
          q.clips = [r.clip]; q.segments = r.segments; q.palabras = corregirSubs(r.palabras, nombresDe(q)); q.pendientes = [];
          q.rotulos = undefined; q.rotulosEditados = false; q.analizado = true; q.plantilla = PLANTILLA_V;
        });
        if (vivo) listo();
      } catch (e) {
        setFallo('No he podido prepararlo: ' + (e as Error).message);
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

function Editor({ id, salir, irAjustes }: { id: string; salir: () => void; irAjustes: () => void }) {
  const [p, setP] = useState<Project | null>(null);
  const [blobs, setBlobs] = useState<Map<string, Blob>>(new Map());
  const [tab, setTab] = useState<Tab>('planos');
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [selR, setSelR] = useState<string | null>(null);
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
      for (const c of pr.clips) { const b = await cargarArchivo(`${pr.id}/${c.id}`); if (b) m.set(c.id, b); }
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
    if (verPend.current !== null) { pl.current.seek(verPend.current); verPend.current = null; }
  }, [p, blobs]);
  /** Lleva el vídeo a ese instante en cuanto el reproductor tenga el último cambio (al recortar un clip). */
  const verPend = useRef<number | null>(null);
  const verEn = (x: number) => { verPend.current = x; pl.current?.seek(x); };

  useEffect(() => { if (pl.current) { pl.current.zona = zona; pl.current.dibujar(); } }, [zona]);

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

  useEffect(() => { if (pl.current) { pl.current.marcado = selR; if (!playing) pl.current.dibujar(); } }, [selR, p]);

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
    if (hit) { e.preventDefault(); if (playing) { x.pause(); setPlaying(false); } setSel(null); setSelR(hit); }
    const base = r0?.pos ?? [0, 0];
    const cy = r0 ? CENTRO_ROTULO[r0.tipo] : 0;
    const mover = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) movido = true;
      if (!hit || !movido) return;
      const dx = (ev.clientX - x0) * W / rc.width, dy = (ev.clientY - y0) * H / rc.height;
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

  function irA(k: Tab) { pl.current?.pause(); setPlaying(false); setSel(null); setSelR(null); setTab(k); }

  if (!p) return <div class="pant centro"><p>Cargando…</p></div>;
  const total = duracionTotal(p.segments);
  const segSel = p.segments.find((s) => s.id === sel) ?? null;
  const rotSel = rotulosDe(p).find((r) => r.id === selR) ?? null;
  const editado = p.modo === 'editado';

  return (
    <div class="editor">
      <div class="top">
        <button class="volver" onClick={() => { pl.current?.pause(); salir(); }}>‹</button>
        <b>{p.info.lugar || 'Vídeo'}</b>
        <span class="suave">{total.toFixed(1)} s</span>
      </div>
      <div class="visor">
        <canvas ref={cv} onPointerDown={tocarVideo} style={{ height: altoVisor + 'px' }} />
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
      </div>
      <Pistas p={p} t={t} playing={playing} sel={sel} selR={selR} cambiar={cambiar}
        onSel={setSel} onSelR={setSelR} seek={(x) => pl.current?.seek(x)} />
      <nav class="tabs">
        {(['planos', 'voz', 'publicar', 'textos', 'musica'] as Tab[]).map((k) => <button class={tab === k && !segSel && !rotSel ? 'on' : ''} onClick={() => irA(k)}>{{ planos: '🎬 Vídeo', voz: editado ? '💬 Subtítulos' : hayVoz(p) ? '🎙 Voz ✓' : '🎙 Voz', publicar: p.terminado ? '✅ Terminado' : p.finalCreado ? '🚀 Listo ✓' : '🚀 Descargar', textos: '✏️ Textos', musica: '🎵 Música' }[k]}</button>)}
      </nav>
      <div class="panel">
        {segSel && <EditarPlano p={p} seg={segSel} t={t} cambiar={cambiar} cerrar={() => setSel(null)} blob={blobs.get(segSel.clipId)} verEn={verEn} />}
        {!segSel && rotSel && <EditarRotulo p={p} r={rotSel} t={t} cambiar={cambiar} cerrar={() => setSelR(null)} />}
        {!segSel && !rotSel && tab === 'planos' && (
          editado
            ? <button class="siguiente" onClick={() => irA('publicar')}>✅ Tu vídeo tal cual, con las pegatinas y {p.palabras.length ? 'los subtítulos' : 'sin subtítulos (no oí voz)'}. Míralo con ▶ y, si te gusta, <b>siguiente: descargar →</b></button>
            : hayVoz(p)
              ? <button class="siguiente" onClick={() => irA('publicar')}>✅ Vídeo montado y con tu voz. <b>Siguiente: descargarlo →</b></button>
              : <button class="siguiente" onClick={() => irA('voz')}>✅ Ya está terminado: con música y el guion en subtítulos. Míralo con ▶. Si quieres que se oiga tu voz, <b>siguiente: grábala →</b></button>
        )}
        {!segSel && !rotSel && tab === 'voz' && !editado && hayVoz(p) && palabrasVoz(p).length > 0 && <button class="siguiente" onClick={() => irA('publicar')}>✅ Voz y subtítulos listos. <b>Siguiente: descargar →</b></button>}
        {!segSel && !rotSel && <>
        {tab === 'planos' && <PanelPlanos p={p} cambiar={cambiar} recargar={recargar} setOcupado={setOcupado} anadirTexto={() => { let id = ''; cambiar((q) => { id = nuevoTexto(q, t); }); setTimeout(() => setSelR(id)); }} />}
        {tab === 'textos' && <PanelTextos p={p} cambiar={cambiar} anadirTexto={() => { let id = ''; cambiar((q) => { id = nuevoTexto(q, t); }); setTimeout(() => setSelR(id)); }} />}
        {tab === 'voz' && (editado ? <PanelSubsEditado p={p} cambiar={cambiar} blobs={blobs} player={pl} />
          : <PanelVoz p={p} cambiar={cambiar} vozRef={voz} tomasRef={tomas} player={pl} t={t} verVideo={() => setAltoVisor(altoNormal())} irAjustes={irAjustes} />)}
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
      {recorte && <Recortador blob={recorte.blob} inicial={recorte.inicial} cancelar={() => setRecorte(null)} listo={(start, dur) => {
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
        <h4>Subtítulos de tu voz (toca una palabra para corregirla)</h4>
        <div class="subs">{subs.map((w) => <span onClick={() => { const n = prompt('Corregir palabra (vacío para quitarla)', w.w); if (n !== null) cambiar((q) => { corregirPalabra(q, w, n); }); }}>{w.w} </span>)}</div>
      </>}
    </div>
  );
}

// ------------------------------------------------------------------ Voz
const nombreSec = (s: SectionId) => SECCIONES.find((x) => x.id === s)?.nombre ?? s;

const mmss = (x: number) => `${Math.floor(Math.max(0, x) / 60)}:${String(Math.floor(Math.max(0, x) % 60)).padStart(2, '0')}`;

function PanelVoz({ p, cambiar, vozRef, tomasRef, player, t, verVideo, irAjustes }: {
  p: Project; cambiar: Cambiar; vozRef: { current: AudioBuffer | null }; tomasRef: { current: Map<string, AudioBuffer> };
  player: { current: Player | null }; t: number; verVideo: () => void; irAjustes: () => void;
}) {
  const [grabando, setGrabando] = useState(false);
  const [seg, setSeg] = useState(0);
  const [estado, setEstado] = useState('');
  const [escuchando, setEscuchando] = useState(false);
  const [creando, setCreando] = useState('');
  // si el iPhone cerró la app la última vez mientras escuchaba tu voz: se avisa, se usa el modo ligero y no se reintenta solo
  const [cerro] = useState(() => revisarCierre());
  const rec = useRef<MediaRecorder | null>(null);
  const grabandoRef = useRef(false);
  const pAct = useRef(p); pAct.current = p;
  const cola = useRef<string[]>([]);
  const trabajando = useRef(false);
  const r = rangos(p.segments);
  const secs = ORDEN_VOZ.filter((s) => r[s]);
  const total = duracionTotal(p.segments);
  const inicioVozT = r.gancho?.[1] ?? 0;          // la intro ya lleva tu audio del Día 1
  const limite = r.tomas?.[0] ?? total;            // y la parte graciosa, su propio sonido
  const tomas = p.tomas ?? [];
  const desdeAhora = (x: number) => (x < inicioVozT - 0.01 || x >= limite - 0.5 ? inicioVozT : x);
  const cfg = configVoz();
  const texto = textoGuion(secs.map((s) => p.guion[s] ?? ''));
  const guionCambiado = !!p.voz?.ia && !!p.voz.texto && p.voz.texto !== texto;

  /** Borra las grabaciones que ya no usa ninguna toma. */
  function quitarSobrantes(antes: string[], despues: string[]) {
    for (const a of new Set(antes)) if (!despues.includes(a)) { tomasRef.current.delete(a); borrarArchivo(`${p.id}/${a}`).catch(() => {}); }
  }

  // ---- tu voz con IA leyendo el guion: el vídeo se ajusta a ella
  async function crearVozIA() {
    if (!texto) { setCreando('El guion está vacío: escríbelo abajo o cuéntamelo.'); return; }
    if (tomas.length && !confirm('Se quita lo que has grabado tú, para que tu voz con IA se oiga en todo el vídeo. ¿Sigo?')) return;
    setCreando('Creando tu voz leyendo el guion… (unos segundos)');
    try {
      const { audio, palabras } = await hablar(texto);
      if (!palabras.length) throw new Error('no han llegado los tiempos de las palabras');
      const buf = await decodificar(audio);
      await guardarArchivo(`${p.id}/voz`, audio);
      vozRef.current = buf;
      let antes: string[] = [];
      await cambiar((q) => {
        antes = (q.tomas ?? []).map((x) => x.archivo);
        q.tomas = undefined; q.partes = undefined; q.sinVoz = undefined;
        q.voz = { offset: Math.max(0, palabras[0].a - 0.05), dur: buf.duration, ia: true, texto };
        q.dicho = palabras; q.dichoAprox = false;
        aplicarVoz(q);
      });
      quitarSobrantes(antes, []);
      setCreando('✅ ¡Hecho! Dale al ▶ para oír tu voz leyendo el guion. Si cambias el guion, vuelve a crearla.');
    } catch (e) { setCreando('No he podido crear la voz: ' + (e as Error).message); }
  }

  // ---- lo que grabas tú encima del vídeo, mientras lo ves
  async function grabar() {
    if (grabando) { rec.current?.stop(); return; }
    const pl = player.current;
    if (!pl) return;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }); }
    catch (e) { setEstado('No puedo usar el micrófono: ' + (e as Error).message); return; }
    const tipo = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
    const m = new MediaRecorder(stream, { mimeType: tipo });
    const trozos: Blob[] = [];
    const desde = desdeAhora(pl.t);
    let vigila = 0, t0 = 0;
    m.ondataavailable = (e) => trozos.push(e.data);
    m.onstart = () => {
      // el vídeo arranca a la vez que la grabación, sin sonido, para que cuentes lo que ves
      verVideo();
      pl.pause(); pl.silenciar = true; pl.seek(desde); pl.play();
      t0 = performance.now();
      vigila = window.setInterval(() => {
        setSeg((performance.now() - t0) / 1000);
        // se para sola al acabar el vídeo (o al llegar a la parte graciosa), o si paras el vídeo
        if ((!pl.playing || pl.t >= limite - 0.05) && m.state === 'recording') m.stop();
      }, 100);
    };
    m.onstop = () => {
      clearInterval(vigila);
      const dur = Math.min((performance.now() - t0) / 1000, limite - desde);
      pl.pause(); pl.silenciar = false;
      stream.getTracks().forEach((x) => x.stop());
      grabandoRef.current = false; setGrabando(false);
      pl.seek(Math.min(desde + dur, limite)); // para seguir desde aquí
      guardarToma(new Blob(trozos, { type: tipo }), desde, dur).catch((e) => setEstado('Error: ' + (e as Error).message));
    };
    rec.current = m;
    grabandoRef.current = true; setGrabando(true); setSeg(0); setEstado('');
    m.start();
  }

  async function guardarToma(blob: Blob, en: number, durVideo: number) {
    setEstado('Guardando lo que has grabado…');
    const buf = await decodificar(blob);
    if (buf.duration < 0.4 || durVideo < 0.3) { setEstado('Muy corto: no lo guardo.'); return; }
    const id = uid(), archivo = 'toma-' + id;
    await guardarArchivo(`${p.id}/${archivo}`, blob);
    tomasRef.current.set(archivo, buf);
    const dur = +Math.max(0.3, Math.min(buf.duration, durVideo + 0.2, limite - en)).toFixed(3);
    let antes: string[] = [], despues: string[] = [];
    await cambiar((q) => {
      antes = (q.tomas ?? []).map((x) => x.archivo);
      q.tomas = ponerToma(q.tomas ?? [], { id, archivo, en: +en.toFixed(3), desde: 0, dur });
      despues = q.tomas.map((x) => x.archivo);
    });
    quitarSobrantes(antes, despues);
    setEstado(`✅ Guardado (${mmss(en)} – ${mmss(en + dur)}).${en + dur < limite - 0.5 ? ' Dale otra vez a grabar para seguir desde aquí.' : ''}`);
    encolar(archivo);
  }

  /** Subtítulos de cada grabación, de una en una (y nunca mientras grabas). */
  function encolar(archivo: string) { if (!cola.current.includes(archivo)) cola.current.push(archivo); procesarCola(); }
  async function procesarCola() {
    if (trabajando.current) return;
    trabajando.current = true; setEscuchando(true);
    try {
      while (cola.current.length) {
        if (grabandoRef.current) { await new Promise((ok) => setTimeout(ok, 400)); continue; }
        const archivo = cola.current[0];
        if (!(pAct.current.tomas ?? []).some((x) => x.archivo === archivo)) { cola.current.shift(); continue; }
        let buf = tomasRef.current.get(archivo);
        if (!buf) {
          const b = await cargarArchivo(`${p.id}/${archivo}`);
          buf = b ? await decodificar(b).catch(() => undefined) : undefined;
          if (buf) tomasRef.current.set(archivo, buf);
        }
        if (!buf) { cola.current.shift(); continue; }
        // suelta los vídeos del reproductor para dejar memoria al transcriptor (se recargan solos)
        if (!grabandoRef.current) player.current?.dormir();
        try {
          const dicho = await transcribir(a16k(buf), (msg) => setEstado(msg));
          await cambiar((q) => { for (const x of q.tomas ?? []) if (x.archivo === archivo) { x.dicho = dicho; x.fallo = undefined; } });
          setEstado(dicho.length ? '✅ Subtítulos puestos con lo que has dicho.' : 'No he oído palabras en lo que has grabado.');
        } catch (e) {
          const msg = (e as Error).message;
          await cambiar((q) => { for (const x of q.tomas ?? []) if (x.archivo === archivo) x.fallo = msg; });
          setEstado(`No he podido poner los subtítulos (${msg}). Dale a 🔤 para probar otra vez.`);
        }
        cola.current.shift();
      }
    } finally { trabajando.current = false; setEscuchando(false); }
  }
  // al abrir: las grabaciones que se quedaron sin subtítulos
  useEffect(() => {
    if (cerro) return;
    for (const x of p.tomas ?? []) if (!x.dicho && !x.fallo) encolar(x.archivo);
  }, []);

  async function borrarToma(id: string) {
    let antes: string[] = [], despues: string[] = [];
    await cambiar((q) => { antes = (q.tomas ?? []).map((x) => x.archivo); q.tomas = (q.tomas ?? []).filter((x) => x.id !== id); despues = q.tomas.map((x) => x.archivo); });
    quitarSobrantes(antes, despues);
  }

  if (import.meta.env.DEV) {
    (window as any).__toma = (b: Blob, en: number, dur: number) => guardarToma(b, en, dur);
    (window as any).__crearVozIA = () => crearVozIA();
  }

  const pendientes = tomas.filter((x) => !x.dicho);
  const vista = (x: TomaVoz) => (x.dicho ?? []).filter((w) => w.a >= x.desde - 0.05 && w.a < x.desde + x.dur).slice(0, 9).map((w) => w.w).join(' ');
  return (
    <div>
      <div class="tarjeta voz-ia">
        <b>✨ Tu voz leyendo el guion</b>
        {!vozLista() ? <>
          <p class="suave">La app lee el guion con tu voz, sin que grabes nada. Antes tienes que crear tu voz, solo una vez.</p>
          <button class="btn sec" onClick={irAjustes}>Crear mi voz en Ajustes ›</button>
        </> : <>
          <button class="btn grande" disabled={!!creando && creando.startsWith('Creando') || grabando} onClick={crearVozIA}>{p.voz?.ia ? '✨ Volver a crear la voz' : '✨ Crear voz'}</button>
          {guionCambiado && <p class="aviso">Has cambiado el guion: dale a «Volver a crear la voz» para que lo lea.</p>}
          {creando ? <p class="estado">{creando}</p> : <small class="suave">Lee el guion de abajo con tu voz y el vídeo se ajusta a ella (gasta unos {texto.length} caracteres de tu plan de ElevenLabs).{tomas.length ? ' Sustituye a lo que hayas grabado tú.' : ''}</small>}
        </>}
        {cfg.clave && !cfg.voz && <small class="suave">Tienes la clave puesta, pero falta grabar tu muestra de voz en Ajustes.</small>}
      </div>

      <h4>🎙 O grábala tú, mientras ves el vídeo</h4>
      <p class="suave">Al darle a grabar, el vídeo se reproduce sin sonido para que cuentes lo que vas viendo. Para cuando quieras: la próxima vez sigue desde ahí. Si grabas encima de algo que ya tenías, se cambia por lo nuevo. Los subtítulos salen de lo que dices.</p>
      <div class="chips desde">{secs.map((s) => <button class="chip" disabled={grabando} onClick={() => player.current?.seek((r[s]?.[0] ?? 0) + 0.01)}>{nombreSec(s)}</button>)}</div>
      <button class={grabando ? 'btn grande rec' : 'btn grande'} onClick={grabar}>
        {grabando ? `■ Parar (${mmss(seg)})` : `🎙 ${tomas.length ? 'Seguir grabando' : 'Grabar'} desde ${mmss(desdeAhora(t))}`}</button>
      {grabando && <p class="estado grabando">● Grabando… cuenta lo que ves. Se para sola al acabar el vídeo.</p>}
      {!grabando && estado && <p class="estado">{estado}</p>}
      {cerro && <p class="aviso">La última vez el iPhone cerró la app mientras ponía los subtítulos (le faltó memoria). Lo grabado está guardado; ahora uso un modo más ligero.</p>}
      {tomas.length > 0 && <div class="partes-voz">{tomas.map((x) => (
        <div class="parte-voz">
          <div class="crece" onClick={() => player.current?.seek(x.en + 0.01)}>
            <b>{mmss(x.en)} – {mmss(x.en + x.dur)}</b> <small class="suave">· {x.dicho ? (x.dicho.length ? 'con subtítulos' : 'sin palabras') : x.fallo ? '⚠️ sin subtítulos' : escuchando ? '⏳ poniendo subtítulos…' : 'sin subtítulos'}</small>
            {vista(x) && <><br /><small>«{vista(x)}…»</small></>}
          </div>
          {!x.dicho && !escuchando && <button class="mini" title="Poner los subtítulos" onClick={async () => { await cambiar((q) => { for (const y of q.tomas ?? []) if (y.archivo === x.archivo) y.fallo = undefined; }); encolar(x.archivo); }}>🔤</button>}
          <button class="mini" title="Borrar esta grabación" disabled={grabando} onClick={() => borrarToma(x.id)}>🗑</button>
        </div>
      ))}</div>}
      {pendientes.length > 1 && !escuchando && <button class="btn sec" onClick={() => pendientes.forEach((x) => encolar(x.archivo))}>🔤 Poner los subtítulos que faltan</button>}

      <Cuentame p={p} cambiar={cambiar} player={player} ocupado={grabando || escuchando} />

      <h4>📝 El guion</h4>
      <p class="suave">Es lo que lee tu voz con IA (y lo que sale en subtítulos donde no hay voz). Empieza por «Hoy hemos venido a…»: el «21 días probando matchas» ya lo pone la app con tu audio del Día 1.</p>
      <GuionSeguido key={(p.notaVoz?.texto ?? '') + (p.info.lugar ?? '')} p={p} cambiar={cambiar} secciones={secs} />

      {hayVoz(p) && <button class="btn peligro" disabled={grabando} onClick={async () => {
        if (!confirm('¿Quito toda la voz (la de IA y lo que has grabado)?')) return;
        vozRef.current = null;
        const antes = (p.tomas ?? []).map((x) => x.archivo);
        await cambiar((q) => { q.voz = undefined; q.palabras = []; q.dicho = undefined; q.dichoAprox = undefined; q.partes = undefined; q.sinVoz = undefined; q.vozMapa = undefined; q.tomas = undefined; ajustarAlGuion(q); });
        quitarSobrantes(antes, []);
        borrarArchivo(`${p.id}/voz`).catch(() => {});
      }}>Quitar toda la voz</button>}
    </div>
  );
}

/** «Cuéntamelo»: una nota de voz con lo que pediste y qué te pareció; rellena los datos y rehace el guion y los textos. */
function Cuentame({ p, cambiar, player, ocupado }: { p: Project; cambiar: Cambiar; player: { current: Player | null }; ocupado: boolean }) {
  const [grab, setGrab] = useState(false);
  const [est, setEst] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  async function grabar() {
    if (grab) { rec.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipo = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
      const m = new MediaRecorder(stream, { mimeType: tipo });
      const trozos: Blob[] = [];
      m.ondataavailable = (e) => trozos.push(e.data);
      m.onstop = () => { stream.getTracks().forEach((t) => t.stop()); setGrab(false); escuchar(new Blob(trozos, { type: tipo })); };
      rec.current = m; m.start(); setGrab(true); setEst('');
    } catch (e) { setEst('No puedo usar el micrófono: ' + (e as Error).message); }
  }
  async function escuchar(b: Blob) {
    player.current?.dormir();
    try {
      const r = await escucharNota(b, ajustes().ciudad || 'Madrid', setEst);
      await cambiar((q) => {
        Object.assign(q.info, r.info);
        q.notaVoz = { estado: 'hecha', texto: r.texto, entendido: r.entendido };
        // el guion y los textos, con lo que me has contado
        q.guion = guionPorDefecto(q.info, q.frases);
        if (!q.rotulosEditados) q.rotulos = undefined;
        // sin voz de IA: cada parte dura lo que se tarda en leer el guion nuevo (con voz de IA, se vuelve a crear)
        if (!vozGuion(q)) ajustarAlGuion(q);
      });
      setEst('');
    } catch (e) { setEst('No he podido escuchar tu nota: ' + (e as Error).message); }
  }
  if (import.meta.env.DEV) (window as any).__cuentame = (b: Blob) => escuchar(b);
  return (
    <div class="tarjeta nota-voz">
      <b>🎙 ¿Sin ganas de rellenar? Cuéntamelo</b>
      <p class="suave">Graba una nota diciendo dónde estás, qué pediste y cuánto costó, qué te pareció el matcha, cómo es el sitio, tu consejo y tu nota. Como hablas tú: relleno los datos y rehago el guion y los textos.</p>
      <button class={grab ? 'btn rec' : 'btn sec'} disabled={ocupado && !grab} onClick={grabar}>{grab ? '■ Parar y rellenar' : '🎙 Grabar nota'}</button>
      {est && <p class="estado">{est}</p>}
      {!est && p.notaVoz?.estado === 'hecha' && <details class="oido">
        <summary>✅ {p.notaVoz.entendido?.length ? `He rellenado: ${p.notaVoz.entendido.join(', ')}` : 'Te he escuchado, pero no he sacado datos'}. Revísalo en «Textos».</summary>
        <p class="suave">Lo que oí: «{p.notaVoz.texto}»</p>
      </details>}
    </div>
  );
}

/** Subtítulos de un vídeo ya editado: salen de su propio audio. */
function PanelSubsEditado({ p, cambiar, blobs, player }: { p: Project; cambiar: Cambiar; blobs: Map<string, Blob>; player: { current: Player | null } }) {
  const [estado, setEstado] = useState('');
  async function rehacer() {
    const b = blobs.get(p.clips[0]?.id ?? '');
    if (!b) { setEstado('No encuentro el vídeo.'); return; }
    setEstado('Escuchando tu vídeo…');
    player.current?.dormir();
    const a = await abrir(b);
    try {
      const ws = await transcribir(await audioMono(a, 0, a.dur, 16000), setEstado);
      cambiar((q) => { q.palabras = corregirSubs(recortarSubs(ws, q.segments), nombresDe(q)); });
      setEstado('¡Listo!');
    } catch (e) { setEstado('Error: ' + (e as Error).message); } finally { a.input.dispose?.(); }
  }
  return (
    <div>
      <p class="suave">Los subtítulos salen de tu voz del propio vídeo (sin tocar tu intro ni la parte final). Toca una palabra para corregirla.</p>
      <div class="chips"><button class={p.subsOn ? 'chip on' : 'chip'} onClick={() => cambiar((q) => { q.subsOn = !q.subsOn; })}>Subtítulos {p.subsOn ? 'sí' : 'no'}</button></div>
      <button class="btn sec" onClick={() => rehacer()}>↺ Volver a crear los subtítulos</button>
      {estado && <p class="estado">{estado}</p>}
      {p.palabras.length > 0 && <div class="subs">{p.palabras.map((w, i) => <span onClick={() => { const n = prompt('Corregir palabra', w.w); if (n !== null) cambiar((q) => { if (n.trim()) q.palabras[i].w = n.trim(); else q.palabras.splice(i, 1); }); }}>{w.w} </span>)}</div>}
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
  const ideas = secciones.flatMap((s) => dichoAntes(s, p.info, ciudadDe(p)).filter((d) => d.txt !== (p.guion[s] ?? '').trim()).map((d) => ({ s, ...d })));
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
      <textarea class="guion-seguido" rows={9} value={txt} onInput={(e) => editar((e.target as HTMLTextAreaElement).value)} />
      <small class="suave">Cada párrafo es una parte del vídeo (gancho, sitio, local, preparación…). Cambia lo que quieras; deja una línea en blanco entre partes.</small>
      <button class="btn sec" onClick={() => { cambiar((q) => { q.guion = guionPorDefecto(q.info, q.frases); }); setTimeout(() => setVersion((x) => x + 1)); }}>↺ Volver al guion automático</button>
      {ideas.length > 0 && <div class="tarjeta">
        <h4>💡 Lo que dijiste en otros vídeos</h4>
        <small class="suave">Toca una frase para usarla en esa parte (con los datos de este vídeo).</small>
        <div class="ideas">{ideas.map((x) => <button class="chip" onClick={() => { cambiar((q) => { q.guion[x.s] = x.txt; }); setTimeout(() => setVersion((v) => v + 1)); }}><b>{nombreSec(x.s)}</b> · «{x.txt}» <small>(Día {x.dia})</small></button>)}</div>
      </div>}
    </div>
  );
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
    const f = await fotograma(b, sel.t);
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
