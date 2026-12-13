// Los subtítulos de tu voz se ponen de una vez, cuando acabas de grabar y le das a «Generar subtítulos».
import type { Project, Word } from '../types';
import { cargarArchivo } from './db';
import { a16k, decodificar } from './audio';
import { transcribirVarios, type Progreso } from './ai';

/** Las grabaciones a las que hay que ponerles subtítulos (en el orden del vídeo): las que no los tienen, o todas. */
export function archivosSinSubs(p: Project, todas = false): string[] {
  const ts = [...(p.tomas ?? [])].sort((a, b) => a.en - b.en);
  return [...new Set(ts.filter((x) => todas || !x.dicho).map((x) => x.archivo))];
}

/** Escucha esas grabaciones (el transcriptor se carga una sola vez para todas) y devuelve lo dicho en cada una. */
export async function escucharTomas(pid: string, archivos: string[], prog: Progreso, ligero = false, cache?: Map<string, AudioBuffer>): Promise<Map<string, Word[]>> {
  const audios: Float32Array[] = [], nombres: string[] = [];
  for (const a of archivos) {
    let buf = cache?.get(a);
    if (!buf) {
      const b = await cargarArchivo(`${pid}/${a}`);
      buf = b ? await decodificar(b).catch(() => undefined) : undefined;
    }
    if (!buf) continue;
    audios.push(a16k(buf)); nombres.push(a);
  }
  const r = await transcribirVarios(audios, prog, ligero);
  return new Map(nombres.map((n, i) => [n, r[i]]));
}

/** Pone lo dicho en sus trozos de voz (los trozos de una misma grabación comparten lo dicho; cada uno enseña su parte). */
export function ponerDicho(q: Project, dichos: Map<string, Word[]>) {
  for (const x of q.tomas ?? []) {
    const d = dichos.get(x.archivo);
    if (d) { x.dicho = JSON.parse(JSON.stringify(d)); x.fallo = undefined; }
  }
}
