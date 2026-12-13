// Análisis en segundo plano: empieza en cuanto eliges los vídeos (mientras rellenas lo demás),
// guarda el progreso después de cada vídeo y se puede reanudar si iOS cierra la app.
import type { Project } from '../types';
import { analizarClip } from './analyze';
import { archivoDe, nVideos } from './cortes';
import { cargarClip, liberar } from './ai';
import { cargarCaras, liberarCaras } from './caras';
import { actualizarProyecto, cargarArchivo, cargarProyecto, clavesDe, guardarArchivo } from './db';
import { uid } from './autoedit';
import { aplicarSugerencia, sugerir } from './sugerencias';

export interface Estado {
  id: string;           // proyecto
  hechos: number;       // vídeos analizados (o fallidos)
  total: number;
  guardando: number;    // vídeos que aún se están copiando a la app
  msg: string;
  f: number;            // 0..1
  activo: boolean;
}

type Oyente = (e: Estado | null, p?: Project) => void;
const oyentes = new Set<Oyente>();
let estado: Estado | null = null;
let ultimo: Project | undefined;

export function suscribir(fn: Oyente) {
  oyentes.add(fn);
  fn(estado, ultimo);
  return () => { oyentes.delete(fn); };
}
function emitir(cambios: Partial<Estado> | null, p?: Project) {
  if (p) ultimo = p;
  if (cambios && estado) estado = { ...estado, ...cambios };
  for (const o of oyentes) o(estado, ultimo);
}

// Los vídeos recién elegidos se leen directamente del archivo (más rápido que desde la base de datos).
const enMemoria = new Map<string, Blob>();
const guardando = new Map<string, number>();
let colaGuardar: Promise<unknown> = Promise.resolve();

/** Mantiene la pantalla encendida (si iOS la apaga, puede cerrar la app a medias). */
let wake: any = null;
async function pantallaEncendida(on: boolean) {
  try {
    if (on && !wake && 'wakeLock' in navigator) {
      wake = await (navigator as any).wakeLock.request('screen');
      wake.addEventListener?.('release', () => { wake = null; });
    } else if (!on && wake) { await wake.release(); wake = null; }
  } catch { /* no disponible */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && estado?.activo) pantallaEncendida(true);
});
export { pantallaEncendida };

/** Copia los vídeos a la app y los pone en cola para analizar. Devuelve sus ids. */
export function anadirVideos(pid: string, files: Blob[], nombres: string[], soloGraciosa = false): string[] {
  const nuevos = files.map((_, i) => ({ id: uid(), name: nombres[i] || `vídeo ${i + 1}`, soloGraciosa: soloGraciosa || undefined }));
  nuevos.forEach((n, i) => enMemoria.set(n.id, files[i]));
  guardando.set(pid, (guardando.get(pid) ?? 0) + files.length);
  // se apuntan todos ya: si iOS cierra la app a mitad de copiarlos, al volver se sabe cuáles faltan
  const apuntados = actualizarProyecto(pid, (q) => { (q.pendientes ??= []).push(...nuevos.map((n) => ({ ...n, copiando: true }))); });
  colaGuardar = colaGuardar.then(() => apuntados).then(async () => {
    arrancar(pid);
    for (const [i, n] of nuevos.entries()) {
      try {
        await guardarArchivo(`${pid}/${n.id}`, files[i]);
        const p = await actualizarProyecto(pid, (q) => { const x = q.pendientes?.find((y) => y.id === n.id); if (x) delete x.copiando; });
        emitir({ guardando: (guardando.get(pid) ?? 1) - 1 }, p);
      } catch (e) {
        console.warn('No se pudo guardar', n.name, e);
        enMemoria.delete(n.id);
        await actualizarProyecto(pid, (q) => { q.pendientes = q.pendientes?.filter((y) => y.id !== n.id); (q.fallidos ??= []).push(n.name); });
      }
      guardando.set(pid, Math.max(0, (guardando.get(pid) ?? 1) - 1));
      despertar?.();
    }
  });
  return nuevos.map((n) => n.id);
}

/**
 * Proyectos de la versión anterior que se quedaron a medias: sus vídeos están guardados
 * pero no apuntados como pendientes. Los recupera para poder seguir.
 */
export async function recuperar(p: Project): Promise<Project> {
  if (p.analizado || p.pendientes) return p;
  const hechos = new Set(p.clips.map(archivoDe));
  const ks = (await clavesDe(p.id)).map((k) => k.slice(p.id.length + 1)).filter((k) => !['voz', 'musica', 'final'].includes(k) && !hechos.has(k));
  return (await actualizarProyecto(p.id, (q) => { q.pendientes = ks.map((id, i) => ({ id, name: `vídeo ${i + 1}` })); })) ?? p;
}

let despertar: (() => void) | null = null;
let corriendo: string | null = null;

/** Empieza (o sigue) el análisis de un proyecto. */
export function arrancar(pid: string) {
  if (corriendo === pid) { despertar?.(); return; }
  if (corriendo) { setTimeout(() => arrancar(pid), 500); return; }
  corriendo = pid;
  bucle(pid).catch((e) => {
    console.error(e);
    emitir({ activo: false, msg: 'Algo falló al analizar: ' + (e as Error).message });
  }).finally(() => { corriendo = null; });
}

async function bucle(pid: string) {
  let p = await cargarProyecto(pid);
  if (!p) return;
  const total = () => (nVideos(p!) + (p!.fallidos?.length ?? 0) + (p!.pendientes?.length ?? 0));
  estado = { id: pid, hechos: nVideos(p), total: total(), guardando: guardando.get(pid) ?? 0, msg: 'Preparando…', f: 0, activo: true };
  emitir({}, p);
  await pantallaEncendida(true);
  let modelos = false;
  while (true) {
    p = await cargarProyecto(pid);
    if (!p) break;
    const copiando = (guardando.get(pid) ?? 0) > 0;
    // sin copia en marcha, un vídeo "copiando" es uno que se perdió al cerrarse la app: se marca como fallido
    const sig = p.pendientes?.find((x) => !x.copiando || !copiando);
    if (!sig) {
      if (copiando) {
        emitir({ msg: 'Copiando tus vídeos a la app…' });
        await new Promise<void>((r) => { despertar = r; setTimeout(r, 1500); });
        continue;
      }
      break;
    }
    const hechos = nVideos(p) + (p.fallidos?.length ?? 0);
    const n = total();
    const prog = (msg: string, f?: number) => emitir({ msg, f: f ?? (hechos / Math.max(1, n)), hechos, total: n, guardando: guardando.get(pid) ?? 0 });
    if (!modelos) {
      await cargarClip((m, f) => prog(m, f));
      await cargarCaras();
      modelos = true;
    }
    prog(`Analizando vídeo ${hechos + 1} de ${n}`);
    const blob = enMemoria.get(sig.id) ?? (await cargarArchivo(`${pid}/${sig.id}`).catch(() => undefined));
    let info = null;
    try {
      if (!blob) throw new Error('vídeo no encontrado');
      // la parte graciosa la recortas tú: ese vídeo no se parte en tomas
      info = await analizarClip(sig.id, sig.name, blob, (m) => prog(m), !sig.soloGraciosa);
      if (sig.soloGraciosa) for (const x of info) x.soloGraciosa = true;
    } catch (e) {
      console.warn('No se pudo analizar', sig.name, e);
    }
    enMemoria.delete(sig.id);
    p = await actualizarProyecto(pid, (q) => {
      q.pendientes = (q.pendientes ?? []).filter((x) => x.id !== sig.id);
      if (info) q.clips.push(...info);
      else (q.fallidos ??= []).push(sig.name);
      // los textos se van escribiendo solos según se analizan los vídeos
      q.ganchos = undefined; aplicarSugerencia(q, sugerir(q));
    });
    emitir({ hechos: hechos + 1, total: total(), f: (hechos + 1) / Math.max(1, total()) }, p);
  }
  if (modelos) { await liberar(); liberarCaras(); }
  emitir({ activo: false, msg: 'Vídeos analizados', f: 1 }, p);
  await pantallaEncendida(false);
}

/** Espera a que no quede nada por analizar . */
export async function esperarFin(pid: string): Promise<Project | undefined> {
  const p0 = await cargarProyecto(pid);
  if (p0?.pendientes?.length && corriendo !== pid) arrancar(pid);
  while (true) {
    const p = await cargarProyecto(pid);
    if (!p) return undefined;
    if (!p.pendientes?.length && !(guardando.get(pid) ?? 0) && corriendo !== pid) return p;
    await new Promise((r) => setTimeout(r, 700));
  }
}

export const estaAnalizando = (pid: string) => corriendo === pid || (guardando.get(pid) ?? 0) > 0;
