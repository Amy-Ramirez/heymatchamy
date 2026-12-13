// Guarda proyectos y vídeos en el propio móvil (IndexedDB). Si conectas tu Google Drive, la copia se hace aparte (copia.ts).
import type { Project } from '../types';

let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('heymatchamy', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('proyectos');
        r.result.createObjectStore('archivos');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    // pide al navegador que no borre los datos si falta espacio
    navigator.storage?.persist?.().catch(() => {});
  }
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((res, rej) => {
    const r = fn(d.transaction(store, mode).objectStore(store));
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}

/** Avisos de lo que se guarda (para la copia en tu Google Drive). */
export const alGuardar: { proyecto: ((id: string) => void) | null; archivo: ((clave: string) => void) | null } = { proyecto: null, archivo: null };

export const guardarProyecto = async (p: Project) => {
  const r = await tx('proyectos', 'readwrite', (s) => s.put(JSON.parse(JSON.stringify(p)), p.id));
  alGuardar.proyecto?.(p.id);
  return r;
};
export const cargarProyecto = (id: string) => tx<Project | undefined>('proyectos', 'readonly', (s) => s.get(id));
export const listarProyectos = () => tx<Project[]>('proyectos', 'readonly', (s) => s.getAll());
export const borrarProyecto = async (p: Project) => {
  await tx('proyectos', 'readwrite', (s) => s.delete(p.id));
  for (const k of await clavesDe(p.id)) await borrarArchivo(k);
};

/** Todas las claves de archivos guardados de un proyecto (vídeos, voz, música, vídeo final). */
export const clavesDe = async (id: string) =>
  (await tx<IDBValidKey[]>('archivos', 'readonly', (s) => s.getAllKeys(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`)))).map(String);

/**
 * Guarda cambios de un proyecto sin pisar lo que otra parte de la app haya guardado a la vez
 * (el análisis en segundo plano y la pantalla escriben en el mismo proyecto).
 */
let cola: Promise<unknown> = Promise.resolve();
export function actualizarProyecto(id: string, fn: (p: Project) => void): Promise<Project | undefined> {
  const r = cola.then(async () => {
    const p = await cargarProyecto(id);
    if (!p) return undefined;
    fn(p);
    await guardarProyecto(p);
    return p;
  });
  cola = r.catch(() => {});
  return r;
}

export async function guardarArchivo(clave: string, b: Blob) {
  try { await tx('archivos', 'readwrite', (s) => s.put(b, clave)); }
  catch (e) {
    // Safari a veces no deja guardar un archivo tal cual («Error preparing Blob/File data»): se guarda su contenido
    console.warn('[guardar] como datos', e);
    const datos = { datos: await b.arrayBuffer(), tipo: b.type };
    await tx('archivos', 'readwrite', (s) => s.put(datos, clave));
  }
  alGuardar.archivo?.(clave);
}
/** Todas las claves de archivos guardados (de todos los proyectos y de la serie). */
export const todasLasClaves = async () => (await tx<IDBValidKey[]>('archivos', 'readonly', (s) => s.getAllKeys())).map(String);
export async function cargarArchivo(clave: string): Promise<Blob | undefined> {
  const r = await tx<Blob | { datos: ArrayBuffer; tipo: string } | undefined>('archivos', 'readonly', (s) => s.get(clave));
  return r && !(r instanceof Blob) && 'datos' in r ? new Blob([r.datos], { type: r.tipo }) : r as Blob | undefined;
}
export const borrarArchivo = (clave: string) => tx('archivos', 'readwrite', (s) => s.delete(clave));
