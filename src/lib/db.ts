// Guarda proyectos y vídeos en el propio móvil (IndexedDB). Nada sale del teléfono.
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

export const guardarProyecto = (p: Project) => tx('proyectos', 'readwrite', (s) => s.put(JSON.parse(JSON.stringify(p)), p.id));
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

export const guardarArchivo = (clave: string, b: Blob) => tx('archivos', 'readwrite', (s) => s.put(b, clave));
export const cargarArchivo = (clave: string) => tx<Blob | undefined>('archivos', 'readonly', (s) => s.get(clave));
export const borrarArchivo = (clave: string) => tx('archivos', 'readwrite', (s) => s.delete(clave));
