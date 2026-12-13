// Copia de seguridad en tu Google Drive, sola, cada vez que cambias algo.
// Va a un script de Google tuyo (lo creas una vez en script.google.com): guarda en la carpeta
// «heymatchamy - copia de seguridad» de tu Drive. La dirección del script se queda solo en este móvil.
import type { Project } from '../types';
import { alGuardar, cargarArchivo, cargarProyecto, guardarArchivo, guardarProyecto, listarProyectos, todasLasClaves } from './db';

const URL_K = 'copiaDrive';
const PEND_K = 'copiaPend';
const HECHO_K = 'copiaHecho';
const PREFS_K = 'copiaPrefs';
/** trozo de cada envío (en base64 son ~5 MB): cabe de sobra en lo que acepta Google y no gasta memoria */
const TROZO = 4 * 1024 * 1024;
/** lo que se guarda de la app además de los vídeos */
const PREFS = ['ajustes', 'aprendido', 'volAmbiente'];

export const urlCopia = () => localStorage.getItem(URL_K) ?? '';
export const hayCopia = () => !!urlCopia();

export interface EstadoCopia { activa: boolean; subiendo: boolean; falta: number; ultimo: number; error: string; ahora: string }
let estado: EstadoCopia = { activa: hayCopia(), subiendo: false, falta: 0, ultimo: +(localStorage.getItem('copiaUltima') ?? 0), error: '', ahora: '' };
const oyentes = new Set<(e: EstadoCopia) => void>();
const emitir = (x: Partial<EstadoCopia> = {}) => { estado = { ...estado, ...x, activa: hayCopia(), falta: leerPend().length }; for (const f of oyentes) f(estado); };
export function suscribirCopia(f: (e: EstadoCopia) => void) { oyentes.add(f); f({ ...estado, activa: hayCopia(), falta: leerPend().length }); return () => { oyentes.delete(f); }; }

// ---- lo que falta por subir (sobrevive a cerrar la app)
const leerPend = (): string[] => { try { return JSON.parse(localStorage.getItem(PEND_K) ?? '[]'); } catch { return []; } };
const escribirPend = (x: string[]) => localStorage.setItem(PEND_K, JSON.stringify(x));
type Hecho = Record<string, { n: number; tam: number; hechos: number }>;
const leerHecho = (): Hecho => { try { return JSON.parse(localStorage.getItem(HECHO_K) ?? '{}'); } catch { return {}; } };
const escribirHecho = (x: Hecho) => localStorage.setItem(HECHO_K, JSON.stringify(x));

function marcar(k: string, deNuevo = false) {
  const p = leerPend();
  if (!p.includes(k)) { p.push(k); escribirPend(p); }
  if (deNuevo && k.startsWith('a:')) { const h = leerHecho(); delete h[k.slice(2)]; escribirHecho(h); }
  emitir();
  programar(8000);
}

let pausada = false;
/** Mientras grabas tu voz no se sube nada (para no quitarle nada al micrófono). */
export function pausarCopia(si: boolean) { pausada = si; if (!si) programar(3000); }

let reloj = 0;
function programar(ms = 8000) {
  clearTimeout(reloj);
  if (hayCopia()) reloj = window.setTimeout(() => { trabajar(); }, ms);
}

let iniciada = false;
export function iniciarCopia() {
  if (iniciada) return;
  iniciada = true;
  alGuardar.proyecto = (id) => { if (hayCopia() && !recuperando) marcar('p:' + id); };
  alGuardar.archivo = (clave) => { if (hayCopia() && !recuperando) marcar('a:' + clave, true); };
  window.addEventListener('online', () => programar(2000));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) programar(2000); });
  programar(4000);
}

// ---- hablar con tu script de Google
async function enviar(cuerpo: object) {
  // sin cabeceras: así el navegador no pregunta antes a Google y funciona desde la app instalada
  const r = await fetch(urlCopia(), { method: 'POST', body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw new Error(j?.error || `Google ha respondido ${r.status}`);
  return j;
}
async function pedir(params: Record<string, string>, url = urlCopia()) {
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + new URLSearchParams(params));
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw new Error(j?.error || `Google ha respondido ${r.status}`);
  return j;
}
const aBase64 = (b: Blob) => new Promise<string>((ok, ko) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] ?? '');
  r.onerror = () => ko(r.error);
  r.readAsDataURL(b);
});
const deBase64 = (s: string, tipo = 'application/octet-stream') => fetch(`data:${tipo};base64,${s}`).then((r) => r.blob());

/** clave del móvil (`proyecto/archivo`) → carpeta y nombre en Drive */
const partir = (clave: string) => { const i = clave.indexOf('/'); return i < 0 ? { grupo: '_app', nombre: clave } : { grupo: clave.slice(0, i), nombre: clave.slice(i + 1) }; };

const resumenDe = (p: Project) => JSON.stringify({ id: p.id, lugar: p.info?.lugar ?? '', dia: p.info?.dia ?? null, creado: p.creado, editado: p.editado ?? p.creado, modo: p.modo ?? 'montado', clips: p.clips?.length ?? 0 });

async function subirUno(k: string) {
  if (k.startsWith('p:')) {
    const p = await cargarProyecto(k.slice(2));
    if (!p) return; // borrado: en Drive se queda (por si acaso)
    await enviar({ op: 'texto', grupo: p.id, nombre: 'proyecto.json', texto: JSON.stringify(p) });
    await enviar({ op: 'texto', grupo: p.id, nombre: 'resumen.json', texto: resumenDe(p) });
    // tus preferencias y lo que la app ha aprendido de ti (solo si han cambiado)
    const prefs = JSON.stringify(Object.fromEntries(PREFS.map((x) => [x, localStorage.getItem(x)])));
    if (prefs !== localStorage.getItem(PREFS_K)) { await enviar({ op: 'texto', grupo: '_app', nombre: 'preferencias.json', texto: prefs }); localStorage.setItem(PREFS_K, prefs); }
    return;
  }
  const clave = k.slice(2);
  const b = await cargarArchivo(clave);
  if (!b) return;
  const { grupo, nombre } = partir(clave);
  const n = Math.max(1, Math.ceil(b.size / TROZO));
  const h = leerHecho()[clave];
  let i = h && h.n === n && h.tam === b.size ? h.hechos + 1 : 1;
  for (; i <= n; i++) {
    if (pausada) throw new Error('pausa');
    emitir({ ahora: n > 1 ? `${nombre} (${i} de ${n})` : nombre });
    const datos = await aBase64(b.slice((i - 1) * TROZO, i * TROZO));
    await enviar({ op: 'parte', grupo, nombre, i, n, tipo: b.type, datos });
    const hh = leerHecho(); hh[clave] = { n, tam: b.size, hechos: i }; escribirHecho(hh);
  }
}

let corriendo = false;
async function trabajar() {
  if (corriendo || !hayCopia() || pausada) return;
  if (!navigator.onLine) { emitir({ error: 'Sin internet: la copia sigue cuando vuelva.' }); return; }
  corriendo = true;
  emitir({ subiendo: true, error: '' });
  try {
    for (;;) {
      const pend = leerPend();
      if (!pend.length || pausada) break;
      // primero lo que pesa poco (tus proyectos), luego los vídeos
      const k = pend.find((x) => x.startsWith('p:')) ?? pend[0];
      try { await subirUno(k); }
      catch (e) {
        const m = (e as Error).message;
        if (m !== 'pausa') { emitir({ error: /fetch|network|load failed|conexi/i.test(m) ? 'Sin conexión con Google: lo intento otra vez en un rato.' : m }); programar(60000); }
        break;
      }
      escribirPend(leerPend().filter((x) => x !== k));
      localStorage.setItem('copiaUltima', String(Date.now()));
      emitir({ ultimo: Date.now() });
    }
  } finally { corriendo = false; emitir({ subiendo: false, ahora: '' }); }
}

/** Comprueba la dirección del script, la guarda y sube todo lo que tienes. */
export async function conectarCopia(url: string) {
  url = url.trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('Esa dirección no es la de tu script. Tiene que empezar por https://script.google.com/macros/s/ y acabar en /exec.');
  try { await pedir({ op: 'hola' }, url); }
  catch (e) { throw new Error(/fetch|network|load failed/i.test((e as Error).message) ? 'Google no responde con esa dirección. Mira que en «Quién tiene acceso» pusiste «Cualquier usuario» y que copiaste la URL de la aplicación web.' : (e as Error).message); }
  localStorage.setItem(URL_K, url);
  await copiarTodo();
}

/** Vuelve a subir todo (al conectar). Lo que ya está subido entero no se repite. */
export async function copiarTodo() {
  const ps = await listarProyectos();
  const claves = await todasLasClaves();
  const p = leerPend();
  for (const k of [...ps.map((x) => 'p:' + x.id), ...claves.map((x) => 'a:' + x)]) if (!p.includes(k)) p.push(k);
  escribirPend(p);
  emitir();
  programar(500);
}

export function desconectarCopia() {
  localStorage.removeItem(URL_K); localStorage.removeItem(PEND_K);
  emitir({ subiendo: false, error: '' });
}

// ---- recuperar
export interface EnDrive { id: string; lugar: string; dia: number | null; creado: number; editado: number; modo: string; enMovil: boolean; archivos: number; mb: number }
type Grupo = { grupo: string; resumen: string | null; archivos: { n: string; t: number; m: string }[] };

let recuperando = false;
let ultimaLista: Grupo[] = [];

/** Lo que tienes en tu Drive (y si ya está en este móvil). */
export async function listaDrive(): Promise<EnDrive[]> {
  const j = await pedir({ op: 'lista' });
  ultimaLista = j.grupos as Grupo[];
  const aqui = new Set((await listarProyectos()).map((p) => p.id));
  return ultimaLista.filter((g) => g.resumen).map((g) => {
    const r = JSON.parse(g.resumen!);
    return { id: g.grupo, lugar: r.lugar, dia: r.dia, creado: r.creado, editado: r.editado, modo: r.modo, enMovil: aqui.has(g.grupo), archivos: completos(g).length, mb: Math.round(g.archivos.reduce((s, a) => s + a.t, 0) / 1e6) };
  }).sort((a, b) => b.creado - a.creado);
}

/** Archivos enteros de una carpeta de Drive: nombre → sus trozos en orden. */
function completos(g: Grupo) {
  const sets = new Map<string, { n: number; tipo: string; partes: Map<number, string> }>();
  for (const a of g.archivos) {
    const m = a.n.match(/^(.*)__(\d{3})de(\d{3})$/);
    if (!m) continue;
    const s = sets.get(m[1]) ?? { n: +m[3], tipo: a.m, partes: new Map() };
    if (s.n !== +m[3]) continue;
    s.partes.set(+m[2], a.n); sets.set(m[1], s);
  }
  return [...sets.entries()].filter(([, s]) => s.partes.size === s.n).map(([nombre, s]) => ({ nombre, tipo: s.tipo, partes: [...Array(s.n)].map((_, i) => s.partes.get(i + 1)!) }));
}

async function bajar(grupo: string, nombre: string, tipo?: string) {
  const j = await pedir({ op: 'leer', grupo, nombre });
  return deBase64(j.datos, tipo);
}

async function recuperarGrupo(g: Grupo, prog: (m: string) => void) {
  const hecho = leerHecho();
  const fs = completos(g);
  let k = 0;
  for (const f of fs) {
    k++;
    const clave = g.grupo === '_app' ? f.nombre : `${g.grupo}/${f.nombre}`;
    const trozos: Blob[] = [];
    for (let i = 0; i < f.partes.length; i++) {
      prog(`Bajando ${k} de ${fs.length}${f.partes.length > 1 ? ` (trozo ${i + 1} de ${f.partes.length})` : ''}…`);
      trozos.push(await bajar(g.grupo, f.partes[i], f.tipo));
    }
    const b = new Blob(trozos, { type: f.tipo === 'application/octet-stream' ? '' : f.tipo });
    await guardarArchivo(clave, b);
    // ya está en Drive tal cual: no se vuelve a subir
    hecho[clave] = { n: f.partes.length, tam: b.size, hechos: f.partes.length };
  }
  escribirHecho(hecho);
  if (g.archivos.some((a) => a.n === 'proyecto.json')) {
    const p = JSON.parse(await (await bajar(g.grupo, 'proyecto.json')).text()) as Project;
    await guardarProyecto(p);
  }
}

/** Trae de tu Drive un vídeo (con todos sus clips, tu voz y la música) al móvil. */
export async function recuperarDeDrive(id: string, prog: (m: string) => void) {
  if (!ultimaLista.length) await listaDrive();
  const g = ultimaLista.find((x) => x.grupo === id);
  if (!g) throw new Error('No está en tu Drive.');
  recuperando = true;
  try {
    await recuperarGrupo(g, prog);
    // lo de la serie (tu intro del Día 1) y tus preferencias, si no están en el móvil
    const serie = ultimaLista.find((x) => x.grupo === 'serie');
    if (serie && !(await cargarArchivo('serie/intro'))) await recuperarGrupo(serie, prog);
    const app = ultimaLista.find((x) => x.grupo === '_app');
    if (app?.archivos.some((a) => a.n === 'preferencias.json')) {
      const prefs = JSON.parse(await (await bajar('_app', 'preferencias.json')).text()) as Record<string, string | null>;
      for (const [k, v] of Object.entries(prefs)) if (v !== null && localStorage.getItem(k) === null) localStorage.setItem(k, v);
    }
  } finally { recuperando = false; }
}
