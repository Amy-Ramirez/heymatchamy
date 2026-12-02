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
  for (const c of p.clips) await tx('archivos', 'readwrite', (s) => s.delete(`${p.id}/${c.id}`));
  await tx('archivos', 'readwrite', (s) => s.delete(`${p.id}/voz`));
};

export const guardarArchivo = (clave: string, b: Blob) => tx('archivos', 'readwrite', (s) => s.put(b, clave));
export const cargarArchivo = (clave: string) => tx<Blob | undefined>('archivos', 'readonly', (s) => s.get(clave));
